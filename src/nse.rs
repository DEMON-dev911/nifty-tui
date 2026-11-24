use crate::model::{RowFlash, SideData, StrikeRow};
use anyhow::{anyhow, Result};
use reqwest::{header, Client};
use serde_json::Value;
use std::{path::Path, time::Duration};

pub struct NseClient {
    client: Client,
}

impl NseClient {
    #[allow(dead_code)]
    pub fn new() -> Result<Self> {
        Self::new_with_cookie(None)
    }

    pub fn new_with_cookie(cookie: Option<String>) -> Result<Self> {
        let mut headers = header::HeaderMap::new();
        headers.insert(
            header::USER_AGENT,
            header::HeaderValue::from_static(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            ),
        );
        headers.insert(
            header::ACCEPT,
            header::HeaderValue::from_static("application/json, text/plain, */*"),
        );
        headers.insert(
            header::ACCEPT_LANGUAGE,
            header::HeaderValue::from_static("en-US,en;q=0.9"),
        );
        headers.insert(
            header::REFERER,
            header::HeaderValue::from_static("https://www.nseindia.com/option-chain"),
        );
        headers.insert(
            header::HeaderName::from_static("sec-ch-ua"),
            header::HeaderValue::from_static("\"Google Chrome\";v=\"131\", \"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\""),
        );
        headers.insert(
            header::HeaderName::from_static("sec-ch-ua-mobile"),
            header::HeaderValue::from_static("?0"),
        );
        headers.insert(
            header::HeaderName::from_static("sec-ch-ua-platform"),
            header::HeaderValue::from_static("\"macOS\""),
        );
        headers.insert(
            header::HeaderName::from_static("sec-fetch-site"),
            header::HeaderValue::from_static("same-origin"),
        );
        headers.insert(
            header::HeaderName::from_static("sec-fetch-mode"),
            header::HeaderValue::from_static("cors"),
        );
        headers.insert(
            header::HeaderName::from_static("sec-fetch-dest"),
            header::HeaderValue::from_static("empty"),
        );
        headers.insert(
            header::CONNECTION,
            header::HeaderValue::from_static("keep-alive"),
        );

        if let Some(cookie_str) = cookie {
            let trimmed = cookie_str.trim();
            if !trimmed.is_empty() {
                if let Ok(val) = header::HeaderValue::from_str(trimmed) {
                    headers.insert(header::COOKIE, val);
                }
            }
        }

        let client = Client::builder()
            .cookie_store(true)
            .default_headers(headers)
            .timeout(Duration::from_secs(12))
            .build()?;

        Ok(Self { client })
    }

    pub async fn init_session(&self) -> Result<()> {
        let _ = self.client.get("https://www.nseindia.com").send().await;
        let _ = self
            .client
            .get("https://www.nseindia.com/option-chain")
            .send()
            .await?;
        Ok(())
    }

    pub async fn fetch_nifty(&self) -> Result<(f64, String, Vec<StrikeRow>)> {
        let url = "https://www.nseindia.com/api/option-chain-indices?symbol=NIFTY";
        let resp = self.client.get(url).send().await?;
        let status = resp.status().as_u16();

        if status == 401 || status == 403 {
            self.init_session().await?;
            let retry_resp = self.client.get(url).send().await?;
            let text = retry_resp.text().await?;
            if text.trim_start().starts_with('<') {
                return Err(anyhow!("NSE HTML challenge (pass --cookie from browser or use --file)"));
            }
            let json: Value = serde_json::from_str(&text)
                .map_err(|_| anyhow!("NSE HTML challenge (pass --cookie from browser or use --file)"))?;
            return parse_nse_json(&json);
        }

        let text = resp.text().await?;
        if text.trim_start().starts_with('<') {
            return Err(anyhow!("NSE HTML challenge (pass --cookie from browser or use --file)"));
        }
        let json: Value = serde_json::from_str(&text)
            .map_err(|_| anyhow!("NSE HTML challenge (pass --cookie from browser or use --file)"))?;
        parse_nse_json(&json)
    }
}

pub fn fetch_from_file(path: &Path) -> Result<(f64, String, Vec<StrikeRow>)> {
    let content = std::fs::read_to_string(path)
        .map_err(|e| anyhow!("Failed to read file {}: {e}", path.display()))?;
    let json: Value = serde_json::from_str(&content)
        .map_err(|e| anyhow!("Failed to parse JSON in {}: {e}", path.display()))?;
    parse_nse_json(&json)
}

fn parse_side(v: Option<&Value>) -> SideData {
    let Some(obj) = v else {
        return SideData::default();
    };
    SideData {
        oi: obj["openInterest"].as_f64().unwrap_or(0.0) as i64,
        chng_in_oi: obj["changeinOpenInterest"].as_f64().unwrap_or(0.0) as i64,
        volume: obj["totalTradedVolume"].as_f64().unwrap_or(0.0) as i64,
        iv: obj["impliedVolatility"].as_f64().unwrap_or(0.0),
        ltp: obj["lastPrice"].as_f64().unwrap_or(0.0),
        chng: obj["change"].as_f64().unwrap_or(0.0),
        bid_qty: obj["bidQty"].as_f64().unwrap_or(0.0) as i64,
        bid: obj["bidprice"].as_f64().unwrap_or(0.0),
        ask: obj["askPrice"].as_f64().unwrap_or(0.0),
        ask_qty: obj["askQty"].as_f64().unwrap_or(0.0) as i64,
    }
}

pub fn parse_nse_json(json: &Value) -> Result<(f64, String, Vec<StrikeRow>)> {
    let spot = json["records"]["underlyingValue"]
        .as_f64()
        .or_else(|| json["filtered"]["data"][0]["CE"]["underlyingValue"].as_f64())
        .or_else(|| json["filtered"]["data"][0]["PE"]["underlyingValue"].as_f64())
        .ok_or_else(|| anyhow!("Missing records.underlyingValue in NSE payload"))?;

    let nearest_expiry = json["records"]["expiryDates"][0]
        .as_str()
        .or_else(|| json["filtered"]["data"][0]["expiryDate"].as_str())
        .unwrap_or("NEAREST")
        .to_string();

    let mut rows = Vec::new();
    let data_slice = json["records"]["data"]
        .as_array()
        .or_else(|| json["filtered"]["data"].as_array());

    if let Some(data) = data_slice {
        for item in data {
            if item["expiryDate"].as_str() != Some(nearest_expiry.as_str()) {
                continue;
            }
            let strike = item["strikePrice"].as_f64().unwrap_or(0.0);
            rows.push(StrikeRow {
                strike,
                ce: parse_side(item.get("CE")),
                pe: parse_side(item.get("PE")),
                flash: RowFlash::default(),
            });
        }
    }

    if rows.is_empty() {
        return Err(anyhow!("Parsed 0 option chain rows for expiry {nearest_expiry}"));
    }

    rows.sort_by(|a, b| a.strike.partial_cmp(&b.strike).unwrap_or(std::cmp::Ordering::Equal));
    Ok((spot, nearest_expiry, rows))
}

pub struct MockMarket {
    rng: u64,
    pub spot: f64,
    pub expiry: String,
    rows: Vec<StrikeRow>,
    ce_base_ltp: Vec<f64>,
    pe_base_ltp: Vec<f64>,
}

impl MockMarket {
    pub fn new() -> Self {
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9E37_79B9_7F4A_7C15);
        let mut m = Self {
            rng: seed | 1,
            spot: 25_349.65,
            expiry: String::from("26-Nov-2026"),
            rows: Vec::with_capacity(101),
            ce_base_ltp: Vec::with_capacity(101),
            pe_base_ltp: Vec::with_capacity(101),
        };
        m.init_chain();
        m
    }

    fn next_u64(&mut self) -> u64 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        self.rng
    }

    fn next_range(&mut self, min: i64, max: i64) -> i64 {
        if max <= min {
            return min;
        }
        let span = (max - min + 1) as u64;
        min + (self.next_u64() % span) as i64
    }

    fn round_tick(val: f64) -> f64 {
        ((val * 20.0).round() / 20.0).max(0.05)
    }

    fn init_chain(&mut self) {
        // 101 strikes: 22,850 to 27,850 in steps of 50
        for i in 0..101 {
            let strike = 22_850.0 + (i as f64) * 50.0;
            let dist = (strike - self.spot).abs();
            let proximity = (-dist / 900.0).exp();
            let round_bonus = if (strike as i64) % 500 == 0 {
                2.2
            } else if (strike as i64) % 100 == 0 {
                1.35
            } else {
                0.75
            };

            let ce_oi = ((180_000.0 * proximity * round_bonus) as i64 + self.next_range(500, 18_000)).max(50);
            let pe_oi = ((195_000.0 * proximity * round_bonus) as i64 + self.next_range(500, 18_000)).max(50);

            let ce_chg_oi = self.next_range(-(ce_oi / 4), ce_oi / 3);
            let pe_chg_oi = self.next_range(-(pe_oi / 4), pe_oi / 3);

            let ce_vol = ce_oi * self.next_range(12, 45);
            let pe_vol = pe_oi * self.next_range(12, 45);

            let iv_base = 11.8 + (dist / 2500.0).powf(1.3) * 18.0;
            let ce_iv = ((iv_base + (self.next_range(-40, 40) as f64) * 0.01) * 100.0).round() / 100.0;
            let pe_iv = ((iv_base + 0.35 + (self.next_range(-40, 40) as f64) * 0.01) * 100.0).round() / 100.0;

            let time_val = 210.0 * (-dist / 650.0).exp();
            let ce_ltp = Self::round_tick((self.spot - strike).max(0.0) + time_val);
            let pe_ltp = Self::round_tick((strike - self.spot).max(0.0) + time_val);

            let ce_open = Self::round_tick(ce_ltp * (1.0 + (self.next_range(-18, 22) as f64) * 0.01));
            let pe_open = Self::round_tick(pe_ltp * (1.0 + (self.next_range(-22, 18) as f64) * 0.01));
            self.ce_base_ltp.push(ce_open);
            self.pe_base_ltp.push(pe_open);

            let ce_bid = Self::round_tick(ce_ltp - 0.05);
            let ce_ask = Self::round_tick(ce_ltp + 0.05);
            let pe_bid = Self::round_tick(pe_ltp - 0.05);
            let pe_ask = Self::round_tick(pe_ltp + 0.05);

            let ce_bid_qty = self.next_range(1, 40) * 75;
            let ce_ask_qty = self.next_range(1, 40) * 75;
            let pe_bid_qty = self.next_range(1, 40) * 75;
            let pe_ask_qty = self.next_range(1, 40) * 75;

            self.rows.push(StrikeRow {
                strike,
                ce: SideData {
                    oi: ce_oi,
                    chng_in_oi: ce_chg_oi,
                    volume: ce_vol,
                    iv: ce_iv,
                    ltp: ce_ltp,
                    chng: ((ce_ltp - ce_open) * 100.0).round() / 100.0,
                    bid_qty: ce_bid_qty,
                    bid: ce_bid,
                    ask: ce_ask,
                    ask_qty: ce_ask_qty,
                },
                pe: SideData {
                    oi: pe_oi,
                    chng_in_oi: pe_chg_oi,
                    volume: pe_vol,
                    iv: pe_iv,
                    ltp: pe_ltp,
                    chng: ((pe_ltp - pe_open) * 100.0).round() / 100.0,
                    bid_qty: pe_bid_qty,
                    bid: pe_bid,
                    ask: pe_ask,
                    ask_qty: pe_ask_qty,
                },
                flash: RowFlash::default(),
            });
        }
    }

    pub fn next_snapshot(&mut self) -> (f64, String, Vec<StrikeRow>) {
        let spot_move = (self.next_range(-240, 240) as f64) * 0.05;
        self.spot = ((self.spot + spot_move) * 100.0).round() / 100.0;

        for i in 0..self.rows.len() {
            // Update ~45% of strikes on every tick so activity looks organic
            if self.next_range(0, 99) >= 45 {
                continue;
            }
            let strike = self.rows[i].strike;
            let dist = (strike - self.spot).abs();
            let activity_scale = if dist <= 500.0 {
                4
            } else if dist <= 1500.0 {
                2
            } else {
                1
            };

            // Call side mutation
            let ce_vol_add = self.next_range(75, 4_500 * activity_scale);
            let ce_oi_delta = self.next_range(-650 * activity_scale, 950 * activity_scale);
            let ce_new_oi = (self.rows[i].ce.oi + ce_oi_delta).max(0);
            let ce_actual_delta = ce_new_oi - self.rows[i].ce.oi;

            let ce_delta_sens = if strike < self.spot { 0.65 } else { 0.35 };
            let ce_noise = (self.next_range(-12, 12) as f64) * 0.05;
            let ce_ltp = Self::round_tick(self.rows[i].ce.ltp + spot_move * ce_delta_sens + ce_noise);
            let ce_iv = ((self.rows[i].ce.iv + (self.next_range(-15, 15) as f64) * 0.01)
                .clamp(8.0, 160.0)
                * 100.0)
                .round()
                / 100.0;

            self.rows[i].ce.oi = ce_new_oi;
            self.rows[i].ce.chng_in_oi += ce_actual_delta;
            self.rows[i].ce.volume += ce_vol_add;
            self.rows[i].ce.iv = ce_iv;
            self.rows[i].ce.ltp = ce_ltp;
            self.rows[i].ce.chng = ((ce_ltp - self.ce_base_ltp[i]) * 100.0).round() / 100.0;
            self.rows[i].ce.bid_qty = self.next_range(1, 50) * 75;
            self.rows[i].ce.bid = Self::round_tick(ce_ltp - 0.05);
            self.rows[i].ce.ask = Self::round_tick(ce_ltp + 0.05);
            self.rows[i].ce.ask_qty = self.next_range(1, 50) * 75;

            // Put side mutation
            let pe_vol_add = self.next_range(75, 4_500 * activity_scale);
            let pe_oi_delta = self.next_range(-650 * activity_scale, 950 * activity_scale);
            let pe_new_oi = (self.rows[i].pe.oi + pe_oi_delta).max(0);
            let pe_actual_delta = pe_new_oi - self.rows[i].pe.oi;

            let pe_delta_sens = if strike > self.spot { -0.65 } else { -0.35 };
            let pe_noise = (self.next_range(-12, 12) as f64) * 0.05;
            let pe_ltp = Self::round_tick(self.rows[i].pe.ltp + spot_move * pe_delta_sens + pe_noise);
            let pe_iv = ((self.rows[i].pe.iv + (self.next_range(-15, 15) as f64) * 0.01)
                .clamp(8.0, 160.0)
                * 100.0)
                .round()
                / 100.0;

            self.rows[i].pe.oi = pe_new_oi;
            self.rows[i].pe.chng_in_oi += pe_actual_delta;
            self.rows[i].pe.volume += pe_vol_add;
            self.rows[i].pe.iv = pe_iv;
            self.rows[i].pe.ltp = pe_ltp;
            self.rows[i].pe.chng = ((pe_ltp - self.pe_base_ltp[i]) * 100.0).round() / 100.0;
            self.rows[i].pe.bid_qty = self.next_range(1, 50) * 75;
            self.rows[i].pe.bid = Self::round_tick(pe_ltp - 0.05);
            self.rows[i].pe.ask = Self::round_tick(pe_ltp + 0.05);
            self.rows[i].pe.ask_qty = self.next_range(1, 50) * 75;
        }

        (self.spot, self.expiry.clone(), self.rows.clone())
    }
}

#[allow(dead_code)]
pub fn generate_mock_chain(_tick: u64) -> (f64, String, Vec<StrikeRow>) {
    let mut m = MockMarket::new();
    m.next_snapshot()
}
