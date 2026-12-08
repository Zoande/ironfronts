import { createHash } from 'node:crypto';
import type { CommandPayload } from '@ironfronts/protocol';

export function diagnosticId(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 20);
}

const commandFields = new Set([
  'provinceId', 'countryId', 'targetCountryId', 'x', 'z', 'amount', 'priceCents', 'durationDays',
  'waitMs', 'arrivalEpochMs', 'count', 'orderSerial', 'index', 'total', 'accept', 'enqueue',
]);
const commandEnums = new Set(['type', 'kind', 'stance', 'side', 'queue', 'branch', 'action', 'resource', 'buildingId']);
const commandIds = new Set(['armyId', 'targetArmyId', 'orderId', 'treatyId', 'proposalId', 'unitTypeId', 'typeId', 'amendId']);
const commandObjects = new Set(['target', 'attackTarget', 'schedule', 'batch']);
const commandArrays = new Set(['groups', 'armies', 'confirmedWarCountryIds', 'from', 'to', 'provinceIds']);

export function commandContext(command: CommandPayload): Record<string, unknown> {
  const collect = (value: object, depth: number): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (commandFields.has(key) && (typeof entry === 'number' || typeof entry === 'boolean')) result[key] = entry;
      else if (commandEnums.has(key) && typeof entry === 'string') result[key] = entry;
      else if (commandIds.has(key) && typeof entry === 'string') result[key] = diagnosticId(entry);
      else if (depth < 3 && Array.isArray(entry) && commandArrays.has(key)) {
        result[key] = entry.slice(0, 128).map(item =>
          typeof item === 'number' ? item : item && typeof item === 'object' ? collect(item, depth + 1) : null);
        if (entry.length > 128) result[key + 'Count'] = entry.length;
      } else if (depth < 3 && entry && typeof entry === 'object' && (commandObjects.has(key) || key === 'articles')) {
        result[key] = collect(entry, depth + 1);
      }
    }
    return result;
  };
  return collect(command, 0);
}

const clientEvents = new Set([
  'connection_attempt_started', 'connection_descriptor_failed', 'connection_descriptor_received', 'websocket_opened',
  'invalid_server_message', 'server_hello_received', 'baseline_applied', 'revision_mismatch', 'command_acknowledged',
  'server_error_received', 'websocket_error', 'websocket_closed', 'browser_health', 'connection_declared_stale',
  'reconnect_scheduled', 'resync_started', 'command_ack_timeout', 'command_sent', 'browser_uncaught_error',
  'browser_unhandled_rejection', 'browser_online', 'browser_offline', 'visibility_changed', 'pointer_input', 'wheel_input',
]);
const clientFields = new Set([
  'attempt', 'milliseconds', 'bytes', 'revision', 'fromRevision', 'expectedRevision', 'protocolVersion', 'countryId',
  'readyState', 'wasClean', 'connectedMilliseconds', 'lastMessageAgeMilliseconds', 'pendingCommands', 'receivedMessages',
  'receivedDeltas', 'mainThreadDelayMilliseconds', 'online', 'delayMilliseconds', 'timeoutMilliseconds', 'ok', 'code',
  'appliedRevision', 'line', 'column', 'x', 'y', 'deltaX', 'deltaY', 'canvasTarget', 'armyCount',
  'eventSequence', 'connectionAttempt', 'clientMonotonicMs', 'status',
]);

export function browserDiagnostic(event: string, fields: Record<string, unknown> | undefined) {
  if (!clientEvents.has(event)) return undefined;
  const context: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (clientFields.has(key) && (typeof value === 'number' || typeof value === 'boolean')) context[key] = value;
    else if ((key === 'commandId' || key === 'browserSessionId') && typeof value === 'string') context[key] = diagnosticId(value);
    else if (key === 'visibility' && (value === 'visible' || value === 'hidden')) context[key] = value;
    else if (key === 'pointerType' && (value === 'mouse' || value === 'touch' || value === 'pen')) context[key] = value;
  }
  return context;
}
