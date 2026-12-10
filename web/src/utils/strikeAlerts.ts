import type {
  OptionChainSnapshot,
  StrikeAlertMap,
  StrikeHistoryMap,
  StrikeOiSpikeAlert,
  StrikeTickPoint,
} from '../types/optionChain';
import { findAtmStrike } from './optionChainMath';

export const MAX_SPARKLINE_TICKS = 10;
export const MAX_HISTORY_BUFFER = 36;
export const DEFAULT_SPIKE_THRESHOLD_PCT = 15;
export const DEFAULT_SPIKE_WINDOW_MS = 30_000;

const MIN_BASELINE_CHG_OI = 25_000;
const MIN_DELTA_CHG_OI = 15_000;

function createSeedRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeds a realistic 10-tick history buffer leading smoothly into the initial snapshot,
 * so expanding any strike immediately displays a meaningful 10-tick LTP & Chg OI sparkline.
 * Also reflects a realistic institutional buildup burst on one near-ATM strike within the last 18s.
 */
export function seedInitialHistory(
  snapshot: OptionChainSnapshot,
  nowMs: number = Date.now(),
  tickStepMs = 3_000
): StrikeHistoryMap {
  const history: StrikeHistoryMap = {};
  const atmStrike = findAtmStrike(snapshot.rows, snapshot.spot);
  const rand = createSeedRng(Math.round(snapshot.spot * 100) ^ snapshot.rows.length);

  // Pick a realistic active wall strike near ATM (+100 pts) to reflect an ongoing intraday OI surge
  const featuredSpikeStrike = atmStrike !== null ? atmStrike + 100 : null;

  for (const row of snapshot.rows) {
    const points: StrikeTickPoint[] = [];
    const totalPoints = MAX_SPARKLINE_TICKS;

    // Walk backward from current values to construct smooth preceding 9 ticks
    let ceLtp = row.ce.ltp;
    let peLtp = row.pe.ltp;
    let ceChgOi = row.ce.chng_in_oi;
    let peChgOi = row.pe.chng_in_oi;
    let ceOi = row.ce.oi;
    let peOi = row.pe.oi;

    const reversePoints: StrikeTickPoint[] = [
      {
        timestamp: nowMs,
        ceLtp,
        peLtp,
        ceChgOi,
        peChgOi,
        ceOi,
        peOi,
      },
    ];

    const isFeaturedSpike = row.strike === featuredSpikeStrike;

    for (let step = 1; step < totalPoints; step++) {
      const ts = nowMs - step * tickStepMs;

      // Smooth historical price jitter proportional to LTP
      const ceStepPrice = (rand() - 0.46) * Math.max(0.35, ceLtp * 0.018);
      const peStepPrice = (rand() - 0.54) * Math.max(0.35, peLtp * 0.018);
      ceLtp = Number(Math.max(0.05, ceLtp - ceStepPrice).toFixed(2));
      peLtp = Number(Math.max(0.05, peLtp - peStepPrice).toFixed(2));

      // On the featured near-ATM strike, reflect a realistic ~21% Put Chg OI surge over the last ~15s
      if (isFeaturedSpike && step <= 4) {
        const dropFactor = step === 1 ? 0.07 : step === 2 ? 0.065 : step === 3 ? 0.05 : 0.035;
        const peDelta = Math.round((Math.abs(row.pe.chng_in_oi) * dropFactor) / 25) * 25;
        peChgOi -= peDelta;
        peOi = Math.max(10_000, peOi - peDelta);
        const ceDelta = Math.round(((rand() - 0.5) * Math.max(2500, Math.abs(row.ce.chng_in_oi) * 0.02)) / 25) * 25;
        ceChgOi -= ceDelta;
        ceOi = Math.max(10_000, ceOi - ceDelta);
      } else {
        const ceDelta =
          Math.round(((rand() - 0.48) * Math.max(2000, Math.abs(row.ce.chng_in_oi) * 0.022)) / 25) * 25;
        const peDelta =
          Math.round(((rand() - 0.48) * Math.max(2000, Math.abs(row.pe.chng_in_oi) * 0.022)) / 25) * 25;
        ceChgOi -= ceDelta;
        peChgOi -= peDelta;
        ceOi = Math.max(10_000, ceOi - ceDelta);
        peOi = Math.max(10_000, peOi - peDelta);
      }

      reversePoints.push({
        timestamp: ts,
        ceLtp,
        peLtp,
        ceChgOi,
        peChgOi,
        ceOi,
        peOi,
      });
    }

    reversePoints.reverse();
    for (const pt of reversePoints) {
      points.push(pt);
    }

    history[row.strike] = points;
  }

  return history;
}

/**
 * Appends a fresh snapshot tick to each strike's rolling history buffer.
 */
export function appendSnapshotToHistory(
  prevHistory: StrikeHistoryMap,
  snapshot: OptionChainSnapshot,
  timestampMs: number = Date.now()
): StrikeHistoryMap {
  const next: StrikeHistoryMap = {};

  for (const row of snapshot.rows) {
    const existing = prevHistory[row.strike] ?? [];
    const point: StrikeTickPoint = {
      timestamp: timestampMs,
      ceLtp: row.ce.ltp,
      peLtp: row.pe.ltp,
      ceChgOi: row.ce.chng_in_oi,
      peChgOi: row.pe.chng_in_oi,
      ceOi: row.ce.oi,
      peOi: row.pe.oi,
    };

    const updated =
      existing.length >= MAX_HISTORY_BUFFER
        ? [...existing.slice(existing.length - MAX_HISTORY_BUFFER + 1), point]
        : [...existing, point];

    next[row.strike] = updated;
  }

  return next;
}

/**
 * Returns the last N (default 10) ticks for sparkline rendering.
 */
export function getRecentTicks(
  history: StrikeHistoryMap,
  strike: number,
  count: number = MAX_SPARKLINE_TICKS
): StrikeTickPoint[] {
  const series = history[strike];
  if (!series || series.length === 0) return [];
  return series.length > count ? series.slice(series.length - count) : series;
}

function calcWindowPctChange(baseVal: number, latestVal: number): number {
  const absBase = Math.abs(baseVal);
  const absDelta = Math.abs(latestVal - baseVal);
  if (absBase < MIN_BASELINE_CHG_OI || absDelta < MIN_DELTA_CHG_OI) {
    return 0;
  }
  return Number((((latestVal - baseVal) / absBase) * 100).toFixed(1));
}

/**
 * Detects strikes experiencing significant OI change spikes (e.g., > 15% change within 30 seconds).
 */
export function detectOiSpikeAlerts(
  history: StrikeHistoryMap,
  thresholdPct: number = DEFAULT_SPIKE_THRESHOLD_PCT,
  windowMs: number = DEFAULT_SPIKE_WINDOW_MS,
  nowMs?: number
): StrikeAlertMap {
  const alerts: StrikeAlertMap = {};

  for (const [strikeKey, points] of Object.entries(history)) {
    if (!points || points.length < 2) continue;

    const latest = points[points.length - 1];
    const refNow = nowMs ?? latest.timestamp;
    const cutoff = refNow - windowMs;

    // Collect ticks inside the sliding 30-second window
    const windowPoints = points.filter((p) => p.timestamp >= cutoff && p.timestamp <= refNow);
    if (windowPoints.length < 2) continue;

    const baseline = windowPoints[0];
    const cePctChange = calcWindowPctChange(baseline.ceChgOi, latest.ceChgOi);
    const pePctChange = calcWindowPctChange(baseline.peChgOi, latest.peChgOi);

    const ceTriggered = Math.abs(cePctChange) >= thresholdPct;
    const peTriggered = Math.abs(pePctChange) >= thresholdPct;

    if (!ceTriggered && !peTriggered) continue;

    const strike = Number(strikeKey);
    const side: 'ce' | 'pe' | 'both' =
      ceTriggered && peTriggered ? 'both' : ceTriggered ? 'ce' : 'pe';
    const dominantSide: 'ce' | 'pe' =
      Math.abs(cePctChange) >= Math.abs(pePctChange) ? 'ce' : 'pe';
    const dominantPct = dominantSide === 'ce' ? cePctChange : pePctChange;
    const windowSec = Math.max(1, Math.round((latest.timestamp - baseline.timestamp) / 1000));

    const alert: StrikeOiSpikeAlert = {
      strike,
      side,
      cePctChange,
      pePctChange,
      maxAbsPct: Math.max(Math.abs(cePctChange), Math.abs(pePctChange)),
      dominantSide,
      dominantPct,
      windowSec,
      triggeredAt: latest.timestamp,
    };

    alerts[strike] = alert;
  }

  return alerts;
}
