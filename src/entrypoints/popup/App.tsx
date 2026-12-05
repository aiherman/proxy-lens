import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  PanelRightOpen,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { ControlBanner } from '@/components/ControlBanner';
import { evaluateRoute } from '@/core/matcher';
import { sendRpc, useExtensionState, useTabTraces } from '@/shared/rpc-client';
import {
  COLOR_BADGE_CLASSES,
  COLOR_DOT_CLASSES,
  CONSISTENCY_LABELS,
  describeProfileSubtitle,
} from '@/shared/theme';

export default function PopupApp() {
  const { state, loading, error } = useExtensionState();
  const [activeTab, setActiveTab] = useState<chrome.tabs.Tab | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<string>('');
  const [overrideScope, setOverrideScope] = useState<'session' | 'permanent'>(
    'session',
  );
  const [reloadAfter, setReloadAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) setActiveTab(tabs[0]);
    });
  }, []);

  const tabId = activeTab?.id ?? null;
  const { traces } = useTabTraces(tabId);

  const tabUrl = activeTab?.url ?? '';
  const isInspectableUrl =
    tabUrl.startsWith('http://') || tabUrl.startsWith('https://');

  const expectedDecision = useMemo(() => {
    if (!state || !isInspectableUrl) return null;
    return evaluateRoute(tabUrl, state.config, state.sessionOverrides);
  }, [state, tabUrl, isInspectableUrl]);

  const tabDiagnosis = useMemo(() => {
    const mainTrace = [...traces]
      .reverse()
      .find((t) => t.type === 'main_frame');

    let lanCount = 0;
    let companyCount = 0;
    let directCount = 0;
    let failCount = 0;
    let mismatchCount = 0;
    const failedHosts = new Map<string, string>();

    for (const t of traces) {
      if (t.actual.category === 'lan_proxy') lanCount++;
      else if (t.actual.category === 'company_proxy') companyCount++;
      else if (
        t.actual.category === 'public_direct' ||
        t.actual.category === 'private_direct'
      ) {
        directCount++;
      }
      if (t.actual.consistency === 'error') {
        failCount++;
        if (!failedHosts.has(t.host)) {
          failedHosts.set(t.host, t.error || '代理/网络异常');
        }
      }
      if (t.actual.consistency === 'mismatch') mismatchCount++;
    }

    return {
      mainTrace,
      lanCount,
      companyCount,
      directCount,
      failCount,
      mismatchCount,
      failedHosts: Array.from(failedHosts.entries()).slice(0, 3),
    };
  }, [traces]);

  useEffect(() => {
    if (!state || overrideTarget) return;
    const nonAuto = state.config.profiles.find(
      (p) => p.type === 'fixed_servers',
    );
    setOverrideTarget(nonAuto?.id ?? 'direct');
  }, [state, overrideTarget]);

  const activeProfile = useMemo(() => {
    if (!state) return undefined;
    return state.config.profiles.find(
      (p) => p.id === state.config.activeProfileId,
    );
  }, [state]);

  const selectableOverrideTargets = useMemo(() => {
    if (!state) return [];
    return state.config.profiles.filter((p) => p.type !== 'auto_switch');
  }, [state]);

  const handleSelectProfile = async (profileId: string) => {
    setBusy(true);
    try {
      await sendRpc({ type: 'SET_ACTIVE_PROFILE', profileId });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyDomainOverride = async () => {
    if (!expectedDecision?.host || !overrideTarget) return;
    setBusy(true);
    try {
      if (overrideScope === 'session') {
        await sendRpc({
          type: 'ADD_SESSION_OVERRIDE',
          host: expectedDecision.host,
          matchType: 'domain_suffix',
          targetProfileId: overrideTarget,
        });
        setNotice(`已临时改道 ${expectedDecision.host}`);
      } else {
        await sendRpc({
          type: 'ADD_QUICK_RULE',
          pattern: expectedDecision.host,
          matchType: 'domain_suffix',
          targetProfileId: overrideTarget,
          note: 'Popup 一键添加',
          activateAutoSwitch: true,
        });
        setNotice(`已写入永久规则 ${expectedDecision.host}`);
      }
      if (reloadAfter && tabId !== null) {
        await chrome.tabs.reload(tabId);
      }
    } finally {
      setBusy(false);
      setTimeout(() => setNotice(null), 2200);
    }
  };

  const handleOpenSidePanel = async () => {
    await sendRpc({
      type: 'OPEN_SIDEPANEL',
      windowId: activeTab?.windowId,
    });
    window.close();
  };

  if (loading || !state) {
    return (
      <div className="p-4 text-xs text-slate-500">
        {error ? `加载失败: ${error}` : '正在读取代理状态...'}
      </div>
    );
  }

  return (
    <div className="flex flex-col bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold leading-none text-slate-900">
              ProxyLens
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              代理编排与路由诊断
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleOpenSidePanel}
            title="打开侧边栏实时追踪"
            className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            实时追踪
          </button>
          <button
            onClick={() => chrome.runtime.openOptionsPage()}
            title="打开完整配置工作台"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Settings className="h-3.5 w-3.5" />
            设置
          </button>
        </div>
      </header>

      <div className="space-y-2.5 p-3">
        <ControlBanner
          controlSnapshot={state.controlSnapshot}
          activeProfile={activeProfile}
          compact
        />

        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}

        {/* Current Tab Diagnosis Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                当前标签页诊断
              </div>
              <div className="truncate text-xs font-semibold text-slate-900">
                {isInspectableUrl
                  ? expectedDecision?.host
                  : '浏览器内部页面 / 非网络页'}
              </div>
            </div>
            {tabDiagnosis.mainTrace && (
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                  CONSISTENCY_LABELS[tabDiagnosis.mainTrace.actual.consistency]
                    .className
                }`}
              >
                {
                  CONSISTENCY_LABELS[tabDiagnosis.mainTrace.actual.consistency]
                    .text
                }
              </span>
            )}
          </div>

          {isInspectableUrl && expectedDecision && (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 text-[11px]">
                <div>
                  <div className="text-[10px] text-slate-400">预期路由</div>
                  <div className="mt-0.5 font-medium text-slate-800 truncate">
                    {expectedDecision.resolvedProfileName}
                  </div>
                  <div className="truncate text-[10px] text-slate-500">
                    {expectedDecision.matchedPattern
                      ? `命中: ${expectedDecision.matchedPattern}`
                      : expectedDecision.pacDirective}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">实测连接跳点</div>
                  {tabDiagnosis.mainTrace ? (
                    <>
                      <div className="mt-0.5 font-medium text-slate-800 truncate">
                        {tabDiagnosis.mainTrace.actual.label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-500">
                        {tabDiagnosis.mainTrace.ip ??
                          (tabDiagnosis.mainTrace.fromCache
                            ? '本地缓存'
                            : '未记录 IP')}
                      </div>
                    </>
                  ) : (
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      刷新页面后捕获实测 IP
                    </div>
                  )}
                </div>
              </div>

              {/* Sub-request distribution */}
              {traces.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="text-slate-400">本页 {traces.length} 请求:</span>
                  {tabDiagnosis.lanCount > 0 && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                      局域网代理 {tabDiagnosis.lanCount}
                    </span>
                  )}
                  {tabDiagnosis.companyCount > 0 && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                      公司代理 {tabDiagnosis.companyCount}
                    </span>
                  )}
                  {tabDiagnosis.directCount > 0 && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                      直连 {tabDiagnosis.directCount}
                    </span>
                  )}
                  {tabDiagnosis.mismatchCount > 0 && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">
                      冲突 {tabDiagnosis.mismatchCount}
                    </span>
                  )}
                  {tabDiagnosis.failCount > 0 && (
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-medium text-rose-800">
                      失败 {tabDiagnosis.failCount}
                    </span>
                  )}
                </div>
              )}

              {/* Quick domain override bar */}
              <div className="border-t border-slate-100 pt-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-700">
                    将当前域名改道至：
                  </span>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px]">
                    <button
                      onClick={() => setOverrideScope('session')}
                      className={`rounded px-1.5 py-0.5 ${
                        overrideScope === 'session'
                          ? 'bg-white font-semibold text-indigo-700 shadow-2xs'
                          : 'text-slate-500'
                      }`}
                    >
                      本次会话
                    </button>
                    <button
                      onClick={() => setOverrideScope('permanent')}
                      className={`rounded px-1.5 py-0.5 ${
                        overrideScope === 'permanent'
                          ? 'bg-white font-semibold text-indigo-700 shadow-2xs'
                          : 'text-slate-500'
                      }`}
                    >
                      永久规则
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={overrideTarget}
                    onChange={(e) => setOverrideTarget(e.target.value)}
                    className="flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs focus:border-indigo-400 focus:outline-none"
                  >
                    {selectableOverrideTargets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleApplyDomainOverride}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    应用
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                <label className="flex items-center gap-1.5 text-[10px] text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reloadAfter}
                    onChange={(e) => setReloadAfter(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  应用后自动刷新当前页面
                </label>
              </div>
            </>
          )}
        </section>

        {/* Failure Alert Bar */}
        {tabDiagnosis.failedHosts.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
              检测到本页存在异常请求
            </div>
            <div className="mt-1 space-y-1">
              {tabDiagnosis.failedHosts.map(([host, err]) => (
                <div
                  key={host}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate font-mono text-[10px]">
                    {host} ({err})
                  </span>
                  <button
                    onClick={handleOpenSidePanel}
                    className="shrink-0 font-medium text-rose-700 underline"
                  >
                    排查
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Session Overrides */}
        {state.sessionOverrides.length > 0 && (
          <section className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-amber-900">
                临时会话覆盖 ({state.sessionOverrides.length})
              </span>
              <button
                onClick={() => sendRpc({ type: 'CLEAR_SESSION_OVERRIDES' })}
                className="inline-flex items-center gap-0.5 text-[10px] text-amber-800 hover:underline"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {state.sessionOverrides.map((ov) => {
                const target = state.config.profiles.find(
                  (p) => p.id === ov.targetProfileId,
                );
                return (
                  <span
                    key={ov.id}
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px]"
                  >
                    <span>
                      {ov.host} → {target?.name ?? ov.targetProfileId}
                    </span>
                    <button
                      onClick={() =>
                        sendRpc({ type: 'REMOVE_SESSION_OVERRIDE', id: ov.id })
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                );
              })}
            </div>
          </section>
        )}

        {/* Profile Switcher */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-semibold text-slate-600">
              全局代理模式切换
            </span>
            {tabId !== null && (
              <button
                onClick={() => chrome.tabs.reload(tabId)}
                className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-indigo-600"
              >
                <RefreshCw className="h-3 w-3" />
                刷新本页
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {state.config.profiles.map((profile) => {
              const isActive = profile.id === state.config.activeProfileId;
              return (
                <button
                  key={profile.id}
                  disabled={busy}
                  onClick={() => handleSelectProfile(profile.id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-all ${
                    isActive
                      ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        COLOR_DOT_CLASSES[profile.color]
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {profile.name}
                        </span>
                        <span
                          className={`rounded border px-1 py-0 text-[9px] font-mono font-semibold ${
                            COLOR_BADGE_CLASSES[profile.color]
                          }`}
                        >
                          {profile.badgeText}
                        </span>
                      </div>
                      <div className="truncate text-[10px] text-slate-500">
                        {describeProfileSubtitle(profile)}
                      </div>
                    </div>
                  </div>
                  {isActive ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
                  ) : (
                    <Check className="h-4 w-4 shrink-0 text-transparent" />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
