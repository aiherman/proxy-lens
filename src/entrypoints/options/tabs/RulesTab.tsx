import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  FileUp,
  Plus,
  Trash2,
} from 'lucide-react';
import { parseSwitchyRules } from '@/core/import-export';
import { detectRuleConflicts } from '@/core/matcher';
import type {
  AppConfig,
  AutoSwitchProfile,
  RuleMatchType,
  SwitchRule,
} from '@/core/types';
import { sendRpc } from '@/shared/rpc-client';
import { MATCH_TYPE_LABELS } from '@/shared/theme';

interface RulesTabProps {
  config: AppConfig;
  onUpdated: (msg: string) => void;
}

export function RulesTab({ config, onUpdated }: RulesTabProps) {
  const autoProfiles = config.profiles.filter(
    (p): p is AutoSwitchProfile => p.type === 'auto_switch',
  );
  const [selectedAutoId, setSelectedAutoId] = useState<string>(
    autoProfiles[0]?.id ?? '',
  );
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importTargetId, setImportTargetId] = useState(
    config.profiles.find((p) => p.type === 'fixed_servers')?.id ?? 'direct',
  );

  const activeAuto =
    autoProfiles.find((p) => p.id === selectedAutoId) ?? autoProfiles[0];

  const targetOptions = config.profiles.filter((p) => p.type !== 'auto_switch');

  const conflicts = useMemo(() => {
    if (!activeAuto) return [];
    return detectRuleConflicts(activeAuto.rules);
  }, [activeAuto]);

  const conflictMap = useMemo(() => {
    const map = new Map<string, typeof conflicts>();
    for (const c of conflicts) {
      const list = map.get(c.ruleId) ?? [];
      list.push(c);
      map.set(c.ruleId, list);
    }
    return map;
  }, [conflicts]);

  if (!activeAuto) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
        当前没有任何智能分流配置，请先在「代理配置」中新建一个智能分流配置。
      </div>
    );
  }

  const saveAutoProfile = async (updated: AutoSwitchProfile, msg: string) => {
    const next: AppConfig = {
      ...config,
      profiles: config.profiles.map((p) =>
        p.id === updated.id ? updated : p,
      ),
    };
    await sendRpc({ type: 'UPDATE_CONFIG', config: next });
    onUpdated(msg);
  };

  const handleAddRule = async () => {
    const firstFixed =
      config.profiles.find((p) => p.type === 'fixed_servers')?.id ?? 'direct';
    const newRule: SwitchRule = {
      id: `rule-${Date.now()}`,
      enabled: true,
      matchType: 'domain_suffix',
      pattern: 'example.com',
      targetProfileId: firstFixed,
      note: '',
    };
    await saveAutoProfile(
      { ...activeAuto, rules: [newRule, ...activeAuto.rules] },
      '已新增一条分流规则',
    );
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= activeAuto.rules.length) return;
    const copy = [...activeAuto.rules];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, item);
    await saveAutoProfile({ ...activeAuto, rules: copy }, '已调整规则优先级');
  };

  const handleImportRules = async () => {
    const parsed = parseSwitchyRules(importText, importTargetId);
    if (parsed.length === 0) {
      onUpdated('未解析出有效规则行');
      return;
    }
    await saveAutoProfile(
      { ...activeAuto, rules: [...parsed, ...activeAuto.rules] },
      `成功导入 ${parsed.length} 条规则`,
    );
    setImportOpen(false);
    setImportText('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              编辑分流配置
            </label>
            <select
              value={activeAuto.id}
              onChange={(e) => setSelectedAutoId(e.target.value)}
              className="rounded border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
            >
              {autoProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              默认兜底策略（未命中任何规则时）
            </label>
            <select
              value={activeAuto.defaultProfileId}
              onChange={(e) =>
                saveAutoProfile(
                  { ...activeAuto, defaultProfileId: e.target.value },
                  '已更新默认兜底策略',
                )
              }
              className="rounded border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              {targetOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileUp className="h-3.5 w-3.5" />
            批量导入 (Switchy/AutoProxy)
          </button>
          <button
            onClick={handleAddRule}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            添加规则
          </button>
        </div>
      </div>

      {activeAuto.defaultProfileId === 'system' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          注意：默认兜底策略当前为「跟随系统」。在 Chromium PAC 机制下，脚本内无法调用操作系统默认代理，未命中规则的流量会退化为直连。如需委托公司代理，请先在「代理配置」中录入公司固定代理或公司 PAC，然后将其选为兜底策略。
        </div>
      )}

      {importOpen && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3 text-xs">
          <div className="font-semibold text-slate-900">
            批量导入 SwitchyOmega / AutoProxy 规则
          </div>
          <p className="text-[11px] text-slate-500">
            支持 <code>||domain.com</code>、<code>*.domain.com</code>、
            <code>|https://...</code>、<code>/regex/</code>、CIDR 或纯域名（每行一条）。
          </p>
          <div className="flex items-center gap-2">
            <span>导入后路由至：</span>
            <select
              value={importTargetId}
              onChange={(e) => setImportTargetId(e.target.value)}
              className="rounded border border-slate-200 bg-white px-2 py-1"
            >
              {targetOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={5}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="||github.com&#10;*.corp.local&#10;10.0.0.0/8"
            className="w-full rounded border border-slate-200 bg-white p-2 font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setImportOpen(false)}
              className="rounded border border-slate-200 bg-white px-3 py-1"
            >
              取消
            </button>
            <button
              onClick={handleImportRules}
              className="rounded bg-indigo-600 px-3 py-1 font-medium text-white"
            >
              确认导入
            </button>
          </div>
        </div>
      )}

      {/* Rules List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
            <tr>
              <th className="px-3 py-2 w-10">#</th>
              <th className="px-2 py-2 w-14">启用</th>
              <th className="px-2 py-2 w-32">匹配类型</th>
              <th className="px-2 py-2">匹配模式</th>
              <th className="px-2 py-2 w-40">目标代理</th>
              <th className="px-2 py-2 w-36">备注</th>
              <th className="px-3 py-2 w-28 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {activeAuto.rules.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-slate-400"
                >
                  暂无分流规则，所有请求将直接走默认兜底策略。
                </td>
              </tr>
            ) : (
              activeAuto.rules.map((rule, index) => {
                const ruleConflicts = conflictMap.get(rule.id) ?? [];
                return (
                  <tr
                    key={rule.id}
                    className={
                      !rule.enabled
                        ? 'bg-slate-50/70 opacity-60'
                        : ruleConflicts.length > 0
                          ? 'bg-amber-50/40'
                          : ''
                    }
                  >
                    <td className="px-3 py-2 font-mono text-slate-400">
                      {index + 1}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) => {
                          const rules = activeAuto.rules.map((r) =>
                            r.id === rule.id
                              ? { ...r, enabled: e.target.checked }
                              : r,
                          );
                          void saveAutoProfile(
                            { ...activeAuto, rules },
                            '已更新规则状态',
                          );
                        }}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={rule.matchType}
                        onChange={(e) => {
                          const rules = activeAuto.rules.map((r) =>
                            r.id === rule.id
                              ? {
                                  ...r,
                                  matchType: e.target.value as RuleMatchType,
                                }
                              : r,
                          );
                          void saveAutoProfile(
                            { ...activeAuto, rules },
                            '已更新规则类型',
                          );
                        }}
                        className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                      >
                        {Object.entries(MATCH_TYPE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={rule.pattern}
                        onChange={(e) => {
                          const rules = activeAuto.rules.map((r) =>
                            r.id === rule.id
                              ? { ...r, pattern: e.target.value }
                              : r,
                          );
                          void saveAutoProfile(
                            { ...activeAuto, rules },
                            '已更新规则模式',
                          );
                        }}
                        className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                      />
                      {ruleConflicts.map((c, idx) => (
                        <div
                          key={idx}
                          className={`mt-1 flex items-center gap-1 text-[11px] ${
                            c.severity === 'error'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>{c.message}</span>
                        </div>
                      ))}
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={rule.targetProfileId}
                        onChange={(e) => {
                          const rules = activeAuto.rules.map((r) =>
                            r.id === rule.id
                              ? { ...r, targetProfileId: e.target.value }
                              : r,
                          );
                          void saveAutoProfile(
                            { ...activeAuto, rules },
                            '已更新规则目标',
                          );
                        }}
                        className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                      >
                        {targetOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={rule.note ?? ''}
                        onChange={(e) => {
                          const rules = activeAuto.rules.map((r) =>
                            r.id === rule.id
                              ? { ...r, note: e.target.value }
                              : r,
                          );
                          void saveAutoProfile(
                            { ...activeAuto, rules },
                            '已更新备注',
                          );
                        }}
                        placeholder="备注"
                        className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => handleMove(index, -1)}
                          disabled={index === 0}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleMove(index, 1)}
                          disabled={index === activeAuto.rules.length - 1}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            const rules = activeAuto.rules.filter(
                              (r) => r.id !== rule.id,
                            );
                            void saveAutoProfile(
                              { ...activeAuto, rules },
                              '已删除规则',
                            );
                          }}
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
