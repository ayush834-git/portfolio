/**
 * Custom Cabin-Themed Mouse Pointer (desktop fine pointers only).
 * Uses strictly compositor-only transform: translate3d() with zero layout thrash.
 */
export class CabinCursor {
  private readonly root: HTMLDivElement;
  private readonly dot: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private readonly labelEl: HTMLSpanElement;
  private readonly enabled: boolean;
  private readonly reducedMotion: boolean;
  private activated = false;

  private rafId = 0;
  private targetX = -100;
  private targetY = -100;
  private ringX = -100;
  private ringY = -100;
  private visible = false;
  private propHoverLabel: string | null = null;
  private domHoverLabel: string | null = null;
  private exploring = false;
  private dragging = false;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'cabin-cursor';
    this.root.setAttribute('aria-hidden', 'true');

    this.dot = document.createElement('div');
    this.dot.className = 'cabin-cursor-dot';

    this.ring = document.createElement('div');
    this.ring.className = 'cabin-cursor-ring';

    this.labelEl = document.createElement('span');
    this.labelEl.className = 'cabin-cursor-label';

    this.root.append(this.ring, this.dot, this.labelEl);

    const coarseOrNoHover =
      typeof window !== 'undefined' &&
      window.matchMedia('(hover: none), (pointer: coarse)').matches;
    const finePointer =
      typeof window !== 'undefined' &&
      !coarseOrNoHover &&
      window.matchMedia('(pointer: fine)').matches &&
      window.matchMedia('(hover: hover)').matches;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.enabled = finePointer;
  }

  /** Enables the custom JS cursor strictly after the loading curtain fades out (keeps native OS cursor during boot). */
  public activate(): void {
    if (!this.enabled || this.activated) return;
    this.activated = true;

    document.body.classList.add('has-custom-cursor');
    document.body.appendChild(this.root);

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    document.addEventListener('mouseleave', this.onMouseLeave);
    document.addEventListener('mouseenter', this.onMouseEnter);

    this.tick();
  }

  private resolveDomLabel(target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    const interactive = target.closest('button, a, [role="button"], input, select');
    if (!interactive) return null;
    const explicit = interactive.getAttribute('data-cursor');
    if (explicit) return explicit;
    const id = interactive.id;
    const text = (interactive.textContent ?? '').trim().toUpperCase();
    if (id.includes('resume') || text.includes('RESUME')) return 'VIEW RESUME';
    if (id.includes('blog') || id.includes('journal') || text.includes('JOURNAL')) return 'OPEN JOURNAL';
    if (id.includes('contact') || text.includes('CONTACT') || text.includes('TOUCH')) return 'CONNECT';
    if (text.includes('VINYL') || id.includes('phonograph')) return 'PLAY VINYL';
    if (interactive.matches('[data-project-id]') || id.includes('process')) return 'OPEN';
    return 'OPEN';
  }

  public setPropHoverLabel(label: string | null): void {
    this.propHoverLabel = label;
    this.syncState();
  }

  public setExploreMode(exploring: boolean): void {
    this.exploring = exploring;
    if (!exploring) this.dragging = false;
    this.syncState();
  }

  public setDragging(dragging: boolean): void {
    this.dragging = dragging;
    this.syncState();
  }

  private syncState(): void {
    if (!this.enabled || !this.activated) return;
    const activeLabel = this.exploring ? null : (this.propHoverLabel ?? this.domHoverLabel);
    this.root.classList.toggle('is-visible', this.visible);
    this.root.classList.toggle('is-hovering', Boolean(activeLabel));
    this.root.classList.toggle('is-exploring', this.exploring);
    this.root.classList.toggle('is-dragging', this.dragging);
    if (activeLabel) {
      if (this.labelEl.textContent !== activeLabel) {
        this.labelEl.textContent = activeLabel;
      }
    } else if (this.labelEl.textContent) {
      this.labelEl.textContent = '';
    }
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.visible) {
      this.ringX = e.clientX;
      this.ringY = e.clientY;
      this.visible = true;
    }
    this.targetX = e.clientX;
    this.targetY = e.clientY;
    this.domHoverLabel = this.resolveDomLabel(e.target);
    this.dot.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0) translate(-50%, -50%)`;
    this.syncState();
  };

  private readonly onPointerDown = () => {
    if (this.exploring) {
      this.dragging = true;
      this.syncState();
    }
  };

  private readonly onPointerUp = () => {
    if (this.dragging) {
      this.dragging = false;
      this.syncState();
    }
  };

  private readonly onMouseLeave = () => {
    this.visible = false;
    this.syncState();
  };

  private readonly onMouseEnter = () => {
    this.visible = true;
    this.syncState();
  };

  private readonly tick = () => {
    const ease = this.reducedMotion ? 1 : 0.18;
    this.ringX += (this.targetX - this.ringX) * ease;
    this.ringY += (this.targetY - this.ringY) * ease;
    this.ring.style.transform = `translate3d(${this.ringX.toFixed(1)}px, ${this.ringY.toFixed(1)}px, 0) translate(-50%, -50%)`;
    const labelX = this.ringX > window.innerWidth - 155 ? this.ringX - 134 : this.ringX + 26;
    this.labelEl.style.transform = `translate3d(${labelX.toFixed(1)}px, ${(this.ringY - 8).toFixed(1)}px, 0)`;
    this.rafId = requestAnimationFrame(this.tick);
  };

  /** Cleanly detaches the 3D cursor when leaving 3D mode (prevents stale prop labels like MOON · WISH leaking into 2D). */
  public deactivate(): void {
    if (!this.enabled || !this.activated) return;
    this.activated = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.visible = false;
    this.propHoverLabel = null;
    this.domHoverLabel = null;
    this.exploring = false;
    this.dragging = false;
    this.root.classList.remove('is-visible', 'is-hovering', 'is-exploring', 'is-dragging');
    this.labelEl.textContent = '';
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    document.removeEventListener('mouseleave', this.onMouseLeave);
    document.removeEventListener('mouseenter', this.onMouseEnter);
    document.body.classList.remove('has-custom-cursor');
    this.root.remove();
  }

  public destroy(): void {
    this.deactivate();
  }
}
