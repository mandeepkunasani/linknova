import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import { useAuth } from '../store/auth';

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:4000';

export const api = axios.create({ baseURL: `${API_URL}/api`, withCredentials: true, timeout: 20000 });

api.interceptors.request.use((config) => {
  const token = useAuth.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshing: Promise<string | null> | null = null;
/** Single-flight refresh so parallel 401s trigger one rotation. */
export function refreshAccessToken() {
  refreshing ??= axios
    .post(`${API_URL}/api/auth/refresh`, null, { withCredentials: true })
    .then((r) => {
      useAuth.getState().setSession(r.data);
      return r.data.accessToken as string;
    })
    .catch(() => null)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

api.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const original = error.config as AxiosRequestConfig & { _retried?: boolean };
    if (error.response?.status === 401 && original && !original._retried && !original.url?.includes('/auth/')) {
      original._retried = true;
      const token = await refreshAccessToken();
      if (token) {
        original.headers = { ...(original.headers ?? {}), Authorization: `Bearer ${token}` };
        return api(original);
      }
      useAuth.getState().clear();
    }
    return Promise.reject(error);
  },
);

export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: { feature?: string; reasons?: string[] } };
}

export function errorMessage(e: unknown, fallback = 'Something went wrong') {
  if (axios.isAxiosError(e)) {
    const data = e.response?.data as ApiErrorBody | undefined;
    if (data?.error?.message) return data.error.message;
    if (!e.response) return 'Cannot reach the server. Is the backend running?';
  }
  return fallback;
}

export const isPlanLimit = (e: unknown) => axios.isAxiosError(e) && e.response?.status === 402;

/** Authenticated file download (CSV / PNG / SVG). */
export async function download(path: string, fallbackName: string) {
  const res = await api.get(path, { responseType: 'blob' });
  const cd = (res.headers['content-disposition'] as string | undefined) ?? '';
  const name = cd.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
