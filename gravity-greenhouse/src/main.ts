import './style.css';
import { Engine } from './core/Engine';
import { TileInspectorHud } from './ui/TileInspectorHud';

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas');
  const hudRoot = document.getElementById('hud-root');

  if (!(canvas instanceof HTMLCanvasElement) || !(hudRoot instanceof HTMLElement)) {
    throw new Error('Root elements (#scene-canvas / #hud-root) tidak ditemukan.');
  }

  let hud: TileInspectorHud | null = null;

  const engine = new Engine(canvas, {
    onSelectionChange: (snapshot) => {
      hud?.showTile(snapshot);
    },
    onTileUpdate: (snapshot) => {
      hud?.updateLiveMetrics(snapshot);
    },
    onTelemetryUpdate: (telemetry) => {
      hud?.updateGlobalTelemetry(telemetry);
    },
  });

  hud = new TileInspectorHud(hudRoot, engine.getTileCount(), {
    onSelectNeighbor: (tileId) => {
      engine.selectTile(tileId);
    },
    onClearSelection: () => {
      engine.selectTile(null);
    },
    onResetOrientation: () => {
      engine.resetOrientation();
    },
    onTogglePause: () => {
      engine.togglePaused();
    },
    onSelectSpeed: (speed) => {
      engine.setSpeed(speed);
    },
    onSelectOverlay: (mode) => {
      engine.setOverlayMode(mode);
    },
  });

  engine.start();

  window.addEventListener('beforeunload', () => {
    hud?.dispose();
    engine.dispose();
  });
}

bootstrap();
