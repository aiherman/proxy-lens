export function isIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    if (n < 0 || n > 255) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
  }
  return true;
}

export function isIpv6(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '');
  return clean.includes(':') && /^[0-9a-fA-F:]+$/.test(clean);
}

export function isIpLiteral(host: string): boolean {
  return isIpv4(host) || isIpv6(host);
}

export function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  ) >>> 0;
}

export function intToIpv4(num: number): string {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

export interface ParsedCidr {
  network: string;
  mask: string;
  networkInt: number;
  maskInt: number;
  prefix: number;
}

export function parseCidr(cidr: string): ParsedCidr | null {
  const trimmed = cidr.trim();
  const slashIdx = trimmed.indexOf('/');
  const ipPart = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  const prefixStr = slashIdx === -1 ? '32' : trimmed.slice(slashIdx + 1);

  if (!isIpv4(ipPart) || !/^\d{1,2}$/.test(prefixStr)) return null;
  const prefix = Number(prefixStr);
  if (prefix < 0 || prefix > 32) return null;

  const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const networkInt = (ipv4ToInt(ipPart) & maskInt) >>> 0;
  return {
    network: intToIpv4(networkInt),
    mask: intToIpv4(maskInt),
    networkInt,
    maskInt,
    prefix,
  };
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  const cleanIp = ip.trim().replace(/^\[|\]$/g, '');
  if (!isIpv4(cleanIp)) {
    const cleanCidr = cidr.trim().replace(/^\[|\]$/g, '');
    return cleanIp.toLowerCase() === cleanCidr.toLowerCase();
  }
  const parsed = parseCidr(cidr);
  if (!parsed) return false;
  return ((ipv4ToInt(cleanIp) & parsed.maskInt) >>> 0) === parsed.networkInt;
}

export function isLoopbackIp(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1') return true;
  return isIpInCidr(clean, '127.0.0.0/8');
}

export function isFakeIp(ip: string): boolean {
  const clean = ip.trim();
  if (!isIpv4(clean)) return false;
  return isIpInCidr(clean, '198.18.0.0/15');
}

export function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (isIpv4(clean)) {
    return (
      isIpInCidr(clean, '10.0.0.0/8') ||
      isIpInCidr(clean, '172.16.0.0/12') ||
      isIpInCidr(clean, '192.168.0.0/16') ||
      isIpInCidr(clean, '169.254.0.0/16')
    );
  }
  if (isIpv6(clean)) {
    return (
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe80:')
    );
  }
  return false;
}

export function matchWildcard(text: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try {
    return new RegExp(`^${escaped}$`, 'i').test(text);
  } catch {
    return false;
  }
}
