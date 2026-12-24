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

/** Shared accessible matte modal/drawer for Blog Journal, Gallery Lightbox & Contact Card. */
export class ContentModal {
  private readonly root: HTMLElement | null;
  private readonly onLockChange: (locked: boolean) => void;
  private isOpen = false;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(onLockChange: (locked: boolean) => void) {
    this.root = document.getElementById('modal-root');
    this.onLockChange = onLockChange;
    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  public openBlog(entries: readonly BlogEntry[]): void {
    const itemsHtml = entries
      .map(
        (entry) => `
        <article class="drawer-section blog-entry">
          <div class="mono-label">${escapeHtml(entry.date)} · ${escapeHtml(entry.tag)}</div>
          <h3>${escapeHtml(entry.title)}</h3>
          <p>${escapeHtml(entry.body)}</p>
        </article>`
      )
      .join('');

    this.show(
      '04 / STUDY DESK · FIELD NOTES',
      'Studio Journal & Build Notes',
      `<p class="drawer-subtitle">Placeholder drafts inside <code>src/config/blog.ts</code>.</p>${itemsHtml}`
    );
  }

  public openGallery(item: GalleryItem): void {
    this.show(
      `06 / GALLERY · ${escapeHtml(item.year)}`,
      item.title,
      `<img class="drawer-hero" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" />
       <p class="drawer-subtitle">${escapeHtml(item.artist)}</p>
       <div class="drawer-section"><p>${escapeHtml(item.caption)}</p></div>`
    );
  }

  public openContact(config: PortfolioConfig, onCopyEmail: () => void): void {
    const socials = config.owner.socials
      .map(
        (s) =>
          `<a class="social-link" href="${escapeHtml(s.href)}" ${s.href.startsWith('http') ? 'target="_blank" rel="noreferrer"' : ''}><span>${escapeHtml(s.label)}</span><span>${escapeHtml(s.handle)}</span></a>`
      )
      .join('');

    this.show(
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
       </div>`
    );
    this.root?.querySelector('#modal-copy-email')?.addEventListener('click', onCopyEmail);
  }

  private show(eyebrow: string, heading: string, bodyHtml: string): void {
    if (!this.root) return;
    this.isOpen = true;
    this.onLockChange(true);
    this.root.innerHTML = `
      <div class="drawer-backdrop" data-modal-backdrop="true">
        <div class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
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
  }

  public close(): void {
    if (!this.isOpen || !this.root) return;
    this.isOpen = false;
    this.root.innerHTML = '';
    this.onLockChange(false);
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
