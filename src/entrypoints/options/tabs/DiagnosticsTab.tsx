import { useState } from 'react';
import { Download, Radio, Upload } from 'lucide-react';
import { exportConfigJson, importConfigJson } from '@/core/import-export';
import type { ProbeResult } from '@/core/types';
import type { ExtensionStateSnapshot } from '@/shared/rpc';
import { sendRpc } from '@/shared/rpc-client';

interface DiagnosticsTabProps {
  state: ExtensionStateSnapshot;
  onUpdated: (msg: string) => void;
}

export function DiagnosticsTab({ state, onUpdated }: DiagnosticsTabProps) {
  const [exitIpUrl, setExitIpUrl] = useState(state.config.probeConfig.exitIpUrl);
  const [intranetUrl, setIntranetUrl] = useState(
    state.config.probeConfig.intranetProbeUrl ?? '',
  );
  const [timeoutMs, setTimeoutMs] = useState(state.config.probeConfig.timeoutMs);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  const handleSaveProbeConfig = async () => {
    await sendRpc({
      type: 'UPDATE_CONFIG',
      config: {
        ...state.config,
        probeConfig: {
          exitIpUrl: exitIpUrl.trim(),
          intranetProbeUrl: intranetUrl.trim(),
          timeoutMs: Number(timeoutMs) || 5000,
        },
      },
    });
    onUpdated('已保存探测设置');
  };

  const handleRunProbe = async () => {
    setProbing(true);
    try {
      const res = await sendRpc({ type: 'RUN_EXIT_PROBE' });
      setProbeResult(res);
    } finally {
      setProbing(false);
    }
  };

  const handleExport = () => {
    const json = exportConfigJson(state.config);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `proxylens-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    const text = await file.text();
    const parsed = importConfigJson(text);
    if (!parsed.ok) {
      onUpdated(`导入失败: ${parsed.error}`);
      return;
    }
    await sendRpc({ type: 'UPDATE_CONFIG', config: parsed.config });
    onUpdated('已导入配置并立即生效！');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Exit Probe Settings */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              L4 按需出口连通性探测配置
            </h3>
            <p className="text-[11px] text-slate-500">
              仅在您手动点击「运行探测」时发起请求，后台绝不静默外联。
            </p>
          </div>
          <button
            onClick={handleRunProbe}
            disabled={probing}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700"
          >
            <Radio className="h-3.5 w-3.5" />
            {probing ? '探测中...' : '立即运行探测'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              公网出口 IP 检测地址
            </label>
            <input
              value={exitIpUrl}
              onChange={(e) => setExitIpUrl(e.target.value)}
              className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              公司内网健康检查 URL（可选）
            </label>
            <input
              value={intranetUrl}
              onChange={(e) => setIntranetUrl(e.target.value)}
              placeholder="https://intranet.corp.local/healthz"
              className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              超时时间 (ms)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
              />
              <button
                onClick={handleSaveProbeConfig}
                className="shrink-0 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium hover:bg-slate-100"
              >
                保存
              </button>
            </div>
          </div>
        </div>

        {probeResult && (
          <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 p-3 space-y-1">
            {probeResult.exitIp && (
              <div>
                公网出口 IP：
                {probeResult.exitIp.ok ? (
                  <strong className="font-mono text-emerald-700">
                    {probeResult.exitIp.ip} ({probeResult.exitIp.latencyMs}ms)
                  </strong>
                ) : (
                  <strong className="text-rose-700">
                    失败 ({probeResult.exitIp.error})
                  </strong>
                )}
              </div>
            )}
            {probeResult.intranet && (
              <div>
                内网地址：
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
              </div>
            )}
          </div>
        )}
      </div>

      {/* Backup & Restore */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          配置备份与迁移（自动脱敏代理密码）
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-indigo-600" />
            导出 JSON 配置备份
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5 text-emerald-600" />
            从 JSON 文件恢复
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
              }}
            />
          </label>
        </div>
      </div>

      {/* Raw Control Snapshot & Error Logs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-slate-900">
            chrome.proxy.settings 原始状态
          </h3>
          <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-emerald-300">
            {JSON.stringify(state.controlSnapshot, null, 2)}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-slate-900">
            近期代理错误日志 ({state.proxyErrors.length})
          </h3>
          {state.proxyErrors.length === 0 ? (
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-6 text-center text-slate-400">
              暂无 chrome.proxy.onProxyError 事件。
            </div>
          ) : (
            <div className="max-h-72 overflow-auto space-y-1.5">
              {state.proxyErrors.map((err) => (
                <div
                  key={err.id}
                  className="rounded border border-rose-200 bg-rose-50 p-2 text-rose-900"
                >
                  <div className="flex justify-between font-mono font-semibold">
                    <span>{err.error}</span>
                    <span className="text-[10px] opacity-70">
                      {new Date(err.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px]">{err.details}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
