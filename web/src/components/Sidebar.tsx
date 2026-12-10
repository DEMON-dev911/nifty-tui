import { BarChart3, SlidersHorizontal, TableProperties, X } from 'lucide-react';
import type { NavSection } from '../types/optionChain';
import { useOptionChainStore } from '../store/useOptionChainStore';
import { formatIndianNumber } from '../utils/formatters';
import { calculateChainTotals, findAtmStrike } from '../utils/optionChainMath';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof TableProperties }[] = [
  { id: 'option_chain', label: 'Option Chain', icon: TableProperties },
  { id: 'oi_pcr_sums', label: 'OI & PCR Sums', icon: BarChart3 },
  { id: 'feed_settings', label: 'Feed & Settings', icon: SlidersHorizontal },
];

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const activeNav = useOptionChainStore((s) => s.activeNav);
  const setActiveNav = useOptionChainStore((s) => s.setActiveNav);
  const snapshot = useOptionChainStore((s) => s.snapshot);

  const atmStrike = findAtmStrike(snapshot.rows, snapshot.spot);
  const fullTotals = calculateChainTotals(snapshot.rows);

  const handleSelect = (id: NavSection) => {
    setActiveNav(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between px-4 py-6">
      <div>
        {/* Brand Lockup matching clean starburst mark */}
        <div className="mb-8 flex items-center justify-between px-2">
          <div className="flex items-center gap-3">
            <svg
              width="28"
              height="28"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="shrink-0 text-[#181A1C]"
            >
              <path
                d="M16 1.5L18.7 11.1L27.8 6.8L21.9 14.9L30.8 18.6L20.8 19.4L23.5 28.9L16 22.1L8.5 28.9L11.2 19.4L1.2 18.6L10.1 14.9L4.2 6.8L13.3 11.1L16 1.5Z"
                fill="currentColor"
              />
            </svg>
            <span className="text-[18px] font-bold tracking-tight text-[#181A1C] whitespace-nowrap">
              NiftyPulse
            </span>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-white/70 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Focused 3-Item Navigation Rail */}
        <nav aria-label="Main navigation" className="space-y-2.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeNav === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelect(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center gap-3 rounded-full px-4 py-3 text-left text-[14px] font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181A1C] whitespace-nowrap ${
                  isActive
                    ? 'bg-[#E7FD6D] text-[#141618] font-semibold shadow-[0_4px_14px_rgba(163,190,18,0.22)]'
                    : 'bg-white/45 text-[#3B4046] hover:bg-white/80 hover:text-[#141618]'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    isActive ? 'text-[#141618]' : 'text-[#5A616A] group-hover:text-[#141618]'
                  }`}
                  strokeWidth={isActive ? 2.2 : 1.85}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quiet Expiry Snapshot Summary at Rail Footer */}
      <div className="mt-8 rounded-[20px] bg-white/50 px-4 py-3.5 text-xs text-[#4B525B]">
        <div className="flex items-center justify-between">
          <span className="text-[#6B7280]">ATM Strike</span>
          <span className="font-mono font-semibold text-[#181A1C] tabular-nums">
            {atmStrike ? formatIndianNumber(atmStrike) : '—'}
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-black/5 pt-2">
          <span className="text-[#6B7280]">Full Chain PCR</span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              fullTotals.sentiment === 'Bullish'
                ? 'text-emerald-700'
                : fullTotals.sentiment === 'Bearish'
                  ? 'text-rose-700'
                  : 'text-[#181A1C]'
            }`}
          >
            {fullTotals.pcr.toFixed(2)} · {fullTotals.sentiment}
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-black/5 pt-2">
          <span className="text-[#6B7280]">Loaded Strikes</span>
          <span className="font-mono font-medium text-[#181A1C] tabular-nums">
            {snapshot.rows.length}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar Rail */}
      <aside className="sticky top-0 hidden h-screen w-[224px] shrink-0 lg:block">
        {navContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-slate-900/25 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[256px] bg-[#E8EAEC] shadow-xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
