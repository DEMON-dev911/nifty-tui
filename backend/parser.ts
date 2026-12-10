import { OptionLeg, StrikeRow, ChainTotals, OptionChainSnapshot } from './types';

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const parsed = Number(v.replace(/,/g, '').trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function parseLeg(raw: any): OptionLeg {
  if (!raw || typeof raw !== 'object') {
    return {
      oi: 0,
      chng_in_oi: 0,
      volume: 0,
      iv: 0,
      ltp: 0,
      chng: 0,
      bid_qty: 0,
      bid: 0,
      ask: 0,
      ask_qty: 0,
    };
  }

  const oi = Math.max(0, Math.round(toNum(raw.openInterest ?? raw.oi)));
  const chng_in_oi = Math.round(
    toNum(raw.changeinOpenInterest ?? raw.chng_in_oi ?? raw.chg_in_oi ?? raw.chgOi)
  );
  const volume = Math.max(0, Math.round(toNum(raw.totalTradedVolume ?? raw.volume ?? raw.vol)));
  const iv = Math.max(0, Number(toNum(raw.impliedVolatility ?? raw.iv).toFixed(2)));
  const ltp = Math.max(0, Number(toNum(raw.lastPrice ?? raw.ltp).toFixed(2)));
  const chng = Number(toNum(raw.change ?? raw.chng).toFixed(2));

  const bid_qty = Math.max(
    0,
    Math.round(toNum(raw.bidQty ?? raw.bid_qty ?? raw.buyQuantity1 ?? raw.buyQty))
  );
  const bid = Math.max(
    0,
    Number(toNum(raw.bidPrice ?? raw.bidprice ?? raw.bid ?? raw.buyPrice1).toFixed(2))
  );
  const ask = Math.max(
    0,
    Number(toNum(raw.askPrice ?? raw.askprice ?? raw.ask ?? raw.sellPrice1).toFixed(2))
  );
  const ask_qty = Math.max(
    0,
    Math.round(toNum(raw.askQty ?? raw.ask_qty ?? raw.sellQuantity1 ?? raw.sellQty))
  );

  return {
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
  };
}

export function computeMaxPain(rows: StrikeRow[]): number {
  if (!rows || rows.length === 0) return 0;
  let minLoss = Infinity;
  let bestStrike = rows[0].strike;

  for (const target of rows) {
    const s = target.strike;
    let totalLoss = 0;
    for (const r of rows) {
      if (s > r.strike) {
        totalLoss += (s - r.strike) * r.ce.oi;
      }
      if (s < r.strike) {
        totalLoss += (r.strike - s) * r.pe.oi;
      }
    }
    if (totalLoss < minLoss) {
      minLoss = totalLoss;
      bestStrike = s;
    }
  }

  return bestStrike;
}

export function computeTotals(rows: StrikeRow[]): ChainTotals {
  let totalCallOi = 0;
  let totalCallChgOi = 0;
  let totalCallVolume = 0;
  let totalPutOi = 0;
  let totalPutChgOi = 0;
  let totalPutVolume = 0;

  for (const r of rows) {
    totalCallOi += r.ce.oi;
    totalCallChgOi += r.ce.chng_in_oi;
    totalCallVolume += r.ce.volume;
    totalPutOi += r.pe.oi;
    totalPutChgOi += r.pe.chng_in_oi;
    totalPutVolume += r.pe.volume;
  }

  const pcr = totalCallOi > 0 ? Number((totalPutOi / totalCallOi).toFixed(4)) : 0;
  const netOi = totalPutOi - totalCallOi;
  const maxPain = computeMaxPain(rows);

  return {
    totalCallOi,
    totalCallChgOi,
    totalCallVolume,
    totalPutOi,
    totalPutChgOi,
    totalPutVolume,
    pcr,
    netOi,
    maxPain,
  };
}

export function parseNsePayload(
  payload: any,
  requestedExpiry?: string
): { spot: number; expiry: string; expiries: string[]; rows: StrikeRow[]; totals: ChainTotals } | null {
  if (!payload || typeof payload !== 'object') return null;

  // Extract spot
  const spot = toNum(
    payload.records?.underlyingValue ??
      payload.filtered?.underlyingValue ??
      payload.records?.data?.[0]?.CE?.underlyingValue ??
      payload.records?.data?.[0]?.PE?.underlyingValue ??
      payload.spot
  );

  if (!Number.isFinite(spot) || spot <= 0) return null;

  // Extract available expiries
  const rawExpiries: string[] = Array.isArray(payload.records?.expiryDates)
    ? payload.records.expiryDates
    : Array.isArray(payload.expiries)
    ? payload.expiries
    : [];

  const expiries = rawExpiries.filter((e) => typeof e === 'string' && e.trim().length > 0);

  // Determine active expiry
  let expiry = requestedExpiry && expiries.includes(requestedExpiry)
    ? requestedExpiry
    : expiries[0] || payload.records?.data?.[0]?.expiryDate || payload.expiry || 'NEAREST';

  // In option-chain-v3 / filtered responses, prefer filtered.data if present and non-empty
  const rawData: any[] =
    Array.isArray(payload.filtered?.data) && payload.filtered.data.length > 0
      ? payload.filtered.data
      : Array.isArray(payload.records?.data)
      ? payload.records.data
      : Array.isArray(payload.rows)
      ? payload.rows
      : [];

  if (rawData.length === 0) return null;

  const strikeMap = new Map<number, StrikeRow>();

  for (const item of rawData) {
    if (!item) continue;

    const itemExpiry =
      item.expiryDate ||
      item.expiryDates ||
      item.CE?.expiryDate ||
      item.PE?.expiryDate;

    if (itemExpiry && expiry !== 'NEAREST' && itemExpiry !== expiry) {
      continue;
    }

    const strike = toNum(
      item.strikePrice ??
        item.strike ??
        item.CE?.strikePrice ??
        item.PE?.strikePrice
    );

    if (!Number.isFinite(strike) || strike <= 0) continue;

    const ce = parseLeg(item.CE ?? item.ce);
    const pe = parseLeg(item.PE ?? item.pe);

    strikeMap.set(strike, { strike, ce, pe });
  }

  // If filtering by specific expiry produced 0 strikes, fallback to taking all rows in the dataset
  if (strikeMap.size === 0) {
    for (const item of rawData) {
      if (!item) continue;
      const strike = toNum(
        item.strikePrice ??
          item.strike ??
          item.CE?.strikePrice ??
          item.PE?.strikePrice
      );
      if (!Number.isFinite(strike) || strike <= 0) continue;

      const ce = parseLeg(item.CE ?? item.ce);
      const pe = parseLeg(item.PE ?? item.pe);

      strikeMap.set(strike, { strike, ce, pe });
    }
  }

  if (strikeMap.size === 0) return null;

  const rows = Array.from(strikeMap.values()).sort((a, b) => a.strike - b.strike);
  const totals = computeTotals(rows);

  return {
    spot: Number(spot.toFixed(2)),
    expiry,
    expiries: expiries.length > 0 ? expiries : [expiry],
    rows,
    totals,
  };
}
