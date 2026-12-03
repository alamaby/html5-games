import * as THREE from 'three';
import type { SolarZone, TileSnapshot, TileState } from './types';

/**
 * Ambang batas paparan surya (dot product antara worldNormal tile dan vektor matahari).
 * - Sunlit   (> +0.25): sudut datang cahaya kuat, optimal untuk fotosintesis namun mempercepat evaporasi.
 * - Twilight (-0.25..+0.25): pita batas siang-malam (terminator) yang stabil secara termal.
 * - Dark     (< -0.25): sisi bayangan dingin untuk konservasi air dan kondensasi es.
 */
export const SOLAR_ZONE_THRESHOLD = 0.25;

export function classifySolarZone(solarExposure: number): SolarZone {
  if (solarExposure > SOLAR_ZONE_THRESHOLD) {
    return 'Sunlit';
  }
  if (solarExposure < -SOLAR_ZONE_THRESHOLD) {
    return 'Dark';
  }
  return 'Twilight';
}

export class SolarSimulation {
  private readonly tiles: TileState[];
  private readonly sunDirection: THREE.Vector3;
  private readonly scratchNormal = new THREE.Vector3();

  constructor(tiles: TileState[], sunDirection: THREE.Vector3) {
    this.tiles = tiles;
    this.sunDirection = sunDirection.clone().normalize();
  }

  /**
   * Memperbarui nilai solarExposure (-1 s.d. 1) dan zona surya setiap tile
   * berdasarkan orientasi quaternion asteroid saat ini terhadap arah matahari tetap.
   */
  public updateSolarExposure(asteroidQuaternion: THREE.Quaternion): void {
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      this.scratchNormal.copy(tile.localNormal).applyQuaternion(asteroidQuaternion).normalize();
      const exposure = THREE.MathUtils.clamp(this.scratchNormal.dot(this.sunDirection), -1, 1);
      tile.solarExposure = exposure;
      tile.zone = classifySolarZone(exposure);
    }
  }

  public getTileSnapshot(tileId: number): TileSnapshot | null {
    const tile = this.tiles[tileId];
    if (!tile) {
      return null;
    }

    return {
      id: tile.id,
      solarExposure: tile.solarExposure,
      zone: tile.zone,
      temperature: tile.temperature,
      thermalState: tile.thermalState,
      moisture: tile.moisture,
      moistureRate: tile.moistureRate,
      nutrients: tile.nutrients,
      neighborIds: tile.neighborIds,
      plant: tile.plant
        ? {
            species: tile.plant.species,
            growth: tile.plant.growth,
            health: tile.plant.health,
            stage: tile.plant.stage,
            suitability: tile.plant.suitability,
            stressReason: tile.plant.stressReason,
            spreadTimer: tile.plant.spreadTimer,
            origin: tile.plant.origin,
          }
        : null,
    };
  }

  public getTileCount(): number {
    return this.tiles.length;
  }

  public getZoneCounts(): Record<SolarZone, number> {
    const counts: Record<SolarZone, number> = {
      Sunlit: 0,
      Twilight: 0,
      Dark: 0,
    };
    for (let i = 0; i < this.tiles.length; i++) {
      counts[this.tiles[i].zone]++;
    }
    return counts;
  }
}
