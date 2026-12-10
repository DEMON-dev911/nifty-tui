'use client';

import React, { useState, useMemo } from 'react';
import {
  BarChart2,
  Table as TableIcon,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  Layers,
  PieChart as PieIcon,
  Clock,
  Sparkles,
} from 'lucide-react';
import { SumHistoryPoint, OptionChainSnapshot } from '../backend/types';
import { formatIndian, formatSignedIndian } from './formatters';

interface SumSectionProps {
  history: SumHistoryPoint[];
  snapshot: OptionChainSnapshot | null;
}

type MetricKey =
  | 'totalCallOi'
  | 'totalPutOi'
  | 'totalCallChgOi'
  | 'totalPutChgOi'
  | 'totalCallVolume'
  | 'totalPutVolume'
  | 'pcr'
  | 'netOi';

type WindowKey = 'latest' | '50_ticks' | '1h' | 'all';

export function SumSection({ history, snapshot }: SumSectionProps) {
  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph');
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('totalCallOi');
  const [selectedWindow, setSelectedWindow] = useState<WindowKey>('all');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // Compute active real data points from history / snapshot
  const rawDataPoints = useMemo(() => {
    if (history && history.length > 0) return history;
    if (snapshot) {
      return [
        {
          id: 1,
          timestamp: new Date().toLocaleTimeString(),
          epoch: Date.now(),
          spot: snapshot.spot,
          expiry: snapshot.expiry,
          totalCallOi: snapshot.totals.totalCallOi,
          totalCallChgOi: snapshot.totals.totalCallChgOi,
          totalCallVolume: snapshot.totals.totalCallVolume,
          totalPutOi: snapshot.totals.totalPutOi,
          totalPutChgOi: snapshot.totals.totalPutChgOi,
          totalPutVolume: snapshot.totals.totalPutVolume,
          netOi: snapshot.totals.netOi,
          pcr: snapshot.totals.pcr,
          deltaCallOi: 0,
          deltaCallChgOi: 0,
          deltaCallVolume: 0,
          deltaPutOi: 0,
          deltaPutChgOi: 0,
          deltaPutVolume: 0,
          deltaNetOi: 0,
          deltaPcr: 0,
        },
      ];
    }
    return [];
  }, [history, snapshot]);

  // Apply window filter
  const dataPoints = useMemo(() => {
    if (!rawDataPoints || rawDataPoints.length === 0) return [];
    if (selectedWindow === 'latest') {
      return rawDataPoints.slice(-15);
    }
    if (selectedWindow === '50_ticks') {
      return rawDataPoints.slice(-50);
    }
    if (selectedWindow === '1h') {
      const oneHourAgoSec = Math.floor(Date.now() / 1000) - 3600;
      const filtered = rawDataPoints.filter((pt) => pt.epoch >= oneHourAgoSec);
      return filtered.length > 0 ? filtered : rawDataPoints.slice(-60);
    }
    return rawDataPoints;
  }, [rawDataPoints, selectedWindow]);

  // Latest point for KPI displays
  const latestPt = useMemo(() => {
    if (dataPoints.length > 0) return dataPoints[dataPoints.length - 1];
    return null;
  }, [dataPoints]);

  const prevPt = useMemo(() => {
    if (dataPoints.length > 1) return dataPoints[dataPoints.length - 2];
    return null;
  }, [dataPoints]);

  // Mini sparkline helper generator (SVG path)
  const getMiniSparkline = (
    pts: SumHistoryPoint[],
    accessor: (p: SumHistoryPoint) => number,
    width = 90,
    height = 28
  ) => {
    if (!pts || pts.length < 2) {
      return { path: `M 0,${height / 2} L ${width},${height / 2}`, color: '#10B981' };
    }
    const sample = pts.slice(-12);
    const vals = sample.map(accessor);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = max - min || 1;

    const coords = vals.map((v, i) => {
      const x = (i / (vals.length - 1)) * width;
      const y = height - 4 - ((v - min) / range) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const isUp = vals[vals.length - 1] >= vals[0];
    return {
      path: `M ${coords.join(' L ')}`,
      color: isUp ? '#10B981' : '#F43F5E',
    };
  };

  // Sparkline data for top 4 cards
  const sparkCallOi = useMemo(
    () => getMiniSparkline(rawDataPoints, (p) => p.totalCallOi),
    [rawDataPoints]
  );
  const sparkPutOi = useMemo(
    () => getMiniSparkline(rawDataPoints, (p) => p.totalPutOi),
    [rawDataPoints]
  );
  const sparkVolume = useMemo(
    () => getMiniSparkline(rawDataPoints, (p) => p.totalCallVolume + p.totalPutVolume),
    [rawDataPoints]
  );
  const sparkPcr = useMemo(
    () => getMiniSparkline(rawDataPoints, (p) => p.pcr),
    [rawDataPoints]
  );

  // Active metric metadata
  const metricConfigs: Record<
    MetricKey,
    { label: string; unit: string; color: string; isDecimal?: boolean }
  > = {
    totalCallOi: { label: 'Call OI', unit: 'contracts', color: '#10B981' },
    totalPutOi: { label: 'Put OI', unit: 'contracts', color: '#06B6D4' },
    totalCallChgOi: { label: 'Call Chg OI', unit: 'contracts', color: '#34D399' },
    totalPutChgOi: { label: 'Put Chg OI', unit: 'contracts', color: '#38BDF8' },
    totalCallVolume: { label: 'Call Volume', unit: 'trades', color: '#6366F1' },
    totalPutVolume: { label: 'Put Volume', unit: 'trades', color: '#8B5CF6' },
    pcr: { label: 'PCR (Put/Call)', unit: 'ratio', color: '#059669', isDecimal: true },
    netOi: { label: 'Net OI (Put - Call)', unit: 'diff', color: '#0EA5E9' },
  };

  const activeMetricMeta = metricConfigs[selectedMetric];

  // Primary chart coordinate calculation
  const chartData = useMemo(() => {
    if (!dataPoints || dataPoints.length === 0) return null;
    const values = dataPoints.map((pt) => {
      const rawVal = pt[selectedMetric] as number;
      return typeof rawVal === 'number' ? rawVal : 0;
    });

    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const range = maxVal - minVal || 1;

    const width = 900;
    const height = 240;
    const paddingX = 20;
    const paddingY = 25;
    const usableW = width - paddingX * 2;
    const usableH = height - paddingY * 2;

    const points = values.map((val, idx) => {
      const x = paddingX + (idx / Math.max(values.length - 1, 1)) * usableW;
      const y = height - paddingY - ((val - minVal) / range) * usableH;
      return { x, y, val, pt: dataPoints[idx] };
    });

    // Generate smooth or polyline path
    const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)},${height - paddingY} L ${points[0].x.toFixed(1)},${height - paddingY} Z`;

    return {
      width,
      height,
      minVal,
      maxVal,
      points,
      linePath,
      areaPath,
    };
  }, [dataPoints, selectedMetric]);

  // Active hover point
  const activeHoverPoint = useMemo(() => {
    if (!chartData || chartData.points.length === 0) return null;
    if (hoverIndex !== null && chartData.points[hoverIndex]) {
      return chartData.points[hoverIndex];
    }
    // Default to latest point
    return chartData.points[chartData.points.length - 1];
  }, [chartData, hoverIndex]);

  // Delta calculation for active hovered point
  const hoverDelta = useMemo(() => {
    if (!chartData || !activeHoverPoint) return 0;
    const idx = chartData.points.indexOf(activeHoverPoint);
    if (idx > 0) {
      return activeHoverPoint.val - chartData.points[idx - 1].val;
    }
    return 0;
  }, [chartData, activeHoverPoint]);

  // Lower breakdown: Call vs Put OI shares
  const totalBothOi = useMemo(() => {
    const call = latestPt?.totalCallOi || 1;
    const put = latestPt?.totalPutOi || 1;
    return call + put;
  }, [latestPt]);

  const callSharePct = useMemo(() => {
    if (!latestPt || totalBothOi === 0) return 50;
    return Math.round((latestPt.totalCallOi / totalBothOi) * 100);
  }, [latestPt, totalBothOi]);

  const putSharePct = useMemo(() => 100 - callSharePct, [callSharePct]);

  // Recent step deltas (last 5 shifts)
  const recentSteps = useMemo(() => {
    return rawDataPoints
      .slice(-5)
      .reverse()
      .map((pt) => ({
        timestamp: pt.timestamp.includes('T') ? pt.timestamp.split('T')[1].slice(0, 8) : pt.timestamp,
        spot: pt.spot,
        callDelta: pt.deltaCallOi,
        putDelta: pt.deltaPutOi,
        netDelta: pt.deltaNetOi,
        pcr: pt.pcr,
      }));
  }, [rawDataPoints]);

  return (
    <div className="space-y-5 p-4 sm:p-6 pb-28 max-w-7xl mx-auto">
      {/* Top Banner Header & Graph/Table Segmented Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-lg font-black text-slate-900 tracking-tight">
              Sum Progression &amp; Tick-by-Tick Delta Tracking
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Real-time evolution of cumulative Call OI, Put OI, Volume, Net OI, and PCR with exact step changes.
          </p>
        </div>

        {/* Prominent Graph / Table Toggle */}
        <div className="flex items-center rounded-xl border border-slate-200 bg-slate-100/80 p-1">
          <button
            type="button"
            onClick={() => setViewMode('graph')}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
              viewMode === 'graph'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart2 className="h-4 w-4 text-emerald-600" />
            <span>Graph View</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
              viewMode === 'table'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <TableIcon className="h-4 w-4 text-slate-600" />
            <span>Table View</span>
          </button>
        </div>
      </div>

      {/* TOP KPI SPARKLINE STRIP (Bright white cards with soft mint/emerald accents) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Call OI */}
        <div className="group rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs hover:border-emerald-300 transition-all">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Call OI</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">
              <TrendingUp className="h-3 w-3" />
              Calls
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-black text-slate-900 tracking-tight">
              {formatIndian(latestPt?.totalCallOi ?? snapshot?.totals.totalCallOi)}
            </span>
            {/* Sparkline */}
            <svg className="w-20 h-7 overflow-visible" viewBox="0 0 90 28">
              <path
                d={sparkCallOi.path}
                fill="none"
                stroke={sparkCallOi.color}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
            <span className="text-slate-400">Step Change</span>
            <span
              className={`font-bold flex items-center gap-0.5 ${
                (latestPt?.deltaCallOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {(latestPt?.deltaCallOi ?? 0) >= 0 ? '+' : ''}
              {formatIndian(latestPt?.deltaCallOi ?? 0)}
            </span>
          </div>
        </div>

        {/* Card 2: Put OI */}
        <div className="group rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs hover:border-cyan-300 transition-all">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Put OI</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700 bg-cyan-50 px-1.5 py-0.5 rounded-md">
              <TrendingDown className="h-3 w-3" />
              Puts
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-black text-slate-900 tracking-tight">
              {formatIndian(latestPt?.totalPutOi ?? snapshot?.totals.totalPutOi)}
            </span>
            {/* Sparkline */}
            <svg className="w-20 h-7 overflow-visible" viewBox="0 0 90 28">
              <path
                d={sparkPutOi.path}
                fill="none"
                stroke={sparkPutOi.color}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
            <span className="text-slate-400">Step Change</span>
            <span
              className={`font-bold flex items-center gap-0.5 ${
                (latestPt?.deltaPutOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {(latestPt?.deltaPutOi ?? 0) >= 0 ? '+' : ''}
              {formatIndian(latestPt?.deltaPutOi ?? 0)}
            </span>
          </div>
        </div>

        {/* Card 3: Total Volume */}
        <div className="group rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs hover:border-indigo-300 transition-all">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Combined Volume</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded-md">
              <Activity className="h-3 w-3" />
              Trades
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-black text-slate-900 tracking-tight">
              {formatIndian(
                (latestPt?.totalCallVolume ?? snapshot?.totals.totalCallVolume ?? 0) +
                  (latestPt?.totalPutVolume ?? snapshot?.totals.totalPutVolume ?? 0)
              )}
            </span>
            {/* Sparkline */}
            <svg className="w-20 h-7 overflow-visible" viewBox="0 0 90 28">
              <path
                d={sparkVolume.path}
                fill="none"
                stroke={sparkVolume.color}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
            <span className="text-slate-400">Step Vol Δ</span>
            <span className="font-bold text-slate-700">
              +{formatIndian((latestPt?.deltaCallVolume ?? 0) + (latestPt?.deltaPutVolume ?? 0))}
            </span>
          </div>
        </div>

        {/* Card 4: PCR */}
        <div className="group rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs hover:border-emerald-400 transition-all">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Put/Call Ratio (PCR)</span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                (latestPt?.pcr ?? snapshot?.totals.pcr ?? 1) >= 1.15
                  ? 'bg-emerald-100 text-emerald-800'
                  : (latestPt?.pcr ?? snapshot?.totals.pcr ?? 1) <= 0.85
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {(latestPt?.pcr ?? snapshot?.totals.pcr ?? 1) >= 1.15
                ? 'Bullish'
                : (latestPt?.pcr ?? snapshot?.totals.pcr ?? 1) <= 0.85
                ? 'Bearish'
                : 'Neutral'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-black text-slate-900 tracking-tight">
              {(latestPt?.pcr ?? snapshot?.totals.pcr ?? 0).toFixed(2)}
            </span>
            {/* Sparkline */}
            <svg className="w-20 h-7 overflow-visible" viewBox="0 0 90 28">
              <path
                d={sparkPcr.path}
                fill="none"
                stroke={sparkPcr.color}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
            <span className="text-slate-400">Δ PCR</span>
            <span
              className={`font-bold ${
                (latestPt?.deltaPcr ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {(latestPt?.deltaPcr ?? 0) >= 0 ? '+' : ''}
              {(latestPt?.deltaPcr ?? 0).toFixed(4)}
            </span>
          </div>
        </div>
      </div>

      {/* CONDITIONAL VIEW: GRAPH vs TABLE */}
      {viewMode === 'graph' ? (
        <>
          {/* PRIMARY AREA CHART: "Sum Progression & Change" */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs">
            {/* Chart Toolbar: Title, Metric Switchers & Time Window Pills */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 tracking-tight">
                    Sum Progression &amp; Change Curve
                  </h3>
                  <span className="rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2 py-0.5">
                    {activeMetricMeta.label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Visualizing continuous updates with soft gradient fills and point-by-point delta callouts.
                </p>
              </div>

              {/* Time Window Switcher Pills */}
              <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl self-start lg:self-auto">
                {(
                  [
                    { key: 'latest', label: 'Latest' },
                    { key: '50_ticks', label: '50 Ticks' },
                    { key: '1h', label: '1 Hour' },
                    { key: 'all', label: 'All History' },
                  ] as { key: WindowKey; label: string }[]
                ).map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    onClick={() => setSelectedWindow(w.key)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                      selectedWindow === w.key
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Metric Switcher Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto py-3 no-scrollbar border-b border-slate-50">
              {(Object.keys(metricConfigs) as MetricKey[]).map((key) => {
                const conf = metricConfigs[key];
                const isSelected = selectedMetric === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSelectedMetric(key);
                      setHoverIndex(null);
                    }}
                    className={`whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      isSelected
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                    }`}
                  >
                    {conf.label}
                  </button>
                );
              })}
            </div>

            {/* SVG Interactive Area Chart */}
            <div className="relative mt-4 w-full">
              {/* Active Point Callout Overlay Card */}
              {activeHoverPoint && (
                <div className="absolute top-2 right-4 z-10 flex items-center gap-3 bg-white/95 backdrop-blur-xs border border-emerald-200/90 px-3.5 py-2 rounded-xl shadow-xs">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-400">
                      {activeHoverPoint.pt.timestamp.includes('T')
                        ? activeHoverPoint.pt.timestamp.split('T')[1].slice(0, 8)
                        : activeHoverPoint.pt.timestamp}
                    </div>
                    <div className="font-mono font-black text-sm text-slate-900">
                      {activeMetricMeta.isDecimal
                        ? activeHoverPoint.val.toFixed(2)
                        : formatIndian(activeHoverPoint.val)}
                    </div>
                  </div>
                  <div className="border-l border-slate-200 pl-3">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Step Δ</div>
                    <div
                      className={`font-mono text-xs font-black ${
                        hoverDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {hoverDelta >= 0 ? '+' : ''}
                      {activeMetricMeta.isDecimal
                        ? hoverDelta.toFixed(4)
                        : formatIndian(hoverDelta)}
                    </div>
                  </div>
                </div>
              )}

              {/* Chart SVG */}
              <div className="h-64 sm:h-72 w-full">
                {chartData ? (
                  <svg
                    className="h-full w-full overflow-visible"
                    viewBox={`0 0 ${chartData.width} ${chartData.height}`}
                    preserveAspectRatio="none"
                  >
                    <defs>
                      <linearGradient id="mintGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity="0.28" />
                        <stop offset="60%" stopColor="#10B981" stopOpacity="0.08" />
                        <stop offset="100%" stopColor="#10B981" stopOpacity="0.00" />
                      </linearGradient>
                    </defs>

                    {/* Subtle Horizontal Gridlines */}
                    <line x1="20" y1="25" x2="880" y2="25" stroke="#F1F5F9" strokeDasharray="4" />
                    <line x1="20" y1="85" x2="880" y2="85" stroke="#F1F5F9" strokeDasharray="4" />
                    <line x1="20" y1="145" x2="880" y2="145" stroke="#F1F5F9" strokeDasharray="4" />
                    <line x1="20" y1="205" x2="880" y2="205" stroke="#E2E8F0" />

                    {/* Soft Gradient Area Fill */}
                    <path d={chartData.areaPath} fill="url(#mintGradient)" />

                    {/* Smooth Metric Line */}
                    <path
                      d={chartData.linePath}
                      fill="none"
                      stroke={activeMetricMeta.color}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Interactive Points on Hover */}
                    {chartData.points.map((p, idx) => (
                      <g
                        key={idx}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoverIndex(idx)}
                      >
                        {/* Transparent enlarged hit target */}
                        <circle cx={p.x} cy={p.y} r="14" fill="transparent" />

                        {/* Visible Point Dot (Active or Key Points) */}
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={hoverIndex === idx || idx === chartData.points.length - 1 ? 5 : 2.5}
                          fill={hoverIndex === idx ? '#047857' : '#10B981'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                          className="transition-all"
                        />
                      </g>
                    ))}
                  </svg>
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-400 text-xs font-mono">
                    Awaiting data points to render curve...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* LOWER BREAKDOWN ROW: Donut Share, Step Deltas & Key Metrics List */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 1. Call vs Put Split Ring / Donut Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <PieIcon className="h-4 w-4 text-emerald-600" />
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                    Call vs. Put Split
                  </h4>
                </div>
                <span className="text-[11px] font-mono text-slate-400">Total Open Interest</span>
              </div>

              <div className="mt-5 flex items-center justify-around gap-4">
                {/* SVG Ring Donut */}
                <div className="relative flex items-center justify-center">
                  <svg className="w-32 h-32 -rotate-90 transform" viewBox="0 0 100 100">
                    {/* Background circle */}
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      stroke="#F1F5F9"
                      strokeWidth="10"
                      fill="transparent"
                    />
                    {/* Call Segment (Emerald) */}
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      stroke="#10B981"
                      strokeWidth="10"
                      strokeDasharray={`${callSharePct * 2.38} 240`}
                      fill="transparent"
                      strokeLinecap="round"
                    />
                  </svg>
                  {/* Center Summary Content */}
                  <div className="absolute flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Call Share</span>
                    <span className="font-mono text-lg font-black text-emerald-700">
                      {callSharePct}%
                    </span>
                  </div>
                </div>

                {/* Percentage Shares & Labels */}
                <div className="space-y-3 font-mono text-xs">
                  <div>
                    <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span>Calls</span>
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {callSharePct}% ({formatIndian(latestPt?.totalCallOi)})
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                      <span className="h-2 w-2 rounded-full bg-slate-300" />
                      <span>Puts</span>
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {putSharePct}% ({formatIndian(latestPt?.totalPutOi)})
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Recent Step Deltas Visual Bar/Pill Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-cyan-600" />
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                    Recent Step Deltas
                  </h4>
                </div>
                <span className="text-[11px] font-mono text-slate-400">Last 5 Ticks</span>
              </div>

              <div className="mt-4 space-y-2.5">
                {recentSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-xl border border-slate-100 bg-slate-50/60 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      <span className="text-slate-600 font-medium">{step.timestamp}</span>
                    </div>

                    <div className="flex items-center gap-2 font-bold">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] ${
                          step.callDelta >= 0
                            ? 'bg-emerald-100/80 text-emerald-800'
                            : 'bg-rose-100/80 text-rose-800'
                        }`}
                      >
                        C: {step.callDelta >= 0 ? '+' : ''}
                        {formatIndian(step.callDelta)}
                      </span>

                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] ${
                          step.putDelta >= 0
                            ? 'bg-emerald-100/80 text-emerald-800'
                            : 'bg-rose-100/80 text-rose-800'
                        }`}
                      >
                        P: {step.putDelta >= 0 ? '+' : ''}
                        {formatIndian(step.putDelta)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Key Metrics List with Mini Sparklines */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-emerald-600" />
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                    Key Metric Benchmarks
                  </h4>
                </div>
                <span className="text-[11px] font-mono text-slate-400">Live Snapshot</span>
              </div>

              <div className="mt-3 divide-y divide-slate-100 font-mono text-xs">
                {/* Metric A: Net OI */}
                <div className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-slate-500 font-sans text-xs">Net OI Bias</div>
                    <div
                      className={`font-black text-sm ${
                        (latestPt?.netOi ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {formatSignedIndian(latestPt?.netOi ?? 0)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 font-sans">Sentiment</span>
                    <div className="font-bold text-slate-800 text-xs">
                      {(latestPt?.netOi ?? 0) >= 0 ? 'Bullish Drift' : 'Bearish Pressure'}
                    </div>
                  </div>
                </div>

                {/* Metric B: Max Pain */}
                <div className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-slate-500 font-sans text-xs">Max Pain Strike</div>
                    <div className="font-black text-sm text-slate-900">
                      {formatIndian(snapshot?.totals.maxPain)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 font-sans">Spot Distance</span>
                    <div className="font-bold text-slate-800 text-xs">
                      {snapshot
                        ? (snapshot.spot - (snapshot.totals.maxPain || snapshot.spot)).toFixed(1)
                        : '0.0'}{' '}
                      pts
                    </div>
                  </div>
                </div>

                {/* Metric C: Total Contracts Recorded */}
                <div className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-slate-500 font-sans text-xs">SQLite Ticks Saved</div>
                    <div className="font-black text-sm text-slate-900">
                      {dataPoints.length} snapshots
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 font-sans">Storage</span>
                    <div className="font-bold text-emerald-700 text-xs flex items-center gap-1 justify-end">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Persistent
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* TABLE MODE: Full rows-and-columns history table with real SQLite deltas */
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Tick-by-Tick Sum History &amp; Step-by-Step Delta Table
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Saved in SQLite (`nifty_chain.db`). Showing exact +Δ / -Δ shifts for every update.
              </p>
            </div>
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-mono font-bold text-emerald-800">
              {dataPoints.length} Records
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600">
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Spot</th>
                  <th className="py-2.5 px-3 text-right">Call OI</th>
                  <th className="py-2.5 px-3 text-right">Δ Call OI</th>
                  <th className="py-2.5 px-3 text-right">Put OI</th>
                  <th className="py-2.5 px-3 text-right">Δ Put OI</th>
                  <th className="py-2.5 px-3 text-right">Call Vol</th>
                  <th className="py-2.5 px-3 text-right">Put Vol</th>
                  <th className="py-2.5 px-3 text-right">Net OI</th>
                  <th className="py-2.5 px-3 text-right">PCR</th>
                  <th className="py-2.5 px-3 text-right">Δ PCR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {dataPoints
                  .slice()
                  .reverse()
                  .map((pt, i) => (
                    <tr
                      key={(pt.id || pt.epoch) + '-' + i}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-2.5 px-3 text-slate-700">
                        {pt.timestamp.includes('T')
                          ? pt.timestamp.split('T')[1].slice(0, 8)
                          : pt.timestamp}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{pt.spot.toFixed(2)}</td>

                      {/* Call OI & Delta */}
                      <td className="py-2.5 px-3 text-right font-semibold text-emerald-800">
                        {formatIndian(pt.totalCallOi)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-extrabold ${
                          pt.deltaCallOi > 0
                            ? 'text-emerald-600'
                            : pt.deltaCallOi < 0
                            ? 'text-rose-600'
                            : 'text-slate-400'
                        }`}
                      >
                        {pt.deltaCallOi > 0 ? '+' : ''}
                        {formatIndian(pt.deltaCallOi)}
                      </td>

                      {/* Put OI & Delta */}
                      <td className="py-2.5 px-3 text-right font-semibold text-cyan-800">
                        {formatIndian(pt.totalPutOi)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-extrabold ${
                          pt.deltaPutOi > 0
                            ? 'text-emerald-600'
                            : pt.deltaPutOi < 0
                            ? 'text-rose-600'
                            : 'text-slate-400'
                        }`}
                      >
                        {pt.deltaPutOi > 0 ? '+' : ''}
                        {formatIndian(pt.deltaPutOi)}
                      </td>

                      {/* Volumes */}
                      <td className="py-2.5 px-3 text-right text-slate-600">
                        {formatIndian(pt.totalCallVolume)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600">
                        {formatIndian(pt.totalPutVolume)}
                      </td>

                      {/* Net OI */}
                      <td
                        className={`py-2.5 px-3 text-right font-bold ${
                          pt.netOi >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatSignedIndian(pt.netOi)}
                      </td>

                      {/* PCR & Delta */}
                      <td className="py-2.5 px-3 text-right font-black text-slate-900">
                        {pt.pcr.toFixed(2)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          pt.deltaPcr > 0
                            ? 'text-emerald-600'
                            : pt.deltaPcr < 0
                            ? 'text-rose-600'
                            : 'text-slate-400'
                        }`}
                      >
                        {pt.deltaPcr > 0 ? '+' : ''}
                        {pt.deltaPcr.toFixed(4)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
