import type {
  ChainTotals,
  FlashDirection,
  LegFlashDiff,
  OptionChainSnapshot,
  OptionLeg,
  OptionStrikeRow,
  QuickFilterMode,
  StrikeAlertMap,
  StrikeRangeMode,
  TickDiffMap,
} from '../types/optionChain';

/**
 * Finds the strike closest to the current NIFTY 50 spot price.
 */
export function findAtmStrike(rows: OptionStrikeRow[], spot: number): number | null {
  if (rows.length === 0) return null;
  let closest = rows[0].strike;
  let minDiff = Math.abs(rows[0].strike - spot);

  for (let i = 1; i < rows.length; i++) {
    const diff = Math.abs(rows[i].strike - spot);
    if (diff < minDiff) {
      minDiff = diff;
      closest = rows[i].strike;
    }
  }
  return closest;
}

/**
 * Slices rows by strike range (ATM ±15 or All Strikes), quick filter, and strike search text.
 */
export function filterOptionRows(
  rows: OptionStrikeRow[],
  spot: number,
  strikeRange: StrikeRangeMode,
  quickFilter: QuickFilterMode,
  searchQuery: string,
  activeAlerts?: StrikeAlertMap
): OptionStrikeRow[] {
  if (rows.length === 0) return [];

  const sorted = [...rows].sort((a, b) => a.strike - b.strike);
  const atmStrike = findAtmStrike(sorted, spot);
  const atmIndex = atmStrike !== null ? sorted.findIndex((r) => r.strike === atmStrike) : -1;

  // 1. Apply strike range (ATM ±15 = 31 strikes centered around ATM)
  let scoped = sorted;
  if (strikeRange === 'atm15' && atmIndex !== -1) {
    const start = Math.max(0, atmIndex - 15);
    const end = Math.min(sorted.length, atmIndex + 16);
    scoped = sorted.slice(start, end);
  }

  // 2. Apply quick filter
  if (quickFilter === 'atm_focus' && atmStrike !== null) {
    const idx = scoped.findIndex((r) => r.strike === atmStrike);
    if (idx !== -1) {
      scoped = scoped.slice(Math.max(0, idx - 5), Math.min(scoped.length, idx + 6));
    } else {
      scoped = scoped.filter((r) => Math.abs(r.strike - atmStrike) <= 250);
    }
  } else if (quickFilter === 'high_oi' && scoped.length > 0) {
    const combinedOi = scoped.map((r) => r.ce.oi + r.pe.oi);
    const sortedOi = [...combinedOi].sort((a, b) => b - a);
    const cutoffIndex = Math.max(0, Math.min(sortedOi.length - 1, Math.ceil(sortedOi.length * 0.35) - 1));
    const threshold = sortedOi[cutoffIndex];
    scoped = scoped.filter((r) => r.ce.oi + r.pe.oi >= threshold);
  } else if (quickFilter === 'oi_spikes') {
    const alerts = activeAlerts ?? {};
    scoped = scoped.filter((r) => Boolean(alerts[r.strike]));
  }

  // 3. Apply strike search query (strips commas/spaces so "25,400" and "25400" both match)
  const normalizedQuery = searchQuery.replace(/[,\s]/g, '').trim();
  if (normalizedQuery.length > 0) {
    scoped = scoped.filter((r) => r.strike.toString().includes(normalizedQuery));
  }

  return scoped;
}

/**
 * Calculates live Call/Put OI, Chg OI, Volume totals, PCR, sentiment, resistance/support, and Max Pain.
 */
export function calculateChainTotals(rows: OptionStrikeRow[]): ChainTotals {
  let totalCallOi = 0;
  let totalCallChgOi = 0;
  let totalCallVolume = 0;
  let totalPutOi = 0;
  let totalPutChgOi = 0;
  let totalPutVolume = 0;

  let maxCallOiStrike: number | null = null;
  let maxCallOiValue = -1;
  let maxPutOiStrike: number | null = null;
  let maxPutOiValue = -1;

  for (const row of rows) {
    totalCallOi += row.ce.oi;
    totalCallChgOi += row.ce.chng_in_oi;
    totalCallVolume += row.ce.volume;

    totalPutOi += row.pe.oi;
    totalPutChgOi += row.pe.chng_in_oi;
    totalPutVolume += row.pe.volume;

    if (row.ce.oi > maxCallOiValue) {
      maxCallOiValue = row.ce.oi;
      maxCallOiStrike = row.strike;
    }
    if (row.pe.oi > maxPutOiValue) {
      maxPutOiValue = row.pe.oi;
      maxPutOiStrike = row.strike;
    }
  }

  const pcr = totalCallOi > 0 ? totalPutOi / totalCallOi : 0;
  const pcrVolume = totalCallVolume > 0 ? totalPutVolume / totalCallVolume : 0;
  const netChgOiDelta = totalPutChgOi - totalCallChgOi;

  let sentiment: 'Bullish' | 'Neutral' | 'Bearish' = 'Neutral';
  if (pcr >= 1.1) {
    sentiment = 'Bullish';
  } else if (pcr > 0 && pcr <= 0.85) {
    sentiment = 'Bearish';
  }

  const maxPainStrike = calculateMaxPainStrike(rows);

  return {
    totalCallOi,
    totalCallChgOi,
    totalCallVolume,
    totalPutOi,
    totalPutChgOi,
    totalPutVolume,
    pcr,
    pcrVolume,
    netChgOiDelta,
    sentiment,
    maxCallOiStrike,
    maxCallOiValue: Math.max(0, maxCallOiValue),
    maxPutOiStrike,
    maxPutOiValue: Math.max(0, maxPutOiValue),
    maxPainStrike,
  };
}

/**
 * Computes option expiry Max Pain strike (strike where aggregate intrinsic value payout to buyers is minimized).
 */
export function calculateMaxPainStrike(rows: OptionStrikeRow[]): number | null {
  if (rows.length === 0) return null;

  let bestStrike = rows[0].strike;
  let lowestPayout = Number.POSITIVE_INFINITY;

  for (const candidate of rows) {
    const expiryPrice = candidate.strike;
    let totalPayout = 0;

    for (const row of rows) {
      if (expiryPrice > row.strike) {
        totalPayout += (expiryPrice - row.strike) * row.ce.oi;
      } else if (expiryPrice < row.strike) {
        totalPayout += (row.strike - expiryPrice) * row.pe.oi;
      }
    }

    if (totalPayout < lowestPayout) {
      lowestPayout = totalPayout;
      bestStrike = expiryPrice;
    }
  }

  return bestStrike;
}

function diffLeg(prev: OptionLeg, next: OptionLeg): LegFlashDiff | undefined {
  const diff: LegFlashDiff = {};
  let hasChange = false;

  const check = (key: 'oi' | 'chng_in_oi' | 'volume') => {
    if (next[key] !== prev[key]) {
      diff[key] = (next[key] > prev[key] ? 'up' : 'down') as FlashDirection;
      hasChange = true;
    }
  };

  check('oi');
  check('chng_in_oi');
  check('volume');

  return hasChange ? diff : undefined;
}

/**
 * Computes per-strike cell flash directions for OI, Chg OI, and Volume between ticks.
 */
export function computeTickDiffs(
  prevRows: OptionStrikeRow[],
  nextRows: OptionStrikeRow[]
): TickDiffMap {
  if (prevRows.length === 0 || nextRows.length === 0) return {};

  const prevMap = new Map<number, OptionStrikeRow>();
  for (const row of prevRows) {
    prevMap.set(row.strike, row);
  }

  const diffs: TickDiffMap = {};
  for (const nextRow of nextRows) {
    const prevRow = prevMap.get(nextRow.strike);
    if (!prevRow) continue;

    const ceDiff = diffLeg(prevRow.ce, nextRow.ce);
    const peDiff = diffLeg(prevRow.pe, nextRow.pe);

    if (ceDiff || peDiff) {
      diffs[nextRow.strike] = { ce: ceDiff, pe: peDiff };
    }
  }

  return diffs;
}

/**
 * Returns 1-indexed page number containing the target strike, or 1 if not found.
 */
export function getPageForStrike(
  rows: OptionStrikeRow[],
  targetStrike: number | null,
  pageSize: number
): number {
  if (!targetStrike || rows.length === 0 || pageSize <= 0) return 1;
  const index = rows.findIndex((r) => r.strike === targetStrike);
  if (index === -1) return 1;
  return Math.floor(index / pageSize) + 1;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function normalizeLeg(raw: Record<string, unknown> | undefined | null): OptionLeg {
  const src = raw ?? {};
  return {
    oi: Math.max(0, Math.round(toFiniteNumber(src.oi ?? src.openInterest))),
    chng_in_oi: Math.round(
      toFiniteNumber(src.chng_in_oi ?? src.chg_in_oi ?? src.changeinOpenInterest ?? src.chgOi)
    ),
    volume: Math.max(0, Math.round(toFiniteNumber(src.volume ?? src.totalTradedVolume ?? src.vol))),
    iv: Math.max(0, Number(toFiniteNumber(src.iv ?? src.impliedVolatility).toFixed(2))),
    ltp: Math.max(0, Number(toFiniteNumber(src.ltp ?? src.lastPrice).toFixed(2))),
    chng: Number(toFiniteNumber(src.chng ?? src.change ?? src.netChange).toFixed(2)),
    bid_qty: Math.max(0, Math.round(toFiniteNumber(src.bid_qty ?? src.bidQty ?? src.bidquantity))),
    bid: Math.max(0, Number(toFiniteNumber(src.bid ?? src.bidprice ?? src.bidPrice).toFixed(2))),
    ask: Math.max(0, Number(toFiniteNumber(src.ask ?? src.askPrice ?? src.askprice).toFixed(2))),
    ask_qty: Math.max(0, Math.round(toFiniteNumber(src.ask_qty ?? src.askQty ?? src.askquantity))),
  };
}

/**
 * Validates and normalizes an external backend option chain payload.
 * Returns null if the payload is malformed, has zero valid rows, or has zero aggregate OI/spot,
 * protecting existing valid rows from ever being wiped out by empty/broken responses.
 */
export function normalizeOptionChainPayload(
  raw: unknown,
  fallbackExpiry: string,
  fallbackExpiries: string[],
  prevSpot?: number
): OptionChainSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  const rawRows = Array.isArray(data.rows)
    ? data.rows
    : Array.isArray(data.data)
      ? data.data
      : null;

  if (!rawRows || rawRows.length === 0) return null;

  const rows: OptionStrikeRow[] = [];
  let hasNonZeroData = false;

  for (const item of rawRows) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const strike = toFiniteNumber(rec.strike ?? rec.strikePrice, NaN);
    if (!Number.isFinite(strike) || strike <= 0) continue;

    const ce = normalizeLeg((rec.ce ?? rec.CE) as Record<string, unknown> | undefined);
    const pe = normalizeLeg((rec.pe ?? rec.PE) as Record<string, unknown> | undefined);

    if (ce.oi > 0 || pe.oi > 0 || ce.volume > 0 || pe.volume > 0 || ce.ltp > 0 || pe.ltp > 0) {
      hasNonZeroData = true;
    }

    rows.push({ strike, ce, pe });
  }

  if (rows.length === 0 || !hasNonZeroData) return null;

  rows.sort((a, b) => a.strike - b.strike);

  const spot = toFiniteNumber(data.spot ?? data.underlyingValue, NaN);
  if (!Number.isFinite(spot) || spot <= 0) return null;

  const prevClose = toFiniteNumber(
    data.prevClose ?? data.previousClose,
    prevSpot ?? spot - toFiniteNumber(data.spotChange ?? data.change, 0)
  );
  const spotChange = toFiniteNumber(data.spotChange ?? data.change, Number((spot - prevClose).toFixed(2)));
  const spotChangePct = toFiniteNumber(
    data.spotChangePct ?? data.pChange,
    prevClose > 0 ? Number(((spotChange / prevClose) * 100).toFixed(2)) : 0
  );

  const expiry =
    typeof data.expiry === 'string' && data.expiry.trim().length > 0
      ? data.expiry.trim()
      : fallbackExpiry;

  const expiries =
    Array.isArray(data.expiries) && data.expiries.length > 0
      ? data.expiries.filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
      : fallbackExpiries.includes(expiry)
        ? fallbackExpiries
        : [expiry, ...fallbackExpiries];

  const updatedAt =
    typeof data.updatedAt === 'string' && !Number.isNaN(new Date(data.updatedAt).getTime())
      ? data.updatedAt
      : new Date().toISOString();

  return {
    spot: Number(spot.toFixed(2)),
    spotChange: Number(spotChange.toFixed(2)),
    spotChangePct: Number(spotChangePct.toFixed(2)),
    prevClose: Number(prevClose.toFixed(2)),
    expiry,
    expiries,
    updatedAt,
    rows,
  };
}
