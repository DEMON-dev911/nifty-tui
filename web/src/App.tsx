import { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { OptionChainView } from './components/OptionChainView';
import { OiPcrSumsView } from './components/OiPcrSumsView';
import { FeedSettingsView } from './components/FeedSettingsView';
import { useOptionChainStore } from './store/useOptionChainStore';
import { useOptionChainPoller } from './hooks/useOptionChainPoller';

export default function App() {
  const activeNav = useOptionChainStore((s) => s.activeNav);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { pollOnce } = useOptionChainPoller();

  return (
    <div className="dashboard-shell-bg min-h-screen w-full text-[#181A1C]">
      <div className="mx-auto flex min-h-screen max-w-[1640px]">
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col px-4 sm:px-6 lg:pr-7 lg:pl-2">
          <TopHeader
            onManualRefresh={() => void pollOnce(true)}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />

          <main className="min-w-0 flex-1">
            {activeNav === 'option_chain' && <OptionChainView />}
            {activeNav === 'oi_pcr_sums' && <OiPcrSumsView />}
            {activeNav === 'feed_settings' && (
              <FeedSettingsView onManualRefresh={() => pollOnce(true)} />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
