import type { FloraSpeciesId, SolarZone, TileState } from './types';

export interface FloraSpeciesDefinition {
  readonly id: FloraSpeciesId;
  readonly name: string;
  readonly preferredZone: SolarZone;
  readonly summary: string;
  readonly accentColor: string;
  readonly minExposure: number;
  readonly maxExposure: number;
  readonly minTemp: number;
  readonly maxTemp: number;
  readonly minMoisture: number;
  readonly minNutrients: number;
  readonly baseGrowthRate: number;
  readonly stressHealthDrain: number;
  readonly moistureDeltaPerSec: number;
  readonly nutrientDeltaPerSec: number;
  readonly biomassYield: number;
  readonly seedYield: number;
  readonly spreadIntervalSec: number;
}

export interface SuitabilityAssessment {
  readonly score: number;
  readonly reason: string | null;
}

export const FLORA_SPECIES_ORDER: readonly FloraSpeciesId[] = [
  'sunbloom',
  'twilight_moss',
  'frost_fern',
];

/**
 * Katalog tiga spesies flora dengan relung ekologi kontras di sepanjang garis terminator:
 * - Sunbloom     : pemanen biomassa tinggi di sisi Sunlit, boros air.
 * - Twilight Moss: penstabil zona Twilight yang memulihkan nutrien tanah saat sehat.
 * - Frost Fern   : flora kriogenik sisi Dark yang membantu mengikat kondensasi embun beku.
 */
export const FLORA_CATALOG: Readonly<Record<FloraSpeciesId, FloraSpeciesDefinition>> = {
  sunbloom: {
    id: 'sunbloom',
    name: 'Sunbloom',
    preferredZone: 'Sunlit',
    summary: 'Cepat tumbuh di zona Sunlit, biomassa tinggi, konsumsi air tinggi.',
    accentColor: '#f6b94c',
    minExposure: 0.18,
    maxExposure: 1.0,
    minTemp: 12,
    maxTemp: 58,
    minMoisture: 20,
    minNutrients: 15,
    baseGrowthRate: 5.8,
    stressHealthDrain: 7.5,
    moistureDeltaPerSec: -1.35,
    nutrientDeltaPerSec: -0.42,
    biomassYield: 28,
    seedYield: 2,
    spreadIntervalSec: 17,
  },
  twilight_moss: {
    id: 'twilight_moss',
    name: 'Twilight Moss',
    preferredZone: 'Twilight',
    summary: 'Stabil di pita Twilight, hemat air, memulihkan nutrien tanah.',
    accentColor: '#5ec2b0',
    minExposure: -0.35,
    maxExposure: 0.4,
    minTemp: -4,
    maxTemp: 34,
    minMoisture: 26,
    minNutrients: 8,
    baseGrowthRate: 4.5,
    stressHealthDrain: 6.2,
    moistureDeltaPerSec: -0.48,
    nutrientDeltaPerSec: 0.38,
    biomassYield: 18,
    seedYield: 2,
    spreadIntervalSec: 15,
  },
  frost_fern: {
    id: 'frost_fern',
    name: 'Frost Fern',
    preferredZone: 'Dark',
    summary: 'Tumbuh di zona Dark beku, menangkap embun beku tambahan.',
    accentColor: '#7dd3fc',
    minExposure: -1.0,
    maxExposure: -0.1,
    minTemp: -68,
    maxTemp: 8,
    minMoisture: 22,
    minNutrients: 8,
    baseGrowthRate: 4.2,
    stressHealthDrain: 6.8,
    moistureDeltaPerSec: 0.55,
    nutrientDeltaPerSec: -0.22,
    biomassYield: 22,
    seedYield: 2,
    spreadIntervalSec: 18,
  },
};

function scoreRange(value: number, min: number, max: number, margin: number): number {
  if (value >= min && value <= max) {
    return 1;
  }
  const distance = value < min ? min - value : value - max;
  return Math.max(0, 1 - distance / Math.max(margin, 0.001));
}

function scoreMinimum(value: number, min: number, margin: number): number {
  if (value >= min) {
    return 1;
  }
  return Math.max(0, 1 - (min - value) / Math.max(margin, 0.001));
}

/**
 * Menghitung skor kecocokan kondisi tile (0..1) bagi spesies tertentu
 * serta mengembalikan diagnosa faktor pembatas paling kritis bila tanaman stres.
 */
export function evaluateTileSuitability(
  tile: Pick<TileState, 'solarExposure' | 'temperature' | 'moisture' | 'nutrients'>,
  speciesId: FloraSpeciesId,
): SuitabilityAssessment {
  const def = FLORA_CATALOG[speciesId];

  const expScore = scoreRange(tile.solarExposure, def.minExposure, def.maxExposure, 0.45);
  const tempScore = scoreRange(tile.temperature, def.minTemp, def.maxTemp, 22);
  const moistScore = scoreMinimum(tile.moisture, def.minMoisture, 20);
  const nutrScore = scoreMinimum(tile.nutrients, def.minNutrients, 14);

  // Faktor terburuk mendominasi (hukum minimum Liebig) sehingga kekeringan ekstrem
  // tetap membuat tanaman stres meski suhu dan cahaya ideal.
  const minFactor = Math.min(expScore, tempScore, moistScore, nutrScore);
  const weightedAvg = expScore * 0.3 + tempScore * 0.3 + moistScore * 0.28 + nutrScore * 0.12;
  const score = Math.min(1, Math.max(0, minFactor * 0.65 + weightedAvg * 0.35));

  if (score >= 0.45) {
    return { score, reason: null };
  }

  let reason: string;
  if (moistScore <= expScore && moistScore <= tempScore && moistScore <= nutrScore) {
    reason = 'Kekeringan (air kurang)';
  } else if (tempScore <= expScore && tempScore <= nutrScore) {
    reason = tile.temperature > def.maxTemp ? 'Terlalu panas' : 'Terlalu dingin';
  } else if (expScore <= nutrScore) {
    reason = tile.solarExposure < def.minExposure ? 'Kurang cahaya surya' : 'Paparan surya berlebih';
  } else {
    reason = 'Nutrien tanah rendah';
  }

  return { score, reason };
}
