import {
  FLORA_CATALOG,
  FLORA_SPECIES_ORDER,
  evaluateTileSuitability,
} from '../simulation/FloraCatalog';
import type {
  FloraEvent,
  FloraSpeciesId,
  GlobalTelemetry,
  PlantStage,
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
  onSelectSpecies: (species: FloraSpeciesId) => void;
  onPlant: (tileId: number, species: FloraSpeciesId) => void;
  onHarvest: (tileId: number) => void;
  onRemovePlant: (tileId: number) => void;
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

function suitabilityTier(score: number): { label: string; tier: 'ideal' | 'fair' | 'poor' } {
  if (score >= 0.72) {
    return { label: 'Ideal', tier: 'ideal' };
  }
  if (score >= 0.45) {
    return { label: 'Cukup', tier: 'fair' };
  }
  return { label: 'Stres', tier: 'poor' };
}

export class TileInspectorHud {
  private readonly root: HTMLElement;
  private readonly callbacks: TileInspectorHudCallbacks;

  private readonly globalStatsEl: HTMLElement;
  private readonly biomassValueEl: HTMLElement;
  private readonly floraCountValueEl: HTMLElement;
  private readonly pauseButtonEl: HTMLButtonElement;
  private readonly speedButtons: HTMLButtonElement[];
  private readonly overlayButtons: HTMLButtonElement[];
  private readonly resetButtonEl: HTMLButtonElement;

  private readonly seedDockButtons: Map<FloraSpeciesId, HTMLButtonElement> = new Map();
  private readonly seedDockCounts: Map<FloraSpeciesId, HTMLElement> = new Map();
  private readonly seedDockDescEl: HTMLElement;
  private readonly eventToastEl: HTMLElement;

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

  private readonly floraEmptySectionEl: HTMLElement;
  private readonly floraPlantButtons: Map<FloraSpeciesId, HTMLButtonElement> = new Map();
  private readonly floraPlantSuitabilityEls: Map<FloraSpeciesId, HTMLElement> = new Map();
  private readonly floraPlantSeedEls: Map<FloraSpeciesId, HTMLElement> = new Map();

  private readonly floraOccupiedSectionEl: HTMLElement;
  private readonly plantNameEl: HTMLElement;
  private readonly plantStageEl: HTMLElement;
  private readonly plantOriginEl: HTMLElement;
  private readonly plantStressEl: HTMLElement;
  private readonly plantGrowthValueEl: HTMLElement;
  private readonly plantGrowthFillEl: HTMLElement;
  private readonly plantHealthValueEl: HTMLElement;
  private readonly plantHealthFillEl: HTMLElement;
  private readonly plantSpreadNoteEl: HTMLElement;
  private readonly harvestButtonEl: HTMLButtonElement;
  private readonly removeButtonEl: HTMLButtonElement;

  private readonly totalTiles: number;
  private currentSeeds: Record<FloraSpeciesId, number> = {
    sunbloom: 5,
    twilight_moss: 6,
    frost_fern: 5,
  };
  private selectedSpecies: FloraSpeciesId = 'twilight_moss';
  private lastSnapshot: TileSnapshot | null = null;
  private toastTimeoutId: number | null = null;

  private renderedTileId: number | null = null;
  private renderedExposureText = '';
  private renderedZone: SolarZone | null = null;
  private renderedTempText = '';
  private renderedThermalState: ThermalState | null = null;
  private renderedMoistureText = '';
  private renderedMoistureRateText = '';
  private renderedNutrientsText = '';
  private renderedGlobalStats = '';
  private renderedPlantStage: PlantStage | null = null;
  private renderedPlantSpecies: FloraSpeciesId | null = null;

  private readonly handleKeyDown: (event: KeyboardEvent) => void;

  constructor(root: HTMLElement, totalTiles: number, callbacks: TileInspectorHudCallbacks) {
    this.root = root;
    this.totalTiles = totalTiles;
    this.callbacks = callbacks;

    const seedDockMarkup = FLORA_SPECIES_ORDER.map((id, idx) => {
      const def = FLORA_CATALOG[id];
      const shortcut = ['Q', 'W', 'E'][idx];
      return `
        <button
          type="button"
          class="seed-card"
          data-dock-species="${id}"
          aria-pressed="${id === 'twilight_moss' ? 'true' : 'false'}"
          title="Pilih ${def.name} (${shortcut})"
        >
          <span class="seed-swatch" style="background:${def.accentColor}"></span>
          <span class="seed-card-info">
            <span class="seed-card-name">${def.name}</span>
            <span class="seed-card-zone">${def.preferredZone}</span>
          </span>
          <span class="seed-card-count" data-dock-count="${id}">0</span>
        </button>
      `;
    }).join('');

    const plantOptionsMarkup = FLORA_SPECIES_ORDER.map((id) => {
      const def = FLORA_CATALOG[id];
      return `
        <button type="button" class="plant-option-btn" data-plant-species="${id}">
          <span class="plant-option-main">
            <span class="seed-swatch" style="background:${def.accentColor}"></span>
            <span class="plant-option-name">${def.name}</span>
            <span class="suitability-pill" data-plant-suitability="${id}">Cukup</span>
          </span>
          <span class="plant-option-seed metric-mono" data-plant-seed="${id}">0 benih</span>
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <header class="hud-topbar">
        <div class="hud-brand">
          <div class="hud-brand-row">
            <h1 class="hud-title">Gravity Greenhouse</h1>
            <div class="resource-pills">
              <span class="resource-pill">Biomassa <strong class="metric-mono" data-field="biomass">0</strong></span>
              <span class="resource-pill">Flora <strong class="metric-mono" data-field="flora-count">0</strong></span>
            </div>
          </div>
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

      <div class="event-toast" data-field="event-toast" role="status" aria-live="polite" hidden></div>

      <div class="hud-bottom-row">
        <section class="seed-dock" aria-label="Katalog benih flora">
          <div class="seed-dock-cards">${seedDockMarkup}</div>
          <p class="seed-dock-desc" data-field="seed-desc">${FLORA_CATALOG.twilight_moss.summary}</p>
        </section>

        <aside class="inspector-panel" aria-live="polite" aria-label="Inspektor Tile">
          <div class="inspector-empty" data-section="empty">
            <p class="inspector-empty-title">Inspektor &amp; Kebun Tile</p>
            <p class="inspector-empty-desc">
              Klik segitiga pada asteroid untuk memeriksa kondisi tanah, menanam benih (P), atau memanen flora matang (H).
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

            <div class="flora-block">
              <div data-flora-section="empty">
                <span class="metric-label">Tanam Flora di Tile Ini</span>
                <div class="plant-options-list">${plantOptionsMarkup}</div>
              </div>

              <div data-flora-section="occupied" hidden>
                <div class="flora-occupied-header">
                  <div class="flora-name-group">
                    <strong class="flora-name" data-field="plant-name">Sunbloom</strong>
                    <span class="origin-tag" data-field="plant-origin" hidden>Tersebar alami</span>
                  </div>
                  <span class="stage-badge" data-field="plant-stage">Sprout</span>
                </div>

                <p class="stress-banner" data-field="plant-stress" hidden></p>

                <div class="metric-grid">
                  <div class="metric-block metric-block--tight">
                    <div class="metric-row">
                      <span class="metric-label">Pertumbuhan</span>
                      <span class="metric-value metric-mono" data-field="plant-growth">0%</span>
                    </div>
                    <div class="meter-track">
                      <div class="meter-fill meter-fill--growth" data-field="plant-growth-fill"></div>
                    </div>
                  </div>

                  <div class="metric-block metric-block--tight">
                    <div class="metric-row">
                      <span class="metric-label">Kesehatan</span>
                      <span class="metric-value metric-mono" data-field="plant-health">100%</span>
                    </div>
                    <div class="meter-track">
                      <div class="meter-fill meter-fill--health" data-field="plant-health-fill"></div>
                    </div>
                  </div>
                </div>

                <p class="spread-note" data-field="plant-spread-note" hidden></p>

                <div class="flora-actions">
                  <button type="button" class="flora-btn flora-btn--harvest" data-action="harvest" hidden>
                    Panen (H)
                  </button>
                  <button type="button" class="flora-btn flora-btn--remove" data-action="remove-plant">
                    Cabut
                  </button>
                </div>
              </div>
            </div>

            <div class="neighbors-block">
              <span class="metric-label">Tile Tetangga (Difusi &amp; Sebar Benih)</span>
              <div class="neighbors-list" data-field="neighbors"></div>
            </div>
          </div>
        </aside>
      </div>
    `;

    this.globalStatsEl = this.mustQuery('[data-field="global-stats"]');
    this.biomassValueEl = this.mustQuery('[data-field="biomass"]');
    this.floraCountValueEl = this.mustQuery('[data-field="flora-count"]');
    this.pauseButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="pause"]');
    this.speedButtons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-speed]'));
    this.overlayButtons = Array.from(
      this.root.querySelectorAll<HTMLButtonElement>('[data-overlay]'),
    );
    this.resetButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="reset"]');
    this.seedDockDescEl = this.mustQuery('[data-field="seed-desc"]');
    this.eventToastEl = this.mustQuery('[data-field="event-toast"]');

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

    this.floraEmptySectionEl = this.mustQuery('[data-flora-section="empty"]');
    this.floraOccupiedSectionEl = this.mustQuery('[data-flora-section="occupied"]');
    this.plantNameEl = this.mustQuery('[data-field="plant-name"]');
    this.plantStageEl = this.mustQuery('[data-field="plant-stage"]');
    this.plantOriginEl = this.mustQuery('[data-field="plant-origin"]');
    this.plantStressEl = this.mustQuery('[data-field="plant-stress"]');
    this.plantGrowthValueEl = this.mustQuery('[data-field="plant-growth"]');
    this.plantGrowthFillEl = this.mustQuery('[data-field="plant-growth-fill"]');
    this.plantHealthValueEl = this.mustQuery('[data-field="plant-health"]');
    this.plantHealthFillEl = this.mustQuery('[data-field="plant-health-fill"]');
    this.plantSpreadNoteEl = this.mustQuery('[data-field="plant-spread-note"]');
    this.harvestButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="harvest"]');
    this.removeButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="remove-plant"]');

    for (const id of FLORA_SPECIES_ORDER) {
      const dockBtn = this.mustQuery<HTMLButtonElement>(`[data-dock-species="${id}"]`);
      const dockCount = this.mustQuery(`[data-dock-count="${id}"]`);
      this.seedDockButtons.set(id, dockBtn);
      this.seedDockCounts.set(id, dockCount);

      dockBtn.addEventListener('click', () => {
        this.callbacks.onSelectSpecies(id);
      });

      const plantBtn = this.mustQuery<HTMLButtonElement>(`[data-plant-species="${id}"]`);
      const suitEl = this.mustQuery(`[data-plant-suitability="${id}"]`);
      const seedEl = this.mustQuery(`[data-plant-seed="${id}"]`);
      this.floraPlantButtons.set(id, plantBtn);
      this.floraPlantSuitabilityEls.set(id, suitEl);
      this.floraPlantSeedEls.set(id, seedEl);

      plantBtn.addEventListener('click', () => {
        if (this.renderedTileId !== null) {
          this.callbacks.onSelectSpecies(id);
          this.callbacks.onPlant(this.renderedTileId, id);
        }
      });
    }

    this.closeButtonEl.addEventListener('click', () => {
      this.callbacks.onClearSelection();
    });

    this.resetButtonEl.addEventListener('click', () => {
      this.callbacks.onResetOrientation();
    });

    this.pauseButtonEl.addEventListener('click', () => {
      this.callbacks.onTogglePause();
    });

    this.harvestButtonEl.addEventListener('click', () => {
      if (this.renderedTileId !== null) {
        this.callbacks.onHarvest(this.renderedTileId);
      }
    });

    this.removeButtonEl.addEventListener('click', () => {
      if (this.renderedTileId !== null) {
        this.callbacks.onRemovePlant(this.renderedTileId);
      }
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

      if (event.key === 'q' || event.key === 'Q') this.callbacks.onSelectSpecies('sunbloom');
      if (event.key === 'w' || event.key === 'W') this.callbacks.onSelectSpecies('twilight_moss');
      if (event.key === 'e' || event.key === 'E') this.callbacks.onSelectSpecies('frost_fern');

      if ((event.key === 'p' || event.key === 'P') && this.renderedTileId !== null) {
        if (this.lastSnapshot && this.lastSnapshot.plant === null) {
          this.callbacks.onPlant(this.renderedTileId, this.selectedSpecies);
        }
        return;
      }

      if ((event.key === 'h' || event.key === 'H') && this.renderedTileId !== null) {
        if (this.lastSnapshot?.plant?.stage === 'Mature') {
          this.callbacks.onHarvest(this.renderedTileId);
        }
      }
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

  public showEventToast(event: FloraEvent): void {
    this.eventToastEl.textContent = event.message;
    this.eventToastEl.dataset.kind = event.kind;
    this.eventToastEl.hidden = false;

    if (this.toastTimeoutId !== null) {
      window.clearTimeout(this.toastTimeoutId);
    }
    this.toastTimeoutId = window.setTimeout(() => {
      this.eventToastEl.hidden = true;
      this.toastTimeoutId = null;
    }, 3400);
  }

  public updateGlobalTelemetry(telemetry: GlobalTelemetry): void {
    const statsText = `${this.totalTiles} tile · Air ${telemetry.averageMoisture.toFixed(0)}% · Suhu ${formatSigned(telemetry.averageTemperature, 1)}°C`;
    if (statsText !== this.renderedGlobalStats) {
      this.renderedGlobalStats = statsText;
      this.globalStatsEl.textContent = statsText;
    }

    this.biomassValueEl.textContent = String(telemetry.flora.biomass);
    this.floraCountValueEl.textContent =
      telemetry.flora.maturePlants > 0
        ? `${telemetry.flora.activePlants} (${telemetry.flora.maturePlants} siap panen)`
        : String(telemetry.flora.activePlants);

    this.currentSeeds = { ...telemetry.flora.seeds };
    this.selectedSpecies = telemetry.flora.selectedSpecies;
    this.seedDockDescEl.textContent = FLORA_CATALOG[this.selectedSpecies].summary;

    for (const id of FLORA_SPECIES_ORDER) {
      const dockBtn = this.seedDockButtons.get(id);
      const dockCount = this.seedDockCounts.get(id);
      if (dockBtn) {
        dockBtn.setAttribute('aria-pressed', String(id === this.selectedSpecies));
      }
      if (dockCount) {
        dockCount.textContent = String(telemetry.flora.seeds[id]);
      }

      const plantSeedEl = this.floraPlantSeedEls.get(id);
      const plantBtn = this.floraPlantButtons.get(id);
      if (plantSeedEl) {
        plantSeedEl.textContent = `${telemetry.flora.seeds[id]} benih`;
      }
      if (plantBtn) {
        plantBtn.disabled = telemetry.flora.seeds[id] <= 0;
      }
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
    this.lastSnapshot = snapshot;
    if (!snapshot) {
      this.renderedTileId = null;
      this.renderedZone = null;
      this.renderedExposureText = '';
      this.renderedTempText = '';
      this.renderedThermalState = null;
      this.renderedMoistureText = '';
      this.renderedMoistureRateText = '';
      this.renderedNutrientsText = '';
      this.renderedPlantStage = null;
      this.renderedPlantSpecies = null;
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
    this.lastSnapshot = snapshot;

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

    this.updateFloraSection(snapshot);
  }

  private updateFloraSection(snapshot: TileSnapshot): void {
    const plant = snapshot.plant;

    if (!plant) {
      this.floraEmptySectionEl.hidden = false;
      this.floraOccupiedSectionEl.hidden = true;
      this.renderedPlantStage = null;
      this.renderedPlantSpecies = null;

      for (const id of FLORA_SPECIES_ORDER) {
        const assessment = evaluateTileSuitability(snapshot, id);
        const tier = suitabilityTier(assessment.score);
        const suitEl = this.floraPlantSuitabilityEls.get(id);
        const seedEl = this.floraPlantSeedEls.get(id);
        const btn = this.floraPlantButtons.get(id);

        if (suitEl) {
          suitEl.textContent = tier.label;
          suitEl.dataset.tier = tier.tier;
        }
        if (seedEl) {
          seedEl.textContent = `${this.currentSeeds[id]} benih`;
        }
        if (btn) {
          btn.disabled = this.currentSeeds[id] <= 0;
        }
      }
      return;
    }

    this.floraEmptySectionEl.hidden = true;
    this.floraOccupiedSectionEl.hidden = false;

    const def = FLORA_CATALOG[plant.species];
    if (this.renderedPlantSpecies !== plant.species) {
      this.renderedPlantSpecies = plant.species;
      this.plantNameEl.textContent = def.name;
    }

    if (this.renderedPlantStage !== plant.stage) {
      this.renderedPlantStage = plant.stage;
      this.plantStageEl.textContent = plant.stage;
      this.plantStageEl.dataset.stage = plant.stage.toLowerCase();
    }

    this.plantOriginEl.hidden = plant.origin !== 'spread';

    if (plant.stressReason && plant.stage !== 'Withered') {
      this.plantStressEl.hidden = false;
      this.plantStressEl.textContent = `Stres: ${plant.stressReason}`;
    } else if (plant.stage === 'Withered') {
      this.plantStressEl.hidden = false;
      this.plantStressEl.textContent = 'Tanaman layu. Kompos untuk memulihkan +5% nutrien.';
    } else {
      this.plantStressEl.hidden = true;
    }

    this.plantGrowthValueEl.textContent = `${plant.growth.toFixed(0)}%`;
    this.plantGrowthFillEl.style.width = `${Math.max(0, Math.min(100, plant.growth)).toFixed(1)}%`;
    this.plantHealthValueEl.textContent = `${plant.health.toFixed(0)}%`;
    this.plantHealthFillEl.style.width = `${Math.max(0, Math.min(100, plant.health)).toFixed(1)}%`;

    if (plant.stage === 'Mature' && plant.health >= 70) {
      this.plantSpreadNoteEl.hidden = false;
      this.plantSpreadNoteEl.textContent = `Sebar benih ke tetangga dalam ~${Math.ceil(plant.spreadTimer)} dtk`;
    } else {
      this.plantSpreadNoteEl.hidden = true;
    }

    const isMature = plant.stage === 'Mature';
    this.harvestButtonEl.hidden = !isMature;
    if (isMature) {
      this.harvestButtonEl.textContent = `Panen (+${def.biomassYield} Biomassa, +${def.seedYield} Benih)`;
    }

    if (plant.stage === 'Withered') {
      this.removeButtonEl.textContent = 'Kompos (+5% Nutrien)';
    } else if (plant.stage === 'Sprout' && plant.growth < 25 && plant.health >= 70) {
      this.removeButtonEl.textContent = 'Cabut (+1 Benih)';
    } else {
      this.removeButtonEl.textContent = 'Cabut (+4% Nutrien)';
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
    if (this.toastTimeoutId !== null) {
      window.clearTimeout(this.toastTimeoutId);
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    this.root.replaceChildren();
  }
}
