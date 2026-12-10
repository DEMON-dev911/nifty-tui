'use client';

import React, { useMemo } from 'react';
import { OptionChainSnapshot } from '../backend/types';
import { formatIndian, formatPrice } from './formatters';

interface AnalyticsViewProps {
  snapshot: OptionChainSnapshot | null;
}

export function AnalyticsView({ snapshot }: AnalyticsViewProps) {
  const rows = snapshot?.rows ?? [];
  const spot = snapshot?.spot ?? 0;

  // Highest Call OI Strikes (Resistance walls)
  const topCalls = useMemo(() => {
    return [...rows].sort((a, b) => b.ce.oi - a.ce.oi).slice(0, 6);
  }, [rows]);

  // Highest Put OI Strikes (Support walls)
  const topPuts = useMemo(() => {
    return [...rows].sort((a, b) => b.pe.oi - a.pe.oi).slice(0, 6);
  }, [rows]);

  // Max Pain calculation
  const maxPain = snapshot?.totals.maxPain ?? 0;

  return (
    <div className="space-y-6 p-4 pb-28 max-w-7xl mx-auto">
      {/* Key Metric Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Current NIFTY 50 Spot</div>
          <div className="mt-1 font-mono text-2xl font-black text-slate-900">
            {formatPrice(spot)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono">
            Active Expiry: {snapshot?.expiry}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Max Pain Strike</div>
          <div className="mt-1 font-mono text-2xl font-black text-slate-900">
            {formatIndian(maxPain)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono">
            {spot > maxPain
              ? `Spot +${(spot - maxPain).toFixed(1)} above Max Pain`
              : `Spot ${(spot - maxPain).toFixed(1)} below Max Pain`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">PCR Ratio &amp; Bias</div>
          <div className="mt-1 font-mono text-2xl font-black text-emerald-700">
            {snapshot?.totals.pcr.toFixed(2) ?? '0.00'}
          </div>
          <div className="mt-1 text-xs font-mono font-bold text-slate-600">
            {snapshot && snapshot.totals.pcr >= 1.2
              ? 'Bullish Sentiment'
              : snapshot && snapshot.totals.pcr <= 0.8
              ? 'Bearish Sentiment'
              : 'Neutral Consolidation'}
          </div>
        </div>
      </div>

      {/* Top Resistance & Support Walls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Top Resistance (Call OI) */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <h3 className="font-bold text-slate-900 text-sm mb-3 flex items-center justify-between">
            <span>Top Resistance Walls (Highest Call OI)</span>
            <span className="text-xs font-mono text-emerald-700 font-semibold">CE Heavy</span>
          </h3>
          <div className="space-y-2.5 font-mono text-xs">
            {topCalls.map((r, i) => (
              <div
                key={r.strike}
                className="flex items-center justify-between rounded-lg bg-slate-50/90 p-2.5 border border-slate-200/80"
              >
                <div className="flex items-center gap-3">
                  <span className="text-slate-400 font-bold">#{i + 1}</span>
                  <span className="font-black text-slate-900 text-sm">
                    {formatIndian(r.strike)}
                  </span>
                  <span className="text-slate-500 text-[11px]">
                    LTP: ₹{formatPrice(r.ce.ltp)}
                  </span>
                </div>
                <div className="text-right">
                  <div className="font-bold text-emerald-800">
                    {formatIndian(r.ce.oi)} OI
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Chg: {formatIndian(r.ce.chng_in_oi)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Support (Put OI) */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <h3 className="font-bold text-slate-900 text-sm mb-3 flex items-center justify-between">
            <span>Top Support Walls (Highest Put OI)</span>
            <span className="text-xs font-mono text-rose-700 font-semibold">PE Heavy</span>
          </h3>
          <div className="space-y-2.5 font-mono text-xs">
            {topPuts.map((r, i) => (
              <div
                key={r.strike}
                className="flex items-center justify-between rounded-lg bg-slate-50/90 p-2.5 border border-slate-200/80"
              >
                <div className="flex items-center gap-3">
                  <span className="text-slate-400 font-bold">#{i + 1}</span>
                  <span className="font-black text-slate-900 text-sm">
                    {formatIndian(r.strike)}
                  </span>
                  <span className="text-slate-500 text-[11px]">
                    LTP: ₹{formatPrice(r.pe.ltp)}
                  </span>
                </div>
                <div className="text-right">
                  <div className="font-bold text-rose-800">
                    {formatIndian(r.pe.oi)} OI
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Chg: {formatIndian(r.pe.chng_in_oi)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
