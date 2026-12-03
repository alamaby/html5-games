import * as THREE from 'three';

export type SolarZone = 'Sunlit' | 'Twilight' | 'Dark';

export type ThermalState = 'Frozen' | 'Cool' | 'Temperate' | 'Hot' | 'Scorching';

export type SurfaceOverlayMode = 'natural' | 'moisture' | 'temperature' | 'nutrients';

export type SimulationSpeed = 1 | 2 | 4;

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
}

export interface GlobalTelemetry {
  readonly averageMoisture: number;
  readonly averageTemperature: number;
  readonly averageNutrients: number;
  readonly zoneCounts: Record<SolarZone, number>;
  readonly isPaused: boolean;
  readonly speed: SimulationSpeed;
  readonly overlayMode: SurfaceOverlayMode;
}
