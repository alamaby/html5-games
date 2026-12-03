import * as THREE from 'three';
import type { SurfaceOverlayMode, TileState } from '../simulation/types';

/**
 * Memperbarui warna vertex permukaan asteroid secara real-time (zero-allocation)
 * berdasarkan dinamika suhu, kelembapan, dan nutrien tiap tile.
 */
export class AsteroidSurfaceVisualizer {
  private readonly geometry: THREE.BufferGeometry;
  private readonly tiles: readonly TileState[];
  private mode: SurfaceOverlayMode = 'natural';

  private readonly scratchColor = new THREE.Color();
  private readonly scratchAux = new THREE.Color();

  // Palet mode Natural (batuan, es kriogenik, tanah lembap, tanah subur, dan tanah terpanggang)
  private readonly colorBaseRock = new THREE.Color(0x66625d);
  private readonly colorColdRock = new THREE.Color(0x4c5466);
  private readonly colorFrostIce = new THREE.Color(0xbce0f7);
  private readonly colorDampSoil = new THREE.Color(0x3a6a69);
  private readonly colorFertileMoss = new THREE.Color(0x4e7e59);
  private readonly colorParchedOchre = new THREE.Color(0xb4643f);
  private readonly colorScorchedRust = new THREE.Color(0xc84c29);

  // Palet heatmap Moisture
  private readonly colorDryHeat = new THREE.Color(0x7f583e);
  private readonly colorMidMoisture = new THREE.Color(0x2e8ca1);
  private readonly colorWetHeat = new THREE.Color(0x90e6ff);

  // Palet heatmap Temperature
  private readonly colorCryoHeat = new THREE.Color(0x2d58b0);
  private readonly colorTempMid = new THREE.Color(0x5ec2b0);
  private readonly colorHotHeat = new THREE.Color(0xea5c36);

  // Palet heatmap Nutrients
  private readonly colorDepleted = new THREE.Color(0x5d5853);
  private readonly colorMidNutrient = new THREE.Color(0x58a56a);
  private readonly colorRichNutrient = new THREE.Color(0xa0ea82);

  constructor(geometry: THREE.BufferGeometry, tiles: readonly TileState[]) {
    this.geometry = geometry;
    this.tiles = tiles;
  }

  public getMode(): SurfaceOverlayMode {
    return this.mode;
  }

  public setMode(mode: SurfaceOverlayMode): void {
    if (this.mode === mode) {
      return;
    }
    this.mode = mode;
    this.updateColors();
  }

  public updateColors(): void {
    const colorAttr = this.geometry.getAttribute('color');
    if (!(colorAttr instanceof THREE.BufferAttribute)) {
      return;
    }

    const array = colorAttr.array as Float32Array;
    const tiles = this.tiles;

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      this.computeTileColor(tile, this.scratchColor);

      const baseOffset = i * 9;
      const r = this.scratchColor.r;
      const g = this.scratchColor.g;
      const b = this.scratchColor.b;

      array[baseOffset] = r;
      array[baseOffset + 1] = g;
      array[baseOffset + 2] = b;
      array[baseOffset + 3] = r;
      array[baseOffset + 4] = g;
      array[baseOffset + 5] = b;
      array[baseOffset + 6] = r;
      array[baseOffset + 7] = g;
      array[baseOffset + 8] = b;
    }

    colorAttr.needsUpdate = true;
  }

  private computeTileColor(tile: TileState, out: THREE.Color): void {
    switch (this.mode) {
      case 'natural':
        this.computeNaturalColor(tile, out);
        return;
      case 'moisture': {
        const m = THREE.MathUtils.clamp(tile.moisture / 100, 0, 1);
        if (m < 0.5) {
          out.copy(this.colorDryHeat).lerp(this.colorMidMoisture, m * 2);
        } else {
          out.copy(this.colorMidMoisture).lerp(this.colorWetHeat, (m - 0.5) * 2);
        }
        return;
      }
      case 'temperature': {
        const t = THREE.MathUtils.clamp((tile.temperature + 60) / 125, 0, 1);
        if (t < 0.58) {
          out.copy(this.colorCryoHeat).lerp(this.colorTempMid, t / 0.58);
        } else {
          out.copy(this.colorTempMid).lerp(this.colorHotHeat, (t - 0.58) / 0.42);
        }
        return;
      }
      case 'nutrients': {
        const n = THREE.MathUtils.clamp(tile.nutrients / 100, 0, 1);
        if (n < 0.5) {
          out.copy(this.colorDepleted).lerp(this.colorMidNutrient, n * 2);
        } else {
          out.copy(this.colorMidNutrient).lerp(this.colorRichNutrient, (n - 0.5) * 2);
        }
        return;
      }
    }
  }

  private computeNaturalColor(tile: TileState, out: THREE.Color): void {
    const moistureNorm = THREE.MathUtils.clamp(tile.moisture / 100, 0, 1);
    const nutrientNorm = THREE.MathUtils.clamp(tile.nutrients / 100, 0, 1);

    // 1. Warna dasar batuan bergeser lebih dingin di suhu rendah.
    const coldBlend = THREE.MathUtils.clamp((-tile.temperature + 5) / 55, 0, 1);
    out.copy(this.colorBaseRock).lerp(this.colorColdRock, coldBlend * 0.65);

    // 2. Permukaan hangat/sedang yang lembap berubah menjadi tanah gelap subur;
    //    saat nutrien tinggi di zona nyaman, muncul rona lumut organik halus.
    const thawBlend = THREE.MathUtils.clamp((tile.temperature + 14) / 20, 0, 1);
    if (thawBlend > 0 && moistureNorm > 0.15) {
      const dampStrength = thawBlend * THREE.MathUtils.clamp((moistureNorm - 0.15) / 0.75, 0, 1);
      this.scratchAux.copy(this.colorDampSoil).lerp(this.colorFertileMoss, nutrientNorm * 0.65);
      out.lerp(this.scratchAux, dampStrength * 0.72);
    }

    // 3. Permukaan dingin & basah menampilkan lapisan es kriogenik pucat.
    const freezeBlend = THREE.MathUtils.clamp((-10 - tile.temperature) / 34, 0, 1);
    if (freezeBlend > 0 && moistureNorm > 0.2) {
      const frostStrength = freezeBlend * THREE.MathUtils.clamp((moistureNorm - 0.2) / 0.7, 0, 1);
      out.lerp(this.colorFrostIce, frostStrength * 0.82);
    }

    // 4. Permukaan panas & kering memerah-terakota akibat pengeringan radiasi surya.
    const heatBlend = THREE.MathUtils.clamp((tile.temperature - 26) / 34, 0, 1);
    const dryness = 1 - moistureNorm;
    if (heatBlend > 0 && dryness > 0.35) {
      const parchedStrength = heatBlend * THREE.MathUtils.clamp((dryness - 0.35) / 0.65, 0, 1);
      out.lerp(this.colorParchedOchre, parchedStrength * 0.78);

      if (tile.temperature > 45 && moistureNorm < 0.18) {
        const scorchStrength = THREE.MathUtils.clamp((tile.temperature - 45) / 18, 0, 1);
        out.lerp(this.colorScorchedRust, scorchStrength * 0.55);
      }
    }

    out.multiplyScalar(tile.rockJitter);
  }
}
