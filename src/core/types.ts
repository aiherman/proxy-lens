export type ProxyScheme = 'http' | 'https' | 'socks4' | 'socks5';

export interface ProxyServer {
  scheme: ProxyScheme;
  host: string;
  port: number;
}

export interface ProxyCredentials {
  username: string;
  password: string;
}

export type ProfileColor =
  | 'emerald'
  | 'blue'
  | 'indigo'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'slate';

export interface SystemProfile {
  id: 'system';
  type: 'system';
  name: string;
  badgeText: string;
  color: ProfileColor;
  builtin: true;
}

export interface DirectProfile {
  id: 'direct';
  type: 'direct';
  name: string;
  badgeText: string;
  color: ProfileColor;
  builtin: true;
}

export interface FixedServerProfile {
  id: string;
  type: 'fixed_servers';
  name: string;
  badgeText: string;
  color: ProfileColor;
  category: 'lan' | 'company' | 'local' | 'custom';
  singleProxy: ProxyServer;
  perScheme?: Partial<Record<'http' | 'https' | 'fallback', ProxyServer>>;
  bypassList: string[];
  fallbackProfileId?: string | null;
  requiresAuth?: boolean;
}

export interface PacScriptProfile {
  id: string;
  type: 'pac_script';
  name: string;
  badgeText: string;
  color: ProfileColor;
  category: 'company' | 'custom';
  pacUrl?: string;
  pacScript: string;
  lastFetchedAt?: number;
}

export type RuleMatchType =
  | 'domain_suffix'
  | 'wildcard'
  | 'exact_host'
  | 'cidr'
  | 'regex'
  | 'url_prefix';

export interface SwitchRule {
  id: string;
  enabled: boolean;
  matchType: RuleMatchType;
  pattern: string;
  targetProfileId: string;
  note?: string;
}

export interface AutoSwitchProfile {
  id: string;
  type: 'auto_switch';
  name: string;
  badgeText: string;
  color: ProfileColor;
  defaultProfileId: string;
  rules: SwitchRule[];
}

export type ProxyProfile =
  | SystemProfile
  | DirectProfile
  | FixedServerProfile
  | PacScriptProfile
  | AutoSwitchProfile;

export interface SessionOverride {
  id: string;
  host: string;
  matchType: 'domain_suffix' | 'exact_host';
  targetProfileId: string;
  createdAt: number;
  expiresAt?: number;
}

export interface KnownGateway {
  id: string;
  label: string;
  category: 'lan' | 'company' | 'local' | 'vpn' | 'custom';
  matchType: 'ip' | 'cidr';
  value: string;
  color: ProfileColor;
  note?: string;
}

export type LevelOfControl =
  | 'not_controllable'
  | 'controlled_by_other_extensions'
  | 'controllable_by_this_extension'
  | 'controlled_by_this_extension';

export interface ProxyControlSnapshot {
  levelOfControl: LevelOfControl;
  effectiveMode: string;
  rawValue: unknown;
  updatedAt: number;
}

export type RouteWarningCode =
  | 'https_path_stripped'
  | 'system_in_pac_fallback'
  | 'missing_profile'
  | 'pac_cycle'
  | 'invalid_pattern';

export interface RouteWarning {
  code: RouteWarningCode;
  message: string;
  ruleId?: string;
}

export type MatchSource =
  | 'session_override'
  | 'switch_rule'
  | 'default_fallback'
  | 'bypass_list'
  | 'fixed_profile'
  | 'pac_profile'
  | 'system'
  | 'direct';

export interface RouteDecision {
  url: string;
  host: string;
  activeProfileId: string;
  resolvedProfileId: string;
  resolvedProfileName: string;
  resolvedProfileColor: ProfileColor;
  resolvedBadgeText: string;
  matchSource: MatchSource;
  matchedRuleId?: string;
  matchedRuleIndex?: number;
  matchedPattern?: string;
  pacDirective: string;
  expectedProxyIps: string[];
  warnings: RouteWarning[];
}

export type HopCategory =
  | 'lan_proxy'
  | 'company_proxy'
  | 'local_proxy'
  | 'tun_fake_ip'
  | 'private_direct'
  | 'public_direct'
  | 'cached'
  | 'proxy_error'
  | 'network_error'
  | 'unknown';

export type ConsistencyStatus =
  | 'matched'
  | 'mismatch'
  | 'cached'
  | 'error'
  | 'indeterminate';

export interface HopAttribution {
  category: HopCategory;
  label: string;
  ip?: string;
  gatewayId?: string;
  color: ProfileColor;
  consistency: ConsistencyStatus;
  explanation: string;
}

export interface RequestTrace {
  requestId: string;
  tabId: number;
  url: string;
  host: string;
  method: string;
  type: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  statusCode?: number;
  ip?: string;
  fromCache?: boolean;
  error?: string;
  expected: RouteDecision;
  actual: HopAttribution;
}

export interface ProxyErrorEvent {
  id: string;
  timestamp: number;
  error: string;
  details: string;
  fatal: boolean;
}

export interface ProbeConfig {
  exitIpUrl: string;
  intranetProbeUrl?: string;
  timeoutMs: number;
}

export interface ProbeResult {
  timestamp: number;
  exitIp?: {
    ok: boolean;
    ip?: string;
    latencyMs: number;
    error?: string;
    url: string;
  };
  intranet?: {
    ok: boolean;
    statusCode?: number;
    latencyMs: number;
    error?: string;
    url: string;
  };
}

export interface AppConfig {
  version: number;
  activeProfileId: string;
  profiles: ProxyProfile[];
  knownGateways: KnownGateway[];
  probeConfig: ProbeConfig;
  onboardingCompleted: boolean;
}

export interface RuleConflict {
  ruleId: string;
  severity: 'error' | 'warning';
  code:
    | 'duplicate_rule'
    | 'shadowed_rule'
    | 'invalid_regex'
    | 'invalid_cidr'
    | 'https_path_stripped';
  message: string;
  shadowedByRuleId?: string;
}
