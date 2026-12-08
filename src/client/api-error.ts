/** HTTP status survives the API boundary so connection policy can distinguish login from outages. */
export class AuthApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfterMs?: number) {
    super(message);
    this.name = 'AuthApiError';
  }
}
