import { useState } from 'react';
import { Plus, Server, Trash2 } from 'lucide-react';
import { isIpLiteral } from '@/core/ip-utils';
import type { AppConfig, KnownGateway, ProfileColor } from '@/core/types';
import { sendRpc } from '@/shared/rpc-client';
import { COLOR_BADGE_CLASSES } from '@/shared/theme';

interface GatewaysTabProps {
  config: AppConfig;
  onUpdated: (msg: string) => void;
}

export function GatewaysTab({ config, onUpdated }: GatewaysTabProps) {
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<KnownGateway['category']>('company');
  const [matchType, setMatchType] = useState<'ip' | 'cidr'>('ip');
  const [value, setValue] = useState('');

  const autoRegistered = config.profiles.filter(
    (p) => p.type === 'fixed_servers' && isIpLiteral(p.singleProxy.host),
  );

  const handleAdd = async () => {
    if (!label.trim() || !value.trim()) return;
    const colorMap: Record<KnownGateway['category'], ProfileColor> = {
      lan: 'emerald',
      company: 'blue',
      local: 'amber',
      vpn: 'violet',
      custom: 'indigo',
    };
    const gw: KnownGateway = {
      id: `gw-${Date.now()}`,
      label: label.trim(),
      category,
      matchType,
      value: value.trim(),
      color: colorMap[category],
    };
    await sendRpc({ type: 'ADD_KNOWN_GATEWAY', gateway: gw });
    setLabel('');
    setValue('');
    onUpdated(`已添加网关指纹「${gw.label}」并重新归因当前追踪记录`);
  };

  const handleDelete = async (id: string) => {
    await sendRpc({
      type: 'UPDATE_CONFIG',
      config: {
        ...config,
        knownGateways: config.knownGateways.filter((g) => g.id !== id),
      },
    });
    onUpdated('已移除网关指纹');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            已知代理网关指纹库（L3 真实跳点归因）
          </h3>
          <p className="text-xs text-slate-500">
            即使在「跟随系统（观察模式）」下，当浏览器请求连接到这里登记的代理 IP 或网段时，ProxyLens 也能直接标明「走了公司代理 / 局域网代理」。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="网关名称（如：公司上海代理）"
            className="sm:col-span-2 rounded border border-slate-200 px-2.5 py-1.5 text-xs"
          />
          <select
            value={category}
            onChange={(e) =>
              setCategory(e.target.value as KnownGateway['category'])
            }
            className="rounded border border-slate-200 px-2 py-1.5 text-xs"
          >
            <option value="company">公司代理</option>
            <option value="lan">局域网代理</option>
            <option value="local">本机代理</option>
            <option value="vpn">VPN 网关</option>
          </select>
          <select
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as 'ip' | 'cidr')}
            className="rounded border border-slate-200 px-2 py-1.5 text-xs"
          >
            <option value="ip">精确 IP</option>
            <option value="cidr">CIDR 网段</option>
          </select>
          <div className="flex gap-1.5">
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={matchType === 'ip' ? '10.10.0.1' : '10.10.0.0/16'}
              className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs"
            />
            <button
              onClick={handleAdd}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              添加
            </button>
          </div>
        </div>
      </div>

      {/* Custom Known Gateways */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">
          用户登记的代理网关 ({config.knownGateways.length})
        </div>
        {config.knownGateways.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            暂未手动登记额外网关（也可以在 Side Panel / DevTools 请求详情里直接点 IP 一键标记）。
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {config.knownGateways.map((gw) => (
              <div
                key={gw.id}
                className="flex items-center justify-between px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                      COLOR_BADGE_CLASSES[gw.color]
                    }`}
                  >
                    {gw.category}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {gw.label}
                  </span>
                  <span className="font-mono text-slate-500">{gw.value}</span>
                </div>
                <button
                  onClick={() => handleDelete(gw.id)}
                  className="rounded p-1 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auto-Registered from Fixed Profiles & Built-ins */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-700">
          <Server className="h-4 w-4 text-emerald-600" />
          自动识别指纹（来自已配置的固定代理与内置网段规则）
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {autoRegistered.map((p) =>
            p.type === 'fixed_servers' ? (
              <span
                key={p.id}
                className={`rounded border px-2 py-1 font-mono text-[11px] ${
                  COLOR_BADGE_CLASSES[p.color]
                }`}
              >
                {p.name}: {p.singleProxy.host}
              </span>
            ) : null,
          )}
          <span className="rounded border border-violet-200 bg-violet-50 px-2 py-1 font-mono text-[11px] text-violet-800">
            内置 TUN / Fake-IP: 198.18.0.0/15
          </span>
          <span className="rounded border border-amber-200 bg-amber-50 px-2 py-1 font-mono text-[11px] text-amber-800">
            内置本机回环: 127.0.0.0/8, ::1
          </span>
        </div>
      </div>
    </div>
  );
}
