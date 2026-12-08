export const FACILITY_IDS = ['barracks', 'tankPlant', 'ordnance', 'shipyard', 'aircraftFactory'] as const;
export const BUILDING_IDS = [...FACILITY_IDS, 'airbase', 'missileSite', 'industry', 'recruitmentOffice', 'fort'] as const;

export type FacilityId = (typeof FACILITY_IDS)[number];
export type BuildingId = (typeof BUILDING_IDS)[number];
export type MilitaryBuildingId = FacilityId | 'airbase' | 'missileSite';

export const BUILDING_MAX_LEVEL = 5;
/** Old eight-tier effects retained at each of the five new levels. */
export const PREVIOUS_FACILITY_LEVEL_BY_TIER = [0, 1, 3, 5, 7, 8] as const;
