import {
  CURRENT_CONFIG_VERSION,
  DIRECT_PROFILE,
  SYSTEM_PROFILE,
  createDefaultConfig,
} from '@/core/defaults';
import type {
  AppConfig,
  ProxyCredentials,
  ProxyErrorEvent,
  RequestTrace,
  SessionOverride,
} from '@/core/types';

const CONFIG_KEY = 'proxylens_config';
const CREDENTIALS_KEY = 'proxylens_credentials';
const SESSION_OVERRIDES_KEY = 'proxylens_session_overrides';
const SESSION_TRACES_KEY = 'proxylens_traces';
const SESSION_ERRORS_KEY = 'proxylens_proxy_errors';

function migrateConfig(raw: unknown): AppConfig {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const obj = raw as Partial<AppConfig>;
  const profiles = Array.isArray(obj.profiles)
    ? [...obj.profiles]
    : [...defaults.profiles];

  if (!profiles.some((p) => p.id === 'system')) {
    profiles.unshift({ ...SYSTEM_PROFILE });
  }
  if (!profiles.some((p) => p.id === 'direct')) {
    profiles.splice(1, 0, { ...DIRECT_PROFILE });
  }

  const validActive = profiles.some((p) => p.id === obj.activeProfileId)
    ? obj.activeProfileId!
    : 'system';

  return {
    version: CURRENT_CONFIG_VERSION,
    activeProfileId: validActive,
    profiles,
    knownGateways: Array.isArray(obj.knownGateways) ? obj.knownGateways : [],
    probeConfig: {
      ...defaults.probeConfig,
      ...(obj.probeConfig ?? {}),
    },
    onboardingCompleted: Boolean(obj.onboardingCompleted),
  };
}

export async function loadConfig(): Promise<AppConfig> {
  const res = await chrome.storage.local.get(CONFIG_KEY);
  const config = migrateConfig(res[CONFIG_KEY]);
  if (!res[CONFIG_KEY]) {
    await chrome.storage.local.set({ [CONFIG_KEY]: config });
  }
  return config;
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

export async function loadCredentialsMap(): Promise<
  Record<string, ProxyCredentials>
> {
  const res = await chrome.storage.local.get(CREDENTIALS_KEY);
  const val = res[CREDENTIALS_KEY];
  if (!val || typeof val !== 'object') return {};
  return val as Record<string, ProxyCredentials>;
}

export async function setProfileCredentials(
  profileId: string,
  credentials: ProxyCredentials,
): Promise<Record<string, ProxyCredentials>> {
  const current = await loadCredentialsMap();
  current[profileId] = credentials;
  await chrome.storage.local.set({ [CREDENTIALS_KEY]: current });
  return current;
}

export async function deleteProfileCredentials(
  profileId: string,
): Promise<Record<string, ProxyCredentials>> {
  const current = await loadCredentialsMap();
  delete current[profileId];
  await chrome.storage.local.set({ [CREDENTIALS_KEY]: current });
  return current;
}

export async function loadSessionOverrides(): Promise<SessionOverride[]> {
  const res = await chrome.storage.session.get(SESSION_OVERRIDES_KEY);
  const arr = res[SESSION_OVERRIDES_KEY];
  return Array.isArray(arr) ? (arr as SessionOverride[]) : [];
}

export async function saveSessionOverrides(
  overrides: SessionOverride[],
): Promise<void> {
  await chrome.storage.session.set({ [SESSION_OVERRIDES_KEY]: overrides });
}

export async function loadSessionTraces(): Promise<
  Record<string, RequestTrace[]>
> {
  const res = await chrome.storage.session.get(SESSION_TRACES_KEY);
  const val = res[SESSION_TRACES_KEY];
  if (!val || typeof val !== 'object') return {};
  return val as Record<string, RequestTrace[]>;
}

export async function saveSessionTraces(
  tracesByTab: Record<string, RequestTrace[]>,
): Promise<void> {
  await chrome.storage.session.set({ [SESSION_TRACES_KEY]: tracesByTab });
}

export async function loadProxyErrors(): Promise<ProxyErrorEvent[]> {
  const res = await chrome.storage.session.get(SESSION_ERRORS_KEY);
  const val = res[SESSION_ERRORS_KEY];
  return Array.isArray(val) ? (val as ProxyErrorEvent[]) : [];
}

export async function saveProxyErrors(
  events: ProxyErrorEvent[],
): Promise<void> {
  await chrome.storage.session.set({
    [SESSION_ERRORS_KEY]: events.slice(0, 100),
  });
}
