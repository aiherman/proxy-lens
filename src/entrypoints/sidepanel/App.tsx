import { useEffect, useState } from 'react';
import { ControlBanner } from '@/components/ControlBanner';
import { TrafficInspector } from '@/components/TrafficInspector';
import { useExtensionState } from '@/shared/rpc-client';

export default function SidePanelApp() {
  const { state, loading, error } = useExtensionState();
  const [tabId, setTabId] = useState<number | null>(null);
  const [tabTitle, setTabTitle] = useState<string>('');
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const syncActiveTab = () => {
      if (pinned) return;
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id !== undefined) {
          setTabId(tabs[0].id);
          setTabTitle(tabs[0].title || tabs[0].url || '');
        }
      });
    };

    syncActiveTab();

    const onActivated = (info: chrome.tabs.TabActiveInfo) => {
      if (pinned) return;
      setTabId(info.tabId);
      chrome.tabs.get(info.tabId, (t) => {
        if (t) setTabTitle(t.title || t.url || '');
      });
    };

    const onUpdated = (
      updatedTabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
      tab: chrome.tabs.Tab,
    ) => {
      if (updatedTabId === tabId && (changeInfo.title || changeInfo.url)) {
        setTabTitle(tab.title || tab.url || '');
      }
    };

    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [pinned, tabId]);

  if (loading || !state) {
    return (
      <div className="p-4 text-xs text-slate-500">
        {error ? `加载失败: ${error}` : '正在初始化实时追踪面板...'}
      </div>
    );
  }

  const activeProfile = state.config.profiles.find(
    (p) => p.id === state.config.activeProfileId,
  );

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <div className="border-b border-slate-200 bg-white px-3 py-2 space-y-1.5">
        <ControlBanner
          controlSnapshot={state.controlSnapshot}
          activeProfile={activeProfile}
          compact
        />
        <div className="truncate text-[11px] text-slate-500">
          当前追踪标签页：
          <span className="font-medium text-slate-800">
            {tabTitle || (tabId !== null ? `Tab #${tabId}` : '未选择')}
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <TrafficInspector
          tabId={tabId}
          state={state}
          mode="sidepanel"
          pinned={pinned}
          onTogglePin={() => setPinned((p) => !p)}
        />
      </div>
    </div>
  );
}
