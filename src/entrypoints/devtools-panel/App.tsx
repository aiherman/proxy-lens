import { ControlBanner } from '@/components/ControlBanner';
import { TrafficInspector } from '@/components/TrafficInspector';
import { useExtensionState } from '@/shared/rpc-client';

export default function DevToolsPanelApp() {
  const { state, loading, error } = useExtensionState();
  const inspectedTabId = chrome.devtools?.inspectedWindow?.tabId ?? null;

  if (loading || !state) {
    return (
      <div className="p-4 text-xs text-slate-500">
        {error ? `加载失败: ${error}` : '正在连接 ProxyLens 后台...'}
      </div>
    );
  }

  const activeProfile = state.config.profiles.find(
    (p) => p.id === state.config.activeProfileId,
  );

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <div className="border-b border-slate-200 bg-white px-3 py-2">
        <ControlBanner
          controlSnapshot={state.controlSnapshot}
          activeProfile={activeProfile}
          compact
        />
      </div>
      <div className="flex-1 min-h-0">
        <TrafficInspector
          tabId={inspectedTabId}
          state={state}
          mode="devtools"
        />
      </div>
    </div>
  );
}
