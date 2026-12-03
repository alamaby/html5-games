import * as THREE from 'three';
import type { TileGeometryData } from '../simulation/types';

interface HighlightVisual {
  readonly fillMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly borderLine: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  readonly fillPositions: Float32Array;
  readonly borderPositions: Float32Array;
  readonly normalOffset: number;
}

function createHighlightVisual(
  name: string,
  fillColor: number,
  fillOpacity: number,
  borderColor: number,
  borderOpacity: number,
  normalOffset: number,
  renderOrder: number,
): HighlightVisual {
  const fillPositions = new Float32Array(3 * 3);
  const fillGeometry = new THREE.BufferGeometry();
  fillGeometry.setAttribute('position', new THREE.BufferAttribute(fillPositions, 3));

  const fillMaterial = new THREE.MeshBasicMaterial({
    color: fillColor,
    transparent: true,
    opacity: fillOpacity,
    side: THREE.FrontSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const fillMesh = new THREE.Mesh(fillGeometry, fillMaterial);
  fillMesh.name = `${name}Fill`;
  fillMesh.visible = false;
  fillMesh.renderOrder = renderOrder;
  fillMesh.frustumCulled = false;
  fillMesh.raycast = () => {};

  // 4 titik (v0 -> v1 -> v2 -> v0) agar garis tertutup menggunakan THREE.Line standar.
  const borderPositions = new Float32Array(4 * 3);
  const borderGeometry = new THREE.BufferGeometry();
  borderGeometry.setAttribute('position', new THREE.BufferAttribute(borderPositions, 3));

  const borderMaterial = new THREE.LineBasicMaterial({
    color: borderColor,
    transparent: true,
    opacity: borderOpacity,
    depthWrite: false,
  });

  const borderLine = new THREE.Line(borderGeometry, borderMaterial);
  borderLine.name = `${name}Border`;
  borderLine.visible = false;
  borderLine.renderOrder = renderOrder + 1;
  borderLine.frustumCulled = false;
  borderLine.raycast = () => {};

  return {
    fillMesh,
    borderLine,
    fillPositions,
    borderPositions,
    normalOffset,
  };
}

function updateVisualForTile(visual: HighlightVisual, tile: TileGeometryData | null): void {
  if (!tile) {
    visual.fillMesh.visible = false;
    visual.borderLine.visible = false;
    return;
  }

  const [v0, v1, v2] = tile.vertices;
  const nx = tile.localNormal.x * visual.normalOffset;
  const ny = tile.localNormal.y * visual.normalOffset;
  const nz = tile.localNormal.z * visual.normalOffset;

  const fp = visual.fillPositions;
  fp[0] = v0.x + nx;
  fp[1] = v0.y + ny;
  fp[2] = v0.z + nz;
  fp[3] = v1.x + nx;
  fp[4] = v1.y + ny;
  fp[5] = v1.z + nz;
  fp[6] = v2.x + nx;
  fp[7] = v2.y + ny;
  fp[8] = v2.z + nz;

  const fillAttr = visual.fillMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  fillAttr.needsUpdate = true;

  const bp = visual.borderPositions;
  const borderOffset = visual.normalOffset + 0.004;
  const bnx = tile.localNormal.x * borderOffset;
  const bny = tile.localNormal.y * borderOffset;
  const bnz = tile.localNormal.z * borderOffset;

  bp[0] = v0.x + bnx;
  bp[1] = v0.y + bny;
  bp[2] = v0.z + bnz;
  bp[3] = v1.x + bnx;
  bp[4] = v1.y + bny;
  bp[5] = v1.z + bnz;
  bp[6] = v2.x + bnx;
  bp[7] = v2.y + bny;
  bp[8] = v2.z + bnz;
  bp[9] = v0.x + bnx;
  bp[10] = v0.y + bny;
  bp[11] = v0.z + bnz;

  const borderAttr = visual.borderLine.geometry.getAttribute('position') as THREE.BufferAttribute;
  borderAttr.needsUpdate = true;

  visual.fillMesh.visible = true;
  visual.borderLine.visible = true;
}

export class TileHighlightOverlay {
  public readonly group: THREE.Group;
  private readonly tiles: readonly TileGeometryData[];
  private readonly hoverVisual: HighlightVisual;
  private readonly selectedVisual: HighlightVisual;

  constructor(tiles: readonly TileGeometryData[]) {
    this.tiles = tiles;
    this.group = new THREE.Group();
    this.group.name = 'TileHighlightOverlay';

    this.hoverVisual = createHighlightVisual(
      'HoverTile',
      0x7dd3c0,
      0.26,
      0xa7f3d0,
      0.9,
      0.011,
      10,
    );

    this.selectedVisual = createHighlightVisual(
      'SelectedTile',
      0xf6b94c,
      0.32,
      0xfde68a,
      1.0,
      0.016,
      12,
    );

    this.group.add(
      this.hoverVisual.fillMesh,
      this.hoverVisual.borderLine,
      this.selectedVisual.fillMesh,
      this.selectedVisual.borderLine,
    );
  }

  public setHoveredTile(tileId: number | null): void {
    const tile = tileId !== null ? (this.tiles[tileId] ?? null) : null;
    updateVisualForTile(this.hoverVisual, tile);
  }

  public setSelectedTile(tileId: number | null): void {
    const tile = tileId !== null ? (this.tiles[tileId] ?? null) : null;
    updateVisualForTile(this.selectedVisual, tile);
  }

  public dispose(): void {
    const visuals = [this.hoverVisual, this.selectedVisual];
    for (const visual of visuals) {
      visual.fillMesh.geometry.dispose();
      visual.fillMesh.material.dispose();
      visual.borderLine.geometry.dispose();
      visual.borderLine.material.dispose();
    }
  }
}
