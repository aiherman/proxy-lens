import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '@/core/defaults';
import { attributeHop } from '@/core/hop-attributor';
import { evaluateRoute } from '@/core/matcher';
import type { AppConfig } from '@/core/types';

describe('HopAttributor', () => {
  it('attributes configured LAN proxy IP as lan_proxy & matched', () => {
    const cfg = createDefaultConfig();
    cfg.activeProfileId = 'auto-default';
    const expected = evaluateRoute('https://github.com/org/repo', cfg);
    const hop = attributeHop({ ip: '192.168.1.10' }, expected, cfg);

    expect(hop.category).toBe('lan_proxy');
    expect(hop.consistency).toBe('matched');
  });

  it('attributes user-registered company gateway IP/CIDR accurately', () => {
    const cfg: AppConfig = {
      ...createDefaultConfig(),
      activeProfileId: 'system',
      knownGateways: [
        {
          id: 'gw-corp',
          label: '公司代理池',
          category: 'company',
          matchType: 'cidr',
          value: '10.88.0.0/16',
          color: 'blue',
        },
      ],
    };

    const expected = evaluateRoute('https://www.example.com/', cfg);
    const hop = attributeHop({ ip: '10.88.12.34' }, expected, cfg);

    expect(hop.category).toBe('company_proxy');
    expect(hop.label).toBe('公司代理池');
    expect(hop.consistency).toBe('matched');
  });

  it('detects mismatch when expecting LAN proxy but connected to public IP', () => {
    const cfg = createDefaultConfig();
    cfg.activeProfileId = 'lan-default';
    const expected = evaluateRoute('https://example.com/', cfg);
    const hop = attributeHop({ ip: '93.184.216.34' }, expected, cfg);

    expect(hop.category).toBe('public_direct');
    expect(hop.consistency).toBe('mismatch');
  });

  it('detects mismatch when expecting direct but hit known proxy gateway', () => {
    const cfg = createDefaultConfig();
    cfg.activeProfileId = 'direct';
    const expected = evaluateRoute('https://example.com/', cfg);
    const hop = attributeHop({ ip: '192.168.1.10' }, expected, cfg);

    expect(hop.category).toBe('lan_proxy');
    expect(hop.consistency).toBe('mismatch');
  });

  it('identifies Fake-IP, loopback, cache hits, and proxy errors', () => {
    const cfg = createDefaultConfig();
    const expected = evaluateRoute('https://example.com/', cfg);

    expect(attributeHop({ ip: '198.18.0.42' }, expected, cfg).category).toBe(
      'tun_fake_ip',
    );
    expect(attributeHop({ ip: '127.0.0.1' }, expected, cfg).category).toBe(
      'local_proxy',
    );
    expect(attributeHop({ fromCache: true }, expected, cfg).category).toBe(
      'cached',
    );
    expect(
      attributeHop(
        { error: 'net::ERR_PROXY_CONNECTION_FAILED' },
        expected,
        cfg,
      ).category,
    ).toBe('proxy_error');
  });
});
