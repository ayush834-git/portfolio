import '../styles/fastView.css';
import { BLOG_ENTRIES } from '../config/blog.ts';
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO, type ProjectItem } from '../config/portfolio.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getHyderabadTime(): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
  } catch {
    return '--:--';
  }
}

export interface FastViewCallbacks {
  onEnter3D: () => void;
  onCopyEmail: (email: string) => void;
}

const TICKER_ITEMS = [
  'THREE.JS & WEBGL2',
  'GLSL SHADERS',
  'BLENDER CYCLES GI',
  'TYPESCRIPT',
  'NEXT.JS',
  'SUPABASE',
  'GROQ / LLAMA',
  'TWILIO WEBHOOKS',
  'ZOD CONTRACTS',
  'VISUAL QA',
];

/**
 * Standalone Fast 2D Editorial View (< 300 ms paint, 0 KB Three.js / GLBs).
 * Obsidian Swiss monograph aesthetic reusing shared config data verbatim.
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;
  private workMode: 'plates' | 'index' = 'plates';
  private activeProjectIdx: number | null = null;
  private activeGalleryIdx: number | null = null;
  private revealObserver: IntersectionObserver | null = null;
  private sectionObserver: IntersectionObserver | null = null;
  private clockTimer: number | null = null;
  private scrollRaf = 0;
  private lastFocus: HTMLElement | null = null;

  private readonly onScrollBound = () => this.scheduleScrollUpdate();
  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);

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
    this.attachLiveBehaviors();
    window.scrollTo({ top: 0, behavior: 'auto' });
    this.updateScrollUi();
  }

  public hide(): void {
    if (!this.root) return;
    this.closeOverlays();
    this.detachLiveBehaviors();
    document.body.classList.remove('is-fast-2d');
    this.root.hidden = true;
  }

  private render(): void {
    if (!this.root) return;
    const { owner, hero, about, projects, capabilities, process, contact } = PORTFOLIO;
    const bonusEntries = BLOG_ENTRIES.filter((b) => b.tag === 'AniSpin' || b.tag === 'Forma');

    const marqueeHalf = TICKER_ITEMS.map(
      (item) => `<span class="fv-marquee-item">${esc(item)}</span>`
    ).join('');

    const navLinks = [
      { id: 'fv-about', label: 'About' },
      { id: 'fv-work', label: 'Work' },
      { id: 'fv-lab', label: 'Lab' },
      { id: 'fv-archive', label: 'Archive' },
      { id: 'fv-contact', label: 'Contact' },
    ];

    const socialFooterLinks = owner.socials
      .map(
        (s) =>
          `<a class="fv-footer-link" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="fast-view">
        <div class="fv-progress-track" aria-hidden="true">
          <div class="fv-progress-bar" id="fv-progress-bar"></div>
        </div>

        <header class="fv-header" id="fv-header">
          <div class="fv-brand-group">
            <a class="fv-wordmark" href="#fv-top">
              <span class="fv-status-dot" aria-hidden="true"></span>
              <span>${esc(owner.name)}</span>
            </a>
            <span class="fv-live-clock" id="fv-clock">HYD · ${esc(getHyderabadTime())} IST</span>
          </div>

          <nav class="fv-nav-links" aria-label="Primary sections">
            ${navLinks
              .map(
                (l) => `<a class="fv-nav-link" data-fv-nav="${l.id}" href="#${l.id}">${esc(l.label)}</a>`
              )
              .join('')}
          </nav>

          <div class="fv-header-actions">
            ${owner.resumeUrl ? `<a class="fv-text-link" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume ↗</a>` : ''}
            <button type="button" class="fv-pill fv-pill--primary fv-pill--compact fv-magnetic" id="fv-enter-3d">
              Enter 3D ↗
            </button>
          </div>
        </header>

        <div id="fv-top"></div>

        <!-- ── Monumental Swiss Hero ── -->
        <section class="fv-hero">
          <div class="fv-shell">
            <div class="fv-hero-eyebrow">
              <span><strong>Fast 2D Edition</strong> · Zero 3D Payload</span>
              <span>${esc(owner.location)} · ${esc(owner.coordinates)}</span>
            </div>

            <h1 class="fv-hero-display">
              <span class="fv-hero-display-line">${esc(hero.headlinePrefix)}</span>
              <span class="fv-hero-display-line"><span class="fv-hero-display-accent">${esc(hero.headlineItalic)}</span></span>
            </h1>

            <div class="fv-hero-subrow">
              <p class="fv-hero-lead">${esc(hero.subline)}</p>
              <div class="fv-hero-cta-row">
                <a class="fv-pill fv-pill--primary fv-magnetic" href="#fv-work">Selected Work ↓</a>
                ${owner.resumeUrl ? `<a class="fv-pill fv-magnetic" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume PDF ↗</a>` : ''}
                <button type="button" class="fv-pill fv-magnetic" id="fv-hero-enter-3d">Enter 3D Cabin ↗</button>
              </div>
            </div>

            <div class="fv-meta-strip">
              <div class="fv-meta-cell">
                <span class="fv-meta-key">Role</span>
                <span class="fv-meta-val">${esc(owner.role)}</span>
              </div>
              <div class="fv-meta-cell">
                <span class="fv-meta-key">Education</span>
                <span class="fv-meta-val">B.Tech CSE · GCET Hyderabad</span>
              </div>
              <div class="fv-meta-cell">
                <span class="fv-meta-key">Core Stack</span>
                <span class="fv-meta-val">TypeScript · Three.js · Supabase · Groq</span>
              </div>
              <div class="fv-meta-cell">
                <span class="fv-meta-key">Status</span>
                <span class="fv-meta-val">${esc(owner.availability)}</span>
              </div>
            </div>

            <figure class="fv-cinema-frame">
              <img
                class="fv-cinema-img"
                src="/poster-approach.webp"
                alt="Moonlit cedar log cabin clearing with warm windows and glowing campfire"
                fetchpriority="high"
                decoding="async"
              />
              <figcaption class="fv-cinema-overlay">
                <div class="fv-cinema-caption">
                  <span class="fv-cinema-caption-title">Interactive 3D Timber Cabin</span>
                  <span class="fv-cinema-caption-meta">Real-time WebGL2 · Blender Cycles GI · Spatial Ambience</span>
                </div>
                <button type="button" class="fv-pill fv-pill--amber fv-pill--compact fv-magnetic" id="fv-cinema-enter-3d">
                  Launch 3D Scene ↗
                </button>
              </figcaption>
            </figure>
          </div>

          <div class="fv-marquee" aria-label="Technical stack ticker">
            <div class="fv-marquee-track">${marqueeHalf}</div>
            <div class="fv-marquee-track" aria-hidden="true">${marqueeHalf}</div>
          </div>
        </section>

        <!-- ── 01 / Approach ── -->
        <section class="fv-section" id="fv-about">
          <div class="fv-shell">
            <div class="fv-section-grid fv-reveal">
              <div class="fv-col-label">
                <span class="fv-index-label">(01) — Approach</span>
                <p class="fv-section-note">${esc(owner.school)}</p>
              </div>
              <div class="fv-col-body">
                <h2 class="fv-about-statement">${esc(about.heading)}</h2>
                <div class="fv-about-copy">
                  ${about.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
                </div>
                <div class="fv-highlights">
                  ${about.highlights
                    .map(
                      (h) => `
                      <div class="fv-highlight-cell">
                        <span class="fv-meta-key">${esc(h.label)}</span>
                        <div class="fv-meta-val" style="margin-top:0.28rem;">${esc(h.value)}</div>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- ── 02 / Selected Work ── -->
        <section class="fv-section" id="fv-work">
          <div class="fv-shell">
            <div class="fv-work-head fv-reveal">
              <div>
                <span class="fv-index-label">(02) — Shipped Builds</span>
                <h2 class="fv-h2" style="margin-top:0.45rem;">Selected Work<span class="fv-h2-sup">0${projects.length}</span></h2>
              </div>
              <div class="fv-view-switch" role="group" aria-label="Project layout view">
                <button type="button" class="fv-view-btn is-active" data-fv-view="plates" aria-pressed="true">Plates</button>
                <button type="button" class="fv-view-btn" data-fv-view="index" aria-pressed="false">Index</button>
              </div>
            </div>

            <div id="fv-work-container">${this.renderWorkContent(projects)}</div>
          </div>
        </section>

        <!-- ── 03 / Lab & Experiments ── -->
        <section class="fv-section" id="fv-lab">
          <div class="fv-shell">
            <div class="fv-work-head fv-reveal">
              <div>
                <span class="fv-index-label">(03) — Lab &amp; Field Notes</span>
                <h2 class="fv-h2" style="margin-top:0.45rem;">Experiments<span class="fv-h2-sup">0${bonusEntries.length}</span></h2>
              </div>
              <p class="fv-section-note" style="max-width:34ch;">Fast prototypes exploring weighted ranking UX and local-LLM generative UI pipelines.</p>
            </div>

            <div class="fv-lab-grid">
              ${bonusEntries
                .map((b, idx) => {
                  const visual = b.imageUrl
                    ? `<div class="fv-lab-media"><img src="${esc(b.imageUrl)}" alt="${esc(b.imageAlt ?? b.title)}" loading="lazy" decoding="async" /></div>`
                    : `<div class="fv-blueprint" aria-hidden="true">
                        <div class="fv-blueprint-top">
                          <span>SPEC // LOCAL-LLM UI</span>
                          <span>OLLAMA · MCP</span>
                        </div>
                        <div class="fv-blueprint-code">
                          prompt -> Gemma 3 4B (local)<br />
                          -> CopilotKit tool call<br />
                          -> MCP schema bridge<br />
                          -> reactive UI surface
                        </div>
                        <div class="fv-blueprint-top" style="color:var(--fv-ink-3);">
                          <span>REACT · VITE · EXPRESS</span>
                          <span>${esc(b.date)}</span>
                        </div>
                      </div>`;
                  return `
                  <article class="fv-lab-card fv-reveal" style="--fv-delay:${idx * 90}ms;">
                    ${visual}
                    <div class="fv-lab-body">
                      <span class="fv-plate-num">${esc(b.tag)} · ${esc(b.date)}</span>
                      <h3 class="fv-lab-title">${esc(b.title)}</h3>
                      <p class="fv-lab-text">${esc(b.body)}</p>
                      <div class="fv-lab-actions">
                        ${b.liveUrl ? `<a class="fv-pill fv-pill--primary fv-pill--compact" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">Live App ↗</a>` : ''}
                        ${b.repoUrl ? `<a class="fv-pill fv-pill--compact" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">GitHub ↗</a>` : ''}
                      </div>
                    </div>
                  </article>`;
                })
                .join('')}
            </div>
          </div>
        </section>

        <!-- ── 04 / Capabilities & Process ── -->
        <section class="fv-section" id="fv-process">
          <div class="fv-shell">
            <div class="fv-work-head fv-reveal">
              <div>
                <span class="fv-index-label">(04) — Craft &amp; Systems</span>
                <h2 class="fv-h2" style="margin-top:0.45rem;">Capabilities</h2>
              </div>
              <p class="fv-section-note" style="max-width:34ch;">Ownership of product scope, data contracts, AI steering, visual verification, and production polish.</p>
            </div>

            <div class="fv-cap-ledger">
              ${capabilities
                .map(
                  (c, idx) => `
                  <article class="fv-cap-row fv-reveal" style="--fv-delay:${idx * 70}ms;">
                    <span class="fv-plate-num">${esc(c.index)}</span>
                    <h3 class="fv-cap-title">${esc(c.title)}</h3>
                    <p class="fv-cap-desc">${esc(c.description)}</p>
                    <div class="fv-tags">${c.tools.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                  </article>`
                )
                .join('')}
            </div>

            <div class="fv-process-grid">
              ${process
                .map(
                  (s, idx) => `
                  <div class="fv-process-step fv-reveal" style="--fv-delay:${idx * 80}ms;">
                    <span class="fv-plate-num">${esc(s.phase)}</span>
                    <h3 class="fv-process-title">${esc(s.title)}</h3>
                    <p class="fv-process-detail">${esc(s.detail)}</p>
                  </div>`
                )
                .join('')}
            </div>
          </div>
        </section>

        <!-- ── 05 / Archive & Hackathons ── -->
        <section class="fv-section" id="fv-archive">
          <div class="fv-shell">
            <div class="fv-work-head fv-reveal">
              <div>
                <span class="fv-index-label">(05) — Unfiltered Archive</span>
                <h2 class="fv-h2" style="margin-top:0.45rem;">Field Moments<span class="fv-h2-sup">0${GALLERY_ITEMS.length}</span></h2>
              </div>
              <p class="fv-section-note" style="max-width:34ch;">Personal hackathon snapshots &amp; award moments — click any plate to open the darkroom viewer.</p>
            </div>

            <div class="fv-archive-grid">
              ${GALLERY_ITEMS.map((g, idx) => {
                const isWide = !g.portrait;
                return `
                  <button
                    type="button"
                    class="fv-archive-item ${isWide ? 'fv-archive-item--wide' : ''} fv-reveal"
                    style="--fv-delay:${idx * 65}ms;"
                    data-fv-gallery="${idx}"
                    aria-label="Inspect ${esc(g.title)}"
                  >
                    <div class="fv-archive-media">
                      <img src="${esc(g.imageUrl)}" alt="${esc(g.title)}" loading="lazy" decoding="async" />
                    </div>
                    <div class="fv-archive-cap">
                      <span class="fv-archive-cap-title">${esc(g.shortTitle)}</span>
                      <span class="fv-archive-cap-meta">${esc(g.year)}</span>
                    </div>
                  </button>`;
              }).join('')}
            </div>
          </div>
        </section>

        <!-- ── 06 / Monumental Contact & Footer ── -->
        <footer class="fv-contact" id="fv-contact">
          <div class="fv-shell fv-reveal">
            <span class="fv-index-label">(06) — Contact · ${esc(owner.availability)}</span>
            <h2 class="fv-contact-display">
              ${esc(contact.headlinePrefix)} <span class="fv-hero-display-accent">${esc(contact.headlineItalic)}</span>
            </h2>
            <p class="fv-contact-note">${esc(contact.note)}</p>

            <button type="button" class="fv-email-bar" id="fv-copy-email" aria-label="Copy email address ${esc(owner.email)}">
              <span class="fv-email-addr">${esc(owner.email)}</span>
              <span class="fv-pill fv-pill--amber fv-pill--compact" id="fv-copy-pill">Copy email</span>
            </button>

            <div class="fv-footer-grid">
              <div>
                <div class="fv-footer-col-title">Connect</div>
                <div class="fv-footer-links">${socialFooterLinks}</div>
              </div>
              <div>
                <div class="fv-footer-col-title">Base</div>
                <div class="fv-footer-links">
                  <span class="fv-footer-link" style="color:var(--fv-ink);">${esc(owner.location)}</span>
                  <span class="fv-footer-link">${esc(owner.coordinates)}</span>
                  <span class="fv-footer-link">GCET Hyderabad · CSE</span>
                </div>
              </div>
              <div>
                <div class="fv-footer-col-title">Interactive Edition</div>
                <p class="fv-section-note" style="margin-bottom:0.9rem;">Explore the full moonlit cedar cabin in real-time WebGL2 with spatial ambience.</p>
                <button type="button" class="fv-pill fv-pill--primary fv-magnetic" id="fv-footer-enter-3d">
                  Enter 3D Cabin ↗
                </button>
              </div>
            </div>

            <div class="fv-footer-bottom">
              <span>© ${new Date().getFullYear()} ${esc(owner.name)} · Timber &amp; Code</span>
              <button type="button" class="fv-top-btn" id="fv-back-top">Back to top ↑</button>
            </div>
          </div>
        </footer>

        <div class="fv-float-preview" id="fv-float-preview" aria-hidden="true">
          <img id="fv-float-img" alt="" />
        </div>
        <div id="fv-overlay-slot"></div>
      </div>
    `;

    this.bindStaticEvents();
    this.bindWorkEvents();
    this.bindMagneticPills();
  }

  private renderWorkContent(projects: ProjectItem[]): string {
    if (this.workMode === 'index') {
      return `
        <div class="fv-index-list" id="fv-index-list">
          ${projects
            .map(
              (p, idx) => `
              <button
                type="button"
                class="fv-index-row"
                data-fv-project="${idx}"
                data-fv-preview="${esc(p.plateImage)}"
              >
                <span class="fv-index-row-num">${esc(p.index)}</span>
                <span class="fv-index-row-title">${esc(p.title)}</span>
                <span class="fv-index-row-meta">${esc(p.category)}</span>
                <span class="fv-index-row-meta">${esc(p.year)}</span>
                <span class="fv-index-row-metric">${esc(p.metrics[0]?.value ?? '')}</span>
                <span class="fv-index-row-arrow" aria-hidden="true">↗</span>
              </button>`
            )
            .join('')}
        </div>`;
    }

    return `
      <div class="fv-plates-list">
        ${projects
          .map(
            (p, idx) => `
            <article class="fv-plate-row ${idx % 2 === 1 ? 'fv-plate-row--alt' : ''} fv-reveal" style="--fv-delay:${idx * 55}ms;">
              <div class="fv-plate-media-col">
                <button type="button" class="fv-plate-media-btn" data-fv-project="${idx}" aria-label="Open ${esc(p.title)} case study">
                  <img src="${esc(p.plateImage)}" alt="${esc(p.plateAlt)}" loading="lazy" decoding="async" />
                  <span class="fv-plate-media-badge">Case Study ↗</span>
                </button>
              </div>
              <div class="fv-plate-info-col">
                <span class="fv-plate-num">${esc(p.index)} · ${esc(p.category)} · ${esc(p.year)}</span>
                <button type="button" class="fv-plate-title-btn" data-fv-project="${idx}">${esc(p.title)}</button>
                <p class="fv-plate-subtitle">${esc(p.subtitle)}</p>
                <p class="fv-plate-summary">${esc(p.summary)}</p>
                <div class="fv-tags">${p.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                <div class="fv-metrics-bar">
                  ${p.metrics
                    .map(
                      (m) => `<div><span class="fv-metric-label">${esc(m.label)}</span><span class="fv-metric-val">${esc(m.value)}</span></div>`
                    )
                    .join('')}
                </div>
                <div class="fv-plate-actions">
                  <button type="button" class="fv-pill fv-pill--primary fv-pill--compact" data-fv-project="${idx}">Case Study +</button>
                  ${p.links.live ? `<a class="fv-pill fv-pill--compact" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">Live ↗</a>` : ''}
                  ${p.links.source ? `<a class="fv-pill fv-pill--compact" href="${esc(p.links.source)}" target="_blank" rel="noreferrer">GitHub ↗</a>` : ''}
                </div>
              </div>
            </article>`
          )
          .join('')}
      </div>`;
  }

  private bindStaticEvents(): void {
    if (!this.root) return;
    const enterIds = ['#fv-enter-3d', '#fv-hero-enter-3d', '#fv-cinema-enter-3d', '#fv-footer-enter-3d'];
    for (const id of enterIds) {
      this.root.querySelector(id)?.addEventListener('click', () => this.cb.onEnter3D());
    }

    this.root.querySelector('#fv-copy-email')?.addEventListener('click', () => {
      this.cb.onCopyEmail(PORTFOLIO.owner.email);
      const pill = this.root?.querySelector('#fv-copy-pill');
      if (pill) {
        pill.textContent = 'Copied ✓';
        window.setTimeout(() => {
          if (pill.isConnected) pill.textContent = 'Copy email';
        }, 2000);
      }
    });

    this.root.querySelector('#fv-back-top')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.fvView === 'index' ? 'index' : 'plates';
        if (next === this.workMode) return;
        this.workMode = next;
        this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-view]').forEach((b) => {
          const active = b.dataset.fvView === next;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const container = this.root?.querySelector('#fv-work-container');
        if (container && this.root) {
          container.innerHTML = this.renderWorkContent(PORTFOLIO.projects);
          this.hideFloatPreview();
          this.bindWorkEvents();
          this.observeReveals(this.root);
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-gallery]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.fvGallery);
        if (Number.isFinite(idx)) this.openGalleryLightbox(idx, btn);
      });
    });
  }

  private bindWorkEvents(): void {
    if (!this.root) return;
    const container = this.root.querySelector('#fv-work-container');
    if (!container) return;

    container.querySelectorAll<HTMLElement>('[data-fv-project]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.fvProject);
        if (Number.isFinite(idx)) this.openProjectDrawer(idx, el);
      });
    });

    const previewEl = this.root.querySelector<HTMLElement>('#fv-float-preview');
    const previewImg = this.root.querySelector<HTMLImageElement>('#fv-float-img');
    if (!previewEl || !previewImg || this.workMode !== 'index') return;

    container.querySelectorAll<HTMLElement>('[data-fv-preview]').forEach((row) => {
      row.addEventListener('mouseenter', () => {
        const src = row.dataset.fvPreview ?? '';
        if (src && previewImg.getAttribute('src') !== src) previewImg.src = src;
        previewEl.classList.add('is-visible');
      });
      row.addEventListener('mousemove', (ev) => {
        const x = Math.min(window.innerWidth - 332, ev.clientX + 36);
        const y = Math.max(84, Math.min(window.innerHeight - 216, ev.clientY - 104));
        previewEl.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1)`;
      });
      row.addEventListener('mouseleave', () => this.hideFloatPreview());
    });
  }

  private hideFloatPreview(): void {
    const previewEl = this.root?.querySelector<HTMLElement>('#fv-float-preview');
    previewEl?.classList.remove('is-visible');
  }

  private bindMagneticPills(): void {
    if (!this.root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;

    this.root.querySelectorAll<HTMLElement>('.fv-magnetic').forEach((el) => {
      el.addEventListener('mousemove', (e) => {
        const rect = el.getBoundingClientRect();
        const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.16;
        const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.22;
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      });
      el.addEventListener('mouseleave', () => {
        el.style.transform = '';
      });
    });
  }

  private openProjectDrawer(idx: number, trigger?: HTMLElement): void {
    const project = PORTFOLIO.projects[idx];
    const slot = this.root?.querySelector('#fv-overlay-slot');
    if (!project || !slot) return;

    this.lastFocus = trigger ?? (document.activeElement as HTMLElement | null);
    this.activeProjectIdx = idx;
    this.activeGalleryIdx = null;
    this.hideFloatPreview();
    document.body.classList.add('fv-modal-open');

    const total = PORTFOLIO.projects.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;
    const prev = PORTFOLIO.projects[prevIdx];
    const next = PORTFOLIO.projects[nextIdx];
    if (!prev || !next) return;

    slot.innerHTML = `
      <div class="fv-backdrop" id="fv-drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="fv-drawer-heading">
        <div class="fv-drawer" role="document">
          <div class="fv-drawer-head">
            <span class="fv-plate-num">${esc(project.index)} / 0${total} · ${esc(project.category)}</span>
            <button type="button" class="fv-close-btn" id="fv-overlay-close" aria-label="Close case study">×</button>
          </div>
          <div class="fv-drawer-body">
            <div>
              <h2 class="fv-drawer-title" id="fv-drawer-heading">${esc(project.title)}</h2>
              <p class="fv-drawer-role">${esc(project.role)} · ${esc(project.year)}</p>
            </div>

            <img class="fv-drawer-hero-img" src="${esc(project.plateImage)}" alt="${esc(project.plateAlt)}" />

            <div class="fv-plate-actions">
              ${project.links.live ? `<a class="fv-pill fv-pill--amber fv-pill--compact" href="${esc(project.links.live)}" target="_blank" rel="noreferrer">Open Live App ↗</a>` : ''}
              ${project.links.source ? `<a class="fv-pill fv-pill--compact" href="${esc(project.links.source)}" target="_blank" rel="noreferrer">Source on GitHub ↗</a>` : ''}
            </div>

            <div class="fv-metrics-bar">
              ${project.metrics
                .map(
                  (m) => `<div><span class="fv-metric-label">${esc(m.label)}</span><span class="fv-metric-val">${esc(m.value)}</span></div>`
                )
                .join('')}
            </div>

            <div>
              <div class="fv-drawer-sec-title">01 / Problem</div>
              <p class="fv-drawer-copy">${esc(project.problem)}</p>
            </div>

            <div>
              <div class="fv-drawer-sec-title">02 / Architecture</div>
              <p class="fv-drawer-copy">${esc(project.architecture)}</p>
              <div class="fv-tags" style="margin-top:0.85rem;">${project.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
            </div>

            <div>
              <div class="fv-drawer-sec-title">03 / ${esc(project.optimization.heading)}</div>
              <p class="fv-drawer-copy">${esc(project.optimization.note)}</p>
              <pre class="fv-code-block"><code>${esc(project.optimization.snippet)}</code></pre>
            </div>

            <div>
              <div class="fv-drawer-sec-title">04 / Tradeoffs</div>
              <p class="fv-drawer-copy">${esc(project.tradeoffs)}</p>
            </div>

            ${
              project.gallery?.length
                ? `<div>
                    <div class="fv-drawer-sec-title">05 / Proof &amp; Recognition</div>
                    <div class="fv-proof-grid">
                      ${project.gallery
                        .map(
                          (g) => `
                          <figure class="fv-proof-item">
                            <img src="${esc(g.imageUrl)}" alt="${esc(g.alt)}" loading="lazy" decoding="async" />
                            <figcaption>${esc(g.caption)}</figcaption>
                          </figure>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }
          </div>

          <div class="fv-drawer-nav">
            <button type="button" class="fv-pill fv-pill--compact" id="fv-drawer-prev">← ${esc(prev.title)}</button>
            <button type="button" class="fv-pill fv-pill--compact" id="fv-drawer-next">${esc(next.title)} →</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = slot.querySelector('#fv-drawer-backdrop');
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) this.closeOverlays();
    });
    slot.querySelector('#fv-overlay-close')?.addEventListener('click', () => this.closeOverlays());
    slot.querySelector('#fv-drawer-prev')?.addEventListener('click', () => this.openProjectDrawer(prevIdx, this.lastFocus ?? undefined));
    slot.querySelector('#fv-drawer-next')?.addEventListener('click', () => this.openProjectDrawer(nextIdx, this.lastFocus ?? undefined));
    slot.querySelector<HTMLButtonElement>('#fv-overlay-close')?.focus();
  }

  private openGalleryLightbox(idx: number, trigger?: HTMLElement): void {
    const item = GALLERY_ITEMS[idx];
    const slot = this.root?.querySelector('#fv-overlay-slot');
    if (!item || !slot) return;

    this.lastFocus = trigger ?? (document.activeElement as HTMLElement | null);
    this.activeGalleryIdx = idx;
    this.activeProjectIdx = null;
    document.body.classList.add('fv-modal-open');

    const total = GALLERY_ITEMS.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;

    slot.innerHTML = `
      <div class="fv-backdrop fv-backdrop--center" id="fv-lb-backdrop" role="dialog" aria-modal="true" aria-labelledby="fv-lb-title">
        <div class="fv-lightbox">
          <div class="fv-lightbox-top">
            <div>
              <span class="fv-plate-num">0${idx + 1} / 0${total} · ${esc(item.year)}</span>
              <h3 id="fv-lb-title" style="font-family:var(--font-display);font-size:1.25rem;font-weight:500;margin-top:0.15rem;">${esc(item.title)}</h3>
            </div>
            <button type="button" class="fv-close-btn" id="fv-overlay-close" aria-label="Close photo">×</button>
          </div>
          <div class="fv-lightbox-stage">
            <img src="${esc(item.imageUrl)}" alt="${esc(item.title)}" />
          </div>
          <div class="fv-lightbox-foot">
            <p class="fv-lightbox-caption">${esc(item.caption)}</p>
            <div style="display:flex;gap:0.5rem;">
              <button type="button" class="fv-pill fv-pill--compact" id="fv-lb-prev">← Prev</button>
              <button type="button" class="fv-pill fv-pill--compact" id="fv-lb-next">Next →</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const backdrop = slot.querySelector('#fv-lb-backdrop');
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) this.closeOverlays();
    });
    slot.querySelector('#fv-overlay-close')?.addEventListener('click', () => this.closeOverlays());
    slot.querySelector('#fv-lb-prev')?.addEventListener('click', () => this.openGalleryLightbox(prevIdx, this.lastFocus ?? undefined));
    slot.querySelector('#fv-lb-next')?.addEventListener('click', () => this.openGalleryLightbox(nextIdx, this.lastFocus ?? undefined));
    slot.querySelector<HTMLButtonElement>('#fv-overlay-close')?.focus();
  }

  private closeOverlays(): void {
    const slot = this.root?.querySelector('#fv-overlay-slot');
    if (slot) slot.innerHTML = '';
    this.activeProjectIdx = null;
    this.activeGalleryIdx = null;
    document.body.classList.remove('fv-modal-open');
    this.lastFocus?.focus?.();
    this.lastFocus = null;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.activeProjectIdx === null && this.activeGalleryIdx === null) return;
    if (e.key === 'Escape') {
      this.closeOverlays();
      return;
    }
    if (this.activeGalleryIdx !== null) {
      const total = GALLERY_ITEMS.length;
      if (e.key === 'ArrowRight') this.openGalleryLightbox((this.activeGalleryIdx + 1) % total);
      if (e.key === 'ArrowLeft') this.openGalleryLightbox((this.activeGalleryIdx - 1 + total) % total);
    } else if (this.activeProjectIdx !== null) {
      const total = PORTFOLIO.projects.length;
      if (e.key === 'ArrowRight') this.openProjectDrawer((this.activeProjectIdx + 1) % total);
      if (e.key === 'ArrowLeft') this.openProjectDrawer((this.activeProjectIdx - 1 + total) % total);
    }
  }

  private attachLiveBehaviors(): void {
    this.detachLiveBehaviors();
    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    window.addEventListener('keydown', this.onKeyDownBound);

    if (this.root) this.observeReveals(this.root);

    if ('IntersectionObserver' in window && this.root) {
      this.sectionObserver = new IntersectionObserver(
        (entries) => {
          const hit = entries.find((en) => en.isIntersecting);
          if (!hit?.target.id) return;
          this.root?.querySelectorAll<HTMLElement>('[data-fv-nav]').forEach((a) => {
            a.classList.toggle('is-active', a.dataset.fvNav === hit.target.id);
          });
        },
        { rootMargin: '-40% 0px -48% 0px', threshold: 0 }
      );
      this.root.querySelectorAll('section[id], footer[id]').forEach((s) => this.sectionObserver?.observe(s));
    }

    this.clockTimer = window.setInterval(() => {
      const clock = this.root?.querySelector('#fv-clock');
      if (clock) clock.textContent = `HYD · ${getHyderabadTime()} IST`;
    }, 30_000);
  }

  private observeReveals(scope: ParentNode): void {
    if (!('IntersectionObserver' in window)) {
      scope.querySelectorAll('.fv-reveal').forEach((el) => el.classList.add('is-in'));
      return;
    }
    this.revealObserver?.disconnect();
    this.revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            this.revealObserver?.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -60px 0px', threshold: 0.05 }
    );
    scope.querySelectorAll('.fv-reveal').forEach((el) => {
      if (!el.classList.contains('is-in')) this.revealObserver?.observe(el);
    });
  }

  private detachLiveBehaviors(): void {
    window.removeEventListener('scroll', this.onScrollBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    if (this.scrollRaf) {
      cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = 0;
    }
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    this.revealObserver?.disconnect();
    this.revealObserver = null;
    this.sectionObserver?.disconnect();
    this.sectionObserver = null;
  }

  private scheduleScrollUpdate(): void {
    if (this.scrollRaf) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = 0;
      this.updateScrollUi();
    });
  }

  private updateScrollUi(): void {
    const bar = this.root?.querySelector<HTMLElement>('#fv-progress-bar');
    const header = this.root?.querySelector<HTMLElement>('#fv-header');
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    if (bar) bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 36);
  }
}
