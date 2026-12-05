import { useCallback, useEffect, useState } from 'react';
import type { RequestTrace } from '@/core/types';
import type {
  BackgroundBroadcastEvent,
  ExtensionStateSnapshot,
  RpcRequest,
  RpcResponseMap,
  RpcResult,
} from './rpc';

export async function sendRpc<T extends RpcRequest['type']>(
  request: Extract<RpcRequest, { type: T }>,
): Promise<RpcResponseMap[T]> {
  const res = (await chrome.runtime.sendMessage(request)) as RpcResult<
    RpcResponseMap[T]
  >;
  if (!res) {
    throw new Error('后台服务无响应');
  }
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export function useExtensionState() {
  const [state, setState] = useState<ExtensionStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await sendRpc({ type: 'GET_STATE' });
      setState(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();

    const listener = (message: unknown) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return;
      }
      const ev = message as BackgroundBroadcastEvent;
      if (ev.type === 'STATE_CHANGED') {
        setState(ev.state);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [refresh]);

  return { state, loading, error, refresh, setState };
}

export function useTabTraces(tabId: number | null, paused = false) {
  const [traces, setTraces] = useState<RequestTrace[]>([]);

  const reload = useCallback(async () => {
    if (tabId === null || tabId < 0) {
      setTraces([]);
      return;
    }
    try {
      const res = await sendRpc({ type: 'GET_TAB_TRACES', tabId });
      setTraces(res.traces);
    } catch {
      // ignore transient error
    }
  }, [tabId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (tabId === null || tabId < 0) return;

    const listener = (message: unknown) => {
      if (paused) return;
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return;
      }
      const ev = message as BackgroundBroadcastEvent;
      if (ev.type === 'TRACE_UPDATED' && ev.tabId === tabId) {
        setTraces((prev) => {
          const idx = prev.findIndex((t) => t.requestId === ev.trace.requestId);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = ev.trace;
            return copy;
          }
          const next = [...prev, ev.trace];
          return next.length > 200 ? next.slice(-200) : next;
        });
      } else if (ev.type === 'TRACES_CLEARED' && ev.tabId === tabId) {
        setTraces([]);
      } else if (ev.type === 'TAB_TRACES_REPLACED' && ev.tabId === tabId) {
        setTraces(ev.traces);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [tabId, paused]);

  return { traces, reload, setTraces };
}
