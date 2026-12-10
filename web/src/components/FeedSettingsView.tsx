import { useState } from 'react';
import {
  CheckCircle2,
  Database,
  RefreshCw,
  RotateCcw,
  Server,
  AlertTriangle,
} from 'lucide-react';
import { useOptionChainStore } from '../store/useOptionChainStore';
import { buildEndpointUrl } from '../hooks/useOptionChainPoller';
import { formatUpdatedTime } from '../utils/formatters';

interface FeedSettingsViewProps {
  onManualRefresh: () => Promise<void> | void;
}

const POLL_PRESETS = [1, 2, 3, 5, 10];
const SPIKE_THRESHOLD_PRESETS = [10, 15, 20, 25];

export function FeedSettingsView({ onManualRefresh }: FeedSettingsViewProps) {
  const feedMode = useOptionChainStore((s) => s.feedMode);
  const setFeedMode = useOptionChainStore((s) => s.setFeedMode);
  const apiBaseUrl = useOptionChainStore((s) => s.apiBaseUrl);
  const setApiBaseUrl = useOptionChainStore((s) => s.setApiBaseUrl);
  const pollIntervalSec = useOptionChainStore((s) => s.pollIntervalSec);
  const setPollIntervalSec = useOptionChainStore((s) => s.setPollIntervalSec);
  const oiSpikeThresholdPct = useOptionChainStore((s) => s.oiSpikeThresholdPct);
  const setOiSpikeThresholdPct = useOptionChainStore((s) => s.setOiSpikeThresholdPct);
  const strikeRange = useOptionChainStore((s) => s.strikeRange);
  const setStrikeRange = useOptionChainStore((s) => s.setStrikeRange);
  const pageSize = useOptionChainStore((s) => s.pageSize);
  const setPageSize = useOptionChainStore((s) => s.setPageSize);
  const selectedExpiry = useOptionChainStore((s) => s.selectedExpiry);
  const connectionStatus = useOptionChainStore((s) => s.connectionStatus);
  const lastError = useOptionChainStore((s) => s.lastError);
  const snapshot = useOptionChainStore((s) => s.snapshot);
  const isFetching = useOptionChainStore((s) => s.isFetching);
  const resetPreferences = useOptionChainStore((s) => s.resetPreferences);

  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlDraft.trim();
    if (!cleaned) {
      setUrlError('Enter a relative path (e.g. /api/option-chain) or full http(s) URL.');
      return;
    }
    if (!cleaned.startsWith('/') && !/^https?:\/\//i.test(cleaned)) {
      setUrlError('Endpoint must start with /, http://, or https://.');
      return;
    }

    setUrlError(null);
    setApiBaseUrl(cleaned);
    setFeedMode('live');
    setSavedNotice('Endpoint saved. Testing live backend connection…');
    await onManualRefresh();
    window.setTimeout(() => setSavedNotice(null), 4000);
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white/55 px-5 py-3.5 shadow-[0_1px_8px_rgba(15,23,42,0.03)]">
        <div>
          <h2 className="text-[15px] font-bold text-[#141618]">Feed &amp; Display Settings</h2>
          <p className="text-[12.5px] text-[#5F6670]">
            Switch between your live Antigravity backend API and the 101-strike simulator. All preferences persist automatically.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            resetPreferences();
            setUrlDraft(useOptionChainStore.getState().apiBaseUrl);
            setUrlError(null);
            setSavedNotice('Preferences restored to defaults.');
            window.setTimeout(() => setSavedNotice(null), 3000);
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[12.5px] font-semibold text-[#181A1C] shadow-[0_1px_4px_rgba(15,23,42,0.06)] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Defaults</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1fr]">
        {/* Left Column: Feed Source & Polling */}
        <div className="space-y-4">
          {/* Feed Mode Card */}
          <div className="rounded-[24px] bg-white p-5 shadow-[0_2px_18px_rgba(15,23,42,0.04)]">
            <h3 className="text-[14.5px] font-bold text-[#141618]">Market Data Source</h3>
            <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
              If Live Backend API is unreachable or returns empty rows, valid data stays intact and gracefully falls back.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFeedMode('simulation')}
                aria-pressed={feedMode === 'simulation'}
                className={`flex flex-col items-start rounded-[18px] border p-4 text-left transition-all ${
                  feedMode === 'simulation'
                    ? 'border-[#181A1C] bg-[#F6FDE0]'
                    : 'border-[#E6E8EC] bg-[#FAFBFD] hover:border-[#CBD2D9]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Database className="h-5 w-5 text-[#181A1C]" aria-hidden="true" />
                  <span className="text-[11.5px] font-semibold text-[#181A1C]">
                    {feedMode === 'simulation' ? 'Active' : 'Select'}
                  </span>
                </div>
                <span className="mt-2.5 text-[14px] font-bold text-[#141618]">
                  Simulation Mode
                </span>
                <span className="mt-1 text-[12px] text-[#5F6670]">
                  Built-in 101-strike NIFTY 50 generator with realistic IV skew, OI walls, and correlated ticks.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFeedMode('live')}
                aria-pressed={feedMode === 'live'}
                className={`flex flex-col items-start rounded-[18px] border p-4 text-left transition-all ${
                  feedMode === 'live'
                    ? 'border-[#181A1C] bg-[#F6FDE0]'
                    : 'border-[#E6E8EC] bg-[#FAFBFD] hover:border-[#CBD2D9]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Server className="h-5 w-5 text-[#181A1C]" aria-hidden="true" />
                  <span className="text-[11.5px] font-semibold text-[#181A1C]">
                    {feedMode === 'live' ? 'Active' : 'Select'}
                  </span>
                </div>
                <span className="mt-2.5 text-[14px] font-bold text-[#141618]">
                  Live Backend API
                </span>
                <span className="mt-1 text-[12px] text-[#5F6670]">
                  Polls your configured REST endpoint with automatic fallback protection on network errors.
                </span>
              </button>
            </div>

            {/* Backend URL Form */}
            <form onSubmit={handleSaveEndpoint} className="mt-5 space-y-2.5">
              <label htmlFor="api-base-url" className="block text-[12.5px] font-semibold text-[#181A1C]">
                Backend API Base URL
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="api-base-url"
                  type="text"
                  value={urlDraft}
                  onChange={(e) => {
                    setUrlDraft(e.target.value);
                    if (urlError) setUrlError(null);
                  }}
                  placeholder="/api/option-chain or https://your-backend.example/api/option-chain"
                  className="h-10 flex-1 rounded-full border border-[#DCE0E5] bg-[#FAFBFD] px-4 font-mono text-[12.5px] text-[#181A1C] outline-none focus:border-[#181A1C]"
                />
                <button
                  type="submit"
                  disabled={isFetching}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#181A1C] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2C3034] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                  <span>Save &amp; Test Feed</span>
                </button>
              </div>
              {urlError && (
                <p role="alert" className="text-[12px] font-medium text-rose-700">
                  {urlError}
                </p>
              )}
              <p className="font-mono text-[11.5px] text-[#6B7280] break-all">
                Resolved request: {buildEndpointUrl(urlDraft || apiBaseUrl, selectedExpiry)}
              </p>
            </form>

            {/* Live Status Notice */}
            {(savedNotice || lastError || connectionStatus === 'live') && (
              <div
                className={`mt-4 flex items-start gap-2.5 rounded-[14px] px-3.5 py-2.5 text-[12.5px] ${
                  lastError
                    ? 'bg-amber-50 text-amber-900'
                    : 'bg-emerald-50 text-emerald-900'
                }`}
              >
                {lastError ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <div>
                  <p className="font-medium">
                    {lastError ?? savedNotice ?? 'Connected to live option chain feed.'}
                  </p>
                  <p className="mt-0.5 font-mono text-[11.5px] opacity-80">
                    Active rows preserved: {snapshot.rows.length} strikes · Last tick{' '}
                    {formatUpdatedTime(snapshot.updatedAt)}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Polling & Table Defaults Card */}
          <div className="rounded-[24px] bg-white p-5 shadow-[0_2px_18px_rgba(15,23,42,0.04)]">
            <h3 className="text-[14.5px] font-bold text-[#141618]">
              Polling Interval &amp; Strike Scope
            </h3>

            <div className="mt-4 space-y-5">
              {/* Poll Interval */}
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="poll-interval-range" className="text-[12.5px] font-semibold text-[#181A1C]">
                    Poll Interval (seconds)
                  </label>
                  <span
                    data-testid="poll-interval-value"
                    className="font-mono text-[13px] font-bold text-[#141618] tabular-nums"
                  >
                    Every {pollIntervalSec}s
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {POLL_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setPollIntervalSec(sec)}
                      className={`h-9 rounded-full px-4 font-mono text-[12.5px] font-semibold transition-colors ${
                        pollIntervalSec === sec
                          ? 'bg-[#E7FD6D] text-[#141618] shadow-xs'
                          : 'bg-[#F2F4F6] text-[#4B525B] hover:bg-[#E6E9ED]'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                  <input
                    id="poll-interval-range"
                    type="range"
                    min={1}
                    max={30}
                    value={pollIntervalSec}
                    onChange={(e) => setPollIntervalSec(Number(e.target.value))}
                    className="ml-2 h-2 flex-1 min-w-[120px] accent-[#181A1C]"
                  />
                </div>
              </div>

              {/* Real-Time OI Spike Alert Threshold */}
              <div className="border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <label htmlFor="oi-spike-threshold-range" className="text-[12.5px] font-semibold text-[#181A1C]">
                    OI Change Spike Alert Threshold (30s Window)
                  </label>
                  <span
                    data-testid="oi-spike-threshold-value"
                    className="font-mono text-[13px] font-bold text-[#141618] tabular-nums"
                  >
                    &gt;{oiSpikeThresholdPct}%
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {SPIKE_THRESHOLD_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setOiSpikeThresholdPct(pct)}
                      className={`h-9 rounded-full px-4 font-mono text-[12.5px] font-semibold transition-colors ${
                        oiSpikeThresholdPct === pct
                          ? 'bg-[#E7FD6D] text-[#141618] shadow-xs'
                          : 'bg-[#F2F4F6] text-[#4B525B] hover:bg-[#E6E9ED]'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                  <input
                    id="oi-spike-threshold-range"
                    type="range"
                    min={5}
                    max={50}
                    value={oiSpikeThresholdPct}
                    onChange={(e) => setOiSpikeThresholdPct(Number(e.target.value))}
                    className="ml-2 h-2 flex-1 min-w-[120px] accent-[#181A1C]"
                  />
                </div>
              </div>

              {/* Strike Range & Rows Per Page */}
              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <div>
                  <span className="block text-[12.5px] font-semibold text-[#181A1C]">
                    Default Strike Range
                  </span>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setStrikeRange('atm15')}
                      className={`flex-1 rounded-full py-2 text-[12.5px] font-semibold transition-colors ${
                        strikeRange === 'atm15'
                          ? 'bg-[#E7FD6D] text-[#141618]'
                          : 'bg-[#F2F4F6] text-[#4B525B] hover:bg-[#E6E9ED]'
                      }`}
                    >
                      ATM ±15
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrikeRange('all')}
                      className={`flex-1 rounded-full py-2 text-[12.5px] font-semibold transition-colors ${
                        strikeRange === 'all'
                          ? 'bg-[#E7FD6D] text-[#141618]'
                          : 'bg-[#F2F4F6] text-[#4B525B] hover:bg-[#E6E9ED]'
                      }`}
                    >
                      All Strikes
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="default-page-size" className="block text-[12.5px] font-semibold text-[#181A1C]">
                    Rows Per Page
                  </label>
                  <select
                    id="default-page-size"
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="mt-2 h-10 w-full rounded-full border border-[#DCE0E5] bg-[#FAFBFD] px-4 font-mono text-[13px] font-semibold text-[#181A1C] outline-none"
                  >
                    <option value={11}>11 strikes / page</option>
                    <option value={15}>15 strikes / page</option>
                    <option value={25}>25 strikes / page</option>
                    <option value={50}>50 strikes / page</option>
                    <option value={200}>Show all on one page</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Expected Antigravity JSON Contract */}
        <div className="rounded-[24px] bg-white p-5 shadow-[0_2px_18px_rgba(15,23,42,0.04)]">
          <h3 className="text-[14.5px] font-bold text-[#141618]">
            Expected Backend JSON Contract
          </h3>
          <p className="mt-1 text-[12.5px] text-[#6B7280]">
            Configure <code className="font-mono text-[#181A1C]">VITE_API_BASE_URL</code> or set the URL above. The normalizer also accepts standard NSE camelCase keys and never wipes valid strikes if a poll fails.
          </p>

          <pre className="chain-scroll mt-4 overflow-x-auto rounded-[16px] bg-[#181A1C] p-4 font-mono text-[11.5px] leading-relaxed text-[#E8EDF2]">
{`{
  "spot": 25418.65,
  "expiry": "26 Nov 2026",
  "expiries": ["26 Nov 2026", "03 Dec 2026"],
  "updatedAt": "2026-11-26T09:30:05.000Z",
  "rows": [
    {
      "strike": 25400,
      "ce": {
        "oi": 5480250,
        "chng_in_oi": -124735,
        "volume": 10080589,
        "iv": 13.42,
        "ltp": 148.35,
        "chng": 18.6,
        "bid_qty": 900,
        "bid": 148.1,
        "ask": 148.55,
        "ask_qty": 750
      },
      "pe": {
        "oi": 6892400,
        "chng_in_oi": 289600,
        "volume": 11420900,
        "iv": 14.15,
        "ltp": 124.8,
        "chng": -14.2,
        "bid_qty": 1125,
        "bid": 124.6,
        "ask": 125.0,
        "ask_qty": 825
      }
    }
  ]
}`}
          </pre>
        </div>
      </div>
    </div>
  );
}
