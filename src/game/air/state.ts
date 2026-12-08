import type { ArmyStack } from '../units/army';

export type AircraftMode = 'grounded' | 'airborne' | 'truck';
export type AirPoint = { x: number; z: number };
export type AirGroundOrder = AirPoint & { confirmed: number[] };
export type AirMission = { kind: 'transfer' | 'return' | 'divert'; provinceId: number }
  | { kind: 'attack'; targetArmyId: string; repeat: boolean }
  | { kind: 'patrol'; center: AirPoint };
export const AIRPLANE_TRUCK_SPEED = 100;
export const AIR_ENGAGEMENT_RADIUS = 15;
export const AIR_PATROL_RADIUS = 100;
export const AIR_PATROL_MULTIPLIER = 0.15;
export const FIGHTER_AIR_PATROL_MULTIPLIER = 0.25;

export interface AirFormation {
  mode: AircraftMode;
  homeProvinceId?: number;
  mission?: AirMission;
  queued?: AirMission;
  groundOrder?: AirGroundOrder;
  truckBaseId?: number;
  stranded?: boolean;
  refuelRemaining?: number;
  refuelTotal?: number;
  lastError?: string;
}

export function isAirborne(army: ArmyStack): boolean {
  return army.air?.mode === 'airborne';
}
