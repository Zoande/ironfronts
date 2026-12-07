import type { ArmyStack } from '../units/army';

export type AircraftMode = 'grounded' | 'airborne' | 'truck';
export type AirPoint = { x: number; z: number };
export type AirGroundOrder = AirPoint & { confirmed: number[] };
export type AirMission = { kind: 'transfer' | 'return'; provinceId: number }
  | { kind: 'attack'; targetArmyId: string; repeat: boolean };
export const AIRPLANE_TRUCK_SPEED = 100;
export const AIR_ENGAGEMENT_RADIUS = 15;

export interface AirFormation {
  mode: AircraftMode;
  homeProvinceId?: number;
  mission?: AirMission;
  queued?: AirMission;
  groundOrder?: AirGroundOrder;
  truckBaseId?: number;
  refuelRemaining?: number;
  refuelTotal?: number;
  lastError?: string;
}

export function isAirborne(army: ArmyStack): boolean {
  return army.air?.mode === 'airborne';
}
