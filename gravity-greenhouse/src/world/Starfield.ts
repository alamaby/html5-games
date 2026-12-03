import * as THREE from 'three';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function buildStarLayer(
  count: number,
  minRadius: number,
  maxRadius: number,
  size: number,
  opacity: number,
  seed: number,
): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const rand = createSeededRandom(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();

  // Palet temperatur bintang realistis (biru dingin, putih netral, kuning pucat)
  const palette = [0xcad8ff, 0xe8efff, 0xffffff, 0xfff2d6, 0xffdfb0];

  for (let i = 0; i < count; i++) {
    // Distribusi seragam pada kulit bola
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const radius = minRadius + rand() * (maxRadius - minRadius);

    const sinPhi = Math.sin(phi);
    const idx = i * 3;
    positions[idx] = radius * sinPhi * Math.cos(theta);
    positions[idx + 1] = radius * Math.cos(phi);
    positions[idx + 2] = radius * sinPhi * Math.sin(theta);

    const hex = palette[Math.floor(rand() * palette.length)];
    const brightness = 0.55 + rand() * 0.45;
    color.setHex(hex).multiplyScalar(brightness);
    colors[idx] = color.r;
    colors[idx + 1] = color.g;
    colors[idx + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const material = new THREE.PointsMaterial({
    size,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.raycast = () => {};
  return points;
}

export class Starfield {
  public readonly group: THREE.Group;
  private readonly layers: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>[];

  constructor(seed = 101) {
    this.group = new THREE.Group();
    this.group.name = 'Starfield';

    const farLayer = buildStarLayer(1300, 75, 145, 0.45, 0.85, seed);
    const nearLayer = buildStarLayer(280, 48, 82, 0.72, 0.95, seed + 99);

    this.layers = [farLayer, nearLayer];
    this.group.add(farLayer, nearLayer);
  }

  public dispose(): void {
    for (const layer of this.layers) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
