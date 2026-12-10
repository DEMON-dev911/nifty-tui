import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Crosshair,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import type { FlashDirection, QuickFilterMode } from '../types/optionChain';
import { useOptionChainStore } from '../store/useOptionChainStore';
import {
  formatIndianNumber,
  formatIndianPrice,
  formatSignedIndian,
  formatSignedPrice,
  formatStrike,
} from '../utils/formatters';
import {
  calculateChainTotals,
  filterOptionRows,
  findAtmStrike,
} from '../utils/optionChainMath';
import { getRecentTicks } from '../utils/strikeAlerts';
import { LiveTotalsBar } from './LiveTotalsBar';
import { StrikeSparklineRow } from './StrikeSparklineRow';

function getPaginationRange(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

interface FlashCellProps {
  direction?: FlashDirection;
  tickSeq: number;
  children: React.ReactNode;
  className?: string;
}

function FlashCellContent({ direction, tickSeq, children, className = '' }: FlashCellProps) {
  const flashClass =
    direction === 'up'
      ? 'animate-flash-up'
      : direction === 'down'
        ? 'animate-flash-down'
        : '';

  return (
    <div
      key={direction ? `flash-${tickSeq}-${direction}` : 'static'}
      className={`rounded-md px-1.5 py-0.5 ${flashClass} ${className}`}
    >
      {children}
    </div>
  );
}

export function OptionChainView() {
  const snapshot = useOptionChainStore((s) => s.snapshot);
  const historyByStrike = useOptionChainStore((s) => s.historyByStrike);
  const spikeAlerts = useOptionChainStore((s) => s.spikeAlerts);
  const oiSpikeThresholdPct = useOptionChainStore((s) => s.oiSpikeThresholdPct);
  const expandedStrikes = useOptionChainStore((s) => s.expandedStrikes);
  const toggleExpandedStrike = useOptionChainStore((s) => s.toggleExpandedStrike);
  const tickDiffs = useOptionChainStore((s) => s.tickDiffs);
  const tickSeq = useOptionChainStore((s) => s.tickSeq);
  const columnMode = useOptionChainStore((s) => s.columnMode);
  const setColumnMode = useOptionChainStore((s) => s.setColumnMode);
  const toggleColumnMode = useOptionChainStore((s) => s.toggleColumnMode);
  const strikeRange = useOptionChainStore((s) => s.strikeRange);
  const setStrikeRange = useOptionChainStore((s) => s.setStrikeRange);
  const quickFilter = useOptionChainStore((s) => s.quickFilter);
  const setQuickFilter = useOptionChainStore((s) => s.setQuickFilter);
  const searchQuery = useOptionChainStore((s) => s.searchQuery);
  const setSearchQuery = useOptionChainStore((s) => s.setSearchQuery);
  const pageSize = useOptionChainStore((s) => s.pageSize);
  const setPageSize = useOptionChainStore((s) => s.setPageSize);
  const currentPage = useOptionChainStore((s) => s.currentPage);
  const setCurrentPage = useOptionChainStore((s) => s.setCurrentPage);
  const centerAtm = useOptionChainStore((s) => s.centerAtm);
  const atmFocusTrigger = useOptionChainStore((s) => s.atmFocusTrigger);

  const atmRowRef = useRef<HTMLTableRowElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [atmPulseActive, setAtmPulseActive] = useState(false);

  const atmStrike = useMemo(
    () => findAtmStrike(snapshot.rows, snapshot.spot),
    [snapshot.rows, snapshot.spot]
  );

  const activeAlertCount = useMemo(() => Object.keys(spikeAlerts).length, [spikeAlerts]);

  const filteredRows = useMemo(
    () =>
      filterOptionRows(
        snapshot.rows,
        snapshot.spot,
        strikeRange,
        quickFilter,
        searchQuery,
        spikeAlerts
      ),
    [snapshot.rows, snapshot.spot, strikeRange, quickFilter, searchQuery, spikeAlerts]
  );

  const totals = useMemo(() => calculateChainTotals(filteredRows), [filteredRows]);

  const maxOiInScope = useMemo(() => {
    let maxVal = 1;
    for (const row of filteredRows) {
      if (row.ce.oi > maxVal) maxVal = row.ce.oi;
      if (row.pe.oi > maxVal) maxVal = row.pe.oi;
    }
    return maxVal;
  }, [filteredRows]);

  const effectivePageSize = pageSize >= 200 ? Math.max(1, filteredRows.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages, setCurrentPage]);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return filteredRows.slice(start, start + effectivePageSize);
  }, [filteredRows, safePage, effectivePageSize]);

  // Smoothly scroll to ATM strike row when user clicks Center ATM
  useEffect(() => {
    if (atmFocusTrigger === 0) return;
    setAtmPulseActive(true);
    const raf = window.requestAnimationFrame(() => {
      atmRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    const timer = window.setTimeout(() => setAtmPulseActive(false), 1150);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [atmFocusTrigger]);

  // Keyboard Shortcuts (Tab / e: toggle view, c: center ATM, r: refresh, j / Down / k / Up: row navigation)
  const [selectedStrike, setSelectedStrike] = useState<number | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcut keys when typing inside search inputs or other input/textarea elements
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Tab' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        toggleColumnMode();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        centerAtm();
        if (atmStrike !== null) {
          setSelectedStrike(atmStrike);
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        // Trigger manual refresh via query param
        void fetch('/api/option-chain?refresh=1').catch(() => {});
      } else if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        if (paginatedRows.length > 0) {
          const currentIndex = paginatedRows.findIndex((r) => r.strike === selectedStrike);
          const nextIndex =
            currentIndex === -1 || currentIndex >= paginatedRows.length - 1
              ? 0
              : currentIndex + 1;
          setSelectedStrike(paginatedRows[nextIndex].strike);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        if (paginatedRows.length > 0) {
          const currentIndex = paginatedRows.findIndex((r) => r.strike === selectedStrike);
          const prevIndex =
            currentIndex <= 0 ? paginatedRows.length - 1 : currentIndex - 1;
          setSelectedStrike(paginatedRows[prevIndex].strike);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleColumnMode, centerAtm, atmStrike, paginatedRows, selectedStrike]);

  // Center horizontal viewport on the Strike column when switching to Full Chain
  useEffect(() => {
    if (columnMode !== 'full') return;
    const raf = window.requestAnimationFrame(() => {
      const scroller = tableScrollRef.current;
      if (scroller && scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = Math.round((scroller.scrollWidth - scroller.clientWidth) / 2);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [columnMode]);

  const isFull = columnMode === 'full';
  const startRowNum = filteredRows.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1;
  const endRowNum = Math.min(filteredRows.length, safePage * effectivePageSize);

  const scopeLabel =
    searchQuery.trim() !== ''
      ? 'Filtered'
      : quickFilter === 'atm_focus'
        ? 'ATM Focus'
        : quickFilter === 'high_oi'
          ? 'High OI'
          : quickFilter === 'oi_spikes'
            ? 'OI Spikes'
            : strikeRange === 'atm15'
              ? 'ATM ±15'
              : 'All Strikes';

  const paginationItems = getPaginationRange(safePage, totalPages);

  return (
    <div className="space-y-3.5 pb-6">
      {/* Horizontal Sub-Navigation Tabs Strip (matches reference underlined tab bar) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white/55 px-5 py-3 shadow-[0_1px_8px_rgba(15,23,42,0.03)]">
        {/* Column Density Tabs */}
        <div role="tablist" aria-label="Option chain column density" className="flex flex-wrap items-center gap-6">
          <button
            type="button"
            role="tab"
            aria-selected={!isFull}
            onClick={() => setColumnMode('compact')}
            className={`relative pb-1 text-[13.5px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#181A1C] ${
              !isFull
                ? 'font-semibold text-[#141618] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:rounded-full after:bg-[#181A1C]'
                : 'font-medium text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            Compact (OI / Chg / Vol)
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isFull}
            onClick={() => setColumnMode('full')}
            className={`relative pb-1 text-[13.5px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#181A1C] ${
              isFull
                ? 'font-semibold text-[#141618] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:rounded-full after:bg-[#181A1C]'
                : 'font-medium text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            Full Chain (All Columns)
          </button>
        </div>

        {/* Strike Range Tabs */}
        <div
          role="tablist"
          aria-label="Strike range scope"
          className="flex items-center gap-5 border-t border-black/5 pt-2 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={strikeRange === 'atm15'}
            onClick={() => setStrikeRange('atm15')}
            className={`relative pb-1 text-[13.5px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#181A1C] ${
              strikeRange === 'atm15'
                ? 'font-semibold text-[#141618] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:rounded-full after:bg-[#181A1C]'
                : 'font-medium text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            ATM ±15
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={strikeRange === 'all'}
            onClick={() => setStrikeRange('all')}
            className={`relative pb-1 text-[13.5px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#181A1C] ${
              strikeRange === 'all'
                ? 'font-semibold text-[#141618] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:rounded-full after:bg-[#181A1C]'
                : 'font-medium text-[#5F6670] hover:text-[#181A1C]'
            }`}
          >
            All Strikes ({snapshot.rows.length})
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar (matches reference action bar directly above table) */}
      <div className="flex flex-col gap-2.5 rounded-[22px] bg-white/55 px-4 py-2.5 shadow-[0_1px_8px_rgba(15,23,42,0.03)] md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={toggleColumnMode}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-semibold text-[#181A1C] shadow-[0_1px_4px_rgba(15,23,42,0.06)] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C] whitespace-nowrap shrink-0"
          >
            <Columns3 className="h-4 w-4 text-[#4B525B]" aria-hidden="true" />
            <span>{isFull ? 'Hide Extra Columns' : 'Show All Columns'}</span>
          </button>

          {activeAlertCount > 0 && (
            <button
              type="button"
              data-testid="oi-spike-filter-btn"
              onClick={() =>
                setQuickFilter(quickFilter === 'oi_spikes' ? 'all' : 'oi_spikes')
              }
              className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C] ${
                quickFilter === 'oi_spikes'
                  ? 'bg-amber-400 text-[#141618] shadow-xs'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-300/70 hover:bg-amber-100/80'
              }`}
            >
              <Zap className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {activeAlertCount} OI Spike{activeAlertCount === 1 ? '' : 's'} (&gt;
                {oiSpikeThresholdPct}%/30s)
              </span>
            </button>
          )}

          <span className="text-[12.5px] text-[#5F6670] font-mono tabular-nums">
            Showing {startRowNum}–{endRowNum} of {filteredRows.length} strikes
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Strike Price Search Input */}
          <div className="relative flex-1 min-w-[200px] sm:w-[235px] sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="numeric"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Strike search (e.g. 25500)"
              aria-label="Search strike price"
              className="h-10 w-full rounded-full bg-white pl-9 pr-8 font-mono text-[13px] text-[#181A1C] placeholder:font-sans placeholder:text-[#8A929D] shadow-[0_1px_4px_rgba(15,23,42,0.05)] outline-none ring-1 ring-transparent transition-all focus:ring-[#181A1C]/25"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear strike search"
                className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick Filter Dropdown */}
          <label className="relative flex h-10 items-center gap-2 rounded-full bg-white px-3.5 text-[13px] font-medium text-[#181A1C] shadow-[0_1px_4px_rgba(15,23,42,0.05)]">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" aria-hidden="true" />
            <span className="sr-only">Quick strike filter</span>
            <select
              aria-label="Quick strike filter"
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value as QuickFilterMode)}
              className="cursor-pointer bg-transparent pr-1 text-[13px] font-medium text-[#181A1C] outline-none"
            >
              <option value="all">All Strikes</option>
              <option value="atm_focus">ATM Focus (±5)</option>
              <option value="high_oi">High OI</option>
              <option value="oi_spikes">OI Spikes (&gt;{oiSpikeThresholdPct}%)</option>
            </select>
          </label>
        </div>
      </div>

      {/* Pinned Live Totals & PCR Bar */}
      <LiveTotalsBar
        totals={totals}
        strikeCount={filteredRows.length}
        scopeLabel={scopeLabel}
      />

      {/* Option Chain Data Table Card (matching reference white card + gray rounded header pill) */}
      <div className="rounded-[26px] bg-white p-3 shadow-[0_3px_22px_rgba(15,23,42,0.04)] sm:p-4">
        {filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-[15px] font-semibold text-[#181A1C]">
              {quickFilter === 'oi_spikes' && !searchQuery
                ? `No strikes currently exceed ${oiSpikeThresholdPct}% OI change in the last 30s`
                : `No strikes match “${searchQuery}”`}
            </p>
            <p className="mt-1 text-[13px] text-[#6B7280]">
              {quickFilter === 'oi_spikes' && !searchQuery
                ? 'Live OI spike alerts appear automatically when a strike surges, or lower the threshold in Feed & Settings.'
                : 'Try searching a 50-point NIFTY strike such as 25400 or 25500, or expand to All Strikes.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setQuickFilter('all');
                setStrikeRange('all');
              }}
              className="mt-4 inline-flex h-10 items-center rounded-full bg-[#181A1C] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2C3034]"
            >
              Reset Search &amp; Filters
            </button>
          </div>
        ) : (
          <div ref={tableScrollRef} className="chain-scroll overflow-x-auto">
            <table
              data-testid="option-chain-table"
              className={`w-full border-collapse text-right ${
                isFull ? 'min-w-[1320px]' : 'min-w-[760px]'
              }`}
            >
              <thead>
                {/* Side Group Header Row */}
                <tr className="text-[11px] font-semibold tracking-wide text-[#5F6670]">
                  <th
                    colSpan={isFull ? 10 : 3}
                    className="pb-1.5 pl-3 text-left text-emerald-800"
                  >
                    Calls (CE)
                  </th>
                  <th className="pb-1.5 text-center text-[#181A1C]">Strike</th>
                  <th
                    colSpan={isFull ? 10 : 3}
                    className="pb-1.5 pr-3 text-right text-rose-800"
                  >
                    Puts (PE)
                  </th>
                </tr>

                {/* Column Header Pill Row (reference-inspired soft gray rounded header bar) */}
                <tr className={`bg-[#ECEEF1] font-semibold text-[#3B4046] ${isFull ? 'text-[11px]' : 'text-[12px]'}`}>
                  <th className="rounded-l-[14px] py-2.5 pl-3 pr-2 text-right whitespace-nowrap">
                    Call OI
                  </th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Call Chg OI</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Call Vol</th>

                  {isFull && (
                    <>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">IV</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">LTP</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Chng</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Bid Qty</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Bid</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Ask</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Ask Qty</th>
                    </>
                  )}

                  <th className="bg-[#E2E5E9] px-3 py-2.5 text-center font-bold text-[#141618] whitespace-nowrap">
                    Strike
                  </th>

                  {isFull && (
                    <>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Bid Qty</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Bid</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Ask</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Ask Qty</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">Chng</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">LTP</th>
                      <th className="px-1.5 py-2.5 text-right whitespace-nowrap">IV</th>
                    </>
                  )}

                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Put Vol</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Put Chg OI</th>
                  <th className="rounded-r-[14px] py-2.5 pl-2 pr-3 text-right whitespace-nowrap">
                    Put OI
                  </th>
                </tr>
              </thead>

              <tbody
                className={`divide-y divide-[#EFF1F4] font-mono tabular-nums ${
                  isFull ? 'text-[11.5px]' : 'text-[12.5px]'
                }`}
              >
                {paginatedRows.map((row) => {
                  const isAtm = row.strike === atmStrike;
                  const isCallItm = atmStrike !== null && row.strike < atmStrike;
                  const isPutItm = atmStrike !== null && row.strike > atmStrike;
                  const diff = tickDiffs[row.strike];
                  const spikeAlert = spikeAlerts[row.strike];
                  const isExpanded = expandedStrikes.includes(row.strike);
                  const recentTicks = isExpanded
                    ? getRecentTicks(historyByStrike, row.strike, 10)
                    : [];

                  const callOiWidth = Math.min(100, Math.round((row.ce.oi / maxOiInScope) * 100));
                  const putOiWidth = Math.min(100, Math.round((row.pe.oi / maxOiInScope) * 100));

                  const isSelected = row.strike === selectedStrike;

                  const callBg = isSelected
                    ? 'bg-blue-100/70 ring-1 ring-blue-300'
                    : isAtm
                      ? 'bg-[#F5FDE0]'
                      : spikeAlert
                        ? 'bg-amber-50/45'
                        : isCallItm
                          ? 'bg-[#FAFBFD]'
                          : 'bg-white';
                  const putBg = isSelected
                    ? 'bg-blue-100/70 ring-1 ring-blue-300'
                    : isAtm
                      ? 'bg-[#F5FDE0]'
                      : spikeAlert
                        ? 'bg-amber-50/45'
                        : isPutItm
                          ? 'bg-[#FAFBFD]'
                          : 'bg-white';

                  const alertTooltip = spikeAlert
                    ? `OI Spike Alert: ${spikeAlert.dominantSide.toUpperCase()} Chg OI ${
                        spikeAlert.dominantPct > 0 ? '+' : ''
                      }${spikeAlert.dominantPct}% in ${spikeAlert.windowSec}s`
                    : undefined;

                  return (
                    <Fragment key={row.strike}>
                      <tr
                        ref={isAtm ? atmRowRef : undefined}
                        data-atm={isAtm ? 'true' : undefined}
                        data-strike={row.strike}
                        data-oi-spike={spikeAlert ? 'true' : undefined}
                        onClick={() => toggleExpandedStrike(row.strike)}
                        className={`group cursor-pointer transition-colors duration-100 hover:bg-[#F7F9FB] ${
                          isAtm && atmPulseActive
                            ? 'animate-atm-jump'
                            : spikeAlert
                              ? 'animate-oi-spike-row'
                              : ''
                        }`}
                      >
                        {/* Call OI with subtle relative OI depth bar */}
                        <td className={`relative py-2.5 pl-3 pr-2.5 ${callBg}`}>
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-1.5 right-1 rounded-sm bg-emerald-500/[0.08]"
                            style={{ width: `${Math.max(3, callOiWidth * 0.85)}%` }}
                          />
                          <FlashCellContent
                            direction={diff?.ce?.oi}
                            tickSeq={tickSeq}
                            className="relative z-10 font-medium text-[#181A1C]"
                          >
                            {formatIndianNumber(row.ce.oi)}
                          </FlashCellContent>
                        </td>

                        {/* Call Chg OI */}
                        <td className={`px-2 py-2.5 ${callBg}`}>
                          <FlashCellContent
                            direction={diff?.ce?.chng_in_oi}
                            tickSeq={tickSeq}
                            className={`font-medium ${
                              row.ce.chng_in_oi > 0
                                ? 'text-emerald-700'
                                : row.ce.chng_in_oi < 0
                                  ? 'text-rose-700'
                                  : 'text-[#5F6670]'
                            }`}
                          >
                            {formatSignedIndian(row.ce.chng_in_oi)}
                          </FlashCellContent>
                        </td>

                        {/* Call Volume */}
                        <td className={`px-2 py-2.5 text-[#3B4046] ${callBg}`}>
                          <FlashCellContent
                            direction={diff?.ce?.volume}
                            tickSeq={tickSeq}
                          >
                            {formatIndianNumber(row.ce.volume)}
                          </FlashCellContent>
                        </td>

                        {/* Full Chain Call Secondary Columns */}
                        {isFull && (
                          <>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${callBg}`}>
                              {row.ce.iv.toFixed(2)}
                            </td>
                            <td className={`px-2 py-2.5 font-semibold text-[#141618] ${callBg}`}>
                              {formatIndianPrice(row.ce.ltp)}
                            </td>
                            <td
                              className={`px-2 py-2.5 font-medium ${
                                row.ce.chng >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              } ${callBg}`}
                            >
                              {formatSignedPrice(row.ce.chng)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${callBg}`}>
                              {formatIndianNumber(row.ce.bid_qty)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#3B4046] ${callBg}`}>
                              {formatIndianPrice(row.ce.bid)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#3B4046] ${callBg}`}>
                              {formatIndianPrice(row.ce.ask)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${callBg}`}>
                              {formatIndianNumber(row.ce.ask_qty)}
                            </td>
                          </>
                        )}

                        {/* Center Strike Column with Accessible Expand Button & OI Spike Icon */}
                        <td
                          className={`px-2 py-2 text-center font-semibold whitespace-nowrap ${
                            isAtm
                              ? 'bg-[#E7FD6D] text-[#141618]'
                              : spikeAlert
                                ? 'bg-amber-100/80 text-[#141618]'
                                : 'bg-[#F4F6F8] text-[#181A1C] group-hover:bg-[#ECEFF3]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpandedStrike(row.strike);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} strike ${formatStrike(
                              row.strike
                            )} sparkline trends${alertTooltip ? ` (${alertTooltip})` : ''}`}
                            title={alertTooltip ?? 'Click to view last 10 ticks LTP & OI trend'}
                            className="inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C]"
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 text-[#5F6670] transition-transform duration-150 ${
                                isExpanded ? 'rotate-180 text-[#141618]' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>{formatStrike(row.strike)}</span>
                            {isAtm && (
                              <span className="font-sans text-[10px] font-bold tracking-wide text-[#2F3B06]">
                                ATM
                              </span>
                            )}
                            {spikeAlert && (
                              <span
                                data-testid={`oi-spike-icon-${row.strike}`}
                                title={alertTooltip}
                                className="inline-flex items-center text-amber-700"
                              >
                                <Zap className="h-3.5 w-3.5 fill-amber-500/30" aria-hidden="true" />
                              </span>
                            )}
                          </button>
                        </td>

                        {/* Full Chain Put Secondary Columns */}
                        {isFull && (
                          <>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${putBg}`}>
                              {formatIndianNumber(row.pe.bid_qty)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#3B4046] ${putBg}`}>
                              {formatIndianPrice(row.pe.bid)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#3B4046] ${putBg}`}>
                              {formatIndianPrice(row.pe.ask)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${putBg}`}>
                              {formatIndianNumber(row.pe.ask_qty)}
                            </td>
                            <td
                              className={`px-2 py-2.5 font-medium ${
                                row.pe.chng >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              } ${putBg}`}
                            >
                              {formatSignedPrice(row.pe.chng)}
                            </td>
                            <td className={`px-2 py-2.5 font-semibold text-[#141618] ${putBg}`}>
                              {formatIndianPrice(row.pe.ltp)}
                            </td>
                            <td className={`px-2 py-2.5 text-[#5F6670] ${putBg}`}>
                              {row.pe.iv.toFixed(2)}
                            </td>
                          </>
                        )}

                        {/* Put Volume */}
                        <td className={`px-2 py-2.5 text-[#3B4046] ${putBg}`}>
                          <FlashCellContent
                            direction={diff?.pe?.volume}
                            tickSeq={tickSeq}
                          >
                            {formatIndianNumber(row.pe.volume)}
                          </FlashCellContent>
                        </td>

                        {/* Put Chg OI */}
                        <td className={`px-2 py-2.5 ${putBg}`}>
                          <FlashCellContent
                            direction={diff?.pe?.chng_in_oi}
                            tickSeq={tickSeq}
                            className={`font-medium ${
                              row.pe.chng_in_oi > 0
                                ? 'text-emerald-700'
                                : row.pe.chng_in_oi < 0
                                  ? 'text-rose-700'
                                  : 'text-[#5F6670]'
                            }`}
                          >
                            {formatSignedIndian(row.pe.chng_in_oi)}
                          </FlashCellContent>
                        </td>

                        {/* Put OI with subtle relative OI depth bar */}
                        <td className={`relative py-2.5 pl-2.5 pr-3 ${putBg}`}>
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-1.5 left-1 rounded-sm bg-rose-500/[0.08]"
                            style={{ width: `${Math.max(3, putOiWidth * 0.85)}%` }}
                          />
                          <FlashCellContent
                            direction={diff?.pe?.oi}
                            tickSeq={tickSeq}
                            className="relative z-10 font-medium text-[#181A1C]"
                          >
                            {formatIndianNumber(row.pe.oi)}
                          </FlashCellContent>
                        </td>
                      </tr>

                      {isExpanded && (
                        <StrikeSparklineRow
                          row={row}
                          ticks={recentTicks}
                          alert={spikeAlert}
                          colSpan={isFull ? 21 : 7}
                          thresholdPct={oiSpikeThresholdPct}
                        />
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bottom Pagination Pills & Center ATM Bar (matching reference bottom pagination capsule) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <nav
          aria-label="Option chain pagination"
          className="inline-flex items-center gap-1.5 rounded-full bg-white/60 px-2 py-1.5 shadow-[0_1px_10px_rgba(15,23,42,0.04)] backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
            disabled={safePage <= 1}
            aria-label="Previous page"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/80 text-[#3B4046] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {paginationItems.map((item, idx) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-xs font-medium text-[#6B7280]"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => setCurrentPage(item)}
                aria-current={safePage === item ? 'page' : undefined}
                aria-label={`Page ${item}`}
                className={`flex h-8 min-w-[34px] items-center justify-center rounded-full px-2.5 font-mono text-[12.5px] font-semibold transition-all ${
                  safePage === item
                    ? 'bg-[#E7FD6D] text-[#141618] shadow-[0_2px_8px_rgba(163,190,18,0.28)]'
                    : 'bg-white/55 text-[#4B525B] hover:bg-white hover:text-[#141618]'
                }`}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
            disabled={safePage >= totalPages}
            aria-label="Next page"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#181A1C] shadow-[0_1px_4px_rgba(15,23,42,0.08)] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex h-9 items-center gap-2 rounded-full bg-white/65 px-3.5 text-[12.5px] text-[#4B525B]">
            <span>Rows</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="cursor-pointer bg-transparent font-mono font-semibold text-[#181A1C] outline-none"
            >
              <option value={11}>11</option>
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={200}>All</option>
            </select>
          </label>

          <button
            type="button"
            onClick={centerAtm}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/80 px-4 text-[12.5px] font-semibold text-[#181A1C] shadow-[0_1px_6px_rgba(15,23,42,0.04)] transition-colors hover:bg-white whitespace-nowrap shrink-0"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#3B4046]" aria-hidden="true" />
            <span>Jump to ATM</span>
          </button>
        </div>
      </div>
    </div>
  );
}
