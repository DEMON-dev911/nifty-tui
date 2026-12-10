import { useCallback, useEffect, useRef } from 'react';
import { useOptionChainStore } from '../store/useOptionChainStore';

export function buildEndpointUrl(apiBaseUrl: string, expiry: string, refresh = false): string {
  const trimmed = apiBaseUrl.trim() || '/api/option-chain';
  const separator = trimmed.includes('?') ? '&' : '?';
  let url = `${trimmed}${separator}expiry=${encodeURIComponent(expiry)}`;
  if (refresh) {
    url += '&refresh=1';
  }
  return url;
}

/**
 * Polls the Axum backend (/api/option-chain) and connects to Server-Sent Events (/api/stream)
 * for sub-millisecond, real-time live ticks.
 */
export function useOptionChainPoller() {
  const feedMode = useOptionChainStore((s) => s.feedMode);
  const apiBaseUrl = useOptionChainStore((s) => s.apiBaseUrl);
  const pollIntervalSec = useOptionChainStore((s) => s.pollIntervalSec);
  const isPollingPaused = useOptionChainStore((s) => s.isPollingPaused);

  const abortRef = useRef<AbortController | null>(null);
  const sseRef = useRef<EventSource | null>(null);

  const pollOnce = useCallback(async (manual = false) => {
    const store = useOptionChainStore.getState();
    if (store.isPollingPaused && !manual) return;

    if (store.feedMode === 'simulation') {
      store.stepSimulationTick(store.isPollingPaused ? 'paused' : 'simulated', null);
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 6000);

    store.setFetching(true);
    try {
      const url = buildEndpointUrl(store.apiBaseUrl, store.selectedExpiry, manual);
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${store.apiBaseUrl}`);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(`Expected JSON response from ${store.apiBaseUrl}`);
      }

      const payload: unknown = await response.json();
      const accepted = store.applyLivePayload(payload);
      if (!accepted) {
        store.recordPollFailure(
          'Backend returned empty or invalid rows — retaining last valid snapshot.',
          false
        );
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' && !manual) {
        return;
      }
      const reason =
        err instanceof Error ? err.message : 'Unable to reach option chain backend';
      const hasPriorLiveSuccess = Boolean(useOptionChainStore.getState().lastBackendSuccessAt);
      store.recordPollFailure(
        hasPriorLiveSuccess
          ? `Feed interrupted (${reason}) — holding last valid snapshot.`
          : `Backend unreachable (${reason}) — running 101-strike simulation fallback.`,
        !hasPriorLiveSuccess
      );
    } finally {
      window.clearTimeout(timeoutId);
      useOptionChainStore.getState().setFetching(false);
    }
  }, []);

  // Connect to SSE stream (/api/stream) when in live mode for instant zero-latency updates
  useEffect(() => {
    if (feedMode !== 'live' || isPollingPaused) {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      return;
    }

    let streamUrl = '/api/stream';
    if (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://')) {
      try {
        const parsed = new URL(apiBaseUrl);
        streamUrl = `${parsed.origin}/api/stream`;
      } catch {
        streamUrl = '/api/stream';
      }
    }

    try {
      const sse = new EventSource(streamUrl);
      sseRef.current = sse;

      sse.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          useOptionChainStore.getState().applyLivePayload(payload);
        } catch {
          // Ignore parse errors on ping/keepalive comments
        }
      };

      sse.onerror = () => {
        // Fallback silently to polling on SSE connection drops
        sse.close();
        sseRef.current = null;
      };
    } catch {
      // EventSource not supported or URL error; fallback poller handles it
    }

    return () => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };
  }, [feedMode, apiBaseUrl, isPollingPaused]);

  // Regular backup poll timer (ensures fresh data if SSE is closed or in simulation mode)
  useEffect(() => {
    if (isPollingPaused) return;

    if (feedMode === 'live') {
      void pollOnce(false);
    }

    const intervalMs = Math.max(1000, pollIntervalSec * 1000);
    const id = window.setInterval(() => {
      void pollOnce(false);
    }, intervalMs);

    return () => {
      window.clearInterval(id);
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [feedMode, pollIntervalSec, isPollingPaused, pollOnce]);

  return { pollOnce };
}
