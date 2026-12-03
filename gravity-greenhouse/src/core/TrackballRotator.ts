import * as THREE from 'three';

export interface TrackballRotatorOptions {
  trackballRadius?: number;
  rotateSpeed?: number;
  inertiaDamping?: number;
  minDistance?: number;
  maxDistance?: number;
  zoomSpeed?: number;
  zoomDamping?: number;
}

/**
 * Mengontrol rotasi asteroid berbasis virtual trackball quaternion (bebas gimbal lock)
 * sambil menjaga kamera tetap terkunci pada sumbu +Z menghadap garis terminator.
 */
export class TrackballRotator {
  private readonly domElement: HTMLElement;
  private readonly target: THREE.Object3D;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly trackballRadius: number;
  private readonly rotateSpeed: number;
  private readonly inertiaDamping: number;
  private readonly minDistance: number;
  private readonly maxDistance: number;
  private readonly zoomSpeed: number;
  private readonly zoomDamping: number;

  private activePointerId: number | null = null;
  private isDragging = false;
  private lastMoveTimestamp = 0;

  private readonly prevBallVec = new THREE.Vector3();
  private readonly currBallVec = new THREE.Vector3();
  private readonly deltaAxis = new THREE.Vector3();
  private readonly deltaQuat = new THREE.Quaternion();

  private readonly inertiaAxis = new THREE.Vector3(0, 1, 0);
  private inertiaSpeed = 0;

  private targetDistance: number;
  private readonly defaultDistance: number;

  private readonly handlePointerDown: (event: PointerEvent) => void;
  private readonly handlePointerMove: (event: PointerEvent) => void;
  private readonly handlePointerUp: (event: PointerEvent) => void;
  private readonly handleWheel: (event: WheelEvent) => void;

  constructor(
    domElement: HTMLElement,
    target: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    options: TrackballRotatorOptions = {},
  ) {
    this.domElement = domElement;
    this.target = target;
    this.camera = camera;

    this.trackballRadius = options.trackballRadius ?? 0.85;
    this.rotateSpeed = options.rotateSpeed ?? 1.15;
    this.inertiaDamping = options.inertiaDamping ?? 5.5;
    this.minDistance = options.minDistance ?? 4.0;
    this.maxDistance = options.maxDistance ?? 11.5;
    this.zoomSpeed = options.zoomSpeed ?? 0.0042;
    this.zoomDamping = options.zoomDamping ?? 10.0;

    this.defaultDistance = THREE.MathUtils.clamp(
      camera.position.z,
      this.minDistance,
      this.maxDistance,
    );
    this.targetDistance = this.defaultDistance;

    this.handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || this.activePointerId !== null) {
        return;
      }

      this.activePointerId = event.pointerId;
      this.isDragging = true;
      this.inertiaSpeed = 0;
      this.lastMoveTimestamp = performance.now();
      this.projectToTrackball(event.clientX, event.clientY, this.prevBallVec);
      this.domElement.setPointerCapture(event.pointerId);
    };

    this.handlePointerMove = (event: PointerEvent) => {
      if (!this.isDragging || event.pointerId !== this.activePointerId) {
        return;
      }

      this.projectToTrackball(event.clientX, event.clientY, this.currBallVec);
      this.deltaAxis.crossVectors(this.prevBallVec, this.currBallVec);
      const axisLength = this.deltaAxis.length();

      if (axisLength > 1e-6) {
        this.deltaAxis.divideScalar(axisLength);
        const dot = THREE.MathUtils.clamp(this.prevBallVec.dot(this.currBallVec), -1, 1);
        const angle = Math.acos(dot) * this.rotateSpeed;

        // Premultiply pada ruang dunia/kamera agar arah drag selalu intuitif
        // tanpa terpengaruh orientasi lokal asteroid dan bebas gimbal lock.
        this.deltaQuat.setFromAxisAngle(this.deltaAxis, angle);
        this.target.quaternion.premultiply(this.deltaQuat).normalize();

        const now = performance.now();
        const elapsedSec = Math.max((now - this.lastMoveTimestamp) / 1000, 0.004);
        const instantSpeed = Math.min(angle / elapsedSec, 9.0);
        this.inertiaAxis.copy(this.deltaAxis);
        this.inertiaSpeed = THREE.MathUtils.lerp(this.inertiaSpeed, instantSpeed, 0.55);
        this.lastMoveTimestamp = now;
      }

      this.prevBallVec.copy(this.currBallVec);
    };

    this.handlePointerUp = (event: PointerEvent) => {
      if (event.pointerId !== this.activePointerId) {
        return;
      }

      // Hentikan inersia jika pointer berhenti cukup lama sebelum tombol dilepas.
      if (performance.now() - this.lastMoveTimestamp > 65) {
        this.inertiaSpeed = 0;
      }

      if (this.domElement.hasPointerCapture(event.pointerId)) {
        this.domElement.releasePointerCapture(event.pointerId);
      }

      this.activePointerId = null;
      this.isDragging = false;
    };

    this.handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Normalisasi deltaMode agar zoom konsisten antara mouse wheel dan trackpad.
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1;
      const delta = event.deltaY * scale * this.zoomSpeed;
      this.targetDistance = THREE.MathUtils.clamp(
        this.targetDistance + delta,
        this.minDistance,
        this.maxDistance,
      );
    };

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.domElement.addEventListener('pointercancel', this.handlePointerUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  /**
   * Proyeksi Holroyd (kombinasi bola + bidang hiperbolik):
   * mencegah lompatan sudut rotasi saat kursor melewati tepi bola virtual.
   */
  private projectToTrackball(clientX: number, clientY: number, out: THREE.Vector3): THREE.Vector3 {
    const rect = this.domElement.getBoundingClientRect();
    const halfMin = Math.max(Math.min(rect.width, rect.height) * 0.5, 1);
    const nx = (clientX - (rect.left + rect.width * 0.5)) / halfMin;
    const ny = -(clientY - (rect.top + rect.height * 0.5)) / halfMin;

    const r = this.trackballRadius;
    const r2 = r * r;
    const d2 = nx * nx + ny * ny;

    const nz = d2 <= r2 * 0.5 ? Math.sqrt(r2 - d2) : (r2 * 0.5) / Math.sqrt(d2);
    return out.set(nx, ny, nz).normalize();
  }

  public update(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);

    if (!this.isDragging && this.inertiaSpeed > 0.0008) {
      this.deltaQuat.setFromAxisAngle(this.inertiaAxis, this.inertiaSpeed * dt);
      this.target.quaternion.premultiply(this.deltaQuat).normalize();
      this.inertiaSpeed *= Math.exp(-this.inertiaDamping * dt);
      if (this.inertiaSpeed <= 0.0008) {
        this.inertiaSpeed = 0;
      }
    }

    // Kamera tetap terkunci di sumbu +Z menghadap titik asal (terminator).
    this.camera.position.z = THREE.MathUtils.damp(
      this.camera.position.z,
      this.targetDistance,
      this.zoomDamping,
      dt,
    );
  }

  public resetView(): void {
    this.inertiaSpeed = 0;
    this.target.quaternion.identity();
    this.targetDistance = this.defaultDistance;
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('pointercancel', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
  }
}
