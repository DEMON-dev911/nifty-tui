use anyhow::Result;
use axum::{
    extract::{Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::get,
    Json, Router,
};
use chrono::Utc;
use futures_util::stream::Stream;
use nifty_tui::model::{ChainTotals, OptionChainResponse, RowFlash, StrikeRow};
use nifty_tui::nse::{MockMarket, NseClient};
use serde::Deserialize;
use std::{
    convert::Infallible,
    env,
    net::SocketAddr,
    path::Path,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::{broadcast, mpsc, RwLock};
use tokio_stream::{wrappers::BroadcastStream, StreamExt};
use tower_http::{
    compression::CompressionLayer,
    cors::{Any, CorsLayer},
    services::ServeDir,
    trace::TraceLayer,
};

#[derive(Clone)]
struct AppState {
    cache: Arc<RwLock<OptionChainResponse>>,
    tx: broadcast::Sender<OptionChainResponse>,
    refresh_tx: mpsc::Sender<()>,
    start_time: Instant,
    is_mock: bool,
}

#[derive(Deserialize)]
struct OptionChainQuery {
    mock: Option<bool>,
    refresh: Option<u8>,
    #[allow(dead_code)]
    expiry: Option<String>,
}

#[derive(serde::Serialize)]
struct HealthResponse {
    status: &'static str,
    uptime_secs: u64,
    rows: usize,
    spot: f64,
    expiry: String,
    mode: String,
    is_stale: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "nifty_web=info,tower_http=info".into()),
        )
        .init();

    let mut args = env::args().skip(1);
    let mut is_mock = false;
    let mut interval_secs = 3u64;
    let mut port = 8080u16;

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--mock" | "-m" => is_mock = true,
            "--interval" | "-i" => {
                if let Some(val) = args.next() {
                    interval_secs = val.parse::<u64>().unwrap_or(3).max(1);
                }
            }
            "--port" | "-p" => {
                if let Some(val) = args.next() {
                    port = val.parse::<u16>().unwrap_or(8080);
                }
            }
            _ => {}
        }
    }

    if let Ok(env_interval) = env::var("POLL_INTERVAL_SECS") {
        if let Ok(p) = env_interval.parse::<u64>() {
            interval_secs = p.max(1);
        }
    }

    if let Ok(env_port) = env::var("PORT") {
        if let Ok(p) = env_port.parse::<u16>() {
            port = p;
        }
    }

    tracing::info!(
        "Starting nifty-web on port {} (mode: {}, poll interval: {}s)",
        port,
        if is_mock { "simulation/mock" } else { "live NSE" },
        interval_secs
    );

    // Initial default seed payload
    let mut initial_mock = MockMarket::new();
    let (seed_spot, seed_expiry, seed_rows) = initial_mock.next_snapshot();
    let seed_totals = ChainTotals::compute(&seed_rows);
    let initial_response = OptionChainResponse {
        spot: seed_spot,
        spot_change: 0.0,
        spot_change_pct: 0.0,
        prev_close: seed_spot,
        expiry: seed_expiry.clone(),
        expiries: vec![seed_expiry],
        updated_at: Utc::now().to_rfc3339(),
        rows: seed_rows,
        totals: seed_totals,
        status: if is_mock {
            "Simulated ticks active".to_string()
        } else {
            "Connecting to live NSE...".to_string()
        },
        is_stale: false,
        mode: if is_mock {
            "mock".to_string()
        } else {
            "live".to_string()
        },
    };

    let cache = Arc::new(RwLock::new(initial_response));
    let (tx, _rx) = broadcast::channel::<OptionChainResponse>(64);
    let (refresh_tx, mut refresh_rx) = mpsc::channel::<()>(8);

    // Background poller task
    let poller_cache = Arc::clone(&cache);
    let poller_tx = tx.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(interval_secs));
        let mut mock_market = if is_mock {
            Some(initial_mock)
        } else {
            None
        };

        let nse_client = if !is_mock {
            match NseClient::new() {
                Ok(c) => {
                    let _ = c.init_session().await;
                    Some(c)
                }
                Err(e) => {
                    tracing::error!("Failed to initialize NSE client: {e}");
                    None
                }
            }
        } else {
            None
        };

        let mut prev_spot = seed_spot;

        loop {
            tokio::select! {
                _ = interval.tick() => {}
                Some(_) = refresh_rx.recv() => {
                    tracing::info!("Manual refresh triggered in background poller");
                }
            }

            if let Some(ref mut market) = mock_market {
                let (spot, expiry, rows) = market.next_snapshot();
                let totals = ChainTotals::compute(&rows);
                let spot_change = ((spot - prev_spot) * 100.0).round() / 100.0;
                let spot_change_pct = if prev_spot > 0.0 {
                    ((spot_change / prev_spot) * 10000.0).round() / 100.0
                } else {
                    0.0
                };

                let resp = OptionChainResponse {
                    spot,
                    spot_change,
                    spot_change_pct,
                    prev_close: prev_spot,
                    expiry: expiry.clone(),
                    expiries: vec![expiry],
                    updated_at: Utc::now().to_rfc3339(),
                    rows,
                    totals,
                    status: "Simulation active".to_string(),
                    is_stale: false,
                    mode: "mock".to_string(),
                };

                {
                    let mut lock = poller_cache.write().await;
                    *lock = resp.clone();
                }
                let _ = poller_tx.send(resp);
            } else if let Some(ref client) = nse_client {
                match client.fetch_nifty().await {
                    Ok((spot, expiry, incoming_rows)) => {
                        let spot_change = ((spot - prev_spot) * 100.0).round() / 100.0;
                        let spot_change_pct = if prev_spot > 0.0 {
                            ((spot_change / prev_spot) * 10000.0).round() / 100.0
                        } else {
                            0.0
                        };
                        prev_spot = spot;

                        let mut lock = poller_cache.write().await;
                        merge_strike_rows(&mut lock.rows, incoming_rows);
                        let totals = ChainTotals::compute(&lock.rows);

                        let mut expiries = lock.expiries.clone();
                        if !expiries.contains(&expiry) {
                            expiries.insert(0, expiry.clone());
                        }

                        let resp = OptionChainResponse {
                            spot,
                            spot_change,
                            spot_change_pct,
                            prev_close: prev_spot,
                            expiry,
                            expiries,
                            updated_at: Utc::now().to_rfc3339(),
                            rows: lock.rows.clone(),
                            totals,
                            status: "Live NSE feed active".to_string(),
                            is_stale: false,
                            mode: "live".to_string(),
                        };

                        *lock = resp.clone();
                        let _ = poller_tx.send(resp);
                    }
                    Err(e) => {
                        tracing::warn!("NSE fetch failed: {e}. Retaining last valid cache.");
                        let mut lock = poller_cache.write().await;
                        lock.is_stale = true;
                        lock.status = format!("Live feed reconnecting: {e}");
                        let _ = poller_tx.send(lock.clone());
                    }
                }
            }
        }
    });

    let state = AppState {
        cache,
        tx,
        refresh_tx,
        start_time: Instant::now(),
        is_mock,
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let mut app = Router::new()
        .route("/api/option-chain", get(get_option_chain))
        .route("/api/stream", get(get_stream))
        .route("/health", get(get_health))
        .layer(cors)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    // If web/dist exists (production frontend build), serve static files
    let dist_path = Path::new("web/dist");
    if dist_path.exists() {
        tracing::info!("Serving built static files from web/dist");
        let serve_dir = ServeDir::new(dist_path).append_index_html_on_directories(true);
        app = app.fallback_service(serve_dir);
    }

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("Server listening on http://127.0.0.1:{}", port);

    axum::serve(listener, app).await?;
    Ok(())
}

fn merge_strike_rows(existing: &mut Vec<StrikeRow>, incoming: Vec<StrikeRow>) {
    if existing.is_empty() {
        *existing = incoming;
        return;
    }

    use std::collections::HashMap;
    let mut map: HashMap<i64, StrikeRow> = existing
        .drain(..)
        .map(|r| ((r.strike * 100.0).round() as i64, r))
        .collect();

    for mut new_row in incoming {
        let key = (new_row.strike * 100.0).round() as i64;
        if let Some(mut old_row) = map.remove(&key) {
            let new_ce = new_row.ce.clone();
            let new_pe = new_row.pe.clone();
            old_row.apply_update(new_ce, new_pe, 4);
            map.insert(key, old_row);
        } else {
            new_row.flash = RowFlash::default();
            map.insert(key, new_row);
        }
    }

    let mut merged: Vec<StrikeRow> = map.into_values().collect();
    merged.sort_by(|a, b| a.strike.partial_cmp(&b.strike).unwrap_or(std::cmp::Ordering::Equal));
    *existing = merged;
}

async fn get_option_chain(
    State(state): State<AppState>,
    Query(query): Query<OptionChainQuery>,
) -> Response {
    if let Some(1) = query.refresh {
        let _ = state.refresh_tx.try_send(());
    }

    let is_mock_req = query.mock.unwrap_or(state.is_mock);

    if is_mock_req && !state.is_mock {
        // One-off snapshot generation for mock test query
        let mut mock = MockMarket::new();
        let (spot, expiry, rows) = mock.next_snapshot();
        let totals = ChainTotals::compute(&rows);
        let resp = OptionChainResponse {
            spot,
            spot_change: 0.0,
            spot_change_pct: 0.0,
            prev_close: spot,
            expiry: expiry.clone(),
            expiries: vec![expiry],
            updated_at: Utc::now().to_rfc3339(),
            rows,
            totals,
            status: "Simulated mock snapshot".to_string(),
            is_stale: false,
            mode: "mock".to_string(),
        };
        return (
            [(header::CACHE_CONTROL, HeaderValue::from_static("no-store"))],
            Json(resp),
        )
            .into_response();
    }

    let data = state.cache.read().await.clone();
    (
        [(header::CACHE_CONTROL, HeaderValue::from_static("no-store"))],
        Json(data),
    )
        .into_response()
}

async fn get_stream(
    State(state): State<AppState>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(data) => {
            if let Ok(json_str) = serde_json::to_string(&data) {
                Some(Ok(Event::default().data(json_str)))
            } else {
                None
            }
        }
        Err(_) => None,
    });

    Sse::new(stream).keep_alive(KeepAlive::default())
}

async fn get_health(State(state): State<AppState>) -> (StatusCode, Json<HealthResponse>) {
    let cache = state.cache.read().await;
    let resp = HealthResponse {
        status: "ok",
        uptime_secs: state.start_time.elapsed().as_secs(),
        rows: cache.rows.len(),
        spot: cache.spot,
        expiry: cache.expiry.clone(),
        mode: cache.mode.clone(),
        is_stale: cache.is_stale,
    };
    (StatusCode::OK, Json(resp))
}
