import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '@/core/defaults';
import {
  detectRuleConflicts,
  evaluateRoute,
  matchesBypassList,
} from '@/core/matcher';
import type { AppConfig, AutoSwitchProfile, SwitchRule } from '@/core/types';

function makeTestConfig(): AppConfig {
  const base = createDefaultConfig();
  return {
    ...base,
    activeProfileId: 'auto-test',
    profiles: [
      ...base.profiles,
      {
        id: 'corp-proxy',
        type: 'fixed_servers',
        name: '公司代理',
        badgeText: 'CORP',
        color: 'blue',
        category: 'company',
        singleProxy: { scheme: 'http', host: '10.10.0.1', port: 8080 },
        bypassList: ['localhost', '<local>', '.internal'],
        fallbackProfileId: null,
      },
      {
        id: 'auto-test',
        type: 'auto_switch',
        name: '测试分流',
        badgeText: 'AUTO',
        color: 'indigo',
        defaultProfileId: 'corp-proxy',
        rules: [
          {
            id: 'r1',
            enabled: true,
            matchType: 'exact_host',
            pattern: 'exact.dev.local',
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
            pattern: '*.google.*',
            targetProfileId: 'lan-default',
          },
          {
            id: 'r4',
            enabled: true,
            matchType: 'cidr',
            pattern: '192.168.0.0/16',
            targetProfileId: 'direct',
          },
          {
            id: 'r5',
            enabled: true,
            matchType: 'url_prefix',
            pattern: 'http://legacy.example.com/api/',
            targetProfileId: 'lan-default',
          },
          {
            id: 'r6',
            enabled: true,
            matchType: 'regex',
            pattern: '.*\\.jfrog\\.io/.*artifacts.*',
            targetProfileId: 'lan-default',
          },
          {
            id: 'r7',
            enabled: false,
            matchType: 'domain_suffix',
            pattern: 'disabled.com',
            targetProfileId: 'lan-default',
          },
        ],
      } satisfies AutoSwitchProfile,
    ],
  };
}

describe('RuleMatcher & evaluateRoute', () => {
  it('matches all 6 rule types and default fallback accurately', () => {
    const cfg = makeTestConfig();

    expect(evaluateRoute('http://exact.dev.local/home', cfg).resolvedProfileId).toBe(
      'direct',
    );
    expect(evaluateRoute('https://api.github.com/users', cfg).resolvedProfileId).toBe(
      'lan-default',
    );
    expect(evaluateRoute('https://github.com', cfg).resolvedProfileId).toBe(
      'lan-default',
    );
    expect(evaluateRoute('https://mail.google.co.jp/', cfg).resolvedProfileId).toBe(
      'lan-default',
    );
    expect(evaluateRoute('http://192.168.50.12:3000/', cfg).resolvedProfileId).toBe(
      'direct',
    );
    expect(
      evaluateRoute('http://legacy.example.com/api/v1', cfg).resolvedProfileId,
    ).toBe('lan-default');
    expect(
      evaluateRoute('http://repo.jfrog.io/list/artifacts/1', cfg)
        .resolvedProfileId,
    ).toBe('lan-default');

    // Disabled rule falls through to default (corp-proxy)
    const fallback = evaluateRoute('https://disabled.com/test', cfg);
    expect(fallback.resolvedProfileId).toBe('corp-proxy');
    expect(fallback.matchSource).toBe('default_fallback');
    expect(fallback.expectedProxyIps).toEqual(['10.10.0.1']);
  });

  it('gives session overrides highest priority over switch rules', () => {
    const cfg = makeTestConfig();
    const res = evaluateRoute('https://github.com/org/repo', cfg, [
      {
        id: 'ov-1',
        host: 'github.com',
        matchType: 'domain_suffix',
        targetProfileId: 'direct',
        createdAt: Date.now(),
      },
    ]);
    expect(res.resolvedProfileId).toBe('direct');
    expect(res.matchSource).toBe('session_override');
    expect(res.pacDirective).toBe('DIRECT');
  });

  it('evaluates bypass lists for fixed_servers including <local> and suffix', () => {
    expect(matchesBypassList('localhost', ['<local>'])).toBe(true);
    expect(matchesBypassList('intranet', ['<local>'])).toBe(true);
    expect(matchesBypassList('git.internal', ['.internal'])).toBe(true);
    expect(matchesBypassList('10.2.3.4', ['10.0.0.0/8'])).toBe(true);
    expect(matchesBypassList('github.com', ['<local>', '.internal'])).toBe(
      false,
    );
  });

  it('emits HTTPS path-stripped warning for https url_prefix rules', () => {
    const base = makeTestConfig();
    const auto = base.profiles.find(
      (p) => p.id === 'auto-test',
    ) as AutoSwitchProfile;
    auto.rules.unshift({
      id: 'https-prefix',
      enabled: true,
      matchType: 'url_prefix',
      pattern: 'https://github.com/private/',
      targetProfileId: 'direct',
    });

    const res = evaluateRoute('https://github.com/private/repo', base);
    expect(res.warnings.some((w) => w.code === 'https_path_stripped')).toBe(
      true,
    );
  });

  it('detects duplicate, shadowed, invalid regex/CIDR, and HTTPS path conflicts', () => {
    const rules: SwitchRule[] = [
      {
        id: '1',
        enabled: true,
        matchType: 'domain_suffix',
        pattern: 'google.com',
        targetProfileId: 'lan-default',
      },
      {
        id: '2',
        enabled: true,
        matchType: 'exact_host',
        pattern: 'mail.google.com',
        targetProfileId: 'direct',
      },
      {
        id: '3',
        enabled: true,
        matchType: 'domain_suffix',
        pattern: 'google.com',
        targetProfileId: 'direct',
      },
      {
        id: '4',
        enabled: true,
        matchType: 'regex',
        pattern: '[unclosed(',
        targetProfileId: 'direct',
      },
      {
        id: '5',
        enabled: true,
        matchType: 'cidr',
        pattern: '999.999.1.0/24',
        targetProfileId: 'direct',
      },
      {
        id: '6',
        enabled: true,
        matchType: 'url_prefix',
        pattern: 'https://example.com/admin',
        targetProfileId: 'direct',
      },
    ];

    const conflicts = detectRuleConflicts(rules);
    expect(conflicts.some((c) => c.ruleId === '2' && c.code === 'shadowed_rule')).toBe(true);
    expect(conflicts.some((c) => c.ruleId === '3' && c.code === 'duplicate_rule')).toBe(true);
    expect(conflicts.some((c) => c.ruleId === '4' && c.code === 'invalid_regex')).toBe(true);
    expect(conflicts.some((c) => c.ruleId === '5' && c.code === 'invalid_cidr')).toBe(true);
    expect(conflicts.some((c) => c.ruleId === '6' && c.code === 'https_path_stripped')).toBe(true);
  });
});
