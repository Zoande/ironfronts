import type { ScenePreferences } from '../../graphics/scene-preferences';
import type { FrameRateCap, QualityLevel } from '../../graphics/quality';
import type { ArmyPanelCommand } from '../army';
import type { MapMode, NavId, TechnologyBranch } from '../ui-state';
import type { TreatyQuotes } from '../../game/treaty-rules';
import type { MarketCommandPayload, ProvinceQueueKind, TreatyCommandPayload } from '@ironfronts/protocol';

export interface GameUiActions {
  setMapMode(mode: MapMode): void;
  clearSelection(): void;
  setQuality(level: QualityLevel): void;
  setScene(change: Partial<ScenePreferences>): void;
  setFrameRateCap(cap: FrameRateCap): void;
  navSelect(id: NavId): void;
  selectDiplomacyCountry(countryId: number): void;
  openPlayerProfile(countryId: number): void;
  closePlayerProfile(): void;
  sendDiplomaticMessage(countryId: number, body: string): void;
  treatyTerritory?: import('../treaty-dialog').TreatyTerritoryPicker;
  treatyQuote(countryId: number): TreatyQuotes | undefined;
  submitTreaty(command: TreatyCommandPayload): Promise<{ ok: boolean; reason?: string }>;
  declareWar(countryId: number, countryName: string): void;
  respondResourceTrade(proposalId: string, accept: boolean): void;
  marketOrder(command: MarketCommandPayload): Promise<{ ok: boolean; reason?: string }>;
  dismissNotification(id: string): void;
  togglePause(open: boolean): void;
  returnToMenu(): void;
  requestDebugAccess?(): void;
  /** Arm map-click targeting for a strategic strike (the Warheads chip / N key). */
  armStrike?: () => void;
  focusSelected?: () => void;
  /** Re-centre the camera on a world point (locatable notifications). */
  focusWorld?: (x: number, z: number) => void;
  zoomMap?: (factor: number) => void;
  /** Selected-army orders. 'deselect' clears the selection. */
  armyCommand(command: ArmyPanelCommand): void;
  renameArmy(armyId: string, name: string): void;
  /** Queue a unit in the selected (own) province. */
  produceUnit(provinceId: number, unitTypeId: string): void;
  /** Queue a building in the selected province. */
  buildStructure(provinceId: number, buildingId: string): void;
  cancelProvinceOrder(provinceId: number, queue: ProvinceQueueKind, orderId: string): void;
  researchTechnology(branch: TechnologyBranch): void;
  /** Read-only authoritative presentation catalogue used by shared info dossiers. */
  unitInfo?(typeId: string): Record<string, unknown> | undefined;
  simulationSpeed?(track: import('../../game/session/simulation-speeds').SimulationSpeedTrack): number;
  buildingInfo?(buildingId: string): Record<string, unknown> | undefined;
}
export interface GameUiHandle {
  destroy(): void;
}
