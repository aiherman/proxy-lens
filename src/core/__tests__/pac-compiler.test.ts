import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '@/core/defaults';
import { isIpInCidr, isLoopbackIp, matchWildcard } from '@/core/ip-utils';
import { evaluateRoute, extractUrlParts } from '@/core/matcher';
import { compileAutoSwitchPac } from '@/core/pac-compiler';
import type {
  AppConfig,
  AutoSwitchProfile,
  FixedServerProfile,
  PacScriptProfile,
  SessionOverride,
} from '@/core/types';

function runPacInSandbox(script: string, rawUrl: string): string {
  const parts = extractUrlParts(rawUrl);
  const sandbox = {
    dnsDomainIs(host: string, domain: string) {
      return host === domain || host.endsWith(domain);
    },
    shExpMatch(str: string, shexp: string) {
      return matchWildcard(str, shexp);
    },
    isInNet(host: string, pattern: string, mask: string) {
      // Convert mask to prefix length for test sandbox
      const maskParts = mask.split('.').map(Number);
      if (maskParts.length !== 4) return false;
      const maskInt =
        ((maskParts[0] << 24) >>> 0) +
        ((maskParts[1] << 16) >>> 0) +
        ((maskParts[2] << 8) >>> 0) +
        (maskParts[3] >>> 0);
      let prefix = 0;
      for (let i = 31; i >= 0; i--) {
        if ((maskInt >>> i) & 1) prefix++;
        else break;
      }
      return isIpInCidr(host, `${pattern}/${prefix}`);
    },
    isPlainHostName(host: string) {
      return !host.includes('.');
    },
    localHostOrDomainIs(host: string, hostdom: string) {
      return host === hostdom || hostdom.startsWith(`${host}.`);
    },
    isLoopbackIp,
    __result: '',
  };

  vm.runInNewContext(
    `${script}\n__result = FindProxyForURL(${JSON.stringify(parts.url)}, ${JSON.stringify(parts.host)});`,
    sandbox,
  );
  return sandbox.__result;
}

describe('PacCompiler & RuleMatcher 100% Parity', () => {
  it('executes compiled PAC in sandbox and matches evaluateRoute across all rule types', () => {
    const base = createDefaultConfig();
    const corpProfile: FixedServerProfile = {
      id: 'corp-fixed',
      type: 'fixed_servers',
      name: '公司代理',
      badgeText: 'CORP',
      color: 'blue',
      category: 'company',
      singleProxy: { scheme: 'http', host: '10.10.0.1', port: 8080 },
      bypassList: ['localhost', '<local>', '*.corp.local', '172.16.0.0/12'],
      fallbackProfileId: 'direct',
    };

    const socksLan: FixedServerProfile = {
      id: 'lan-socks',
      type: 'fixed_servers',
      name: '局域网 SOCKS5',
      badgeText: 'S5',
      color: 'emerald',
      category: 'lan',
      singleProxy: { scheme: 'socks5', host: '192.168.1.20', port: 1080 },
      bypassList: ['192.168.0.0/16'],
      fallbackProfileId: null,
    };

    const autoProfile: AutoSwitchProfile = {
      id: 'auto-parity',
      type: 'auto_switch',
      name: '一致性测试分流',
      badgeText: 'AUTO',
      color: 'indigo',
      defaultProfileId: 'corp-fixed',
      rules: [
        {
          id: 'r1',
          enabled: true,
          matchType: 'exact_host',
          pattern: 'exact.example.org',
          targetProfileId: 'direct',
        },
        {
          id: 'r2',
          enabled: true,
          matchType: 'domain_suffix',
          pattern: 'github.com',
          targetProfileId: 'lan-default',
        },
        {
          id: 'r3',
          enabled: true,
          matchType: 'wildcard',
          pattern: '*.openai.com',
          targetProfileId: 'lan-socks',
        },
        {
          id: 'r4',
          enabled: true,
          matchType: 'cidr',
          pattern: '10.20.0.0/16',
          targetProfileId: 'direct',
        },
        {
          id: 'r5',
          enabled: true,
          matchType: 'url_prefix',
          pattern: 'http://intranet.test/tools/',
          targetProfileId: 'direct',
        },
        {
          id: 'r6',
          enabled: true,
          matchType: 'regex',
          pattern: '^http://build-[0-9]+\\.ci\\.net/',
          targetProfileId: 'lan-default',
        },
      ],
    };

    const config: AppConfig = {
      ...base,
      activeProfileId: 'auto-parity',
      profiles: [...base.profiles, corpProfile, socksLan, autoProfile],
    };

    const overrides: SessionOverride[] = [
      {
        id: 'ov1',
        host: 'override.github.com',
        matchType: 'exact_host',
        targetProfileId: 'direct',
        createdAt: Date.now(),
      },
    ];

    const compiled = compileAutoSwitchPac(
      autoProfile,
      config.profiles,
      overrides,
    );

    const testUrls = [
      'https://override.github.com/user/repo',
      'https://github.com/trending',
      'https://gist.github.com/abc',
      'https://api.openai.com/v1/chat',
      'http://192.168.1.50:8080/status',
      'https://exact.example.org/hello',
      'http://10.20.1.5/health',
      'http://intranet.test/tools/runner',
      'http://build-42.ci.net/logs',
      'https://news.ycombinator.com/',
      'http://localhost:3000/',
      'http://jenkins/',
      'https://git.corp.local/org/repo',
      'http://172.16.5.4/dashboard',
    ];

    for (const url of testUrls) {
      const expected = evaluateRoute(url, config, overrides);
      const pacResult = runPacInSandbox(compiled.script, url);
      expect(pacResult, `Mismatch for ${url}`).toBe(expected.pacDirective);
    }
  });

  it('inlines company pac_script profiles cleanly inside auto_switch PAC', () => {
    const base = createDefaultConfig();
    const companyPac: PacScriptProfile = {
      id: 'corp-pac',
      type: 'pac_script',
      name: '公司 PAC',
      badgeText: 'CPAC',
      color: 'blue',
      category: 'company',
      pacScript: `
        function FindProxyForURL(url, host) {
          if (dnsDomainIs(host, ".corp.internal")) {
            return "PROXY 10.99.0.1:8080";
          }
          return "PROXY 10.99.0.2:8080; DIRECT";
        }
      `,
    };

    const autoProfile: AutoSwitchProfile = {
      id: 'auto-with-pac',
      type: 'auto_switch',
      name: '公司PAC+局域网代理',
      badgeText: 'AUTO',
      color: 'indigo',
      defaultProfileId: 'corp-pac',
      rules: [
        {
          id: 'lan1',
          enabled: true,
          matchType: 'domain_suffix',
          pattern: 'github.com',
          targetProfileId: 'lan-default',
        },
      ],
    };

    const compiled = compileAutoSwitchPac(
      autoProfile,
      [...base.profiles, companyPac, autoProfile],
      [],
    );

    expect(runPacInSandbox(compiled.script, 'https://github.com/a')).toBe(
      'PROXY 192.168.1.10:7890',
    );
    expect(runPacInSandbox(compiled.script, 'https://hr.corp.internal/')).toBe(
      'PROXY 10.99.0.1:8080',
    );
    expect(runPacInSandbox(compiled.script, 'https://www.baidu.com/')).toBe(
      'PROXY 10.99.0.2:8080; DIRECT',
    );
  });

  it('emits warning when system profile is referenced inside auto_switch', () => {
    const base = createDefaultConfig();
    const autoProfile: AutoSwitchProfile = {
      id: 'auto-sys',
      type: 'auto_switch',
      name: '测试系统回退',
      badgeText: 'AUTO',
      color: 'indigo',
      defaultProfileId: 'system',
      rules: [],
    };
    const compiled = compileAutoSwitchPac(
      autoProfile,
      [...base.profiles, autoProfile],
      [],
    );
    expect(
      compiled.warnings.some((w) => w.code === 'system_in_pac_fallback'),
    ).toBe(true);
    expect(runPacInSandbox(compiled.script, 'https://example.com')).toBe(
      'DIRECT',
    );
  });
});
