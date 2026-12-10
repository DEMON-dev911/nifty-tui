import type { ChainTotals } from '../types/optionChain';
import { formatIndianNumber, formatSignedIndian } from '../utils/formatters';

interface LiveTotalsBarProps {
  totals: ChainTotals;
  strikeCount: number;
  scopeLabel: string;
}

export function LiveTotalsBar({ totals, strikeCount, scopeLabel }: LiveTotalsBarProps) {
  const sentimentColor =
    totals.sentiment === 'Bullish'
      ? 'text-emerald-700'
      : totals.sentiment === 'Bearish'
        ? 'text-rose-700'
        : 'text-slate-700';

  return (
    <section
      aria-label="Live Open Interest and PCR Totals"
      data-testid="live-totals-bar"
      className="sticky top-2 z-20 rounded-[20px] bg-white/95 px-4 py-3 shadow-[0_4px_18px_rgba(15,23,42,0.05)] backdrop-blur-md border border-white"
    >
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
        {/* Call Totals (Left) */}
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Total Call OI</div>
            <div
              data-testid="total-call-oi"
              className="mt-0.5 font-mono text-[13.5px] font-semibold text-[#181A1C] tabular-nums sm:text-[14.5px]"
            >
              {formatIndianNumber(totals.totalCallOi)}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Call Chg OI</div>
            <div
              data-testid="total-call-chg-oi"
              className={`mt-0.5 font-mono text-[13.5px] font-semibold tabular-nums sm:text-[14.5px] ${
                totals.totalCallChgOi >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatSignedIndian(totals.totalCallChgOi)}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Call Volume</div>
            <div
              data-testid="total-call-volume"
              className="mt-0.5 font-mono text-[13.5px] font-semibold text-[#181A1C] tabular-nums sm:text-[14.5px]"
            >
              {formatIndianNumber(totals.totalCallVolume)}
            </div>
          </div>
        </div>

        {/* Center PCR Focal Anchor */}
        <div className="flex items-center justify-between gap-4 rounded-[16px] bg-[#F3F5F7] px-4 py-2 lg:justify-center">
          <div className="text-left lg:text-center">
            <div className="text-[11px] font-medium text-[#5F6670]">
              Live PCR · {scopeLabel} ({strikeCount})
            </div>
            <div className="mt-0.5 flex items-baseline gap-2 lg:justify-center">
              <span
                data-testid="live-pcr"
                className="font-mono text-[18px] font-bold text-[#141618] tabular-nums"
              >
                {totals.pcr.toFixed(2)}
              </span>
              <span className={`text-[12px] font-semibold ${sentimentColor}`}>
                {totals.sentiment}
              </span>
            </div>
          </div>
        </div>

        {/* Put Totals (Right) */}
        <div className="grid grid-cols-3 gap-2 sm:gap-4 lg:text-right">
          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Put Volume</div>
            <div
              data-testid="total-put-volume"
              className="mt-0.5 font-mono text-[13.5px] font-semibold text-[#181A1C] tabular-nums sm:text-[14.5px]"
            >
              {formatIndianNumber(totals.totalPutVolume)}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Put Chg OI</div>
            <div
              data-testid="total-put-chg-oi"
              className={`mt-0.5 font-mono text-[13.5px] font-semibold tabular-nums sm:text-[14.5px] ${
                totals.totalPutChgOi >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatSignedIndian(totals.totalPutChgOi)}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-[#6B7280]">Total Put OI</div>
            <div
              data-testid="total-put-oi"
              className="mt-0.5 font-mono text-[13.5px] font-semibold text-[#181A1C] tabular-nums sm:text-[14.5px]"
            >
              {formatIndianNumber(totals.totalPutOi)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
