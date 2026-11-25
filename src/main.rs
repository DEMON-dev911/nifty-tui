mod model;
mod nse;
mod ui;

use anyhow::{anyhow, Result};
use crossterm::{
    event::{self, Event, KeyCode, KeyEventKind, KeyModifiers},
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use model::{ChainTotals, StrikeRow};
use nse::{fetch_from_file, MockMarket, NseClient};
use ratatui::{backend::CrosstermBackend, Terminal};
use std::{
    collections::HashMap,
    env, fs, io, panic,
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{sync::mpsc, time};
use ui::{render_ui, AppState};

pub struct CliArgs {
    pub mock: bool,
    pub interval_secs: u64,
    pub file: Option<PathBuf>,
    pub cookie: Option<String>,
}

fn handle_self_update() -> Result<()> {
    println!("⚡ Updating nifty-tui from GitHub (DEMON-dev911/nifty-tui)...");

    // Clean up stale local binaries or conflicting paths
    let home = env::var("HOME").unwrap_or_else(|_| ".".to_string());
    let stale_candidates = [
        format!("{home}/.cargo/bin/nifty-tui"),
        format!("{home}/.local/bin/nifty-tui"),
        "/usr/local/bin/nifty-tui".to_string(),
    ];

    for path in &stale_candidates {
        let p = Path::new(path);
        if p.exists() {
            println!("  [clean] Removing stale binary: {}", path);
            let _ = fs::remove_file(p);
        }
    }

    // Clean any local tar.gz files
    if let Ok(entries) = fs::read_dir(".") {
        for entry in entries.flatten() {
            if let Some(ext) = entry.path().extension() {
                if ext == "gz" || entry.file_name().to_string_lossy().ends_with(".tar.gz") {
                    println!("  [clean] Removing archive: {}", entry.path().display());
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    // Run cargo install from git repo
    println!("  [cargo] Running: cargo install --git https://github.com/DEMON-dev911/nifty-tui.git --branch main --force");
    let status = Command::new("cargo")
        .args([
            "install",
            "--git",
            "https://github.com/DEMON-dev911/nifty-tui.git",
            "--branch",
            "main",
            "--force",
        ])
        .status()
        .map_err(|e| anyhow!("Failed to execute cargo install: {e}"))?;

    if !status.success() {
        return Err(anyhow!("cargo install failed with status: {:?}", status.code()));
    }

    // If /usr/local/bin exists and is writable (or was previously used), copy new binary there
    let cargo_bin = format!("{home}/.cargo/bin/nifty-tui");
    let sys_bin = "/usr/local/bin/nifty-tui";
    if Path::new(&cargo_bin).exists() && Path::new("/usr/local/bin").is_dir() {
        match fs::copy(&cargo_bin, sys_bin) {
            Ok(_) => {
                println!("  [copy] Copied updated binary to /usr/local/bin/nifty-tui");
                let _ = Command::new("xattr")
                    .args(["-d", "com.apple.quarantine", sys_bin])
                    .output();
            }
            Err(_) => {
                // If not writable without sudo, cargo bin in ~/.cargo/bin is still valid
                println!("  [info] Binary installed in ~/.cargo/bin/nifty-tui");
            }
        }
    }

    println!("\n✅ Successfully updated nifty-tui! Run `nifty-tui` from your terminal.\n");
    std::process::exit(0);
}

fn parse_args() -> Result<CliArgs> {
    let mut mock = false;
    let mut interval_secs = 3u64;
    let mut file: Option<PathBuf> = None;
    let mut cookie: Option<String> = None;

    let mut args = env::args().skip(1);

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--upd" | "update" | "--update" => {
                handle_self_update()?;
            }
            "--mock" | "-m" => mock = true,
            "--interval" | "-i" => {
                if let Some(val) = args.next() {
                    interval_secs = val.parse::<u64>().unwrap_or(3).max(1);
                }
            }
            "--file" | "-f" => {
                if let Some(val) = args.next() {
                    file = Some(PathBuf::from(val));
                }
            }
            "--cookie" | "-c" => {
                if let Some(val) = args.next() {
                    cookie = Some(val);
                }
            }
            "--help" | "-h" => {
                println!(
                    "nifty-tui - Responsive Excel-Grid Live NSE NIFTY Option Chain Terminal UI\n\n\
                     USAGE:\n  nifty-tui [OPTIONS]\n\n\
                     OPTIONS:\n  --upd, update          Update nifty-tui to the latest version from GitHub\n  -i, --interval <SECS>  Poll interval in seconds (default: 3)\n  -m, --mock             Use simulated ticks instead of live NSE fetch\n  -f, --file <PATH>      Read real NSE option-chain JSON from a local file\n  -c, --cookie <STR>     Raw browser Cookie string (or use NSE_COOKIE env var)\n  -h, --help             Show this help"
                );
                std::process::exit(0);
            }
            _ => {}
        }
    }

    // Fallback to NSE_COOKIE environment variable if --cookie was not explicitly passed
    if cookie.is_none() {
        if let Ok(env_cookie) = env::var("NSE_COOKIE") {
            let trimmed = env_cookie.trim();
            if !trimmed.is_empty() {
                cookie = Some(trimmed.to_string());
            }
        }
    }

    Ok(CliArgs {
        mock,
        interval_secs,
        file,
        cookie,
    })
}

enum PollEvent {
    Data(f64, String, Vec<StrikeRow>, String),
    Error(String),
}

fn merge_rows(existing: &mut Vec<StrikeRow>, incoming: Vec<StrikeRow>, flash_ticks: u8) {
    if existing.is_empty() {
        *existing = incoming;
        return;
    }

    let mut map: HashMap<i64, StrikeRow> = existing
        .drain(..)
        .map(|r| ((r.strike * 100.0).round() as i64, r))
        .collect();

    for mut new_row in incoming {
        let key = (new_row.strike * 100.0).round() as i64;
        if let Some(mut old_row) = map.remove(&key) {
            let new_ce = new_row.ce.clone();
            let new_pe = new_row.pe.clone();
            old_row.apply_update(new_ce, new_pe, flash_ticks);
            map.insert(key, old_row);
        } else {
            new_row.flash = Default::default();
            map.insert(key, new_row);
        }
    }

    let mut merged: Vec<StrikeRow> = map.into_values().collect();
    merged.sort_by(|a, b| a.strike.partial_cmp(&b.strike).unwrap_or(std::cmp::Ordering::Equal));
    *existing = merged;
}

#[tokio::main]
async fn main() -> Result<()> {
    let cli = parse_args()?;

    // Set panic hook so terminal is ALWAYS restored even on unexpected panic
    let default_panic = panic::take_hook();
    panic::set_hook(Box::new(move |info| {
        let _ = disable_raw_mode();
        let _ = execute!(io::stdout(), LeaveAlternateScreen);
        default_panic(info);
    }));

    enable_raw_mode()?;
    let mut stdout = io::stdout();
    execute!(stdout, EnterAlternateScreen)?;
    let backend = CrosstermBackend::new(stdout);
    let mut terminal = Terminal::new(backend)?;

    let res = run_app(&mut terminal, cli).await;

    // Clean exit restoring terminal
    disable_raw_mode()?;
    execute!(terminal.backend_mut(), LeaveAlternateScreen)?;
    terminal.show_cursor()?;

    res
}

async fn run_app(
    terminal: &mut Terminal<CrosstermBackend<io::Stdout>>,
    cli: CliArgs,
) -> Result<()> {
    let mut app = AppState::new();
    let (tx, mut rx) = mpsc::channel::<PollEvent>(16);
    let (refresh_tx, mut refresh_rx) = mpsc::channel::<()>(4);
    let (key_tx, mut key_rx) = mpsc::channel::<crossterm::event::KeyEvent>(32);

    // Dedicated input listener task
    tokio::task::spawn_blocking(move || {
        loop {
            if let Ok(true) = event::poll(Duration::from_millis(100)) {
                if let Ok(Event::Key(key)) = event::read() {
                    if key_tx.blocking_send(key).is_err() {
                        break;
                    }
                }
            }
        }
    });

    // Background poller task
    tokio::spawn(async move {
        let mut interval = time::interval(Duration::from_secs(cli.interval_secs));
        let mut mock_market = if cli.file.is_none() && cli.mock {
            Some(MockMarket::new())
        } else {
            None
        };

        let nse_client = if cli.file.is_none() && !cli.mock {
            match NseClient::new_with_cookie(cli.cookie.clone()) {
                Ok(c) => {
                    let _ = c.init_session().await;
                    Some(c)
                }
                Err(e) => {
                    let _ = tx
                        .send(PollEvent::Error(format!("Client init failed: {e}")))
                        .await;
                    None
                }
            }
        } else {
            None
        };

        loop {
            tokio::select! {
                _ = interval.tick() => {}
                Some(_) = refresh_rx.recv() => {}
            }

            if let Some(ref file_path) = cli.file {
                match fetch_from_file(file_path) {
                    Ok((spot, expiry, rows)) => {
                        let filename = file_path
                            .file_name()
                            .and_then(|f| f.to_str())
                            .unwrap_or("file");
                        let _ = tx
                            .send(PollEvent::Data(
                                spot,
                                expiry,
                                rows,
                                format!("FILE: {filename} ({}s)", cli.interval_secs),
                            ))
                            .await;
                    }
                    Err(e) => {
                        let _ = tx.send(PollEvent::Error(format!("File error: {e}"))).await;
                    }
                }
            } else if let Some(ref mut market) = mock_market {
                let (spot, expiry, rows) = market.next_snapshot();
                let _ = tx
                    .send(PollEvent::Data(
                        spot,
                        expiry,
                        rows,
                        format!("MOCK ({}s)", cli.interval_secs),
                    ))
                    .await;
            } else if let Some(ref client) = nse_client {
                match client.fetch_nifty().await {
                    Ok((spot, expiry, rows)) => {
                        let time_str = current_time_str();
                        let _ = tx
                            .send(PollEvent::Data(
                                spot,
                                expiry,
                                rows,
                                format!("LIVE NSE ({}s) • Updated {}", cli.interval_secs, time_str),
                            ))
                            .await;
                    }
                    Err(e) => {
                        let _ = tx.send(PollEvent::Error(format!("NSE: {e}"))).await;
                    }
                }
            }
        }
    });

    let mut ui_tick = time::interval(Duration::from_millis(200));

    loop {
        terminal.draw(|f| render_ui(f, &mut app))?;

        tokio::select! {
            _ = ui_tick.tick() => {
                for r in &mut app.rows {
                    r.flash.decay();
                }
            }
            Some(msg) = rx.recv() => {
                match msg {
                    PollEvent::Data(spot, expiry, rows, status_label) => {
                        app.spot = spot;
                        app.expiry = expiry;
                        merge_rows(&mut app.rows, rows, 4);
                        app.totals = ChainTotals::compute(&app.rows);
                        app.status = status_label;
                        if !app.centered_once {
                            app.center_on_atm();
                            app.centered_once = true;
                        }
                    }
                    PollEvent::Error(err) => {
                        // Preserve existing data rows, update status bar with error context
                        if !app.rows.is_empty() {
                            let prefix = if app.status.contains("LIVE NSE") || app.status.contains("Updated") {
                                app.status.clone()
                            } else {
                                format!("Last data retained ({} strikes)", app.rows.len())
                            };
                            app.status = format!("{prefix} | Retrying ({err})");
                        } else {
                            app.status = format!("Connecting: {err}");
                        }
                    }
                }
            }
            Some(key) = key_rx.recv() => {
                if key.kind == KeyEventKind::Press {
                    // Quit on Ctrl+C, q, or Esc
                    if (key.code == KeyCode::Char('c') && key.modifiers.contains(KeyModifiers::CONTROL))
                        || key.code == KeyCode::Char('q')
                        || key.code == KeyCode::Esc
                    {
                        break;
                    }

                    let num_rows = app.rows.len();

                    match key.code {
                        KeyCode::Tab | KeyCode::Char('e') => {
                            app.expanded = !app.expanded;
                        }
                        KeyCode::Char('c') => {
                            app.center_on_atm();
                        }
                        KeyCode::Char('r') => {
                            app.status = String::from("Refreshing...");
                            let _ = refresh_tx.try_send(());
                        }
                        KeyCode::Down | KeyCode::Char('j') => {
                            if num_rows > 0 {
                                let cur_data = app.table_state.selected().map(|s| s / 2).unwrap_or(0);
                                let next_data = if cur_data + 1 < num_rows {
                                    cur_data + 1
                                } else {
                                    0
                                };
                                app.table_state.select(Some(next_data * 2));
                            }
                        }
                        KeyCode::Up | KeyCode::Char('k') => {
                            if num_rows > 0 {
                                let cur_data = app.table_state.selected().map(|s| s / 2).unwrap_or(0);
                                let prev_data = if cur_data == 0 {
                                    num_rows - 1
                                } else {
                                    cur_data - 1
                                };
                                app.table_state.select(Some(prev_data * 2));
                            }
                        }
                        KeyCode::PageDown | KeyCode::Char('d') => {
                            if num_rows > 0 {
                                let cur_data = app.table_state.selected().map(|s| s / 2).unwrap_or(0);
                                let next_data = (cur_data + 10).min(num_rows - 1);
                                app.table_state.select(Some(next_data * 2));
                            }
                        }
                        KeyCode::PageUp | KeyCode::Char('u') => {
                            if num_rows > 0 {
                                let cur_data = app.table_state.selected().map(|s| s / 2).unwrap_or(0);
                                let prev_data = cur_data.saturating_sub(10);
                                app.table_state.select(Some(prev_data * 2));
                            }
                        }
                        KeyCode::Home | KeyCode::Char('g') => {
                            if num_rows > 0 {
                                app.table_state.select(Some(0));
                            }
                        }
                        KeyCode::End | KeyCode::Char('G') => {
                            if num_rows > 0 {
                                let last = num_rows.saturating_sub(1);
                                app.table_state.select(Some(last * 2));
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    Ok(())
}

fn current_time_str() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let secs = now % 60;
    let mins = (now / 60) % 60;
    let hours = ((now / 3600) + 5) % 24; // Approximate IST (+5:30) or UTC representation
    let ist_mins = (mins + 30) % 60;
    let ist_hours = if mins + 30 >= 60 { (hours + 1) % 24 } else { hours };
    format!("{:02}:{:02}:{:02} IST", ist_hours, ist_mins, secs)
}
