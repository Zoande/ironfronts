import { wrappedDeltaX } from '../game/geometry';

interface Point { x: number; z: number }

const BATTLE_LINE_SPACING = 13;

/** Face the opponent from our side of contact, leaving room for the model hulls. */
export function battleLineSlot(index: number, kind: number): readonly [number, number] {
  const column = index % 4;
  const right = (Math.floor(column / 2) + .5) * BATTLE_LINE_SPACING * (column % 2 === 0 ? -1 : 1);
  const forward = -modelClearance(kind) - 3 - Math.floor(index / 4) * 17;
  return [right, forward];
}

function modelClearance(kind: number): number {
  return kind === 0 || kind === 7 ? 2 : 8;
}

/** The head stops at the limit and the rest of the column files in behind it. */
export function stoppedColumnOffset(
  origin: Point, limit: Point, dx: number, dz: number, offset: number, index: number, kind: number, width: number, nose = modelClearance(kind) + index * 9,
): number {
  const ahead = wrappedDeltaX(origin.x, limit.x, width) * dx + (limit.z - origin.z) * dz;
  return Math.min(offset, ahead - nose);
}
