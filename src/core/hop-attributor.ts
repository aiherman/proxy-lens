import {
  isFakeIp,
  isIpInCidr,
  isIpLiteral,
  isLoopbackIp,
  isPrivateIp,
} from './ip-utils';
import type {
  AppConfig,
  HopAttribution,
  HopCategory,
  ProfileColor,
  RouteDecision,
} from './types';

interface GatewayMatch {
  id: string;
  label: string;
  category: HopCategory;
  color: ProfileColor;
  matchIp: (ip: string) => boolean;
}

function mapCategoryToHop(
  category: 'lan' | 'company' | 'local' | 'vpn' | 'custom',
): HopCategory {
  switch (category) {
    case 'lan':
      return 'lan_proxy';
    case 'company':
      return 'company_proxy';
    case 'local':
      return 'local_proxy';
    case 'vpn':
      return 'tun_fake_ip';
    case 'custom':
      return 'company_proxy';
  }
}

function buildGatewayMatchers(config: AppConfig): GatewayMatch[] {
  const matchers: GatewayMatch[] = [];

  for (const gw of config.knownGateways) {
    const val = gw.value.trim().replace(/^\[|\]$/g, '');
    if (!val) continue;
    matchers.push({
      id: gw.id,
      label: gw.label,
      category: mapCategoryToHop(gw.category),
      color: gw.color,
      matchIp: (ip: string) =>
        gw.matchType === 'cidr'
          ? isIpInCidr(ip, val)
          : ip.toLowerCase() === val.toLowerCase(),
    });
  }

  for (const profile of config.profiles) {
    if (profile.type !== 'fixed_servers') continue;
    const host = profile.singleProxy.host.trim().replace(/^\[|\]$/g, '');
    if (!isIpLiteral(host)) continue;
    const category: HopCategory =
      profile.category === 'lan'
        ? 'lan_proxy'
        : profile.category === 'local'
          ? 'local_proxy'
          : 'company_proxy';
    matchers.push({
      id: `profile:${profile.id}`,
      label: `${profile.name} (${host})`,
      category,
      color: profile.color,
      matchIp: (ip: string) => ip.toLowerCase() === host.toLowerCase(),
    });
  }

  return matchers;
}

export function attributeHop(
  params: { ip?: string; fromCache?: boolean; error?: string },
  expected: RouteDecision,
  config: AppConfig,
): HopAttribution {
  const rawIp = params.ip?.trim().replace(/^\[|\]$/g, '');

  // 1. Error states
  if (params.error) {
    const isProxyErr =
      params.error.includes('ERR_PROXY_') ||
      params.error.includes('ERR_TUNNEL_CONNECTION_FAILED') ||
      params.error.includes('ERR_SOCKS_CONNECTION_FAILED');

    if (isProxyErr) {
      const targetHint =
        expected.expectedProxyIps.length > 0
          ? `预期代理 ${expected.resolvedProfileName} (${expected.expectedProxyIps.join(', ')})`
          : `预期路由 ${expected.resolvedProfileName}`;
      return {
        category: 'proxy_error',
        label: `代理连接失败 (${params.error})`,
        ip: rawIp,
        color: 'rose',
        consistency: 'error',
        explanation: `${targetHint} 无法连接或握手失败，请检查代理服务是否在线、端口是否正确或是否存在认证限制。`,
      };
    }

    return {
      category: 'network_error',
      label: `请求失败 (${params.error})`,
      ip: rawIp,
      color: 'rose',
      consistency: 'error',
      explanation: `请求未能完成：${params.error}。`,
    };
  }

  // 2. Cache hit without network connection
  if (params.fromCache && !rawIp) {
    return {
      category: 'cached',
      label: '浏览器缓存命中',
      color: 'slate',
      consistency: 'cached',
      explanation: '该请求直接命中浏览器本地缓存，未发起外部网络连接。',
    };
  }

  if (!rawIp) {
    return {
      category: 'unknown',
      label: '等待连接 / 未知跳点',
      color: 'slate',
      consistency: 'indeterminate',
      explanation: '尚未收到目标服务器或代理节点的连接 IP 信息。',
    };
  }

  // 3. Match against KnownGateways & configured fixed_servers IPs
  const gatewayMatchers = buildGatewayMatchers(config);
  const matchedGw = gatewayMatchers.find((gw) => gw.matchIp(rawIp));

  if (matchedGw) {
    let consistency: HopAttribution['consistency'] = 'indeterminate';
    let explanation = `实际连接到了已识别代理网关「${matchedGw.label}」(${rawIp})。`;

    if (expected.expectedProxyIps.length > 0) {
      if (expected.expectedProxyIps.includes(rawIp)) {
        consistency = 'matched';
        explanation += ` 与预期代理 ${expected.resolvedProfileName} 完全一致。`;
      } else {
        consistency = 'mismatch';
        explanation += ` 但规则预期走 ${expected.resolvedProfileName} (${expected.expectedProxyIps.join(', ')})，请检查是否被系统或 TUN 接管。`;
      }
    } else if (
      expected.matchSource === 'direct' ||
      expected.matchSource === 'bypass_list'
    ) {
      consistency = 'mismatch';
      explanation += ' 但当前规则预期为直连（可能仍经过了系统/外部透明代理）。';
    } else if (
      expected.matchSource === 'system' ||
      expected.matchSource === 'pac_profile'
    ) {
      consistency = 'matched';
      explanation += ' 已通过网关指纹准确识别出实际代理节点。';
    }

    return {
      category: matchedGw.category,
      label: matchedGw.label,
      ip: rawIp,
      gatewayId: matchedGw.id,
      color: matchedGw.color,
      consistency,
      explanation,
    };
  }

  // 4. Fake-IP range (198.18.0.0/15)
  if (isFakeIp(rawIp)) {
    const mismatch = expected.expectedProxyIps.length > 0;
    return {
      category: 'tun_fake_ip',
      label: `本机 TUN / Fake-IP (${rawIp})`,
      ip: rawIp,
      color: 'violet',
      consistency: mismatch ? 'mismatch' : 'indeterminate',
      explanation: mismatch
        ? `实际解析为 Fake-IP (${rawIp})，说明流量可能被本机 TUN 虚拟网卡接管，而未直连预期代理 ${expected.expectedProxyIps.join(', ')}。`
        : `目标连接落入 198.18.0.0/15 Fake-IP 网段，通常表示本机 Clash/TUN 或虚拟网卡正在接管流量。`,
    };
  }

  // 5. Loopback proxy (127.0.0.1 / ::1)
  if (isLoopbackIp(rawIp)) {
    const expectedLocal = expected.expectedProxyIps.some((ip) =>
      isLoopbackIp(ip),
    );
    return {
      category: 'local_proxy',
      label: `本机回环代理 (${rawIp})`,
      ip: rawIp,
      color: 'amber',
      consistency: expectedLocal
        ? 'matched'
        : expected.expectedProxyIps.length > 0
          ? 'mismatch'
          : 'indeterminate',
      explanation: `浏览器实际连接到了本机回环地址 ${rawIp}（通常为本机代理客户端监听端口）。`,
    };
  }

  // 6. Private RFC1918 / ULA IP
  if (isPrivateIp(rawIp)) {
    const expectedProxy = expected.expectedProxyIps.length > 0;
    const expectedDirect =
      expected.matchSource === 'direct' || expected.matchSource === 'bypass_list';
    return {
      category: 'private_direct',
      label: `内网直连 (${rawIp})`,
      ip: rawIp,
      color: 'slate',
      consistency: expectedProxy
        ? 'mismatch'
        : expectedDirect
          ? 'matched'
          : 'indeterminate',
      explanation: expectedProxy
        ? `规则预期通过代理 ${expected.expectedProxyIps.join(', ')} 转发，但实际连接到了内网地址 ${rawIp}。如果这是公司未登记的代理网关，可点击标记为已知网关。`
        : `实际连接到了内网 IP ${rawIp}（若该 IP 其实是代理网关，可在详情中一键标记）。`,
    };
  }

  // 7. Public IP
  const expectedProxy = expected.expectedProxyIps.length > 0;
  const expectedDirect =
    expected.matchSource === 'direct' || expected.matchSource === 'bypass_list';

  return {
    category: 'public_direct',
    label: `公网直连 / 透明路由 (${rawIp})`,
    ip: rawIp,
    color: 'slate',
    consistency: expectedProxy
      ? 'mismatch'
      : expectedDirect
        ? 'matched'
        : 'indeterminate',
    explanation: expectedProxy
      ? `规则预期通过代理 ${expected.expectedProxyIps.join(', ')} 转发，但浏览器实际直接连接到了公网 IP ${rawIp}！请检查是否命中了 Bypass 规则或被其他配置覆盖。`
      : `浏览器直接连接到了目标公网 IP ${rawIp}（若机器开启了透明 VPN，流量仍可能在系统层被 VPN 隧道接管）。`,
  };
}
