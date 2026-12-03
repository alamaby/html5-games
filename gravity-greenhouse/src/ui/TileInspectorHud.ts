import type {
  GlobalTelemetry,
  SimulationSpeed,
  SolarZone,
  SurfaceOverlayMode,
  ThermalState,
  TileSnapshot,
} from '../simulation/types';

export interface TileInspectorHudCallbacks {
  onSelectNeighbor: (tileId: number) => void;
  onClearSelection: () => void;
  onResetOrientation: () => void;
  onTogglePause: () => void;
  onSelectSpeed: (speed: SimulationSpeed) => void;
  onSelectOverlay: (mode: SurfaceOverlayMode) => void;
}

function formatTileId(id: number): string {
  return `#${String(id).padStart(3, '0')}`;
}

function formatSigned(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return value > 0 ? `+${fixed}` : fixed;
}

function formatMoistureRate(rate: number): { text: string; trend: 'up' | 'down' | 'flat' } {
  if (rate > 0.05) {
    return { text: `+${rate.toFixed(1)}/s`, trend: 'up' };
  }
  if (rate < -0.05) {
    return { text: `${rate.toFixed(1)}/s`, trend: 'down' };
  }
  return { text: '0.0/s', trend: 'flat' };
}

export class TileInspectorHud {
  private readonly root: HTMLElement;
  private readonly callbacks: TileInspectorHudCallbacks;

  private readonly globalStatsEl: HTMLElement;
  private readonly pauseButtonEl: HTMLButtonElement;
  private readonly speedButtons: HTMLButtonElement[];
  private readonly overlayButtons: HTMLButtonElement[];
  private readonly resetButtonEl: HTMLButtonElement;

  private readonly emptyStateEl: HTMLElement;
  private readonly detailsEl: HTMLElement;
  private readonly tileIdEl: HTMLElement;
  private readonly zoneBadgeEl: HTMLElement;
  private readonly exposureValueEl: HTMLElement;
  private readonly exposureMarkerEl: HTMLElement;
  private readonly tempValueEl: HTMLElement;
  private readonly tempStateEl: HTMLElement;
  private readonly tempMarkerEl: HTMLElement;
  private readonly moistureValueEl: HTMLElement;
  private readonly moistureRateEl: HTMLElement;
  private readonly moistureFillEl: HTMLElement;
  private readonly nutrientsValueEl: HTMLElement;
  private readonly nutrientsFillEl: HTMLElement;
  private readonly neighborsContainerEl: HTMLElement;
  private readonly closeButtonEl: HTMLButtonElement;

  private readonly totalTiles: number;
  private renderedTileId: number | null = null;
  private renderedExposureText = '';
  private renderedZone: SolarZone | null = null;
  private renderedTempText = '';
  private renderedThermalState: ThermalState | null = null;
  private renderedMoistureText = '';
  private renderedMoistureRateText = '';
  private renderedNutrientsText = '';
  private renderedGlobalStats = '';

  private readonly handleKeyDown: (event: KeyboardEvent) => void;

  constructor(root: HTMLElement, totalTiles: number, callbacks: TileInspectorHudCallbacks) {
    this.root = root;
    this.totalTiles = totalTiles;
    this.callbacks = callbacks;

    this.root.innerHTML = `
      <header class="hud-topbar">
        <div class="hud-brand">
          <h1 class="hud-title">Gravity Greenhouse</h1>
          <p class="hud-subtitle" data-field="global-stats">${totalTiles} tile · Memuat telemetri...</p>
        </div>

        <div class="hud-controls">
          <div class="control-group" role="group" aria-label="Mode tampilan permukaan">
            <button type="button" class="seg-btn" data-overlay="natural" aria-pressed="true" title="Tampilan alami (1)">Natural</button>
            <button type="button" class="seg-btn" data-overlay="moisture" aria-pressed="false" title="Peta kelembapan (2)">Moisture</button>
            <button type="button" class="seg-btn" data-overlay="temperature" aria-pressed="false" title="Peta suhu (3)">Suhu</button>
            <button type="button" class="seg-btn" data-overlay="nutrients" aria-pressed="false" title="Peta nutrien (4)">Nutrien</button>
          </div>

          <div class="control-group" role="group" aria-label="Kecepatan simulasi">
            <button type="button" class="seg-btn seg-btn--pause" data-action="pause" aria-pressed="false" title="Jeda atau lanjutkan simulasi (Spasi)">Jeda</button>
            <button type="button" class="seg-btn" data-speed="1" aria-pressed="true">1x</button>
            <button type="button" class="seg-btn" data-speed="2" aria-pressed="false">2x</button>
            <button type="button" class="seg-btn" data-speed="4" aria-pressed="false">4x</button>
          </div>

          <button type="button" class="hud-action-btn" data-action="reset" title="Reset orientasi asteroid (R)">Reset</button>
        </div>
      </header>

      <aside class="inspector-panel" aria-live="polite" aria-label="Inspektor Tile">
        <div class="inspector-empty" data-section="empty">
          <p class="inspector-empty-title">Inspektor Tile</p>
          <p class="inspector-empty-desc">
            Klik segitiga pada asteroid untuk memantau paparan surya, suhu, evaporasi/kondensasi air, difusi tetangga, dan nutrien.
          </p>
        </div>

        <div class="inspector-details" data-section="details" hidden>
          <div class="inspector-header">
            <div class="inspector-id-group">
              <span class="inspector-eyebrow">Tile Terpilih</span>
              <h2 class="inspector-tile-id" data-field="tile-id">#000</h2>
            </div>
            <div class="inspector-header-actions">
              <span class="zone-badge" data-field="zone">Twilight</span>
              <button
                type="button"
                class="inspector-close-btn"
                data-action="close"
                aria-label="Tutup inspektor tile"
                title="Tutup (Esc)"
              >
                &times;
              </button>
            </div>
          </div>

          <div class="metric-block">
            <div class="metric-row">
              <span class="metric-label">Solar Exposure</span>
              <span class="metric-value metric-mono" data-field="exposure">0.00</span>
            </div>
            <div class="exposure-track" aria-hidden="true">
              <div class="exposure-twilight-band"></div>
              <div class="exposure-zero-tick"></div>
              <div class="exposure-marker" data-field="exposure-marker"></div>
            </div>
            <div class="exposure-scale">
              <span>Dark (-1.0)</span>
              <span>Terminator</span>
              <span>Sunlit (+1.0)</span>
            </div>
          </div>

          <div class="metric-block">
            <div class="metric-row">
              <span class="metric-label">Suhu Permukaan</span>
              <div class="metric-value-group">
                <span class="thermal-tag" data-field="thermal-state">Temperate</span>
                <span class="metric-value metric-mono" data-field="temperature">+14.0°C</span>
              </div>
            </div>
            <div class="thermal-track" aria-hidden="true">
              <div class="thermal-freeze-tick"></div>
              <div class="exposure-marker" data-field="temp-marker"></div>
            </div>
            <div class="exposure-scale">
              <span>-60°C</span>
              <span>0°C</span>
              <span>+65°C</span>
            </div>
          </div>

          <div class="metric-grid">
            <div class="metric-block">
              <div class="metric-row">
                <span class="metric-label">Moisture</span>
                <div class="metric-value-group">
                  <span class="rate-chip" data-field="moisture-rate">0.0/s</span>
                  <span class="metric-value metric-mono" data-field="moisture">0%</span>
                </div>
              </div>
              <div class="meter-track">
                <div class="meter-fill meter-fill--moisture" data-field="moisture-fill"></div>
              </div>
            </div>

            <div class="metric-block">
              <div class="metric-row">
                <span class="metric-label">Nutrients</span>
                <span class="metric-value metric-mono" data-field="nutrients">0%</span>
              </div>
              <div class="meter-track">
                <div class="meter-fill meter-fill--nutrients" data-field="nutrients-fill"></div>
              </div>
            </div>
          </div>

          <div class="neighbors-block">
            <span class="metric-label">Tile Tetangga (Difusi Sisi Bersama)</span>
            <div class="neighbors-list" data-field="neighbors"></div>
          </div>
        </div>
      </aside>
    `;

    this.globalStatsEl = this.mustQuery('[data-field="global-stats"]');
    this.pauseButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="pause"]');
    this.speedButtons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-speed]'));
    this.overlayButtons = Array.from(
      this.root.querySelectorAll<HTMLButtonElement>('[data-overlay]'),
    );
    this.resetButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="reset"]');

    this.emptyStateEl = this.mustQuery('[data-section="empty"]');
    this.detailsEl = this.mustQuery('[data-section="details"]');
    this.tileIdEl = this.mustQuery('[data-field="tile-id"]');
    this.zoneBadgeEl = this.mustQuery('[data-field="zone"]');
    this.exposureValueEl = this.mustQuery('[data-field="exposure"]');
    this.exposureMarkerEl = this.mustQuery('[data-field="exposure-marker"]');
    this.tempValueEl = this.mustQuery('[data-field="temperature"]');
    this.tempStateEl = this.mustQuery('[data-field="thermal-state"]');
    this.tempMarkerEl = this.mustQuery('[data-field="temp-marker"]');
    this.moistureValueEl = this.mustQuery('[data-field="moisture"]');
    this.moistureRateEl = this.mustQuery('[data-field="moisture-rate"]');
    this.moistureFillEl = this.mustQuery('[data-field="moisture-fill"]');
    this.nutrientsValueEl = this.mustQuery('[data-field="nutrients"]');
    this.nutrientsFillEl = this.mustQuery('[data-field="nutrients-fill"]');
    this.neighborsContainerEl = this.mustQuery('[data-field="neighbors"]');
    this.closeButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="close"]');

    this.closeButtonEl.addEventListener('click', () => {
      this.callbacks.onClearSelection();
    });

    this.resetButtonEl.addEventListener('click', () => {
      this.callbacks.onResetOrientation();
    });

    this.pauseButtonEl.addEventListener('click', () => {
      this.callbacks.onTogglePause();
    });

    for (const btn of this.speedButtons) {
      btn.addEventListener('click', () => {
        const parsed = Number(btn.dataset.speed) as SimulationSpeed;
        if (parsed === 1 || parsed === 2 || parsed === 4) {
          this.callbacks.onSelectSpeed(parsed);
        }
      });
    }

    for (const btn of this.overlayButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.overlay as SurfaceOverlayMode | undefined;
        if (mode) {
          this.callbacks.onSelectOverlay(mode);
        }
      });
    }

    this.handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key === 'Escape' && this.renderedTileId !== null) {
        this.callbacks.onClearSelection();
        return;
      }

      if (event.key === 'r' || event.key === 'R') {
        this.callbacks.onResetOrientation();
        return;
      }

      if (event.code === 'Space') {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'BUTTON' && activeTag !== 'INPUT') {
          event.preventDefault();
          this.callbacks.onTogglePause();
        }
        return;
      }

      if (event.key === '1') this.callbacks.onSelectOverlay('natural');
      if (event.key === '2') this.callbacks.onSelectOverlay('moisture');
      if (event.key === '3') this.callbacks.onSelectOverlay('temperature');
      if (event.key === '4') this.callbacks.onSelectOverlay('nutrients');
    };
    window.addEventListener('keydown', this.handleKeyDown);
  }

  private mustQuery<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`HUD element missing for selector: ${selector}`);
    }
    return el;
  }

  public updateGlobalTelemetry(telemetry: GlobalTelemetry): void {
    const statsText = `${this.totalTiles} tile · Air ${telemetry.averageMoisture.toFixed(0)}% · Suhu ${formatSigned(telemetry.averageTemperature, 1)}°C`;
    if (statsText !== this.renderedGlobalStats) {
      this.renderedGlobalStats = statsText;
      this.globalStatsEl.textContent = statsText;
    }

    this.pauseButtonEl.textContent = telemetry.isPaused ? 'Lanjut' : 'Jeda';
    this.pauseButtonEl.setAttribute('aria-pressed', String(telemetry.isPaused));

    for (const btn of this.speedButtons) {
      const isActive = !telemetry.isPaused && Number(btn.dataset.speed) === telemetry.speed;
      btn.setAttribute('aria-pressed', String(isActive));
    }

    for (const btn of this.overlayButtons) {
      const isActive = btn.dataset.overlay === telemetry.overlayMode;
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  public showTile(snapshot: TileSnapshot | null): void {
    if (!snapshot) {
      this.renderedTileId = null;
      this.renderedZone = null;
      this.renderedExposureText = '';
      this.renderedTempText = '';
      this.renderedThermalState = null;
      this.renderedMoistureText = '';
      this.renderedMoistureRateText = '';
      this.renderedNutrientsText = '';
      this.emptyStateEl.hidden = false;
      this.detailsEl.hidden = true;
      return;
    }

    this.emptyStateEl.hidden = true;
    this.detailsEl.hidden = false;

    if (this.renderedTileId !== snapshot.id) {
      this.renderedTileId = snapshot.id;
      this.tileIdEl.textContent = `Tile ${formatTileId(snapshot.id)}`;
      this.renderNeighborButtons(snapshot.neighborIds);
    }

    this.updateLiveMetrics(snapshot);
  }

  public updateLiveMetrics(snapshot: TileSnapshot): void {
    if (this.renderedTileId !== snapshot.id) {
      return;
    }

    const exposureText = formatSigned(snapshot.solarExposure, 2);
    if (exposureText !== this.renderedExposureText) {
      this.renderedExposureText = exposureText;
      this.exposureValueEl.textContent = exposureText;
      const percent = ((snapshot.solarExposure + 1) / 2) * 100;
      this.exposureMarkerEl.style.left = `${percent.toFixed(1)}%`;
    }

    if (snapshot.zone !== this.renderedZone) {
      this.renderedZone = snapshot.zone;
      this.zoneBadgeEl.textContent = snapshot.zone;
      this.zoneBadgeEl.dataset.zone = snapshot.zone.toLowerCase();
    }

    const tempText = `${formatSigned(snapshot.temperature, 1)}°C`;
    if (tempText !== this.renderedTempText) {
      this.renderedTempText = tempText;
      this.tempValueEl.textContent = tempText;
      const tempPct = Math.max(0, Math.min(100, ((snapshot.temperature + 60) / 125) * 100));
      this.tempMarkerEl.style.left = `${tempPct.toFixed(1)}%`;
    }

    if (snapshot.thermalState !== this.renderedThermalState) {
      this.renderedThermalState = snapshot.thermalState;
      this.tempStateEl.textContent = snapshot.thermalState;
      this.tempStateEl.dataset.thermal = snapshot.thermalState.toLowerCase();
    }

    const moistureText = `${snapshot.moisture.toFixed(1)}%`;
    if (moistureText !== this.renderedMoistureText) {
      this.renderedMoistureText = moistureText;
      this.moistureValueEl.textContent = moistureText;
      this.moistureFillEl.style.width = `${Math.max(0, Math.min(100, snapshot.moisture)).toFixed(1)}%`;
    }

    const rateInfo = formatMoistureRate(snapshot.moistureRate);
    if (rateInfo.text !== this.renderedMoistureRateText) {
      this.renderedMoistureRateText = rateInfo.text;
      this.moistureRateEl.textContent = rateInfo.text;
      this.moistureRateEl.dataset.trend = rateInfo.trend;
    }

    const nutrientsText = `${snapshot.nutrients.toFixed(1)}%`;
    if (nutrientsText !== this.renderedNutrientsText) {
      this.renderedNutrientsText = nutrientsText;
      this.nutrientsValueEl.textContent = nutrientsText;
      this.nutrientsFillEl.style.width = `${Math.max(0, Math.min(100, snapshot.nutrients)).toFixed(1)}%`;
    }
  }

  private renderNeighborButtons(neighborIds: readonly number[]): void {
    this.neighborsContainerEl.replaceChildren();
    for (const neighborId of neighborIds) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'neighbor-chip';
      btn.textContent = formatTileId(neighborId);
      btn.title = `Pilih Tile ${formatTileId(neighborId)}`;
      btn.addEventListener('click', () => {
        this.callbacks.onSelectNeighbor(neighborId);
      });
      this.neighborsContainerEl.appendChild(btn);
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.root.replaceChildren();
  }
}
