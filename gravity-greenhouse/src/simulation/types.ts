import * as THREE from 'three';

export type SolarZone = 'Sunlit' | 'Twilight' | 'Dark';

export type ThermalState = 'Frozen' | 'Cool' | 'Temperate' | 'Hot' | 'Scorching';

export type SurfaceOverlayMode = 'natural' | 'moisture' | 'temperature' | 'nutrients';

export type SimulationSpeed = 1 | 2 | 4;

export type FloraSpeciesId = 'sunbloom' | 'twilight_moss' | 'frost_fern';

export type PlantStage = 'Sprout' | 'Growing' | 'Mature' | 'Withered';

export interface PlantState {
  readonly species: FloraSpeciesId;
  growth: number;
  health: number;
  stage: PlantStage;
  suitability: number;
  stressReason: string | null;
  spreadTimer: number;
  witherTimer: number;
  readonly origin: 'planted' | 'spread';
}

export interface PlantSnapshot {
  readonly species: FloraSpeciesId;
  readonly growth: number;
  readonly health: number;
  readonly stage: PlantStage;
  readonly suitability: number;
  readonly stressReason: string | null;
  readonly spreadTimer: number;
  readonly origin: 'planted' | 'spread';
}

export interface TileGeometryData {
  readonly id: number;
  readonly vertices: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly localCenter: THREE.Vector3;
  readonly localNormal: THREE.Vector3;
  readonly neighborIds: readonly number[];
  readonly rockJitter: number;
}

export interface TileState extends TileGeometryData {
  moisture: number;
  moistureRate: number;
  nutrients: number;
  temperature: number;
  thermalState: ThermalState;
  solarExposure: number;
  zone: SolarZone;
  plant: PlantState | null;
}

export interface TileSnapshot {
  readonly id: number;
  readonly solarExposure: number;
  readonly zone: SolarZone;
  readonly temperature: number;
  readonly thermalState: ThermalState;
  readonly moisture: number;
  readonly moistureRate: number;
  readonly nutrients: number;
  readonly neighborIds: readonly number[];
  readonly plant: PlantSnapshot | null;
}

export interface FloraInventorySnapshot {
  readonly seeds: Readonly<Record<FloraSpeciesId, number>>;
  readonly biomass: number;
  readonly activePlants: number;
  readonly maturePlants: number;
  readonly totalHarvested: number;
  readonly totalSpread: number;
  readonly selectedSpecies: FloraSpeciesId;
}

export interface FloraEvent {
  readonly kind: 'planted' | 'harvested' | 'spread' | 'withered' | 'composted';
  readonly tileId: number;
  readonly species: FloraSpeciesId;
  readonly message: string;
}

export interface GlobalTelemetry {
  readonly averageMoisture: number;
  readonly averageTemperature: number;
  readonly averageNutrients: number;
  readonly zoneCounts: Record<SolarZone, number>;
  readonly isPaused: boolean;
  readonly speed: SimulationSpeed;
  readonly overlayMode: SurfaceOverlayMode;
  readonly flora: FloraInventorySnapshot;
}
