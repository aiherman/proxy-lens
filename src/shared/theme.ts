import type {
  ConsistencyStatus,
  HopCategory,
  LevelOfControl,
  ProfileColor,
  ProxyProfile,
  RuleMatchType,
} from '@/core/types';

export const COLOR_BADGE_CLASSES: Record<ProfileColor, string> = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  blue: 'bg-blue-100 text-blue-800 border-blue-200',
  indigo: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  rose: 'bg-rose-100 text-rose-800 border-rose-200',
  violet: 'bg-violet-100 text-violet-800 border-violet-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const COLOR_DOT_CLASSES: Record<ProfileColor, string> = {
  emerald: 'bg-emerald-500',
  blue: 'bg-blue-500',
  indigo: 'bg-indigo-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
  slate: 'bg-slate-500',
};

export const COLOR_OPTIONS: { value: ProfileColor; label: string }[] = [
  { value: 'emerald', label: '翠绿 (局域网推荐)' },
  { value: 'blue', label: '海蓝 (公司代理)' },
  { value: 'indigo', label: '靛蓝 (智能分流)' },
  { value: 'amber', label: '琥珀 (本机代理)' },
  { value: 'violet', label: '紫罗兰 (VPN/TUN)' },
  { value: 'rose', label: '玫瑰红 (特殊/警戒)' },
  { value: 'slate', label: '石板灰 (系统/直连)' },
];

export const CONTROL_LABELS: Record<
  LevelOfControl,
  { title: string; tone: 'emerald' | 'slate' | 'amber' | 'rose'; desc: string }
> = {
  controlled_by_this_extension: {
    title: 'ProxyLens 控制中',
    tone: 'emerald',
    desc: '当前浏览器代理流量由本插件接管并按您的配置路由。',
  },
  controllable_by_this_extension: {
    title: '跟随系统（观察模式）',
    tone: 'slate',
    desc: '未接管浏览器代理设置，由操作系统或系统 PAC 决定路由；本插件实时观测实际连接跳点。',
  },
  controlled_by_other_extensions: {
    title: '被其他扩展接管',
    tone: 'amber',
    desc: '检测到另一个浏览器扩展正在控制代理设置，本插件的规则暂未生效（仅观测）。',
  },
  not_controllable: {
    title: '受企业策略锁定',
    tone: 'rose',
    desc: '浏览器代理设置被公司组策略/MDM 锁定，扩展无法修改，但仍可观测真实连接 IP。',
  },
};

export const MATCH_TYPE_LABELS: Record<RuleMatchType, string> = {
  domain_suffix: '域名后缀',
  wildcard: '通配符',
  exact_host: '精确主机',
  cidr: 'IP / CIDR 网段',
  regex: '正则表达式',
  url_prefix: 'URL 前缀',
};

export const HOP_CATEGORY_LABELS: Record<HopCategory, string> = {
  lan_proxy: '局域网代理',
  company_proxy: '公司代理',
  local_proxy: '本机代理',
  tun_fake_ip: 'TUN / Fake-IP',
  private_direct: '内网直连',
  public_direct: '公网直连',
  cached: '浏览器缓存',
  proxy_error: '代理错误',
  network_error: '网络错误',
  unknown: '未知/等待',
};

export const CONSISTENCY_LABELS: Record<
  ConsistencyStatus,
  { text: string; short: string; className: string }
> = {
  matched: {
    text: '预期与实测一致',
    short: '一致',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  mismatch: {
    text: '路由与预期不一致',
    short: '冲突',
    className: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  cached: {
    text: '命中本地缓存',
    short: '缓存',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  error: {
    text: '连接异常',
    short: '失败',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  indeterminate: {
    text: '已观测（系统/透明路由）',
    short: '观测',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
};

export function describeProfileSubtitle(profile: ProxyProfile): string {
  switch (profile.type) {
    case 'system':
      return '交还操作系统/系统 PAC（不修改代理，仅观测）';
    case 'direct':
      return '显式绕过所有代理直接访问';
    case 'fixed_servers':
      return `${profile.singleProxy.scheme.toUpperCase()}://${profile.singleProxy.host}:${profile.singleProxy.port}`;
    case 'pac_script':
      return profile.pacUrl ? `PAC: ${profile.pacUrl}` : '自定义本地 PAC 脚本';
    case 'auto_switch':
      return `${profile.rules.filter((r) => r.enabled).length} 条启用规则`;
  }
}
