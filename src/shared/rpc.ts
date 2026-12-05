import type {
  AppConfig,
  KnownGateway,
  ProbeResult,
  ProxyControlSnapshot,
  ProxyCredentials,
  ProxyErrorEvent,
  RequestTrace,
  RouteWarning,
  RuleMatchType,
  SessionOverride,
} from '@/core/types';

export interface ExtensionStateSnapshot {
  config: AppConfig;
  controlSnapshot: ProxyControlSnapshot;
  sessionOverrides: SessionOverride[];
  proxyErrors: ProxyErrorEvent[];
  compiledPacPreview: {
    script: string;
    warnings: RouteWarning[];
    updatedAt: number;
  } | null;
  credentialProfileIds: string[];
}

export type RpcRequest =
  | { type: 'GET_STATE' }
  | { type: 'UPDATE_CONFIG'; config: AppConfig }
  | { type: 'SET_ACTIVE_PROFILE'; profileId: string }
  | {
      type: 'SET_CREDENTIALS';
      profileId: string;
      credentials: ProxyCredentials;
    }
  | { type: 'DELETE_CREDENTIALS'; profileId: string }
  | {
      type: 'ADD_SESSION_OVERRIDE';
      host: string;
      matchType: 'domain_suffix' | 'exact_host';
      targetProfileId: string;
    }
  | { type: 'REMOVE_SESSION_OVERRIDE'; id: string }
  | { type: 'CLEAR_SESSION_OVERRIDES' }
  | {
      type: 'ADD_QUICK_RULE';
      pattern: string;
      matchType: RuleMatchType;
      targetProfileId: string;
      note?: string;
      activateAutoSwitch?: boolean;
    }
  | { type: 'ADD_KNOWN_GATEWAY'; gateway: KnownGateway }
  | { type: 'GET_TAB_TRACES'; tabId: number }
  | { type: 'CLEAR_TAB_TRACES'; tabId: number }
  | { type: 'FETCH_REMOTE_PAC'; url: string }
  | { type: 'RUN_EXIT_PROBE' }
  | { type: 'OPEN_SIDEPANEL'; windowId?: number };

export type RpcResponseMap = {
  GET_STATE: ExtensionStateSnapshot;
  UPDATE_CONFIG: ExtensionStateSnapshot;
  SET_ACTIVE_PROFILE: ExtensionStateSnapshot;
  SET_CREDENTIALS: ExtensionStateSnapshot;
  DELETE_CREDENTIALS: ExtensionStateSnapshot;
  ADD_SESSION_OVERRIDE: ExtensionStateSnapshot;
  REMOVE_SESSION_OVERRIDE: ExtensionStateSnapshot;
  CLEAR_SESSION_OVERRIDES: ExtensionStateSnapshot;
  ADD_QUICK_RULE: ExtensionStateSnapshot;
  ADD_KNOWN_GATEWAY: ExtensionStateSnapshot;
  GET_TAB_TRACES: { traces: RequestTrace[] };
  CLEAR_TAB_TRACES: { ok: true };
  FETCH_REMOTE_PAC: { script: string; fetchedAt: number };
  RUN_EXIT_PROBE: ProbeResult;
  OPEN_SIDEPANEL: { ok: true };
};

export type RpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type BackgroundBroadcastEvent =
  | { type: 'STATE_CHANGED'; state: ExtensionStateSnapshot }
  | { type: 'TRACE_UPDATED'; tabId: number; trace: RequestTrace }
  | { type: 'TRACES_CLEARED'; tabId: number }
  | { type: 'TAB_TRACES_REPLACED'; tabId: number; traces: RequestTrace[] }
  | { type: 'PROXY_ERROR'; event: ProxyErrorEvent };
