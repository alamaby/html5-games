import * as THREE from 'three';
import { ENV_FIXED_DT, EnvironmentSimulation } from '../simulation/EnvironmentSimulation';
import { FloraSimulation } from '../simulation/FloraSimulation';
import { SolarSimulation } from '../simulation/SolarSimulation';
import type {
  FloraEvent,
  FloraSpeciesId,
  GlobalTelemetry,
  SimulationSpeed,
  SurfaceOverlayMode,
  TileSnapshot,
} from '../simulation/types';
import { AsteroidBuilder, type AsteroidBuildResult } from '../world/AsteroidBuilder';
import { AsteroidSurfaceVisualizer } from '../world/AsteroidSurfaceVisualizer';
import { FloraRenderer } from '../world/FloraRenderer';
import { Starfield } from '../world/Starfield';
import { TileHighlightOverlay } from '../world/TileHighlightOverlay';
import { TilePicker } from './TilePicker';
import { TrackballRotator } from './TrackballRotator';

export interface EngineCallbacks {
  onSelectionChange?: (snapshot: TileSnapshot | null) => void;
  onTileUpdate?: (snapshot: TileSnapshot) => void;
  onTelemetryUpdate?: (telemetry: GlobalTelemetry) => void;
  onFloraEvent?: (event: FloraEvent) => void;
}

/**
 * Arah matahari tetap datang dari sisi kanan (+X).
 * Kamera terkunci di sumbu +Z menghadap asal (0, 0, 0), sehingga garis batas
 * siang-malam (terminator, x = 0) membelah asteroid tepat di tengah layar.
 */
export const SUN_DIRECTION = new THREE.Vector3(1, 0, 0);

const TELEMETRY_INTERVAL_SEC = 0.2;

export class Engine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly timer: THREE.Timer;

  private readonly asteroid: AsteroidBuildResult;
  private readonly surfaceVisualizer: AsteroidSurfaceVisualizer;
  private readonly floraRenderer: FloraRenderer;
  private readonly starfield: Starfield;
  private readonly highlightOverlay: TileHighlightOverlay;
  private readonly solarSimulation: SolarSimulation;
  private readonly environmentSimulation: EnvironmentSimulation;
  private readonly floraSimulation: FloraSimulation;
  private readonly rotator: TrackballRotator;
  private readonly picker: TilePicker;
  private readonly callbacks: EngineCallbacks;

  private selectedTileId: number | null = null;
  private telemetryElapsed = 0;
  private readonly handleResize: () => void;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060911);

    // Kamera terkunci pada sumbu +Z menatap garis terminator di pusat asteroid.
    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.1,
      300,
    );
    this.camera.position.set(0, 0, 6.8);
    this.camera.lookAt(0, 0, 0);

    this.setupLighting();

    this.starfield = new Starfield(101);
    this.scene.add(this.starfield.group);

    this.asteroid = AsteroidBuilder.build({
      radius: 2.0,
      detail: 2,
      seed: 42,
      displacementAmplitude: 0.17,
    });
    this.scene.add(this.asteroid.group);

    this.highlightOverlay = new TileHighlightOverlay(this.asteroid.tiles);
    this.asteroid.group.add(this.highlightOverlay.group);

    this.solarSimulation = new SolarSimulation(this.asteroid.tiles, SUN_DIRECTION);
    this.solarSimulation.updateSolarExposure(this.asteroid.group.quaternion);

    this.environmentSimulation = new EnvironmentSimulation(this.asteroid.tiles);
    this.environmentSimulation.seedInitialThermalEquilibrium();

    this.floraSimulation = new FloraSimulation(this.asteroid.tiles);
    this.floraSimulation.seedStarterFlora();

    this.surfaceVisualizer = new AsteroidSurfaceVisualizer(
      this.asteroid.mesh.geometry,
      this.asteroid.tiles,
    );
    this.surfaceVisualizer.updateColors();

    this.floraRenderer = new FloraRenderer(this.asteroid.tiles);
    this.floraRenderer.syncFromTiles();
    this.asteroid.group.add(this.floraRenderer.group);

    this.rotator = new TrackballRotator(this.canvas, this.asteroid.group, this.camera, {
      minDistance: 4.0,
      maxDistance: 11.5,
      rotateSpeed: 1.15,
      inertiaDamping: 5.5,
    });

    this.picker = new TilePicker(this.canvas, this.camera, this.asteroid.mesh, {
      onHover: (tileId) => {
        this.highlightOverlay.setHoveredTile(tileId);
      },
      onSelect: (tileId) => {
        this.selectTile(tileId);
      },
    });

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.handleResize = () => {
      const width = window.innerWidth;
      const height = Math.max(window.innerHeight, 1);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.setSize(width, height, false);
    };
    window.addEventListener('resize', this.handleResize);
  }

  private setupLighting(): void {
    const sunLight = new THREE.DirectionalLight(0xfff1d6, 3.2);
    sunLight.position.copy(SUN_DIRECTION).multiplyScalar(20);
    sunLight.target.position.set(0, 0, 0);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 32;
    sunLight.shadow.camera.left = -3.8;
    sunLight.shadow.camera.right = 3.8;
    sunLight.shadow.camera.top = 3.8;
    sunLight.shadow.camera.bottom = -3.8;
    sunLight.shadow.bias = -0.0005;

    this.scene.add(sunLight);
    this.scene.add(sunLight.target);

    // Cahaya lingkungan gelap kebiruan berintensitas rendah agar siluet sisi Dark & Frost Fern
    // tetap dapat dikenali saat interaksi tanpa mengaburkan batas siang-malam.
    const starlightFill = new THREE.HemisphereLight(0x5271a8, 0x101829, 0.28);
    this.scene.add(starlightFill);
  }

  public start(): void {
    this.emitTelemetry();

    this.renderer.setAnimationLoop(() => {
      this.timer.update();
      const dt = this.timer.getDelta();

      this.rotator.update(dt);
      this.solarSimulation.updateSolarExposure(this.asteroid.group.quaternion);

      const stepsRun = this.environmentSimulation.update(dt);
      if (stepsRun > 0) {
        for (let step = 0; step < stepsRun; step++) {
          const floraEvents = this.floraSimulation.stepFixed(ENV_FIXED_DT);
          for (let e = 0; e < floraEvents.length; e++) {
            this.callbacks.onFloraEvent?.(floraEvents[e]);
          }
        }
        this.surfaceVisualizer.updateColors();
        this.floraRenderer.syncFromTiles();
      }

      if (this.selectedTileId !== null) {
        const snapshot = this.solarSimulation.getTileSnapshot(this.selectedTileId);
        if (snapshot) {
          this.callbacks.onTileUpdate?.(snapshot);
        }
      }

      this.telemetryElapsed += dt;
      if (this.telemetryElapsed >= TELEMETRY_INTERVAL_SEC) {
        this.telemetryElapsed = 0;
        this.emitTelemetry();
      }

      this.renderer.render(this.scene, this.camera);
    });
  }

  public selectTile(tileId: number | null): void {
    if (tileId !== null && (tileId < 0 || tileId >= this.solarSimulation.getTileCount())) {
      return;
    }

    this.selectedTileId = tileId;
    this.highlightOverlay.setSelectedTile(tileId);

    const snapshot = tileId !== null ? this.solarSimulation.getTileSnapshot(tileId) : null;
    this.callbacks.onSelectionChange?.(snapshot);
  }

  public plantOnTile(tileId: number, speciesId?: FloraSpeciesId): void {
    const targetSpecies = speciesId ?? this.floraSimulation.getSelectedSpecies();
    const result = this.floraSimulation.plant(tileId, targetSpecies);
    if (!result.ok) {
      return;
    }
    this.floraRenderer.syncFromTiles();
    if (result.event) {
      this.callbacks.onFloraEvent?.(result.event);
    }
    this.refreshSelectedTileAndTelemetry();
  }

  public harvestTile(tileId: number): void {
    const result = this.floraSimulation.harvest(tileId);
    if (!result.ok) {
      return;
    }
    this.floraRenderer.syncFromTiles();
    this.surfaceVisualizer.updateColors();
    if (result.event) {
      this.callbacks.onFloraEvent?.(result.event);
    }
    this.refreshSelectedTileAndTelemetry();
  }

  public removeOrCompostTile(tileId: number): void {
    const result = this.floraSimulation.removeOrCompost(tileId);
    if (!result.ok) {
      return;
    }
    this.floraRenderer.syncFromTiles();
    this.surfaceVisualizer.updateColors();
    if (result.event) {
      this.callbacks.onFloraEvent?.(result.event);
    }
    this.refreshSelectedTileAndTelemetry();
  }

  public selectSpecies(species: FloraSpeciesId): void {
    this.floraSimulation.setSelectedSpecies(species);
    this.emitTelemetry();
  }

  public getSelectedTileId(): number | null {
    return this.selectedTileId;
  }

  public resetOrientation(): void {
    this.rotator.resetView();
    this.solarSimulation.updateSolarExposure(this.asteroid.group.quaternion);
    this.refreshSelectedTileAndTelemetry();
  }

  public togglePaused(): boolean {
    const paused = this.environmentSimulation.togglePaused();
    this.emitTelemetry();
    return paused;
  }

  public setSpeed(speed: SimulationSpeed): void {
    this.environmentSimulation.setSpeed(speed);
    this.environmentSimulation.setPaused(false);
    this.emitTelemetry();
  }

  public setOverlayMode(mode: SurfaceOverlayMode): void {
    this.surfaceVisualizer.setMode(mode);
    this.emitTelemetry();
  }

  public getTelemetry(): GlobalTelemetry {
    const averages = this.environmentSimulation.getAverages();
    return {
      averageMoisture: averages.moisture,
      averageTemperature: averages.temperature,
      averageNutrients: averages.nutrients,
      zoneCounts: this.solarSimulation.getZoneCounts(),
      isPaused: this.environmentSimulation.getPaused(),
      speed: this.environmentSimulation.getSpeed(),
      overlayMode: this.surfaceVisualizer.getMode(),
      flora: this.floraSimulation.getInventorySnapshot(),
    };
  }

  private refreshSelectedTileAndTelemetry(): void {
    if (this.selectedTileId !== null) {
      const snapshot = this.solarSimulation.getTileSnapshot(this.selectedTileId);
      if (snapshot) {
        this.callbacks.onTileUpdate?.(snapshot);
      }
    }
    this.emitTelemetry();
  }

  private emitTelemetry(): void {
    this.callbacks.onTelemetryUpdate?.(this.getTelemetry());
  }

  public getTileCount(): number {
    return this.solarSimulation.getTileCount();
  }

  public dispose(): void {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.handleResize);
    this.timer.dispose();
    this.rotator.dispose();
    this.picker.dispose();
    this.highlightOverlay.dispose();
    this.floraRenderer.dispose();
    this.starfield.dispose();

    this.asteroid.mesh.geometry.dispose();
    this.asteroid.mesh.material.dispose();
    this.asteroid.tileEdges.geometry.dispose();
    this.asteroid.tileEdges.material.dispose();

    this.renderer.dispose();
  }
}
