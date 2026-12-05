import {
  isIpInCidr,
  isIpLiteral,
  isIpv4,
  isLoopbackIp,
  matchWildcard,
  parseCidr,
} from './ip-utils';
import type {
  AppConfig,
  AutoSwitchProfile,
  FixedServerProfile,
  ProxyProfile,
  ProxyServer,
  RouteDecision,
  RouteWarning,
  RuleConflict,
  RuleMatchType,
  SessionOverride,
  SwitchRule,
} from './types';

export interface UrlParts {
  url: string;
  protocol: string;
  host: string;
  pathname: string;
  isHttps: boolean;
}

export function extractUrlParts(rawUrl: string): UrlParts {
  const trimmed = rawUrl.trim();
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return {
      url: parsed.href,
      protocol: parsed.protocol.toLowerCase(),
      host,
      pathname: parsed.pathname || '/',
      isHttps: parsed.protocol.toLowerCase() === 'https:',
    };
  } catch {
    return {
      url: trimmed,
      protocol: 'http:',
      host: trimmed.toLowerCase(),
      pathname: '/',
      isHttps: false,
    };
  }
}

export function normalizeDomainSuffix(pattern: string): string {
  return pattern.trim().toLowerCase().replace(/^\.+/, '');
}

export function matchRule(
  parts: UrlParts,
  matchType: RuleMatchType,
  pattern: string,
): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;

  switch (matchType) {
    case 'domain_suffix': {
      const suffix = normalizeDomainSuffix(trimmed);
      if (!suffix) return false;
      return parts.host === suffix || parts.host.endsWith(`.${suffix}`);
    }
    case 'wildcard': {
      return matchWildcard(parts.host, trimmed.toLowerCase());
    }
    case 'exact_host': {
      return parts.host === trimmed.toLowerCase().replace(/^\[|\]$/g, '');
    }
    case 'cidr': {
      if (!isIpv4(parts.host)) return false;
      return isIpInCidr(parts.host, trimmed);
    }
    case 'regex': {
      try {
        return new RegExp(trimmed, 'i').test(parts.url);
      } catch {
        return false;
      }
    }
    case 'url_prefix': {
      return parts.url.toLowerCase().startsWith(trimmed.toLowerCase());
    }
  }
}

export function matchesBypassList(host: string, bypassList: string[]): boolean {
  const cleanHost = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleanHost) return false;

  for (const rawEntry of bypassList) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) continue;

    if (entry === '<local>') {
      if (!cleanHost.includes('.') || cleanHost === 'localhost' || isLoopbackIp(cleanHost)) {
        return true;
      }
      continue;
    }

    if (entry.includes('/') && isIpv4(cleanHost)) {
      if (isIpInCidr(cleanHost, entry)) return true;
      continue;
    }

    if (entry.startsWith('*.')) {
      const suffix = entry.slice(2);
      if (cleanHost === suffix || cleanHost.endsWith(`.${suffix}`)) {
        return true;
      }
      continue;
    }

    if (entry.startsWith('.')) {
      const suffix = entry.slice(1);
      if (cleanHost === suffix || cleanHost.endsWith(`.${suffix}`)) {
        return true;
      }
      continue;
    }

    if (entry.includes('*') || entry.includes('?')) {
      if (matchWildcard(cleanHost, entry)) return true;
      continue;
    }

    if (cleanHost === entry) {
      return true;
    }
  }

  return false;
}

export function formatProxyServerDirective(server: ProxyServer): string {
  const host = server.host.includes(':') ? `[${server.host}]` : server.host;
  switch (server.scheme) {
    case 'http':
      return `PROXY ${host}:${server.port}`;
    case 'https':
      return `HTTPS ${host}:${server.port}`;
    case 'socks4':
      return `SOCKS ${host}:${server.port}`;
    case 'socks5':
      return `SOCKS5 ${host}:${server.port}; SOCKS ${host}:${server.port}`;
  }
}

export function resolvePacDirective(
  profileId: string,
  profilesMap: Map<string, ProxyProfile>,
  host: string,
  visited = new Set<string>(),
  warnings: RouteWarning[] = [],
  insideAutoSwitch = false,
): { directive: string; expectedIps: string[]; bypassed: boolean } {
  if (visited.has(profileId)) {
    warnings.push({
      code: 'pac_cycle',
      message: `检测到代理配置循环引用（${profileId}），已安全回退为直连 DIRECT。`,
    });
    return { directive: 'DIRECT', expectedIps: [], bypassed: false };
  }

  const profile = profilesMap.get(profileId);
  if (!profile) {
    warnings.push({
      code: 'missing_profile',
      message: `引用的代理配置 "${profileId}" 不存在，已回退为直连 DIRECT。`,
    });
    return { directive: 'DIRECT', expectedIps: [], bypassed: false };
  }

  if (profile.type === 'direct') {
    return { directive: 'DIRECT', expectedIps: [], bypassed: false };
  }

  if (profile.type === 'system') {
    if (insideAutoSwitch) {
      warnings.push({
        code: 'system_in_pac_fallback',
        message:
          'Chromium 的智能分流（PAC）无法直接调用操作系统默认代理，命中“跟随系统”的目标将回退为 DIRECT。建议配置固定的公司代理或导入公司 PAC URL。',
      });
    }
    return { directive: 'DIRECT', expectedIps: [], bypassed: false };
  }

  if (profile.type === 'pac_script') {
    return { directive: 'PAC_SCRIPT', expectedIps: [], bypassed: false };
  }

  if (profile.type === 'auto_switch') {
    return { directive: 'PAC_SCRIPT', expectedIps: [], bypassed: false };
  }

  // fixed_servers
  if (matchesBypassList(host, profile.bypassList)) {
    return { directive: 'DIRECT', expectedIps: [], bypassed: true };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(profileId);

  const primary = formatProxyServerDirective(profile.singleProxy);
  const expectedIps: string[] = [];
  if (isIpLiteral(profile.singleProxy.host)) {
    expectedIps.push(profile.singleProxy.host.replace(/^\[|\]$/g, ''));
  }

  if (profile.fallbackProfileId) {
    const fb = resolvePacDirective(
      profile.fallbackProfileId,
      profilesMap,
      host,
      nextVisited,
      warnings,
      insideAutoSwitch,
    );
    for (const ip of fb.expectedIps) {
      if (!expectedIps.includes(ip)) expectedIps.push(ip);
    }
    if (fb.directive && fb.directive !== 'PAC_SCRIPT') {
      return {
        directive: `${primary}; ${fb.directive}`,
        expectedIps,
        bypassed: false,
      };
    }
  }

  return { directive: primary, expectedIps, bypassed: false };
}

function hasHttpsPathRestriction(
  parts: UrlParts,
  matchType: RuleMatchType,
  pattern: string,
): boolean {
  if (!parts.isHttps) return false;
  if (matchType === 'url_prefix') {
    const p = pattern.trim().toLowerCase();
    const afterProto = p.replace(/^https?:\/\//, '');
    const slashIdx = afterProto.indexOf('/');
    return slashIdx !== -1 && slashIdx < afterProto.length - 1;
  }
  if (matchType === 'regex') {
    return pattern.includes('\\/') || /https?:\/\/[^/]+\/.+/.test(pattern);
  }
  return false;
}

export function evaluateRoute(
  rawUrl: string,
  config: AppConfig,
  sessionOverrides: SessionOverride[] = [],
  now = Date.now(),
): RouteDecision {
  const parts = extractUrlParts(rawUrl);
  const profilesMap = new Map(config.profiles.map((p) => [p.id, p]));
  const activeProfile =
    profilesMap.get(config.activeProfileId) ?? profilesMap.get('system')!;
  const warnings: RouteWarning[] = [];

  if (activeProfile.type === 'system') {
    return {
      url: parts.url,
      host: parts.host,
      activeProfileId: activeProfile.id,
      resolvedProfileId: activeProfile.id,
      resolvedProfileName: activeProfile.name,
      resolvedProfileColor: activeProfile.color,
      resolvedBadgeText: activeProfile.badgeText,
      matchSource: 'system',
      pacDirective: 'SYSTEM',
      expectedProxyIps: [],
      warnings,
    };
  }

  if (activeProfile.type === 'direct') {
    return {
      url: parts.url,
      host: parts.host,
      activeProfileId: activeProfile.id,
      resolvedProfileId: activeProfile.id,
      resolvedProfileName: activeProfile.name,
      resolvedProfileColor: activeProfile.color,
      resolvedBadgeText: activeProfile.badgeText,
      matchSource: 'direct',
      pacDirective: 'DIRECT',
      expectedProxyIps: [],
      warnings,
    };
  }

  if (activeProfile.type === 'fixed_servers') {
    const resolved = resolvePacDirective(
      activeProfile.id,
      profilesMap,
      parts.host,
      new Set(),
      warnings,
      false,
    );
    return {
      url: parts.url,
      host: parts.host,
      activeProfileId: activeProfile.id,
      resolvedProfileId: resolved.bypassed ? 'direct' : activeProfile.id,
      resolvedProfileName: resolved.bypassed
        ? `${activeProfile.name}（绕过直连）`
        : activeProfile.name,
      resolvedProfileColor: resolved.bypassed ? 'slate' : activeProfile.color,
      resolvedBadgeText: resolved.bypassed ? 'DIR' : activeProfile.badgeText,
      matchSource: resolved.bypassed ? 'bypass_list' : 'fixed_profile',
      pacDirective: resolved.directive,
      expectedProxyIps: resolved.expectedIps,
      warnings,
    };
  }

  if (activeProfile.type === 'pac_script') {
    return {
      url: parts.url,
      host: parts.host,
      activeProfileId: activeProfile.id,
      resolvedProfileId: activeProfile.id,
      resolvedProfileName: activeProfile.name,
      resolvedProfileColor: activeProfile.color,
      resolvedBadgeText: activeProfile.badgeText,
      matchSource: 'pac_profile',
      pacDirective: 'PAC_SCRIPT',
      expectedProxyIps: [],
      warnings,
    };
  }

  // auto_switch mode
  const autoProfile: AutoSwitchProfile = activeProfile;

  // 1. Session overrides (newest first)
  const activeOverrides = sessionOverrides
    .filter((ov) => !ov.expiresAt || ov.expiresAt > now)
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt);

  for (const ov of activeOverrides) {
    if (matchRule(parts, ov.matchType, ov.host)) {
      const target = profilesMap.get(ov.targetProfileId);
      const resolved = resolvePacDirective(
        ov.targetProfileId,
        profilesMap,
        parts.host,
        new Set(),
        warnings,
        true,
      );
      return {
        url: parts.url,
        host: parts.host,
        activeProfileId: autoProfile.id,
        resolvedProfileId: resolved.bypassed
          ? 'direct'
          : (target?.id ?? 'direct'),
        resolvedProfileName: resolved.bypassed
          ? `${target?.name ?? ov.targetProfileId}（绕过直连）`
          : (target?.name ?? '直接连接'),
        resolvedProfileColor: resolved.bypassed
          ? 'slate'
          : (target?.color ?? 'slate'),
        resolvedBadgeText: resolved.bypassed
          ? 'DIR'
          : (target?.badgeText ?? 'DIR'),
        matchSource: resolved.bypassed ? 'bypass_list' : 'session_override',
        matchedRuleId: ov.id,
        matchedPattern: ov.host,
        pacDirective: resolved.directive,
        expectedProxyIps: resolved.expectedIps,
        warnings,
      };
    }
  }

  // 2. Top-to-bottom enabled rules
  for (let i = 0; i < autoProfile.rules.length; i++) {
    const rule = autoProfile.rules[i];
    if (!rule.enabled) continue;
    if (matchRule(parts, rule.matchType, rule.pattern)) {
      if (hasHttpsPathRestriction(parts, rule.matchType, rule.pattern)) {
        warnings.push({
          code: 'https_path_stripped',
          ruleId: rule.id,
          message:
            'Chromium 在执行 HTTPS 请求的 PAC 脚本时会剥离 URL 路径与参数（仅保留域名），基于路径的规则在浏览器实际运行时不会生效。',
        });
      }
      const target = profilesMap.get(rule.targetProfileId);
      const resolved = resolvePacDirective(
        rule.targetProfileId,
        profilesMap,
        parts.host,
        new Set(),
        warnings,
        true,
      );
      return {
        url: parts.url,
        host: parts.host,
        activeProfileId: autoProfile.id,
        resolvedProfileId: resolved.bypassed
          ? 'direct'
          : (target?.id ?? 'direct'),
        resolvedProfileName: resolved.bypassed
          ? `${target?.name ?? rule.targetProfileId}（绕过直连）`
          : (target?.name ?? '直接连接'),
        resolvedProfileColor: resolved.bypassed
          ? 'slate'
          : (target?.color ?? 'slate'),
        resolvedBadgeText: resolved.bypassed
          ? 'DIR'
          : (target?.badgeText ?? 'DIR'),
        matchSource: resolved.bypassed ? 'bypass_list' : 'switch_rule',
        matchedRuleId: rule.id,
        matchedRuleIndex: i,
        matchedPattern: rule.pattern,
        pacDirective: resolved.directive,
        expectedProxyIps: resolved.expectedIps,
        warnings,
      };
    }
  }

  // 3. Default fallback profile
  const fallbackProfile = profilesMap.get(autoProfile.defaultProfileId);
  const resolved = resolvePacDirective(
    autoProfile.defaultProfileId,
    profilesMap,
    parts.host,
    new Set(),
    warnings,
    true,
  );
  return {
    url: parts.url,
    host: parts.host,
    activeProfileId: autoProfile.id,
    resolvedProfileId: resolved.bypassed
      ? 'direct'
      : (fallbackProfile?.id ?? 'direct'),
    resolvedProfileName: resolved.bypassed
      ? `${fallbackProfile?.name ?? autoProfile.defaultProfileId}（绕过直连）`
      : (fallbackProfile?.name ?? '直接连接'),
    resolvedProfileColor: resolved.bypassed
      ? 'slate'
      : (fallbackProfile?.color ?? 'slate'),
    resolvedBadgeText: resolved.bypassed
      ? 'DIR'
      : (fallbackProfile?.badgeText ?? 'DIR'),
    matchSource: resolved.bypassed ? 'bypass_list' : 'default_fallback',
    pacDirective: resolved.directive,
    expectedProxyIps: resolved.expectedIps,
    warnings,
  };
}

function isRuleShadowedBy(earlier: SwitchRule, later: SwitchRule): boolean {
  const ePat = earlier.pattern.trim().toLowerCase();
  const lPat = later.pattern.trim().toLowerCase();
  if (!ePat || !lPat) return false;

  if (earlier.matchType === 'wildcard' && (ePat === '*' || ePat === '*.*')) {
    return (
      later.matchType === 'domain_suffix' ||
      later.matchType === 'wildcard' ||
      later.matchType === 'exact_host'
    );
  }

  if (earlier.matchType === 'domain_suffix') {
    const eSuffix = normalizeDomainSuffix(ePat);
    if (later.matchType === 'domain_suffix') {
      const lSuffix = normalizeDomainSuffix(lPat);
      return lSuffix === eSuffix || lSuffix.endsWith(`.${eSuffix}`);
    }
    if (later.matchType === 'exact_host') {
      return lPat === eSuffix || lPat.endsWith(`.${eSuffix}`);
    }
    if (later.matchType === 'wildcard') {
      return lPat === `*.${eSuffix}` || lPat.endsWith(`.${eSuffix}`);
    }
  }

  if (earlier.matchType === 'exact_host' && later.matchType === 'exact_host') {
    return ePat === lPat;
  }

  if (earlier.matchType === 'wildcard' && later.matchType === 'exact_host') {
    return matchWildcard(lPat, ePat);
  }

  if (earlier.matchType === 'cidr' && later.matchType === 'cidr') {
    const eCidr = parseCidr(ePat);
    const lCidr = parseCidr(lPat);
    if (eCidr && lCidr && eCidr.prefix <= lCidr.prefix) {
      return ((lCidr.networkInt & eCidr.maskInt) >>> 0) === eCidr.networkInt;
    }
  }

  return false;
}

export function detectRuleConflicts(rules: SwitchRule[]): RuleConflict[] {
  const conflicts: RuleConflict[] = [];
  const enabledRules = rules.filter((r) => r.enabled);

  for (const rule of rules) {
    const pat = rule.pattern.trim();
    if (rule.matchType === 'regex' && pat) {
      try {
        new RegExp(pat);
      } catch {
        conflicts.push({
          ruleId: rule.id,
          severity: 'error',
          code: 'invalid_regex',
          message: `正则表达式语法无效: "${pat}"`,
        });
      }
    }

    if (rule.matchType === 'cidr' && pat && !parseCidr(pat)) {
      conflicts.push({
        ruleId: rule.id,
        severity: 'error',
        code: 'invalid_cidr',
        message: `CIDR 网段格式无效: "${pat}"（示例: 192.168.0.0/16）`,
      });
    }

    if (rule.matchType === 'url_prefix' && /^https:\/\/[^/]+\/.+/i.test(pat)) {
      conflicts.push({
        ruleId: rule.id,
        severity: 'warning',
        code: 'https_path_stripped',
        message:
          'HTTPS URL 的路径在 PAC 阶段会被浏览器剥离，此路径前缀规则可能无法在真实 PAC 中生效。',
      });
    }
  }

  for (let i = 0; i < enabledRules.length; i++) {
    const later = enabledRules[i];
    for (let j = 0; j < i; j++) {
      const earlier = enabledRules[j];
      if (
        earlier.matchType === later.matchType &&
        earlier.pattern.trim().toLowerCase() ===
          later.pattern.trim().toLowerCase()
      ) {
        conflicts.push({
          ruleId: later.id,
          severity: 'warning',
          code: 'duplicate_rule',
          shadowedByRuleId: earlier.id,
          message: `与第 ${j + 1} 条规则重复，此规则永远不会被触发。`,
        });
        break;
      }

      if (isRuleShadowedBy(earlier, later)) {
        conflicts.push({
          ruleId: later.id,
          severity: 'warning',
          code: 'shadowed_rule',
          shadowedByRuleId: earlier.id,
          message: `被前置规则 "${earlier.pattern}" 完全遮蔽，此规则永远不会命中。`,
        });
        break;
      }
    }
  }

  return conflicts;
}

export function getFixedProxyExpectedIps(
  profile: FixedServerProfile,
  profilesMap: Map<string, ProxyProfile>,
): string[] {
  const ips: string[] = [];
  if (isIpLiteral(profile.singleProxy.host)) {
    ips.push(profile.singleProxy.host.replace(/^\[|\]$/g, ''));
  }
  if (profile.fallbackProfileId) {
    const fb = profilesMap.get(profile.fallbackProfileId);
    if (fb?.type === 'fixed_servers' && isIpLiteral(fb.singleProxy.host)) {
      const ip = fb.singleProxy.host.replace(/^\[|\]$/g, '');
      if (!ips.includes(ip)) ips.push(ip);
    }
  }
  return ips;
}
