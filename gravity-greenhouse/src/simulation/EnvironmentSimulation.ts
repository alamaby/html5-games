import * as THREE from 'three';
import type { SimulationSpeed, ThermalState, TileState } from './types';

export const ENV_FIXED_DT = 0.1;
const MAX_SUBSTEPS_PER_FRAME = 5;

const THERMAL_RESPONSE_RATE = 0.26;
const THERMAL_CONDUCTION_RATE = 0.08;

const EVAPORATION_TEMP_THRESHOLD = 20;
const EVAPORATION_BASE_RATE = 4.2;

const CONDENSATION_TEMP_THRESHOLD = -12;
const CONDENSATION_BASE_RATE = 2.6;
const FROST_MOISTURE_CAP = 92;

// Laju difusi air antar 3 tetangga sisi: 0.24 * 0.1 * 3 = 0.072 (< 0.5, dijamin stabil secara numerik).
const MOISTURE_DIFFUSION_RATE = 0.24;
const THAW_START_TEMP = -18;
const THAW_FULL_TEMP = 0;

const NUTRIENT_NATURAL_EQUILIBRIUM = 68;
const NUTRIENT_MIN_SCORCHED = 10;

/**
 * Memetakan paparan surya (-1..1) ke suhu target keseimbangan (°C):
 * - Dark (-1.0)      -> -58°C (kriogenik, memicu kondensasi es)
 * - Terminator (0.0) -> +14°C (sedang, aman untuk rumah kaca)
 * - Sunlit (+1.0)    -> +62°C (terik, mempercepat evaporasi air)
 */
export function computeTargetTemperature(solarExposure: number): number {
  if (solarExposure >= 0) {
    return 14 + solarExposure * 48;
  }
  return 14 + solarExposure * 72;
}

export function classifyThermalState(temperature: number): ThermalState {
  if (temperature < -12) {
    return 'Frozen';
  }
  if (temperature < 6) {
    return 'Cool';
  }
  if (temperature <= 30) {
    return 'Temperate';
  }
  if (temperature <= 46) {
    return 'Hot';
  }
  return 'Scorching';
}

/**
 * Faktor mobilitas air (0 saat membeku keras, 1 saat cair penuh).
 * Es pada sisi Dark tertahan di tempat hingga pemain memutarnya ke zona Twilight agar mencair
 * dan merembes ke tile tetangga.
 */
function computeWaterMobility(temperature: number): number {
  if (temperature <= THAW_START_TEMP) {
    return 0;
  }
  if (temperature >= THAW_FULL_TEMP) {
    return 1;
  }
  return (temperature - THAW_START_TEMP) / (THAW_FULL_TEMP - THAW_START_TEMP);
}

/**
 * Menjalankan dinamika lingkungan Fase 2 (suhu, evaporasi, kondensasi es,
 * difusi lateral antar neighborIds, dan siklus nutrien) menggunakan fixed timestep
 * serta double buffer agar pembaruan antar tile independen terhadap urutan indeks.
 */
export class EnvironmentSimulation {
  private readonly tiles: TileState[];
  private readonly nextTemperature: Float32Array;
  private readonly nextMoisture: Float32Array;
  private readonly nextNutrients: Float32Array;
  private readonly waterMobility: Float32Array;

  private accumulator = 0;
  private isPaused = false;
  private speed: SimulationSpeed = 1;

  constructor(tiles: TileState[]) {
    this.tiles = tiles;
    const count = tiles.length;
    this.nextTemperature = new Float32Array(count);
    this.nextMoisture = new Float32Array(count);
    this.nextNutrients = new Float32Array(count);
    this.waterMobility = new Float32Array(count);
  }

  /**
   * Menginisialisasi suhu awal tiap tile sesuai paparan surya awal asteroid
   * agar simulasi langsung dimulai dalam gradien termal alami tanpa lonjakan frame pertama.
   */
  public seedInitialThermalEquilibrium(): void {
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      tile.temperature = computeTargetTemperature(tile.solarExposure);
      tile.thermalState = classifyThermalState(tile.temperature);
      tile.moistureRate = 0;
    }
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
  }

  public togglePaused(): boolean {
    this.isPaused = !this.isPaused;
    return this.isPaused;
  }

  public getPaused(): boolean {
    return this.isPaused;
  }

  public setSpeed(speed: SimulationSpeed): void {
    this.speed = speed;
  }

  public getSpeed(): SimulationSpeed {
    return this.speed;
  }

  /**
   * Memajukan simulasi berdasarkan delta waktu frame (detik).
   * Mengembalikan jumlah fixed tick yang dieksekusi agar subsistem lain (seperti flora)
   * berjalan sinkron pada langkah waktu yang sama.
   */
  public update(deltaSeconds: number): number {
    if (this.isPaused) {
      return 0;
    }

    const clampedDt = Math.min(deltaSeconds, 0.25);
    this.accumulator += clampedDt * this.speed;

    let stepsRun = 0;
    while (this.accumulator >= ENV_FIXED_DT && stepsRun < MAX_SUBSTEPS_PER_FRAME) {
      this.stepFixed(ENV_FIXED_DT);
      this.accumulator -= ENV_FIXED_DT;
      stepsRun++;
    }

    // Jika terjadi lonjakan lag berat, buang sisa akumulator agar simulasi tidak tertinggal permanen.
    if (stepsRun === MAX_SUBSTEPS_PER_FRAME && this.accumulator > ENV_FIXED_DT) {
      this.accumulator = 0;
    }

    return stepsRun;
  }

  /**
   * Mengeksekusi tepat satu langkah simulasi deterministik (juga dapat dipanggil langsung pada pengujian).
   */
  public stepFixed(dt: number): void {
    const tiles = this.tiles;
    const count = tiles.length;

    for (let i = 0; i < count; i++) {
      this.waterMobility[i] = computeWaterMobility(tiles[i].temperature);
    }

    for (let i = 0; i < count; i++) {
      const tile = tiles[i];
      const neighbors = tile.neighborIds;
      const neighborCount = neighbors.length;

      // 1. Inersia termal terhadap radiasi matahari + konduksi halus antar tile bertetangga.
      const targetTemp = computeTargetTemperature(tile.solarExposure);
      let tempDiffSum = 0;
      for (let j = 0; j < neighborCount; j++) {
        tempDiffSum += tiles[neighbors[j]].temperature - tile.temperature;
      }
      const avgNeighborTempDiff = neighborCount > 0 ? tempDiffSum / neighborCount : 0;
      const tempRate =
        (targetTemp - tile.temperature) * THERMAL_RESPONSE_RATE +
        avgNeighborTempDiff * THERMAL_CONDUCTION_RATE;
      this.nextTemperature[i] = THREE.MathUtils.clamp(tile.temperature + tempRate * dt, -80, 80);

      // 2. Hidrologi: evaporasi di zona panas, kondensasi es di zona dingin, dan difusi cair antar tetangga.
      let evapRate = 0;
      if (tile.temperature > EVAPORATION_TEMP_THRESHOLD && tile.moisture > 0) {
        const heatExcess = (tile.temperature - EVAPORATION_TEMP_THRESHOLD) / 42;
        evapRate = -EVAPORATION_BASE_RATE * heatExcess * (0.25 + 0.75 * (tile.moisture / 100));
      }

      let condenseRate = 0;
      if (tile.temperature < CONDENSATION_TEMP_THRESHOLD && tile.moisture < FROST_MOISTURE_CAP) {
        const coldExcess = Math.min((CONDENSATION_TEMP_THRESHOLD - tile.temperature) / 46, 1);
        const headroom = (FROST_MOISTURE_CAP - tile.moisture) / FROST_MOISTURE_CAP;
        condenseRate = CONDENSATION_BASE_RATE * coldExcess * (0.3 + 0.7 * headroom);
      }

      // Fluks difusi memakai mobilitas minimum pasangan (simetris) sehingga massa air tetap kekal.
      let diffusionRate = 0;
      const selfMobility = this.waterMobility[i];
      if (selfMobility > 0) {
        for (let j = 0; j < neighborCount; j++) {
          const neighborId = neighbors[j];
          const pairMobility = Math.min(selfMobility, this.waterMobility[neighborId]);
          if (pairMobility > 0) {
            diffusionRate +=
              MOISTURE_DIFFUSION_RATE * pairMobility * (tiles[neighborId].moisture - tile.moisture);
          }
        }
      }

      const rawMoisture = tile.moisture + (evapRate + condenseRate + diffusionRate) * dt;
      this.nextMoisture[i] = THREE.MathUtils.clamp(rawMoisture, 0, 100);

      // 3. Siklus nutrien: tanah hangat-lembap memulihkan mineral, tanah kering-terpanggang terdegradasi.
      let nutrientRate = 0;
      if (tile.temperature >= 4 && tile.temperature <= 34 && tile.moisture >= 25) {
        if (tile.nutrients < NUTRIENT_NATURAL_EQUILIBRIUM) {
          nutrientRate = 0.18 * ((NUTRIENT_NATURAL_EQUILIBRIUM - tile.nutrients) / NUTRIENT_NATURAL_EQUILIBRIUM);
        }
      } else if (tile.temperature > 46 && tile.moisture < 15) {
        if (tile.nutrients > NUTRIENT_MIN_SCORCHED) {
          const scorchIntensity = Math.min((tile.temperature - 46) / 16, 1.5);
          nutrientRate = -0.35 * scorchIntensity;
        }
      }

      this.nextNutrients[i] = THREE.MathUtils.clamp(tile.nutrients + nutrientRate * dt, 0, 100);
    }

    // Commit hasil double-buffer ke state utama.
    for (let i = 0; i < count; i++) {
      const tile = tiles[i];
      const prevMoisture = tile.moisture;
      tile.temperature = this.nextTemperature[i];
      tile.thermalState = classifyThermalState(tile.temperature);
      tile.moisture = this.nextMoisture[i];
      tile.moistureRate = (tile.moisture - prevMoisture) / dt;
      tile.nutrients = this.nextNutrients[i];
    }
  }

  public getAverages(): { moisture: number; temperature: number; nutrients: number } {
    const count = this.tiles.length;
    if (count === 0) {
      return { moisture: 0, temperature: 0, nutrients: 0 };
    }

    let moistureSum = 0;
    let temperatureSum = 0;
    let nutrientsSum = 0;

    for (let i = 0; i < count; i++) {
      const tile = this.tiles[i];
      moistureSum += tile.moisture;
      temperatureSum += tile.temperature;
      nutrientsSum += tile.nutrients;
    }

    return {
      moisture: moistureSum / count,
      temperature: temperatureSum / count,
      nutrients: nutrientsSum / count,
    };
  }
}
