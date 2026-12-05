import { createDefaultConfig } from '@/core/defaults';
import type {
  AppConfig,
  AutoSwitchProfile,
  ProxyControlSnapshot,
  ProxyCredentials,
  ProxyErrorEvent,
  SessionOverride,
} from '@/core/types';
import { AuthHandler } from '@/background/auth-handler';
import { runExitProbe } from '@/background/exit-probe';
import {
  type CompiledPacPreview,
  applyActiveProxy,
  fetchRemotePac,
  getControlSnapshot,
} from '@/background/proxy-controller';
import {
  deleteProfileCredentials,
  loadConfig,
  loadCredentialsMap,
  loadProxyErrors,
  loadSessionOverrides,
  saveConfig,
  saveProxyErrors,
  saveSessionOverrides,
  setProfileCredentials,
} from '@/background/storage';
import { TrafficObserver } from '@/background/traffic-observer';
import type {
  BackgroundBroadcastEvent,
  ExtensionStateSnapshot,
  RpcRequest,
  RpcResult,
} from '@/shared/rpc';

export default defineBackground(() => {
  let config: AppConfig = createDefaultConfig();
  let credentialsByProfileId: Record<string, ProxyCredentials> = {};
  let sessionOverrides: SessionOverride[] = [];
  let proxyErrors: ProxyErrorEvent[] = [];
  let compiledPacPreview: CompiledPacPreview | null = null;
  let controlSnapshot: ProxyControlSnapshot = {
    levelOfControl: 'controllable_by_this_extension',
    effectiveMode: 'system',
    rawValue: null,
    updatedAt: Date.now(),
  };

  function broadcast(event: BackgroundBroadcastEvent): void {
    try {
      chrome.runtime.sendMessage(event).catch(() => {
        // No UI page is currently open; ignore safely.
      });
    } catch {
      // ignore
    }
  }

  function buildSnapshot(): ExtensionStateSnapshot {
    return {
      config,
      controlSnapshot,
      sessionOverrides,
      proxyErrors,
      compiledPacPreview,
      credentialProfileIds: Object.keys(credentialsByProfileId),
    };
  }

  const observer = new TrafficObserver(
    () => ({ config, sessionOverrides, controlSnapshot }),
    (tabId, trace) => broadcast({ type: 'TRACE_UPDATED', tabId, trace }),
    (tabId, traces) =>
      broadcast({ type: 'TAB_TRACES_REPLACED', tabId, traces }),
  );

  const authHandler = new AuthHandler(() => ({
    config,
    credentialsByProfileId,
  }));

  async function syncAndApplyProxy(): Promise<void> {
    const applied = await applyActiveProxy(config, sessionOverrides);
    controlSnapshot = applied.snapshot;
    compiledPacPreview = applied.compiledPacPreview;
    broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
    await refreshActiveTabBadge();
  }

  async function refreshActiveTabBadge(): Promise<void> {
    try {
      const tabs = await chrome.tabs.query({ active: true });
      for (const tab of tabs) {
        if (tab.id !== undefined) {
          await observer.updateBadgeForTab(tab.id);
        }
      }
    } catch {
      // ignore
    }
  }

  const readyPromise = (async () => {
    const [loadedCfg, loadedCreds, loadedOverrides, loadedErrors, snap] =
      await Promise.all([
        loadConfig(),
        loadCredentialsMap(),
        loadSessionOverrides(),
        loadProxyErrors(),
        getControlSnapshot(),
        observer.hydrate(),
      ]);

    config = loadedCfg;
    credentialsByProfileId = loadedCreds;
    sessionOverrides = loadedOverrides;
    proxyErrors = loadedErrors;
    controlSnapshot = snap;

    const applied = await applyActiveProxy(config, sessionOverrides);
    controlSnapshot = applied.snapshot;
    compiledPacPreview = applied.compiledPacPreview;
    await refreshActiveTabBadge();
  })();

  // Register sidePanel click behavior (keep Popup on action icon click)
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false }).catch(() => {});

  // Synchronous top-level MV3 event registrations
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => observer.handleBeforeRequest(details),
    { urls: ['<all_urls>'] },
  );

  chrome.webRequest.onResponseStarted.addListener(
    (details) => observer.handleResponseStarted(details),
    { urls: ['<all_urls>'] },
  );

  chrome.webRequest.onCompleted.addListener(
    (details) => {
      authHandler.clearRequest(details.requestId);
      observer.handleCompleted(details);
    },
    { urls: ['<all_urls>'] },
  );

  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      authHandler.clearRequest(details.requestId);
      observer.handleErrorOccurred(details);
    },
    { urls: ['<all_urls>'] },
  );

  chrome.webRequest.onAuthRequired.addListener(
    (details, callback) => {
      if (callback) {
        authHandler.handleAuthRequired(details, callback);
      }
    },
    { urls: ['<all_urls>'] },
    ['asyncBlocking'],
  );

  chrome.proxy.settings.onChange.addListener(async (details) => {
    await readyPromise;
    const value = details?.value as { mode?: string } | undefined;
    controlSnapshot = {
      levelOfControl:
        (details?.levelOfControl as ProxyControlSnapshot['levelOfControl']) ??
        controlSnapshot.levelOfControl,
      effectiveMode: value?.mode ?? 'system',
      rawValue: details?.value ?? null,
      updatedAt: Date.now(),
    };
    broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
    await refreshActiveTabBadge();
  });

  chrome.proxy.onProxyError.addListener(async (details) => {
    await readyPromise;
    const event: ProxyErrorEvent = {
      id: `perr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      error: details.error,
      details: details.details,
      fatal: details.fatal,
    };
    proxyErrors = [event, ...proxyErrors].slice(0, 100);
    await saveProxyErrors(proxyErrors);
    broadcast({ type: 'PROXY_ERROR', event });
    broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    observer.removeTab(tabId);
  });

  chrome.tabs.onActivated.addListener(async ({ tabId }) => {
    await readyPromise;
    await observer.updateBadgeForTab(tabId);
  });

  async function handleRpc(req: RpcRequest): Promise<RpcResult<unknown>> {
    await readyPromise;

    switch (req.type) {
      case 'GET_STATE': {
        controlSnapshot = await getControlSnapshot();
        return { ok: true, data: buildSnapshot() };
      }

      case 'UPDATE_CONFIG': {
        config = req.config;
        await saveConfig(config);
        await syncAndApplyProxy();
        observer.reattributeAllTraces();
        return { ok: true, data: buildSnapshot() };
      }

      case 'SET_ACTIVE_PROFILE': {
        if (!config.profiles.some((p) => p.id === req.profileId)) {
          return { ok: false, error: `配置 ${req.profileId} 不存在` };
        }
        config = { ...config, activeProfileId: req.profileId };
        await saveConfig(config);
        await syncAndApplyProxy();
        return { ok: true, data: buildSnapshot() };
      }

      case 'SET_CREDENTIALS': {
        credentialsByProfileId = await setProfileCredentials(
          req.profileId,
          req.credentials,
        );
        broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
        return { ok: true, data: buildSnapshot() };
      }

      case 'DELETE_CREDENTIALS': {
        credentialsByProfileId = await deleteProfileCredentials(req.profileId);
        broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
        return { ok: true, data: buildSnapshot() };
      }

      case 'ADD_SESSION_OVERRIDE': {
        const cleanHost = req.host.trim().toLowerCase();
        const filtered = sessionOverrides.filter(
          (ov) => ov.host.toLowerCase() !== cleanHost,
        );
        const next: SessionOverride = {
          id: `ov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          host: cleanHost,
          matchType: req.matchType,
          targetProfileId: req.targetProfileId,
          createdAt: Date.now(),
        };
        sessionOverrides = [next, ...filtered];
        await saveSessionOverrides(sessionOverrides);

        // If currently not on an auto_switch profile, switch to first auto_switch so override takes effect
        const currentProfile = config.profiles.find(
          (p) => p.id === config.activeProfileId,
        );
        if (currentProfile?.type !== 'auto_switch') {
          const autoProfile = config.profiles.find(
            (p): p is AutoSwitchProfile => p.type === 'auto_switch',
          );
          if (autoProfile) {
            config = { ...config, activeProfileId: autoProfile.id };
            await saveConfig(config);
          }
        }

        await syncAndApplyProxy();
        return { ok: true, data: buildSnapshot() };
      }

      case 'REMOVE_SESSION_OVERRIDE': {
        sessionOverrides = sessionOverrides.filter((ov) => ov.id !== req.id);
        await saveSessionOverrides(sessionOverrides);
        await syncAndApplyProxy();
        return { ok: true, data: buildSnapshot() };
      }

      case 'CLEAR_SESSION_OVERRIDES': {
        sessionOverrides = [];
        await saveSessionOverrides(sessionOverrides);
        await syncAndApplyProxy();
        return { ok: true, data: buildSnapshot() };
      }

      case 'ADD_QUICK_RULE': {
        let targetAuto = config.profiles.find(
          (p): p is AutoSwitchProfile =>
            p.id === config.activeProfileId && p.type === 'auto_switch',
        );
        if (!targetAuto) {
          targetAuto = config.profiles.find(
            (p): p is AutoSwitchProfile => p.type === 'auto_switch',
          );
        }
        if (!targetAuto) {
          return { ok: false, error: '未找到可用的智能分流配置' };
        }

        const cleanPattern = req.pattern.trim();
        const newRule = {
          id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          enabled: true,
          matchType: req.matchType,
          pattern: cleanPattern,
          targetProfileId: req.targetProfileId,
          note: req.note || '快速添加规则',
        };

        const updatedProfiles = config.profiles.map((p) => {
          if (p.id !== targetAuto.id || p.type !== 'auto_switch') return p;
          const remaining = p.rules.filter(
            (r) =>
              !(
                r.matchType === req.matchType &&
                r.pattern.trim().toLowerCase() === cleanPattern.toLowerCase()
              ),
          );
          return {
            ...p,
            rules: [newRule, ...remaining],
          };
        });

        config = {
          ...config,
          activeProfileId:
            req.activateAutoSwitch !== false
              ? targetAuto.id
              : config.activeProfileId,
          profiles: updatedProfiles,
        };
        await saveConfig(config);
        await syncAndApplyProxy();
        return { ok: true, data: buildSnapshot() };
      }

      case 'ADD_KNOWN_GATEWAY': {
        const filtered = config.knownGateways.filter(
          (g) => g.value.trim() !== req.gateway.value.trim(),
        );
        config = {
          ...config,
          knownGateways: [req.gateway, ...filtered],
        };
        await saveConfig(config);
        observer.reattributeAllTraces();
        broadcast({ type: 'STATE_CHANGED', state: buildSnapshot() });
        return { ok: true, data: buildSnapshot() };
      }

      case 'GET_TAB_TRACES': {
        return { ok: true, data: { traces: observer.getTabTraces(req.tabId) } };
      }

      case 'CLEAR_TAB_TRACES': {
        observer.clearTabTraces(req.tabId);
        broadcast({ type: 'TRACES_CLEARED', tabId: req.tabId });
        return { ok: true, data: { ok: true } };
      }

      case 'FETCH_REMOTE_PAC': {
        const res = await fetchRemotePac(req.url);
        return { ok: true, data: res };
      }

      case 'RUN_EXIT_PROBE': {
        const result = await runExitProbe(config.probeConfig);
        return { ok: true, data: result };
      }

      case 'OPEN_SIDEPANEL': {
        if (!chrome.sidePanel?.open) {
          return { ok: false, error: '当前浏览器不支持 Side Panel API' };
        }
        let windowId = req.windowId;
        if (windowId === undefined) {
          const [tab] = await chrome.tabs.query({
            active: true,
            currentWindow: true,
          });
          windowId = tab?.windowId;
        }
        if (windowId === undefined) {
          return { ok: false, error: '无法定位当前浏览器窗口' };
        }
        await chrome.sidePanel.open({ windowId });
        return { ok: true, data: { ok: true } };
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }
    const req = message as RpcRequest;
    // Ignore broadcast echoes
    if (
      req.type === ('STATE_CHANGED' as string) ||
      req.type === ('TRACE_UPDATED' as string) ||
      req.type === ('TRACES_CLEARED' as string) ||
      req.type === ('TAB_TRACES_REPLACED' as string) ||
      req.type === ('PROXY_ERROR' as string)
    ) {
      return false;
    }

    handleRpc(req)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  });
});
