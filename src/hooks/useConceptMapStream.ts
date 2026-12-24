import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiRequest, getAuthToken } from '../lib/api';
import type { ConceptMapResponse } from '../types';

export type LiveConnectionState = 'connecting' | 'live' | 'offline' | 'error';

export function useConceptMapStream(enabled = true) {
  const [conceptMap, setConceptMap] = useState<ConceptMapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<LiveConnectionState>('connecting');
  const [lastEventReason, setLastEventReason] = useState<string | null>(null);
  const [recentlyAdvancedIds, setRecentlyAdvancedIds] = useState<string[]>([]);

  const prevMasteryRef = useRef<Map<string, number>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);

  const applyConceptMap = useCallback((next: ConceptMapResponse, isUpdate: boolean) => {
    if (isUpdate && prevMasteryRef.current.size > 0) {
      const advanced: string[] = [];
      for (const node of next.nodes) {
        const prev = prevMasteryRef.current.get(node.id) ?? 0;
        if (node.masteryPercent > prev) {
          advanced.push(node.id);
        }
      }
      if (advanced.length > 0) {
        setRecentlyAdvancedIds(advanced);
        if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => {
          setRecentlyAdvancedIds([]);
        }, 4500);
      }
    }

    const nextMap = new Map<string, number>();
    for (const node of next.nodes) {
      nextMap.set(node.id, node.masteryPercent);
    }
    prevMasteryRef.current = nextMap;
    setConceptMap(next);
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<ConceptMapResponse>('/api/concept-map');
      applyConceptMap(data, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load concept progress.');
      setLoading(false);
    }
  }, [applyConceptMap]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let reconnectTimer: number | null = null;
    let controller: AbortController | null = null;

    const handleOffline = () => {
      if (!active) return;
      setConnectionState('offline');
      controller?.abort();
    };

    const handleOnline = () => {
      if (!active) return;
      setConnectionState('connecting');
      void connectStream();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    const connectStream = async () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
        setLoading(false);
        return;
      }

      controller?.abort();
      controller = new AbortController();
      setConnectionState('connecting');

      try {
        const headers = new Headers({
          Accept: 'text/event-stream',
          'X-Requested-With': 'XMLHttpRequest',
        });
        const token = getAuthToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);

        const res = await fetch(`${API_BASE_URL}/api/concept-map/stream`, {
          method: 'GET',
          headers,
          credentials: API_BASE_URL ? 'omit' : 'include',
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Stream unavailable (${res.status})`);
        }

        if (!active) return;
        setConnectionState('live');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const dataLine = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine.slice(5).trim()) as {
                type: string;
                reason?: string;
                conceptMap?: ConceptMapResponse;
              };
              if (parsed.conceptMap) {
                applyConceptMap(parsed.conceptMap, parsed.type === 'progress_update');
                if (parsed.reason) setLastEventReason(parsed.reason);
              }
            } catch {
              // Ignore malformed SSE frame
            }
          }
        }

        if (active && navigator.onLine) {
          setConnectionState('connecting');
          reconnectTimer = window.setTimeout(() => void connectStream(), 3000);
        }
      } catch (err) {
        if (!active) return;
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setConnectionState('offline');
        } else {
          setConnectionState('error');
          void refresh();
          reconnectTimer = window.setTimeout(() => void connectStream(), 5000);
        }
      }
    };

    void connectStream();

    return () => {
      active = false;
      controller?.abort();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [enabled, applyConceptMap, refresh]);

  return {
    conceptMap,
    loading,
    error,
    connectionState,
    lastEventReason,
    recentlyAdvancedIds,
    refresh,
  };
}
