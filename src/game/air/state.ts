import type { ArmyStack } from '../units/army';

export type AircraftMode = 'grounded' | 'airborne' | 'truck';
export type AirPoint = { x: number; z: number };
export type AirMission = { kind: 'transfer' | 'return'; provinceId: number };

export interface AirFormation {
  mode: AircraftMode;
  homeProvinceId?: number;
  mission?: AirMission;
  queued?: AirMission;
  refuelRemaining?: number;
  refuelTotal?: number;
  lastError?: string;
}

export function isAirborne(army: ArmyStack): boolean {
  return army.air?.mode === 'airborne';
}
