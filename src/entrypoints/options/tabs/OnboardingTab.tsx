import { useState } from 'react';
import { CheckCircle2, Eye, Layers, Sparkles } from 'lucide-react';
import {
  type PresetTemplateId,
  applyPresetTemplate,
} from '@/core/defaults';
import type { AppConfig, ProxyScheme } from '@/core/types';
import { sendRpc } from '@/shared/rpc-client';

interface OnboardingTabProps {
  config: AppConfig;
  onUpdated: (msg: string) => void;
}

export function OnboardingTab({ config, onUpdated }: OnboardingTabProps) {
  const [selected, setSelected] = useState<PresetTemplateId>('company_plus_lan');
  const [lanScheme, setLanScheme] = useState<ProxyScheme>('http');
  const [lanHost, setLanHost] = useState('192.168.1.10');
  const [lanPort, setLanPort] = useState(7890);
  const [lanDomains, setLanDomains] = useState(
    'github.com\ngithubusercontent.com\ngoogle.com',
  );

  const [companyMode, setCompanyMode] = useState<'system' | 'fixed' | 'pac'>(
    'fixed',
  );
  const [corpScheme, setCorpScheme] = useState<ProxyScheme>('http');
  const [corpHost, setCorpHost] = useState('10.10.0.1');
  const [corpPort, setCorpPort] = useState(8080);
  const [corpPacUrl, setCorpPacUrl] = useState('');
  const [corpPacScript, setCorpPacScript] = useState('');
  const [corpDomains, setCorpDomains] = useState('*.corp.local\n*.internal');
  const [fetchingPac, setFetchingPac] = useState(false);

  const handleFetchPac = async () => {
    if (!corpPacUrl.trim()) return;
    setFetchingPac(true);
    try {
      const res = await sendRpc({
        type: 'FETCH_REMOTE_PAC',
        url: corpPacUrl.trim(),
      });
      setCorpPacScript(res.script);
      onUpdated('已成功拉取公司 PAC 脚本内容');
    } catch (err) {
      onUpdated(
        `拉取 PAC 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setFetchingPac(false);
    }
  };

  const handleApply = async () => {
    const nextConfig = applyPresetTemplate(config, selected, {
      lanProxy: { scheme: lanScheme, host: lanHost.trim(), port: Number(lanPort) },
      lanDomains: lanDomains.split(/\r?\n/),
      companyMode,
      companyProxy:
        companyMode === 'fixed'
          ? { scheme: corpScheme, host: corpHost.trim(), port: Number(corpPort) }
          : undefined,
      companyPacUrl: corpPacUrl.trim(),
      companyPacScript: corpPacScript,
      companyDomains: corpDomains.split(/\r?\n/),
    });

    await sendRpc({ type: 'UPDATE_CONFIG', config: nextConfig });
    onUpdated('已应用向导方案并立即生效！');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900">
          快速场景引导（一键生成分流架构）
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          根据您当前机器上「公司代理」与「局域网代理」的组合方式，选择一个推荐起点。应用后仍可随时在各模块微调。
        </p>
      </div>

      {/* 3 Templates */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          {
            id: 'company_plus_lan' as PresetTemplateId,
            icon: Layers,
            title: '方案 A：默认公司代理 + 指定域名走局域网代理',
            desc: '日常办公默认走公司代理，GitHub / 研发资源等特定域名切到局域网代理。',
          },
          {
            id: 'direct_split' as PresetTemplateId,
            icon: Sparkles,
            title: '方案 B：默认直连 + 公司内网 / 局域网按需分流',
            desc: '普通网站直接访问，公司内部域名走公司代理，特定外部域名走局域网代理。',
          },
          {
            id: 'observer_only' as PresetTemplateId,
            icon: Eye,
            title: '方案 C：纯观察模式（先摸清现状）',
            desc: '不改动浏览器当前代理设置（跟随系统），仅记录代理网关指纹并观测每个请求的真实走法。',
          },
        ].map((card) => {
          const active = selected === card.id;
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              onClick={() => setSelected(card.id)}
              className={`flex flex-col rounded-xl border p-4 text-left transition-all ${
                active
                  ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon
                  className={`h-5 w-5 ${
                    active ? 'text-indigo-600' : 'text-slate-400'
                  }`}
                />
                {active && (
                  <CheckCircle2 className="h-4 w-4 text-indigo-600" />
                )}
              </div>
              <div className="mt-2.5 text-sm font-semibold text-slate-900">
                {card.title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Parameters Form */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="text-sm font-semibold text-slate-900">
            1. 局域网代理设置
          </div>
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                协议
              </label>
              <select
                value={lanScheme}
                onChange={(e) => setLanScheme(e.target.value as ProxyScheme)}
                className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
              >
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
                <option value="socks5">SOCKS5</option>
                <option value="socks4">SOCKS4</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-slate-500 mb-1">
                局域网 IP / 主机名
              </label>
              <input
                value={lanHost}
                onChange={(e) => setLanHost(e.target.value)}
                placeholder="192.168.1.10"
                className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                端口
              </label>
              <input
                type="number"
                value={lanPort}
                onChange={(e) => setLanPort(Number(e.target.value))}
                className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          {selected !== 'observer_only' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                需要走局域网代理的域名（每行一条，支持通配符 *.example.com）
              </label>
              <textarea
                rows={4}
                value={lanDomains}
                onChange={(e) => setLanDomains(e.target.value)}
                className="w-full rounded border border-slate-200 p-2 font-mono text-xs"
              />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="text-sm font-semibold text-slate-900">
            2. 公司代理形态
          </div>
          <div className="flex gap-2">
            {(
              [
                ['fixed', '固定代理地址'],
                ['pac', '公司 PAC URL / 脚本'],
                ['system', '系统默认（直连兜底）'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setCompanyMode(m)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                  companyMode === m
                    ? 'border-blue-500 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {companyMode === 'fixed' && (
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  协议
                </label>
                <select
                  value={corpScheme}
                  onChange={(e) => setCorpScheme(e.target.value as ProxyScheme)}
                  className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                >
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                  <option value="socks5">SOCKS5</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-500 mb-1">
                  公司代理地址
                </label>
                <input
                  value={corpHost}
                  onChange={(e) => setCorpHost(e.target.value)}
                  className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  端口
                </label>
                <input
                  type="number"
                  value={corpPort}
                  onChange={(e) => setCorpPort(Number(e.target.value))}
                  className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {companyMode === 'pac' && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={corpPacUrl}
                  onChange={(e) => setCorpPacUrl(e.target.value)}
                  placeholder="https://pac.corp.example/proxy.pac"
                  className="flex-1 rounded border border-slate-200 px-2 py-1.5 text-xs font-mono"
                />
                <button
                  onClick={handleFetchPac}
                  disabled={fetchingPac}
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium hover:bg-slate-100"
                >
                  {fetchingPac ? '拉取中...' : '拉取并缓存'}
                </button>
              </div>
              <textarea
                rows={3}
                value={corpPacScript}
                onChange={(e) => setCorpPacScript(e.target.value)}
                placeholder="可点击上方拉取，或直接粘贴公司 PAC 脚本（智能分流将内联调用它）"
                className="w-full rounded border border-slate-200 p-2 font-mono text-[11px]"
              />
            </div>
          )}

          {companyMode === 'system' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
              提示：由于 Chrome PAC 机制无法委托给“系统代理”，在智能分流模式下命中“系统默认”的目标将回退为直连。如果您有公司代理地址或 PAC URL，建议填入上方前两项。
            </div>
          )}

          {selected !== 'observer_only' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                公司内网域名（优先走公司代理，每行一条）
              </label>
              <textarea
                rows={3}
                value={corpDomains}
                onChange={(e) => setCorpDomains(e.target.value)}
                className="w-full rounded border border-slate-200 p-2 font-mono text-xs"
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <button
          onClick={handleApply}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          生成并应用此方案
        </button>
      </div>
    </div>
  );
}
