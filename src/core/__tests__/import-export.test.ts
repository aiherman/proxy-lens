import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '@/core/defaults';
import {
  exportConfigJson,
  importConfigJson,
  parseSwitchyRules,
} from '@/core/import-export';

describe('ImportExport & Rule Parser', () => {
  it('roundtrips AppConfig JSON and preserves built-in profiles', () => {
    const cfg = createDefaultConfig();
    cfg.activeProfileId = 'lan-default';
    const json = exportConfigJson(cfg);
    const res = importConfigJson(json);

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.activeProfileId).toBe('lan-default');
      expect(res.config.profiles.some((p) => p.id === 'system')).toBe(true);
      expect(res.config.profiles.some((p) => p.id === 'direct')).toBe(true);
    }
  });

  it('rejects malformed JSON and restores missing built-in profiles', () => {
    expect(importConfigJson('{bad json').ok).toBe(false);

    const partial = JSON.stringify({
      activeProfileId: 'non-existent',
      profiles: [
        {
          id: 'custom-1',
          type: 'fixed_servers',
          name: 'Custom',
          badgeText: 'CST',
          color: 'blue',
          category: 'custom',
          singleProxy: { scheme: 'http', host: '1.2.3.4', port: 8080 },
          bypassList: [],
        },
      ],
    });
    const res = importConfigJson(partial);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.activeProfileId).toBe('system');
      expect(res.config.profiles.some((p) => p.id === 'system')).toBe(true);
      expect(res.config.profiles.some((p) => p.id === 'direct')).toBe(true);
    }
  });

  it('parses SwitchyOmega / AutoProxy rule lists accurately', () => {
    const input = `
! Comment line
[AutoProxy 0.2.9]
# Another comment
||github.com
|http://legacy.internal/api
*.corp.local
/^https:\\/\\/assets\\.example\\.com\\//
10.0.0.0/8
plain.domain.org
`;
    const rules = parseSwitchyRules(input, 'lan-default');
    expect(rules.map((r) => [r.matchType, r.pattern])).toEqual([
      ['domain_suffix', 'github.com'],
      ['url_prefix', 'http://legacy.internal/api'],
      ['wildcard', '*.corp.local'],
      ['regex', '^https:\\/\\/assets\\.example\\.com\\/'],
      ['cidr', '10.0.0.0/8'],
      ['domain_suffix', 'plain.domain.org'],
    ]);
  });
});
