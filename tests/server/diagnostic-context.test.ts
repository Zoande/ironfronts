import { describe, expect, it } from 'vitest';
import { browserDiagnostic, diagnosticId } from '../../apps/game-server/src/diagnostic-context';

describe('browser diagnostic correlation and redaction', () => {
  it('preserves the original browser session and sequence without recording arbitrary text', () => {
    expect(browserDiagnostic('command_sent', {
      browserSessionId: 'original-browser-session', eventSequence: 4, connectionAttempt: 2, clientMonotonicMs: 120.5,
      commandId: 'private-command-id', password: 'secret', ticket: 'secret', arbitraryMessage: 'secret',
    })).toEqual({
      browserSessionId: diagnosticId('original-browser-session'), eventSequence: 4, connectionAttempt: 2,
      clientMonotonicMs: 120.5, commandId: diagnosticId('private-command-id'),
    });
  });

  it('does not accept an unknown event as a way to inject sensitive fields', () => {
    expect(browserDiagnostic('token=secret', { eventSequence: 1 })).toBeUndefined();
  });
});
