import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { FLORA_SPECIES_ORDER } from '../simulation/FloraCatalog';
import type { FloraSpeciesId, TileState } from '../simulation/types';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Mengonversi geometri primitif menjadi non-indexed dengan atribut seragam
 * (position, normal, color) agar aman digabung melalui mergeGeometries.
 */
function prepareColoredPart(source: THREE.BufferGeometry, hexColor: number): THREE.BufferGeometry {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  if (geo !== source) {
    source.dispose();
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();

  const count = geo.getAttribute('position').count;
  const color = new THREE.Color(hexColor);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const offset = i * 3;
    colors[offset] = color.r;
    colors[offset + 1] = color.g;
    colors[offset + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  if (!merged) {
    throw new Error('Gagal menggabungkan geometri flora prosedural.');
  }
  merged.computeBoundingSphere();
  return merged;
}

function buildSunbloomGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const stem = new THREE.CylinderGeometry(0.016, 0.03, 0.21, 5);
  stem.translate(0, 0.105, 0);
  parts.push(prepareColoredPart(stem, 0x4b8748));

  for (let i = 0; i < 2; i++) {
    const leaf = new THREE.ConeGeometry(0.042, 0.11, 4);
    leaf.scale(1, 1, 0.45);
    leaf.rotateZ(i === 0 ? -0.95 : 0.95);
    leaf.rotateY(i * Math.PI + 0.4);
    leaf.translate(i === 0 ? 0.045 : -0.045, 0.095, 0);
    parts.push(prepareColoredPart(leaf, 0x5ea856));
  }

  const petalCount = 6;
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const petal = new THREE.ConeGeometry(0.034, 0.115, 4);
    petal.scale(1, 1, 0.42);
    petal.rotateX(1.18);
    petal.rotateY(angle);
    petal.translate(Math.sin(angle) * 0.068, 0.215, Math.cos(angle) * 0.068);
    parts.push(prepareColoredPart(petal, 0xf6b94c));
  }

  const disc = new THREE.DodecahedronGeometry(0.052, 0);
  disc.scale(1, 0.62, 1);
  disc.translate(0, 0.22, 0);
  parts.push(prepareColoredPart(disc, 0xe86b35));

  return mergeParts(parts);
}

function buildTwilightMossGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const mainDome = new THREE.IcosahedronGeometry(0.105, 0);
  mainDome.scale(1.05, 0.48, 0.95);
  mainDome.translate(0, 0.032, 0);
  parts.push(prepareColoredPart(mainDome, 0x2f8a6e));

  const leftDome = new THREE.IcosahedronGeometry(0.072, 0);
  leftDome.scale(1, 0.52, 1);
  leftDome.translate(-0.072, 0.025, 0.038);
  parts.push(prepareColoredPart(leftDome, 0x41aa86));

  const rightDome = new THREE.IcosahedronGeometry(0.064, 0);
  rightDome.scale(1.08, 0.5, 0.92);
  rightDome.translate(0.068, 0.022, -0.036);
  parts.push(prepareColoredPart(rightDome, 0x246b5a));

  const stalks: Array<{ x: number; z: number; h: number; tiltX: number; tiltZ: number }> = [
    { x: -0.028, z: 0.022, h: 0.125, tiltX: 0.14, tiltZ: 0.12 },
    { x: 0.038, z: -0.018, h: 0.105, tiltX: -0.12, tiltZ: -0.16 },
  ];

  for (const s of stalks) {
    const stalk = new THREE.CylinderGeometry(0.008, 0.013, s.h, 4);
    stalk.translate(0, s.h * 0.5, 0);
    stalk.rotateX(s.tiltX);
    stalk.rotateZ(s.tiltZ);
    stalk.translate(s.x, 0.04, s.z);
    parts.push(prepareColoredPart(stalk, 0x5ec2b0));

    const bulb = new THREE.OctahedronGeometry(0.025, 0);
    bulb.translate(
      s.x - Math.sin(s.tiltZ) * s.h,
      0.04 + Math.cos(s.tiltX) * s.h,
      s.z + Math.sin(s.tiltX) * s.h,
    );
    parts.push(prepareColoredPart(bulb, 0xa7f3d0));
  }

  return mergeParts(parts);
}

function buildFrostFernGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const baseCluster = new THREE.OctahedronGeometry(0.056, 0);
  baseCluster.scale(1.15, 0.65, 1.15);
  baseCluster.translate(0, 0.028, 0);
  parts.push(prepareColoredPart(baseCluster, 0x3b7ab8));

  const frondCount = 5;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.032, 0.21, 4);
    frond.scale(1, 1, 0.42);
    frond.translate(0, 0.105, 0);
    frond.rotateX(0.76);
    frond.rotateY(angle);
    frond.translate(Math.sin(angle) * 0.02, 0.03, Math.cos(angle) * 0.02);
    parts.push(prepareColoredPart(frond, i % 2 === 0 ? 0x7dd3fc : 0xbae6fd));
  }

  const spire = new THREE.ConeGeometry(0.03, 0.24, 5);
  spire.translate(0, 0.13, 0);
  parts.push(prepareColoredPart(spire, 0xe0f2fe));

  return mergeParts(parts);
}

/**
 * Merender seluruh flora di permukaan asteroid memakai 3 InstancedMesh
 * (satu per spesies) sehingga draw call tetap konstan meski puluhan/ratusan tile ditanami.
 */
export class FloraRenderer {
  public readonly group: THREE.Group;
  private readonly tiles: readonly TileState[];
  private readonly meshes: Record<
    FloraSpeciesId,
    THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  >;

  private readonly scratchPosition = new THREE.Vector3();
  private readonly scratchAlignQuat = new THREE.Quaternion();
  private readonly scratchYawQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly scratchTint = new THREE.Color();

  private readonly tintHealthy = new THREE.Color(0xffffff);
  private readonly tintMature = new THREE.Color(0xfffbe6);
  private readonly tintStressed = new THREE.Color(0xdcb484);
  private readonly tintWithered = new THREE.Color(0x73685c);

  constructor(tiles: readonly TileState[]) {
    this.tiles = tiles;
    this.group = new THREE.Group();
    this.group.name = 'FloraLayer';

    const maxInstances = Math.max(tiles.length, 1);

    const geometries: Record<FloraSpeciesId, THREE.BufferGeometry> = {
      sunbloom: buildSunbloomGeometry(),
      twilight_moss: buildTwilightMossGeometry(),
      frost_fern: buildFrostFernGeometry(),
    };

    const materials: Record<FloraSpeciesId, THREE.MeshStandardMaterial> = {
      sunbloom: new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.72,
        metalness: 0.04,
        emissive: new THREE.Color(0x221202),
        emissiveIntensity: 0.35,
      }),
      twilight_moss: new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.85,
        metalness: 0.02,
        emissive: new THREE.Color(0x07261f),
        emissiveIntensity: 0.45,
      }),
      frost_fern: new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.42,
        metalness: 0.14,
        // Emisif biru redup agar kristal Frost Fern tetap terbaca indah di sisi Dark.
        emissive: new THREE.Color(0x164166),
        emissiveIntensity: 0.65,
      }),
    };

    this.meshes = {} as Record<
      FloraSpeciesId,
      THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
    >;

    for (const speciesId of FLORA_SPECIES_ORDER) {
      const mesh = new THREE.InstancedMesh(geometries[speciesId], materials[speciesId], maxInstances);
      mesh.name = `Flora_${speciesId}`;
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      // Nonaktifkan raycast pada flora agar klik selalu memilih segitiga permukaan asteroid di bawahnya.
      mesh.raycast = () => {};
      this.meshes[speciesId] = mesh;
      this.group.add(mesh);
    }
  }

  public syncFromTiles(): void {
    const counts: Record<FloraSpeciesId, number> = {
      sunbloom: 0,
      twilight_moss: 0,
      frost_fern: 0,
    };

    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      const plant = tile.plant;
      if (!plant) {
        continue;
      }

      const speciesId = plant.species;
      const mesh = this.meshes[speciesId];
      const slot = counts[speciesId];
      counts[speciesId] = slot + 1;

      // Tanam sedikit ke dalam normal permukaan (-0.015) agar batang menancap rapat di segitiga miring.
      this.scratchPosition
        .copy(tile.localCenter)
        .addScaledVector(tile.localNormal, -0.015);

      this.scratchAlignQuat.setFromUnitVectors(UP_AXIS, tile.localNormal);
      const deterministicYaw = (tile.id * 2.399963) % (Math.PI * 2);
      this.scratchYawQuat.setFromAxisAngle(UP_AXIS, deterministicYaw);
      this.scratchAlignQuat.multiply(this.scratchYawQuat);

      const growthNorm = THREE.MathUtils.clamp(plant.growth / 100, 0, 1);
      const baseScale = 0.28 + growthNorm * 0.78;
      if (plant.stage === 'Withered') {
        this.scratchScale.set(baseScale * 0.85, baseScale * 0.55, baseScale * 0.85);
        this.scratchTint.copy(this.tintWithered);
      } else if (plant.stressReason !== null) {
        const healthScale = 0.82 + (plant.health / 100) * 0.18;
        this.scratchScale.setScalar(baseScale * healthScale);
        this.scratchTint.copy(this.tintStressed);
      } else if (plant.stage === 'Mature') {
        this.scratchScale.setScalar(baseScale * 1.08);
        this.scratchTint.copy(this.tintMature);
      } else {
        this.scratchScale.setScalar(baseScale);
        this.scratchTint.copy(this.tintHealthy);
      }

      this.scratchMatrix.compose(this.scratchPosition, this.scratchAlignQuat, this.scratchScale);
      mesh.setMatrixAt(slot, this.scratchMatrix);
      mesh.setColorAt(slot, this.scratchTint);
    }

    for (const speciesId of FLORA_SPECIES_ORDER) {
      const mesh = this.meshes[speciesId];
      mesh.count = counts[speciesId];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    for (const speciesId of FLORA_SPECIES_ORDER) {
      const mesh = this.meshes[speciesId];
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}
