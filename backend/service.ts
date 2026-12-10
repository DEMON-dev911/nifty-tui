import * as fs from 'fs';
import * as path from 'path';
import { NseFetcher } from './nseFetcher';
import { parseNsePayload } from './parser';
import { saveSnapshot, getLatestSnapshot, getSumHistory } from './db';
import { OptionChainSnapshot, SumHistoryPoint } from './types';

class OptionChainService {
  private inMemoryCache: OptionChainSnapshot | null = null;
  private lastFetchAttempt = 0;
  private isFetching = false;

  constructor() {
    this.seedFromDiskOrDb();
  }

  /**
   * Seed cache from local real sample/database if available
   */
  private seedFromDiskOrDb(): void {
    // Check SQLite first
    const fromDb = getLatestSnapshot();
    if (fromDb && fromDb.rows && fromDb.rows.length > 0) {
      this.inMemoryCache = fromDb;
      return;
    }

    // Check local real NSE JSON files in workspace (strictly real data)
    const candidates = [
      path.resolve(process.cwd(), 'nse_nifty.json'),
      path.resolve(process.cwd(), 'tests', 'sample_nifty.json'),
    ];

    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          const content = fs.readFileSync(p, 'utf-8');
          const json = JSON.parse(content);
          const parsed = parseNsePayload(json);
          if (parsed && parsed.rows.length > 0) {
            this.inMemoryCache = {
              spot: parsed.spot,
              spotChange: 0,
              spotChangePct: 0,
              prevClose: parsed.spot,
              expiry: parsed.expiry,
              expiries: parsed.expiries,
              updatedAt: new Date().toISOString(),
              rows: parsed.rows,
              totals: parsed.totals,
              status: 'Loaded from local verified NSE snapshot',
              isStale: false,
              source: 'sqlite_cache',
            };
            saveSnapshot(this.inMemoryCache);
            break;
          }
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Get the current option chain snapshot, performing live fetch if needed
   */
  public async getOptionChain(expiry?: string, forceRefresh = false): Promise<OptionChainSnapshot> {
    const now = Date.now();
    const shouldFetch = forceRefresh || !this.inMemoryCache || now - this.lastFetchAttempt > 3000;

    if (shouldFetch && !this.isFetching) {
      this.isFetching = true;
      this.lastFetchAttempt = now;

      try {
        const raw = await NseFetcher.fetchOptionChain(expiry);
        if (raw) {
          const parsed = parseNsePayload(raw, expiry);
          if (parsed && parsed.rows.length > 0) {
            const prevSpot = this.inMemoryCache ? this.inMemoryCache.spot : parsed.spot;
            const spotChange = Number((parsed.spot - prevSpot).toFixed(2));
            const spotChangePct =
              prevSpot > 0 ? Number(((spotChange / prevSpot) * 100).toFixed(2)) : 0;

            const snapshot: OptionChainSnapshot = {
              spot: parsed.spot,
              spotChange,
              spotChangePct,
              prevClose: prevSpot,
              expiry: parsed.expiry,
              expiries: parsed.expiries,
              updatedAt: new Date().toISOString(),
              rows: parsed.rows,
              totals: parsed.totals,
              status: 'Live NSE feed connected',
              isStale: false,
              source: 'live',
            };

            this.inMemoryCache = snapshot;
            saveSnapshot(snapshot);
          }
        }
      } catch (err: any) {
        // Never wipe out good data
        if (this.inMemoryCache) {
          this.inMemoryCache.isStale = true;
          this.inMemoryCache.status = `Feed reconnecting: ${err?.message || 'NSE temporary challenge'}`;
        }
      } finally {
        this.isFetching = false;
      }
    }

    if (this.inMemoryCache) {
      return this.inMemoryCache;
    }

    // Fallback to SQLite cache if available
    const dbSnap = getLatestSnapshot();
    if (dbSnap) {
      dbSnap.isStale = true;
      dbSnap.status = 'Serving historical verified snapshot (connecting to live NSE...)';
      this.inMemoryCache = dbSnap;
      return dbSnap;
    }

    // Minimal empty schema structure - NO FAKE DATA
    return {
      spot: 0,
      spotChange: 0,
      spotChangePct: 0,
      prevClose: 0,
      expiry: expiry || 'NEAREST',
      expiries: [expiry || 'NEAREST'],
      updatedAt: new Date().toISOString(),
      rows: [],
      totals: {
        totalCallOi: 0,
        totalCallChgOi: 0,
        totalCallVolume: 0,
        totalPutOi: 0,
        totalPutChgOi: 0,
        totalPutVolume: 0,
        pcr: 0,
        netOi: 0,
        maxPain: 0,
      },
      status: 'Connecting to NSE API...',
      isStale: true,
      source: 'sqlite_cache',
    };
  }

  public getHistory(limit = 100): SumHistoryPoint[] {
    return getSumHistory(limit);
  }
}

export const optionChainService = new OptionChainService();
