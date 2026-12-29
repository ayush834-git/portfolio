import '../styles/fastView.css';
import { BLOG_ENTRIES } from '../config/blog.ts';
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO } from '../config/portfolio.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface FastViewCallbacks {
  onEnter3D: () => void;
  onCopyEmail: (email: string) => void;
}

/**
 * Standalone Fast 2D Editorial View (< 300 ms, 0 KB Three.js / GLBs).
 * Reuses exact shared data from src/config/portfolio.ts, blog.ts, and gallery.ts.
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;

  constructor(private readonly cb: FastViewCallbacks) {
    this.root = document.getElementById('fast-view-root');
  }

  public show(): void {
    if (!this.root) return;
    if (!this.mounted) {
      this.render();
      this.mounted = true;
    }
    document.body.classList.add('is-fast-2d');
    this.root.hidden = false;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  public hide(): void {
    if (!this.root) return;
    document.body.classList.remove('is-fast-2d');
    this.root.hidden = true;
  }

  private render(): void {
    if (!this.root) return;
    const { owner, hero, projects, capabilities, process, contact } = PORTFOLIO;
    const bonusEntries = BLOG_ENTRIES.filter((b) => b.tag === 'AniSpin' || b.tag === 'Forma');

    const projectCards = projects
      .map(
        (p) => `
        <article class="fv-card liquid-glass-card">
          <div class="fv-card-media">
            <img src="${esc(p.plateImage)}" alt="${esc(p.plateAlt)}" loading="lazy" decoding="async" />
          </div>
          <span class="fv-card-sub">${esc(p.index)} · ${esc(p.category)} · ${esc(p.year)}</span>
          <h3 class="fv-card-title">${esc(p.title)}</h3>
          <p class="fv-card-body">${esc(p.summary)}</p>
          <div class="fv-tags">
            ${p.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}
          </div>
          <div class="fv-metrics">
            ${p.metrics
              .map(
                (m) => `<div><span class="fv-metric-label">${esc(m.label)}</span><span class="fv-metric-val">${esc(m.value)}</span></div>`
              )
              .join('')}
          </div>
          <div class="fv-card-links">
            ${p.links.live ? `<a class="fv-btn fv-btn--accent" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">Live App ↗</a>` : ''}
            ${p.links.source ? `<a class="fv-btn" href="${esc(p.links.source)}" target="_blank" rel="noreferrer">GitHub ↗</a>` : ''}
          </div>
        </article>`
      )
      .join('');

    const bonusCards = bonusEntries
      .map(
        (b) => `
        <article class="fv-card liquid-glass-card">
          ${b.imageUrl ? `<div class="fv-card-media"><img src="${esc(b.imageUrl)}" alt="${esc(b.imageAlt ?? b.title)}" loading="lazy" decoding="async" /></div>` : ''}
          <span class="fv-card-sub">${esc(b.date)} · ${esc(b.tag)}</span>
          <h3 class="fv-card-title">${esc(b.title)}</h3>
          <p class="fv-card-body">${esc(b.body)}</p>
          <div class="fv-card-links">
            ${b.liveUrl ? `<a class="fv-btn fv-btn--accent" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">Live App ↗</a>` : ''}
            ${b.repoUrl ? `<a class="fv-btn" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">GitHub ↗</a>` : ''}
          </div>
        </article>`
      )
      .join('');

    const galleryCards = GALLERY_ITEMS.map(
      (g) => `
        <figure class="fv-gallery-card liquid-glass-card">
          <img src="${esc(g.imageUrl)}" alt="${esc(g.title)}" loading="lazy" decoding="async" />
          <figcaption>
            <div class="fv-card-sub">${esc(g.year)} · ${esc(g.artist)}</div>
            <div style="font-family:var(--font-display);font-size:1rem;margin-top:0.15rem;">${esc(g.title)}</div>
            <p class="fv-card-body" style="font-size:0.8rem;margin-top:0.35rem;">${esc(g.caption)}</p>
          </figcaption>
        </figure>`
    ).join('');

    const socialButtons = owner.socials
      .map(
        (s) =>
          `<a class="fv-btn" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="fast-view">
        <header class="fv-nav">
          <div class="fv-brand liquid-glass-pill">
            <span class="hud-dot" aria-hidden="true"></span>
            <span class="fv-brand-name">${esc(owner.name)}</span>
            <span class="fv-brand-meta">Fast 2D View</span>
          </div>
          <button type="button" class="fv-mode-pill liquid-glass-pill" id="fv-enter-3d">
            Enter 3D Cabin
          </button>
        </header>

        <section class="fv-hero">
          <img class="fv-hero-img" src="/poster-approach.webp" alt="Midnight forest clearing and timber cabin" fetchpriority="high" />
          <div class="fv-hero-scrim" aria-hidden="true"></div>
          <div class="fv-hero-content">
            <div class="eyebrow">${esc(owner.role)}</div>
            <h1 class="fv-title">${esc(hero.headlinePrefix)}<br /><span class="fv-title-accent">${esc(hero.headlineItalic)}</span></h1>
            <p class="fv-lead">${esc(hero.subline)}</p>
            <div class="fv-hero-actions">
              <button type="button" class="fv-btn fv-btn--accent" id="fv-hero-enter-3d">Enter 3D Cabin</button>
              ${owner.resumeUrl ? `<a class="fv-btn" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume PDF ↗</a>` : ''}
              <a class="fv-btn" href="#fv-projects">Selected Work</a>
            </div>
          </div>
        </section>

        <main class="fv-main">
          <section id="fv-projects">
            <div class="fv-section-head">
              <h2 class="fv-h2">Selected Projects</h2>
              <span class="mono-label">${projects.length} Shipped Builds</span>
            </div>
            <div class="fv-grid">${projectCards}</div>
          </section>

          <section>
            <div class="fv-section-head">
              <h2 class="fv-h2">Experiments &amp; Field Notes</h2>
              <span class="mono-label">AniSpin · Forma</span>
            </div>
            <div class="fv-grid">${bonusCards}</div>
          </section>

          <section>
            <div class="fv-section-head">
              <h2 class="fv-h2">Capabilities &amp; Process</h2>
              <span class="mono-label">How Systems Ship</span>
            </div>
            <div class="fv-grid">
              ${capabilities
                .map(
                  (c) => `
                  <article class="fv-card liquid-glass-card">
                    <span class="fv-card-sub">${esc(c.index)} · Capability</span>
                    <h3 class="fv-card-title">${esc(c.title)}</h3>
                    <p class="fv-card-body">${esc(c.description)}</p>
                    <div class="fv-tags">${c.tools.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                  </article>`
                )
                .join('')}
            </div>
            <div class="fv-grid" style="margin-top:1.25rem;">
              ${process
                .map(
                  (s) => `
                  <article class="fv-card liquid-glass-card">
                    <span class="fv-card-sub">${esc(s.phase)}</span>
                    <h3 class="fv-card-title">${esc(s.title)}</h3>
                    <p class="fv-card-body">${esc(s.detail)}</p>
                  </article>`
                )
                .join('')}
            </div>
          </section>

          <section>
            <div class="fv-section-head">
              <h2 class="fv-h2">Archive &amp; Hackathons</h2>
              <span class="mono-label">Unfiltered Photos</span>
            </div>
            <div class="fv-gallery-grid">${galleryCards}</div>
          </section>

          <section>
            <div class="fv-contact-card liquid-glass-card">
              <span class="fv-card-sub">${esc(owner.availability)}</span>
              <h2 class="fv-h2">${esc(contact.headlinePrefix)} <span class="fv-title-accent">${esc(contact.headlineItalic)}</span></h2>
              <p class="fv-card-body">${esc(contact.note)}</p>
              <div class="fv-hero-actions" style="margin-top:0;">
                <button type="button" class="fv-btn fv-btn--accent" id="fv-copy-email">Copy ${esc(owner.email)}</button>
                ${socialButtons}
              </div>
            </div>
          </section>
        </main>

        <footer class="fv-footer">
          <span>${esc(owner.name)} · ${esc(owner.location)}</span>
          <span>${esc(owner.coordinates)}</span>
        </footer>
      </div>
    `;

    this.root.querySelector('#fv-enter-3d')?.addEventListener('click', () => this.cb.onEnter3D());
    this.root.querySelector('#fv-hero-enter-3d')?.addEventListener('click', () => this.cb.onEnter3D());
    this.root.querySelector('#fv-copy-email')?.addEventListener('click', () => {
      this.cb.onCopyEmail(owner.email);
    });
  }
}
