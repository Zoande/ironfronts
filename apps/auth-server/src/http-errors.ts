/** Errors whose status and message are safe to return to a public API client. */
export class HttpRequestError extends Error {
  constructor(readonly status: number, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HttpRequestError';
  }
}

export function publicRequestError(error: unknown): { status: number; message: string } {
  return error instanceof HttpRequestError
    ? { status: error.status, message: error.message }
    : { status: 500, message: 'Unexpected server error. Please try again shortly.' };
}
