import { attributeHop } from '@/core/hop-attributor';
import { evaluateRoute } from '@/core/matcher';
import type {
  AppConfig,
  ProfileColor,
  ProxyControlSnapshot,
  RequestTrace,
  SessionOverride,
} from '@/core/types';
import { loadSessionTraces, saveSessionTraces } from './storage';

const MAX_TRACES_PER_TAB = 200;
const MAX_TOTAL_TRACES = 2000;

const BADGE_COLORS: Record<ProfileColor, string> = {
  emerald: '#059669',
  blue: '#2563eb',
  indigo: '#4f46e5',
  amber: '#d97706',
  rose: '#e11d48',
  violet: '#7c3aed',
  slate: '#475569',
};

function isIgnoredUrl(url: string): boolean {
  return (
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge-extension://') ||
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('devtools://') ||
    url.startsWith('about:') ||
    url.startsWith('data:') ||
    url.startsWith('blob:')
  );
}

export class TrafficObserver {
  private inflight = new Map<string, RequestTrace>();
  private tracesByTab = new Map<number, RequestTrace[]>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private hydrated = false;

  constructor(
    private getState: () => {
      config: AppConfig;
      sessionOverrides: SessionOverride[];
      controlSnapshot: ProxyControlSnapshot;
    },
    private onTraceUpdate: (tabId: number, trace: RequestTrace) => void,
    private onTabTracesReplaced: (tabId: number, traces: RequestTrace[]) => void,
  ) {}

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    try {
      const saved = await loadSessionTraces();
      for (const [tabKey, list] of Object.entries(saved)) {
        const tabId = Number(tabKey);
        if (!Number.isNaN(tabId) && Array.isArray(list)) {
          this.tracesByTab.set(tabId, list.slice(-MAX_TRACES_PER_TAB));
        }
      }
    } catch {
      // ignore hydration errors on startup
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const obj: Record<string, RequestTrace[]> = {};
      for (const [tabId, traces] of this.tracesByTab.entries()) {
        if (traces.length > 0) {
          obj[String(tabId)] = traces;
        }
      }
      void saveSessionTraces(obj).catch(() => {});
    }, 500);
  }

  private enforceGlobalCap(): void {
    let total = 0;
    for (const list of this.tracesByTab.values()) {
      total += list.length;
    }
    if (total <= MAX_TOTAL_TRACES) return;

    // Evict oldest entries across tabs
    for (const [tabId, list] of this.tracesByTab.entries()) {
      if (total <= MAX_TOTAL_TRACES) break;
      if (list.length > 50) {
        const drop = Math.min(list.length - 50, total - MAX_TOTAL_TRACES);
        list.splice(0, drop);
        total -= drop;
      } else if (tabId < 0) {
        total -= list.length;
        this.tracesByTab.delete(tabId);
      }
    }
  }

  private upsertTrace(trace: RequestTrace): void {
    const tabId = trace.tabId;
    let list = this.tracesByTab.get(tabId);
    if (!list) {
      list = [];
      this.tracesByTab.set(tabId, list);
    }

    const idx = list.findIndex((t) => t.requestId === trace.requestId);
    if (idx >= 0) {
      list[idx] = trace;
    } else {
      list.push(trace);
      if (list.length > MAX_TRACES_PER_TAB) {
        list.shift();
      }
    }

    this.enforceGlobalCap();
    this.schedulePersist();
    this.onTraceUpdate(tabId, trace);
  }

  handleBeforeRequest(
    details: chrome.webRequest.WebRequestBodyDetails,
  ): void {
    if (isIgnoredUrl(details.url)) return;
    const { config, sessionOverrides } = this.getState();
    const expected = evaluateRoute(details.url, config, sessionOverrides);
    const actual = attributeHop({}, expected, config);

    const trace: RequestTrace = {
      requestId: details.requestId,
      tabId: details.tabId,
      url: details.url,
      host: expected.host,
      method: details.method,
      type: details.type,
      startedAt: details.timeStamp || Date.now(),
      expected,
      actual,
    };

    this.inflight.set(details.requestId, trace);
    this.upsertTrace(trace);
  }

  handleResponseStarted(
    details: chrome.webRequest.WebResponseCacheDetails,
  ): void {
    if (isIgnoredUrl(details.url)) return;
    const { config, sessionOverrides } = this.getState();
    const existing = this.inflight.get(details.requestId);
    const expected =
      existing?.expected ??
      evaluateRoute(details.url, config, sessionOverrides);

    const ip = details.ip;
    const fromCache = details.fromCache;
    const actual = attributeHop({ ip, fromCache }, expected, config);

    const trace: RequestTrace = existing
      ? {
          ...existing,
          statusCode: details.statusCode,
          ip,
          fromCache,
          actual,
        }
      : {
          requestId: details.requestId,
          tabId: details.tabId,
          url: details.url,
          host: expected.host,
          method: details.method,
          type: details.type,
          startedAt: details.timeStamp || Date.now(),
          statusCode: details.statusCode,
          ip,
          fromCache,
          expected,
          actual,
        };

    this.inflight.set(details.requestId, trace);
    this.upsertTrace(trace);

    if (
      trace.tabId >= 0 &&
      (trace.type === 'main_frame' || actual.consistency === 'mismatch')
    ) {
      void this.updateBadgeForTab(trace.tabId);
    }
  }

  handleCompleted(details: chrome.webRequest.WebResponseCacheDetails): void {
    if (isIgnoredUrl(details.url)) return;
    const { config, sessionOverrides } = this.getState();
    const existing = this.inflight.get(details.requestId);
    this.inflight.delete(details.requestId);

    const expected =
      existing?.expected ??
      evaluateRoute(details.url, config, sessionOverrides);
    const ip = details.ip ?? existing?.ip;
    const fromCache = details.fromCache ?? existing?.fromCache;
    const actual = attributeHop({ ip, fromCache }, expected, config);
    const endedAt = details.timeStamp || Date.now();
    const startedAt = existing?.startedAt ?? endedAt;

    const trace: RequestTrace = {
      requestId: details.requestId,
      tabId: details.tabId,
      url: details.url,
      host: expected.host,
      method: details.method,
      type: details.type,
      startedAt,
      endedAt,
      durationMs: Math.max(0, Math.round(endedAt - startedAt)),
      statusCode: details.statusCode,
      ip,
      fromCache,
      expected,
      actual,
    };

    this.upsertTrace(trace);
    if (trace.tabId >= 0 && trace.type === 'main_frame') {
      void this.updateBadgeForTab(trace.tabId);
    }
  }

  handleErrorOccurred(details: chrome.webRequest.WebResponseErrorDetails): void {
    if (isIgnoredUrl(details.url)) return;
    const { config, sessionOverrides } = this.getState();
    const existing = this.inflight.get(details.requestId);
    this.inflight.delete(details.requestId);

    const expected =
      existing?.expected ??
      evaluateRoute(details.url, config, sessionOverrides);
    const actual = attributeHop(
      {
        ip: details.ip ?? existing?.ip,
        fromCache: details.fromCache,
        error: details.error,
      },
      expected,
      config,
    );
    const endedAt = details.timeStamp || Date.now();
    const startedAt = existing?.startedAt ?? endedAt;

    const trace: RequestTrace = {
      requestId: details.requestId,
      tabId: details.tabId,
      url: details.url,
      host: expected.host,
      method: details.method,
      type: details.type,
      startedAt,
      endedAt,
      durationMs: Math.max(0, Math.round(endedAt - startedAt)),
      ip: details.ip ?? existing?.ip,
      fromCache: details.fromCache,
      error: details.error,
      expected,
      actual,
    };

    this.upsertTrace(trace);
    if (trace.tabId >= 0) {
      void this.updateBadgeForTab(trace.tabId);
    }
  }

  getTabTraces(tabId: number): RequestTrace[] {
    return this.tracesByTab.get(tabId) ?? [];
  }

  clearTabTraces(tabId: number): void {
    this.tracesByTab.delete(tabId);
    this.schedulePersist();
    if (tabId >= 0) {
      void this.updateBadgeForTab(tabId);
    }
  }

  removeTab(tabId: number): void {
    if (this.tracesByTab.has(tabId)) {
      this.tracesByTab.delete(tabId);
      this.schedulePersist();
    }
  }

  reattributeAllTraces(): void {
    const { config } = this.getState();
    for (const [tabId, list] of this.tracesByTab.entries()) {
      const updated = list.map((trace) => ({
        ...trace,
        actual: attributeHop(
          { ip: trace.ip, fromCache: trace.fromCache, error: trace.error },
          trace.expected,
          config,
        ),
      }));
      this.tracesByTab.set(tabId, updated);
      this.onTabTracesReplaced(tabId, updated);
    }
    this.schedulePersist();
  }

  async updateBadgeForTab(tabId: number): Promise<void> {
    if (tabId < 0) return;
    const { config, controlSnapshot } = this.getState();

    let text = '';
    let color = '#475569';

    if (controlSnapshot.levelOfControl === 'not_controllable') {
      text = 'LOCK';
      color = BADGE_COLORS.amber;
    } else if (
      controlSnapshot.levelOfControl === 'controlled_by_other_extensions'
    ) {
      text = 'EXT';
      color = BADGE_COLORS.amber;
    } else {
      const traces = this.tracesByTab.get(tabId) ?? [];
      const hasProxyError = traces.some(
        (t) => t.actual.category === 'proxy_error',
      );
      if (hasProxyError) {
        text = 'ERR';
        color = BADGE_COLORS.rose;
      } else {
        const latestMain = [...traces]
          .reverse()
          .find((t) => t.type === 'main_frame');
        if (latestMain) {
          text = latestMain.expected.resolvedBadgeText.slice(0, 4);
          color =
            BADGE_COLORS[latestMain.expected.resolvedProfileColor] ??
            BADGE_COLORS.slate;
        } else {
          const active = config.profiles.find(
            (p) => p.id === config.activeProfileId,
          );
          text = (active?.badgeText ?? 'SYS').slice(0, 4);
          color = BADGE_COLORS[active?.color ?? 'slate'] ?? BADGE_COLORS.slate;
        }
      }
    }

    try {
      await chrome.action.setBadgeText({ tabId, text });
      await chrome.action.setBadgeBackgroundColor({ tabId, color });
    } catch {
      // Tab might already be closed
    }
  }
}
