import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatIndianNumber,
  formatSignedIndian,
  formatIndianPrice,
} from './formatters';
import {
  findAtmStrike,
  filterOptionRows,
  calculateChainTotals,
  computeTickDiffs,
  getPageForStrike,
  normalizeOptionChainPayload,
} from './optionChainMath';
import { generateInitialChain, simulateNextTick, DEFAULT_EXPIRIES } from './optionChainSim';

test('formatIndianNumber formats Indian comma groupings accurately', () => {
  assert.equal(formatIndianNumber(0), '0');
  assert.equal(formatIndianNumber(950), '950');
  assert.equal(formatIndianNumber(289600), '2,89,600');
  assert.equal(formatIndianNumber(10080589), '1,00,80,589');
  assert.equal(formatIndianNumber(-124735), '-1,24,735');
  assert.equal(formatSignedIndian(124735), '+1,24,735');
  assert.equal(formatSignedIndian(-124735), '-1,24,735');
  assert.equal(formatIndianPrice(25418.65), '25,418.65');
});

test('generateInitialChain builds exactly 101 valid NIFTY strikes at 50-pt intervals', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);
  assert.equal(snapshot.rows.length, 101);
  assert.equal(snapshot.rows[1].strike - snapshot.rows[0].strike, 50);

  const atm = findAtmStrike(snapshot.rows, snapshot.spot);
  assert.equal(atm, 25400);

  for (const row of snapshot.rows) {
    assert.ok(row.ce.oi > 0 && row.pe.oi > 0);
    assert.ok(row.ce.ltp > 0 && row.pe.ltp > 0);
    assert.ok(row.ce.ask >= row.ce.bid);
    assert.ok(row.pe.ask >= row.pe.bid);
  }
});

test('filterOptionRows supports ATM ±15, All Strikes, ATM Focus, High OI, and strike search', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);

  const atm15 = filterOptionRows(snapshot.rows, snapshot.spot, 'atm15', 'all', '');
  assert.equal(atm15.length, 31);

  const allStrikes = filterOptionRows(snapshot.rows, snapshot.spot, 'all', 'all', '');
  assert.equal(allStrikes.length, 101);

  const atmFocus = filterOptionRows(snapshot.rows, snapshot.spot, 'all', 'atm_focus', '');
  assert.equal(atmFocus.length, 11);

  const searched = filterOptionRows(snapshot.rows, snapshot.spot, 'all', 'all', '25500');
  assert.equal(searched.length, 1);
  assert.equal(searched[0].strike, 25500);

  const searchedWithComma = filterOptionRows(snapshot.rows, snapshot.spot, 'all', 'all', '25,500');
  assert.equal(searchedWithComma.length, 1);
  assert.equal(searchedWithComma[0].strike, 25500);
});

test('calculateChainTotals computes PCR, totals, resistance/support, and Max Pain accurately', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);
  const totals = calculateChainTotals(snapshot.rows);

  assert.ok(totals.totalCallOi > 0);
  assert.ok(totals.totalPutOi > 0);
  assert.equal(
    Number(totals.pcr.toFixed(4)),
    Number((totals.totalPutOi / totals.totalCallOi).toFixed(4))
  );
  assert.ok(totals.maxCallOiStrike !== null);
  assert.ok(totals.maxPutOiStrike !== null);
  assert.ok(totals.maxPainStrike !== null);
});

test('simulateNextTick advances ticks and computeTickDiffs tracks up/down flashes', () => {
  const initial = generateInitialChain(DEFAULT_EXPIRIES[0], 100);
  let seed = 7;
  const deterministicRng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const next = simulateNextTick(initial, deterministicRng);
  assert.equal(next.rows.length, 101);

  const diffs = computeTickDiffs(initial.rows, next.rows);
  const changedCount = Object.keys(diffs).length;
  assert.ok(changedCount > 10, `Expected >10 strikes to update on tick, got ${changedCount}`);
});

test('getPageForStrike locates the correct 1-based page for Center ATM', () => {
  const snapshot = generateInitialChain(DEFAULT_EXPIRIES[0], 42);
  const atmStrike = findAtmStrike(snapshot.rows, snapshot.spot);
  // In 101 strikes centered at index 50, pageSize 15 => Math.floor(50 / 15) + 1 = 4
  assert.equal(getPageForStrike(snapshot.rows, atmStrike, 15), 4);
  assert.equal(getPageForStrike(snapshot.rows, 99999, 15), 1);
});

test('normalizeOptionChainPayload accepts valid backend JSON and rejects empty/zero responses', () => {
  // Reject empty or corrupt payloads so existing rows are never overwritten
  assert.equal(normalizeOptionChainPayload(null, DEFAULT_EXPIRIES[0], DEFAULT_EXPIRIES), null);
  assert.equal(
    normalizeOptionChainPayload({ spot: 25400, rows: [] }, DEFAULT_EXPIRIES[0], DEFAULT_EXPIRIES),
    null
  );
  assert.equal(
    normalizeOptionChainPayload(
      {
        spot: 25400,
        rows: [
          {
            strike: 25400,
            ce: { oi: 0, chng_in_oi: 0, volume: 0, iv: 0, ltp: 0, chng: 0, bid_qty: 0, bid: 0, ask: 0, ask_qty: 0 },
            pe: { oi: 0, chng_in_oi: 0, volume: 0, iv: 0, ltp: 0, chng: 0, bid_qty: 0, bid: 0, ask: 0, ask_qty: 0 },
          },
        ],
      },
      DEFAULT_EXPIRIES[0],
      DEFAULT_EXPIRIES
    ),
    null
  );

  // Accept valid payload
  const valid = normalizeOptionChainPayload(
    {
      spot: 25450.25,
      expiry: '26 Nov 2026',
      updatedAt: '2026-11-26T09:15:00.000Z',
      rows: [
        {
          strike: 25450,
          ce: {
            oi: 5400000,
            chng_in_oi: 320000,
            volume: 12000000,
            iv: 13.4,
            ltp: 142.5,
            chng: 12.3,
            bid_qty: 450,
            bid: 142.2,
            ask: 142.8,
            ask_qty: 525,
          },
          pe: {
            oi: 6100000,
            chng_in_oi: 480000,
            volume: 13500000,
            iv: 14.1,
            ltp: 131.75,
            chng: -8.4,
            bid_qty: 600,
            bid: 131.5,
            ask: 132.0,
            ask_qty: 375,
          },
        },
      ],
    },
    DEFAULT_EXPIRIES[0],
    DEFAULT_EXPIRIES
  );

  assert.ok(valid !== null);
  assert.equal(valid.spot, 25450.25);
  assert.equal(valid.rows.length, 1);
  assert.equal(valid.rows[0].ce.oi, 5400000);
  assert.equal(valid.rows[0].pe.ltp, 131.75);
});
