import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  Download,
  ExternalLink,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  Search,
  Server,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ConsistencyStatus,
  KnownGateway,
  ProbeResult,
  ProfileColor,
  RequestTrace,
} from '@/core/types';
import type { ExtensionStateSnapshot } from '@/shared/rpc';
import { sendRpc, useTabTraces } from '@/shared/rpc-client';
import {
  COLOR_BADGE_CLASSES,
  CONSISTENCY_LABELS,
  HOP_CATEGORY_LABELS,
} from '@/shared/theme';

interface TrafficInspectorProps {
  tabId: number | null;
  state: ExtensionStateSnapshot;
  mode: 'sidepanel' | 'devtools';
  pinned?: boolean;
  onTogglePin?: () => void;
}

type FilterMode = 'all' | 'error' | 'mismatch' | 'direct' | 'proxy';

function ConsistencyIcon({ status }: { status: ConsistencyStatus }) {
  switch (status) {
    case 'matched':
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />;
    case 'mismatch':
      return <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />;
    case 'error':
      return <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />;
    case 'cached':
      return <Database className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
    case 'indeterminate':
      return <Radio className="h-3.5 w-3.5 text-blue-500 shrink-0" />;
  }
}

export function TrafficInspector({
  tabId,
  state,
  mode,
  pinned,
  onTogglePin,
}: TrafficInspectorProps) {
  const [paused, setPaused] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [devTab, setDevTab] = useState<'traces' | 'pac' | 'raw'>('traces');
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Quick gateway marking state
  const [markGatewayIp, setMarkGatewayIp] = useState<string | null>(null);
  const [markLabel, setMarkLabel] = useState('');
  const [markCategory, setMarkCategory] =
    useState<KnownGateway['category']>('company');

  const { traces } = useTabTraces(tabId, paused);

  const showToast = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(null), 2600);
  };

  const stats = useMemo(() => {
    let lan = 0;
    let company = 0;
    let direct = 0;
    let mismatch = 0;
    let error = 0;
    for (const t of traces) {
      if (t.actual.category === 'lan_proxy') lan++;
      else if (t.actual.category === 'company_proxy') company++;
      else if (
        t.actual.category === 'public_direct' ||
        t.actual.category === 'private_direct'
      ) {
        direct++;
      }
      if (t.actual.consistency === 'mismatch') mismatch++;
      if (t.actual.consistency === 'error') error++;
    }
    return { total: traces.length, lan, company, direct, mismatch, error };
  }, [traces]);

  const filteredTraces = useMemo(() => {
    const q = search.trim().toLowerCase();
    return traces
      .filter((t) => {
        if (filterMode === 'error' && t.actual.consistency !== 'error') {
          return false;
        }
        if (filterMode === 'mismatch' && t.actual.consistency !== 'mismatch') {
          return false;
        }
        if (
          filterMode === 'direct' &&
          t.actual.category !== 'public_direct' &&
          t.actual.category !== 'private_direct'
        ) {
          return false;
        }
        if (
          filterMode === 'proxy' &&
          t.actual.category !== 'lan_proxy' &&
          t.actual.category !== 'company_proxy' &&
          t.actual.category !== 'local_proxy' &&
          t.actual.category !== 'tun_fake_ip'
        ) {
          return false;
        }
        if (!q) return true;
        return (
          t.url.toLowerCase().includes(q) ||
          t.host.toLowerCase().includes(q) ||
          (t.ip ?? '').toLowerCase().includes(q) ||
          t.actual.label.toLowerCase().includes(q) ||
          t.expected.resolvedProfileName.toLowerCase().includes(q)
        );
      })
      .slice()
      .reverse();
  }, [traces, search, filterMode]);

  const selectedTrace: RequestTrace | null = useMemo(() => {
    if (!selectedId) return null;
    return traces.find((t) => t.requestId === selectedId) ?? null;
  }, [traces, selectedId]);

  const selectableProfiles = state.config.profiles.filter(
    (p) => p.type !== 'auto_switch',
  );

  const handleClear = async () => {
    if (tabId === null || tabId < 0) return;
    await sendRpc({ type: 'CLEAR_TAB_TRACES', tabId });
    setSelectedId(null);
  };

  const handleRunProbe = async () => {
    setProbing(true);
    try {
      const res = await sendRpc({ type: 'RUN_EXIT_PROBE' });
      setProbeResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '探测失败');
    } finally {
      setProbing(false);
    }
  };

  const handleSessionOverride = async (
    host: string,
    targetProfileId: string,
  ) => {
    await sendRpc({
      type: 'ADD_SESSION_OVERRIDE',
      host,
      matchType: 'domain_suffix',
      targetProfileId,
    });
    showToast(`已将 ${host} 临时改道（本次会话有效）`);
  };

  const handleQuickRule = async (host: string, targetProfileId: string) => {
    await sendRpc({
      type: 'ADD_QUICK_RULE',
      pattern: host,
      matchType: 'domain_suffix',
      targetProfileId,
      note: '从追踪详情快速添加',
      activateAutoSwitch: true,
    });
    showToast(`已将 ${host} 加入智能分流永久规则`);
  };

  const handleMarkGateway = async () => {
    if (!markGatewayIp || !markLabel.trim()) return;
    const colorMap: Record<KnownGateway['category'], ProfileColor> = {
      lan: 'emerald',
      company: 'blue',
      local: 'amber',
      vpn: 'violet',
      custom: 'indigo',
    };
    await sendRpc({
      type: 'ADD_KNOWN_GATEWAY',
      gateway: {
        id: `gw-${Date.now()}`,
        label: markLabel.trim(),
        category: markCategory,
        matchType: 'ip',
        value: markGatewayIp,
        color: colorMap[markCategory],
      },
    });
    setMarkGatewayIp(null);
    setMarkLabel('');
    showToast(`已将 ${markGatewayIp} 标记为「${markLabel.trim()}」`);
  };

  const handleExportReport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      tabId,
      controlSnapshot: state.controlSnapshot,
      activeProfileId: state.config.activeProfileId,
      traces,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `proxylens-tab-${tabId ?? 'report'}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-900">
      {actionToast && (
        <div className="mx-3 mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
          {actionToast}
        </div>
      )}

      {/* Top DevTools Mode Tabs */}
      {mode === 'devtools' && (
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setDevTab('traces')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                devTab === 'traces'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              实时请求追踪 ({traces.length})
            </button>
            <button
              onClick={() => setDevTab('pac')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                devTab === 'pac'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              编译后 PAC 预览
            </button>
            <button
              onClick={() => setDevTab('raw')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                devTab === 'raw'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              Proxy 控制态原始 JSON
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExportReport}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              导出本页诊断
            </button>
            <button
              onClick={() => chrome.runtime.openOptionsPage()}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              打开设置页
            </button>
          </div>
        </div>
      )}

      {devTab === 'pac' && mode === 'devtools' ? (
        <div className="flex-1 overflow-auto p-3">
          {state.compiledPacPreview ? (
            <div className="space-y-2">
              {state.compiledPacPreview.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <div className="font-semibold">编译警告：</div>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5">
                    {state.compiledPacPreview.warnings.map((w, i) => (
                      <li key={i}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              <pre className="overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 font-mono text-xs text-slate-100">
                {state.compiledPacPreview.script}
              </pre>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              当前激活配置未使用 PAC 脚本（例如“跟随系统”或无回退链的“固定代理”）。
            </div>
          )}
        </div>
      ) : devTab === 'raw' && mode === 'devtools' ? (
        <div className="flex-1 overflow-auto p-3 space-y-3">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs font-semibold text-slate-700 mb-2">
              chrome.proxy.settings 快照
            </div>
            <pre className="overflow-auto rounded bg-slate-900 p-3 font-mono text-xs text-emerald-300">
              {JSON.stringify(state.controlSnapshot, null, 2)}
            </pre>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs font-semibold text-slate-700 mb-2">
              近期 proxy.onProxyError 日志 ({state.proxyErrors.length})
            </div>
            {state.proxyErrors.length === 0 ? (
              <p className="text-xs text-slate-500">暂无代理错误事件。</p>
            ) : (
              <div className="space-y-1.5">
                {state.proxyErrors.slice(0, 20).map((err) => (
                  <div
                    key={err.id}
                    className="rounded border border-rose-200 bg-rose-50 p-2 text-xs text-rose-900"
                  >
                    <div className="font-mono font-semibold">{err.error}</div>
                    <div className="text-[11px] opacity-80">{err.details}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Stats & Exit Probe Bar */}
          <div className="border-b border-slate-200 bg-white px-3 py-2 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                  总计 {stats.total}
                </span>
                <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                  局域网代理 {stats.lan}
                </span>
                <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
                  公司代理 {stats.company}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                  直连 {stats.direct}
                </span>
                {stats.mismatch > 0 && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                    冲突 {stats.mismatch}
                  </span>
                )}
                {stats.error > 0 && (
                  <span className="rounded bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                    失败 {stats.error}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {onTogglePin && (
                  <button
                    onClick={onTogglePin}
                    title={pinned ? '取消锁定标签页' : '锁定当前标签页'}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                      pinned
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {pinned ? (
                      <Pin className="h-3 w-3" />
                    ) : (
                      <PinOff className="h-3 w-3" />
                    )}
                    {pinned ? '已锁定 Tab' : '跟随活动 Tab'}
                  </button>
                )}
                <button
                  onClick={handleRunProbe}
                  disabled={probing}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Radio className="h-3 w-3 text-indigo-600" />
                  {probing ? '探测中...' : '出口探测'}
                </button>
              </div>
            </div>

            {probeResult && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-indigo-100 bg-indigo-50/70 px-2.5 py-1.5 text-[11px] text-indigo-950">
                {probeResult.exitIp && (
                  <span>
                    公网出口：
                    {probeResult.exitIp.ok ? (
                      <strong className="font-mono text-emerald-700">
                        {probeResult.exitIp.ip} ({probeResult.exitIp.latencyMs}ms)
                      </strong>
                    ) : (
                      <strong className="text-rose-700">
                        失败 ({probeResult.exitIp.error})
                      </strong>
                    )}
                  </span>
                )}
                {probeResult.intranet && (
                  <span>
                    · 内网探测：
                    {probeResult.intranet.ok ? (
                      <strong className="text-emerald-700">
                        可达 HTTP {probeResult.intranet.statusCode} (
                        {probeResult.intranet.latencyMs}ms)
                      </strong>
                    ) : (
                      <strong className="text-rose-700">
                        不可达 ({probeResult.intranet.error})
                      </strong>
                    )}
                  </span>
                )}
                <button
                  onClick={() => setProbeResult(null)}
                  className="ml-auto text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Search & Filter Row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative flex-1 min-w-[140px]">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索域名、URL、IP 或代理名称..."
                  className="w-full rounded border border-slate-200 bg-slate-50 py-1 pl-7 pr-2 text-xs focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1">
                {(
                  [
                    ['all', '全部'],
                    ['error', '仅失败'],
                    ['mismatch', '冲突'],
                    ['proxy', '走代理'],
                    ['direct', '直连'],
                  ] as [FilterMode, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setFilterMode(key)}
                    className={`rounded px-2 py-1 text-[11px] font-medium ${
                      filterMode === key
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setPaused((p) => !p)}
                title={paused ? '恢复实时捕获' : '暂停实时捕获'}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
              >
                {paused ? (
                  <Play className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                onClick={handleClear}
                title="清空当前标签页记录"
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Main List + Detail Split */}
          <div
            className={`flex flex-1 min-h-0 ${
              mode === 'devtools' ? 'flex-row' : 'flex-col'
            }`}
          >
            {/* Trace List */}
            <div className="flex-1 overflow-auto divide-y divide-slate-200/80 bg-white">
              {filteredTraces.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {tabId === null
                    ? '未检测到活动标签页'
                    : '暂无匹配的网络请求记录，请刷新页面或发起请求。'}
                </div>
              ) : (
                filteredTraces.map((trace) => {
                  const isSelected = selectedTrace?.requestId === trace.requestId;
                  return (
                    <button
                      key={trace.requestId}
                      onClick={() =>
                        setSelectedId(isSelected ? null : trace.requestId)
                      }
                      className={`w-full text-left px-3 py-2 transition-colors hover:bg-slate-50 ${
                        isSelected ? 'bg-indigo-50/70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ConsistencyIcon status={trace.actual.consistency} />
                          <span
                            className={`shrink-0 rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                              trace.error
                                ? 'bg-rose-100 text-rose-700'
                                : trace.statusCode && trace.statusCode >= 400
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {trace.error
                              ? 'ERR'
                              : (trace.statusCode ?? '...')}
                          </span>
                          <span className="truncate text-xs font-medium text-slate-800">
                            {trace.host}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {trace.type}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {trace.durationMs !== undefined
                            ? `${trace.durationMs}ms`
                            : '进行中'}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-slate-400">预期:</span>
                          <span
                            className={`rounded border px-1 py-0 text-[10px] font-medium ${
                              COLOR_BADGE_CLASSES[
                                trace.expected.resolvedProfileColor
                              ]
                            }`}
                          >
                            {trace.expected.resolvedProfileName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-slate-400">实测:</span>
                          <span
                            className={`truncate rounded border px-1 py-0 text-[10px] font-medium ${
                              COLOR_BADGE_CLASSES[trace.actual.color]
                            }`}
                          >
                            {trace.actual.label}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Detail Drawer */}
            {selectedTrace && (
              <div
                className={`border-slate-200 bg-slate-50 overflow-auto p-3 text-xs space-y-3 ${
                  mode === 'devtools'
                    ? 'w-[380px] shrink-0 border-l'
                    : 'max-h-[48%] border-t'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 break-all">
                      {selectedTrace.method} {selectedTrace.url}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                      <span>类型: {selectedTrace.type}</span>
                      <span>
                        状态:{' '}
                        {selectedTrace.error ??
                          selectedTrace.statusCode ??
                          '进行中'}
                      </span>
                      {selectedTrace.ip && (
                        <span className="font-mono">IP: {selectedTrace.ip}</span>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedId(null)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Consistency Banner */}
                <div
                  className={`rounded-md border px-2.5 py-2 ${
                    CONSISTENCY_LABELS[selectedTrace.actual.consistency]
                      .className
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ConsistencyIcon
                      status={selectedTrace.actual.consistency}
                    />
                    <span>
                      {
                        CONSISTENCY_LABELS[selectedTrace.actual.consistency]
                          .text
                      }
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed">
                    {selectedTrace.actual.explanation}
                  </p>
                </div>

                {/* Expected vs Actual Details */}
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      预期决策（规则引擎）
                    </div>
                    <div className="mt-1 text-xs text-slate-800">
                      目标配置：
                      <strong>{selectedTrace.expected.resolvedProfileName}</strong>
                      （来源：{selectedTrace.expected.matchSource}
                      {selectedTrace.expected.matchedPattern
                        ? ` · 匹配 "${selectedTrace.expected.matchedPattern}"`
                        : ''}
                      ）
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600">
                      PAC 指令: {selectedTrace.expected.pacDirective}
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-2">
                    <div className="text-[11px] font-semibold text-slate-500">
                      实测网络跳点（webRequest.ip）
                    </div>
                    <div className="mt-1 text-xs text-slate-800">
                      分类：
                      <strong>
                        {HOP_CATEGORY_LABELS[selectedTrace.actual.category]}
                      </strong>
                      {selectedTrace.ip ? ` · IP: ${selectedTrace.ip}` : ''}
                    </div>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[11px] font-semibold text-slate-700">
                    针对 {selectedTrace.host} 快速改道
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectableProfiles.map((p) => (
                      <button
                        key={p.id}
                        onClick={() =>
                          handleSessionOverride(selectedTrace.host, p.id)
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] hover:bg-indigo-50 hover:border-indigo-300"
                      >
                        <Plus className="h-3 w-3" />
                        本次会话走「{p.name}」
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                    {selectableProfiles.map((p) => (
                      <button
                        key={`perm-${p.id}`}
                        onClick={() =>
                          handleQuickRule(selectedTrace.host, p.id)
                        }
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50/60 px-2 py-1 text-[11px] text-indigo-800 hover:bg-indigo-100"
                      >
                        写入永久规则 → 「{p.name}」
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mark Observed IP as Known Gateway */}
                {selectedTrace.ip && (
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    {markGatewayIp === selectedTrace.ip ? (
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-slate-700">
                          标记 IP {selectedTrace.ip} 为已知代理网关
                        </div>
                        <input
                          value={markLabel}
                          onChange={(e) => setMarkLabel(e.target.value)}
                          placeholder="例如：公司上海代理网关"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                        />
                        <div className="flex items-center gap-2">
                          <select
                            value={markCategory}
                            onChange={(e) =>
                              setMarkCategory(
                                e.target.value as KnownGateway['category'],
                              )
                            }
                            className="rounded border border-slate-200 px-2 py-1 text-xs"
                          >
                            <option value="company">公司代理</option>
                            <option value="lan">局域网代理</option>
                            <option value="local">本机代理</option>
                            <option value="vpn">VPN 网关</option>
                          </select>
                          <button
                            onClick={handleMarkGateway}
                            className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                          >
                            保存标记
                          </button>
                          <button
                            onClick={() => setMarkGatewayIp(null)}
                            className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setMarkGatewayIp(selectedTrace.ip!);
                          setMarkLabel('');
                        }}
                        className="text-[11px] font-medium text-indigo-600 hover:underline"
                      >
                        + 将实测 IP ({selectedTrace.ip}) 标记为已知代理网关指纹
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
