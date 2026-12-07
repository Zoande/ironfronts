import type { ServerMessage } from '@ironfronts/protocol';
import type { GameplayConnection } from './gameplay-gateway';

type Baseline = Extract<ServerMessage, { type: 'baseline' }>;

/** A refused baseline must be retried before any delta can depend on it. */
export function deliverBaseline(
  connection: GameplayConnection,
  baseline: Baseline,
  send: (connection: GameplayConnection, message: ServerMessage) => boolean,
): boolean {
  connection.pendingBaseline = baseline;
  if (!send(connection, baseline)) return false;
  connection.projection = baseline.state;
  connection.revision = baseline.revision;
  delete connection.pendingBaseline;
  return true;
}
