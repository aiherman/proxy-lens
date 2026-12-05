import { useState } from 'react';
import {
  Compass,
  Fingerprint,
  FlaskConical,
  GitBranch,
  Layers,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { ControlBanner } from '@/components/ControlBanner';
import { useExtensionState } from '@/shared/rpc-client';
import { DiagnosticsTab } from './tabs/DiagnosticsTab';
import { GatewaysTab } from './tabs/GatewaysTab';
import { OnboardingTab } from './tabs/OnboardingTab';
import { ProfilesTab } from './tabs/ProfilesTab';
import { RulesTab } from './tabs/RulesTab';
import { SimulatorTab } from './tabs/SimulatorTab';

type TabKey =
  | 'onboarding'
  | 'profiles'
  | 'rules'
  | 'simulator'
  | 'gateways'
  | 'diagnostics';

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof Sparkles }[] = [
  { key: 'onboarding', label: '快速引导', icon: Sparkles },
  { key: 'profiles', label: '代理配置', icon: Layers },
  { key: 'rules', label: '分流规则', icon: GitBranch },
  { key: 'simulator', label: 'URL 模拟器', icon: FlaskConical },
  { key: 'gateways', label: '网关指纹库', icon: Fingerprint },
  { key: 'diagnostics', label: '诊断与备份', icon: Wrench },
];

export default function OptionsApp() {
  const { state, loading, error } = useExtensionState();
  const [tab, setTab] = useState<TabKey>('onboarding');
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  };

  if (loading || !state) {
    return (
      <div className="p-8 text-sm text-slate-500">
        {error ? `加载失败: ${error}` : '正在加载 ProxyLens 工作台...'}
      </div>
    );
  }

  const activeProfile = state.config.profiles.find(
    (p) => p.id === state.config.activeProfileId,
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                ProxyLens 配置工作台
              </h1>
              <p className="text-xs text-slate-500">
                统一管理公司代理、局域网代理、智能分流规则与真实路由指纹
              </p>
            </div>
          </div>

          {toast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
              {toast}
            </div>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-5 space-y-5">
        <ControlBanner
          controlSnapshot={state.controlSnapshot}
          activeProfile={activeProfile}
        />

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <aside className="md:col-span-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </aside>

          <main className="md:col-span-9 min-w-0">
            {tab === 'onboarding' && (
              <OnboardingTab config={state.config} onUpdated={notify} />
            )}
            {tab === 'profiles' && (
              <ProfilesTab
                config={state.config}
                credentialProfileIds={state.credentialProfileIds}
                onUpdated={notify}
              />
            )}
            {tab === 'rules' && (
              <RulesTab config={state.config} onUpdated={notify} />
            )}
            {tab === 'simulator' && (
              <SimulatorTab
                config={state.config}
                sessionOverrides={state.sessionOverrides}
              />
            )}
            {tab === 'gateways' && (
              <GatewaysTab config={state.config} onUpdated={notify} />
            )}
            {tab === 'diagnostics' && (
              <DiagnosticsTab state={state} onUpdated={notify} />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
