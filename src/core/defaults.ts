import type {
  AppConfig,
  DirectProfile,
  ProxyProfile,
  ProxyServer,
  SystemProfile,
} from './types';

export const SYSTEM_PROFILE: SystemProfile = {
  id: 'system',
  type: 'system',
  name: '跟随系统（观察模式）',
  badgeText: 'SYS',
  color: 'slate',
  builtin: true,
};

export const DIRECT_PROFILE: DirectProfile = {
  id: 'direct',
  type: 'direct',
  name: '直接连接',
  badgeText: 'DIR',
  color: 'slate',
  builtin: true,
};

export const CURRENT_CONFIG_VERSION = 1;

export function createDefaultConfig(): AppConfig {
  return {
    version: CURRENT_CONFIG_VERSION,
    activeProfileId: 'system',
    profiles: [
      { ...SYSTEM_PROFILE },
      { ...DIRECT_PROFILE },
      {
        id: 'lan-default',
        type: 'fixed_servers',
        name: '局域网代理',
        badgeText: 'LAN',
        color: 'emerald',
        category: 'lan',
        singleProxy: {
          scheme: 'http',
          host: '192.168.1.10',
          port: 7890,
        },
        bypassList: ['localhost', '127.0.0.1', '::1', '<local>'],
        fallbackProfileId: null,
        requiresAuth: false,
      },
      {
        id: 'auto-default',
        type: 'auto_switch',
        name: '智能分流',
        badgeText: 'AUTO',
        color: 'indigo',
        defaultProfileId: 'direct',
        rules: [
          {
            id: 'rule-local-cidr',
            enabled: true,
            matchType: 'cidr',
            pattern: '192.168.0.0/16',
            targetProfileId: 'direct',
            note: '局域网网段直连',
          },
          {
            id: 'rule-corp-local',
            enabled: true,
            matchType: 'wildcard',
            pattern: '*.corp.local',
            targetProfileId: 'direct',
            note: '示例内网域名',
          },
          {
            id: 'rule-github',
            enabled: true,
            matchType: 'domain_suffix',
            pattern: 'github.com',
            targetProfileId: 'lan-default',
            note: '示例：走局域网代理',
          },
        ],
      },
    ],
    knownGateways: [],
    probeConfig: {
      exitIpUrl: 'https://api.ipify.org?format=json',
      intranetProbeUrl: '',
      timeoutMs: 5000,
    },
    onboardingCompleted: false,
  };
}

export type PresetTemplateId =
  | 'company_plus_lan'
  | 'direct_split'
  | 'observer_only';

export interface PresetTemplateParams {
  lanProxy: ProxyServer;
  lanDomains: string[];
  companyMode: 'system' | 'fixed' | 'pac';
  companyProxy?: ProxyServer;
  companyPacUrl?: string;
  companyPacScript?: string;
  companyDomains: string[];
}

function parseDomainsToRules(
  domains: string[],
  targetProfileId: string,
  note: string,
  prefix: string,
) {
  return domains
    .map((d) => d.trim())
    .filter(Boolean)
    .map((domain, index) => {
      const isWildcard = domain.includes('*');
      return {
        id: `${prefix}-${index + 1}`,
        enabled: true,
        matchType: (isWildcard ? 'wildcard' : 'domain_suffix') as
          | 'wildcard'
          | 'domain_suffix',
        pattern: domain,
        targetProfileId,
        note,
      };
    });
}

export function applyPresetTemplate(
  current: AppConfig,
  templateId: PresetTemplateId,
  params: PresetTemplateParams,
): AppConfig {
  const profiles: ProxyProfile[] = [
    { ...SYSTEM_PROFILE },
    { ...DIRECT_PROFILE },
    {
      id: 'lan-default',
      type: 'fixed_servers',
      name: '局域网代理',
      badgeText: 'LAN',
      color: 'emerald',
      category: 'lan',
      singleProxy: { ...params.lanProxy },
      bypassList: ['localhost', '127.0.0.1', '::1', '<local>'],
      fallbackProfileId: null,
      requiresAuth: false,
    },
  ];

  let companyTargetId = 'system';
  if (params.companyMode === 'fixed' && params.companyProxy?.host) {
    companyTargetId = 'company-proxy';
    profiles.push({
      id: 'company-proxy',
      type: 'fixed_servers',
      name: '公司代理',
      badgeText: 'CORP',
      color: 'blue',
      category: 'company',
      singleProxy: { ...params.companyProxy },
      bypassList: ['localhost', '127.0.0.1', '::1', '<local>'],
      fallbackProfileId: null,
      requiresAuth: false,
    });
  } else if (params.companyMode === 'pac') {
    companyTargetId = 'company-pac';
    profiles.push({
      id: 'company-pac',
      type: 'pac_script',
      name: '公司 PAC',
      badgeText: 'CPAC',
      color: 'blue',
      category: 'company',
      pacUrl: params.companyPacUrl || '',
      pacScript:
        params.companyPacScript ||
        'function FindProxyForURL(url, host) {\n  return "DIRECT";\n}\n',
      lastFetchedAt: params.companyPacScript ? Date.now() : undefined,
    });
  }

  if (templateId === 'observer_only') {
    profiles.push({
      id: 'auto-default',
      type: 'auto_switch',
      name: '智能分流',
      badgeText: 'AUTO',
      color: 'indigo',
      defaultProfileId: 'direct',
      rules: parseDomainsToRules(
        params.lanDomains,
        'lan-default',
        '局域网代理规则',
        'lan',
      ),
    });

    return {
      ...current,
      activeProfileId: 'system',
      profiles,
      onboardingCompleted: true,
    };
  }

  if (templateId === 'company_plus_lan') {
    const lanRules = parseDomainsToRules(
      params.lanDomains,
      'lan-default',
      '指定域名走局域网代理',
      'lan',
    );
    const companyRules = parseDomainsToRules(
      params.companyDomains,
      companyTargetId,
      '公司内网域名',
      'corp',
    );

    profiles.push({
      id: 'auto-default',
      type: 'auto_switch',
      name: '智能分流（公司+局域网）',
      badgeText: 'AUTO',
      color: 'indigo',
      defaultProfileId: companyTargetId,
      rules: [...companyRules, ...lanRules],
    });

    return {
      ...current,
      activeProfileId: 'auto-default',
      profiles,
      onboardingCompleted: true,
    };
  }

  // direct_split
  const companyRules = parseDomainsToRules(
    params.companyDomains,
    companyTargetId,
    '公司内网域名',
    'corp',
  );
  const lanRules = parseDomainsToRules(
    params.lanDomains,
    'lan-default',
    '走局域网代理',
    'lan',
  );

  profiles.push({
    id: 'auto-default',
    type: 'auto_switch',
    name: '智能分流（直连兜底）',
    badgeText: 'AUTO',
    color: 'indigo',
    defaultProfileId: 'direct',
    rules: [...companyRules, ...lanRules],
  });

  return {
    ...current,
    activeProfileId: 'auto-default',
    profiles,
    onboardingCompleted: true,
  };
}
