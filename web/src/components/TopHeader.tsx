import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Crosshair,
  Menu,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useOptionChainStore } from '../store/useOptionChainStore';
import {
  formatIndianNumber,
  formatIndianPrice,
  formatSignedPrice,
  formatUpdatedTime,
} from '../utils/formatters';
import { findAtmStrike } from '../utils/optionChainMath';

interface TopHeaderProps {
  onManualRefresh: () => void;
  onOpenMobileMenu: () => void;
}

export function TopHeader({ onManualRefresh, onOpenMobileMenu }: TopHeaderProps) {
  const snapshot = useOptionChainStore((s) => s.snapshot);
  const selectedExpiry = useOptionChainStore((s) => s.selectedExpiry);
  const setSelectedExpiry = useOptionChainStore((s) => s.setSelectedExpiry);
  const pollIntervalSec = useOptionChainStore((s) => s.pollIntervalSec);
  const connectionStatus = useOptionChainStore((s) => s.connectionStatus);
  const isPollingPaused = useOptionChainStore((s) => s.isPollingPaused);
  const isFetching = useOptionChainStore((s) => s.isFetching);
  const lastError = useOptionChainStore((s) => s.lastError);
  const togglePollingPaused = useOptionChainStore((s) => s.togglePollingPaused);
  const centerAtm = useOptionChainStore((s) => s.centerAtm);

  const isPositive = snapshot.spotChange >= 0;
  const atmStrike = findAtmStrike(snapshot.rows, snapshot.spot);

  const statusMeta: Record<
    typeof connectionStatus,
    { label: string; dotClass: string; textClass: string }
  > = {
    live: {
      label: `Live · ${pollIntervalSec}s`,
      dotClass: 'bg-emerald-600',
      textClass: 'text-emerald-800',
    },
    simulated: {
      label: `Sim · ${pollIntervalSec}s`,
      dotClass: 'bg-sky-600',
      textClass: 'text-sky-800',
    },
    fallback: {
      label: `Fallback · ${pollIntervalSec}s`,
      dotClass: 'bg-amber-600',
      textClass: 'text-amber-800',
    },
    stale: {
      label: 'Stale · Holding',
      dotClass: 'bg-rose-600',
      textClass: 'text-rose-800',
    },
    paused: {
      label: 'Paused',
      dotClass: 'bg-slate-400',
      textClass: 'text-slate-600',
    },
  };

  const currentStatus = statusMeta[connectionStatus];

  return (
    <header className="flex flex-col gap-3 pb-3.5 pt-4 xl:flex-row xl:items-center xl:justify-between xl:gap-4">
      {/* Left: NIFTY 50 Spot Price + Point/% Change */}
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/65 text-[#181A1C] hover:bg-white lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h1 className="text-[20px] font-bold tracking-tight text-[#181A1C] sm:text-[22px] whitespace-nowrap">
              NIFTY 50
            </h1>
            <span
              data-testid="spot-price"
              className="font-mono text-[21px] font-semibold tracking-tight text-[#141618] tabular-nums sm:text-[24px]"
            >
              {formatIndianPrice(snapshot.spot)}
            </span>
            <span
              data-testid="spot-change"
              className={`inline-flex items-center gap-0.5 font-mono text-[13px] font-semibold tabular-nums sm:text-[13.5px] whitespace-nowrap ${
                isPositive ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {isPositive ? (
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {formatSignedPrice(snapshot.spotChange)} ({isPositive ? '+' : ''}
              {snapshot.spotChangePct.toFixed(2)}%)
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#5F6670]">
            <span className="whitespace-nowrap">NSE Index Derivatives</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              Updated {formatUpdatedTime(snapshot.updatedAt)}
            </span>
            {atmStrike !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  ATM {formatIndianNumber(atmStrike)}
                </span>
              </>
            )}
            {lastError && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="font-medium text-amber-800 whitespace-nowrap"
                  title={lastError}
                >
                  {connectionStatus === 'fallback'
                    ? 'Sim fallback active'
                    : 'Holding last valid feed'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right: Reference-style Single-Row Rounded Control Capsule */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-full bg-white/65 p-1.5 shadow-[0_1px_10px_rgba(15,23,42,0.03)] backdrop-blur-sm self-start xl:flex-nowrap xl:shrink-0 xl:self-auto">
        {/* Expiry Selector */}
        <label className="relative flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] font-medium text-[#181A1C] shadow-[0_1px_3px_rgba(15,23,42,0.05)] whitespace-nowrap shrink-0">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-[#5F6670]" aria-hidden="true" />
          <span className="sr-only">Expiry Date</span>
          <select
            aria-label="Expiry Date"
            value={selectedExpiry}
            onChange={(e) => setSelectedExpiry(e.target.value)}
            className="cursor-pointer bg-transparent pr-1 font-mono text-[12px] font-semibold text-[#181A1C] outline-none"
          >
            {snapshot.expiries.map((exp) => (
              <option key={exp} value={exp}>
                {exp}
              </option>
            ))}
          </select>
        </label>

        {/* Live / Polling Status Toggle (Real Connection State) */}
        <button
          type="button"
          onClick={togglePollingPaused}
          aria-label={isPollingPaused ? 'Resume live polling' : 'Pause live polling'}
          title={
            lastError
              ? lastError
              : isPollingPaused
                ? 'Click to resume polling'
                : 'Click to pause polling'
          }
          className="flex h-9 items-center gap-1.5 rounded-full bg-white/85 px-3 text-[12px] font-medium transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C] whitespace-nowrap shrink-0"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${currentStatus.dotClass}`}
            aria-hidden="true"
          />
          <span className={`font-mono ${currentStatus.textClass}`}>
            {currentStatus.label}
          </span>
          {isPollingPaused ? (
            <Play className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          )}
        </button>

        {/* Manual Refresh Tick */}
        <button
          type="button"
          onClick={onManualRefresh}
          aria-label="Refresh feed now"
          title="Refresh now"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/85 text-[#3B4046] transition-colors hover:bg-white hover:text-[#141618] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C]"
        >
          <RefreshCw
            className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>

        {/* Primary Action: Center ATM */}
        <button
          type="button"
          onClick={centerAtm}
          className="flex h-9 items-center gap-1.5 rounded-full bg-[#181A1C] px-3.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#2C3034] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C] whitespace-nowrap shrink-0"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#E7FD6D]" aria-hidden="true" />
          <span>Center ATM</span>
        </button>
      </div>
    </header>
  );
}
