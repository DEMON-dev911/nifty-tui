import type { OptionChainSnapshot, OptionLeg, OptionStrikeRow } from '../types/optionChain';

const STRIKE_STEP = 50;
const TOTAL_STRIKES = 101;
const BASE_SPOT = 25418.65;
const BASE_PREV_CLOSE = 25276.3;

export const DEFAULT_EXPIRIES = [
  '26 Nov 2026',
  '03 Dec 2026',
  '10 Dec 2026',
  '24 Dec 2026',
  '28 Jan 2027',
];

/**
 * Simple deterministic PRNG (Mulberry32) so initial snapshots are repeatable and realistic.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashExpiry(expiry: string): number {
  let hash = 2166136261;
  for (let i = 0; i < expiry.length; i++) {
    hash ^= expiry.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function daysToExpiryFactor(expiryIndex: number): number {
  const dteList = [2, 9, 16, 30, 65];
  const dte = dteList[Math.max(0, Math.min(dteList.length - 1, expiryIndex))] ?? 14;
  return Math.sqrt(dte / 365);
}

function buildOptionLeg(
  type: 'ce' | 'pe',
  strike: number,
  spot: number,
  sqrtT: number,
  rand: () => number
): OptionLeg {
  const distance = strike - spot;
  const absDist = Math.abs(distance);
  const moneyness = distance / spot;

  // Realistic volatility skew (puts carry slightly richer IV smile than equidistant calls)
  const baseIv = 12.6 + Math.pow(Math.abs(moneyness) * 18, 1.35) * 4.2 + (type === 'pe' && distance < 0 ? 1.15 : 0);
  const iv = Number(Math.max(8.5, Math.min(48, baseIv + (rand() - 0.5) * 0.9)).toFixed(2));

  // Intrinsic + Black-Scholes-inspired smooth time value
  const intrinsic = type === 'ce' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  const atmTimeValue = spot * (iv / 100) * sqrtT * 0.4;
  const decay = Math.exp(-Math.pow(absDist / Math.max(220, spot * (iv / 100) * sqrtT * 1.35), 1.55));
  const timeValue = atmTimeValue * decay;
  const rawLtp = Math.max(0.45, intrinsic + timeValue + (rand() - 0.5) * 0.8);
  const ltp = Number((Math.round(rawLtp * 20) / 20).toFixed(2));

  // Realistic intraday LTP change correlated with spot being +142.35 pts up
  const deltaApprox =
    type === 'ce'
      ? 1 / (1 + Math.exp(distance / 260))
      : -1 / (1 + Math.exp(-distance / 260));
  const chng = Number(
    (deltaApprox * 115 + (rand() - 0.5) * Math.max(2.5, ltp * 0.04)).toFixed(2)
  );

  // Round-number psychological OI walls (500 and 1000 multiples draw heavy institutional writing)
  const isThousand = strike % 1000 === 0;
  const isFiveHundred = strike % 500 === 0;
  const isHundred = strike % 100 === 0;
  const wallBoost = isThousand ? 2.45 : isFiveHundred ? 1.85 : isHundred ? 1.25 : 0.72;

  // Calls cluster at ATM and OTM resistance (strike >= spot); Puts cluster at ATM and OTM support (strike <= spot)
  const sideBias =
    type === 'ce'
      ? distance >= -100
        ? Math.exp(-Math.pow((distance - 220) / 760, 2))
        : Math.exp(-Math.pow(absDist / 480, 2)) * 0.48
      : distance <= 100
        ? Math.exp(-Math.pow((distance + 240) / 760, 2)) * 1.12
        : Math.exp(-Math.pow(absDist / 480, 2)) * 0.44;

  const oiBase = 48_00_000 * sideBias * wallBoost * (0.78 + rand() * 0.44);
  const oi = Math.max(15_000, Math.round(oiBase / 25) * 25);

  // Realistic intraday Chg in OI (put writing positive on up-day, call unwinding near ATM, call writing higher)
  const chgBias =
    type === 'pe'
      ? distance <= 150
        ? 0.16 + rand() * 0.18
        : -0.05 + rand() * 0.12
      : distance <= 50
        ? -0.22 + rand() * 0.16
        : 0.06 + rand() * 0.18;
  const chng_in_oi = Math.round((oi * chgBias) / 25) * 25;

  // Intraday traded volume highest around ATM ±350
  const volDecay = Math.exp(-Math.pow(absDist / 460, 1.4));
  const volume = Math.max(
    4_500,
    Math.round((oi * (1.8 + rand() * 2.4) * (0.25 + volDecay * 1.45)) / 50) * 50
  );

  // Tight liquid NIFTY spreads near ATM, wider deep OTM/ITM
  const spread = ltp < 15 ? 0.1 : ltp < 100 ? 0.25 : ltp < 400 ? 0.65 : 1.45;
  const bid = Number(Math.max(0.05, ltp - spread / 2).toFixed(2));
  const ask = Number((bid + spread).toFixed(2));
  const lotSize = 75;
  const bid_qty = Math.max(lotSize, Math.round((2 + rand() * 32) * (0.4 + volDecay)) * lotSize);
  const ask_qty = Math.max(lotSize, Math.round((2 + rand() * 32) * (0.4 + volDecay)) * lotSize);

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

/**
 * Generates a realistic 101-strike NIFTY 50 option chain centered around 25,400 (22,900 to 27,900).
 */
export function generateInitialChain(
  expiry: string = DEFAULT_EXPIRIES[0],
  seedOverride?: number
): OptionChainSnapshot {
  const expiryIdx = Math.max(0, DEFAULT_EXPIRIES.indexOf(expiry));
  const rand = createRng(seedOverride ?? hashExpiry(expiry) ^ 0x5f3759df);
  const sqrtT = daysToExpiryFactor(expiryIdx);

  const spotOffset = expiryIdx === 0 ? 0 : (rand() - 0.5) * 8;
  const spot = Number((BASE_SPOT + spotOffset).toFixed(2));
  const prevClose = BASE_PREV_CLOSE;
  const spotChange = Number((spot - prevClose).toFixed(2));
  const spotChangePct = Number(((spotChange / prevClose) * 100).toFixed(2));

  const centerStrike = Math.round(spot / STRIKE_STEP) * STRIKE_STEP;
  const halfSpan = Math.floor(TOTAL_STRIKES / 2); // 50 strikes below, ATM, 50 strikes above = 101 strikes
  const startStrike = centerStrike - halfSpan * STRIKE_STEP;

  const rows: OptionStrikeRow[] = [];
  for (let i = 0; i < TOTAL_STRIKES; i++) {
    const strike = startStrike + i * STRIKE_STEP;
    rows.push({
      strike,
      ce: buildOptionLeg('ce', strike, spot, sqrtT, rand),
      pe: buildOptionLeg('pe', strike, spot, sqrtT, rand),
    });
  }

  return {
    spot,
    spotChange,
    spotChangePct,
    prevClose,
    expiry,
    expiries: DEFAULT_EXPIRIES,
    updatedAt: new Date().toISOString(),
    rows,
  };
}

/**
 * Advances the simulated NIFTY 50 option chain by one realistic market tick.
 * Produces smooth spot micro-drift and updates OI, Chg OI, Volume, LTP, and Bid/Ask on active strikes.
 */
export function simulateNextTick(
  prev: OptionChainSnapshot,
  rng: () => number = Math.random
): OptionChainSnapshot {
  // Subtle mean-reverting NIFTY spot drift (±10 pts per tick)
  const reversion = (BASE_SPOT - prev.spot) * 0.04;
  const spotDelta = (rng() - 0.49) * 14 + reversion;
  const nextSpot = Number((prev.spot + spotDelta).toFixed(2));
  const spotChange = Number((nextSpot - prev.prevClose).toFixed(2));
  const spotChangePct = Number(((spotChange / prev.prevClose) * 100).toFixed(2));

  // Periodically simulate a realistic institutional block-order OI surge on one near-ATM strike
  const nearAtmStrikes = prev.rows
    .filter((r) => Math.abs(r.strike - nextSpot) <= 250)
    .map((r) => r.strike);
  const shouldBurst = rng() < 0.24 && nearAtmStrikes.length > 0;
  const burstStrike = shouldBurst
    ? nearAtmStrikes[Math.floor(rng() * nearAtmStrikes.length)]
    : null;
  const burstSide: 'ce' | 'pe' = rng() < 0.5 ? 'ce' : 'pe';

  const nextRows: OptionStrikeRow[] = prev.rows.map((row) => {
    const absDist = Math.abs(row.strike - nextSpot);
    // Higher tick activity near ATM ±750, occasional updates further out
    const activityProb = absDist <= 400 ? 0.72 : absDist <= 1000 ? 0.42 : 0.16;

    const updateLeg = (leg: OptionLeg, type: 'ce' | 'pe'): OptionLeg => {
      const isBurstLeg = burstStrike === row.strike && burstSide === type;
      if (!isBurstLeg && rng() > activityProb) return leg;

      const deltaApprox =
        type === 'ce'
          ? 1 / (1 + Math.exp((row.strike - nextSpot) / 260))
          : -1 / (1 + Math.exp(-(row.strike - nextSpot) / 260));

      let oiDeltaRaw = Math.round(((rng() - 0.46) * Math.max(4500, leg.oi * 0.012)) / 25) * 25;
      if (isBurstLeg && Math.abs(leg.chng_in_oi) >= 40_000) {
        const burstSign = rng() < 0.68 ? 1 : -1;
        const burstPct = 0.17 + rng() * 0.09; // 17%–26% surge in Chg OI
        oiDeltaRaw = Math.round((Math.abs(leg.chng_in_oi) * burstPct * burstSign) / 25) * 25;
      }
      const nextOi = Math.max(5000, leg.oi + oiDeltaRaw);
      const actualOiDelta = nextOi - leg.oi;
      const nextChgOi = leg.chng_in_oi + actualOiDelta;

      const volIncrement = Math.max(
        75,
        Math.round((rng() * Math.max(1200, Math.abs(actualOiDelta) * 1.4 + 3500)) / 75) * 75
      );
      const nextVol = leg.volume + volIncrement;

      const ltpDelta = deltaApprox * spotDelta + (rng() - 0.5) * 0.9;
      const nextLtp = Number(Math.max(0.05, Math.round((leg.ltp + ltpDelta) * 20) / 20).toFixed(2));
      const nextChg = Number((leg.chng + (nextLtp - leg.ltp)).toFixed(2));
      const nextIv = Number(Math.max(7.5, Math.min(52, leg.iv + (rng() - 0.5) * 0.18)).toFixed(2));

      const spread = nextLtp < 15 ? 0.1 : nextLtp < 100 ? 0.25 : nextLtp < 400 ? 0.65 : 1.4;
      const nextBid = Number(Math.max(0.05, nextLtp - spread / 2).toFixed(2));
      const nextAsk = Number((nextBid + spread).toFixed(2));
      const nextBidQty = Math.max(75, Math.round((leg.bid_qty + (rng() - 0.5) * 450) / 75) * 75);
      const nextAskQty = Math.max(75, Math.round((leg.ask_qty + (rng() - 0.5) * 450) / 75) * 75);

      return {
        oi: nextOi,
        chng_in_oi: nextChgOi,
        volume: nextVol,
        iv: nextIv,
        ltp: nextLtp,
        chng: nextChg,
        bid_qty: nextBidQty,
        bid: nextBid,
        ask: nextAsk,
        ask_qty: nextAskQty,
      };
    };

    return {
      strike: row.strike,
      ce: updateLeg(row.ce, 'ce'),
      pe: updateLeg(row.pe, 'pe'),
    };
  });

  return {
    ...prev,
    spot: nextSpot,
    spotChange,
    spotChangePct,
    updatedAt: new Date().toISOString(),
    rows: nextRows,
  };
}
