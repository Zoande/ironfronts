/** Bound oblique views in actual world units. The last portion of the
 * visible range is pure haze. Nothing in that band is a ground target. */
const LAND_BASE = 1340;
const LAND_SCALE = 7;
const SCENE_BASE = 607;
const SCENE_SCALE = 2.67;
export const terrainRange = (zoom:number) => LAND_BASE + zoom*LAND_SCALE;
export const sceneryRange = (zoom:number) => SCENE_BASE + zoom*SCENE_SCALE;

export const horizonWgsl = /* wgsl */ `
fn terrainRange() -> f32 { return ${LAND_BASE}. + uniforms.interaction.y * ${LAND_SCALE}.; }
fn sceneryRange() -> f32 { return ${SCENE_BASE}. + uniforms.interaction.y * ${SCENE_SCALE}; }
`;
