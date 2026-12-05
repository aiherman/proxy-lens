import { useMemo, useState } from 'react';
import { AlertTriangle, Code2, Play } from 'lucide-react';
import { evaluateRoute } from '@/core/matcher';
import { compileAutoSwitchPac } from '@/core/pac-compiler';
import type { AppConfig, SessionOverride } from '@/core/types';
import { COLOR_BADGE_CLASSES } from '@/shared/theme';

interface SimulatorTabProps {
  config: AppConfig;
  sessionOverrides: SessionOverride[];
}

const SAMPLE_URLS = [
  'https://github.com/trending',
  'https://api.corp.local/v1/health',
  'http://192.168.1.100:8080/dashboard',
  'https://www.google.com/search?q=proxylens',
];

export function SimulatorTab({ config, sessionOverrides }: SimulatorTabProps) {
  const [urlInput, setUrlInput] = useState('https://github.com/trending');
  const [profileOverrideId, setProfileOverrideId] = useState<string>('');
  const [showPac, setShowPac] = useState(false);

  const effectiveConfig: AppConfig = useMemo(() => {
    if (!profileOverrideId) return config;
    return { ...config, activeProfileId: profileOverrideId };
  }, [config, profileOverrideId]);

  const decision = useMemo(() => {
    if (!urlInput.trim()) return null;
    return evaluateRoute(urlInput, effectiveConfig, sessionOverrides);
  }, [urlInput, effectiveConfig, sessionOverrides]);

  const compiledPac = useMemo(() => {
    const active = effectiveConfig.profiles.find(
      (p) => p.id === effectiveConfig.activeProfileId,
    );
    if (active?.type !== 'auto_switch') return null;
    return compileAutoSwitchPac(
      active,
      effectiveConfig.profiles,
      sessionOverrides,
    );
  }, [effectiveConfig, sessionOverrides]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            URL 路由模拟器
          </h3>
          <p className="text-xs text-slate-500">
            输入任意 URL，立即验证当前规则或指定配置下的预期命中结果与生成的 PAC 指令。
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[260px]">
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="输入要测试的 URL，例如 https://github.com/..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <select
            value={profileOverrideId}
            onChange={(e) => setProfileOverrideId(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
          >
            <option value="">使用当前启用配置</option>
            {config.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                模拟配置：{p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">快捷示例：</span>
          {SAMPLE_URLS.map((sample) => (
            <button
              key={sample}
              onClick={() => setUrlInput(sample)}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-slate-100"
            >
              <Play className="h-2.5 w-2.5 text-indigo-600" />
              {sample}
            </button>
          ))}
        </div>
      </div>

      {decision && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">命中目标代理：</span>
              <span
                className={`rounded border px-2 py-0.5 text-xs font-semibold ${
                  COLOR_BADGE_CLASSES[decision.resolvedProfileColor]
                }`}
              >
                {decision.resolvedProfileName}
              </span>
            </div>
            <div className="font-mono text-xs text-slate-600">
              主机: <strong>{decision.host}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-400">匹配来源</div>
              <div className="mt-1 font-semibold text-slate-800">
                {decision.matchSource}
              </div>
              {decision.matchedPattern && (
                <div className="mt-0.5 font-mono text-[11px] text-indigo-700">
                  规则 #{(decision.matchedRuleIndex ?? 0) + 1}:{' '}
                  {decision.matchedPattern}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-400">PAC 返回指令</div>
              <div className="mt-1 font-mono font-semibold text-emerald-700">
                {decision.pacDirective}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-400">预期连接代理 IP</div>
              <div className="mt-1 font-mono font-semibold text-slate-800">
                {decision.expectedProxyIps.length > 0
                  ? decision.expectedProxyIps.join(', ')
                  : '无固定代理 IP（直连 / 系统 / PAC）'}
              </div>
            </div>
          </div>

          {decision.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
              {decision.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {compiledPac && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <button
            onClick={() => setShowPac((s) => !s)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline"
          >
            <Code2 className="h-4 w-4" />
            {showPac ? '收起完整编译 PAC 脚本' : '查看完整编译 PAC 脚本'}
          </button>
          {showPac && (
            <pre className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
              {compiledPac.script}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
