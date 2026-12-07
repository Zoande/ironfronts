import { GAME_PACE } from './pacing';

export const SIMULATION_SPEED_TRACKS = ['movement', 'training', 'construction', 'combat', 'research', 'resources'] as const;
export type SimulationSpeedTrack = typeof SIMULATION_SPEED_TRACKS[number];
export type SimulationSpeeds = Readonly<Record<SimulationSpeedTrack, number>>;

export const DEFAULT_SIMULATION_SPEEDS: SimulationSpeeds = Object.freeze({
  movement: 30, training: 2, construction: 7, combat: 6, research: 1, resources: 3,
});

export function uniformSimulationSpeeds(speed: number): SimulationSpeeds {
  return { movement: speed, training: speed, construction: speed, combat: speed, research: speed, resources: speed };
}

export function realSecondsForHours(hours: number, speed: number): number {
  return hours / (GAME_PACE.clock.simulationHoursPerRealSecond * speed);
}
