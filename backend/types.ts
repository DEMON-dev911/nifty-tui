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

export interface StrikeRow {
  strike: number;
  ce: OptionLeg;
  pe: OptionLeg;
}

export interface ChainTotals {
  totalCallOi: number;
  totalCallChgOi: number;
  totalCallVolume: number;
  totalPutOi: number;
  totalPutChgOi: number;
  totalPutVolume: number;
  pcr: number;
  netOi: number; // Put OI - Call OI
  maxPain: number;
}

export interface OptionChainSnapshot {
  spot: number;
  spotChange: number;
  spotChangePct: number;
  prevClose: number;
  expiry: string;
  expiries: string[];
  updatedAt: string;
  rows: StrikeRow[];
  totals: ChainTotals;
  status: string;
  isStale: boolean;
  source: 'live' | 'sqlite_cache';
}

export interface SumHistoryPoint {
  id?: number;
  timestamp: string;
  epoch: number;
  spot: number;
  expiry: string;
  totalCallOi: number;
  totalCallChgOi: number;
  totalCallVolume: number;
  totalPutOi: number;
  totalPutChgOi: number;
  totalPutVolume: number;
  netOi: number;
  pcr: number;
  deltaCallOi: number;
  deltaCallChgOi: number;
  deltaCallVolume: number;
  deltaPutOi: number;
  deltaPutChgOi: number;
  deltaPutVolume: number;
  deltaNetOi: number;
  deltaPcr: number;
}
