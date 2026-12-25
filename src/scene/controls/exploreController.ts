import * as THREE from 'three';

export type CameraMode = 'story' | 'explore';
export type ExploreZone = 'exterior' | 'interior';

export interface ScrollControllerLike {
  stop: () => void;
  start: () => void;
}

export interface Aabb2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ExploreBounds {
  maxRadius: number;
  eyeHeight: number;
  cabinMinX: number;
  cabinMaxX: number;
  cabinMinZ: number;
  cabinMaxZ: number;
}

export interface InteriorExploreBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  eyeHeight: number;
  obstacles: readonly Aabb2D[];
}

export interface ExploreControllerOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement | null;
  getTerrainHeight: (x: number, z: number) => number;
  scrollController?: ScrollControllerLike | null;
  bounds?: Partial<ExploreBounds>;
  interiorBounds?: Partial<InteriorExploreBounds>;
  moveSpeed?: number;
  damping?: number;
  lookSensitivity?: number;
  onModeChange?: (mode: CameraMode) => void;
  onZoneSwitchRequest?: () => void;
  onDragChange?: (dragging: boolean) => void;
}

export const DEFAULT_EXPLORE_BOUNDS: ExploreBounds = {
  maxRadius: 22,
  eyeHeight: 1.65,
  cabinMinX: -3.2,
  cabinMaxX: 3.2,
  cabinMinZ: -2.8,
  cabinMaxZ: 2.0,
};

export const DEFAULT_INTERIOR_BOUNDS: InteriorExploreBounds = {
  minX: -4.15,
  maxX: 4.15,
  minZ: -3.35,
  maxZ: 3.35,
  eyeHeight: 1.65,
  obstacles: [
    // Study desk along East window
    { minX: 3.12, maxX: 4.55, minZ: -0.9, maxZ: 1.5 },
    // Built-in open stone hearth fireplace on West wall
    { minX: -4.6, maxX: -3.25, minZ: -1.45, maxZ: 0.35 },
    // Hearth coffee table
    { minX: -2.68, maxX: -1.68, minZ: -1.05, maxZ: -0.05 },
    // Hearth sofa
    { minX: -1.45, maxX: -0.35, minZ: -1.75, maxZ: 0.65 },
    // Hearth lounge armchair
    { minX: -3.2, maxX: -2.18, minZ: 0.55, maxZ: 1.55 },
  ],
};

const INTERACTIVE_UI_SELECTOR =
  'button, a, input, select, textarea, .glass-panel, .drawer, .drawer-panel, .drawer-backdrop, .lightbox-backdrop, .hud-pill, .liquid-glass-pill, .liquid-glass-card, .debug-panel, .mobile-explore-controls, .mobile-menu-sheet, .mobile-frame-strip';

function pushOutOfAabb(pos: THREE.Vector3, box: Aabb2D): void {
  if (pos.x > box.minX && pos.x < box.maxX && pos.z > box.minZ && pos.z < box.maxZ) {
    const dxMin = Math.abs(pos.x - box.minX);
    const dxMax = Math.abs(box.maxX - pos.x);
    const dzMin = Math.abs(pos.z - box.minZ);
    const dzMax = Math.abs(box.maxZ - pos.z);
    const minEdge = Math.min(dxMin, dxMax, dzMin, dzMax);
    if (minEdge === dxMin) pos.x = box.minX;
    else if (minEdge === dxMax) pos.x = box.maxX;
    else if (minEdge === dzMin) pos.z = box.minZ;
    else pos.z = box.maxZ;
  }
}

export function clampExplorePosition(
  pos: THREE.Vector3,
  getTerrainHeight: (x: number, z: number) => number,
  bounds: ExploreBounds = DEFAULT_EXPLORE_BOUNDS
): THREE.Vector3 {
  const distSq = pos.x * pos.x + pos.z * pos.z;
  const maxR = bounds.maxRadius;
  if (distSq > maxR * maxR) {
    const scale = maxR / Math.sqrt(distSq);
    pos.x *= scale;
    pos.z *= scale;
  }

  pushOutOfAabb(pos, {
    minX: bounds.cabinMinX,
    maxX: bounds.cabinMaxX,
    minZ: bounds.cabinMinZ,
    maxZ: bounds.cabinMaxZ,
  });

  pos.y = getTerrainHeight(pos.x, pos.z) + bounds.eyeHeight;
  return pos;
}

export function clampInteriorPosition(
  pos: THREE.Vector3,
  bounds: InteriorExploreBounds = DEFAULT_INTERIOR_BOUNDS
): THREE.Vector3 {
  pos.x = THREE.MathUtils.clamp(pos.x, bounds.minX, bounds.maxX);
  pos.z = THREE.MathUtils.clamp(pos.z, bounds.minZ, bounds.maxZ);
  for (const box of bounds.obstacles) {
    pushOutOfAabb(pos, box);
  }
  pos.y = bounds.eyeHeight;
  return pos;
}

export class ExploreController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly getTerrainHeight: (x: number, z: number) => number;
  private readonly scrollController: ScrollControllerLike | null;
  private readonly bounds: ExploreBounds;
  private readonly interiorBounds: InteriorExploreBounds;
  private readonly moveSpeed: number;
  private readonly damping: number;
  private readonly lookSensitivity: number;
  private readonly onModeChange?: (mode: CameraMode) => void;
  private readonly onZoneSwitchRequest?: () => void;
  private readonly onDragChange?: (dragging: boolean) => void;

  private mode: CameraMode = 'story';
  private zone: ExploreZone = 'exterior';
  private keys = new Set<string>();
  private touchMove = { forward: false, back: false, left: false, right: false };
  private isDragging = false;
  private activePointerId: number | null = null;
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
    this.getTerrainHeight = options.getTerrainHeight;
    this.scrollController = options.scrollController ?? null;
    this.bounds = { ...DEFAULT_EXPLORE_BOUNDS, ...options.bounds };
    this.interiorBounds = { ...DEFAULT_INTERIOR_BOUNDS, ...options.interiorBounds };
    this.moveSpeed = options.moveSpeed ?? 4.8;
    this.damping = options.damping ?? 10.0;
    this.lookSensitivity = options.lookSensitivity ?? 0.0042;
    this.onModeChange = options.onModeChange;
    this.onZoneSwitchRequest = options.onZoneSwitchRequest;
    this.onDragChange = options.onDragChange;

    this.bindEvents();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getZone(): ExploreZone {
    return this.zone;
  }

  setZone(
    zone: ExploreZone,
    snapCameraPose?: { x: number; y: number; z: number; yaw?: number; pitch?: number }
  ): void {
    this.zone = zone;
    if (snapCameraPose) {
      this.camera.position.set(snapCameraPose.x, snapCameraPose.y, snapCameraPose.z);
      this.targetPosition.copy(this.camera.position);
      if (snapCameraPose.yaw !== undefined) {
        this.yaw = this.targetYaw = snapCameraPose.yaw;
      }
      if (snapCameraPose.pitch !== undefined) {
        this.pitch = this.targetPitch = snapCameraPose.pitch;
      }
    }
    this.clampCurrent();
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
      this.touchMove.forward = false;
      this.touchMove.back = false;
      this.touchMove.left = false;
      this.touchMove.right = false;
      this.isDragging = false;
      this.activePointerId = null;
      this.onDragChange?.(false);
      this.scrollController?.start();
    }

    this.onModeChange?.(this.mode);
  }

  toggleMode(): CameraMode {
    this.setMode(this.mode === 'story' ? 'explore' : 'story');
    return this.mode;
  }

  syncFromCamera(): void {
    this.targetPosition.copy(this.camera.position);
    this.clampCurrent();
    this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = this.targetYaw = this.euler.y;
    this.pitch = this.targetPitch = THREE.MathUtils.clamp(this.euler.x, -1.1, 1.1);
  }

  private clampCurrent(): void {
    if (this.zone === 'interior') {
      clampInteriorPosition(this.targetPosition, this.interiorBounds);
    } else {
      clampExplorePosition(this.targetPosition, this.getTerrainHeight, this.bounds);
    }
  }

  setKeyState(code: string, pressed: boolean): void {
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  setTouchMoveInput(dir: 'forward' | 'back' | 'left' | 'right', active: boolean): void {
    this.touchMove[dir] = active;
  }

  update(dt: number): void {
    if (this.mode !== 'explore') return;

    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const alpha = 1 - Math.exp(-this.damping * clampedDt);

    // Keyboard-only yaw fallback (Q or ArrowLeft/ArrowRight)
    const yawRate = 1.65;
    if (this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) this.targetYaw += yawRate * clampedDt;
    if (this.keys.has('ArrowRight')) this.targetYaw -= yawRate * clampedDt;

    this.yaw = THREE.MathUtils.lerp(this.yaw, this.targetYaw, alpha);
    this.pitch = THREE.MathUtils.lerp(this.pitch, this.targetPitch, alpha);

    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);

    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();

    this.moveDelta.set(0, 0, 0);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchMove.forward) {
      this.moveDelta.add(this.forward);
    }
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchMove.back) {
      this.moveDelta.sub(this.forward);
    }
    if (this.keys.has('KeyD') || this.touchMove.right) this.moveDelta.add(this.right);
    if (this.keys.has('KeyA') || this.touchMove.left) this.moveDelta.sub(this.right);

    if (this.moveDelta.lengthSq() > 0) {
      const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.55 : 1.0;
      const speed = this.zone === 'interior' ? this.moveSpeed * 0.72 : this.moveSpeed;
      this.moveDelta.normalize().multiplyScalar(speed * sprint * clampedDt);
      this.targetPosition.add(this.moveDelta);
    }

    this.clampCurrent();
    this.camera.position.lerp(this.targetPosition, alpha);
    this.camera.position.y =
      this.zone === 'interior'
        ? this.interiorBounds.eyeHeight
        : this.getTerrainHeight(this.camera.position.x, this.camera.position.z) + this.bounds.eyeHeight;
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (event.code === 'KeyE' && !event.repeat) {
      this.toggleMode();
      return;
    }

    if (event.code === 'Escape' && this.mode === 'explore' && !event.repeat) {
      const dialogOpen =
        typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
      if (!dialogOpen) {
        event.preventDefault();
        this.setMode('story');
        return;
      }
    }

    if (event.code === 'KeyF' && !event.repeat) {
      this.onZoneSwitchRequest?.();
      return;
    }

    if (this.mode !== 'explore') return;

    if (
      event.code === 'KeyW' ||
      event.code === 'KeyA' ||
      event.code === 'KeyS' ||
      event.code === 'KeyD' ||
      event.code === 'KeyQ' ||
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

  // Attach pointer listeners on window so transparent DOM wrappers never swallow mouse or touch drag events
  private readonly handlePointerDown = (event: PointerEvent) => {
    if (this.mode !== 'explore') return;
    if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
    if (event.pointerType === 'touch' && !event.isPrimary) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest(INTERACTIVE_UI_SELECTOR)) return;

    this.isDragging = true;
    this.activePointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.onDragChange?.(true);
    event.preventDefault();
  };

  private readonly handlePointerMove = (event: PointerEvent) => {
    if (this.mode !== 'explore' || !this.isDragging) return;
    if (this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    this.targetYaw -= dx * this.lookSensitivity;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch - dy * this.lookSensitivity,
      -1.1,
      1.1
    );
  };

  private readonly handlePointerUp = (event: PointerEvent) => {
    if (!this.isDragging) return;
    if (this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
    this.isDragging = false;
    this.activePointerId = null;
    this.onDragChange?.(false);
  };

  private readonly handleContextMenu = (event: MouseEvent) => {
    if (this.mode === 'explore') {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !target.closest(INTERACTIVE_UI_SELECTOR)) {
        event.preventDefault();
      }
    }
  };

  private readonly handleWheel = (event: WheelEvent) => {
    if (this.mode !== 'explore') return;
    const dialogOpen =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
    if (dialogOpen) return;
    event.preventDefault();
    const stepScale = this.zone === 'interior' ? 0.0042 : 0.0075;
    const delta = THREE.MathUtils.clamp(-event.deltaY, -240, 240) * stepScale;
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    this.targetPosition.addScaledVector(this.forward, delta);
    this.clampCurrent();
  };

  private bindEvents(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
      window.addEventListener('keyup', this.handleKeyUp);
      window.addEventListener('pointerdown', this.handlePointerDown);
      window.addEventListener('pointermove', this.handlePointerMove);
      window.addEventListener('pointerup', this.handlePointerUp);
      window.addEventListener('pointercancel', this.handlePointerUp);
      window.addEventListener('wheel', this.handleWheel, { passive: false });
      window.addEventListener('contextmenu', this.handleContextMenu);
    }
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('pointerdown', this.handlePointerDown);
      window.removeEventListener('pointermove', this.handlePointerMove);
      window.removeEventListener('pointerup', this.handlePointerUp);
      window.removeEventListener('pointercancel', this.handlePointerUp);
      window.removeEventListener('wheel', this.handleWheel);
      window.removeEventListener('contextmenu', this.handleContextMenu);
    }
  }
}
