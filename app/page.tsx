'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { OptionChainSnapshot, SumHistoryPoint } from '../backend/types';
import { HeaderNav } from '../components/HeaderNav';
import { OptionChainTable } from '../components/OptionChainTable';
import { LiveTotalsBar } from '../components/LiveTotalsBar';
import { SumSection } from '../components/SumSection';
import { AnalyticsView } from '../components/AnalyticsView';

export default function Home() {
  const [snapshot, setSnapshot] = useState<OptionChainSnapshot | null>(null);
  const [history, setHistory] = useState<SumHistoryPoint[]>([]);
  const [activeTab, setActiveTab] = useState<'chain' | 'sum' | 'analytics'>('chain');
  const [expandedView, setExpandedView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStrike, setSelectedStrike] = useState<number | null>(null);
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Fetch option chain snapshot
  const fetchChain = useCallback(async (expiry?: string, forceRefresh = false) => {
    try {
      setIsRefreshing(true);
      const targetExp = expiry || selectedExpiry;
      const url = targetExp
        ? `/api/option-chain?expiry=${encodeURIComponent(targetExp)}${forceRefresh ? '&refresh=1' : ''}`
        : `/api/option-chain${forceRefresh ? '?refresh=1' : ''}`;

      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: OptionChainSnapshot = await res.json();
      setSnapshot(data);
      if (!selectedExpiry && data.expiry) {
        setSelectedExpiry(data.expiry);
      }
    } catch {
      // Quiet error handling
    } finally {
      setIsRefreshing(false);
    }
  }, [selectedExpiry]);

  // Fetch SQLite history
  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/history?limit=100', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.history)) {
          setHistory(data.history);
        }
      }
    } catch {
      // Quiet error handling
    }
  }, []);

  // Poll loop: automatically fetches real data every 3 seconds
  useEffect(() => {
    fetchChain(selectedExpiry, false);
    fetchHistory();

    const timer = setInterval(() => {
      fetchChain(selectedExpiry, false);
      fetchHistory();
    }, 3000);

    return () => clearInterval(timer);
  }, [fetchChain, fetchHistory, selectedExpiry]);

  // Center on ATM strike
  const handleCenterAtm = useCallback(() => {
    if (!snapshot || !snapshot.rows || snapshot.rows.length === 0) return;
    const spot = snapshot.spot;
    let closest = snapshot.rows[0].strike;
    let minDiff = Math.abs(snapshot.rows[0].strike - spot);

    for (let i = 1; i < snapshot.rows.length; i++) {
      const diff = Math.abs(snapshot.rows[i].strike - spot);
      if (diff < minDiff) {
        minDiff = diff;
        closest = snapshot.rows[i].strike;
      }
    }
    setSelectedStrike(closest);

    const el = document.querySelector(`[data-strike="${closest}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [snapshot]);

  // Global keyboard shortcuts (Tab / e: toggle view, c: center ATM, r: refresh)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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
        setExpandedView((prev) => !prev);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleCenterAtm();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        fetchChain(selectedExpiry, true);
        fetchHistory();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleCenterAtm, fetchChain, fetchHistory, selectedExpiry]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC]">
      {/* Top Header Navigation */}
      <HeaderNav
        snapshot={snapshot}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        expandedView={expandedView}
        setExpandedView={setExpandedView}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onRefresh={() => {
          fetchChain(selectedExpiry, true);
          fetchHistory();
        }}
        onCenterAtm={handleCenterAtm}
        isRefreshing={isRefreshing}
        selectedExpiry={selectedExpiry || snapshot?.expiry || 'NEAREST'}
        onSelectExpiry={(exp) => {
          setSelectedExpiry(exp);
          fetchChain(exp, true);
          fetchHistory();
        }}
      />

      {/* Main Tab Views */}
      <main className="flex-1 w-full">
        {activeTab === 'chain' && (
          <OptionChainTable
            rows={snapshot?.rows ?? []}
            spot={snapshot?.spot ?? 0}
            expandedView={expandedView}
            selectedStrike={selectedStrike}
            onSelectStrike={setSelectedStrike}
            searchQuery={searchQuery}
          />
        )}

        {activeTab === 'sum' && (
          <SumSection history={history} snapshot={snapshot} />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView snapshot={snapshot} />
        )}
      </main>

      {/* Pinned Totals Footer Bar (Visible across views, TUI Parity) */}
      <LiveTotalsBar
        totals={snapshot?.totals ?? null}
        strikeCount={snapshot?.rows?.length ?? 0}
        expandedView={expandedView}
        onToggleView={() => setExpandedView((prev) => !prev)}
        onCenterAtm={handleCenterAtm}
        onRefresh={() => {
          fetchChain(selectedExpiry, true);
          fetchHistory();
        }}
      />
    </div>
  );
}
