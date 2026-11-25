use crate::model::{RowFlash, SideData, StrikeRow};
use anyhow::{anyhow, Result};
use reqwest::{header, Client};
use serde_json::Value;
use std::{
    path::Path,
    process::Command,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub const NSE_COOKIE_JAR: &str = "/tmp/nifty_tui_cookies.txt";
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

pub struct NseClient {
    client: Client,
    user_cookie: Option<String>,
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
            header::HeaderValue::from_static(USER_AGENT),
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
            header::HeaderValue::from_static("https://www.nseindia.in/option-chain"),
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

        if let Some(ref cookie_str) = cookie {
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
            .timeout(Duration::from_secs(10))
            .build()?;

        Ok(Self {
            client,
            user_cookie: cookie,
        })
    }

    pub async fn init_session(&self) -> Result<()> {
        // Try reqwest first
        let _ = self.client.get("https://www.nseindia.in").send().await;
        let _ = self
            .client
            .get("https://www.nseindia.in/option-chain")
            .send()
            .await;

        // If curl is available, also warm up the temporary cookie jar
        let _ = Self::warmup_curl_jar();
        Ok(())
    }

    fn warmup_curl_jar() -> Result<()> {
        let _ = Command::new("curl")
            .args([
                "-s",
                "--compressed",
                "-c",
                NSE_COOKIE_JAR,
                "-b",
                NSE_COOKIE_JAR,
                "-A",
                USER_AGENT,
                "-H",
                "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "-H",
                "Accept-Language: en-US,en;q=0.9",
                "https://www.nseindia.in/option-chain",
                "-o",
                "/dev/null",
            ])
            .status();
        Ok(())
    }

    fn fetch_with_curl(url: &str, user_cookie: Option<&str>) -> Result<String> {
        let mut cmd = Command::new("curl");
        cmd.args([
            "-s",
            "--compressed",
            "--max-time",
            "12",
            "-c",
            NSE_COOKIE_JAR,
            "-b",
            NSE_COOKIE_JAR,
            "-A",
            USER_AGENT,
            "-H",
            "Accept: application/json, text/plain, */*",
            "-H",
            "Accept-Language: en-US,en;q=0.9",
            "-H",
            "Referer: https://www.nseindia.in/option-chain",
            "-H",
            "sec-ch-ua: \"Google Chrome\";v=\"131\", \"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
            "-H",
            "sec-ch-ua-mobile: ?0",
            "-H",
            "sec-ch-ua-platform: \"macOS\"",
            "-H",
            "sec-fetch-site: same-origin",
            "-H",
            "sec-fetch-mode: cors",
            "-H",
            "sec-fetch-dest: empty",
        ]);

        if let Some(c) = user_cookie {
            if !c.trim().is_empty() {
                cmd.args(["-H", &format!("Cookie: {c}")]);
            }
        }

        cmd.arg(url);

        let output = cmd
            .output()
            .map_err(|e| anyhow!("Failed to execute curl: {e}"))?;

        if !output.status.success() {
            return Err(anyhow!(
                "curl failed with exit code: {:?}",
                output.status.code()
            ));
        }

        let body = String::from_utf8(output.stdout)
            .map_err(|e| anyhow!("curl response was not UTF-8: {e}"))?;

        let trimmed = body.trim();
        if trimmed.is_empty() {
            return Err(anyhow!("Empty response from NSE"));
        }

        if trimmed.starts_with('<') {
            return Err(anyhow!("NSE HTML challenge / bot block received"));
        }

        Ok(body)
    }

    pub async fn fetch_nifty(&self) -> Result<(f64, String, Vec<StrikeRow>)> {
        // Step 1: try fetching contract-info via reqwest or curl to read nearest expiry
        let contract_url = "https://www.nseindia.in/api/option-chain-contract-info?symbol=NIFTY";
        let mut expiry_opt: Option<String> = None;

        let req_resp = self.client.get(contract_url).send().await;
        let mut need_curl = false;

        match req_resp {
            Ok(r) => {
                let status = r.status().as_u16();
                if status == 200 {
                    if let Ok(text) = r.text().await {
                        let trimmed = text.trim();
                        if !trimmed.starts_with('<') {
                            if let Ok(cjson) = serde_json::from_str::<Value>(trimmed) {
                                if let Some(exp) = cjson["expiryDates"][0].as_str() {
                                    expiry_opt = Some(exp.to_string());
                                }
                            }
                        } else {
                            need_curl = true;
                        }
                    }
                } else if status == 401 || status == 403 || status == 429 {
                    need_curl = true;
                }
            }
            Err(_) => {
                need_curl = true;
            }
        }

        // Curl fallback for contract-info if reqwest was blocked
        if need_curl || expiry_opt.is_none() {
            let _ = Self::warmup_curl_jar();
            if let Ok(curl_text) = Self::fetch_with_curl(contract_url, self.user_cookie.as_deref()) {
                if let Ok(cjson) = serde_json::from_str::<Value>(&curl_text) {
                    if let Some(exp) = cjson["expiryDates"][0].as_str() {
                        expiry_opt = Some(exp.to_string());
                    }
                }
            }
        }

        // Step 2: If expiry found, fetch option-chain-v3
        if let Some(ref expiry) = expiry_opt {
            let exp_encoded = expiry.replace(' ', "%20");
            let v3_url = format!(
                "https://www.nseindia.in/api/option-chain-v3?type=Indices&symbol=NIFTY&expiry={exp_encoded}"
            );

            // Attempt via reqwest first unless already flagged
            if !need_curl {
                if let Ok(v3_resp) = self.client.get(&v3_url).send().await {
                    let status = v3_resp.status().as_u16();
                    if status == 200 {
                        if let Ok(text) = v3_resp.text().await {
                            let trimmed = text.trim();
                            if !trimmed.starts_with('<') {
                                if let Ok(json) = serde_json::from_str::<Value>(trimmed) {
                                    if let Ok(res) = parse_nse_json(&json) {
                                        return Ok(res);
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Fallback to curl for v3 option chain
            if let Ok(v3_curl_text) = Self::fetch_with_curl(&v3_url, self.user_cookie.as_deref()) {
                if let Ok(json) = serde_json::from_str::<Value>(&v3_curl_text) {
                    if let Ok(res) = parse_nse_json(&json) {
                        return Ok(res);
                    }
                }
            }
        }

        // Step 3: Fallback to option-chain-indices (legacy endpoint)
        let fallback_url = "https://www.nseindia.in/api/option-chain-indices?symbol=NIFTY";

        if !need_curl {
            if let Ok(resp) = self.client.get(fallback_url).send().await {
                let status = resp.status().as_u16();
                if status == 200 {
                    if let Ok(text) = resp.text().await {
                        let trimmed = text.trim();
                        if !trimmed.starts_with('<') {
                            if let Ok(json) = serde_json::from_str::<Value>(trimmed) {
                                if let Ok(res) = parse_nse_json(&json) {
                                    return Ok(res);
                                }
                            }
                        }
                    }
                }
            }
        }

        // Curl fallback for legacy endpoint
        let fallback_curl_text = Self::fetch_with_curl(fallback_url, self.user_cookie.as_deref())?;
        let json: Value = serde_json::from_str(&fallback_curl_text)
            .map_err(|_| anyhow!("NSE HTML bot challenge received"))?;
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

    let oi = obj["openInterest"]
        .as_f64()
        .or_else(|| obj["openInterest"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0) as i64;
    let chng_in_oi = obj["changeinOpenInterest"]
        .as_f64()
        .or_else(|| obj["changeinOpenInterest"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0) as i64;
    let volume = obj["totalTradedVolume"]
        .as_f64()
        .or_else(|| obj["totalTradedVolume"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0) as i64;
    let iv = obj["impliedVolatility"]
        .as_f64()
        .or_else(|| obj["impliedVolatility"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0);
    let ltp = obj["lastPrice"]
        .as_f64()
        .or_else(|| obj["lastPrice"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0);
    let chng = obj["change"]
        .as_f64()
        .or_else(|| obj["change"].as_i64().map(|x| x as f64))
        .unwrap_or(0.0);
    let bid_qty = obj["bidQty"]
        .as_i64()
        .or_else(|| obj["bidQty"].as_f64().map(|x| x as i64))
        .or_else(|| obj["buyQuantity1"].as_i64())
        .or_else(|| obj["buyQuantity1"].as_f64().map(|x| x as i64))
        .unwrap_or(0);
    let bid = obj["bidprice"]
        .as_f64()
        .or_else(|| obj["bidPrice"].as_f64())
        .or_else(|| obj["buyPrice1"].as_f64())
        .unwrap_or(0.0);
    let ask = obj["askPrice"]
        .as_f64()
        .or_else(|| obj["askprice"].as_f64())
        .or_else(|| obj["sellPrice1"].as_f64())
        .unwrap_or(0.0);
    let ask_qty = obj["askQty"]
        .as_i64()
        .or_else(|| obj["askQty"].as_f64().map(|x| x as i64))
        .or_else(|| obj["sellQuantity1"].as_i64())
        .or_else(|| obj["sellQuantity1"].as_f64().map(|x| x as i64))
        .unwrap_or(0);

    SideData {
        oi,
        chng_in_oi,
        volume,
        iv,
        ltp,
        chng,
        bid_qty,
        bid,
        ask,
        ask_qty,
    }
}

pub fn parse_nse_json(json: &Value) -> Result<(f64, String, Vec<StrikeRow>)> {
    // 1) Extract spot price with strict validation
    let spot = json["records"]["underlyingValue"]
        .as_f64()
        .or_else(|| json["filtered"]["underlyingValue"].as_f64())
        .or_else(|| json["records"]["data"][0]["CE"]["underlyingValue"].as_f64())
        .or_else(|| json["records"]["data"][0]["PE"]["underlyingValue"].as_f64())
        .or_else(|| json["filtered"]["data"][0]["CE"]["underlyingValue"].as_f64())
        .or_else(|| json["filtered"]["data"][0]["PE"]["underlyingValue"].as_f64())
        .unwrap_or(0.0);

    if !spot.is_finite() || spot <= 0.0 {
        return Err(anyhow!("Invalid or non-positive spot price: {spot}"));
    }

    // 2) Extract nearest expiry
    let expiry = json["records"]["expiryDates"][0]
        .as_str()
        .or_else(|| json["filtered"]["data"][0]["expiryDates"].as_str())
        .or_else(|| json["filtered"]["data"][0]["expiryDate"].as_str())
        .or_else(|| json["records"]["data"][0]["expiryDates"].as_str())
        .or_else(|| json["records"]["data"][0]["expiryDate"].as_str())
        .or_else(|| json["filtered"]["data"][0]["CE"]["expiryDate"].as_str())
        .or_else(|| json["filtered"]["data"][0]["PE"]["expiryDate"].as_str())
        .unwrap_or("NEAREST")
        .to_string();

    let mut rows = Vec::new();

    // 3) Locate data array: prefer filtered.data if present & non-empty
    let has_filtered = json["filtered"]["data"]
        .as_array()
        .map(|arr| !arr.is_empty())
        .unwrap_or(false);

    if has_filtered {
        if let Some(data) = json["filtered"]["data"].as_array() {
            for item in data {
                let strike = item["strikePrice"]
                    .as_f64()
                    .or_else(|| item["strikePrice"].as_i64().map(|s| s as f64))
                    .or_else(|| item["CE"]["strikePrice"].as_f64())
                    .or_else(|| item["CE"]["strikePrice"].as_i64().map(|s| s as f64))
                    .or_else(|| item["PE"]["strikePrice"].as_f64())
                    .or_else(|| item["PE"]["strikePrice"].as_i64().map(|s| s as f64))
                    .unwrap_or(0.0);
                if !strike.is_finite() || strike <= 0.0 {
                    continue;
                }
                rows.push(StrikeRow {
                    strike,
                    ce: parse_side(item.get("CE")),
                    pe: parse_side(item.get("PE")),
                    flash: RowFlash::default(),
                });
            }
        }
    } else if let Some(data) = json["records"]["data"].as_array() {
        for item in data {
            let item_exp = item["expiryDate"]
                .as_str()
                .or_else(|| item["expiryDates"].as_str())
                .or_else(|| item["CE"]["expiryDate"].as_str())
                .or_else(|| item["PE"]["expiryDate"].as_str());

            if let Some(exp) = item_exp {
                if exp != expiry.as_str() {
                    continue;
                }
            }

            let strike = item["strikePrice"]
                .as_f64()
                .or_else(|| item["strikePrice"].as_i64().map(|s| s as f64))
                .or_else(|| item["CE"]["strikePrice"].as_f64())
                .or_else(|| item["CE"]["strikePrice"].as_i64().map(|s| s as f64))
                .or_else(|| item["PE"]["strikePrice"].as_f64())
                .or_else(|| item["PE"]["strikePrice"].as_i64().map(|s| s as f64))
                .unwrap_or(0.0);
            if !strike.is_finite() || strike <= 0.0 {
                continue;
            }
            rows.push(StrikeRow {
                strike,
                ce: parse_side(item.get("CE")),
                pe: parse_side(item.get("PE")),
                flash: RowFlash::default(),
            });
        }

        // If filtering by expiry produced 0 rows, fallback to taking all rows
        if rows.is_empty() {
            for item in data {
                let strike = item["strikePrice"]
                    .as_f64()
                    .or_else(|| item["strikePrice"].as_i64().map(|s| s as f64))
                    .or_else(|| item["CE"]["strikePrice"].as_f64())
                    .or_else(|| item["CE"]["strikePrice"].as_i64().map(|s| s as f64))
                    .or_else(|| item["PE"]["strikePrice"].as_f64())
                    .or_else(|| item["PE"]["strikePrice"].as_i64().map(|s| s as f64))
                    .unwrap_or(0.0);
                if !strike.is_finite() || strike <= 0.0 {
                    continue;
                }
                rows.push(StrikeRow {
                    strike,
                    ce: parse_side(item.get("CE")),
                    pe: parse_side(item.get("PE")),
                    flash: RowFlash::default(),
                });
            }
        }
    }

    if rows.is_empty() {
        return Err(anyhow!("Parsed 0 valid option chain strikes for expiry {expiry}"));
    }

    // 4) Sort ascending by strike and dedup
    rows.sort_by(|a, b| a.strike.partial_cmp(&b.strike).unwrap_or(std::cmp::Ordering::Equal));
    rows.dedup_by(|a, b| (a.strike - b.strike).abs() < 0.01);

    Ok((spot, expiry, rows))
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
        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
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
        let base_strike = 22_850.0;
        let step = 50.0;
        for i in 0..101 {
            let strike = base_strike + (i as f64) * step;
            let diff = self.spot - strike;
            let ce_intrinsic = diff.max(0.0);
            let pe_intrinsic = (-diff).max(0.0);

            let dist = (diff.abs() / 150.0).min(12.0);
            let time_val = (350.0 * (-dist * 0.28).exp()).max(1.0);

            let ce_ltp = Self::round_tick(ce_intrinsic + time_val);
            let pe_ltp = Self::round_tick(pe_intrinsic + time_val);

            self.ce_base_ltp.push(ce_ltp);
            self.pe_base_ltp.push(pe_ltp);

            let base_oi = (500_000.0 * (-dist * 0.22).exp()) as i64 + 10_000;
            let base_vol = (300_000.0 * (-dist * 0.30).exp()) as i64 + 5_000;

            let ce_bid = Self::round_tick(ce_ltp - 0.15);
            let ce_ask = Self::round_tick(ce_ltp + 0.15);
            let pe_bid = Self::round_tick(pe_ltp - 0.15);
            let pe_ask = Self::round_tick(pe_ltp + 0.15);

            let ce_bid_qty = 1500;
            let ce_ask_qty = 1800;
            let pe_bid_qty = 1600;
            let pe_ask_qty = 1900;

            self.rows.push(StrikeRow {
                strike,
                ce: SideData {
                    oi: base_oi,
                    chng_in_oi: 0,
                    volume: base_vol,
                    iv: 13.5,
                    ltp: ce_ltp,
                    chng: 0.0,
                    bid_qty: ce_bid_qty,
                    bid: ce_bid,
                    ask: ce_ask,
                    ask_qty: ce_ask_qty,
                },
                pe: SideData {
                    oi: base_oi,
                    chng_in_oi: 0,
                    volume: base_vol,
                    iv: 14.1,
                    ltp: pe_ltp,
                    chng: 0.0,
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
        let step_rnd = (self.next_range(0, 100) as f64) / 100.0;
        let delta = if step_rnd < 0.48 {
            -self.round_tick_amt()
        } else if step_rnd < 0.96 {
            self.round_tick_amt()
        } else {
            0.0
        };
        self.spot = ((self.spot + delta) * 100.0).round() / 100.0;

        let num_rows = self.rows.len();
        for i in 0..num_rows {
            let ce_trigger = self.next_range(0, 10) > 6;
            let ce_d_oi = if ce_trigger { self.next_range(-1500, 2500) * 50 } else { 0 };
            let ce_d_vol = if ce_trigger { self.next_range(50, 600) * 50 } else { 0 };

            let pe_trigger = self.next_range(0, 10) > 6;
            let pe_d_oi = if pe_trigger { self.next_range(-1500, 2500) * 50 } else { 0 };
            let pe_d_vol = if pe_trigger { self.next_range(50, 600) * 50 } else { 0 };

            let row = &mut self.rows[i];
            let diff = self.spot - row.strike;
            let ce_intrinsic = diff.max(0.0);
            let pe_intrinsic = (-diff).max(0.0);
            let dist = (diff.abs() / 150.0).min(12.0);
            let time_val = (350.0 * (-dist * 0.28).exp()).max(1.0);

            let new_ce_ltp = Self::round_tick(ce_intrinsic + time_val);
            let new_pe_ltp = Self::round_tick(pe_intrinsic + time_val);

            let base_ce = self.ce_base_ltp[i];
            let base_pe = self.pe_base_ltp[i];

            row.ce.ltp = new_ce_ltp;
            row.ce.chng = ((new_ce_ltp - base_ce) * 100.0).round() / 100.0;
            row.ce.bid = Self::round_tick(new_ce_ltp - 0.15);
            row.ce.ask = Self::round_tick(new_ce_ltp + 0.15);

            row.pe.ltp = new_pe_ltp;
            row.pe.chng = ((new_pe_ltp - base_pe) * 100.0).round() / 100.0;
            row.pe.bid = Self::round_tick(new_pe_ltp - 0.15);
            row.pe.ask = Self::round_tick(new_pe_ltp + 0.15);

            if ce_trigger {
                row.ce.chng_in_oi += ce_d_oi;
                row.ce.oi = (row.ce.oi + ce_d_oi).max(100);
                row.ce.volume += ce_d_vol;
            }
            if pe_trigger {
                row.pe.chng_in_oi += pe_d_oi;
                row.pe.oi = (row.pe.oi + pe_d_oi).max(100);
                row.pe.volume += pe_d_vol;
            }
        }

        (self.spot, self.expiry.clone(), self.rows.clone())
    }

    fn round_tick_amt(&mut self) -> f64 {
        let ticks = self.next_range(1, 8);
        (ticks as f64) * 0.05
    }
}
