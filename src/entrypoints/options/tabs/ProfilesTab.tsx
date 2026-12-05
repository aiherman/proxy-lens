import { useState } from 'react';
import { KeyRound, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import type {
  AppConfig,
  AutoSwitchProfile,
  FixedServerProfile,
  PacScriptProfile,
  ProfileColor,
  ProxyProfile,
  ProxyScheme,
} from '@/core/types';
import { sendRpc } from '@/shared/rpc-client';
import {
  COLOR_BADGE_CLASSES,
  COLOR_OPTIONS,
  describeProfileSubtitle,
} from '@/shared/theme';

interface ProfilesTabProps {
  config: AppConfig;
  credentialProfileIds: string[];
  onUpdated: (msg: string) => void;
}

export function ProfilesTab({
  config,
  credentialProfileIds,
  onUpdated,
}: ProfilesTabProps) {
  const [selectedId, setSelectedId] = useState<string>(
    config.profiles.find((p) => p.type === 'fixed_servers')?.id ??
      config.profiles[0].id,
  );
  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [fetchingPac, setFetchingPac] = useState(false);

  const selected =
    config.profiles.find((p) => p.id === selectedId) ?? config.profiles[0];

  const updateProfile = async (updated: ProxyProfile) => {
    const next: AppConfig = {
      ...config,
      profiles: config.profiles.map((p) =>
        p.id === updated.id ? updated : p,
      ),
    };
    await sendRpc({ type: 'UPDATE_CONFIG', config: next });
    onUpdated(`已保存配置「${updated.name}」`);
  };

  const handleCreateProfile = async (
    type: 'fixed_servers' | 'pac_script' | 'auto_switch',
  ) => {
    const id = `${type}-${Date.now()}`;
    let created: ProxyProfile;
    if (type === 'fixed_servers') {
      created = {
        id,
        type: 'fixed_servers',
        name: '新建固定代理',
        badgeText: 'PXY',
        color: 'blue',
        category: 'company',
        singleProxy: { scheme: 'http', host: '127.0.0.1', port: 8080 },
        bypassList: ['localhost', '127.0.0.1', '<local>'],
        fallbackProfileId: null,
        requiresAuth: false,
      } satisfies FixedServerProfile;
    } else if (type === 'pac_script') {
      created = {
        id,
        type: 'pac_script',
        name: '新建 PAC 配置',
        badgeText: 'PAC',
        color: 'blue',
        category: 'company',
        pacUrl: '',
        pacScript: 'function FindProxyForURL(url, host) {\n  return "DIRECT";\n}\n',
      } satisfies PacScriptProfile;
    } else {
      created = {
        id,
        type: 'auto_switch',
        name: '新建智能分流',
        badgeText: 'AUTO',
        color: 'indigo',
        defaultProfileId: 'direct',
        rules: [],
      } satisfies AutoSwitchProfile;
    }

    const next: AppConfig = {
      ...config,
      profiles: [...config.profiles, created],
    };
    await sendRpc({ type: 'UPDATE_CONFIG', config: next });
    setSelectedId(id);
    onUpdated(`已创建「${created.name}」`);
  };

  const handleDeleteProfile = async (id: string) => {
    const nextProfiles = config.profiles.filter((p) => p.id !== id);
    const nextActive =
      config.activeProfileId === id ? 'system' : config.activeProfileId;
    await sendRpc({
      type: 'UPDATE_CONFIG',
      config: { ...config, activeProfileId: nextActive, profiles: nextProfiles },
    });
    setSelectedId('system');
    onUpdated('已删除配置');
  };

  const handleSaveCredentials = async () => {
    if (!selected || selected.type !== 'fixed_servers') return;
    await sendRpc({
      type: 'SET_CREDENTIALS',
      profileId: selected.id,
      credentials: { username: authUser, password: authPass },
    });
    setAuthPass('');
    onUpdated('已更新本地代理认证凭据（不会写入导出 JSON）');
  };

  const handleFetchPac = async (profile: PacScriptProfile) => {
    if (!profile.pacUrl?.trim()) return;
    setFetchingPac(true);
    try {
      const res = await sendRpc({
        type: 'FETCH_REMOTE_PAC',
        url: profile.pacUrl.trim(),
      });
      await updateProfile({
        ...profile,
        pacScript: res.script,
        lastFetchedAt: res.fetchedAt,
      });
    } catch (err) {
      onUpdated(
        `拉取 PAC 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setFetchingPac(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left List */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => handleCreateProfile('fixed_servers')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-emerald-600" />
            固定代理
          </button>
          <button
            onClick={() => handleCreateProfile('pac_script')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-blue-600" />
            PAC 脚本
          </button>
          <button
            onClick={() => handleCreateProfile('auto_switch')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-indigo-600" />
            智能分流
          </button>
        </div>

        <div className="space-y-1.5">
          {config.profiles.map((p) => {
            const isSelected = p.id === selected.id;
            const isActive = p.id === config.activeProfileId;
            return (
              <button
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-900">
                    {p.name}
                  </span>
                  <div className="flex items-center gap-1">
                    {isActive && (
                      <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        当前启用
                      </span>
                    )}
                    <span
                      className={`rounded border px-1 py-0 text-[10px] font-mono font-semibold ${
                        COLOR_BADGE_CLASSES[p.color]
                      }`}
                    >
                      {p.badgeText}
                    </span>
                  </div>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-500">
                  {describeProfileSubtitle(p)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Editor */}
      <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {selected.name}
            </h3>
            <p className="text-xs text-slate-500">
              ID: <code className="font-mono">{selected.id}</code> · 类型：
              {selected.type}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {config.activeProfileId !== selected.id && (
              <button
                onClick={() =>
                  sendRpc({ type: 'SET_ACTIVE_PROFILE', profileId: selected.id })
                }
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                立即启用此配置
              </button>
            )}
            {!('builtin' in selected && selected.builtin) && (
              <button
                onClick={() => handleDeleteProfile(selected.id)}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </button>
            )}
          </div>
        </div>

        {selected.type === 'system' || selected.type === 'direct' ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Shield className="h-4 w-4 text-indigo-600" />
              系统内置基础模式
            </div>
            <p>{describeProfileSubtitle(selected)}</p>
          </div>
        ) : (
          <ProfileEditorForm
            key={selected.id}
            profile={selected}
            allProfiles={config.profiles}
            hasCredentials={credentialProfileIds.includes(selected.id)}
            authUser={authUser}
            authPass={authPass}
            setAuthUser={setAuthUser}
            setAuthPass={setAuthPass}
            onSaveCredentials={handleSaveCredentials}
            onDeleteCredentials={async () => {
              await sendRpc({
                type: 'DELETE_CREDENTIALS',
                profileId: selected.id,
              });
              onUpdated('已清除本地代理凭据');
            }}
            onFetchPac={handleFetchPac}
            fetchingPac={fetchingPac}
            onSave={updateProfile}
          />
        )}
      </div>
    </div>
  );
}

interface EditorProps {
  profile: Exclude<ProxyProfile, { builtin: true }>;
  allProfiles: ProxyProfile[];
  hasCredentials: boolean;
  authUser: string;
  authPass: string;
  setAuthUser: (v: string) => void;
  setAuthPass: (v: string) => void;
  onSaveCredentials: () => Promise<void>;
  onDeleteCredentials: () => Promise<void>;
  onFetchPac: (p: PacScriptProfile) => Promise<void>;
  fetchingPac: boolean;
  onSave: (p: ProxyProfile) => Promise<void>;
}

function ProfileEditorForm({
  profile,
  allProfiles,
  hasCredentials,
  authUser,
  authPass,
  setAuthUser,
  setAuthPass,
  onSaveCredentials,
  onDeleteCredentials,
  onFetchPac,
  fetchingPac,
  onSave,
}: EditorProps) {
  const [draft, setDraft] = useState(profile);

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            配置名称
          </label>
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="w-full rounded border border-slate-200 px-2.5 py-1.5"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Badge 短标签 (≤4字符)
          </label>
          <input
            maxLength={4}
            value={draft.badgeText}
            onChange={(e) =>
              setDraft({ ...draft, badgeText: e.target.value.toUpperCase() })
            }
            className="w-full rounded border border-slate-200 px-2.5 py-1.5 font-mono"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            识别颜色
          </label>
          <select
            value={draft.color}
            onChange={(e) =>
              setDraft({ ...draft, color: e.target.value as ProfileColor })
            }
            className="w-full rounded border border-slate-200 px-2.5 py-1.5"
          >
            {COLOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {draft.type === 'fixed_servers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                代理分类
              </label>
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    category: e.target.value as FixedServerProfile['category'],
                  })
                }
                className="w-full rounded border border-slate-200 px-2 py-1.5"
              >
                <option value="lan">局域网代理</option>
                <option value="company">公司代理</option>
                <option value="local">本机代理</option>
                <option value="custom">自定义</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                协议
              </label>
              <select
                value={draft.singleProxy.scheme}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    singleProxy: {
                      ...draft.singleProxy,
                      scheme: e.target.value as ProxyScheme,
                    },
                  })
                }
                className="w-full rounded border border-slate-200 px-2 py-1.5"
              >
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
                <option value="socks5">SOCKS5</option>
                <option value="socks4">SOCKS4</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                主机 / IP
              </label>
              <input
                value={draft.singleProxy.host}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    singleProxy: { ...draft.singleProxy, host: e.target.value },
                  })
                }
                className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                端口
              </label>
              <input
                type="number"
                value={draft.singleProxy.port}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    singleProxy: {
                      ...draft.singleProxy,
                      port: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              故障回退代理（Fallback）：当此代理不可达时
            </label>
            <select
              value={draft.fallbackProfileId ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  fallbackProfileId: e.target.value || null,
                })
              }
              className="w-full rounded border border-slate-200 px-2.5 py-1.5"
            >
              <option value="">严格不回退（失败直接报错，避免误直连）</option>
              <option value="direct">回退到：直接连接 (DIRECT)</option>
              {allProfiles
                .filter(
                  (p) => p.type === 'fixed_servers' && p.id !== draft.id,
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    回退到：{p.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              绕过列表 Bypass List（每行一条，支持 &lt;local&gt;、*.corp.local、CIDR）
            </label>
            <textarea
              rows={4}
              value={draft.bypassList.join('\n')}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  bypassList: e.target.value
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full rounded border border-slate-200 p-2 font-mono text-xs"
            />
          </div>

          {/* Credentials Box */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(draft.requiresAuth)}
                onChange={(e) =>
                  setDraft({ ...draft, requiresAuth: e.target.checked })
                }
              />
              <KeyRound className="h-3.5 w-3.5 text-amber-600" />
              此代理需要账号密码认证（HTTP 407 自动应答）
            </label>

            {draft.requiresAuth && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] text-slate-500">
                  状态：{hasCredentials ? '✅ 已保存本地凭据' : '尚未设置凭据'}
                  （凭据仅存本机 storage.local，导出配置时自动剔除）
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={authUser}
                    onChange={(e) => setAuthUser(e.target.value)}
                    placeholder="用户名"
                    className="rounded border border-slate-200 bg-white px-2 py-1"
                  />
                  <input
                    type="password"
                    value={authPass}
                    onChange={(e) => setAuthPass(e.target.value)}
                    placeholder="密码"
                    className="rounded border border-slate-200 bg-white px-2 py-1"
                  />
                  <button
                    onClick={onSaveCredentials}
                    className="rounded bg-slate-800 px-2.5 py-1 text-white hover:bg-slate-900"
                  >
                    保存凭据
                  </button>
                  {hasCredentials && (
                    <button
                      onClick={onDeleteCredentials}
                      className="rounded border border-rose-200 bg-white px-2 py-1 text-rose-700"
                    >
                      清除凭据
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {draft.type === 'pac_script' && (
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              远程 PAC URL（可选，用于拉取并缓存公司 PAC）
            </label>
            <div className="flex gap-2">
              <input
                value={draft.pacUrl ?? ''}
                onChange={(e) => setDraft({ ...draft, pacUrl: e.target.value })}
                placeholder="https://pac.company.com/proxy.pac"
                className="flex-1 rounded border border-slate-200 px-2.5 py-1.5 font-mono"
              />
              <button
                onClick={() => onFetchPac(draft)}
                disabled={fetchingPac}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium hover:bg-slate-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {fetchingPac ? '拉取中...' : '拉取刷新'}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              PAC 脚本内容
            </label>
            <textarea
              rows={10}
              value={draft.pacScript}
              onChange={(e) =>
                setDraft({ ...draft, pacScript: e.target.value })
              }
              className="w-full rounded border border-slate-200 bg-slate-900 p-3 font-mono text-xs text-emerald-300"
            />
          </div>
        </div>
      )}

      {draft.type === 'auto_switch' && (
        <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 p-3 text-indigo-900">
          请在左侧菜单切换到「分流规则编辑器」管理此配置的规则与默认兜底策略。
        </div>
      )}

      <div className="flex justify-end border-t border-slate-100 pt-3">
        <button
          onClick={() => onSave(draft)}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          保存配置更改
        </button>
      </div>
    </div>
  );
}
