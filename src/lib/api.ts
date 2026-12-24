let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  headers.set('X-Requested-With', 'XMLHttpRequest');

  const token = inMemoryToken;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const targetUrl = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const res = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: API_BASE_URL ? 'omit' : 'include',
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (res.status === 401 && unauthorizedHandler && path !== '/api/auth/me') {
    unauthorizedHandler();
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : typeof data === 'object' && data !== null && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function downloadProtectedFile(
  path: string
): Promise<{ blob: Blob; filename: string | null; contentType: string }> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');

  const token = inMemoryToken;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const targetUrl = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers,
    credentials: API_BASE_URL ? 'omit' : 'include',
  });

  if (res.status === 401 && unauthorizedHandler && path !== '/api/auth/me') {
    unauthorizedHandler();
  }

  const contentType = res.headers.get('Content-Type') || '';
  if (!res.ok) {
    const text = await res.text();
    let errMsg = `Request failed with status ${res.status}`;
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: string; detail?: string };
        errMsg = parsed.error || parsed.detail || errMsg;
      } catch {
        errMsg = text;
      }
    }
    throw new Error(errMsg);
  }

  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const blob = await res.blob();
  return {
    blob,
    filename: match?.[1] || null,
    contentType,
  };
}
