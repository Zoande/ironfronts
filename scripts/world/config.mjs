import { readGeneratedMapConfig } from './mapmaker-source.mjs';

const europe = process.env.MAP_KIND === 'europe';
export const GENERATED_MAP = readGeneratedMapConfig(process.env.MAPMAKER_MATERIAL);
const authored = GENERATED_MAP?.manifest;
export const WORLD_WIDTH = authored?.width ?? (europe ? 5_935 : 13_562);
export const WORLD_HEIGHT = authored?.height ?? (europe ? 3_950 : 7_000);
export const ID_WIDTH = authored?.idWidth ?? 4_096;
export const ID_HEIGHT = Math.round(ID_WIDTH * WORLD_HEIGHT / WORLD_WIDTH);
export const FIELD_WIDTH = authored?.fieldWidth ?? 2_048;
export const FIELD_HEIGHT = Math.round(FIELD_WIDTH * WORLD_HEIGHT / WORLD_WIDTH);
export const SEED = authored?.seed ?? 0x49f2a631;
