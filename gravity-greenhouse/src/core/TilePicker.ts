import * as THREE from 'three';

export interface TilePickerCallbacks {
  onHover: (tileId: number | null) => void;
  onSelect: (tileId: number | null) => void;
}

const CLICK_DRAG_THRESHOLD_PX = 5;

/**
 * Menangani raycasting permukaan asteroid untuk hover highlight dan klik pemilihan tile,
 * sekaligus memisahkan gesture drag rotasi dari klik murni.
 */
export class TilePicker {
  private readonly domElement: HTMLElement;
  private readonly camera: THREE.Camera;
  private readonly targetMesh: THREE.Mesh;
  private readonly callbacks: TilePickerCallbacks;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownActive = false;
  private hasExceededDragThreshold = false;
  private lastHoveredTileId: number | null = null;

  private readonly handlePointerDown: (event: PointerEvent) => void;
  private readonly handlePointerMove: (event: PointerEvent) => void;
  private readonly handlePointerUp: (event: PointerEvent) => void;
  private readonly handlePointerLeave: () => void;

  constructor(
    domElement: HTMLElement,
    camera: THREE.Camera,
    targetMesh: THREE.Mesh,
    callbacks: TilePickerCallbacks,
  ) {
    this.domElement = domElement;
    this.camera = camera;
    this.targetMesh = targetMesh;
    this.callbacks = callbacks;

    this.handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      this.pointerDownActive = true;
      this.hasExceededDragThreshold = false;
      this.pointerDownX = event.clientX;
      this.pointerDownY = event.clientY;
    };

    this.handlePointerMove = (event: PointerEvent) => {
      if (this.pointerDownActive) {
        const dx = event.clientX - this.pointerDownX;
        const dy = event.clientY - this.pointerDownY;
        if (dx * dx + dy * dy > CLICK_DRAG_THRESHOLD_PX * CLICK_DRAG_THRESHOLD_PX) {
          this.hasExceededDragThreshold = true;
        }
      }

      if (this.hasExceededDragThreshold && event.buttons !== 0) {
        this.domElement.style.cursor = 'grabbing';
        this.emitHover(null);
        return;
      }

      const tileId = this.pickTileAt(event.clientX, event.clientY);
      this.domElement.style.cursor = tileId !== null ? 'pointer' : 'grab';
      this.emitHover(tileId);
    };

    this.handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !this.pointerDownActive) {
        return;
      }

      const wasClick = !this.hasExceededDragThreshold;
      this.pointerDownActive = false;
      this.hasExceededDragThreshold = false;

      const tileId = this.pickTileAt(event.clientX, event.clientY);
      this.domElement.style.cursor = tileId !== null ? 'pointer' : 'grab';
      this.emitHover(tileId);

      if (wasClick) {
        this.callbacks.onSelect(tileId);
      }
    };

    this.handlePointerLeave = () => {
      if (!this.pointerDownActive) {
        this.domElement.style.cursor = 'grab';
        this.emitHover(null);
      }
    };

    this.domElement.style.cursor = 'grab';
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.domElement.addEventListener('pointercancel', this.handlePointerLeave);
    this.domElement.addEventListener('pointerleave', this.handlePointerLeave);
  }

  private emitHover(tileId: number | null): void {
    if (tileId === this.lastHoveredTileId) {
      return;
    }
    this.lastHoveredTileId = tileId;
    this.callbacks.onHover(tileId);
  }

  private pickTileAt(clientX: number, clientY: number): number | null {
    const rect = this.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return null;
    }

    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.targetMesh, false);
    if (hits.length === 0) {
      return null;
    }

    const faceIndex = hits[0].faceIndex;
    return typeof faceIndex === 'number' ? faceIndex : null;
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('pointercancel', this.handlePointerLeave);
    this.domElement.removeEventListener('pointerleave', this.handlePointerLeave);
  }
}
