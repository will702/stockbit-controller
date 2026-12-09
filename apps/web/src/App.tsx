import { useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { connectControllerWs } from './lib/api';
import { useControllerStore, type ActiveTab } from './stores/useControllerStore';
import { TokenUnlockGate } from './components/TokenUnlockGate';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { TradeWorkspace } from './components/TradeWorkspace';
import { TpSlMonitor } from './components/TpSlMonitor';
import { CopyTradePanel } from './components/CopyTradePanel';
import { CopyProposalOverlay } from './components/CopyProposalOverlay';
import { BulkTpSlModal } from './components/BulkTpSlModal';
import { AccountGrid } from './components/AccountGrid';
import { EndpointInspector } from './components/EndpointInspector';
import { SizingLabPreview } from './components/SizingLabPreview';
import { ToastStack } from './components/ToastStack';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutModal } from './components/ShortcutModal';

const SIDEBAR_STORAGE_KEY = 'sbc-sidebar-collapsed';

const TAB_HOTKEYS: Record<string, ActiveTab> = {
  '1': 'trade',
  '2': 'tpsl',
  '3': 'copy',
  '4': 'accounts',
  '5': 'inspector',
  '6': 'sizing',
};

export function App() {
  const token = useControllerStore((s) => s.token);
  const activeTab = useControllerStore((s) => s.activeTab);
  const activePreview = useControllerStore((s) => s.activePreview);
  const tpslModalSeed = useControllerStore((s) => s.tpslModalSeed);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const setActivePreview = useControllerStore((s) => s.setActivePreview);
  const closeTpSlModal = useControllerStore((s) => s.closeTpSlModal);
  const initToken = useControllerStore((s) => s.initToken);
  const refreshAll = useControllerStore((s) => s.refreshAll);
  const applyWsEvent = useControllerStore((s) => s.applyWsEvent);
  const setWsConnected = useControllerStore((s) => s.setWsConnected);
  const logoutToken = useControllerStore((s) => s.logoutToken);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  useEffect(() => {
    initToken();
    const onHashChange = () => initToken();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [initToken]);

  useEffect(() => {
    if (!token) return;
    void refreshAll().catch(() => {
      // UnauthorizedError resets token inside store/api
    });

    const disconnect = connectControllerWs(
      (ev) => applyWsEvent(ev),
      (connected) => setWsConnected(connected),
      () => logoutToken(),
    );

    return () => {
      disconnect();
    };
  }, [token, refreshAll, applyWsEvent, setWsConnected, logoutToken]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, ?, [, 1-6 tabs, Esc closes overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!token) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setCmdOpen((open) => !open);
        return;
      }

      if (e.key === 'Escape') {
        if (mobileNavOpen) {
          setMobileNavOpen(false);
          return;
        }
        if (cmdOpen) {
          setCmdOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        setActivePreview(null);
        closeTpSlModal();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (cmdOpen || shortcutsOpen || activePreview || tpslModalSeed) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (e.key === '[') {
        e.preventDefault();
        toggleSidebarCollapsed();
        return;
      }

      const tab = TAB_HOTKEYS[e.key];
      if (tab) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    token,
    cmdOpen,
    shortcutsOpen,
    mobileNavOpen,
    activePreview,
    tpslModalSeed,
    setActiveTab,
    setActivePreview,
    closeTpSlModal,
  ]);

  if (!token) {
    return (
      <MotionConfig reducedMotion="user">
        <TokenUnlockGate />
        <ToastStack />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-canvas text-ink flex">
        <SidebarRail
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapsed}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <TopBar
            onOpenCommandPalette={() => setCmdOpen(true)}
            onOpenMobileMenu={() => setMobileNavOpen(true)}
          />

          <main className="flex-1 mx-auto w-full max-w-[1640px] px-4 sm:px-6 py-5">
            {activeTab === 'trade' && <TradeWorkspace />}
            {activeTab === 'tpsl' && <TpSlMonitor />}
            {activeTab === 'copy' && <CopyTradePanel />}
            {activeTab === 'accounts' && <AccountGrid />}
            {activeTab === 'inspector' && <EndpointInspector />}
            {activeTab === 'sizing' && <SizingLabPreview />}
          </main>
        </div>

        <BulkTpSlModal />
        <CopyProposalOverlay />
        <CommandPalette
          open={cmdOpen}
          onClose={() => setCmdOpen(false)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onToggleSidebar={toggleSidebarCollapsed}
        />
        <ShortcutModal
          open={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
        />
        <ToastStack />
      </div>
    </MotionConfig>
  );
}

export default App;
