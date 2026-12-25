import type { ProjectItem } from '../config/portfolio.ts';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class ProjectDrawer {
  private readonly root: HTMLElement | null;
  private readonly onLockChange: (locked: boolean) => void;
  private lastTrigger: HTMLButtonElement | null = null;
  private isOpen = false;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(onLockChange: (locked: boolean) => void) {
    this.root = document.getElementById('drawer-root');
    this.onLockChange = onLockChange;

    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  public open(project: ProjectItem, trigger: HTMLButtonElement): void {
    if (!this.root) return;
    this.lastTrigger = trigger;
    this.isOpen = true;
    this.onLockChange(true);

    const linksHtml = [
      project.links.live
        ? `<a class="btn-primary" href="${escapeHtml(project.links.live)}" target="_blank" rel="noreferrer">VISIT LIVE APP ↗</a>`
        : '',
      project.links.source
        ? `<a class="btn-ghost drawer-repo-btn" href="${escapeHtml(project.links.source)}" target="_blank" rel="noreferrer">VIEW REPO ↗</a>`
        : '',
    ]
      .filter(Boolean)
      .join('');

    this.root.innerHTML = `
      <div class="drawer-backdrop" data-backdrop="true" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
        <div class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="drawer-heading" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
          <div class="drawer-handle-wrap" data-drawer-handle="true" aria-hidden="true">
            <span class="drawer-handle"></span>
          </div>
          <div class="drawer-top">
            <span class="mono-label">${escapeHtml(project.index)} / ${escapeHtml(project.category)} · ${escapeHtml(project.year)}</span>
            <button type="button" class="drawer-close" id="drawer-close-btn">Close [ESC]</button>
          </div>
          <img class="drawer-hero" src="${escapeHtml(project.plateImage)}" alt="${escapeHtml(project.plateAlt)}" />
          <h2 class="drawer-title" id="drawer-heading">${escapeHtml(project.title)}</h2>
          <p class="drawer-subtitle">${escapeHtml(project.subtitle)} — ${escapeHtml(project.role)}</p>

          <div class="drawer-metrics">
            ${project.metrics
              .map(
                (m) => `
              <div>
                <span class="drawer-metric-label">${escapeHtml(m.label)}</span>
                <span class="drawer-metric-value">${escapeHtml(m.value)}</span>
              </div>`
              )
              .join('')}
          </div>

          <div class="drawer-section">
            <h3>Overview</h3>
            <p>${escapeHtml(project.summary)}</p>
          </div>

          <div class="drawer-section">
            <h3>Problem</h3>
            <p>${escapeHtml(project.problem)}</p>
          </div>

          <div class="drawer-section">
            <h3>System Architecture</h3>
            <p>${escapeHtml(project.architecture)}</p>
          </div>

          <div class="drawer-section">
            <h3>${escapeHtml(project.optimization.heading)} (${escapeHtml(project.optimization.language)})</h3>
            <p>${escapeHtml(project.optimization.note)}</p>
            <pre class="drawer-code"><code>${escapeHtml(project.optimization.snippet)}</code></pre>
          </div>

          <div class="drawer-section">
            <h3>Trade-Offs</h3>
            <p>${escapeHtml(project.tradeoffs)}</p>
          </div>

          <div class="drawer-tags">
            ${project.stack.map((t) => `<span class="drawer-tag">${escapeHtml(t)}</span>`).join('')}
          </div>

          ${
            project.gallery && project.gallery.length > 0
              ? `<div class="drawer-section drawer-proof-section">
                   <h3>Team &amp; Award Moments</h3>
                   <div class="drawer-proof-grid">
                     ${project.gallery
                       .map(
                         (g) => `
                       <a class="drawer-proof-card" href="${escapeHtml(g.imageUrl)}" target="_blank" rel="noreferrer">
                         <img src="${escapeHtml(g.imageUrl)}" alt="${escapeHtml(g.alt)}" loading="lazy" />
                         <span>${escapeHtml(g.caption)}</span>
                       </a>`
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }

          <div class="drawer-links">${linksHtml}</div>
        </div>
      </div>
    `;

    const closeBtn = this.root.querySelector<HTMLButtonElement>('#drawer-close-btn');
    closeBtn?.addEventListener('click', () => this.close());
    closeBtn?.focus();

    this.root.querySelector('[data-backdrop]')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.backdrop === 'true') {
        this.close();
      }
    });

    // Mobile swipe-down handle to dismiss bottom sheet smoothly
    const panel = this.root.querySelector<HTMLElement>('.drawer-panel');
    const handle = this.root.querySelector<HTMLElement>('[data-drawer-handle]');
    if (panel && handle) {
      let startY = 0;
      let deltaY = 0;
      handle.addEventListener(
        'touchstart',
        (e) => {
          startY = e.touches[0]?.clientY ?? 0;
          deltaY = 0;
          panel.style.transition = 'none';
        },
        { passive: true }
      );
      handle.addEventListener(
        'touchmove',
        (e) => {
          deltaY = Math.max(0, (e.touches[0]?.clientY ?? startY) - startY);
          panel.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        },
        { passive: true }
      );
      handle.addEventListener(
        'touchend',
        () => {
          panel.style.transition = '';
          if (deltaY > 75) {
            this.close();
          } else {
            panel.style.transform = '';
          }
        },
        { passive: true }
      );
    }
  }

  public close(): void {
    if (!this.isOpen || !this.root) return;
    this.isOpen = false;
    this.root.innerHTML = '';
    this.onLockChange(false);
    this.lastTrigger?.focus();
    this.lastTrigger = null;
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
