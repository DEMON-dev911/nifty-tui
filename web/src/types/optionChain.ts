export interface OptionLeg {
  oi: number;
  chng_in_oi: number;
  volume: number;
  iv: number;
  ltp: number;
  chng: number;
  bid_qty: number;
  bid: number;
  ask: number;
  ask_qty: number;
}

export interface OptionStrikeRow {
  strike: number;
  ce: OptionLeg;
  pe: OptionLeg;
}

export interface OptionChainSnapshot {
  spot: number;
  spotChange: number;
  spotChangePct: number;
  prevClose: number;
  expiry: string;
  expiries: string[];
  updatedAt: string;
  rows: OptionStrikeRow[];
}

export type FeedMode = 'live' | 'simulation';
export type ConnectionStatus =
  | 'live'
  | 'simulated'
  | 'fallback'
  | 'stale'
  | 'paused';

export type ColumnMode = 'compact' | 'full';
export type StrikeRangeMode = 'atm15' | 'all';
export type QuickFilterMode = 'all' | 'atm_focus' | 'high_oi' | 'oi_spikes';
export type NavSection = 'option_chain' | 'oi_pcr_sums' | 'feed_settings';

export type FlashDirection = 'up' | 'down';

export interface LegFlashDiff {
  oi?: FlashDirection;
  chng_in_oi?: FlashDirection;
  volume?: FlashDirection;
}

export interface StrikeFlashDiff {
  ce?: LegFlashDiff;
  pe?: LegFlashDiff;
}

export type TickDiffMap = Record<number, StrikeFlashDiff>;

export interface StrikeTickPoint {
  timestamp: number;
  ceLtp: number;
  peLtp: number;
  ceChgOi: number;
  peChgOi: number;
  ceOi: number;
  peOi: number;
}

export type StrikeHistoryMap = Record<number, StrikeTickPoint[]>;

export interface StrikeOiSpikeAlert {
  strike: number;
  side: 'ce' | 'pe' | 'both';
  cePctChange: number;
  pePctChange: number;
  maxAbsPct: number;
  dominantSide: 'ce' | 'pe';
  dominantPct: number;
  windowSec: number;
  triggeredAt: number;
}

export type StrikeAlertMap = Record<number, StrikeOiSpikeAlert>;

export interface ChainTotals {
  totalCallOi: number;
  totalCallChgOi: number;
  totalCallVolume: number;
  totalPutOi: number;
  totalPutChgOi: number;
  totalPutVolume: number;
  pcr: number;
  pcrVolume: number;
  netChgOiDelta: number;
  sentiment: 'Bullish' | 'Neutral' | 'Bearish';
  maxCallOiStrike: number | null;
  maxCallOiValue: number;
  maxPutOiStrike: number | null;
  maxPutOiValue: number;
  maxPainStrike: number | null;
}
