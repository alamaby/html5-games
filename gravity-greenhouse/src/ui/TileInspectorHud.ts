import type { SolarZone, TileSnapshot } from '../simulation/types';

export interface TileInspectorHudCallbacks {
  onSelectNeighbor: (tileId: number) => void;
  onClearSelection: () => void;
  onResetOrientation: () => void;
}

function formatTileId(id: number): string {
  return `#${String(id).padStart(3, '0')}`;
}

function formatExposure(value: number): string {
  const fixed = value.toFixed(2);
  return value > 0 ? `+${fixed}` : fixed;
}

export class TileInspectorHud {
  private readonly root: HTMLElement;
  private readonly callbacks: TileInspectorHudCallbacks;

  private readonly emptyStateEl: HTMLElement;
  private readonly detailsEl: HTMLElement;
  private readonly tileIdEl: HTMLElement;
  private readonly zoneBadgeEl: HTMLElement;
  private readonly exposureValueEl: HTMLElement;
  private readonly exposureMarkerEl: HTMLElement;
  private readonly moistureValueEl: HTMLElement;
  private readonly moistureFillEl: HTMLElement;
  private readonly nutrientsValueEl: HTMLElement;
  private readonly nutrientsFillEl: HTMLElement;
  private readonly neighborsContainerEl: HTMLElement;
  private readonly closeButtonEl: HTMLButtonElement;
  private readonly resetButtonEl: HTMLButtonElement;

  private renderedTileId: number | null = null;
  private renderedExposureText = '';
  private renderedZone: SolarZone | null = null;
  private renderedMoisture = -1;
  private renderedNutrients = -1;

  private readonly handleKeyDown: (event: KeyboardEvent) => void;

  constructor(root: HTMLElement, totalTiles: number, callbacks: TileInspectorHudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.innerHTML = `
      <header class="hud-topbar">
        <div class="hud-brand">
          <h1 class="hud-title">Gravity Greenhouse</h1>
          <p class="hud-subtitle">${totalTiles} tile asteroid · Kamera terkunci di terminator</p>
        </div>
        <div class="hud-controls">
          <span class="hud-hint">Drag: Putar · Scroll: Zoom · Klik: Inspeksi</span>
          <button type="button" class="hud-action-btn" data-action="reset">Reset Orientasi</button>
        </div>
      </header>

      <aside class="inspector-panel" aria-live="polite" aria-label="Inspektor Tile">
        <div class="inspector-empty" data-section="empty">
          <p class="inspector-empty-title">Inspektor Tile</p>
          <p class="inspector-empty-desc">
            Klik salah satu segitiga di permukaan asteroid untuk memeriksa paparan surya, zona, kelembapan, dan nutrien tanah.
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

          <div class="metric-grid">
            <div class="metric-block">
              <div class="metric-row">
                <span class="metric-label">Moisture</span>
                <span class="metric-value metric-mono" data-field="moisture">0%</span>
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
            <span class="metric-label">Tile Tetangga (Sisi Bersama)</span>
            <div class="neighbors-list" data-field="neighbors"></div>
          </div>
        </div>
      </aside>
    `;

    this.emptyStateEl = this.mustQuery('[data-section="empty"]');
    this.detailsEl = this.mustQuery('[data-section="details"]');
    this.tileIdEl = this.mustQuery('[data-field="tile-id"]');
    this.zoneBadgeEl = this.mustQuery('[data-field="zone"]');
    this.exposureValueEl = this.mustQuery('[data-field="exposure"]');
    this.exposureMarkerEl = this.mustQuery('[data-field="exposure-marker"]');
    this.moistureValueEl = this.mustQuery('[data-field="moisture"]');
    this.moistureFillEl = this.mustQuery('[data-field="moisture-fill"]');
    this.nutrientsValueEl = this.mustQuery('[data-field="nutrients"]');
    this.nutrientsFillEl = this.mustQuery('[data-field="nutrients-fill"]');
    this.neighborsContainerEl = this.mustQuery('[data-field="neighbors"]');
    this.closeButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="close"]');
    this.resetButtonEl = this.mustQuery<HTMLButtonElement>('[data-action="reset"]');

    this.closeButtonEl.addEventListener('click', () => {
      this.callbacks.onClearSelection();
    });

    this.resetButtonEl.addEventListener('click', () => {
      this.callbacks.onResetOrientation();
    });

    this.handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.renderedTileId !== null) {
        this.callbacks.onClearSelection();
      } else if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey) {
        this.callbacks.onResetOrientation();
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

  public showTile(snapshot: TileSnapshot | null): void {
    if (!snapshot) {
      this.renderedTileId = null;
      this.renderedZone = null;
      this.renderedExposureText = '';
      this.renderedMoisture = -1;
      this.renderedNutrients = -1;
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

    const exposureText = formatExposure(snapshot.solarExposure);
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

    if (snapshot.moisture !== this.renderedMoisture) {
      this.renderedMoisture = snapshot.moisture;
      this.moistureValueEl.textContent = `${snapshot.moisture}%`;
      this.moistureFillEl.style.width = `${snapshot.moisture}%`;
    }

    if (snapshot.nutrients !== this.renderedNutrients) {
      this.renderedNutrients = snapshot.nutrients;
      this.nutrientsValueEl.textContent = `${snapshot.nutrients}%`;
      this.nutrientsFillEl.style.width = `${snapshot.nutrients}%`;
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
