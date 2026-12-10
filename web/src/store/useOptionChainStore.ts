import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  ColumnMode,
  ConnectionStatus,
  FeedMode,
  NavSection,
  OptionChainSnapshot,
  QuickFilterMode,
  StrikeAlertMap,
  StrikeHistoryMap,
  StrikeRangeMode,
  TickDiffMap,
} from '../types/optionChain';
import {
  computeTickDiffs,
  filterOptionRows,
  findAtmStrike,
  getPageForStrike,
  normalizeOptionChainPayload,
} from '../utils/optionChainMath';
import {
  DEFAULT_SPIKE_THRESHOLD_PCT,
  DEFAULT_SPIKE_WINDOW_MS,
  appendSnapshotToHistory,
  detectOiSpikeAlerts,
  seedInitialHistory,
} from '../utils/strikeAlerts';
import {
  DEFAULT_EXPIRIES,
  generateInitialChain,
  simulateNextTick,
} from '../utils/optionChainSim';

const ENV_API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL) ||
  '';

export const DEFAULT_API_BASE_URL = ENV_API_BASE.trim() || '/api/option-chain';
const DEFAULT_FEED_MODE: FeedMode = ENV_API_BASE.trim() ? 'live' : 'simulation';

const INITIAL_SNAPSHOT = generateInitialChain(DEFAULT_EXPIRIES[0]);
const INITIAL_FILTERED = filterOptionRows(
  INITIAL_SNAPSHOT.rows,
  INITIAL_SNAPSHOT.spot,
  'atm15',
  'all',
  ''
);
const DEFAULT_PAGE_SIZE = 11;
const INITIAL_ATM = findAtmStrike(INITIAL_FILTERED, INITIAL_SNAPSHOT.spot);
const INITIAL_PAGE = getPageForStrike(INITIAL_FILTERED, INITIAL_ATM, DEFAULT_PAGE_SIZE);
const INITIAL_HISTORY = seedInitialHistory(INITIAL_SNAPSHOT);
const INITIAL_ALERTS = detectOiSpikeAlerts(
  INITIAL_HISTORY,
  DEFAULT_SPIKE_THRESHOLD_PCT,
  DEFAULT_SPIKE_WINDOW_MS
);

interface OptionChainState {
  // Persisted workspace preferences
  activeNav: NavSection;
  feedMode: FeedMode;
  apiBaseUrl: string;
  pollIntervalSec: number;
  strikeRange: StrikeRangeMode;
  columnMode: ColumnMode;
  quickFilter: QuickFilterMode;
  pageSize: number;
  selectedExpiry: string;
  oiSpikeThresholdPct: number;

  // Live runtime option chain state
  snapshot: OptionChainSnapshot;
  historyByStrike: StrikeHistoryMap;
  spikeAlerts: StrikeAlertMap;
  expandedStrikes: number[];
  tickDiffs: TickDiffMap;
  tickSeq: number;
  connectionStatus: ConnectionStatus;
  isPollingPaused: boolean;
  isFetching: boolean;
  lastError: string | null;
  lastBackendSuccessAt: string | null;
  searchQuery: string;
  currentPage: number;
  atmFocusTrigger: number;

  // Actions
  setActiveNav: (nav: NavSection) => void;
  setFeedMode: (mode: FeedMode) => void;
  setApiBaseUrl: (url: string) => void;
  setPollIntervalSec: (seconds: number) => void;
  setOiSpikeThresholdPct: (pct: number) => void;
  setStrikeRange: (range: StrikeRangeMode) => void;
  setColumnMode: (mode: ColumnMode) => void;
  toggleColumnMode: () => void;
  setQuickFilter: (filter: QuickFilterMode) => void;
  setSearchQuery: (query: string) => void;
  setPageSize: (size: number) => void;
  setCurrentPage: (page: number) => void;
  setSelectedExpiry: (expiry: string) => void;
  toggleExpandedStrike: (strike: number) => void;
  collapseAllStrikes: () => void;
  togglePollingPaused: () => void;
  setFetching: (fetching: boolean) => void;
  centerAtm: () => void;
  stepSimulationTick: (statusOverride?: ConnectionStatus, errorMessage?: string | null) => void;
  applyLivePayload: (rawPayload: unknown) => boolean;
  recordPollFailure: (message: string, fallbackToSim: boolean) => void;
  resetPreferences: () => void;
}

export const useOptionChainStore = create<OptionChainState>()(
  persist(
    (set, get) => ({
      activeNav: 'option_chain',
      feedMode: DEFAULT_FEED_MODE,
      apiBaseUrl: DEFAULT_API_BASE_URL,
      pollIntervalSec: 3,
      strikeRange: 'atm15',
      columnMode: 'compact',
      quickFilter: 'all',
      pageSize: DEFAULT_PAGE_SIZE,
      selectedExpiry: DEFAULT_EXPIRIES[0],
      oiSpikeThresholdPct: DEFAULT_SPIKE_THRESHOLD_PCT,

      snapshot: INITIAL_SNAPSHOT,
      historyByStrike: INITIAL_HISTORY,
      spikeAlerts: INITIAL_ALERTS,
      expandedStrikes: [],
      tickDiffs: {},
      tickSeq: 0,
      connectionStatus: DEFAULT_FEED_MODE === 'live' ? 'live' : 'simulated',
      isPollingPaused: false,
      isFetching: false,
      lastError: null,
      lastBackendSuccessAt: null,
      searchQuery: '',
      currentPage: INITIAL_PAGE,
      atmFocusTrigger: 0,

      setActiveNav: (activeNav) => set({ activeNav }),

      setFeedMode: (feedMode) =>
        set((state) => ({
          feedMode,
          lastError: feedMode === 'simulation' ? null : state.lastError,
          connectionStatus: state.isPollingPaused
            ? 'paused'
            : feedMode === 'simulation'
              ? 'simulated'
              : state.connectionStatus === 'simulated'
                ? 'live'
                : state.connectionStatus,
        })),

      setApiBaseUrl: (apiBaseUrl) => set({ apiBaseUrl: apiBaseUrl.trim() || '/api/option-chain' }),

      setPollIntervalSec: (seconds) => {
        const clamped = Math.max(1, Math.min(60, Math.round(seconds)));
        set({ pollIntervalSec: clamped });
      },

      setOiSpikeThresholdPct: (pct) => {
        const clamped = Math.max(5, Math.min(100, Math.round(pct)));
        set((state) => ({
          oiSpikeThresholdPct: clamped,
          spikeAlerts: detectOiSpikeAlerts(
            state.historyByStrike,
            clamped,
            DEFAULT_SPIKE_WINDOW_MS
          ),
        }));
      },

      setStrikeRange: (strikeRange) =>
        set((state) => {
          const filtered = filterOptionRows(
            state.snapshot.rows,
            state.snapshot.spot,
            strikeRange,
            state.quickFilter,
            state.searchQuery,
            state.spikeAlerts
          );
          const atm = findAtmStrike(filtered, state.snapshot.spot);
          const nextPage = getPageForStrike(filtered, atm, state.pageSize);
          return { strikeRange, currentPage: nextPage };
        }),

      // Deliberately preserves currentPage, scroll position, and snapshot without re-fetching
      setColumnMode: (columnMode) => set({ columnMode }),

      toggleColumnMode: () =>
        set((state) => ({
          columnMode: state.columnMode === 'compact' ? 'full' : 'compact',
        })),

      setQuickFilter: (quickFilter) =>
        set((state) => {
          if (quickFilter === 'all') {
            const filtered = filterOptionRows(
              state.snapshot.rows,
              state.snapshot.spot,
              state.strikeRange,
              'all',
              state.searchQuery,
              state.spikeAlerts
            );
            const atm = findAtmStrike(filtered, state.snapshot.spot);
            return {
              quickFilter,
              currentPage: getPageForStrike(filtered, atm, state.pageSize),
            };
          }
          return { quickFilter, currentPage: 1 };
        }),

      setSearchQuery: (searchQuery) => set({ searchQuery, currentPage: 1 }),

      setPageSize: (pageSize) =>
        set((state) => {
          const filtered = filterOptionRows(
            state.snapshot.rows,
            state.snapshot.spot,
            state.strikeRange,
            state.quickFilter,
            state.searchQuery
          );
          const atm = findAtmStrike(filtered, state.snapshot.spot);
          const nextPage = getPageForStrike(filtered, atm, pageSize);
          return { pageSize, currentPage: nextPage };
        }),

      setCurrentPage: (currentPage) => set({ currentPage: Math.max(1, currentPage) }),

      setSelectedExpiry: (selectedExpiry) =>
        set((state) => {
          const nextSnapshot = generateInitialChain(selectedExpiry);
          const nextHistory = seedInitialHistory(nextSnapshot);
          const nextAlerts = detectOiSpikeAlerts(
            nextHistory,
            state.oiSpikeThresholdPct,
            DEFAULT_SPIKE_WINDOW_MS
          );
          const filtered = filterOptionRows(
            nextSnapshot.rows,
            nextSnapshot.spot,
            state.strikeRange,
            state.quickFilter,
            state.searchQuery,
            nextAlerts
          );
          const atm = findAtmStrike(filtered, nextSnapshot.spot);
          const nextPage = getPageForStrike(filtered, atm, state.pageSize);

          return {
            selectedExpiry,
            snapshot: nextSnapshot,
            historyByStrike: nextHistory,
            spikeAlerts: nextAlerts,
            expandedStrikes: [],
            tickDiffs: {},
            tickSeq: state.tickSeq + 1,
            currentPage: nextPage,
          };
        }),

      toggleExpandedStrike: (strike) =>
        set((state) => {
          const exists = state.expandedStrikes.includes(strike);
          return {
            expandedStrikes: exists
              ? state.expandedStrikes.filter((s) => s !== strike)
              : [...state.expandedStrikes, strike],
          };
        }),

      collapseAllStrikes: () => set({ expandedStrikes: [] }),

      togglePollingPaused: () =>
        set((state) => {
          const nextPaused = !state.isPollingPaused;
          return {
            isPollingPaused: nextPaused,
            connectionStatus: nextPaused
              ? 'paused'
              : state.feedMode === 'simulation'
                ? 'simulated'
                : state.lastError
                  ? 'fallback'
                  : 'live',
          };
        }),

      setFetching: (isFetching) => set({ isFetching }),

      centerAtm: () => {
        const state = get();
        // Reset search or restrictive filter if it hid ATM, switch back to option chain view
        const clearSearch = state.searchQuery.trim().length > 0;
        const effectiveSearch = clearSearch ? '' : state.searchQuery;
        const effectiveFilter =
          state.quickFilter === 'high_oi' || state.quickFilter === 'oi_spikes'
            ? 'all'
            : state.quickFilter;
        const filtered = filterOptionRows(
          state.snapshot.rows,
          state.snapshot.spot,
          state.strikeRange,
          effectiveFilter,
          effectiveSearch,
          state.spikeAlerts
        );
        const atm = findAtmStrike(filtered, state.snapshot.spot);
        const atmPage = getPageForStrike(filtered, atm, state.pageSize);

        set({
          activeNav: 'option_chain',
          searchQuery: effectiveSearch,
          quickFilter: effectiveFilter,
          currentPage: atmPage,
          atmFocusTrigger: state.atmFocusTrigger + 1,
        });
      },

      stepSimulationTick: (statusOverride, errorMessage) =>
        set((state) => {
          const nowMs = Date.now();
          const nextSnapshot = simulateNextTick(state.snapshot);
          const diffs = computeTickDiffs(state.snapshot.rows, nextSnapshot.rows);
          const nextHistory = appendSnapshotToHistory(state.historyByStrike, nextSnapshot, nowMs);
          const nextAlerts = detectOiSpikeAlerts(
            nextHistory,
            state.oiSpikeThresholdPct,
            DEFAULT_SPIKE_WINDOW_MS,
            nowMs
          );
          return {
            snapshot: nextSnapshot,
            historyByStrike: nextHistory,
            spikeAlerts: nextAlerts,
            tickDiffs: diffs,
            tickSeq: state.tickSeq + 1,
            connectionStatus: statusOverride ?? (state.isPollingPaused ? 'paused' : 'simulated'),
            lastError: errorMessage !== undefined ? errorMessage : state.lastError,
          };
        }),

      applyLivePayload: (rawPayload) => {
        const state = get();
        const normalized = normalizeOptionChainPayload(
          rawPayload,
          state.selectedExpiry,
          state.snapshot.expiries,
          state.snapshot.prevClose
        );

        // Critical resilience guard: never overwrite existing valid rows with empty/invalid payload
        if (!normalized) {
          set({
            connectionStatus: 'stale',
            lastError: 'Backend returned empty or invalid option chain rows — keeping last valid snapshot.',
          });
          return false;
        }

        const nowMs = Date.now();
        const expiryChanged = normalized.expiry !== state.snapshot.expiry;
        const nextHistory = expiryChanged
          ? seedInitialHistory(normalized, nowMs)
          : appendSnapshotToHistory(state.historyByStrike, normalized, nowMs);
        const nextAlerts = detectOiSpikeAlerts(
          nextHistory,
          state.oiSpikeThresholdPct,
          DEFAULT_SPIKE_WINDOW_MS,
          nowMs
        );
        const diffs = computeTickDiffs(state.snapshot.rows, normalized.rows);
        set({
          snapshot: normalized,
          selectedExpiry: normalized.expiry,
          historyByStrike: nextHistory,
          spikeAlerts: nextAlerts,
          tickDiffs: diffs,
          tickSeq: state.tickSeq + 1,
          connectionStatus: state.isPollingPaused ? 'paused' : 'live',
          lastError: null,
          lastBackendSuccessAt: normalized.updatedAt,
        });
        return true;
      },

      recordPollFailure: (message, fallbackToSim) => {
        const state = get();
        if (fallbackToSim) {
          const nowMs = Date.now();
          // Keep existing valid rows and step realistic simulation seamlessly while surfacing fallback status
          const nextSnapshot = simulateNextTick(state.snapshot);
          const diffs = computeTickDiffs(state.snapshot.rows, nextSnapshot.rows);
          const nextHistory = appendSnapshotToHistory(state.historyByStrike, nextSnapshot, nowMs);
          const nextAlerts = detectOiSpikeAlerts(
            nextHistory,
            state.oiSpikeThresholdPct,
            DEFAULT_SPIKE_WINDOW_MS,
            nowMs
          );
          set({
            snapshot: nextSnapshot,
            historyByStrike: nextHistory,
            spikeAlerts: nextAlerts,
            tickDiffs: diffs,
            tickSeq: state.tickSeq + 1,
            connectionStatus: state.isPollingPaused ? 'paused' : 'fallback',
            lastError: message,
          });
        } else {
          // Preserve last valid snapshot untouched
          set({
            connectionStatus: state.isPollingPaused ? 'paused' : 'stale',
            lastError: message,
          });
        }
      },

      resetPreferences: () =>
        set((state) => {
          const fresh = generateInitialChain(DEFAULT_EXPIRIES[0]);
          const freshHistory = seedInitialHistory(fresh);
          const freshAlerts = detectOiSpikeAlerts(
            freshHistory,
            DEFAULT_SPIKE_THRESHOLD_PCT,
            DEFAULT_SPIKE_WINDOW_MS
          );
          const filtered = filterOptionRows(fresh.rows, fresh.spot, 'atm15', 'all', '', freshAlerts);
          const atm = findAtmStrike(filtered, fresh.spot);
          return {
            feedMode: DEFAULT_FEED_MODE,
            apiBaseUrl: DEFAULT_API_BASE_URL,
            pollIntervalSec: 3,
            oiSpikeThresholdPct: DEFAULT_SPIKE_THRESHOLD_PCT,
            strikeRange: 'atm15',
            columnMode: 'compact',
            quickFilter: 'all',
            pageSize: DEFAULT_PAGE_SIZE,
            selectedExpiry: DEFAULT_EXPIRIES[0],
            searchQuery: '',
            isPollingPaused: false,
            lastError: null,
            connectionStatus: DEFAULT_FEED_MODE === 'live' ? 'live' : 'simulated',
            snapshot: fresh,
            historyByStrike: freshHistory,
            spikeAlerts: freshAlerts,
            expandedStrikes: [],
            tickDiffs: {},
            tickSeq: state.tickSeq + 1,
            currentPage: getPageForStrike(filtered, atm, DEFAULT_PAGE_SIZE),
          };
        }),
    }),
    {
      name: 'niftypulse-option-chain-v1',
      partialize: (state) => ({
        activeNav: state.activeNav,
        feedMode: state.feedMode,
        apiBaseUrl: state.apiBaseUrl,
        pollIntervalSec: state.pollIntervalSec,
        oiSpikeThresholdPct: state.oiSpikeThresholdPct,
        strikeRange: state.strikeRange,
        columnMode: state.columnMode,
        quickFilter: state.quickFilter,
        pageSize: state.pageSize,
        selectedExpiry: state.selectedExpiry,
      }),
    }
  )
);
