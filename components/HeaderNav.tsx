'use client';

import React from 'react';
import {
  Activity,
  Layers,
  RefreshCw,
  Search,
  Target,
  Maximize2,
  Minimize2,
  Calculator,
} from 'lucide-react';
import { OptionChainSnapshot } from '../backend/types';
import { formatPrice, formatSignedPrice } from './formatters';

interface HeaderNavProps {
  snapshot: OptionChainSnapshot | null;
  activeTab: 'chain' | 'sum' | 'analytics';
  setActiveTab: (tab: 'chain' | 'sum' | 'analytics') => void;
  expandedView: boolean;
  setExpandedView: (v: boolean | ((prev: boolean) => boolean)) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onRefresh: () => void;
  onCenterAtm: () => void;
  isRefreshing: boolean;
  selectedExpiry: string;
  onSelectExpiry: (exp: string) => void;
}

export function HeaderNav({
  snapshot,
  activeTab,
  setActiveTab,
  expandedView,
  setExpandedView,
  searchQuery,
  setSearchQuery,
  onRefresh,
  onCenterAtm,
  isRefreshing,
  selectedExpiry,
  onSelectExpiry,
}: HeaderNavProps) {
  const spot = snapshot?.spot ?? 0;
  const spotChange = snapshot?.spotChange ?? 0;
  const spotChangePct = snapshot?.spotChangePct ?? 0;
  const isUp = spotChange >= 0;

  return (
    <header className="sticky top-0 z-30 flex flex-col border-b border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xs">
      {/* Top Brand Strip: Pulse Trade, NIFTY 50 Spot, Expiry & Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-2 text-xs">
        {/* Brand & Market Spot */}
        <div className="flex items-center gap-3">
          {/* Pulse Trade Logo */}
          <div className="flex items-center gap-2">
            <svg
              width="24"
              height="24"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="text-slate-900 shrink-0"
            >
              <path
                d="M16 1.5L18.7 11.1L27.8 6.8L21.9 14.9L30.8 18.6L20.8 19.4L23.5 28.9L16 22.1L8.5 28.9L11.2 19.4L1.2 18.6L10.1 14.9L4.2 6.8L13.3 11.1L16 1.5Z"
                fill="currentColor"
              />
            </svg>
            <span className="text-base font-extrabold tracking-tight text-slate-900">
              Pulse Trade
            </span>
            <span className="ml-1 rounded-sm bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 border border-slate-200">
              NIFTY 50
            </span>
          </div>

          {/* Spot Value */}
          <div className="flex items-baseline gap-1.5 font-mono pl-3 border-l border-slate-200">
            <span className="text-base font-black text-slate-900">
              {formatPrice(spot)}
            </span>
            <span
              className={`text-xs font-bold ${
                isUp ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {formatSignedPrice(spotChange)} ({isUp ? '+' : ''}
              {spotChangePct}%)
            </span>
          </div>

          {/* Expiry Selector */}
          <div className="flex items-center gap-1.5 pl-3 border-l border-slate-200">
            <span className="text-slate-500 font-medium">Expiry:</span>
            <select
              value={selectedExpiry}
              onChange={(e) => onSelectExpiry(e.target.value)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800 hover:border-slate-300 focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              {snapshot?.expiries && snapshot.expiries.length > 0 ? (
                snapshot.expiries.map((exp) => (
                  <option key={exp} value={exp}>
                    {exp}
                  </option>
                ))
              ) : (
                <option value={snapshot?.expiry || 'NEAREST'}>
                  {snapshot?.expiry || 'NEAREST'}
                </option>
              )}
            </select>
          </div>
        </div>

        {/* Status Indicator & Refresh Action */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                snapshot?.isStale ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
              }`}
            />
            <span className="text-slate-500 text-[11.5px] font-mono">
              {snapshot?.status || 'Connected'}
            </span>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-50 text-[11px] font-medium shadow-2xs"
            title="Refresh option chain (Press 'r')"
          >
            <RefreshCw
              className={`h-3 w-3 ${isRefreshing ? 'animate-spin text-slate-900' : ''}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
        <nav className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('chain')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'chain'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Option Chain</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sum')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'sum'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>Sum</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'analytics'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Strike Analytics</span>
          </button>
        </nav>

        {/* Toolbar Controls (Option Chain View) */}
        <div className="flex items-center gap-2">
          {activeTab === 'chain' && (
            <>
              {/* Strike Search Box */}
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter strike..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-40 rounded-md border border-slate-200 bg-white py-1 pl-8 pr-2.5 font-mono text-xs text-slate-800 placeholder-slate-400 focus:border-slate-900 focus:outline-none shadow-2xs"
                />
              </div>

              {/* ATM Jump Button */}
              <button
                type="button"
                onClick={onCenterAtm}
                className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors shadow-2xs"
                title="Jump to ATM strike (Press 'c')"
              >
                <Target className="h-3.5 w-3.5 text-slate-600" />
                <span>ATM</span>
              </button>

              {/* Compact / Expanded Columns Toggle */}
              <button
                type="button"
                onClick={() => setExpandedView((prev) => !prev)}
                className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors shadow-2xs"
                title="Toggle Compact / Expanded (Press 'Tab' or 'e')"
              >
                {expandedView ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5 text-slate-600" />
                    <span>Compact (7 Cols)</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5 text-slate-600" />
                    <span>Expanded (21 Cols)</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
