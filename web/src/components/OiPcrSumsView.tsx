import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { useOptionChainStore } from '../store/useOptionChainStore';
import {
  formatIndianCompact,
  formatIndianNumber,
  formatSignedIndian,
  formatStrike,
} from '../utils/formatters';
import {
  calculateChainTotals,
  filterOptionRows,
  findAtmStrike,
} from '../utils/optionChainMath';

export function OiPcrSumsView() {
  const snapshot = useOptionChainStore((s) => s.snapshot);
  const strikeRange = useOptionChainStore((s) => s.strikeRange);
  const setStrikeRange = useOptionChainStore((s) => s.setStrikeRange);
  const setActiveNav = useOptionChainStore((s) => s.setActiveNav);
  const setSearchQuery = useOptionChainStore((s) => s.setSearchQuery);

  const scopedRows = useMemo(
    () => filterOptionRows(snapshot.rows, snapshot.spot, strikeRange, 'all', ''),
    [snapshot.rows, snapshot.spot, strikeRange]
  );

  const totals = useMemo(() => calculateChainTotals(scopedRows), [scopedRows]);
  const fullTotals = useMemo(() => calculateChainTotals(snapshot.rows), [snapshot.rows]);
  const atmStrike = useMemo(
    () => findAtmStrike(snapshot.rows, snapshot.spot),
    [snapshot.rows, snapshot.spot]
  );

  // Take ATM ±8 strikes (17 strikes) for clean OI distribution butterfly chart
  const chartRows = useMemo(() => {
    const sorted = [...snapshot.rows].sort((a, b) => a.strike - b.strike);
    const atmIdx = atmStrike !== null ? sorted.findIndex((r) => r.strike === atmStrike) : -1;
    if (atmIdx === -1) return sorted.slice(0, 17);
    return sorted.slice(Math.max(0, atmIdx - 8), Math.min(sorted.length, atmIdx + 9));
  }, [snapshot.rows, atmStrike]);

  const maxChartOi = useMemo(() => {
    let m = 1;
    for (const r of chartRows) {
      if (r.ce.oi > m) m = r.ce.oi;
      if (r.pe.oi > m) m = r.pe.oi;
    }
    return m;
  }, [chartRows]);

  // Top 6 strikes by combined Call + Put OI
  const topActiveStrikes = useMemo(() => {
    return [...scopedRows]
      .sort((a, b) => b.ce.oi + b.pe.oi - (a.ce.oi + a.pe.oi))
      .slice(0, 6);
  }, [scopedRows]);

  // Clamp PCR needle between 0.4 and 1.8 for sentiment meter
  const pcrPositionPct = Math.max(
    4,
    Math.min(96, ((totals.pcr - 0.4) / (1.8 - 0.4)) * 100)
  );

  const inspectStrike = (strike: number) => {
    setSearchQuery(String(strike));
    setActiveNav('option_chain');
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Scope Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white/55 px-5 py-3 shadow-[0_1px_8px_rgba(15,23,42,0.03)]">
        <div>
          <h2 className="text-[15px] font-bold text-[#141618]">OI &amp; PCR Totals Overview</h2>
          <p className="text-[12.5px] text-[#5F6670]">
            Live open interest concentration, intraday buildup delta, and expiry positioning for{' '}
            <span className="font-mono font-semibold text-[#181A1C]">{snapshot.expiry}</span>
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-full bg-white/80 p-1">
          <button
            type="button"
            onClick={() => setStrikeRange('atm15')}
            className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              strikeRange === 'atm15'
                ? 'bg-[#E7FD6D] text-[#141618]'
                : 'text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            ATM ±15 ({filterOptionRows(snapshot.rows, snapshot.spot, 'atm15', 'all', '').length})
          </button>
          <button
            type="button"
            onClick={() => setStrikeRange('all')}
            className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              strikeRange === 'all'
                ? 'bg-[#E7FD6D] text-[#141618]'
                : 'text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            All Strikes ({snapshot.rows.length})
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[22px] bg-white p-5 shadow-[0_2px_16px_rgba(15,23,42,0.04)]">
          <div className="text-[12px] font-medium text-[#6B7280]">Total Call OI</div>
          <div className="mt-1.5 font-mono text-[22px] font-bold text-[#141618] tabular-nums">
            {formatIndianNumber(totals.totalCallOi)}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[12px]">
            <span className="text-[#6B7280]">Chg OI</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                totals.totalCallChgOi >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatSignedIndian(totals.totalCallChgOi)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[12px]">
            <span className="text-[#6B7280]">Call Volume</span>
            <span className="font-mono font-medium text-[#3B4046] tabular-nums">
              {formatIndianCompact(totals.totalCallVolume)}
            </span>
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-5 shadow-[0_2px_16px_rgba(15,23,42,0.04)]">
          <div className="text-[12px] font-medium text-[#6B7280]">Total Put OI</div>
          <div className="mt-1.5 font-mono text-[22px] font-bold text-[#141618] tabular-nums">
            {formatIndianNumber(totals.totalPutOi)}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[12px]">
            <span className="text-[#6B7280]">Chg OI</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                totals.totalPutChgOi >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatSignedIndian(totals.totalPutChgOi)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[12px]">
            <span className="text-[#6B7280]">Put Volume</span>
            <span className="font-mono font-medium text-[#3B4046] tabular-nums">
              {formatIndianCompact(totals.totalPutVolume)}
            </span>
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-5 shadow-[0_2px_16px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#6B7280]">
            <span>Put-Call Ratio (OI)</span>
            <span
              className={`font-semibold ${
                totals.sentiment === 'Bullish'
                  ? 'text-emerald-700'
                  : totals.sentiment === 'Bearish'
                    ? 'text-rose-700'
                    : 'text-[#3B4046]'
              }`}
            >
              {totals.sentiment}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[24px] font-bold text-[#141618] tabular-nums">
            {totals.pcr.toFixed(2)}
          </div>
          {/* Sentiment Meter */}
          <div className="mt-3">
            <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-rose-200 via-slate-200 to-emerald-200">
              <div
                className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#181A1C] shadow"
                style={{ left: `${pcrPositionPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-[#6B7280]">
              <span>0.4 Bearish</span>
              <span>1.0 Neutral</span>
              <span>1.8 Bullish</span>
            </div>
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-5 shadow-[0_2px_16px_rgba(15,23,42,0.04)]">
          <div className="text-[12px] font-medium text-[#6B7280]">Key Structural Levels</div>
          <div className="mt-2 space-y-2 text-[12.5px]">
            <div className="flex items-center justify-between">
              <span className="text-[#5F6670]">Call Wall (Resistance)</span>
              <span className="font-mono font-bold text-rose-700 tabular-nums">
                {totals.maxCallOiStrike ? formatStrike(totals.maxCallOiStrike) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5F6670]">Put Wall (Support)</span>
              <span className="font-mono font-bold text-emerald-700 tabular-nums">
                {totals.maxPutOiStrike ? formatStrike(totals.maxPutOiStrike) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2">
              <span className="text-[#5F6670]">Expiry Max Pain</span>
              <span className="font-mono font-bold text-[#141618] tabular-nums">
                {fullTotals.maxPainStrike ? formatStrike(fullTotals.maxPainStrike) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5F6670]">Net Chg OI (PE - CE)</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  totals.netChgOiDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatSignedIndian(totals.netChgOiDelta)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Two-Column Analytics Row */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
        {/* Butterfly OI Concentration Chart around ATM */}
        <div className="rounded-[24px] bg-white p-5 shadow-[0_2px_18px_rgba(15,23,42,0.04)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-bold text-[#141618]">
                Call vs Put OI Walls (ATM ±8)
              </h3>
              <p className="text-[12px] text-[#6B7280]">
                Compare Call resistance (left) against Put support (right) around spot
              </p>
            </div>
            <div className="flex items-center gap-4 text-[12px] font-medium text-[#5F6670]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#181A1C]" aria-hidden="true" />
                Call OI
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#B8D926]" aria-hidden="true" />
                Put OI
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {chartRows.map((row) => {
              const isAtm = row.strike === atmStrike;
              const cePct = Math.max(2, Math.round((row.ce.oi / maxChartOi) * 100));
              const pePct = Math.max(2, Math.round((row.pe.oi / maxChartOi) * 100));

              return (
                <div
                  key={row.strike}
                  className={`grid grid-cols-[1fr_78px_1fr] items-center gap-2.5 rounded-lg px-2 py-1 text-[12px] ${
                    isAtm ? 'bg-[#F5FDE0]' : ''
                  }`}
                >
                  {/* Call Bar (right-aligned growing left) */}
                  <div className="flex items-center justify-end gap-2">
                    <span className="hidden font-mono text-[11px] text-[#5F6670] tabular-nums sm:inline">
                      {formatIndianCompact(row.ce.oi)}
                    </span>
                    <div className="flex h-3.5 w-full max-w-[190px] justify-end rounded-full bg-[#F1F3F5] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#24282C] transition-all duration-300"
                        style={{ width: `${cePct}%` }}
                      />
                    </div>
                  </div>

                  {/* Strike Center Label */}
                  <button
                    type="button"
                    onClick={() => inspectStrike(row.strike)}
                    className={`rounded-md py-0.5 text-center font-mono text-[12px] font-semibold tabular-nums transition-colors ${
                      isAtm
                        ? 'bg-[#E7FD6D] text-[#141618]'
                        : 'text-[#181A1C] hover:bg-[#ECEEF1]'
                    }`}
                  >
                    {formatStrike(row.strike)}
                  </button>

                  {/* Put Bar (left-aligned growing right) */}
                  <div className="flex items-center gap-2">
                    <div className="flex h-3.5 w-full max-w-[190px] justify-start rounded-full bg-[#F1F3F5] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B4D820] transition-all duration-300"
                        style={{ width: `${pePct}%` }}
                      />
                    </div>
                    <span className="hidden font-mono text-[11px] text-[#5F6670] tabular-nums sm:inline">
                      {formatIndianCompact(row.pe.oi)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Active Strikes Breakdown */}
        <div className="rounded-[24px] bg-white p-5 shadow-[0_2px_18px_rgba(15,23,42,0.04)]">
          <div className="mb-4">
            <h3 className="text-[14.5px] font-bold text-[#141618]">
              Highest Open Interest Strikes
            </h3>
            <p className="text-[12px] text-[#6B7280]">
              Click any strike to jump directly to it in the option chain
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {topActiveStrikes.map((row) => {
              const strikePcr = row.ce.oi > 0 ? row.pe.oi / row.ce.oi : 0;
              return (
                <div
                  key={row.strike}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[14px] font-bold text-[#141618] tabular-nums">
                        {formatStrike(row.strike)}
                      </span>
                      <span className="text-[11.5px] font-mono text-[#5F6670] tabular-nums">
                        PCR {strikePcr.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11.5px] text-[#5F6670] tabular-nums">
                      <span>CE {formatIndianNumber(row.ce.oi)}</span>
                      <span>·</span>
                      <span>PE {formatIndianNumber(row.pe.oi)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => inspectStrike(row.strike)}
                    aria-label={`Inspect strike ${row.strike} in Option Chain`}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[#F2F4F6] px-3 text-[12px] font-semibold text-[#181A1C] transition-colors hover:bg-[#E7FD6D] whitespace-nowrap shrink-0"
                  >
                    <span>Chain</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
