export class ApiError extends Error {
  constructor(public readonly status: number, public readonly detail: string) {
    super(detail);
  }
}

export function apiOrigin(value = process.env.EXPO_PUBLIC_WORKSPACE_API_ORIGIN): string | null {
  try {
    const candidate = value?.trim() ?? '';
    if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/?$/i.test(candidate)) return null;
    const url = new URL(candidate);
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password &&
        url.pathname === '/' && !url.search && !url.hash) {
      return url.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export async function request<T>(
  origin: string,
  path: string,
  options: RequestInit,
  read: (response: Response) => Promise<T>,
  timeoutMs = 15_000,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(origin + '/api/v1' + path, {
      ...options,
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, typeof body?.detail === 'string' ? body.detail : '');
    }
    return await read(response);
  } finally {
    clearTimeout(timeout);
  }
}
