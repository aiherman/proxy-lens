import {
  compileAutoSwitchPac,
  compileFixedFallbackPac,
} from '@/core/pac-compiler';
import type {
  AppConfig,
  FixedServerProfile,
  ProxyControlSnapshot,
  ProxyServer,
  RouteWarning,
  SessionOverride,
} from '@/core/types';

export interface CompiledPacPreview {
  script: string;
  warnings: RouteWarning[];
  updatedAt: number;
}

function toChromeProxyServer(
  server: ProxyServer,
): chrome.proxy.ProxyServer {
  return {
    scheme: server.scheme,
    host: server.host.trim(),
    port: Number(server.port),
  };
}

function buildFixedServerRules(
  profile: FixedServerProfile,
): chrome.proxy.ProxyRules {
  const rules: chrome.proxy.ProxyRules = {
    bypassList: profile.bypassList,
  };
  if (
    profile.perScheme &&
    (profile.perScheme.http ||
      profile.perScheme.https ||
      profile.perScheme.fallback)
  ) {
    if (profile.perScheme.http) {
      rules.proxyForHttp = toChromeProxyServer(profile.perScheme.http);
    }
    if (profile.perScheme.https) {
      rules.proxyForHttps = toChromeProxyServer(profile.perScheme.https);
    }
    if (profile.perScheme.fallback) {
      rules.fallbackProxy = toChromeProxyServer(profile.perScheme.fallback);
    } else {
      rules.fallbackProxy = toChromeProxyServer(profile.singleProxy);
    }
  } else {
    rules.singleProxy = toChromeProxyServer(profile.singleProxy);
  }
  return rules;
}

export async function getControlSnapshot(): Promise<ProxyControlSnapshot> {
  return new Promise((resolve) => {
    chrome.proxy.settings.get({ incognito: false }, (details) => {
      const value = details?.value as { mode?: string } | undefined;
      resolve({
        levelOfControl:
          (details?.levelOfControl as ProxyControlSnapshot['levelOfControl']) ??
          'controllable_by_this_extension',
        effectiveMode: value?.mode ?? 'system',
        rawValue: details?.value ?? null,
        updatedAt: Date.now(),
      });
    });
  });
}

export async function applyActiveProxy(
  config: AppConfig,
  sessionOverrides: SessionOverride[],
): Promise<{
  snapshot: ProxyControlSnapshot;
  compiledPacPreview: CompiledPacPreview | null;
}> {
  const profile =
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles.find((p) => p.id === 'system')!;

  const snapshotBefore = await getControlSnapshot();
  let compiledPacPreview: CompiledPacPreview | null = null;

  if (snapshotBefore.levelOfControl === 'not_controllable') {
    return { snapshot: snapshotBefore, compiledPacPreview: null };
  }

  if (profile.type === 'system') {
    await new Promise<void>((resolve) => {
      chrome.proxy.settings.clear({ scope: 'regular' }, () => resolve());
    });
  } else if (profile.type === 'direct') {
    await new Promise<void>((resolve) => {
      chrome.proxy.settings.set(
        { value: { mode: 'direct' }, scope: 'regular' },
        () => resolve(),
      );
    });
  } else if (profile.type === 'fixed_servers') {
    if (profile.fallbackProfileId) {
      const compiled = compileFixedFallbackPac(profile, config.profiles);
      compiledPacPreview = {
        script: compiled.script,
        warnings: compiled.warnings,
        updatedAt: Date.now(),
      };
      await new Promise<void>((resolve) => {
        chrome.proxy.settings.set(
          {
            value: {
              mode: 'pac_script',
              pacScript: { data: compiled.script, mandatory: false },
            },
            scope: 'regular',
          },
          () => resolve(),
        );
      });
    } else {
      await new Promise<void>((resolve) => {
        chrome.proxy.settings.set(
          {
            value: {
              mode: 'fixed_servers',
              rules: buildFixedServerRules(profile),
            },
            scope: 'regular',
          },
          () => resolve(),
        );
      });
    }
  } else if (profile.type === 'pac_script') {
    compiledPacPreview = {
      script: profile.pacScript,
      warnings: [],
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve) => {
      chrome.proxy.settings.set(
        {
          value: {
            mode: 'pac_script',
            pacScript: { data: profile.pacScript, mandatory: false },
          },
          scope: 'regular',
        },
        () => resolve(),
      );
    });
  } else if (profile.type === 'auto_switch') {
    const compiled = compileAutoSwitchPac(
      profile,
      config.profiles,
      sessionOverrides,
    );
    compiledPacPreview = {
      script: compiled.script,
      warnings: compiled.warnings,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve) => {
      chrome.proxy.settings.set(
        {
          value: {
            mode: 'pac_script',
            pacScript: { data: compiled.script, mandatory: false },
          },
          scope: 'regular',
        },
        () => resolve(),
      );
    });
  }

  const snapshot = await getControlSnapshot();
  return { snapshot, compiledPacPreview };
}

export async function fetchRemotePac(
  url: string,
  timeoutMs = 8000,
): Promise<{ script: string; fetchedAt: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`拉取 PAC 失败: HTTP ${resp.status}`);
    }
    const script = await resp.text();
    if (!script.trim()) {
      throw new Error('拉取到的 PAC 脚本为空');
    }
    return { script, fetchedAt: Date.now() };
  } finally {
    clearTimeout(timer);
  }
}
