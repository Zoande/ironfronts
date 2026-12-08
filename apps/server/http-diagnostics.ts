import type { IncomingMessage, ServerResponse } from 'node:http';

export function requestRoute(request: IncomingMessage, routes: ReadonlySet<string>): string {
  const route = request.url?.split('?', 1)[0] ?? '';
  return routes.has(route) ? route : 'unknown';
}

export function observeResponse(
  request: IncomingMessage, response: ServerResponse, route: string,
  report: (fields: Record<string, unknown>, completed: boolean) => void,
): void {
  const started = performance.now();
  const method = ['GET', 'POST', 'OPTIONS', 'HEAD'].includes(request.method ?? '') ? request.method : 'other';
  const record = (completed: boolean): void => report({
    route, method, status: response.headersSent || completed ? response.statusCode : null,
    durationMs: performance.now() - started, completed,
  }, completed);
  response.once('finish', () => record(true));
  response.once('close', () => { if (!response.writableFinished) record(false); });
}
