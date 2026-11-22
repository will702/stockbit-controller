import { useEffect } from 'react';
import { connectControllerWs } from './lib/api';
import { useControllerStore, type ActiveTab } from './stores/useControllerStore';
import { TokenUnlockGate } from './components/TokenUnlockGate';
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
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const setActivePreview = useControllerStore((s) => s.setActivePreview);
  const closeTpSlModal = useControllerStore((s) => s.closeTpSlModal);
  const initToken = useControllerStore((s) => s.initToken);
  const refreshAll = useControllerStore((s) => s.refreshAll);
  const applyWsEvent = useControllerStore((s) => s.applyWsEvent);
  const setWsConnected = useControllerStore((s) => s.setWsConnected);
  const logoutToken = useControllerStore((s) => s.logoutToken);

  useEffect(() => {
    initToken();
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

  // Global keyboard shortcuts (1-6 tabs, Esc closes modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        setActivePreview(null);
        closeTpSlModal();
        return;
      }
      const tab = TAB_HOTKEYS[e.key];
      if (tab) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveTab, setActivePreview, closeTpSlModal]);

  if (!token) {
    return (
      <>
        <TokenUnlockGate />
        <ToastStack />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#090b0f] text-zinc-100 flex flex-col">
      <TopBar />

      <main className="flex-1 mx-auto w-full max-w-[1600px] p-4">
        {activeTab === 'trade' && <TradeWorkspace />}
        {activeTab === 'tpsl' && <TpSlMonitor />}
        {activeTab === 'copy' && <CopyTradePanel />}
        {activeTab === 'accounts' && <AccountGrid />}
        {activeTab === 'inspector' && <EndpointInspector />}
        {activeTab === 'sizing' && <SizingLabPreview />}
      </main>

      <BulkTpSlModal />
      <CopyProposalOverlay />
      <ToastStack />
    </div>
  );
}

export default App;
