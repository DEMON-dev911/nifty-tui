import { DatabaseSync } from 'node:sqlite';
import * as fs from 'fs';
import * as path from 'path';
import { OptionChainSnapshot, SumHistoryPoint } from './types';

let dbInstance: DatabaseSync | null = null;

function getDbPath(): string {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    return '/tmp/nifty_chain.db';
  }
  const localDir = path.resolve(process.cwd(), 'backend');
  if (!fs.existsSync(localDir)) {
    fs.mkdirSync(localDir, { recursive: true });
  }
  return path.join(localDir, 'nifty_chain.db');
}

export function getDatabase(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  const db = new DatabaseSync(dbPath);

  // Initialize schema with full delta tracking
  db.exec(`
    CREATE TABLE IF NOT EXISTS chain_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      epoch INTEGER NOT NULL,
      spot REAL NOT NULL,
      expiry TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sum_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      epoch INTEGER NOT NULL,
      spot REAL NOT NULL,
      expiry TEXT NOT NULL,
      total_call_oi INTEGER NOT NULL,
      total_call_chg_oi INTEGER NOT NULL,
      total_call_volume INTEGER NOT NULL,
      total_put_oi INTEGER NOT NULL,
      total_put_chg_oi INTEGER NOT NULL,
      total_put_volume INTEGER NOT NULL,
      net_oi INTEGER NOT NULL DEFAULT 0,
      pcr REAL NOT NULL,
      delta_call_oi INTEGER NOT NULL DEFAULT 0,
      delta_call_chg_oi INTEGER NOT NULL DEFAULT 0,
      delta_call_volume INTEGER NOT NULL DEFAULT 0,
      delta_put_oi INTEGER NOT NULL DEFAULT 0,
      delta_put_chg_oi INTEGER NOT NULL DEFAULT 0,
      delta_put_volume INTEGER NOT NULL DEFAULT 0,
      delta_net_oi INTEGER NOT NULL DEFAULT 0,
      delta_pcr REAL NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_epoch ON chain_snapshots(epoch);
    CREATE INDEX IF NOT EXISTS idx_sum_history_epoch ON sum_history(epoch);
  `);

  // Auto-migrate sum_history columns if an older schema existed
  const migrationColumns = [
    'delta_call_oi INTEGER NOT NULL DEFAULT 0',
    'delta_call_chg_oi INTEGER NOT NULL DEFAULT 0',
    'delta_call_volume INTEGER NOT NULL DEFAULT 0',
    'delta_put_oi INTEGER NOT NULL DEFAULT 0',
    'delta_put_chg_oi INTEGER NOT NULL DEFAULT 0',
    'delta_put_volume INTEGER NOT NULL DEFAULT 0',
    'delta_net_oi INTEGER NOT NULL DEFAULT 0',
    'delta_pcr REAL NOT NULL DEFAULT 0',
    'net_oi INTEGER NOT NULL DEFAULT 0',
    'total_call_chg_oi INTEGER NOT NULL DEFAULT 0',
    'total_call_volume INTEGER NOT NULL DEFAULT 0',
    'total_put_chg_oi INTEGER NOT NULL DEFAULT 0',
    'total_put_volume INTEGER NOT NULL DEFAULT 0',
  ];

  for (const col of migrationColumns) {
    try {
      db.exec(`ALTER TABLE sum_history ADD COLUMN ${col}`);
    } catch {
      // Column likely already exists
    }
  }

  dbInstance = db;
  return db;
}

export function saveSnapshot(snapshot: OptionChainSnapshot): void {
  try {
    const db = getDatabase();
    const epoch = Math.floor(new Date(snapshot.updatedAt).getTime() / 1000) || Math.floor(Date.now() / 1000);
    const payloadJson = JSON.stringify(snapshot);

    const insertSnap = db.prepare(`
      INSERT INTO chain_snapshots (timestamp, epoch, spot, expiry, payload_json)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertSnap.run(snapshot.updatedAt, epoch, snapshot.spot, snapshot.expiry, payloadJson);

    // Compute delta with previous history record
    const lastRow = db
      .prepare(`
        SELECT
          total_call_oi, total_call_chg_oi, total_call_volume,
          total_put_oi, total_put_chg_oi, total_put_volume,
          net_oi, pcr
        FROM sum_history
        ORDER BY id DESC LIMIT 1
      `)
      .get() as
      | {
          total_call_oi: number;
          total_call_chg_oi: number;
          total_call_volume: number;
          total_put_oi: number;
          total_put_chg_oi: number;
          total_put_volume: number;
          net_oi: number;
          pcr: number;
        }
      | undefined;

    const deltaCallOi = lastRow ? snapshot.totals.totalCallOi - lastRow.total_call_oi : 0;
    const deltaCallChgOi = lastRow ? snapshot.totals.totalCallChgOi - (lastRow.total_call_chg_oi || 0) : 0;
    const deltaCallVolume = lastRow ? snapshot.totals.totalCallVolume - (lastRow.total_call_volume || 0) : 0;

    const deltaPutOi = lastRow ? snapshot.totals.totalPutOi - lastRow.total_put_oi : 0;
    const deltaPutChgOi = lastRow ? snapshot.totals.totalPutChgOi - (lastRow.total_put_chg_oi || 0) : 0;
    const deltaPutVolume = lastRow ? snapshot.totals.totalPutVolume - (lastRow.total_put_volume || 0) : 0;

    const deltaNetOi = lastRow ? snapshot.totals.netOi - (lastRow.net_oi || 0) : 0;
    const deltaPcr = lastRow ? Number((snapshot.totals.pcr - lastRow.pcr).toFixed(4)) : 0;

    const insertHist = db.prepare(`
      INSERT INTO sum_history (
        timestamp, epoch, spot, expiry,
        total_call_oi, total_call_chg_oi, total_call_volume,
        total_put_oi, total_put_chg_oi, total_put_volume,
        net_oi, pcr,
        delta_call_oi, delta_call_chg_oi, delta_call_volume,
        delta_put_oi, delta_put_chg_oi, delta_put_volume,
        delta_net_oi, delta_pcr
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertHist.run(
      snapshot.updatedAt,
      epoch,
      snapshot.spot,
      snapshot.expiry,
      snapshot.totals.totalCallOi,
      snapshot.totals.totalCallChgOi,
      snapshot.totals.totalCallVolume,
      snapshot.totals.totalPutOi,
      snapshot.totals.totalPutChgOi,
      snapshot.totals.totalPutVolume,
      snapshot.totals.netOi,
      snapshot.totals.pcr,
      deltaCallOi,
      deltaCallChgOi,
      deltaCallVolume,
      deltaPutOi,
      deltaPutChgOi,
      deltaPutVolume,
      deltaNetOi,
      deltaPcr
    );
  } catch (err) {
    if (process.env.DEBUG_SQLITE) {
      console.error('[SQLite saveSnapshot error]', err);
    }
  }
}

export function getLatestSnapshot(): OptionChainSnapshot | null {
  try {
    const db = getDatabase();
    const row = db
      .prepare('SELECT payload_json FROM chain_snapshots ORDER BY id DESC LIMIT 1')
      .get() as { payload_json: string } | undefined;

    if (row && row.payload_json) {
      const snap: OptionChainSnapshot = JSON.parse(row.payload_json);
      snap.source = 'sqlite_cache';
      return snap;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getSumHistory(limit = 100): SumHistoryPoint[] {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT
          id, timestamp, epoch, spot, expiry,
          total_call_oi as totalCallOi,
          total_call_chg_oi as totalCallChgOi,
          total_call_volume as totalCallVolume,
          total_put_oi as totalPutOi,
          total_put_chg_oi as totalPutChgOi,
          total_put_volume as totalPutVolume,
          net_oi as netOi,
          pcr,
          delta_call_oi as deltaCallOi,
          delta_call_chg_oi as deltaCallChgOi,
          delta_call_volume as deltaCallVolume,
          delta_put_oi as deltaPutOi,
          delta_put_chg_oi as deltaPutChgOi,
          delta_put_volume as deltaPutVolume,
          delta_net_oi as deltaNetOi,
          delta_pcr as deltaPcr
        FROM sum_history
        ORDER BY id DESC
        LIMIT ?
      `)
      .all(limit) as unknown as SumHistoryPoint[];

    return rows.reverse();
  } catch {
    return [];
  }
}
