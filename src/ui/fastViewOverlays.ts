import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO } from '../config/portfolio.ts';
import { get2dPlateUrl, runViewTransition } from './fastViewMotion.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Modular Case-Study Sheet Drawer & Darkroom Lightbox for Fast 2D View.
 * Features: View Transitions shared image morph, background scale-back (Vaul feel),
 * internal sticky chapter rail, prev/next project cross-fade, focus trap & mobile swipe.
 */
export class FastViewOverlays {
  private activeProjectIdx: number | null = null;
  private activeGalleryIdx: number | null = null;
  private lastFocus: HTMLElement | null = null;
  private swipeStartX: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onStateChange: (open: boolean) => void
  ) {}

  public isOpen(): boolean {
    return this.activeProjectIdx !== null || this.activeGalleryIdx !== null;
  }

  public openProject(idx: number, trigger?: HTMLElement): void {
    const project = PORTFOLIO.projects[idx];
    const slot = this.root.querySelector<HTMLElement>('#fv-overlay-slot');
    const total = PORTFOLIO.projects.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;
    const prev = PORTFOLIO.projects[prevIdx];
    const next = PORTFOLIO.projects[nextIdx];
    if (!project || !prev || !next || !slot) return;

    const alreadyOpen = this.activeProjectIdx !== null;
    if (!alreadyOpen) {
      this.lastFocus = trigger ?? (document.activeElement as HTMLElement | null);
    }

    // Tag clicked plate image for native shared-element morph into drawer hero
    this.clearTransitionNames();
    const triggerImg = this.root.querySelector<HTMLElement>(`[data-fv-vt-proj="${idx}"]`);
    if (triggerImg && !alreadyOpen) triggerImg.style.viewTransitionName = 'fv-active-media';

    this.activeProjectIdx = idx;
    this.activeGalleryIdx = null;
    this.onStateChange(true);

    const chapters = [
      { id: 'problem', label: '01 Problem' },
      { id: 'arch', label: '02 Architecture' },
      { id: 'pipeline', label: '03 Contract' },
      { id: 'tradeoffs', label: '04 Tradeoffs' },
      ...(project.gallery?.length ? [{ id: 'proof', label: '05 Proof' }] : []),
    ];

    const renderBody = () => {
      if (triggerImg && !alreadyOpen) triggerImg.style.viewTransitionName = '';
      slot.innerHTML = `
        <div class="fv-backdrop" id="fv-drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="fv-drawer-heading" data-lenis-prevent>
          <div class="fv-drawer" id="fv-drawer-panel" role="document" data-lenis-prevent>
            <div class="fv-drawer-head">
              <span class="fv-eyebrow">${esc(project.index)} / 0${total} · ${esc(project.category)}</span>
              <button type="button" class="fv-close-btn" id="fv-overlay-close" aria-label="Close case study">×</button>
            </div>
            <nav class="fv-drawer-rail" aria-label="Case study sections">
              ${chapters
                .map((c) => `<button type="button" class="fv-rail-chip" data-fv-sec="${c.id}">${esc(c.label)}</button>`)
                .join('')}
            </nav>
            <div class="fv-drawer-body ${alreadyOpen ? 'fv-swap-in' : ''}" id="fv-drawer-scroll">
              <div>
                <h2 class="fv-drawer-title" id="fv-drawer-heading">${esc(project.title)}</h2>
                <p class="fv-fact-k" style="margin-top:0.55rem;">${esc(project.role)} · ${esc(project.year)}</p>
              </div>
              <img
                class="fv-drawer-hero"
                style="view-transition-name:fv-active-media;"
                src="${esc(get2dPlateUrl(project.plateImage))}"
                alt="${esc(project.plateAlt)}"
              />
              <div class="fv-plate-actions">
                ${project.links.live ? `<a class="fv-btn fv-btn--amber fv-btn--sm" href="${esc(project.links.live)}" target="_blank" rel="noreferrer">Open Live App ↗</a>` : ''}
                ${project.links.source ? `<a class="fv-btn fv-btn--sm" href="${esc(project.links.source)}" target="_blank" rel="noreferrer">View GitHub ↗</a>` : ''}
              </div>
              <div class="fv-metrics">
                ${project.metrics
                  .map(
                    (m) => `<div><span class="fv-metric-k">${esc(m.label)}</span><span class="fv-metric-v">${esc(m.value)}</span></div>`
                  )
                  .join('')}
              </div>
              <div data-fv-anchor="problem">
                <div class="fv-eyebrow">01 / Problem</div>
                <p class="fv-drawer-copy">${esc(project.problem)}</p>
              </div>
              <div data-fv-anchor="arch">
                <div class="fv-eyebrow">02 / Architecture</div>
                <p class="fv-drawer-copy">${esc(project.architecture)}</p>
                <div class="fv-tags" style="margin-top:0.85rem;">${project.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
              </div>
              <div data-fv-anchor="pipeline">
                <div class="fv-eyebrow">03 / ${esc(project.optimization.heading)}</div>
                <p class="fv-drawer-copy">${esc(project.optimization.note)}</p>
                <pre class="fv-code"><code>${esc(project.optimization.snippet)}</code></pre>
              </div>
              <div data-fv-anchor="tradeoffs">
                <div class="fv-eyebrow">04 / Tradeoffs</div>
                <p class="fv-drawer-copy">${esc(project.tradeoffs)}</p>
              </div>
              ${
                project.gallery?.length
                  ? `<div data-fv-anchor="proof">
                      <div class="fv-eyebrow">05 / Recognition &amp; Certificates</div>
                      <div class="fv-proof-grid">
                        ${project.gallery
                          .map(
                            (g) => `<img class="fv-proof-img" src="${esc(g.imageUrl)}" alt="${esc(g.alt)}" loading="lazy" decoding="async" />`
                          )
                          .join('')}
                      </div>
                    </div>`
                  : ''
              }
            </div>
            <div class="fv-drawer-nav">
              <button type="button" class="fv-btn fv-btn--sm" id="fv-drawer-prev">← ${esc(prev.title)}</button>
              <button type="button" class="fv-btn fv-btn--sm" id="fv-drawer-next">${esc(next.title)} →</button>
            </div>
          </div>
        </div>
      `;

      const backdrop = slot.querySelector<HTMLElement>('#fv-drawer-backdrop');
      backdrop?.addEventListener('click', (e) => {
        if (e.target === backdrop) this.close();
      });
      slot.querySelector('#fv-overlay-close')?.addEventListener('click', () => this.close());
      slot.querySelector('#fv-drawer-prev')?.addEventListener('click', () => this.openProject(prevIdx));
      slot.querySelector('#fv-drawer-next')?.addEventListener('click', () => this.openProject(nextIdx));

      slot.querySelectorAll<HTMLButtonElement>('[data-fv-sec]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const target = slot.querySelector<HTMLElement>(`[data-fv-anchor="${chip.dataset.fvSec}"]`);
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });

      slot.querySelector<HTMLButtonElement>('#fv-overlay-close')?.focus();
    };

    if (alreadyOpen) {
      renderBody();
    } else {
      void runViewTransition(renderBody);
    }
  }

  public openGallery(idx: number, trigger?: HTMLElement): void {
    const item = GALLERY_ITEMS[idx];
    const slot = this.root.querySelector<HTMLElement>('#fv-overlay-slot');
    if (!item || !slot) return;

    const alreadyOpen = this.activeGalleryIdx !== null;
    if (!alreadyOpen) {
      this.lastFocus = trigger ?? (document.activeElement as HTMLElement | null);
    }

    this.clearTransitionNames();
    const triggerImg = this.root.querySelector<HTMLElement>(`[data-fv-vt-gal="${idx}"]`);
    if (triggerImg && !alreadyOpen) triggerImg.style.viewTransitionName = 'fv-active-media';

    this.activeGalleryIdx = idx;
    this.activeProjectIdx = null;
    this.onStateChange(true);

    const total = GALLERY_ITEMS.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;

    const renderLb = () => {
      if (triggerImg && !alreadyOpen) triggerImg.style.viewTransitionName = '';
      slot.innerHTML = `
        <div class="fv-backdrop fv-backdrop--center" id="fv-lb-backdrop" role="dialog" aria-modal="true" aria-labelledby="fv-lb-title" data-lenis-prevent>
          <div class="fv-lightbox">
            <div class="fv-lightbox-head">
              <div>
                <span class="fv-eyebrow">0${idx + 1} / 0${total} · ${esc(item.year)}</span>
                <h3 id="fv-lb-title" style="font-family:var(--font-display);font-size:1.25rem;font-weight:500;margin-top:0.15rem;">${esc(item.title)}</h3>
              </div>
              <button type="button" class="fv-close-btn" id="fv-overlay-close" aria-label="Close photograph">×</button>
            </div>
            <div class="fv-lightbox-stage" id="fv-lb-stage">
              <img
                class="${alreadyOpen ? 'fv-swap-in' : ''}"
                style="view-transition-name:fv-active-media;"
                src="${esc(item.imageUrl)}"
                alt="${esc(item.title)}"
              />
            </div>
            <div class="fv-lightbox-foot">
              <p class="fv-drawer-copy" style="margin:0;max-width:66ch;font-size:0.84rem;">${esc(item.caption)}</p>
              <div style="display:flex;gap:0.5rem;">
                <button type="button" class="fv-btn fv-btn--sm" id="fv-lb-prev">← Prev</button>
                <button type="button" class="fv-btn fv-btn--sm" id="fv-lb-next">Next →</button>
              </div>
            </div>
          </div>
        </div>
      `;

      const backdrop = slot.querySelector('#fv-lb-backdrop');
      backdrop?.addEventListener('click', (e) => {
        if (e.target === backdrop) this.close();
      });
      slot.querySelector('#fv-overlay-close')?.addEventListener('click', () => this.close());
      slot.querySelector('#fv-lb-prev')?.addEventListener('click', () => this.openGallery(prevIdx));
      slot.querySelector('#fv-lb-next')?.addEventListener('click', () => this.openGallery(nextIdx));

      // Mobile touch swipe navigation
      const stage = slot.querySelector<HTMLElement>('#fv-lb-stage');
      stage?.addEventListener('pointerdown', (e) => {
        this.swipeStartX = e.clientX;
      });
      stage?.addEventListener('pointerup', (e) => {
        if (this.swipeStartX === null) return;
        const dx = e.clientX - this.swipeStartX;
        this.swipeStartX = null;
        if (dx > 48) this.openGallery(prevIdx);
        else if (dx < -48) this.openGallery(nextIdx);
      });

      slot.querySelector<HTMLButtonElement>('#fv-overlay-close')?.focus();
    };

    if (alreadyOpen) {
      renderLb();
    } else {
      void runViewTransition(renderLb);
    }
  }

  public handleKey(e: KeyboardEvent): boolean {
    if (!this.isOpen()) return false;
    if (e.key === 'Escape') {
      this.close();
      return true;
    }
    if (e.key === 'Tab') {
      const container = this.root.querySelector<HTMLElement>(
        this.activeProjectIdx !== null ? '#fv-drawer-panel' : '.fv-lightbox'
      );
      if (container) {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
        );
        if (focusables.length > 0) {
          const first = focusables[0]!;
          const last = focusables[focusables.length - 1]!;
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
      return true;
    }
    if (this.activeGalleryIdx !== null) {
      const total = GALLERY_ITEMS.length;
      if (e.key === 'ArrowRight') {
        this.openGallery((this.activeGalleryIdx + 1) % total);
        return true;
      }
      if (e.key === 'ArrowLeft') {
        this.openGallery((this.activeGalleryIdx - 1 + total) % total);
        return true;
      }
    } else if (this.activeProjectIdx !== null) {
      const total = PORTFOLIO.projects.length;
      if (e.key === 'ArrowRight') {
        this.openProject((this.activeProjectIdx + 1) % total);
        return true;
      }
      if (e.key === 'ArrowLeft') {
        this.openProject((this.activeProjectIdx - 1 + total) % total);
        return true;
      }
    }
    return false;
  }

  public close(): void {
    const slot = this.root.querySelector<HTMLElement>('#fv-overlay-slot');
    if (!slot || !this.isOpen()) return;
    this.clearTransitionNames();
    const finish = () => {
      slot.innerHTML = '';
      this.activeProjectIdx = null;
      this.activeGalleryIdx = null;
      this.onStateChange(false);
      this.lastFocus?.focus?.();
      this.lastFocus = null;
    };
    void runViewTransition(finish);
  }

  private clearTransitionNames(): void {
    this.root.querySelectorAll<HTMLElement>('[style*="view-transition-name"]').forEach((el) => {
      el.style.viewTransitionName = '';
    });
  }
}
