/** Shared transport contract; command batches must fit one WebSocket message. */
export const GAMEPLAY_MAX_PAYLOAD_BYTES = 32_768;
/** Includes worst-case JSON escaping of 100-character army identifiers. */
export const MAX_DELAY_ARMIES_PER_COMMAND = 32;
export const MAX_DELAY_ARMIES_PER_BATCH = 10_000;
export const MAX_DELAY_BATCH_PARTS = Math.ceil(MAX_DELAY_ARMIES_PER_BATCH / MAX_DELAY_ARMIES_PER_COMMAND);
