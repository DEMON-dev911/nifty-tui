'use client';

import React from 'react';
import { ChainTotals } from '../backend/types';
import { formatIndian } from './formatters';

interface LiveTotalsBarProps {
  totals: ChainTotals | null;
  strikeCount: number;
  expandedView: boolean;
  onToggleView: () => void;
  onCenterAtm: () => void;
  onRefresh: () => void;
}

export function LiveTotalsBar({
  totals,
  strikeCount,
  expandedView,
  onToggleView,
  onCenterAtm,
  onRefresh,
}: LiveTotalsBarProps) {
  const pcr = totals?.pcr ?? 0;
  const pcrColor =
    pcr >= 1.2
      ? 'text-emerald-700 font-extrabold'
      : pcr <= 0.8
      ? 'text-rose-700 font-extrabold'
      : 'text-amber-700 font-extrabold';

  const sentiment =
    pcr >= 1.2 ? 'BULLISH' : pcr <= 0.8 ? 'BEARISH' : 'NEUTRAL';

  return (
    <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200/90 bg-white/95 px-4 py-2.5 backdrop-blur-md shadow-lg">
      <div className="mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* Left Side: Call Sums */}
        <div className="flex items-center gap-4 font-mono">
          <span className="font-extrabold uppercase tracking-wider text-slate-900">
            TOTALS ({strikeCount} Strikes):
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">CALL OI:</span>
            <span className="font-bold text-slate-900">
              {formatIndian(totals?.totalCallOi)}
            </span>
            <span
              className={`text-[11px] font-semibold ${
                (totals?.totalCallChgOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              ({(totals?.totalCallChgOi ?? 0) >= 0 ? '+' : ''}
              {formatIndian(totals?.totalCallChgOi)})
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">CALL VOL:</span>
            <span className="font-semibold text-slate-700">
              {formatIndian(totals?.totalCallVolume)}
            </span>
          </div>
        </div>

        {/* Center: PCR & Key Derivatives Metrics */}
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-1 font-mono">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">PCR:</span>
            <span className={pcrColor}>{pcr.toFixed(2)}</span>
            <span className="rounded bg-slate-200 px-1 text-[10px] font-bold text-slate-700">
              {sentiment}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-1.5 border-l border-slate-200 pl-3">
            <span className="text-slate-500 font-medium">MAX PAIN:</span>
            <span className="font-bold text-slate-900">
              {formatIndian(totals?.maxPain)}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 border-l border-slate-200 pl-3">
            <span className="text-slate-500 font-medium">NET OI:</span>
            <span
              className={`font-semibold ${
                (totals?.netOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {(totals?.netOi ?? 0) >= 0 ? '+' : ''}
              {formatIndian(totals?.netOi)}
            </span>
          </div>
        </div>

        {/* Right Side: Put Sums & Keyboard Shortcuts */}
        <div className="flex items-center gap-4 font-mono">
          <div className="hidden sm:flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">PUT VOL:</span>
            <span className="font-semibold text-slate-700">
              {formatIndian(totals?.totalPutVolume)}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">PUT OI:</span>
            <span className="font-bold text-slate-900">
              {formatIndian(totals?.totalPutOi)}
            </span>
            <span
              className={`text-[11px] font-semibold ${
                (totals?.totalPutChgOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              ({(totals?.totalPutChgOi ?? 0) >= 0 ? '+' : ''}
              {formatIndian(totals?.totalPutChgOi)})
            </span>
          </div>

          {/* Quick Shortcuts */}
          <div className="hidden xl:flex items-center gap-2 border-l border-slate-200 pl-3 text-[10px] text-slate-500">
            <span className="cursor-pointer hover:text-slate-900" onClick={onToggleView}>
              [Tab/e] {expandedView ? 'Compact' : 'Expanded'}
            </span>
            <span className="cursor-pointer hover:text-slate-900" onClick={onCenterAtm}>
              [c] Center ATM
            </span>
            <span className="cursor-pointer hover:text-slate-900" onClick={onRefresh}>
              [r] Refresh
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
