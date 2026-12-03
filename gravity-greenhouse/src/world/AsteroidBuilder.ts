import * as THREE from 'three';
import { classifyThermalState } from '../simulation/EnvironmentSimulation';
import { classifySolarZone } from '../simulation/SolarSimulation';
import type { TileState } from '../simulation/types';

export interface AsteroidBuildOptions {
  radius?: number;
  detail?: number;
  seed?: number;
  displacementAmplitude?: number;
}

export interface AsteroidBuildResult {
  readonly group: THREE.Group;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly tileEdges: THREE.LineSegments<THREE.WireframeGeometry, THREE.LineBasicMaterial>;
  readonly tiles: TileState[];
  readonly radius: number;
}

/**
 * Fungsi medan 3D deterministik halus (tanpa ketergantungan library eksternal)
 * untuk membentuk kontur asteroid low-poly serta variasi kelembapan & nutrien tanah.
 */
function sampleField3D(x: number, y: number, z: number, seed: number): number {
  const s = seed * 1.37;
  const n1 = Math.sin(x * 1.65 + s) * Math.cos(y * 1.45 - s * 0.7) * Math.sin(z * 1.55 + s * 0.4);
  const n2 = Math.sin((x + y) * 2.75 - s * 1.2) * Math.cos((y - z) * 2.35 + s * 0.8) * 0.5;
  const n3 = Math.cos((z - x) * 4.1 + s * 0.5) * 0.25;
  return (n1 + n2 + n3) / 1.75;
}

function quantizeVertexKey(x: number, y: number, z: number): string {
  const scale = 10000;
  return `${Math.round(x * scale)},${Math.round(y * scale)},${Math.round(z * scale)}`;
}

export class AsteroidBuilder {
  public static build(options: AsteroidBuildOptions = {}): AsteroidBuildResult {
    const radius = options.radius ?? 2.0;
    const detail = options.detail ?? 2;
    const seed = options.seed ?? 42;
    const displacementAmplitude = options.displacementAmplitude ?? 0.17;

    // Gunakan IcosahedronGeometry detail 2 dan pastikan non-indexed agar tiap segitiga
    // berdiri sebagai 1 tile diskret dengan 3 vertex unik (faceIndex === tileId).
    const baseGeometry = new THREE.IcosahedronGeometry(radius, detail);
    const geometry = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry;
    if (geometry !== baseGeometry) {
      baseGeometry.dispose();
    }

    const posAttr = geometry.getAttribute('position');
    const vertexCount = posAttr.count;
    const tileCount = Math.floor(vertexCount / 3);

    // Peta kunci posisi vertex awal -> vektor hasil displacement dan daftar tile yang menyentuhnya.
    // Pergeseran dihitung per kunci spasial agar segitiga bertetangga tetap rapat tanpa celah.
    const displacedByKey = new Map<string, THREE.Vector3>();
    const vertexKeyToTiles = new Map<string, number[]>();
    const tileVertexKeys: [string, string, string][] = new Array(tileCount);

    const tempPos = new THREE.Vector3();
    for (let tileId = 0; tileId < tileCount; tileId++) {
      const baseVertex = tileId * 3;
      const keys: [string, string, string] = ['', '', ''];

      for (let corner = 0; corner < 3; corner++) {
        const vIndex = baseVertex + corner;
        tempPos.fromBufferAttribute(posAttr, vIndex);
        const key = quantizeVertexKey(tempPos.x, tempPos.y, tempPos.z);
        keys[corner] = key;

        let displaced = displacedByKey.get(key);
        if (!displaced) {
          const dir = tempPos.clone().normalize();
          const noise = sampleField3D(dir.x, dir.y, dir.z, seed);
          const displacedRadius = radius + noise * displacementAmplitude;
          displaced = dir.multiplyScalar(displacedRadius);
          displacedByKey.set(key, displaced);
        }

        posAttr.setXYZ(vIndex, displaced.x, displaced.y, displaced.z);

        let touchingTiles = vertexKeyToTiles.get(key);
        if (!touchingTiles) {
          touchingTiles = [];
          vertexKeyToTiles.set(key, touchingTiles);
        }
        touchingTiles.push(tileId);
      }

      tileVertexKeys[tileId] = keys;
    }

    posAttr.needsUpdate = true;

    const tiles: TileState[] = new Array(tileCount);
    const colorArray = new Float32Array(vertexCount * 3);
    const edgeA = new THREE.Vector3();
    const edgeB = new THREE.Vector3();
    const tileColor = new THREE.Color();
    const baseRockColor = new THREE.Color(0x6d6a67);
    const moistRockColor = new THREE.Color(0x526973);
    const mineralTintColor = new THREE.Color(0x7c745f);

    for (let tileId = 0; tileId < tileCount; tileId++) {
      const baseVertex = tileId * 3;
      const v0 = new THREE.Vector3().fromBufferAttribute(posAttr, baseVertex);
      const v1 = new THREE.Vector3().fromBufferAttribute(posAttr, baseVertex + 1);
      const v2 = new THREE.Vector3().fromBufferAttribute(posAttr, baseVertex + 2);

      const localCenter = new THREE.Vector3()
        .add(v0)
        .add(v1)
        .add(v2)
        .divideScalar(3);

      edgeA.subVectors(v1, v0);
      edgeB.subVectors(v2, v0);
      const localNormal = new THREE.Vector3().crossVectors(edgeA, edgeB).normalize();
      if (localNormal.dot(localCenter) < 0) {
        localNormal.negate();
      }

      // Bangun daftar neighborIds berdasarkan vertex bersama:
      // Dua segitiga dianggap tetangga langsung bila berbagi 2 vertex (1 sisi bersama),
      // sehingga difusi kelembapan & penyebaran akar tanaman di fase lanjutan mengalir
      // melintasi batas sisi yang nyata dan tidak melompati sudut diagonal sempit.
      const sharedCountByTile = new Map<number, number>();
      const keys = tileVertexKeys[tileId];
      for (let corner = 0; corner < 3; corner++) {
        const candidates = vertexKeyToTiles.get(keys[corner]);
        if (!candidates) continue;
        for (let j = 0; j < candidates.length; j++) {
          const otherId = candidates[j];
          if (otherId === tileId) continue;
          sharedCountByTile.set(otherId, (sharedCountByTile.get(otherId) ?? 0) + 1);
        }
      }

      const neighborIds: number[] = [];
      for (const [otherId, sharedCount] of sharedCountByTile.entries()) {
        if (sharedCount >= 2) {
          neighborIds.push(otherId);
        }
      }
      neighborIds.sort((a, b) => a - b);

      // Inisialisasi kelembapan (moisture) & nutrien (nutrients) deterministik berdasarkan
      // posisi spasial tile agar membentuk kantong es dan urat mineral alami antar tile bertetangga.
      const centerDir = localCenter.clone().normalize();
      const moistureRaw = sampleField3D(centerDir.x * 1.4, centerDir.y * 1.4, centerDir.z * 1.4, seed + 17);
      const nutrientsRaw = sampleField3D(centerDir.x * 1.8, centerDir.y * 1.8, centerDir.z * 1.8, seed + 53);

      const moisture = Math.round(THREE.MathUtils.clamp((moistureRaw * 0.5 + 0.5) * 85 + 10, 5, 95));
      const nutrients = Math.round(THREE.MathUtils.clamp((nutrientsRaw * 0.5 + 0.5) * 85 + 10, 5, 95));

      const initialExposure = 0;
      const rockJitter = 0.94 + (((tileId * 37) % 13) / 13) * 0.12;
      const initialTemperature = 14;
      tiles[tileId] = {
        id: tileId,
        vertices: [v0, v1, v2],
        localCenter,
        localNormal,
        neighborIds,
        rockJitter,
        moisture,
        moistureRate: 0,
        nutrients,
        temperature: initialTemperature,
        thermalState: classifyThermalState(initialTemperature),
        solarExposure: initialExposure,
        zone: classifySolarZone(initialExposure),
        plant: null,
      };

      // Variasi halus warna batuan awal per-tile (diperbarui secara dinamis oleh AsteroidSurfaceVisualizer).
      const moistureFactor = moisture / 100;
      const nutrientFactor = nutrients / 100;
      tileColor.copy(baseRockColor);
      tileColor.lerp(moistRockColor, moistureFactor * 0.32);
      tileColor.lerp(mineralTintColor, nutrientFactor * 0.25);
      tileColor.multiplyScalar(rockJitter);

      for (let corner = 0; corner < 3; corner++) {
        const cOffset = (baseVertex + corner) * 3;
        colorArray[cOffset] = tileColor.r;
        colorArray[cOffset + 1] = tileColor.g;
        colorArray[cOffset + 2] = tileColor.b;
      }
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.06,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'AsteroidSurface';
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const wireframeGeometry = new THREE.WireframeGeometry(geometry);
    const wireframeMaterial = new THREE.LineBasicMaterial({
      color: 0x0e141c,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const tileEdges = new THREE.LineSegments(wireframeGeometry, wireframeMaterial);
    tileEdges.name = 'AsteroidTileEdges';
    tileEdges.scale.setScalar(1.0015);
    tileEdges.raycast = () => {};

    const group = new THREE.Group();
    group.name = 'AsteroidRoot';
    group.add(mesh);
    group.add(tileEdges);

    return {
      group,
      mesh,
      tileEdges,
      tiles,
      radius,
    };
  }
}
