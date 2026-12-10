use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SideData {
    pub oi: i64,
    pub chng_in_oi: i64,
    pub volume: i64,
    pub iv: f64,
    pub ltp: f64,
    pub chng: f64,
    pub bid_qty: i64,
    pub bid: f64,
    pub ask: f64,
    pub ask_qty: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FlashDir {
    Up,
    Down,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct RowFlash {
    pub ce_oi: Option<(FlashDir, u8)>,
    pub ce_chng_oi: Option<(FlashDir, u8)>,
    pub ce_vol: Option<(FlashDir, u8)>,
    pub pe_oi: Option<(FlashDir, u8)>,
    pub pe_chng_oi: Option<(FlashDir, u8)>,
    pub pe_vol: Option<(FlashDir, u8)>,
}

impl RowFlash {
    pub fn decay(&mut self) {
        let step = |slot: &mut Option<(FlashDir, u8)>| {
            if let Some((dir, n)) = slot {
                if *n <= 1 {
                    *slot = None;
                } else {
                    *slot = Some((*dir, *n - 1));
                }
            }
        };
        step(&mut self.ce_oi);
        step(&mut self.ce_chng_oi);
        step(&mut self.ce_vol);
        step(&mut self.pe_oi);
        step(&mut self.pe_chng_oi);
        step(&mut self.pe_vol);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrikeRow {
    pub strike: f64,
    pub ce: SideData,
    pub pe: SideData,
    #[serde(default)]
    pub flash: RowFlash,
}

impl StrikeRow {
    pub fn new(strike: f64, ce: SideData, pe: SideData) -> Self {
        Self {
            strike,
            ce,
            pe,
            flash: RowFlash::default(),
        }
    }

    pub fn apply_update(&mut self, new_ce: SideData, new_pe: SideData, flash_ticks: u8) {
        let mark = |old: i64, new: i64| -> Option<(FlashDir, u8)> {
            if new > old {
                Some((FlashDir::Up, flash_ticks))
            } else if new < old {
                Some((FlashDir::Down, flash_ticks))
            } else {
                None
            }
        };

        if let Some(f) = mark(self.ce.oi, new_ce.oi) {
            self.flash.ce_oi = Some(f);
        }
        if let Some(f) = mark(self.ce.chng_in_oi, new_ce.chng_in_oi) {
            self.flash.ce_chng_oi = Some(f);
        }
        if let Some(f) = mark(self.ce.volume, new_ce.volume) {
            self.flash.ce_vol = Some(f);
        }
        if let Some(f) = mark(self.pe.oi, new_pe.oi) {
            self.flash.pe_oi = Some(f);
        }
        if let Some(f) = mark(self.pe.chng_in_oi, new_pe.chng_in_oi) {
            self.flash.pe_chng_oi = Some(f);
        }
        if let Some(f) = mark(self.pe.volume, new_pe.volume) {
            self.flash.pe_vol = Some(f);
        }

        self.ce = new_ce;
        self.pe = new_pe;
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChainTotals {
    pub total_call_oi: i64,
    pub total_call_chg_oi: i64,
    pub total_call_volume: i64,
    pub total_put_oi: i64,
    pub total_put_chg_oi: i64,
    pub total_put_volume: i64,
    pub pcr: f64,
    pub net_oi: i64, // pe_oi - ce_oi
    pub max_pain: f64,

    // Aliases for TUI backward compatibility
    #[serde(skip_deserializing)]
    pub ce_oi: i64,
    #[serde(skip_deserializing)]
    pub ce_chng_oi: i64,
    #[serde(skip_deserializing)]
    pub ce_vol: i64,
    #[serde(skip_deserializing)]
    pub pe_oi: i64,
    #[serde(skip_deserializing)]
    pub pe_chng_oi: i64,
    #[serde(skip_deserializing)]
    pub pe_vol: i64,
}

impl ChainTotals {
    pub fn compute(rows: &[StrikeRow]) -> Self {
        let mut t = Self::default();
        for r in rows {
            t.total_call_oi += r.ce.oi;
            t.total_call_chg_oi += r.ce.chng_in_oi;
            t.total_call_volume += r.ce.volume;
            t.total_put_oi += r.pe.oi;
            t.total_put_chg_oi += r.pe.chng_in_oi;
            t.total_put_volume += r.pe.volume;
        }

        t.ce_oi = t.total_call_oi;
        t.ce_chng_oi = t.total_call_chg_oi;
        t.ce_vol = t.total_call_volume;
        t.pe_oi = t.total_put_oi;
        t.pe_chng_oi = t.total_put_chg_oi;
        t.pe_vol = t.total_put_volume;

        if t.total_call_oi > 0 {
            t.pcr = t.total_put_oi as f64 / t.total_call_oi as f64;
        }
        t.net_oi = t.total_put_oi - t.total_call_oi;
        t.max_pain = Self::compute_max_pain(rows);
        t
    }

    fn compute_max_pain(rows: &[StrikeRow]) -> f64 {
        if rows.is_empty() {
            return 0.0;
        }
        let mut min_loss = f64::MAX;
        let mut best_strike = rows[0].strike;

        for target in rows {
            let s = target.strike;
            let mut total_loss = 0.0;
            for r in rows {
                if s > r.strike {
                    total_loss += (s - r.strike) * (r.ce.oi as f64);
                }
                if s < r.strike {
                    total_loss += (r.strike - s) * (r.pe.oi as f64);
                }
            }
            if total_loss < min_loss {
                min_loss = total_loss;
                best_strike = s;
            }
        }
        best_strike
    }
}

/// Unified API Response payload for frontend consumption
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionChainResponse {
    pub spot: f64,
    pub spot_change: f64,
    pub spot_change_pct: f64,
    pub prev_close: f64,
    pub expiry: String,
    pub expiries: Vec<String>,
    pub updated_at: String,
    pub rows: Vec<StrikeRow>,
    pub totals: ChainTotals,
    pub status: String,
    pub is_stale: bool,
    pub mode: String,
}

pub fn format_indian(n: i64) -> String {
    let neg = n < 0;
    let s = n.abs().to_string();
    if s.len() <= 3 {
        return if neg { format!("-{s}") } else { s };
    }
    let (head, tail) = s.split_at(s.len() - 3);
    let mut parts = Vec::new();
    let mut i = head.len();
    while i > 0 {
        let start = i.saturating_sub(2);
        parts.push(&head[start..i]);
        i = start;
    }
    parts.reverse();
    let formatted = format!("{},{}", parts.join(","), tail);
    if neg {
        format!("-{formatted}")
    } else {
        formatted
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_indian() {
        assert_eq!(format_indian(0), "0");
        assert_eq!(format_indian(50), "50");
        assert_eq!(format_indian(999), "999");
        assert_eq!(format_indian(1000), "1,000");
        assert_eq!(format_indian(12345), "12,345");
        assert_eq!(format_indian(123456), "1,23,456");
        assert_eq!(format_indian(1234567), "12,34,567");
        assert_eq!(format_indian(10080589), "1,00,80,589");
        assert_eq!(format_indian(-124735), "-1,24,735");
    }
}
