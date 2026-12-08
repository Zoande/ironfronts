export const FACILITY_IDS = ['barracks', 'tankPlant', 'ordnance', 'shipyard', 'aircraftFactory'] as const;
export const BUILDING_IDS = [...FACILITY_IDS, 'airbase', 'missileSite', 'industry', 'recruitmentOffice', 'fort'] as const;

export type FacilityId = (typeof FACILITY_IDS)[number];
export type BuildingId = (typeof BUILDING_IDS)[number];
export type MilitaryBuildingId = FacilityId | 'airbase' | 'missileSite';
