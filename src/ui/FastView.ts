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

const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/·';

function runScramble(el: HTMLElement, target: string): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  const total = 12;
  const prev = Number(el.dataset.scrambleId || '0');
  if (prev) window.clearInterval(prev);
  const id = window.setInterval(() => {
    frame += 1;
    const settled = Math.floor((frame / total) * target.length);
    let out = '';
    for (let i = 0; i < target.length; i++) {
      const ch = target[i]!;
      if (ch === ' ' || ch === '·' || i < settled) {
        out += ch;
      } else {
        out += SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)]!;
      }
    }
    el.textContent = out;
    if (frame >= total) {
      el.textContent = target;
      window.clearInterval(id);
      delete el.dataset.scrambleId;
    }
  }, 24);
  el.dataset.scrambleId = String(id);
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
 * Synthesized from 30+ Awwwards creative portfolios with guaranteed native scrolling,
 * clip-path hero entrance, velocity-reactive ticker, pulsing architecture diagram,
 * Plates ↔ Index spring preview, WCAG AA case-study drawer & darkroom lightbox.
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;
  private workMode: 'plates' | 'index' = 'plates';
  private activeProjectIdx: number | null = null;
  private activeGalleryIdx: number | null = null;
  private mobileMenuOpen = false;
  private sectionObserver: IntersectionObserver | null = null;
  private clockTimer: number | null = null;
  private tickerRaf = 0;
  private tickerOffset = 0;
  private tickerVelocityBoost = 0;
  private tickerPaused = false;
  private lastScrollY = 0;
  private lastTickMs = 0;
  private floatRaf = 0;
  private floatTargetX = -999;
  private floatTargetY = -999;
  private floatCurX = -999;
  private floatCurY = -999;
  private floatVisible = false;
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
    // Guarantee native document scrolling even when switching from 3D/Explore/Lenis!
    document.documentElement.classList.add('is-fast-2d');
    document.documentElement.classList.remove('lenis-stopped');
    document.body.classList.add('is-fast-2d');
    document.body.style.overflow = '';
    this.root.hidden = false;
    this.attachLiveBehaviors();
    window.scrollTo({ top: 0, behavior: 'auto' });
    this.lastScrollY = 0;
    this.updateScrollUi();
  }

  public hide(): void {
    if (!this.root) return;
    this.closeOverlays();
    this.setMobileMenu(false);
    this.detachLiveBehaviors();
    document.documentElement.classList.remove('is-fast-2d');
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
      { id: 'fv-about', label: 'About', num: '01' },
      { id: 'fv-work', label: 'Work', num: '02' },
      { id: 'fv-lab', label: 'Lab', num: '03' },
      { id: 'fv-archive', label: 'Archive', num: '05' },
      { id: 'fv-contact', label: 'Contact', num: '06' },
    ];

    const socialLinks = owner.socials
      .map(
        (s) =>
          `<a class="fv-footer-link" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="fast-view" data-lenis-prevent>
        <a class="fv-skip-link" href="#fv-work">Skip to selected work</a>

        <div class="fv-progress-track" aria-hidden="true">
          <div class="fv-progress-bar" id="fv-progress-bar"></div>
        </div>

        <header class="fv-header" id="fv-header">
          <div class="fv-shell fv-header-inner">
            <div class="fv-brand-group">
              <a class="fv-wordmark" href="#fv-top">
                <span class="fv-beacon" aria-hidden="true"></span>
                <span>${esc(owner.name)}</span>
              </a>
              <span class="fv-clock" id="fv-clock">HYD · ${esc(getHyderabadTime())} IST</span>
            </div>

            <nav class="fv-nav" aria-label="Primary navigation">
              ${navLinks
                .map(
                  (l) =>
                    `<a class="fv-nav-link" data-fv-nav="${l.id}" data-fv-scramble="${esc(l.label)}" href="#${l.id}">${esc(l.label)}</a>`
                )
                .join('')}
            </nav>

            <div class="fv-header-right">
              ${owner.resumeUrl ? `<a class="fv-nav-ext" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume ↗</a>` : ''}
              <button type="button" class="fv-btn fv-btn--solid fv-btn--sm" id="fv-enter-3d">
                Enter 3D ↗
              </button>
              <button type="button" class="fv-menu-toggle" id="fv-menu-toggle" aria-expanded="false" aria-controls="fv-mobile-drawer">
                Menu
              </button>
            </div>
          </div>
        </header>

        <div class="fv-mobile-drawer" id="fv-mobile-drawer" hidden>
          <nav class="fv-mobile-nav-list" aria-label="Mobile navigation">
            ${navLinks
              .map(
                (l) => `<a href="#${l.id}" data-fv-mobile-link>${esc(l.label)}<span>${esc(l.num)}</span></a>`
              )
              .join('')}
          </nav>
          <div style="display:flex;flex-direction:column;gap:0.75rem;">
            ${owner.resumeUrl ? `<a class="fv-btn" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Open Resume PDF ↗</a>` : ''}
            <button type="button" class="fv-btn fv-btn--amber" id="fv-mobile-enter-3d">Launch 3D Cabin ↗</button>
          </div>
        </div>

        <main id="fv-top">
          <!-- ── Screen 1: Full-Viewport Editorial Hero ── -->
          <section class="fv-hero" aria-label="Introduction">
            <div class="fv-shell fv-hero-shell">
              <div class="fv-hero-toprule">
                <span><strong>Fast 2D Edition</strong> · Zero 3D Assets Loaded</span>
                <span>${esc(owner.location)}</span>
              </div>

              <h1 class="fv-hero-headline">
                <span class="fv-clip-line"><span style="--fv-d:0ms;">${esc(hero.headlinePrefix)}</span></span>
                <span class="fv-clip-line"><span style="--fv-d:110ms;" class="fv-accent-word">${esc(hero.headlineItalic)}</span></span>
              </h1>

              <div class="fv-hero-bar">
                <p class="fv-hero-lead">${esc(hero.subline)}</p>
                <div class="fv-hero-actions">
                  <a class="fv-btn fv-btn--solid" href="#fv-work">Explore Work ↓</a>
                  <button type="button" class="fv-btn" id="fv-hero-enter-3d">Launch 3D Cabin ↗</button>
                </div>
              </div>

              <figure class="fv-hero-stage" id="fv-hero-stage">
                <img
                  src="/poster-approach.webp"
                  alt="Moonlit cedar log cabin clearing with warm amber windows and campfire"
                  fetchpriority="high"
                  decoding="async"
                />
                <figcaption class="fv-hero-stage-scrim">
                  <div class="fv-stage-meta">
                    <span class="fv-stage-title">Interactive 3D Timber Cabin</span>
                    <span class="fv-stage-sub">WebGL2 · Blender Cycles GI · Spatial Audio</span>
                  </div>
                  <button type="button" class="fv-btn fv-btn--amber fv-btn--sm" id="fv-stage-enter-3d">
                    Enter 3D ↗
                  </button>
                </figcaption>
              </figure>

              <div class="fv-hero-facts">
                <div>
                  <span class="fv-fact-k">Role</span>
                  <span class="fv-fact-v">${esc(owner.role)}</span>
                </div>
                <div>
                  <span class="fv-fact-k">Education</span>
                  <span class="fv-fact-v">B.Tech CSE · GCET Hyderabad</span>
                </div>
                <div>
                  <span class="fv-fact-k">Stack</span>
                  <span class="fv-fact-v">TypeScript · Three.js · Supabase · Groq</span>
                </div>
                <div>
                  <span class="fv-fact-k">Availability</span>
                  <span class="fv-fact-v">${esc(owner.availability)}</span>
                </div>
              </div>
            </div>
          </section>

          <!-- ── Velocity-Reactive Ticker ── -->
          <div class="fv-marquee" id="fv-marquee" aria-label="Technical stack marquee">
            <div class="fv-marquee-rail" id="fv-marquee-rail">
              <div>${marqueeHalf}</div>
              <div aria-hidden="true">${marqueeHalf}</div>
            </div>
          </div>

          <!-- ── 01 / Approach ── -->
          <section class="fv-section" id="fv-about">
            <div class="fv-shell">
              <div class="fv-split-12">
                <div class="fv-col-4">
                  <span class="fv-eyebrow">(01) — Approach</span>
                  <p class="fv-section-sub">${esc(owner.school)}</p>
                </div>
                <div class="fv-col-8">
                  <h2 class="fv-manifesto">${esc(about.heading)}</h2>
                  <div class="fv-two-col-copy">
                    ${about.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
                  </div>
                  <div class="fv-kv-grid">
                    ${about.highlights
                      .map(
                        (h) => `
                        <div class="fv-kv-cell">
                          <span class="fv-fact-k">${esc(h.label)}</span>
                          <span class="fv-fact-v" style="margin-top:0.32rem;">${esc(h.value)}</span>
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
              <div class="fv-section-head">
                <div>
                  <span class="fv-eyebrow">(02) — Shipped Builds</span>
                  <h2 class="fv-h2" style="margin-top:0.45rem;">Selected Work<span class="fv-h2-count">0${projects.length}</span></h2>
                </div>
                <div class="fv-mode-switch" role="group" aria-label="Project view layout">
                  <button type="button" class="fv-mode-btn is-active" data-fv-view="plates" aria-pressed="true">Plates</button>
                  <button type="button" class="fv-mode-btn" data-fv-view="index" aria-pressed="false">Index</button>
                </div>
              </div>

              <div id="fv-work-container">${this.renderWork(projects)}</div>
            </div>
          </section>

          <!-- ── 03 / Lab & Experiments ── -->
          <section class="fv-section" id="fv-lab">
            <div class="fv-shell">
              <div class="fv-section-head">
                <div>
                  <span class="fv-eyebrow">(03) — Lab &amp; Field Notes</span>
                  <h2 class="fv-h2" style="margin-top:0.45rem;">Experiments<span class="fv-h2-count">0${bonusEntries.length}</span></h2>
                </div>
                <p class="fv-section-sub">Fast prototypes exploring weighted ranking UX and local-LLM generative UI pipelines.</p>
              </div>

              <div class="fv-lab-grid">
                ${bonusEntries
                  .map((b) => {
                    const visual = b.imageUrl
                      ? `<div class="fv-lab-media"><img src="${esc(b.imageUrl)}" alt="${esc(b.imageAlt ?? b.title)}" loading="lazy" decoding="async" /></div>`
                      : `<div class="fv-diagram-stage" aria-hidden="true">
                          <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:0.61rem;letter-spacing:0.12em;color:var(--fv-accent);">
                            <span>PIPELINE // LOCAL-LLM UI</span>
                            <span>OLLAMA · MCP</span>
                          </div>
                          <svg class="fv-diagram-svg" viewBox="0 0 420 124" fill="none">
                            <line x1="88" y1="62" x2="152" y2="62" stroke="rgba(242,239,233,0.22)" stroke-width="1.5" />
                            <line x1="258" y1="62" x2="314" y2="28" stroke="rgba(242,239,233,0.22)" stroke-width="1.5" />
                            <line x1="258" y1="62" x2="314" y2="62" stroke="rgba(242,239,233,0.22)" stroke-width="1.5" />
                            <line x1="258" y1="62" x2="314" y2="96" stroke="rgba(242,239,233,0.22)" stroke-width="1.5" />
                            <line class="fv-diagram-pulse" x1="88" y1="62" x2="152" y2="62" stroke="#f3a664" stroke-width="1.8" />
                            <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="28" stroke="#f3a664" stroke-width="1.6" />
                            <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="62" stroke="#f3a664" stroke-width="1.6" />
                            <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="96" stroke="#f3a664" stroke-width="1.6" />
                            <rect x="8" y="42" width="80" height="40" rx="4" fill="#101319" stroke="rgba(242,239,233,0.28)" />
                            <text x="48" y="66" text-anchor="middle" fill="#f2efe9" font-family="Geist Mono, monospace" font-size="10">PROMPT</text>
                            <rect x="152" y="34" width="106" height="56" rx="4" fill="#141820" stroke="#f3a664" stroke-width="1.4" />
                            <text x="205" y="59" text-anchor="middle" fill="#f3a664" font-family="Geist Mono, monospace" font-size="10">GEMMA 3 4B</text>
                            <text x="205" y="75" text-anchor="middle" fill="rgba(242,239,233,0.6)" font-family="Geist Mono, monospace" font-size="9">OLLAMA LOCAL</text>
                            <rect x="314" y="14" width="98" height="28" rx="4" fill="#101319" stroke="rgba(242,239,233,0.24)" />
                            <text x="363" y="32" text-anchor="middle" fill="#f2efe9" font-family="Geist Mono, monospace" font-size="9.5">COPILOTKIT</text>
                            <rect x="314" y="48" width="98" height="28" rx="4" fill="#101319" stroke="rgba(242,239,233,0.24)" />
                            <text x="363" y="66" text-anchor="middle" fill="#f2efe9" font-family="Geist Mono, monospace" font-size="9.5">MCP BRIDGE</text>
                            <rect x="314" y="82" width="98" height="28" rx="4" fill="#101319" stroke="rgba(242,239,233,0.24)" />
                            <text x="363" y="100" text-anchor="middle" fill="#f2efe9" font-family="Geist Mono, monospace" font-size="9.5">UI SURFACE</text>
                          </svg>
                          <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:0.6rem;letter-spacing:0.12em;color:var(--fv-ink-3);">
                            <span>REACT · VITE · EXPRESS</span>
                            <span>${esc(b.date)}</span>
                          </div>
                        </div>`;
                    return `
                    <article class="fv-lab-card">
                      ${visual}
                      <div class="fv-lab-body">
                        <span class="fv-eyebrow">${esc(b.tag)} · ${esc(b.date)}</span>
                        <h3 class="fv-lab-title">${esc(b.title)}</h3>
                        <p class="fv-lab-text">${esc(b.body)}</p>
                        <div class="fv-lab-actions">
                          ${b.liveUrl ? `<a class="fv-btn fv-btn--solid fv-btn--sm" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">Open Live App ↗</a>` : ''}
                          ${b.repoUrl ? `<a class="fv-btn fv-btn--sm" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">View GitHub ↗</a>` : ''}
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
              <div class="fv-section-head">
                <div>
                  <span class="fv-eyebrow">(04) — Craft &amp; Systems</span>
                  <h2 class="fv-h2" style="margin-top:0.45rem;">Capabilities</h2>
                </div>
                <p class="fv-section-sub">Product scoping, data contracts, AI steering, visual QA, and deployment polish.</p>
              </div>

              <div class="fv-cap-list">
                ${capabilities
                  .map(
                    (c) => `
                    <article class="fv-cap-row">
                      <span class="fv-eyebrow">${esc(c.index)}</span>
                      <h3 class="fv-cap-title">${esc(c.title)}</h3>
                      <p class="fv-cap-desc">${esc(c.description)}</p>
                      <div class="fv-tags">${c.tools.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                    </article>`
                  )
                  .join('')}
              </div>

              <div class="fv-process-strip">
                ${process
                  .map(
                    (s) => `
                    <div class="fv-process-col">
                      <span class="fv-eyebrow">${esc(s.phase)}</span>
                      <h3 class="fv-process-title">${esc(s.title)}</h3>
                      <p class="fv-process-desc">${esc(s.detail)}</p>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>
          </section>

          <!-- ── 05 / Unfiltered Archive ── -->
          <section class="fv-section" id="fv-archive">
            <div class="fv-shell">
              <div class="fv-section-head">
                <div>
                  <span class="fv-eyebrow">(05) — Unfiltered Archive</span>
                  <h2 class="fv-h2" style="margin-top:0.45rem;">Field Moments<span class="fv-h2-count">0${GALLERY_ITEMS.length}</span></h2>
                </div>
                <p class="fv-section-sub">Hackathon frames &amp; team milestones — select any plate to inspect full resolution.</p>
              </div>

              <div class="fv-archive-grid">
                ${GALLERY_ITEMS.map((g, idx) => {
                  const isWide = !g.portrait;
                  return `
                    <button
                      type="button"
                      class="fv-archive-btn ${isWide ? 'fv-archive-btn--wide' : ''}"
                      data-fv-gallery="${idx}"
                      aria-label="Inspect ${esc(g.title)}"
                    >
                      <img src="${esc(g.imageUrl)}" alt="${esc(g.title)}" loading="lazy" decoding="async" />
                      <span class="fv-archive-hover-label">
                        <span style="font-family:var(--font-display);font-size:1.05rem;font-weight:500;">${esc(g.shortTitle)}</span>
                        <span style="font-family:var(--font-mono);font-size:0.62rem;letter-spacing:0.1em;color:var(--fv-accent);">${esc(g.year)} ↗</span>
                      </span>
                    </button>`;
                }).join('')}
              </div>
            </div>
          </section>
        </main>

        <!-- ── 06 / Monumental Contact & Footer ── -->
        <footer class="fv-contact" id="fv-contact">
          <div class="fv-shell">
            <span class="fv-eyebrow">(06) — Contact · ${esc(owner.availability)}</span>
            <h2 class="fv-contact-display">
              ${esc(contact.headlinePrefix)} <span class="fv-accent-word">${esc(contact.headlineItalic)}</span>
            </h2>
            <p class="fv-contact-note">${esc(contact.note)}</p>

            <button type="button" class="fv-email-row" id="fv-copy-email" aria-label="Copy email address ${esc(owner.email)}">
              <span class="fv-email-text">${esc(owner.email)}</span>
              <span class="fv-btn fv-btn--amber fv-btn--sm" id="fv-copy-pill">Copy email</span>
            </button>

            <div class="fv-footer-cols">
              <div>
                <div class="fv-footer-head">Connect</div>
                <div class="fv-footer-list">${socialLinks}</div>
              </div>
              <div>
                <div class="fv-footer-head">Location</div>
                <div class="fv-footer-list">
                  <span class="fv-footer-link" style="color:var(--fv-ink);">${esc(owner.location)}</span>
                  <span class="fv-footer-link">GCET Hyderabad · CSE</span>
                </div>
              </div>
              <div>
                <div class="fv-footer-head">Interactive Edition</div>
                <p class="fv-section-sub" style="margin-bottom:0.95rem;">Step inside the moonlit cedar log cabin in real-time WebGL2 with spatial ambience.</p>
                <button type="button" class="fv-btn fv-btn--solid" id="fv-footer-enter-3d">
                  Launch 3D Cabin ↗
                </button>
              </div>
            </div>

            <div class="fv-footer-bottom">
              <span>© ${new Date().getFullYear()} ${esc(owner.name)} · Timber &amp; Code</span>
              <span>Personal archive photographs are non-commercial display only</span>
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
  }

  private renderWork(projects: ProjectItem[]): string {
    if (this.workMode === 'index') {
      return `
        <div class="fv-index-table">
          ${projects
            .map(
              (p, idx) => `
              <button
                type="button"
                class="fv-index-row"
                data-fv-project="${idx}"
                data-fv-preview="${esc(p.plateImage)}"
              >
                <span class="fv-index-num">${esc(p.index)}</span>
                <span class="fv-index-title">${esc(p.title)}</span>
                <span class="fv-index-meta">${esc(p.category)}</span>
                <span class="fv-index-meta">${esc(p.year)}</span>
                <span class="fv-index-metric">${esc(p.metrics[0]?.value ?? '')}</span>
                <span class="fv-index-arrow" aria-hidden="true">↗</span>
              </button>`
            )
            .join('')}
        </div>`;
    }

    return `
      <div class="fv-plates">
        ${projects
          .map(
            (p, idx) => `
            <article class="fv-plate ${idx % 2 === 1 ? 'fv-plate--flip' : ''}">
              <div class="fv-plate-media">
                <button type="button" class="fv-plate-frame" data-fv-project="${idx}" aria-label="Open ${esc(p.title)} case study">
                  <img src="${esc(p.plateImage)}" alt="${esc(p.plateAlt)}" loading="lazy" decoding="async" />
                </button>
              </div>
              <div class="fv-plate-info">
                <span class="fv-eyebrow">${esc(p.index)} · ${esc(p.category)} · ${esc(p.year)}</span>
                <button type="button" class="fv-plate-title" data-fv-project="${idx}">${esc(p.title)}</button>
                <p class="fv-plate-sub">${esc(p.subtitle)}</p>
                <p class="fv-plate-desc">${esc(p.summary)}</p>
                <div class="fv-tags">${p.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                <div class="fv-metrics">
                  ${p.metrics
                    .map(
                      (m) => `<div><span class="fv-metric-k">${esc(m.label)}</span><span class="fv-metric-v">${esc(m.value)}</span></div>`
                    )
                    .join('')}
                </div>
                <div class="fv-plate-actions">
                  <button type="button" class="fv-btn fv-btn--solid fv-btn--sm" data-fv-project="${idx}">Read Case Study</button>
                  ${p.links.live ? `<a class="fv-btn fv-btn--sm" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">Open Live ↗</a>` : ''}
                  ${p.links.source ? `<a class="fv-btn fv-btn--sm" href="${esc(p.links.source)}" target="_blank" rel="noreferrer">GitHub ↗</a>` : ''}
                </div>
              </div>
            </article>`
          )
          .join('')}
      </div>`;
  }

  private setMobileMenu(open: boolean): void {
    this.mobileMenuOpen = open;
    const drawer = this.root?.querySelector<HTMLElement>('#fv-mobile-drawer');
    const btn = this.root?.querySelector<HTMLButtonElement>('#fv-menu-toggle');
    if (drawer) drawer.hidden = !open;
    if (btn) {
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Close' : 'Menu';
    }
    document.documentElement.classList.toggle('fv-modal-open', open || this.activeProjectIdx !== null || this.activeGalleryIdx !== null);
    document.body.classList.toggle('fv-modal-open', open || this.activeProjectIdx !== null || this.activeGalleryIdx !== null);
  }

  private bindStaticEvents(): void {
    if (!this.root) return;
    for (const id of ['#fv-enter-3d', '#fv-hero-enter-3d', '#fv-stage-enter-3d', '#fv-footer-enter-3d', '#fv-mobile-enter-3d']) {
      this.root.querySelector(id)?.addEventListener('click', () => this.cb.onEnter3D());
    }

    this.root.querySelector('#fv-menu-toggle')?.addEventListener('click', () => {
      this.setMobileMenu(!this.mobileMenuOpen);
    });
    this.root.querySelectorAll('[data-fv-mobile-link]').forEach((a) => {
      a.addEventListener('click', () => this.setMobileMenu(false));
    });

    this.root.querySelectorAll<HTMLElement>('[data-fv-scramble]').forEach((link) => {
      const orig = link.dataset.fvScramble ?? '';
      link.addEventListener('mouseenter', () => runScramble(link, orig));
    });

    const marquee = this.root.querySelector('#fv-marquee');
    marquee?.addEventListener('mouseenter', () => {
      this.tickerPaused = true;
    });
    marquee?.addEventListener('mouseleave', () => {
      this.tickerPaused = false;
    });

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
        if (container) {
          container.innerHTML = this.renderWork(PORTFOLIO.projects);
          this.hideFloatPreview();
          this.bindWorkEvents();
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
    const container = this.root?.querySelector('#fv-work-container');
    const previewEl = this.root?.querySelector<HTMLElement>('#fv-float-preview');
    const previewImg = this.root?.querySelector<HTMLImageElement>('#fv-float-img');
    if (!container) return;

    container.querySelectorAll<HTMLElement>('[data-fv-project]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.fvProject);
        if (Number.isFinite(idx)) this.openProjectDrawer(idx, el);
      });
    });

    if (!previewEl || !previewImg || this.workMode !== 'index') return;

    container.querySelectorAll<HTMLElement>('[data-fv-preview]').forEach((row) => {
      row.addEventListener('mouseenter', (ev) => {
        const src = row.dataset.fvPreview ?? '';
        if (src && previewImg.getAttribute('src') !== src) previewImg.src = src;
        this.floatTargetX = Math.min(window.innerWidth - 340, ev.clientX + 36);
        this.floatTargetY = Math.max(84, Math.min(window.innerHeight - 216, ev.clientY - 102));
        if (!this.floatVisible) {
          this.floatCurX = this.floatTargetX;
          this.floatCurY = this.floatTargetY;
        }
        this.floatVisible = true;
        previewEl.classList.add('is-visible');
        this.startFloatLoop();
      });
      row.addEventListener('mousemove', (ev) => {
        this.floatTargetX = Math.min(window.innerWidth - 340, ev.clientX + 36);
        this.floatTargetY = Math.max(84, Math.min(window.innerHeight - 216, ev.clientY - 102));
      });
      row.addEventListener('mouseleave', () => this.hideFloatPreview());
    });
  }

  private startFloatLoop(): void {
    if (this.floatRaf) return;
    const previewEl = this.root?.querySelector<HTMLElement>('#fv-float-preview');
    if (!previewEl) return;
    const step = () => {
      this.floatCurX += (this.floatTargetX - this.floatCurX) * 0.16;
      this.floatCurY += (this.floatTargetY - this.floatCurY) * 0.16;
      previewEl.style.transform = `translate3d(${this.floatCurX.toFixed(1)}px, ${this.floatCurY.toFixed(1)}px, 0) scale(${this.floatVisible ? 1 : 0.94})`;
      if (this.floatVisible || Math.hypot(this.floatTargetX - this.floatCurX, this.floatTargetY - this.floatCurY) > 0.5) {
        this.floatRaf = requestAnimationFrame(step);
      } else {
        this.floatRaf = 0;
      }
    };
    this.floatRaf = requestAnimationFrame(step);
  }

  private hideFloatPreview(): void {
    this.floatVisible = false;
    this.root?.querySelector('#fv-float-preview')?.classList.remove('is-visible');
    if (this.floatRaf) {
      cancelAnimationFrame(this.floatRaf);
      this.floatRaf = 0;
    }
  }

  private openProjectDrawer(idx: number, trigger?: HTMLElement): void {
    const project = PORTFOLIO.projects[idx];
    const slot = this.root?.querySelector('#fv-overlay-slot');
    const total = PORTFOLIO.projects.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;
    const prev = PORTFOLIO.projects[prevIdx];
    const next = PORTFOLIO.projects[nextIdx];
    if (!project || !prev || !next || !slot) return;

    this.lastFocus = trigger ?? (document.activeElement as HTMLElement | null);
    this.activeProjectIdx = idx;
    this.activeGalleryIdx = null;
    this.hideFloatPreview();
    document.documentElement.classList.add('fv-modal-open');
    document.body.classList.add('fv-modal-open');

    slot.innerHTML = `
      <div class="fv-backdrop" id="fv-drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="fv-drawer-heading" data-lenis-prevent>
        <div class="fv-drawer" role="document" data-lenis-prevent>
          <div class="fv-drawer-head">
            <span class="fv-eyebrow">${esc(project.index)} / 0${total} · ${esc(project.category)}</span>
            <button type="button" class="fv-close-btn" id="fv-overlay-close" aria-label="Close case study">×</button>
          </div>
          <div class="fv-drawer-body">
            <div>
              <h2 class="fv-drawer-title" id="fv-drawer-heading">${esc(project.title)}</h2>
              <p class="fv-fact-k" style="margin-top:0.55rem;">${esc(project.role)} · ${esc(project.year)}</p>
            </div>
            <img class="fv-drawer-hero" src="${esc(project.plateImage)}" alt="${esc(project.plateAlt)}" />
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
            <div>
              <div class="fv-eyebrow">01 / Problem</div>
              <p class="fv-drawer-copy">${esc(project.problem)}</p>
            </div>
            <div>
              <div class="fv-eyebrow">02 / Architecture</div>
              <p class="fv-drawer-copy">${esc(project.architecture)}</p>
              <div class="fv-tags" style="margin-top:0.85rem;">${project.stack.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
            </div>
            <div>
              <div class="fv-eyebrow">03 / ${esc(project.optimization.heading)}</div>
              <p class="fv-drawer-copy">${esc(project.optimization.note)}</p>
              <pre class="fv-code"><code>${esc(project.optimization.snippet)}</code></pre>
            </div>
            <div>
              <div class="fv-eyebrow">04 / Tradeoffs</div>
              <p class="fv-drawer-copy">${esc(project.tradeoffs)}</p>
            </div>
            ${
              project.gallery?.length
                ? `<div>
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
    document.documentElement.classList.add('fv-modal-open');
    document.body.classList.add('fv-modal-open');

    const total = GALLERY_ITEMS.length;
    const prevIdx = (idx - 1 + total) % total;
    const nextIdx = (idx + 1) % total;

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
          <div class="fv-lightbox-stage">
            <img src="${esc(item.imageUrl)}" alt="${esc(item.title)}" />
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
    document.documentElement.classList.remove('fv-modal-open');
    document.body.classList.remove('fv-modal-open');
    this.lastFocus?.focus?.();
    this.lastFocus = null;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.mobileMenuOpen) {
      this.setMobileMenu(false);
      return;
    }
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

    // Velocity-reactive marquee ticker (compositor transform only; paused on hover / reduced motion)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.lastTickMs = performance.now();
      const rail = this.root?.querySelector<HTMLElement>('#fv-marquee-rail');
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - this.lastTickMs) / 1000);
        this.lastTickMs = now;
        this.tickerVelocityBoost *= Math.pow(0.05, dt);
        if (rail && !this.tickerPaused) {
          const halfW = rail.scrollWidth * 0.5;
          if (halfW > 0) {
            this.tickerOffset = (this.tickerOffset + (36 + this.tickerVelocityBoost) * dt) % halfW;
            rail.style.transform = `translate3d(${-this.tickerOffset.toFixed(2)}px, 0, 0)`;
          }
        }
        this.tickerRaf = requestAnimationFrame(tick);
      };
      this.tickerRaf = requestAnimationFrame(tick);
    }

    this.clockTimer = window.setInterval(() => {
      const clock = this.root?.querySelector('#fv-clock');
      if (clock) clock.textContent = `HYD · ${getHyderabadTime()} IST`;
    }, 30_000);
  }

  private detachLiveBehaviors(): void {
    window.removeEventListener('scroll', this.onScrollBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.hideFloatPreview();
    if (this.scrollRaf) {
      cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = 0;
    }
    if (this.tickerRaf) {
      cancelAnimationFrame(this.tickerRaf);
      this.tickerRaf = 0;
    }
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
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
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const dy = Math.abs(y - this.lastScrollY);
    this.lastScrollY = y;
    this.tickerVelocityBoost = Math.min(260, this.tickerVelocityBoost + dy * 1.45);

    const bar = this.root?.querySelector<HTMLElement>('#fv-progress-bar');
    const header = this.root?.querySelector<HTMLElement>('#fv-header');
    const stage = this.root?.querySelector<HTMLElement>('#fv-hero-stage');

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, y / maxScroll));
    if (bar && !CSS.supports('animation-timeline', 'scroll()')) {
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (header) header.classList.toggle('is-scrolled', y > 36);
    if (stage && y < window.innerHeight * 1.2) {
      const heroProg = Math.max(0, Math.min(1, y / Math.max(1, window.innerHeight)));
      stage.style.setProperty('--fv-hero-zoom', heroProg.toFixed(4));
      stage.style.setProperty('--fv-hero-shift', heroProg.toFixed(4));
    }
  }
}
