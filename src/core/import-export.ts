import { DIRECT_PROFILE, SYSTEM_PROFILE, createDefaultConfig } from './defaults';
import type { AppConfig, ProxyProfile, SwitchRule } from './types';

export interface ExportEnvelopeV1 {
  schema: 'proxylens-config-v1';
  exportedAt: string;
  config: AppConfig;
}

export function exportConfigJson(config: AppConfig): string {
  const envelope: ExportEnvelopeV1 = {
    schema: 'proxylens-config-v1',
    exportedAt: new Date().toISOString(),
    config,
  };
  return JSON.stringify(envelope, null, 2);
}

export function importConfigJson(
  raw: string,
): { ok: true; config: AppConfig } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'JSON 解析失败，请检查文件内容格式。' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '配置根节点必须为对象。' };
  }

  const obj = parsed as Record<string, unknown>;
  const rawConfig =
    obj.schema === 'proxylens-config-v1' && obj.config && typeof obj.config === 'object'
      ? (obj.config as Record<string, unknown>)
      : obj;

  if (!Array.isArray(rawConfig.profiles)) {
    return { ok: false, error: '配置缺少 profiles 数组。' };
  }

  const defaults = createDefaultConfig();
  const profiles: ProxyProfile[] = [];
  const seenIds = new Set<string>();

  for (const item of rawConfig.profiles) {
    if (!item || typeof item !== 'object') continue;
    const p = item as ProxyProfile;
    if (!p.id || !p.type || seenIds.has(p.id)) continue;
    seenIds.add(p.id);
    profiles.push(p);
  }

  if (!seenIds.has('system')) {
    profiles.unshift({ ...SYSTEM_PROFILE });
    seenIds.add('system');
  }
  if (!seenIds.has('direct')) {
    profiles.splice(1, 0, { ...DIRECT_PROFILE });
    seenIds.add('direct');
  }

  const activeProfileId =
    typeof rawConfig.activeProfileId === 'string' &&
    seenIds.has(rawConfig.activeProfileId)
      ? rawConfig.activeProfileId
      : 'system';

  const config: AppConfig = {
    version:
      typeof rawConfig.version === 'number'
        ? rawConfig.version
        : defaults.version,
    activeProfileId,
    profiles,
    knownGateways: Array.isArray(rawConfig.knownGateways)
      ? rawConfig.knownGateways
      : [],
    probeConfig:
      rawConfig.probeConfig && typeof rawConfig.probeConfig === 'object'
        ? {
            ...defaults.probeConfig,
            ...(rawConfig.probeConfig as Record<string, unknown>),
          }
        : defaults.probeConfig,
    onboardingCompleted: Boolean(rawConfig.onboardingCompleted),
  };

  return { ok: true, config };
}

export function parseSwitchyRules(
  text: string,
  targetProfileId: string,
): SwitchRule[] {
  const lines = text.split(/\r?\n/);
  const rules: SwitchRule[] = [];
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('!') || line.startsWith('[') || line.startsWith('#')) {
      continue;
    }
    // Ignore exception lines @@ for now or skip cleanly
    if (line.startsWith('@@')) continue;

    idx++;
    const id = `imported-${Date.now()}-${idx}`;

    if (line.startsWith('/') && line.endsWith('/') && line.length > 2) {
      rules.push({
        id,
        enabled: true,
        matchType: 'regex',
        pattern: line.slice(1, -1),
        targetProfileId,
        note: '规则导入',
      });
      continue;
    }

    if (line.startsWith('||')) {
      const domain = line.slice(2).split('/')[0].trim();
      if (domain) {
        rules.push({
          id,
          enabled: true,
          matchType: 'domain_suffix',
          pattern: domain,
          targetProfileId,
          note: 'AutoProxy 导入',
        });
      }
      continue;
    }

    if (line.startsWith('|http://') || line.startsWith('|https://')) {
      rules.push({
        id,
        enabled: true,
        matchType: 'url_prefix',
        pattern: line.slice(1),
        targetProfileId,
        note: 'AutoProxy 导入',
      });
      continue;
    }

    if (line.startsWith('http://') || line.startsWith('https://')) {
      rules.push({
        id,
        enabled: true,
        matchType: 'url_prefix',
        pattern: line,
        targetProfileId,
        note: '规则导入',
      });
      continue;
    }

    if (line.includes('*') || line.includes('?')) {
      rules.push({
        id,
        enabled: true,
        matchType: 'wildcard',
        pattern: line,
        targetProfileId,
        note: '通配符导入',
      });
      continue;
    }

    if (/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(line)) {
      rules.push({
        id,
        enabled: true,
        matchType: 'cidr',
        pattern: line,
        targetProfileId,
        note: 'CIDR 导入',
      });
      continue;
    }

    rules.push({
      id,
      enabled: true,
      matchType: 'domain_suffix',
      pattern: line.replace(/^\.+/, ''),
      targetProfileId,
      note: '规则导入',
    });
  }

  return rules;
}
