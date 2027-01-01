import '../styles/fastView.css';
import { BLOG_ENTRIES } from '../config/blog.ts';
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO, type ProjectItem } from '../config/portfolio.ts';
import { FastViewMotion, runViewTransition, splitWordsMarkup } from './fastViewMotion.ts';
import { FastViewOverlays } from './fastViewOverlays.ts';
import { ShaderHero, type HeroThemeMode } from './fastViewShaderHero.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function rollBtnLabel(label: string): string {
  return `<span class="fv-roll"><span>${esc(label)}</span><span aria-hidden="true">${esc(label)}</span></span>`;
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

const FORMA_NODES: Record<string, { title: string; detail: string }> = {
  prompt: { title: 'USER PROMPT', detail: 'Natural language intent passed to local runtime without cloud API keys.' },
  gemma: { title: 'GEMMA 3 4B · OLLAMA', detail: 'On-device 4B model running locally with strict JSON schema guidance.' },
  copilot: { title: 'COPILOTKIT', detail: 'Maps structured tool calls directly into typed React UI components.' },
  mcp: { title: 'MCP BRIDGE', detail: 'Standardized tool contract keeping model I/O predictable and auditable.' },
  ui: { title: 'UI SURFACE', detail: 'Interactive controls rendered dynamically with zero unvalidated markup.' },
};

const CAP_PROOFS = [
  'Applied across MySQL relational modeling, 10-table AgriFlow mandi schema, and C/Java algorithmic foundations.',
  'Shipped end-to-end across VaaniLedger (Groq/LLaMA + Zod + Supabase), Preroll (6 structured formats), Velora, and AgriFlow (Twilio WA/SMS/Voice).',
  'Verified live via Chrome DevTools, frame-time budgets, 2x Retina visual screenshot QA, and zero-console-error builds.',
];

/**
 * Standalone Flagship Fast 2D Portfolio (< 300 ms paint, 0 KB Three.js / GLB / GSAP).
 * Delegates physics & scroll choreography to fastViewMotion.ts and drawers to fastViewOverlays.ts.
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;
  private workMode: 'plates' | 'index' = 'plates';
  private theme: HeroThemeMode = 'dark';
  private mobileMenuOpen = false;
  private clockTimer: number | null = null;
  private motion: FastViewMotion | null = null;
  private overlays: FastViewOverlays | null = null;
  private centerpiece: ShaderHero | null = null;
  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);

  constructor(private readonly cb: FastViewCallbacks) {
    this.root = document.getElementById('fast-view-root');
    const init = document.documentElement.dataset.fvTheme;
    this.theme = init === 'light' ? 'light' : 'dark';
  }

  private setTheme(next: HeroThemeMode): void {
    this.theme = next;
    document.documentElement.dataset.fvTheme = next;
    try {
      localStorage.setItem('fv_theme', next);
    } catch {
      /* storage unavailable */
    }
    this.centerpiece?.setTheme(next);
    this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-theme-toggle]').forEach((btn) => {
      const isLight = next === 'light';
      btn.setAttribute('aria-pressed', String(isLight));
      btn.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
      const label = btn.querySelector('.fv-theme-label');
      if (label) label.textContent = isLight ? 'Dark' : 'Light';
    });
  }

  public show(): void {
    if (!this.root) return;
    if (!this.mounted) {
      this.render();
      this.mounted = true;
    }
    document.documentElement.classList.add('is-fast-2d');
    document.documentElement.classList.remove('lenis-stopped');
    document.body.classList.add('is-fast-2d');
    document.body.style.overflow = '';
    this.root.hidden = false;
    window.addEventListener('keydown', this.onKeyDownBound);
    this.motion?.attach();
    this.motion?.syncModePill(this.workMode);
    this.centerpiece?.start();
    this.clockTimer = window.setInterval(() => {
      const clock = this.root?.querySelector('#fv-clock');
      if (clock) clock.textContent = `HYD · ${getHyderabadTime()} IST`;
    }, 30_000);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  public hide(): void {
    if (!this.root) return;
    this.overlays?.close();
    this.setMobileMenu(false);
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.motion?.detach();
    this.centerpiece?.destroy();
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    document.documentElement.classList.remove('is-fast-2d');
    document.body.classList.remove('is-fast-2d');
    this.root.hidden = true;
  }

  private render(): void {
    if (!this.root) return;
    const { owner, hero, about, projects, capabilities, process, contact } = PORTFOLIO;
    const bonusEntries = BLOG_ENTRIES.filter((b) => b.tag === 'AniSpin' || b.tag === 'Forma');
    const marqueeHalf = TICKER_ITEMS.map((item) => `<span class="fv-marquee-item">${esc(item)}</span>`).join('');

    const navLinks = [
      { id: 'fv-about', label: 'About', num: '01' },
      { id: 'fv-work', label: 'Work', num: '02' },
      { id: 'fv-lab', label: 'Lab', num: '03' },
      { id: 'fv-archive', label: 'Archive', num: '05' },
      { id: 'fv-contact', label: 'Contact', num: '06' },
    ];

    const socialLinks = owner.socials
      .map((s) => `<a class="fv-footer-link" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`)
      .join('');

    const floatSlides = projects
      .map((p) => `<img src="${esc(p.plateImage)}" alt="" loading="lazy" decoding="async" />`)
      .join('');

    this.root.innerHTML = `
      <div class="fast-view" data-lenis-prevent>
        <a class="fv-skip-link" href="#fv-work">Skip to selected work</a>
        <div class="fv-boot-sweep" aria-hidden="true"></div>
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
              <span class="fv-nav-indicator" id="fv-nav-indicator" aria-hidden="true"></span>
            </nav>

            <div class="fv-header-right">
              ${owner.resumeUrl ? `<a class="fv-nav-ext" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume ↗</a>` : ''}
              <button
                type="button"
                class="fv-theme-toggle"
                data-fv-theme-toggle
                aria-pressed="${this.theme === 'light' ? 'true' : 'false'}"
                aria-label="${this.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}"
              >
                <span class="fv-theme-dot" aria-hidden="true"></span>
                <span class="fv-theme-label">${this.theme === 'light' ? 'Dark' : 'Light'}</span>
              </button>
              <button type="button" class="fv-btn fv-btn--solid fv-btn--sm fv-magnetic" data-fv-enter3d data-fv-cursor="3D WORLD ↗">
                ${rollBtnLabel('Enter 3D ↗')}
              </button>
              <button type="button" class="fv-menu-toggle" id="fv-menu-toggle" aria-expanded="false" aria-controls="fv-mobile-drawer">
                Menu
              </button>
            </div>
          </div>
        </header>

        <div class="fv-mobile-drawer" id="fv-mobile-drawer" hidden>
          <nav class="fv-mobile-nav-list" aria-label="Mobile navigation">
            ${navLinks.map((l) => `<a href="#${l.id}" data-fv-mobile-link>${esc(l.label)}<span>${esc(l.num)}</span></a>`).join('')}
          </nav>
          <div style="display:flex;flex-direction:column;gap:0.75rem;">
            <button
              type="button"
              class="fv-btn"
              data-fv-theme-toggle
              aria-pressed="${this.theme === 'light' ? 'true' : 'false'}"
              aria-label="${this.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}"
            >
              <span class="fv-theme-label">${this.theme === 'light' ? 'Switch to Dark' : 'Switch to Light'}</span>
            </button>
            ${owner.resumeUrl ? `<a class="fv-btn" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Open Resume PDF ↗</a>` : ''}
            <button type="button" class="fv-btn fv-btn--amber" data-fv-enter3d>Launch 3D Cabin ↗</button>
          </div>
        </div>

        <div class="fv-stage-wrap">
          <main id="fv-top">
            <section class="fv-hero fv-hero--open" id="fv-hero-stage" aria-label="Introduction">
              <canvas class="fv-hero-canvas" id="fv-hero-canvas" aria-hidden="true"></canvas>
              <div class="fv-hero-ambient" aria-hidden="true"></div>

              <div class="fv-shell fv-hero-overlay">
                <div class="fv-hero-toprule">
                  <span><strong>Timber &amp; Code</strong> · ${esc(owner.location)}</span>
                  <span class="fv-hero-whisper">Move to swirl</span>
                </div>

                <div class="fv-hero-bottom">
                  <div class="fv-hero-copy">
                    <h1 class="fv-hero-headline fv-hero-headline--calm">
                      <span class="fv-clip-line"><span style="--fv-d:0ms;">${esc(hero.headlinePrefix)}</span></span>
                      <span class="fv-clip-line"><span style="--fv-d:90ms;" class="fv-accent-word">${esc(hero.headlineItalic)}</span></span>
                    </h1>
                    <p class="fv-hero-lead fv-hero-lead--calm">${esc(hero.subline)}</p>
                  </div>

                  <div class="fv-hero-actions fv-hero-actions--calm">
                    <a class="fv-btn fv-btn--solid fv-magnetic" href="#fv-work">${rollBtnLabel('Explore Work ↓')}</a>
                    <button type="button" class="fv-btn fv-magnetic" data-fv-enter3d data-fv-cursor="ENTER 3D ↗">${rollBtnLabel('Enter 3D Cabin ↗')}</button>
                  </div>
                </div>
              </div>
            </section>

            <div class="fv-facts-band">
              <div class="fv-shell">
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
            </div>

            <div class="fv-marquee" id="fv-marquee" aria-label="Technical stack marquee">
              <div class="fv-marquee-rail" id="fv-marquee-rail">
                <div>${marqueeHalf}</div>
                <div aria-hidden="true">${marqueeHalf}</div>
              </div>
            </div>

            <section class="fv-section" id="fv-about">
              <div class="fv-shell">
                <div class="fv-split-12">
                  <div class="fv-col-4">
                    <span class="fv-eyebrow">(01) — Approach</span>
                    <p class="fv-section-sub">${esc(owner.school)}</p>
                  </div>
                  <div class="fv-col-8">
                    <h2 class="fv-manifesto" id="fv-manifesto">${splitWordsMarkup(about.heading, esc)}</h2>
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

            <section class="fv-section" id="fv-work">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">(02) — Shipped Builds</span>
                    <h2 class="fv-h2" style="margin-top:0.45rem;">Selected Work<span class="fv-h2-count">0${projects.length}</span></h2>
                  </div>
                  <div class="fv-mode-switch" role="group" aria-label="Project view layout">
                    <span class="fv-mode-thumb" id="fv-mode-thumb" aria-hidden="true"></span>
                    <button type="button" class="fv-mode-btn is-active" data-fv-view="plates" aria-pressed="true">Plates</button>
                    <button type="button" class="fv-mode-btn" data-fv-view="index" aria-pressed="false">Index</button>
                  </div>
                </div>

                <div id="fv-work-container">${this.renderWork(projects)}</div>
              </div>
            </section>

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
                        : `<div class="fv-diagram-stage">
                            <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:0.61rem;letter-spacing:0.12em;color:var(--fv-accent);">
                              <span>INTERACTIVE PIPELINE</span>
                              <span>HOVER / CLICK NODE</span>
                            </div>
                            <svg class="fv-diagram-svg" viewBox="0 0 420 124" fill="none" role="img" aria-label="Forma local LLM pipeline diagram">
                              <line x1="88" y1="62" x2="152" y2="62" stroke="var(--fv-line-strong)" stroke-width="1.5" />
                              <line x1="258" y1="62" x2="314" y2="28" stroke="var(--fv-line-strong)" stroke-width="1.5" />
                              <line x1="258" y1="62" x2="314" y2="62" stroke="var(--fv-line-strong)" stroke-width="1.5" />
                              <line x1="258" y1="62" x2="314" y2="96" stroke="var(--fv-line-strong)" stroke-width="1.5" />
                              <line class="fv-diagram-pulse" x1="88" y1="62" x2="152" y2="62" stroke="var(--fv-accent)" stroke-width="1.8" />
                              <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="28" stroke="var(--fv-accent)" stroke-width="1.6" />
                              <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="62" stroke="var(--fv-accent)" stroke-width="1.6" />
                              <line class="fv-diagram-pulse" x1="258" y1="62" x2="314" y2="96" stroke="var(--fv-accent)" stroke-width="1.6" />
                              <g class="fv-diagram-node" data-fv-node="prompt" tabindex="0">
                                <rect x="8" y="42" width="80" height="40" rx="4" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="48" y="66" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="10">PROMPT</text>
                              </g>
                              <g class="fv-diagram-node is-selected" data-fv-node="gemma" tabindex="0">
                                <rect x="152" y="34" width="106" height="56" rx="4" fill="var(--fv-surface-2)" stroke="var(--fv-accent)" stroke-width="1.4" />
                                <text x="205" y="59" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="10">GEMMA 3 4B</text>
                                <text x="205" y="75" text-anchor="middle" fill="var(--fv-ink-2)" font-family="Geist Mono, monospace" font-size="8.5">OLLAMA LOCAL</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="copilot" tabindex="0">
                                <rect x="314" y="14" width="98" height="28" rx="4" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="363" y="32" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="9.5">COPILOTKIT</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="mcp" tabindex="0">
                                <rect x="314" y="48" width="98" height="28" rx="4" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="363" y="66" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="9.5">MCP BRIDGE</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="ui" tabindex="0">
                                <rect x="314" y="82" width="98" height="28" rx="4" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="363" y="100" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="9.5">UI SURFACE</text>
                              </g>
                            </svg>
                            <div class="fv-diagram-readout" id="fv-diagram-readout">
                              <span style="color:var(--fv-accent);white-space:nowrap;">${esc(FORMA_NODES.gemma?.title ?? '')}</span>
                              <span style="text-align:right;">${esc(FORMA_NODES.gemma?.detail ?? '')}</span>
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
                            ${b.liveUrl ? `<a class="fv-btn fv-btn--solid fv-btn--sm" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">${rollBtnLabel('Open Live App ↗')}</a>` : ''}
                            ${b.repoUrl ? `<a class="fv-btn fv-btn--sm" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">${rollBtnLabel('View GitHub ↗')}</a>` : ''}
                          </div>
                        </div>
                      </article>`;
                    })
                    .join('')}
                </div>
              </div>
            </section>

            <section class="fv-section" id="fv-process">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">(04) — Craft &amp; Systems</span>
                    <h2 class="fv-h2" style="margin-top:0.45rem;">Capabilities</h2>
                  </div>
                  <p class="fv-section-sub">Select any row to inspect concrete stack tools and shipped evidence.</p>
                </div>

                <div class="fv-cap-list">
                  ${capabilities
                    .map(
                      (c, idx) => `
                      <div class="fv-cap-item ${idx === 0 ? 'is-open' : ''}" data-fv-cap="${idx}">
                        <button type="button" class="fv-cap-trigger" aria-expanded="${idx === 0 ? 'true' : 'false'}" aria-controls="fv-cap-panel-${idx}">
                          <span class="fv-eyebrow">${esc(c.index)}</span>
                          <span class="fv-cap-title">${esc(c.title)}</span>
                          <span class="fv-cap-desc">${esc(c.description)}</span>
                          <span class="fv-cap-plus" aria-hidden="true">+</span>
                        </button>
                        <div class="fv-cap-panel" id="fv-cap-panel-${idx}">
                          <div class="fv-cap-panel-inner">
                            <div class="fv-cap-detail">
                              <div class="fv-tags">${c.tools.map((t) => `<span class="fv-tag">${esc(t)}</span>`).join('')}</div>
                              <p class="fv-cap-proof">${esc(CAP_PROOFS[idx] ?? '')}</p>
                            </div>
                          </div>
                        </div>
                      </div>`
                    )
                    .join('')}
                </div>

                <div class="fv-process-wrap">
                  <div class="fv-process-line" id="fv-process-line" aria-hidden="true"></div>
                  <div class="fv-process-strip">
                    ${process
                      .map(
                        (s) => `
                        <div>
                          <span class="fv-eyebrow">${esc(s.phase)}</span>
                          <h3 class="fv-process-title">${esc(s.title)}</h3>
                          <p class="fv-process-desc">${esc(s.detail)}</p>
                        </div>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            </section>

            <section class="fv-section" id="fv-archive">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">(05) — Unfiltered Archive</span>
                    <h2 class="fv-h2" style="margin-top:0.45rem;">Field Moments<span class="fv-h2-count">0${GALLERY_ITEMS.length}</span></h2>
                  </div>
                  <p class="fv-section-sub">Hackathon frames &amp; team milestones — click any plate to expand.</p>
                </div>

                <div class="fv-archive-grid">
                  ${GALLERY_ITEMS.map((g, idx) => {
                    const isWide = !g.portrait;
                    return `
                      <button
                        type="button"
                        class="fv-archive-btn ${isWide ? 'fv-archive-btn--wide' : ''}"
                        data-fv-gallery="${idx}"
                        data-fv-cursor="INSPECT"
                        aria-label="Inspect ${esc(g.title)}"
                      >
                        <img data-fv-vt-gal="${idx}" src="${esc(g.imageUrl)}" alt="${esc(g.title)}" loading="lazy" decoding="async" />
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

          <footer class="fv-contact" id="fv-contact">
            <div class="fv-shell">
              <span class="fv-eyebrow">(06) — Contact · ${esc(owner.availability)}</span>
              <h2 class="fv-contact-display">
                ${esc(contact.headlinePrefix)} <span class="fv-accent-word">${esc(contact.headlineItalic)}</span>
              </h2>
              <p class="fv-contact-note">${esc(contact.note)}</p>

              <button type="button" class="fv-email-row" id="fv-copy-email" data-fv-cursor="COPY EMAIL" aria-label="Copy email address ${esc(owner.email)}">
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
                  <button type="button" class="fv-btn fv-btn--solid fv-magnetic" data-fv-enter3d data-fv-cursor="3D WORLD ↗">
                    ${rollBtnLabel('Launch 3D Cabin ↗')}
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
        </div>

        <div class="fv-float-preview" id="fv-float-preview" aria-hidden="true">
          <div class="fv-float-strip" id="fv-float-strip">${floatSlides}</div>
        </div>
        <div class="fv-cursor-pill" id="fv-cursor-pill" aria-hidden="true"></div>
        <div class="fv-portal-curtain" id="fv-portal-curtain" hidden aria-hidden="true">
          <span class="fv-eyebrow">Entering Cabin</span>
          <div class="fv-portal-line"></div>
        </div>
        <div id="fv-overlay-slot"></div>
      </div>
    `;

    this.motion = new FastViewMotion(this.root);
    const heroCanvas = this.root.querySelector<HTMLCanvasElement>('#fv-hero-canvas');
    const heroHost = this.root.querySelector<HTMLElement>('#fv-hero-stage');
    if (heroCanvas && heroHost) {
      this.centerpiece = new ShaderHero(heroCanvas, heroHost, this.theme);
    }
    this.overlays = new FastViewOverlays(this.root, (open) => {
      if (open) this.motion?.setFloatPreview(false, 0);
      const lock = open || this.mobileMenuOpen;
      document.documentElement.classList.toggle('fv-modal-open', lock);
      document.body.classList.toggle('fv-modal-open', lock);
    });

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
              <button type="button" class="fv-index-row" data-fv-project="${idx}" data-fv-preview-idx="${idx}" data-fv-cursor="OPEN CASE ↗">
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
                <button type="button" class="fv-plate-frame" data-fv-project="${idx}" data-fv-cursor="OPEN CASE ↗" aria-label="Open ${esc(p.title)} case study">
                  <img data-fv-vt-proj="${idx}" src="${esc(p.plateImage)}" alt="${esc(p.plateAlt)}" loading="lazy" decoding="async" />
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
                    .map((m) => `<div><span class="fv-metric-k">${esc(m.label)}</span><span class="fv-metric-v">${esc(m.value)}</span></div>`)
                    .join('')}
                </div>
                <div class="fv-plate-actions">
                  <button type="button" class="fv-btn fv-btn--solid fv-btn--sm" data-fv-project="${idx}">${rollBtnLabel('Read Case Study')}</button>
                  ${p.links.live ? `<a class="fv-btn fv-btn--sm" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">${rollBtnLabel('Open Live ↗')}</a>` : ''}
                  ${p.links.source ? `<a class="fv-btn fv-btn--sm" href="${esc(p.links.source)}" target="_blank" rel="noreferrer">${rollBtnLabel('GitHub ↗')}</a>` : ''}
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
    const lock = open || Boolean(this.overlays?.isOpen());
    document.documentElement.classList.toggle('fv-modal-open', lock);
    document.body.classList.toggle('fv-modal-open', lock);
  }

  private bindStaticEvents(): void {
    if (!this.root) return;
    this.root.querySelectorAll<HTMLElement>('[data-fv-enter3d]').forEach((el) => {
      el.addEventListener('click', () => {
        this.motion?.playPortalWipe(() => this.cb.onEnter3D());
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
      });
    });

    this.root.querySelector('#fv-menu-toggle')?.addEventListener('click', () => this.setMobileMenu(!this.mobileMenuOpen));
    this.root.querySelectorAll('[data-fv-mobile-link]').forEach((a) => {
      a.addEventListener('click', () => this.setMobileMenu(false));
    });

    const emailBtn = this.root.querySelector<HTMLElement>('#fv-copy-email');
    emailBtn?.addEventListener('click', () => {
      this.cb.onCopyEmail(PORTFOLIO.owner.email);
      emailBtn.classList.remove('is-copied');
      void emailBtn.offsetWidth;
      emailBtn.classList.add('is-copied');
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
        this.motion?.syncModePill(next);
        this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-view]').forEach((b) => {
          const active = b.dataset.fvView === next;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const container = this.root?.querySelector('#fv-work-container');
        if (container) {
          void runViewTransition(() => {
            container.innerHTML = this.renderWork(PORTFOLIO.projects);
            this.motion?.setFloatPreview(false, 0);
            this.bindWorkEvents();
          });
        }
      });
    });

    // Capabilities CSS-Grid accordion
    this.root.querySelectorAll<HTMLElement>('[data-fv-cap]').forEach((item) => {
      const btn = item.querySelector<HTMLButtonElement>('.fv-cap-trigger');
      btn?.addEventListener('click', () => {
        const willOpen = !item.classList.contains('is-open');
        item.classList.toggle('is-open', willOpen);
        btn.setAttribute('aria-expanded', String(willOpen));
      });
    });

    // Interactive Forma pipeline diagram node selector
    const readout = this.root.querySelector<HTMLElement>('#fv-diagram-readout');
    this.root.querySelectorAll<SVGGElement>('[data-fv-node]').forEach((node) => {
      const selectNode = () => {
        const key = node.dataset.fvNode ?? 'gemma';
        const info = FORMA_NODES[key];
        if (!info || !readout) return;
        this.root?.querySelectorAll('[data-fv-node]').forEach((n) => n.classList.toggle('is-selected', n === node));
        readout.innerHTML = `<span style="color:var(--fv-accent);white-space:nowrap;">${esc(info.title)}</span><span style="text-align:right;">${esc(info.detail)}</span>`;
      };
      node.addEventListener('mouseenter', selectNode);
      node.addEventListener('click', selectNode);
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectNode();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-gallery]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.fvGallery);
        if (Number.isFinite(idx)) this.overlays?.openGallery(idx, btn);
      });
    });
  }

  private bindWorkEvents(): void {
    const container = this.root?.querySelector('#fv-work-container');
    if (!container) return;

    container.querySelectorAll<HTMLElement>('[data-fv-project]').forEach((el) => {
      el.addEventListener('click', () => {
        this.motion?.setFloatPreview(false, 0);
        const idx = Number(el.dataset.fvProject);
        if (Number.isFinite(idx)) this.overlays?.openProject(idx, el);
      });
    });

    if (this.workMode !== 'index') return;
    container.querySelectorAll<HTMLElement>('[data-fv-preview-idx]').forEach((row) => {
      const idx = Number(row.dataset.fvPreviewIdx);
      row.addEventListener('mouseenter', (ev) => {
        this.motion?.setFloatPreview(true, idx, ev.clientX, ev.clientY);
      });
      row.addEventListener('mousemove', (ev) => {
        this.motion?.updateFloatTarget(ev.clientX, ev.clientY);
      });
      row.addEventListener('mouseleave', () => {
        this.motion?.setFloatPreview(false, idx);
      });
    });
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.mobileMenuOpen) {
      this.setMobileMenu(false);
      return;
    }
    this.overlays?.handleKey(e);
  }
}
