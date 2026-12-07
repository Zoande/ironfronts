import type { ArmyStack } from '../units/army';

export type AircraftMode = 'grounded' | 'airborne' | 'truck';

export interface AirFormation {
  mode: AircraftMode;
  homeProvinceId?: number;
}

export function isAirborne(army: ArmyStack): boolean {
  return army.air?.mode === 'airborne';
}
