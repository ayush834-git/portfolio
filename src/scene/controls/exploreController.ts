import * as THREE from 'three';

export type CameraMode = 'story' | 'explore';

export interface ScrollControllerLike {
  stop: () => void;
  start: () => void;
}

export interface ExploreBounds {
  maxRadius: number;
  eyeHeight: number;
  cabinMinX: number;
  cabinMaxX: number;
  cabinMinZ: number;
  cabinMaxZ: number;
}

export interface ExploreControllerOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement | null;
  getTerrainHeight: (x: number, z: number) => number;
  scrollController?: ScrollControllerLike | null;
  bounds?: Partial<ExploreBounds>;
  moveSpeed?: number;
  damping?: number;
  lookSensitivity?: number;
  onModeChange?: (mode: CameraMode) => void;
}

export const DEFAULT_EXPLORE_BOUNDS: ExploreBounds = {
  maxRadius: 22,
  eyeHeight: 1.65,
  // Keep free-roam outside the enclosed cabin walls while allowing porch approach.
  cabinMinX: -3.2,
  cabinMaxX: 3.2,
  cabinMinZ: -2.8,
  cabinMaxZ: 2.0,
};

export function clampExplorePosition(
  pos: THREE.Vector3,
  getTerrainHeight: (x: number, z: number) => number,
  bounds: ExploreBounds = DEFAULT_EXPLORE_BOUNDS,
): THREE.Vector3 {
  // Clamp radial distance to clearing bounds
  const distSq = pos.x * pos.x + pos.z * pos.z;
  const maxR = bounds.maxRadius;
  if (distSq > maxR * maxR) {
    const scale = maxR / Math.sqrt(distSq);
    pos.x *= scale;
    pos.z *= scale;
  }

  // Push outside solid cabin wall footprint if entered
  if (
    pos.x > bounds.cabinMinX &&
    pos.x < bounds.cabinMaxX &&
    pos.z > bounds.cabinMinZ &&
    pos.z < bounds.cabinMaxZ
  ) {
    const dxMin = Math.abs(pos.x - bounds.cabinMinX);
    const dxMax = Math.abs(bounds.cabinMaxX - pos.x);
    const dzMin = Math.abs(pos.z - bounds.cabinMinZ);
    const dzMax = Math.abs(bounds.cabinMaxZ - pos.z);
    const minEdge = Math.min(dxMin, dxMax, dzMin, dzMax);
    if (minEdge === dxMin) pos.x = bounds.cabinMinX;
    else if (minEdge === dxMax) pos.x = bounds.cabinMaxX;
    else if (minEdge === dzMin) pos.z = bounds.cabinMinZ;
    else pos.z = bounds.cabinMaxZ;
  }

  // Clamp Y to terrain height + eye height
  pos.y = getTerrainHeight(pos.x, pos.z) + bounds.eyeHeight;
  return pos;
}

export class ExploreController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement | null;
  private readonly getTerrainHeight: (x: number, z: number) => number;
  private readonly scrollController: ScrollControllerLike | null;
  private readonly bounds: ExploreBounds;
  private readonly moveSpeed: number;
  private readonly damping: number;
  private readonly lookSensitivity: number;
  private readonly onModeChange?: (mode: CameraMode) => void;

  private mode: CameraMode = 'story';
  private keys = new Set<string>();
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private targetPosition = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;

  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly moveDelta = new THREE.Vector3();

  constructor(options: ExploreControllerOptions) {
    this.camera = options.camera;
    this.domElement = options.domElement;
    this.getTerrainHeight = options.getTerrainHeight;
    this.scrollController = options.scrollController ?? null;
    this.bounds = { ...DEFAULT_EXPLORE_BOUNDS, ...options.bounds };
    this.moveSpeed = options.moveSpeed ?? 4.8;
    this.damping = options.damping ?? 8.5;
    this.lookSensitivity = options.lookSensitivity ?? 0.0032;
    this.onModeChange = options.onModeChange;

    this.bindEvents();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  isExploring(): boolean {
    return this.mode === 'explore';
  }

  setMode(nextMode: CameraMode): void {
    if (this.mode === nextMode) return;
    this.mode = nextMode;

    if (nextMode === 'explore') {
      this.scrollController?.stop();
      this.syncFromCamera();
    } else {
      this.keys.clear();
      this.isDragging = false;
      this.scrollController?.start();
    }

    this.onModeChange?.(this.mode);
  }

  toggleMode(): CameraMode {
    this.setMode(this.mode === 'story' ? 'explore' : 'story');
    return this.mode;
  }

  /** Syncs internal explore pose from the active camera so toggling is seamless. */
  syncFromCamera(): void {
    this.targetPosition.copy(this.camera.position);
    clampExplorePosition(this.targetPosition, this.getTerrainHeight, this.bounds);
    this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = this.targetYaw = this.euler.y;
    this.pitch = this.targetPitch = THREE.MathUtils.clamp(this.euler.x, -0.75, 0.75);
  }

  /** Programmatic movement helper (also used in unit tests). */
  setKeyState(code: string, pressed: boolean): void {
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  update(dt: number): void {
    if (this.mode !== 'explore') return;

    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const alpha = 1 - Math.exp(-this.damping * clampedDt);

    this.yaw = THREE.MathUtils.lerp(this.yaw, this.targetYaw, alpha);
    this.pitch = THREE.MathUtils.lerp(this.pitch, this.targetPitch, alpha);

    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);

    // Horizontal forward/right basis from yaw
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();

    this.moveDelta.set(0, 0, 0);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
      this.moveDelta.add(this.forward);
    }
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
      this.moveDelta.sub(this.forward);
    }
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
      this.moveDelta.add(this.right);
    }
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
      this.moveDelta.sub(this.right);
    }

    if (this.moveDelta.lengthSq() > 0) {
      const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.55 : 1.0;
      this.moveDelta.normalize().multiplyScalar(this.moveSpeed * sprint * clampedDt);
      this.targetPosition.add(this.moveDelta);
    }

    clampExplorePosition(this.targetPosition, this.getTerrainHeight, this.bounds);
    this.camera.position.lerp(this.targetPosition, alpha);
    this.camera.position.y =
      this.getTerrainHeight(this.camera.position.x, this.camera.position.z) + this.bounds.eyeHeight;
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (event.code === 'KeyE' && !event.repeat) {
      this.toggleMode();
      return;
    }

    if (this.mode !== 'explore') return;

    if (
      event.code === 'KeyW' ||
      event.code === 'KeyA' ||
      event.code === 'KeyS' ||
      event.code === 'KeyD' ||
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    ) {
      event.preventDefault();
      this.keys.add(event.code);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };

  private readonly handlePointerDown = (event: PointerEvent) => {
    if (this.mode !== 'explore' || event.button !== 0) return;
    this.isDragging = true;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.domElement?.setPointerCapture?.(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent) => {
    if (this.mode !== 'explore' || !this.isDragging) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    this.targetYaw -= dx * this.lookSensitivity;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch - dy * this.lookSensitivity,
      -0.75,
      0.75,
    );
  };

  private readonly handlePointerUp = (event: PointerEvent) => {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.domElement?.hasPointerCapture?.(event.pointerId)) {
      this.domElement.releasePointerCapture(event.pointerId);
    }
  };

  private bindEvents(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
      window.addEventListener('keyup', this.handleKeyUp);
    }
    if (this.domElement) {
      this.domElement.addEventListener('pointerdown', this.handlePointerDown);
      this.domElement.addEventListener('pointermove', this.handlePointerMove);
      this.domElement.addEventListener('pointerup', this.handlePointerUp);
      this.domElement.addEventListener('pointercancel', this.handlePointerUp);
    }
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
    }
    if (this.domElement) {
      this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
      this.domElement.removeEventListener('pointermove', this.handlePointerMove);
      this.domElement.removeEventListener('pointerup', this.handlePointerUp);
      this.domElement.removeEventListener('pointercancel', this.handlePointerUp);
    }
  }
}
