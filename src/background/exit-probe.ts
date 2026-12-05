import type { ProbeConfig, ProbeResult } from '@/core/types';

async function timedFetch(
  url: string,
  timeoutMs: number,
): Promise<{ ok: boolean; statusCode: number; latencyMs: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const resp = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const body = await resp.text();
    return {
      ok: resp.ok,
      statusCode: resp.status,
      latencyMs: Date.now() - start,
      body,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runExitProbe(config: ProbeConfig): Promise<ProbeResult> {
  const result: ProbeResult = {
    timestamp: Date.now(),
  };

  if (config.exitIpUrl?.trim()) {
    const url = config.exitIpUrl.trim();
    const start = Date.now();
    try {
      const res = await timedFetch(url, config.timeoutMs || 5000);
      let ip = res.body.trim();
      try {
        const json = JSON.parse(ip) as { ip?: string; origin?: string };
        if (json.ip) ip = json.ip;
        else if (json.origin) ip = json.origin;
      } catch {
        // plain text ip
      }
      result.exitIp = {
        ok: res.ok,
        ip: ip.slice(0, 64),
        latencyMs: res.latencyMs,
        url,
        error: res.ok ? undefined : `HTTP ${res.statusCode}`,
      };
    } catch (err) {
      result.exitIp = {
        ok: false,
        latencyMs: Date.now() - start,
        url,
        error: err instanceof Error ? err.message : '探测超时或失败',
      };
    }
  }

  if (config.intranetProbeUrl?.trim()) {
    const url = config.intranetProbeUrl.trim();
    const start = Date.now();
    try {
      const res = await timedFetch(url, config.timeoutMs || 5000);
      result.intranet = {
        ok: res.ok,
        statusCode: res.statusCode,
        latencyMs: res.latencyMs,
        url,
        error: res.ok ? undefined : `HTTP ${res.statusCode}`,
      };
    } catch (err) {
      result.intranet = {
        ok: false,
        latencyMs: Date.now() - start,
        url,
        error: err instanceof Error ? err.message : '内网探测超时或不可达',
      };
    }
  }

  return result;
}
