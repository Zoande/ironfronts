import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameServiceRequest } from '../../apps/auth-server/src/game-service-request';
import { HttpRequestError, publicRequestError } from '../../apps/auth-server/src/http-errors';

afterEach(() => vi.unstubAllGlobals());

describe('campaign service failures', () => {
  it('classifies connection refusal as unavailable instead of invalid player input', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(gameServiceRequest('http://127.0.0.1:3003/internal/v2/lobby', 'secret'))
      .rejects.toMatchObject({ status: 503, message: expect.stringContaining('temporarily unavailable') });
  });
  it('distinguishes upstream timeouts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Timed out', 'TimeoutError')));
    await expect(gameServiceRequest('http://127.0.0.1:3003/internal/v2/lobby', 'secret'))
      .rejects.toMatchObject({ status: 504 });
  });
  it.each([401, 403, 429, 500, 503])('does not turn internal HTTP %i into a browser login failure', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('internal failure', { status })));
    await expect(gameServiceRequest('http://127.0.0.1:3003/internal/v2/lobby', 'secret'))
      .rejects.toMatchObject({ status: 503 });
  });
  it('retains a real country-claim conflict and its safe reason', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ reason: 'Country already claimed.' }, { status: 409 })));
    await expect(gameServiceRequest('http://127.0.0.1:3003/internal/v2/join', 'secret'))
      .rejects.toMatchObject({ status: 409, message: 'Country already claimed.' });
  });
  it('classifies malformed upstream data separately from bad client requests', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>proxy failure</html>')));
    await expect(gameServiceRequest('http://127.0.0.1:3003/internal/v2/lobby', 'secret'))
      .rejects.toMatchObject({ status: 502 });
  });
  it('only exposes deliberately public error messages', () => {
    expect(publicRequestError(new Error('database connection credential=private')))
      .toEqual({ status: 500, message: 'Unexpected server error. Please try again shortly.' });
    expect(publicRequestError(new HttpRequestError(400, 'Unknown campaign.')))
      .toEqual({ status: 400, message: 'Unknown campaign.' });
  });
});
