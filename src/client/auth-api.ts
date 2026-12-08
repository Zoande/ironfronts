import type { CommanderProfile, ConnectResponse, GameLobby, SessionResponse } from '@ironfronts/protocol';
import { AuthApiError } from './api-error';

export const AUTH_URL = (import.meta.env.VITE_AUTH_URL as string | undefined)?.replace(/\/$/, '')
  ?? 'http://127.0.0.1:3001';

async function request<T>(pathname: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${AUTH_URL}${pathname}`, {
    credentials: 'include',
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const value: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = value !== null && typeof value === 'object' && 'error' in value && typeof value.error === 'string'
      ? value.error : `Request failed (${response.status}).`;
    const retryAfter = response.headers.get('retry-after');
    const retrySeconds = retryAfter === null ? NaN : Number(retryAfter);
    const retryAfterMs = retryAfter === null ? undefined
      : Number.isFinite(retrySeconds) ? Math.max(0, retrySeconds * 1_000)
      : Math.max(0, Date.parse(retryAfter) - Date.now());
    throw new AuthApiError(message, response.status, Number.isFinite(retryAfterMs) ? retryAfterMs : undefined);
  }
  if (value === undefined) throw new Error('The server returned an invalid response. Please try again shortly.');
  return value as T;
}

export const getSession = (): Promise<SessionResponse> => request('/v1/auth/session');
export const getCommanderProfile = (signal?: AbortSignal): Promise<CommanderProfile> => request('/v1/profile', { signal });
export const getGame = (gameId = 'world-at-war-2', signal?: AbortSignal): Promise<GameLobby> => request(`/v2/game?gameId=${encodeURIComponent(gameId)}`, { signal });
export const joinGame = (gameId: string, countryId: number): Promise<{ assignment: { gameId: string; countryId: number } }> =>
  request(`/v2/game/join?gameId=${encodeURIComponent(gameId)}`, { method: 'POST', body: JSON.stringify({ countryId }) });
export const connectGame = (gameId = 'world-at-war-2', signal?: AbortSignal): Promise<ConnectResponse> =>
  request(`/v2/game/connect?gameId=${encodeURIComponent(gameId)}`, { method: 'POST', body: '{}', signal });
export const logout = (): Promise<void> => request('/v1/auth/logout', { method: 'POST', body: '{}' });
export const login = (username: string, password: string): Promise<SessionResponse> =>
  request('/v1/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
export const register = (username: string, password: string): Promise<SessionResponse> =>
  request('/v1/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) });
