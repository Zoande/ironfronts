import { HttpRequestError } from './http-errors';

/** Preserve game-rule conflicts, while distinguishing an outage from bad client input. */
export async function gameServiceRequest<T>(url: string, secret: string, init?: RequestInit): Promise<T> {
  const timeout = AbortSignal.timeout(5_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init, signal, redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}`, ...init?.headers },
    });
  } catch (cause) {
    throw new HttpRequestError(timeout.aborted || (cause instanceof Error && cause.name === 'TimeoutError') ? 504 : 503,
      'The campaign server is temporarily unavailable. Please try again shortly.', { cause });
  }
  // Upstream service credentials are unrelated to the browser's login. Never
  // forward their 401/403 as a reason to sign a player out.
  if (response.status >= 500 || response.status === 401 || response.status === 403 || response.status === 429) {
    await response.body?.cancel();
    throw new HttpRequestError(response.status === 504 ? 504 : 503,
      'The campaign server is temporarily unavailable. Please try again shortly.');
  }
  let value: unknown;
  try { value = await response.json(); }
  catch (cause) {
    throw new HttpRequestError(timeout.aborted ? 504 : 502,
      'The campaign server returned an invalid response. Please try again shortly.', { cause });
  }
  if (!response.ok) {
    const fields = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
    const message = typeof fields.reason === 'string' ? fields.reason
      : typeof fields.error === 'string' ? fields.error : 'Game server rejected the request.';
    throw new HttpRequestError(response.status, message);
  }
  return value as T;
}
