import type { BuildingId } from '../game/building-ids';
import { FACILITY_ORDER, maxFacilityTier, type Facility } from '../../unit-art/scene/plots';
import { createIcon, type IconName } from './icons';
import { study } from './unit-portraits';

const BUILDING_ICON: Record<BuildingId, IconName> = {
  barracks: 'structure-barracks', tankPlant: 'structure-plant', ordnance: 'structure-ordnance',
  shipyard: 'structure-shipyard', airbase: 'structure-airbase', aircraftFactory: 'structure-aircraft-factory',
  missileSite: 'structure-missile', industry: 'structure-industry',
  recruitmentOffice: 'structure-recruitment-office', fort: 'structure-fort',
};

export function buildingStudy(id: string, level: number): string | undefined {
  const type = id as Facility;
  if (!FACILITY_ORDER.includes(type) || !Number.isInteger(level) || level < 1 || level > maxFacilityTier(type)) return;
  return `${type}-t${level}`;
}

export function createBuildingPortrait(id: string, level: number, label: string): HTMLElement {
  const fallback = () => createIcon(BUILDING_ICON[id as BuildingId] ?? 'structure-plant');
  const model = buildingStudy(id, level);
  return model ? study(model, label, fallback) : fallback();
}
