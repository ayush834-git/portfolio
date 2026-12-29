import type { BlogEntry } from '../config/blog.ts';
import type { GalleryItem } from '../config/gallery.ts';
import type { PortfolioConfig } from '../config/portfolio.ts';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Shared accessible matte modal/drawer for Blog Journal, Unfiltered Gallery Lightbox & Contact Card. */
export class ContentModal {
  private readonly root: HTMLElement | null;
  private readonly onLockChange: (locked: boolean) => void;
  private isOpen = false;
  private activeGalleryIndex = -1;
  private galleryItems: readonly GalleryItem[] = [];
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(onLockChange: (locked: boolean) => void) {
    this.root = document.getElementById('modal-root');
    this.onLockChange = onLockChange;
    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (this.activeGalleryIndex >= 0 && this.galleryItems.length > 1) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.openGalleryAt((this.activeGalleryIndex + 1) % this.galleryItems.length);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.openGalleryAt(
            (this.activeGalleryIndex - 1 + this.galleryItems.length) % this.galleryItems.length
          );
        }
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  public openBlog(entries: readonly BlogEntry[]): void {
    this.activeGalleryIndex = -1;
    const itemsHtml = entries
      .map((entry) => {
        const imgHtml = entry.imageUrl
          ? `<img class="blog-entry-preview" src="${escapeHtml(entry.imageUrl)}" alt="${escapeHtml(entry.imageAlt ?? entry.title)}" loading="lazy" />`
          : '';
        const actionButtons = [
          entry.liveUrl
            ? `<a class="btn-primary" href="${escapeHtml(entry.liveUrl)}" target="_blank" rel="noreferrer">VISIT LIVE APP ↗</a>`
            : '',
          entry.repoUrl
            ? `<a class="${entry.liveUrl ? 'btn-ghost drawer-repo-btn' : 'btn-primary'}" href="${escapeHtml(entry.repoUrl)}" target="_blank" rel="noreferrer">VIEW REPO ↗</a>`
            : '',
        ]
          .filter(Boolean)
          .join('');
        const linksHtml = actionButtons ? `<div class="drawer-links blog-entry-links">${actionButtons}</div>` : '';
        return `
        <article class="drawer-section blog-entry">
          <div class="mono-label">${escapeHtml(entry.date)} · ${escapeHtml(entry.tag)}</div>
          <h3>${escapeHtml(entry.title)}</h3>
          ${imgHtml}
          <p>${escapeHtml(entry.body)}</p>
          ${linksHtml}
        </article>`;
      })
      .join('');

    this.showDrawer(
      '04 / STUDY DESK · FIELD NOTES',
      'Field Notes & Build Log',
      `<p class="drawer-subtitle">Notes from shipped builds, hackathons, and bonus experiments — including AniSpin and Forma.</p>${itemsHtml}`
    );
  }

  /**
   * Unfiltered zoomed-in Gallery Lightbox:
   * renders the raw original image (`<img>` directly from `public/gallery/...`)
   * with zero dark overlay, zero CSS color/lighting filter, and zero vignette.
   */
  public openGallery(item: GalleryItem, allItems?: readonly GalleryItem[]): void {
    this.galleryItems = allItems && allItems.length > 0 ? allItems : [item];
    const idx = Math.max(
      0,
      this.galleryItems.findIndex((g) => g.id === item.id)
    );
    this.openGalleryAt(idx);
  }

  private openGalleryAt(index: number): void {
    if (!this.root || this.galleryItems.length === 0) return;
    const item = this.galleryItems[index]!;
    const wasOpen = this.isOpen;
    this.isOpen = true;
    this.activeGalleryIndex = index;
    if (!wasOpen) this.onLockChange(true);

    const hasNav = this.galleryItems.length > 1;
    const countLabel = `${String(index + 1).padStart(2, '0')} / ${String(this.galleryItems.length).padStart(2, '0')}`;

    this.root.innerHTML = `
      <div class="lightbox-backdrop" data-modal-backdrop="true" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch role="dialog" aria-modal="true" aria-labelledby="lightbox-title">
        <div class="lightbox-frame">
          <div class="lightbox-topbar">
            <span class="mono-label">06 / GALLERY · ${countLabel} · ${escapeHtml(item.year)}</span>
            <div class="lightbox-controls">
              ${
                hasNav
                  ? `<button type="button" class="lightbox-btn" id="lightbox-prev" aria-label="Previous photo">← Prev</button>
                     <button type="button" class="lightbox-btn" id="lightbox-next" aria-label="Next photo">Next →</button>`
                  : ''
              }
              <button type="button" class="lightbox-btn" id="modal-close-btn">Close [ESC]</button>
            </div>
          </div>
          <div class="lightbox-stage">
            <img
              class="lightbox-image"
              src="${escapeHtml(item.imageUrl)}"
              alt="${escapeHtml(item.title)}"
            />
          </div>
          <div class="lightbox-meta">
            <div class="lightbox-meta-head">
              <h2 class="lightbox-title" id="lightbox-title">${escapeHtml(item.title)}</h2>
              <span class="lightbox-context">${escapeHtml(item.artist)} · ${escapeHtml(item.year)}</span>
            </div>
            <p class="lightbox-caption">${escapeHtml(item.caption)}</p>
          </div>
        </div>
      </div>
    `;

    const closeBtn = this.root.querySelector<HTMLButtonElement>('#modal-close-btn');
    closeBtn?.addEventListener('click', () => this.close());
    closeBtn?.focus();

    this.root.querySelector('#lightbox-prev')?.addEventListener('click', () => {
      this.openGalleryAt(
        (this.activeGalleryIndex - 1 + this.galleryItems.length) % this.galleryItems.length
      );
    });
    this.root.querySelector('#lightbox-next')?.addEventListener('click', () => {
      this.openGalleryAt((this.activeGalleryIndex + 1) % this.galleryItems.length);
    });
    this.root.querySelector('[data-modal-backdrop]')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.modalBackdrop === 'true') this.close();
    });

    // Touch swipe left/right inside unfiltered Gallery Lightbox
    const stage = this.root.querySelector<HTMLElement>('.lightbox-stage');
    if (stage && hasNav) {
      let sx = 0;
      let sy = 0;
      stage.addEventListener(
        'touchstart',
        (e) => {
          sx = e.touches[0]?.clientX ?? 0;
          sy = e.touches[0]?.clientY ?? 0;
        },
        { passive: true }
      );
      stage.addEventListener(
        'touchend',
        (e) => {
          const ex = e.changedTouches[0]?.clientX ?? sx;
          const ey = e.changedTouches[0]?.clientY ?? sy;
          const dx = ex - sx;
          const dy = ey - sy;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            if (dx < 0) {
              this.openGalleryAt((this.activeGalleryIndex + 1) % this.galleryItems.length);
            } else {
              this.openGalleryAt(
                (this.activeGalleryIndex - 1 + this.galleryItems.length) % this.galleryItems.length
              );
            }
          }
        },
        { passive: true }
      );
    }
  }

  public openProcess(config: PortfolioConfig): void {
    this.activeGalleryIndex = -1;
    const capsHtml = config.capabilities
      .map(
        (c) => `
        <article class="drawer-section process-card">
          <div class="mono-label">${escapeHtml(c.index)} · Capability</div>
          <h3 class="drawer-subheading">${escapeHtml(c.title)}</h3>
          <p>${escapeHtml(c.description)}</p>
          <div class="drawer-tags">
            ${c.tools.map((t) => `<span class="drawer-tag">${escapeHtml(t)}</span>`).join('')}
          </div>
        </article>`
      )
      .join('');

    const stepsHtml = config.process
      .map(
        (s) => `
        <div class="process-drawer-step">
          <span class="mono-label">${escapeHtml(s.phase)}</span>
          <strong>${escapeHtml(s.title)}</strong>
          <p>${escapeHtml(s.detail)}</p>
        </div>`
      )
      .join('');

    this.showDrawer(
      '05 / HEARTH · PROCESS & CAPABILITIES',
      'From memory layout to motion.',
      `<p class="drawer-subtitle">How systems, shaders, and interfaces are scoped and built inside this clearing.</p>
       <div class="drawer-stack">${capsHtml}</div>
       <div class="drawer-section" style="margin-top:1.4rem;">
         <h3>Workflow</h3>
         <div class="process-drawer-grid">${stepsHtml}</div>
       </div>`
    );
  }

  public openContact(config: PortfolioConfig, onCopyEmail: () => void): void {
    this.activeGalleryIndex = -1;
    const socials = config.owner.socials
      .map((s) => {
        const external = s.href.startsWith('http') || s.href.endsWith('.pdf');
        return `<a class="social-link" href="${escapeHtml(s.href)}" ${external ? 'target="_blank" rel="noreferrer"' : ''}><span>${escapeHtml(s.label)}</span><span>${escapeHtml(s.handle)}</span></a>`;
      })
      .join('');

    this.showDrawer(
      '02 / PORCH NAMEPLATE · CONTACT',
      config.owner.name,
      `<p class="drawer-subtitle">${escapeHtml(config.owner.role)} · ${escapeHtml(config.owner.location)}</p>
       <p class="body-copy" style="margin-top:1rem;">${escapeHtml(config.contact.note)}</p>
       <div class="contact-actions">
         <button type="button" class="btn-primary" id="modal-copy-email">Copy Email · ${escapeHtml(config.owner.email)}</button>
       </div>
       <div class="socials-list">${socials}</div>
       <div class="contact-meta">
         <span>${escapeHtml(config.owner.availability)}</span>
         <span>${escapeHtml(config.owner.coordinates)}</span>
       </div>
       <p class="mono-label" style="margin-top:1.4rem;opacity:0.55;font-size:0.65rem;line-height:1.6;">
         3D Credits · Russian Izba Cabin, Pine Tree, Antique Wooden Desk, Lounge Set, Vintage Gramophone (Rigdhi) &amp; Carved Frame via Sketchfab · Textures via Poly Haven CC0 · Audio slots ready for Freesound CC0 ambience loops.
       </p>`
    );
    this.root?.querySelector('#modal-copy-email')?.addEventListener('click', onCopyEmail);
  }

  private showDrawer(eyebrow: string, heading: string, bodyHtml: string): void {
    if (!this.root) return;
    this.isOpen = true;
    this.onLockChange(true);
    this.root.innerHTML = `
      <div class="drawer-backdrop" data-modal-backdrop="true" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
        <div class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="modal-heading" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
          <div class="drawer-handle-wrap" data-drawer-handle="true" aria-hidden="true">
            <span class="drawer-handle"></span>
          </div>
          <div class="drawer-top">
            <span class="mono-label">${eyebrow}</span>
            <button type="button" class="drawer-close" id="modal-close-btn">Close [ESC]</button>
          </div>
          <h2 class="drawer-title" id="modal-heading">${escapeHtml(heading)}</h2>
          ${bodyHtml}
        </div>
      </div>
    `;
    const closeBtn = this.root.querySelector<HTMLButtonElement>('#modal-close-btn');
    closeBtn?.addEventListener('click', () => this.close());
    closeBtn?.focus();
    this.root.querySelector('[data-modal-backdrop]')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.modalBackdrop === 'true') this.close();
    });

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
    this.activeGalleryIndex = -1;
    this.root.innerHTML = '';
    this.onLockChange(false);
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
