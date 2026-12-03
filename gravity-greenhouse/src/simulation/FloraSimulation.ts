import * as THREE from 'three';
import {
  FLORA_CATALOG,
  FLORA_SPECIES_ORDER,
  evaluateTileSuitability,
} from './FloraCatalog';
import type {
  FloraEvent,
  FloraInventorySnapshot,
  FloraSpeciesId,
  PlantStage,
  PlantState,
  TileState,
} from './types';

export interface FloraActionResult {
  readonly ok: boolean;
  readonly event?: FloraEvent;
  readonly error?: string;
}

const HEALTHY_SUITABILITY_THRESHOLD = 0.45;
const SPREAD_SUITABILITY_THRESHOLD = 0.55;
const SPREAD_RETRY_DELAY_SEC = 6;
const WITHER_DECOMPOSE_SEC = 14;

function formatTileCode(tileId: number): string {
  return `#${String(tileId).padStart(3, '0')}`;
}

function resolveStage(growth: number, health: number): PlantStage {
  if (health <= 0) {
    return 'Withered';
  }
  if (growth >= 100) {
    return 'Mature';
  }
  if (growth >= 35) {
    return 'Growing';
  }
  return 'Sprout';
}

/**
 * Mengelola siklus hidup flora prosedural di atas tile asteroid:
 * penanaman, pertumbuhan & stres berbasis kondisi lingkungan, umpan balik ke tanah,
 * panen biomassa/benih, kompos, serta penyebaran benih otomatis ke tile tetangga.
 */
export class FloraSimulation {
  private readonly tiles: TileState[];
  private readonly seeds: Record<FloraSpeciesId, number> = {
    sunbloom: 5,
    twilight_moss: 6,
    frost_fern: 5,
  };
  private biomass = 0;
  private totalHarvested = 0;
  private totalSpread = 0;
  private selectedSpecies: FloraSpeciesId = 'twilight_moss';

  constructor(tiles: TileState[]) {
    this.tiles = tiles;
  }

  /**
   * Menanam 1 tunas awal per spesies pada belahan depan (+Z) asteroid yang paling cocok
   * agar pemain langsung melihat ketiga relung ekologi saat pertama kali membuka game.
   */
  public seedStarterFlora(): void {
    for (const speciesId of FLORA_SPECIES_ORDER) {
      let bestTile: TileState | null = null;
      let bestRank = -Infinity;

      for (let i = 0; i < this.tiles.length; i++) {
        const tile = this.tiles[i];
        if (tile.plant !== null || tile.localCenter.z < 0.45) {
          continue;
        }
        const assessment = evaluateTileSuitability(tile, speciesId);
        // Prioritaskan kecocokan lingkungan tinggi dan keterbacaan di sisi depan kamera.
        const rank = assessment.score * 2 + tile.localCenter.z * 0.25;
        if (assessment.score >= 0.7 && rank > bestRank) {
          bestRank = rank;
          bestTile = tile;
        }
      }

      if (bestTile) {
        const def = FLORA_CATALOG[speciesId];
        const assessment = evaluateTileSuitability(bestTile, speciesId);
        bestTile.plant = {
          species: speciesId,
          growth: 42,
          health: 100,
          stage: 'Growing',
          suitability: assessment.score,
          stressReason: assessment.reason,
          spreadTimer: def.spreadIntervalSec,
          witherTimer: WITHER_DECOMPOSE_SEC,
          origin: 'planted',
        };
      }
    }
  }

  public getSelectedSpecies(): FloraSpeciesId {
    return this.selectedSpecies;
  }

  public setSelectedSpecies(species: FloraSpeciesId): void {
    this.selectedSpecies = species;
  }

  public plant(tileId: number, speciesId: FloraSpeciesId): FloraActionResult {
    const tile = this.tiles[tileId];
    if (!tile) {
      return { ok: false, error: 'Tile tidak ditemukan.' };
    }
    if (tile.plant !== null) {
      return { ok: false, error: 'Tile ini sudah memiliki tanaman.' };
    }
    if (this.seeds[speciesId] <= 0) {
      return { ok: false, error: `Benih ${FLORA_CATALOG[speciesId].name} habis.` };
    }

    const def = FLORA_CATALOG[speciesId];
    const assessment = evaluateTileSuitability(tile, speciesId);

    this.seeds[speciesId] -= 1;
    tile.plant = {
      species: speciesId,
      growth: 10,
      health: 100,
      stage: 'Sprout',
      suitability: assessment.score,
      stressReason: assessment.reason,
      spreadTimer: def.spreadIntervalSec,
      witherTimer: WITHER_DECOMPOSE_SEC,
      origin: 'planted',
    };

    return {
      ok: true,
      event: {
        kind: 'planted',
        tileId,
        species: speciesId,
        message: `Menanam ${def.name} di Tile ${formatTileCode(tileId)}`,
      },
    };
  }

  public harvest(tileId: number): FloraActionResult {
    const tile = this.tiles[tileId];
    const plant = tile?.plant;
    if (!tile || !plant) {
      return { ok: false, error: 'Tidak ada tanaman pada tile ini.' };
    }
    if (plant.stage !== 'Mature') {
      return { ok: false, error: 'Tanaman belum matang untuk dipanen.' };
    }

    const def = FLORA_CATALOG[plant.species];
    this.biomass += def.biomassYield;
    this.seeds[plant.species] += def.seedYield;
    this.totalHarvested += 1;

    // Sisa akar organik hasil panen mengembalikan sedikit nutrien ke tanah.
    tile.nutrients = THREE.MathUtils.clamp(tile.nutrients + 6, 0, 100);
    tile.plant = null;

    return {
      ok: true,
      event: {
        kind: 'harvested',
        tileId,
        species: plant.species,
        message: `Panen ${def.name} (${formatTileCode(tileId)}): +${def.biomassYield} Biomassa, +${def.seedYield} Benih`,
      },
    };
  }

  public removeOrCompost(tileId: number): FloraActionResult {
    const tile = this.tiles[tileId];
    const plant = tile?.plant;
    if (!tile || !plant) {
      return { ok: false, error: 'Tidak ada tanaman pada tile ini.' };
    }

    const def = FLORA_CATALOG[plant.species];
    const species = plant.species;
    let message: string;

    // Tunas segar yang baru ditanam (< 25% growth & sehat) mengembalikan 1 benih agar salah klik tidak merugikan.
    if (plant.stage === 'Sprout' && plant.growth < 25 && plant.health >= 70) {
      this.seeds[species] += 1;
      message = `Mencabut tunas ${def.name} (${formatTileCode(tileId)}): +1 Benih dikembalikan`;
    } else {
      const nutrientBonus = plant.stage === 'Withered' ? 5 : 4;
      tile.nutrients = THREE.MathUtils.clamp(tile.nutrients + nutrientBonus, 0, 100);
      message = `Mengompos ${def.name} (${formatTileCode(tileId)}): +${nutrientBonus}% Nutrien`;
    }

    tile.plant = null;

    return {
      ok: true,
      event: {
        kind: 'composted',
        tileId,
        species,
        message,
      },
    };
  }

  /**
   * Memajukan seluruh tanaman satu fixed tick (dt detik).
   * Menggunakan antrean penyebaran terpisah agar tunas baru tidak ikut memicu efek pada tick yang sama.
   */
  public stepFixed(dt: number): FloraEvent[] {
    const events: FloraEvent[] = [];
    const pendingSpreads: Array<{ targetTileId: number; species: FloraSpeciesId }> = [];
    const claimedTargets = new Set<number>();

    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      const plant = tile.plant;
      if (!plant) {
        continue;
      }

      const def = FLORA_CATALOG[plant.species];

      if (plant.stage === 'Withered') {
        plant.witherTimer -= dt;
        if (plant.witherTimer <= 0) {
          // Tanaman layu terurai alami menjadi kompos nutrien.
          tile.nutrients = THREE.MathUtils.clamp(tile.nutrients + 5, 0, 100);
          tile.plant = null;
        }
        continue;
      }

      const assessment = evaluateTileSuitability(tile, plant.species);
      plant.suitability = assessment.score;
      plant.stressReason = assessment.reason;

      if (assessment.score >= HEALTHY_SUITABILITY_THRESHOLD) {
        if (plant.growth < 100) {
          plant.growth = Math.min(100, plant.growth + def.baseGrowthRate * assessment.score * dt);
        }
        plant.health = Math.min(100, plant.health + 4.5 * dt);

        // Umpan balik ekologi tanaman ke tanah tile tempat ia tumbuh.
        const activityScale = plant.stage === 'Mature' ? 0.65 : 1.0;
        const moistDelta = def.moistureDeltaPerSec * activityScale;
        const nutrDelta = def.nutrientDeltaPerSec * activityScale;

        tile.moisture = THREE.MathUtils.clamp(tile.moisture + moistDelta * dt, 0, 100);
        tile.moistureRate += moistDelta;
        tile.nutrients = THREE.MathUtils.clamp(tile.nutrients + nutrDelta * dt, 0, 100);
      } else {
        const severity = 1 - assessment.score / HEALTHY_SUITABILITY_THRESHOLD;
        plant.health = Math.max(0, plant.health - def.stressHealthDrain * (0.45 + 0.55 * severity) * dt);
      }

      plant.stage = resolveStage(plant.growth, plant.health);

      if (plant.stage === 'Withered') {
        plant.witherTimer = WITHER_DECOMPOSE_SEC;
        events.push({
          kind: 'withered',
          tileId: tile.id,
          species: plant.species,
          message: `${def.name} di Tile ${formatTileCode(tile.id)} layu (${plant.stressReason ?? 'stres lingkungan'})`,
        });
        continue;
      }

      // Penyebaran benih alami dari tanaman Mature yang sehat ke tile tetangga kosong paling cocok.
      if (plant.stage === 'Mature' && plant.health >= 70) {
        plant.spreadTimer -= dt;
        if (plant.spreadTimer <= 0) {
          const targetId = this.findBestSpreadTarget(tile, plant.species, claimedTargets);
          if (targetId !== null) {
            claimedTargets.add(targetId);
            pendingSpreads.push({ targetTileId: targetId, species: plant.species });
            const jitter = ((tile.id * 17) % 5) - 2;
            plant.spreadTimer = Math.max(10, def.spreadIntervalSec + jitter);
          } else {
            plant.spreadTimer = SPREAD_RETRY_DELAY_SEC;
          }
        }
      }
    }

    for (let i = 0; i < pendingSpreads.length; i++) {
      const { targetTileId, species } = pendingSpreads[i];
      const targetTile = this.tiles[targetTileId];
      if (!targetTile || targetTile.plant !== null) {
        continue;
      }

      const def = FLORA_CATALOG[species];
      const assessment = evaluateTileSuitability(targetTile, species);
      const sprout: PlantState = {
        species,
        growth: 8,
        health: 100,
        stage: 'Sprout',
        suitability: assessment.score,
        stressReason: assessment.reason,
        spreadTimer: def.spreadIntervalSec,
        witherTimer: WITHER_DECOMPOSE_SEC,
        origin: 'spread',
      };
      targetTile.plant = sprout;
      this.totalSpread += 1;

      events.push({
        kind: 'spread',
        tileId: targetTileId,
        species,
        message: `${def.name} menyebar alami ke Tile ${formatTileCode(targetTileId)}`,
      });
    }

    return events;
  }

  private findBestSpreadTarget(
    sourceTile: TileState,
    species: FloraSpeciesId,
    claimedTargets: ReadonlySet<number>,
  ): number | null {
    let bestId: number | null = null;
    let bestScore = SPREAD_SUITABILITY_THRESHOLD;

    for (let i = 0; i < sourceTile.neighborIds.length; i++) {
      const neighborId = sourceTile.neighborIds[i];
      if (claimedTargets.has(neighborId)) {
        continue;
      }
      const neighbor = this.tiles[neighborId];
      if (!neighbor || neighbor.plant !== null) {
        continue;
      }

      const assessment = evaluateTileSuitability(neighbor, species);
      if (assessment.score >= bestScore) {
        bestScore = assessment.score;
        bestId = neighborId;
      }
    }

    return bestId;
  }

  public getInventorySnapshot(): FloraInventorySnapshot {
    let activePlants = 0;
    let maturePlants = 0;

    for (let i = 0; i < this.tiles.length; i++) {
      const plant = this.tiles[i].plant;
      if (!plant || plant.stage === 'Withered') {
        continue;
      }
      activePlants++;
      if (plant.stage === 'Mature') {
        maturePlants++;
      }
    }

    return {
      seeds: {
        sunbloom: this.seeds.sunbloom,
        twilight_moss: this.seeds.twilight_moss,
        frost_fern: this.seeds.frost_fern,
      },
      biomass: this.biomass,
      activePlants,
      maturePlants,
      totalHarvested: this.totalHarvested,
      totalSpread: this.totalSpread,
      selectedSpecies: this.selectedSpecies,
    };
  }
}
