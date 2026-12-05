import { ApiError, request } from './api';

export type Profile = { name: string; username: string };

export type Session = { accessToken: string; refreshToken: string; user: Profile };

async function readSession(response: Response): Promise<Session> {
  const session = await response.json();
  if (typeof session?.accessToken !== 'string' || !session.accessToken ||
      typeof session.refreshToken !== 'string' || !session.refreshToken ||
      typeof session.user?.name !== 'string' || typeof session.user.username !== 'string') {
    throw new Error('Invalid Workspace session response');
  }
  return session;
}

export function signIn(origin: string, username: string, password: string, totpCode?: string): Promise<Session> {
  return request(origin, '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, totpCode, deviceLabel: 'Yuksalish iPhone' }),
  }, readSession);
}

export function refreshSession(origin: string, refreshToken: string): Promise<Session> {
  return request(origin, '/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  }, readSession);
}

export async function signOut(origin: string, session: Session, updateSession: (session: Session) => Promise<void>) {
  const revoke = (accessToken: string) => request(origin, '/auth/logout', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + accessToken },
  }, async () => {});
  try {
    await revoke(session.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    try {
      const refreshed = await refreshSession(origin, session.refreshToken);
      await updateSession(refreshed);
      await revoke(refreshed.accessToken);
    } catch (refreshError) {
      if (!(refreshError instanceof ApiError) || refreshError.status !== 401) throw refreshError;
    }
  }
}
