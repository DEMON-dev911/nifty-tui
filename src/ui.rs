use crate::model::{format_indian, ChainTotals, FlashDir, StrikeRow};
use ratatui::{
    layout::{Alignment, Constraint, Direction, Layout},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Cell, Paragraph, Row, Table, TableState},
    Frame,
};

pub struct AppState {
    pub spot: f64,
    pub expiry: String,
    pub rows: Vec<StrikeRow>,
    pub totals: ChainTotals,
    pub expanded: bool,
    pub table_state: TableState,
    pub status: String,
    pub centered_once: bool,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            spot: 0.0,
            expiry: String::from("-"),
            rows: Vec::new(),
            totals: ChainTotals::default(),
            expanded: false,
            table_state: TableState::default(),
            status: String::from("Connecting to NSE..."),
            centered_once: false,
        }
    }

    pub fn atm_index(&self) -> Option<usize> {
        if self.rows.is_empty() {
            return None;
        }
        self.rows
            .iter()
            .enumerate()
            .min_by(|(_, a), (_, b)| {
                let da = (a.strike - self.spot).abs();
                let db = (b.strike - self.spot).abs();
                da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(idx, _)| idx)
    }

    pub fn center_on_atm(&mut self) {
        if let Some(idx) = self.atm_index() {
            // Target the actual data row index (idx * 2) due to horizontal dividers
            self.table_state.select(Some(idx * 2));
        }
    }
}

fn grid_style() -> Style {
    Style::default().fg(Color::Rgb(65, 75, 92))
}

fn flash_style(flash: Option<(FlashDir, u8)>, base_fg: Color) -> Style {
    match flash {
        Some((FlashDir::Up, _)) => Style::default()
            .fg(Color::Black)
            .bg(Color::Green)
            .add_modifier(Modifier::BOLD),
        Some((FlashDir::Down, _)) => Style::default()
            .fg(Color::White)
            .bg(Color::Red)
            .add_modifier(Modifier::BOLD),
        None => Style::default().fg(base_fg),
    }
}

fn cell_num(text: String, style: Style) -> Cell<'static> {
    Cell::from(Line::from(Span::styled(format!(" {text} "), style)).alignment(Alignment::Right))
}

fn cell_center(text: String, style: Style) -> Cell<'static> {
    Cell::from(Line::from(Span::styled(format!(" {text} "), style)).alignment(Alignment::Center))
}

/// Computes exact rendered width per column from available inner table width
/// so horizontal grid dividers match column widths at any terminal size.
pub fn resolve_column_widths(inner_width: u16, constraints: &[Constraint], spacing: u16) -> Vec<usize> {
    let cols = constraints.len();
    if cols == 0 {
        return Vec::new();
    }
    let total_spacing = spacing.saturating_mul((cols.saturating_sub(1)) as u16);
    let usable = inner_width.saturating_sub(total_spacing) as usize;

    let mut widths = vec![1usize; cols];
    let mut fixed_sum = 0usize;
    let mut fill_weights = vec![0u16; cols];

    for (i, c) in constraints.iter().enumerate() {
        match *c {
            Constraint::Min(m) => {
                let w = (m as usize).max(1);
                widths[i] = w;
                fixed_sum += w;
                fill_weights[i] = 1;
            }
            Constraint::Length(l) => {
                let w = (l as usize).max(1);
                widths[i] = w;
                fixed_sum += w;
            }
            Constraint::Percentage(p) => {
                let w = ((usable * p as usize) / 100).max(1);
                widths[i] = w;
                fixed_sum += w;
            }
            Constraint::Fill(weight) => {
                fill_weights[i] = weight.max(1);
            }
            _ => {
                widths[i] = 8;
                fixed_sum += 8;
            }
        }
    }

    if usable > fixed_sum {
        let extra = usable - fixed_sum;
        let total_weight: usize = fill_weights.iter().map(|&w| w as usize).sum();
        if total_weight > 0 {
            let mut distributed = 0usize;
            for i in 0..cols {
                if fill_weights[i] > 0 {
                    let add = if i == cols - 1 {
                        extra.saturating_sub(distributed)
                    } else {
                        (extra * fill_weights[i] as usize) / total_weight
                    };
                    widths[i] += add;
                    distributed += add;
                }
            }
        }
    }

    widths
}

pub fn render_ui(frame: &mut Frame, app: &mut AppState) {
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(3), // Header bar
            Constraint::Length(1), // CALLS / STRIKE / PUTS banner
            Constraint::Min(6),    // Excel-style grid table
            Constraint::Length(3), // Pinned Live Totals footer
            Constraint::Length(1), // Controls footer
        ])
        .split(frame.area());

    let mode = if app.expanded {
        "EXPANDED"
    } else {
        "COMPACT"
    };

    let header = Paragraph::new(format!(
        " NIFTY 50: {:.2}  │  Expiry: {}  │  Mode: {}  │  {}",
        app.spot, app.expiry, mode, app.status
    ))
    .style(Style::default().fg(Color::Cyan).add_modifier(Modifier::BOLD))
    .block(
        Block::default()
            .borders(Borders::ALL)
            .border_style(grid_style())
            .title(" nifty-tui ⚡ Excel Grid "),
    );
    frame.render_widget(header, chunks[0]);

    let banner = if !app.expanded {
        Line::from(vec![
            Span::styled(
                "◄─────────────── CALLS ───────────────►",
                Style::default()
                    .fg(Color::LightBlue)
                    .add_modifier(Modifier::BOLD),
            ),
            Span::styled(" │ ", grid_style()),
            Span::styled(
                "STRIKE",
                Style::default()
                    .fg(Color::Cyan)
                    .add_modifier(Modifier::BOLD),
            ),
            Span::styled(" │ ", grid_style()),
            Span::styled(
                "◄─────────────── PUTS ────────────────►",
                Style::default()
                    .fg(Color::LightMagenta)
                    .add_modifier(Modifier::BOLD),
            ),
        ])
    } else {
        Line::from(vec![
            Span::styled(
                "◄──────────────────────── CALLS ────────────────────────►",
                Style::default()
                    .fg(Color::LightBlue)
                    .add_modifier(Modifier::BOLD),
            ),
            Span::styled(" │ ", grid_style()),
            Span::styled(
                "STRIKE",
                Style::default()
                    .fg(Color::Cyan)
                    .add_modifier(Modifier::BOLD),
            ),
            Span::styled(" │ ", grid_style()),
            Span::styled(
                "◄──────────────────────── PUTS ─────────────────────────►",
                Style::default()
                    .fg(Color::LightMagenta)
                    .add_modifier(Modifier::BOLD),
            ),
        ])
    };
    frame.render_widget(Paragraph::new(banner).alignment(Alignment::Center), chunks[1]);

    let atm_idx = app.atm_index();

    let (headers, constraints): (Vec<&str>, Vec<Constraint>) = if !app.expanded {
        (
            vec![
                "CALL OI",
                "CHG OI",
                "VOLUME",
                "STRIKE",
                "VOLUME",
                "CHG OI",
                "PUT OI",
            ],
            vec![
                Constraint::Min(12),
                Constraint::Min(11),
                Constraint::Min(12),
                Constraint::Min(9),
                Constraint::Min(12),
                Constraint::Min(11),
                Constraint::Min(12),
            ],
        )
    } else {
        (
            vec![
                "OI", "CHG OI", "VOL", "IV", "LTP", "CHNG", "BID", "ASK",
                "STRIKE",
                "BID", "ASK", "CHNG", "LTP", "IV", "VOL", "CHG OI", "OI",
            ],
            vec![
                Constraint::Min(11), Constraint::Min(10), Constraint::Min(11),
                Constraint::Min(7),  Constraint::Min(8),  Constraint::Min(8),
                Constraint::Min(8),  Constraint::Min(8),
                Constraint::Min(9),
                Constraint::Min(8),  Constraint::Min(8),  Constraint::Min(8),
                Constraint::Min(8),  Constraint::Min(7),  Constraint::Min(11),
                Constraint::Min(10), Constraint::Min(11),
            ],
        )
    };

    let spacing = 1u16;
    let inner_width = chunks[2].width.saturating_sub(2); // account for left/right borders
    let resolved_widths = resolve_column_widths(inner_width, &constraints, spacing);

    let header_cells: Vec<Cell> = headers
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let is_strike = *h == "STRIKE";
            let style = if is_strike {
                Style::default()
                    .fg(Color::Cyan)
                    .bg(Color::Rgb(22, 34, 48))
                    .add_modifier(Modifier::BOLD)
            } else {
                Style::default()
                    .fg(Color::Yellow)
                    .bg(Color::Rgb(26, 30, 38))
                    .add_modifier(Modifier::BOLD)
            };
            if i == headers.len() / 2 {
                cell_center((*h).to_string(), style)
            } else {
                cell_num((*h).to_string(), style)
            }
        })
        .collect();

    let header_row = Row::new(header_cells).height(1);

    let mut table_rows: Vec<Row> = Vec::with_capacity(app.rows.len() * 2);

    for (idx, r) in app.rows.iter().enumerate() {
        let is_atm = Some(idx) == atm_idx;
        let row_bg = if is_atm {
            Color::Rgb(18, 46, 58)
        } else {
            Color::Reset
        };

        let ce_chg_fg = if r.ce.chng_in_oi >= 0 {
            Color::Green
        } else {
            Color::Red
        };
        let pe_chg_fg = if r.pe.chng_in_oi >= 0 {
            Color::Green
        } else {
            Color::Red
        };

        let strike_style = Style::default()
            .fg(Color::Cyan)
            .bg(if is_atm {
                Color::Rgb(14, 62, 78)
            } else {
                Color::Rgb(20, 26, 34)
            })
            .add_modifier(Modifier::BOLD);

        let cells = if !app.expanded {
            vec![
                cell_num(
                    format_indian(r.ce.oi),
                    flash_style(r.flash.ce_oi, Color::White),
                ),
                cell_num(
                    format_indian(r.ce.chng_in_oi),
                    flash_style(r.flash.ce_chng_oi, ce_chg_fg),
                ),
                cell_num(
                    format_indian(r.ce.volume),
                    flash_style(r.flash.ce_vol, Color::Gray),
                ),
                cell_center(format!("{:.0}", r.strike), strike_style),
                cell_num(
                    format_indian(r.pe.volume),
                    flash_style(r.flash.pe_vol, Color::Gray),
                ),
                cell_num(
                    format_indian(r.pe.chng_in_oi),
                    flash_style(r.flash.pe_chng_oi, pe_chg_fg),
                ),
                cell_num(
                    format_indian(r.pe.oi),
                    flash_style(r.flash.pe_oi, Color::White),
                ),
            ]
        } else {
            vec![
                cell_num(
                    format_indian(r.ce.oi),
                    flash_style(r.flash.ce_oi, Color::White),
                ),
                cell_num(
                    format_indian(r.ce.chng_in_oi),
                    flash_style(r.flash.ce_chng_oi, ce_chg_fg),
                ),
                cell_num(
                    format_indian(r.ce.volume),
                    flash_style(r.flash.ce_vol, Color::Gray),
                ),
                cell_num(format!("{:.1}", r.ce.iv), Style::default().fg(Color::DarkGray)),
                cell_num(format!("{:.2}", r.ce.ltp), Style::default().fg(Color::White)),
                cell_num(
                    format!("{:+.2}", r.ce.chng),
                    Style::default().fg(if r.ce.chng >= 0.0 {
                        Color::Green
                    } else {
                        Color::Red
                    }),
                ),
                cell_num(format!("{:.2}", r.ce.bid), Style::default().fg(Color::Gray)),
                cell_num(format!("{:.2}", r.ce.ask), Style::default().fg(Color::Gray)),
                cell_center(format!("{:.0}", r.strike), strike_style),
                cell_num(format!("{:.2}", r.pe.bid), Style::default().fg(Color::Gray)),
                cell_num(format!("{:.2}", r.pe.ask), Style::default().fg(Color::Gray)),
                cell_num(
                    format!("{:+.2}", r.pe.chng),
                    Style::default().fg(if r.pe.chng >= 0.0 {
                        Color::Green
                    } else {
                        Color::Red
                    }),
                ),
                cell_num(format!("{:.2}", r.pe.ltp), Style::default().fg(Color::White)),
                cell_num(format!("{:.1}", r.pe.iv), Style::default().fg(Color::DarkGray)),
                cell_num(
                    format_indian(r.pe.volume),
                    flash_style(r.flash.pe_vol, Color::Gray),
                ),
                cell_num(
                    format_indian(r.pe.chng_in_oi),
                    flash_style(r.flash.pe_chng_oi, pe_chg_fg),
                ),
                cell_num(
                    format_indian(r.pe.oi),
                    flash_style(r.flash.pe_oi, Color::White),
                ),
            ]
        };

        table_rows.push(Row::new(cells).height(1).style(Style::default().bg(row_bg)));

        let divider_cells: Vec<Cell> = resolved_widths
            .iter()
            .map(|&w| Cell::from(Line::from(Span::styled("─".repeat(w), grid_style()))))
            .collect();
        table_rows.push(Row::new(divider_cells).height(1));
    }

    let table = Table::new(table_rows, constraints)
        .header(header_row)
        .column_spacing(spacing)
        .block(
            Block::default()
                .borders(Borders::ALL)
                .border_style(grid_style()),
        )
        .row_highlight_style(
            Style::default()
                .bg(Color::Rgb(35, 42, 56))
                .add_modifier(Modifier::BOLD),
        );

    frame.render_stateful_widget(table, chunks[2], &mut app.table_state);

    let totals_line = format!(
        " TOTALS  │  CALL OI: {} ({:+})  Vol: {}   ║   PCR: {:.2}   ║   PUT OI: {} ({:+})  Vol: {}",
        format_indian(app.totals.ce_oi),
        app.totals.ce_chng_oi,
        format_indian(app.totals.ce_vol),
        app.totals.pcr,
        format_indian(app.totals.pe_oi),
        app.totals.pe_chng_oi,
        format_indian(app.totals.pe_vol),
    );
    let totals_widget = Paragraph::new(totals_line)
        .style(Style::default().fg(Color::White).add_modifier(Modifier::BOLD))
        .block(
            Block::default()
                .borders(Borders::ALL)
                .border_style(grid_style())
                .title(" Live Sums "),
        );
    frame.render_widget(totals_widget, chunks[3]);

    let footer = Paragraph::new(
        " [Tab/e] Compact/Expanded   [↑/↓ or j/k] Scroll   [PgUp/PgDn] Page   [c] Center ATM   [r] Refresh   [q] Quit",
    )
    .style(Style::default().fg(Color::DarkGray));
    frame.render_widget(footer, chunks[4]);
}
