import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage, isPlanLimit } from './api';

/** Minimal data-fetching hook: GET `path` (re-runs when path changes). Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [error, setError] = useState<string | null>(null);
  const [planLimited, setPlanLimited] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<T>(path);
      if (id === seq.current) {
        setData(res.data);
        setPlanLimited(false);
      }
    } catch (e) {
      if (id === seq.current) {
        setError(errorMessage(e));
        setPlanLimited(isPlanLimit(e));
      }
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, planLimited, reload: load, setData };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
