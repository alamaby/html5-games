import * as THREE from 'three';

export type SolarZone = 'Sunlit' | 'Twilight' | 'Dark';

export interface TileGeometryData {
  readonly id: number;
  readonly vertices: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly localCenter: THREE.Vector3;
  readonly localNormal: THREE.Vector3;
  readonly neighborIds: readonly number[];
}

export interface TileState extends TileGeometryData {
  moisture: number;
  nutrients: number;
  solarExposure: number;
  zone: SolarZone;
}

export interface TileSnapshot {
  readonly id: number;
  readonly solarExposure: number;
  readonly zone: SolarZone;
  readonly moisture: number;
  readonly nutrients: number;
  readonly neighborIds: readonly number[];
}
