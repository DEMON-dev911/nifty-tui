import test from 'node:test';
import assert from 'node:assert/strict';
import { generateInitialChain, DEFAULT_EXPIRIES } from './optionChainSim';
import {
  MAX_SPARKLINE_TICKS,
  appendSnapshotToHistory,
  detectOiSpikeAlerts,
  getRecentTicks,
  seedInitialHistory,
} from './strikeAlerts';
import type { StrikeHistoryMap } from '../types/optionChain';

test('seedInitialHistory creates 10 ticks per strike ending at the current snapshot values', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);
  const now = 1_760_000_000_000;
  const history = seedInitialHistory(snapshot, now, 3_000);

  const sampleRow = snapshot.rows[50];
  const recent = getRecentTicks(history, sampleRow.strike);

  assert.equal(recent.length, MAX_SPARKLINE_TICKS);
  assert.equal(recent[recent.length - 1].ceLtp, sampleRow.ce.ltp);
  assert.equal(recent[recent.length - 1].peLtp, sampleRow.pe.ltp);
  assert.equal(recent[recent.length - 1].ceChgOi, sampleRow.ce.chng_in_oi);
  assert.equal(recent[recent.length - 1].peChgOi, sampleRow.pe.chng_in_oi);
  assert.ok(recent[0].timestamp < recent[recent.length - 1].timestamp);
});

test('appendSnapshotToHistory appends new ticks and getRecentTicks caps sparkline series to last 10 ticks', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);
  let history = seedInitialHistory(snapshot, 1_000_000, 3_000);

  for (let i = 1; i <= 5; i++) {
    history = appendSnapshotToHistory(history, snapshot, 1_000_000 + i * 3_000);
  }

  const strike = snapshot.rows[50].strike;
  const recent10 = getRecentTicks(history, strike, 10);
  assert.equal(recent10.length, 10);
  assert.equal(recent10[9].timestamp, 1_000_000 + 5 * 3_000);
});

test('detectOiSpikeAlerts flags strikes exceeding 15% OI change within 30 seconds and ignores older or smaller changes', () => {
  const now = 2_000_000;
  const history: StrikeHistoryMap = {
    // Strike 25400: +20% Call Chg OI surge in 15s -> SHOULD alert
    25400: [
      { timestamp: now - 15_000, ceLtp: 140, peLtp: 120, ceChgOi: 500_000, peChgOi: 400_000, ceOi: 5_000_000, peOi: 4_500_000 },
      { timestamp: now, ceLtp: 145, peLtp: 116, ceChgOi: 600_000, peChgOi: 410_000, ceOi: 5_100_000, peOi: 4_510_000 },
    ],
    // Strike 25450: +5% change in 15s -> should NOT alert at 15% threshold
    25450: [
      { timestamp: now - 15_000, ceLtp: 110, peLtp: 150, ceChgOi: 500_000, peChgOi: 400_000, ceOi: 3_000_000, peOi: 3_500_000 },
      { timestamp: now, ceLtp: 111, peLtp: 149, ceChgOi: 525_000, peChgOi: 405_000, ceOi: 3_025_000, peOi: 3_505_000 },
    ],
    // Strike 25500: +25% change, but baseline tick is 45s old (outside 30s window) -> should NOT alert
    25500: [
      { timestamp: now - 45_000, ceLtp: 80, peLtp: 190, ceChgOi: 400_000, peChgOi: 600_000, ceOi: 6_000_000, peOi: 7_000_000 },
      { timestamp: now - 10_000, ceLtp: 84, peLtp: 185, ceChgOi: 495_000, peChgOi: 610_000, ceOi: 6_095_000, peOi: 7_010_000 },
      { timestamp: now, ceLtp: 85, peLtp: 184, ceChgOi: 500_000, peChgOi: 615_000, ceOi: 6_100_000, peOi: 7_015_000 },
    ],
    // Strike 25550: -18% Put Chg OI unwinding in 21s -> SHOULD alert on PE side
    25550: [
      { timestamp: now - 21_000, ceLtp: 62, peLtp: 220, ceChgOi: 300_000, peChgOi: 500_000, ceOi: 2_500_000, peOi: 4_000_000 },
      { timestamp: now, ceLtp: 64, peLtp: 215, ceChgOi: 305_000, peChgOi: 410_000, ceOi: 2_505_000, peOi: 3_910_000 },
    ],
  };

  const alerts = detectOiSpikeAlerts(history, 15, 30_000, now);

  assert.ok(alerts[25400], 'Expected 25400 to trigger alert');
  assert.equal(alerts[25400].side, 'ce');
  assert.equal(alerts[25400].cePctChange, 20);
  assert.equal(alerts[25400].windowSec, 15);

  assert.equal(alerts[25450], undefined, 'Expected 25450 below threshold not to trigger');
  assert.equal(alerts[25500], undefined, 'Expected 25500 outside 30s window not to trigger');

  assert.ok(alerts[25550], 'Expected 25550 to trigger unwinding alert');
  assert.equal(alerts[25550].side, 'pe');
  assert.equal(alerts[25550].pePctChange, -18);
});
