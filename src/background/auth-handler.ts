import type { AppConfig, ProxyCredentials } from '@/core/types';

export class AuthHandler {
  private retryCounts = new Map<string, number>();

  constructor(
    private getAuthContext: () => {
      config: AppConfig;
      credentialsByProfileId: Record<string, ProxyCredentials>;
    },
  ) {}

  handleAuthRequired(
    details: chrome.webRequest.WebAuthenticationChallengeDetails,
    callback: (response: chrome.webRequest.BlockingResponse) => void,
  ): void {
    if (!details.isProxy) {
      callback({});
      return;
    }

    const attempts = (this.retryCounts.get(details.requestId) ?? 0) + 1;
    this.retryCounts.set(details.requestId, attempts);

    if (attempts > 2) {
      this.retryCounts.delete(details.requestId);
      callback({});
      return;
    }

    const { config, credentialsByProfileId } = this.getAuthContext();
    const challengerHost = details.challenger.host.toLowerCase();
    const challengerPort = details.challenger.port;

    for (const profile of config.profiles) {
      if (profile.type !== 'fixed_servers' || !profile.requiresAuth) continue;
      const creds = credentialsByProfileId[profile.id];
      if (!creds?.username) continue;

      const servers = [
        profile.singleProxy,
        profile.perScheme?.http,
        profile.perScheme?.https,
        profile.perScheme?.fallback,
      ].filter(Boolean);

      const matched = servers.some(
        (srv) =>
          srv &&
          srv.host.trim().toLowerCase() === challengerHost &&
          Number(srv.port) === Number(challengerPort),
      );

      if (matched) {
        callback({
          authCredentials: {
            username: creds.username,
            password: creds.password,
          },
        });
        return;
      }
    }

    callback({});
  }

  clearRequest(requestId: string): void {
    this.retryCounts.delete(requestId);
  }
}
