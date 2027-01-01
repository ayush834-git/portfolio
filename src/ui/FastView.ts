import '../styles/fastView.css';
import { BLOG_ENTRIES } from '../config/blog.ts';
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO, type ProjectItem } from '../config/portfolio.ts';
import {
  BRAILLE_COLOPHON_MARK,
  PlotterAsciiField,
  renderBayerProofCanvas,
  type AsciiTheme,
} from './fastViewAscii.ts';
import {
  FastViewMotion,
  applyThemeSnap,
  get2dPlateUrl,
  hankoBtnMarkup,
  runViewTransition,
  slotLinkMarkup,
  splitWordsMarkup,
} from './fastViewMotion.ts';
import { FastViewOverlays } from './fastViewOverlays.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function regCornersMarkup(): string {
  return `<span class="fv-reg fv-reg--tl" aria-hidden="true"></span><span class="fv-reg fv-reg--tr" aria-hidden="true"></span><span class="fv-reg fv-reg--bl" aria-hidden="true"></span><span class="fv-reg fv-reg--br" aria-hidden="true"></span>`;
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
  'CANVAS 2D ASCII',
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

interface ShojiItem {
  id: string;
  num: string;
  label: string;
  count: string;
  img: string;
  metaA: string;
  metaB: string;
}

/**
 * Kyoto Washi & Cinnabar Plotter Folio — Standalone Flagship Fast 2D Edition.
 * 0 KB Three.js / GLB / GSAP / Lenis. 120 FPS pure DOM + Canvas 2D ASCII wave field.
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;
  private workMode: 'plates' | 'index' = 'plates';
  private theme: AsciiTheme = 'dark';
  private menuOpen = false;
  private activeStripIdx = 0;
  private activeShojiIdx = 1;
  private shojiReturnFocus: HTMLElement | null = null;
  private clockTimer: number | null = null;
  private motion: FastViewMotion | null = null;
  private overlays: FastViewOverlays | null = null;
  private asciiField: PlotterAsciiField | null = null;
  private readonly shojiItems: ShojiItem[] = [
    {
      id: 'fv-about',
      num: '01',
      label: 'Approach',
      count: 'FOLIO',
      img: '/gallery/forge-ms-team.jpg',
      metaA: 'B.Tech CSE · GCET Hyd',
      metaB: 'Scope · Direct · Verify',
    },
    {
      id: 'fv-work',
      num: '02',
      label: 'Selected Work',
      count: `[0${PORTFOLIO.projects.length}]`,
      img: get2dPlateUrl(PORTFOLIO.projects[0]?.plateImage ?? '/projects/2d/vaaniledger.webp'),
      metaA: '3rd · Invenza’26 (₹10k)',
      metaB: '4 Live Deployments',
    },
    {
      id: 'fv-lab',
      num: '03',
      label: 'Experiments',
      count: '[02]',
      img: '/projects/anispin.webp',
      metaA: 'AniSpin · Forma',
      metaB: 'Local LLM & Rankers',
    },
    {
      id: 'fv-process',
      num: '04',
      label: 'Capabilities',
      count: `[0${PORTFOLIO.capabilities.length}]`,
      img: get2dPlateUrl(PORTFOLIO.projects[3]?.plateImage ?? '/projects/2d/agriflow.webp'),
      metaA: 'C · Java · Python · SQL',
      metaB: 'TypeScript · Three.js',
    },
    {
      id: 'fv-archive',
      num: '05',
      label: 'Field Archive',
      count: `[0${GALLERY_ITEMS.length}]`,
      img: '/gallery/invenza-stage-award.jpg',
      metaA: 'Hackathon Frames',
      metaB: 'Unfiltered Moments',
    },
    {
      id: 'fv-contact',
      num: '06',
      label: 'Contact',
      count: 'MAIL',
      img: get2dPlateUrl(PORTFOLIO.projects[2]?.plateImage ?? '/projects/2d/velora.webp'),
      metaA: 'Direct Inquiry',
      metaB: 'Replies < 24h',
    },
  ];
  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);

  constructor(private readonly cb: FastViewCallbacks) {
    this.root = document.getElementById('fast-view-root');
    const init = document.documentElement.dataset.fvTheme;
    this.theme = init === 'light' ? 'light' : 'dark';
  }

  private setTheme(next: AsciiTheme): void {
    applyThemeSnap(() => {
      this.theme = next;
      document.documentElement.dataset.fvTheme = next;
      try {
        localStorage.setItem('fv_theme', next);
      } catch {
        /* storage unavailable */
      }
      this.asciiField?.setTheme(next);
      this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-theme-toggle]').forEach((btn) => {
        const isLight = next === 'light';
        btn.setAttribute('aria-pressed', String(isLight));
        btn.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
        const label = btn.querySelector('.fv-theme-label');
        if (label) label.textContent = isLight ? 'Dark' : 'Light';
      });
      // Re-tint any currently visible Bayer proof canvases to match new paper polarity
      this.root?.querySelectorAll<HTMLElement>('.fv-proof-active').forEach((wrap) => {
        const img = wrap.querySelector<HTMLImageElement>('img');
        const cv = wrap.querySelector<HTMLCanvasElement>('.fv-proof-canvas');
        if (img && cv) renderBayerProofCanvas(img, cv, next);
      });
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
    this.asciiField?.start();
    this.clockTimer = window.setInterval(() => {
      const clock = this.root?.querySelector('#fv-clock');
      if (clock) clock.textContent = `HYD · ${getHyderabadTime()} IST`;
    }, 30_000);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  public hide(): void {
    if (!this.root) return;
    this.overlays?.close();
    this.setShojiMenu(false);
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.motion?.detach();
    this.asciiField?.destroy();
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
    const { owner, about, projects, capabilities, process, contact } = PORTFOLIO;
    const bonusEntries = BLOG_ENTRIES.filter((b) => b.tag === 'AniSpin' || b.tag === 'Forma');
    const marqueeHalf = TICKER_ITEMS.map((item) => `<span class="fv-marquee-item">${esc(item)}</span>`).join('');

    const socialLinks = owner.socials
      .map((s) => `<a class="fv-footer-link" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`)
      .join('');

    const floatSlides = projects
      .map((p) => `<img src="${esc(get2dPlateUrl(p.plateImage))}" alt="" loading="lazy" decoding="async" />`)
      .join('');

    const shojiPreviewSlides = this.shojiItems
      .map(
        (item, i) =>
          `<img class="fv-shoji-img ${i === this.activeShojiIdx ? 'is-active' : ''}" src="${esc(item.img)}" alt="" loading="lazy" decoding="async" />`
      )
      .join('');

    this.root.innerHTML = `
      <div class="fast-view" data-lenis-prevent>
        <div class="fv-grain" aria-hidden="true"></div>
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

            <div class="fv-header-right">
              ${owner.resumeUrl ? `<a class="fv-nav-ext fv-slot-link" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">${slotLinkMarkup('Resume ↗', esc)}</a>` : ''}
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
              <button
                type="button"
                class="fv-menu-toggle"
                id="fv-menu-toggle"
                aria-expanded="false"
                aria-controls="fv-shoji-menu"
              >
                ${slotLinkMarkup('Menu [06]', esc)}
              </button>
              <button type="button" class="fv-pill-3d fv-magnetic" data-fv-enter3d data-fv-cursor="3D WORLD ↗">
                <span class="fv-pill-3d-label">Enter 3D</span>
                <span class="fv-hbtn-arrow" aria-hidden="true">↗</span>
              </button>
            </div>
          </div>
        </header>

        <!-- Right-edge vertical folio chapter rail (desktop only) -->
        <aside class="fv-folio-rail" aria-hidden="true">
          <span class="fv-folio-rail-num" id="fv-folio-active-num">01</span>
          <div class="fv-folio-rail-track"><div class="fv-folio-rail-thumb" id="fv-folio-rail-thumb"></div></div>
          <span class="fv-folio-rail-num">06</span>
        </aside>

        <!-- Full-viewport layered Shoji Curtain Menu -->
        <div class="fv-shoji" id="fv-shoji-menu" role="dialog" aria-modal="true" aria-label="Site index navigation" hidden>
          <div class="fv-shoji-backdrop" id="fv-shoji-backdrop"></div>
          <div class="fv-shoji-panel">
            <div class="fv-shoji-top">
              <div class="fv-brand-group">
                <a class="fv-wordmark" href="#fv-top" data-fv-shoji-link>
                  <span class="fv-beacon" aria-hidden="true"></span>
                  <span>${esc(owner.name)}</span>
                </a>
                <span class="fv-eyebrow fv-eyebrow--muted">MONOGRAPH INDEX · 2026</span>
              </div>
              <div class="fv-header-right">
                <span class="fv-shoji-kbd" aria-hidden="true">[ESC]</span>
                <button type="button" class="fv-shoji-close" id="fv-shoji-close" aria-label="Close navigation menu">
                  Close ×
                </button>
              </div>
            </div>

            <div class="fv-shoji-body">
              <nav class="fv-shoji-nav" aria-label="Monograph sections">
                ${this.shojiItems
                  .map(
                    (item, i) => `
                    <a
                      href="#${item.id}"
                      class="fv-shoji-item ${i === this.activeShojiIdx ? 'is-active' : ''}"
                      data-fv-shoji-link
                      data-fv-shoji-idx="${i}"
                      style="--si:${i};"
                    >
                      <span class="fv-shoji-item-left">
                        <span class="fv-shoji-num">${esc(item.num)}</span>
                        <span class="fv-shoji-label">${esc(item.label)}</span>
                      </span>
                      <span class="fv-shoji-count">${esc(item.count)} <span aria-hidden="true">→</span></span>
                    </a>`
                  )
                  .join('')}
              </nav>

              <div class="fv-shoji-preview">
                <div>
                  <span class="fv-eyebrow" id="fv-shoji-cap">ACTIVE PREVIEW · ${esc(this.shojiItems[this.activeShojiIdx]?.num ?? '02')} / 06</span>
                  <div class="fv-shoji-plate fv-reg-frame">
                    ${regCornersMarkup()}
                    <div class="fv-shoji-plate-inner">${shojiPreviewSlides}</div>
                  </div>
                </div>
                <div class="fv-shoji-meta">
                  <div>
                    <span class="fv-fact-k">Focus</span>
                    <span class="fv-fact-v" id="fv-shoji-meta-a">${esc(this.shojiItems[this.activeShojiIdx]?.metaA ?? '')}</span>
                  </div>
                  <div>
                    <span class="fv-fact-k">Detail</span>
                    <span class="fv-fact-v" id="fv-shoji-meta-b">${esc(this.shojiItems[this.activeShojiIdx]?.metaB ?? '')}</span>
                  </div>
                  <div>
                    <span class="fv-fact-k">Location</span>
                    <span class="fv-fact-v">Hyderabad, India</span>
                  </div>
                  <div>
                    <span class="fv-fact-k">Availability</span>
                    <span class="fv-fact-v">Internships &amp; AI Eval</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="fv-shoji-foot">
              <a class="fv-footer-link" href="mailto:${esc(owner.email)}">${esc(owner.email)}</a>
              <div class="fv-shoji-foot-links">
                ${owner.socials.filter((s) => s.label.toLowerCase() !== 'resume').map((s) => `<a class="fv-footer-link" href="${esc(s.href)}" target="_blank" rel="noreferrer">${esc(s.label)} ↗</a>`).join('')}
                ${owner.resumeUrl ? `<a class="fv-footer-link" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume ↗</a>` : ''}
                <button type="button" class="fv-footer-link fv-footer-link--accent" data-fv-enter3d>Enter 3D Cabin ↗</button>
              </div>
            </div>
          </div>
        </div>

        <div class="fv-stage-wrap" id="fv-stage-wrap">
          <main id="fv-top">
            <!-- ── 00 / Editorial Folio Hero + Still Pond Plotter ASCII + 4-Plate Strip ── -->
            <section class="fv-hero-folio" id="fv-hero-stage" aria-label="Introduction">
              <canvas class="fv-ascii-canvas" id="fv-ascii-canvas" aria-hidden="true"></canvas>

              <div class="fv-shell fv-hero-folio-inner">
                <div class="fv-folio-bar">
                  <div class="fv-folio-bar-left">
                    <button
                      type="button"
                      class="fv-ascii-toggle"
                      data-fv-ascii-toggle
                      title="Switch plotter ASCII glyph mode"
                      aria-label="Switch background ASCII glyph mode between dots and contour strokes"
                    >
                      <span class="fv-ascii-kome" aria-hidden="true">※</span>
                      <span data-fv-ascii-label>DOTS</span>
                    </button>
                    <span class="fv-eyebrow fv-eyebrow--muted">FOLIO 001 · TIMBER &amp; CODE · 2026</span>
                  </div>
                  <span class="fv-eyebrow fv-eyebrow--muted fv-folio-coords">${esc(owner.coordinates)} · HYDERABAD, IN</span>
                </div>

                <div class="fv-hero-grid">
                  <div class="fv-hero-title-col">
                    <h1 class="fv-display-title">
                      <span class="fv-clip-line"><span style="--fv-d:0ms;">Systems built with</span></span>
                      <span class="fv-clip-line"><span style="--fv-d:85ms;" class="fv-accent-word">quiet craft.</span></span>
                    </h1>
                  </div>
                  <div class="fv-hero-aside-col">
                    <div class="fv-hero-aside-top">
                      <div class="fv-hanko" aria-hidden="true"><span>A</span><span>S</span></div>
                      <div class="fv-vert-index" aria-hidden="true">INDEX 01 / 06<br/>AI · WEBGL · SYS</div>
                    </div>
                    <p class="fv-hero-thesis">
                      Second-year CS student shipping AI-assisted products end-to-end — <strong>3rd @ Invenza’26</strong>, 4 live deployments.
                    </p>
                    <div class="fv-hero-cta-row">
                      <a class="fv-hbtn fv-hbtn--ink fv-magnetic" href="#fv-work">${hankoBtnMarkup('Explore Work ↓', esc)}</a>
                      ${owner.resumeUrl ? `<a class="fv-hbtn fv-hbtn--hair" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">${hankoBtnMarkup('Resume ↗', esc)}</a>` : ''}
                    </div>
                  </div>
                </div>

                <div class="fv-strip-block">
                  <div class="fv-strip-head">
                    <span class="fv-eyebrow">SELECTED PLATES · 01 — 04 &nbsp;·&nbsp; <span class="fv-strip-hint">HOVER TO EXPAND · CLICK FOR CASE</span></span>
                    <span class="fv-eyebrow fv-eyebrow--muted" id="fv-strip-status">01 ACTIVE</span>
                  </div>
                  <div class="fv-contact-strip" id="fv-contact-strip">
                    ${projects
                      .map(
                        (p, idx) => `
                        <button
                          type="button"
                          class="fv-strip-plate fv-reg-frame ${idx === this.activeStripIdx ? 'is-active' : ''}"
                          data-fv-strip-idx="${idx}"
                          data-fv-project="${idx}"
                          data-fv-cursor="INSPECT ↗"
                          aria-label="Inspect ${esc(p.title)} case study"
                        >
                          ${regCornersMarkup()}
                          <div class="fv-strip-media">
                            <img src="${esc(get2dPlateUrl(p.plateImage))}" alt="${esc(p.plateAlt)}" decoding="async" />
                          </div>
                          <div class="fv-strip-foot">
                            <span class="fv-strip-title-row">
                              <span class="fv-strip-num">${esc(p.index)}</span>
                              <span class="fv-strip-name">${esc(p.title)}</span>
                            </span>
                            <span class="fv-strip-meta">${esc(p.category)} · ${esc(p.year)} ↗</span>
                          </div>
                        </button>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            </section>

            <!-- Hairline Facts Ledger -->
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

            <!-- Velocity-Skewed Reversible Ticker -->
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
                    <span class="fv-eyebrow">※ 01 — Approach</span>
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

            <!-- ── 02 / Selected Work ── -->
            <section class="fv-section" id="fv-work">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">※ 02 — Shipped Builds</span>
                    <h2 class="fv-h2">Selected Work<span class="fv-h2-count">0${projects.length}</span></h2>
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

            <!-- ── 03 / Lab & Experiments (Details.so border-beam spotlight + Bayer Proof) ── -->
            <section class="fv-section" id="fv-lab">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">※ 03 — Lab &amp; Field Notes</span>
                    <h2 class="fv-h2">Experiments<span class="fv-h2-count">0${bonusEntries.length}</span></h2>
                  </div>
                  <p class="fv-section-sub">Fast prototypes exploring weighted ranking UX and local-LLM generative UI pipelines.</p>
                </div>

                <div class="fv-lab-grid" id="fv-lab-grid">
                  ${bonusEntries
                    .map((b, bIdx) => {
                      const visual = b.imageUrl
                        ? `<div class="fv-lab-media fv-proof-wrap" data-fv-proof-host="lab-${bIdx}">
                            <img src="${esc(b.imageUrl)}" alt="${esc(b.imageAlt ?? b.title)}" loading="lazy" decoding="async" />
                            <canvas class="fv-proof-canvas" aria-hidden="true"></canvas>
                            <button type="button" class="fv-proof-btn" data-fv-proof-toggle aria-pressed="false" aria-label="Toggle Bayer ASCII Risograph proof">Proof</button>
                          </div>`
                        : `<div class="fv-diagram-stage">
                            <div class="fv-diagram-top">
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
                                <rect x="8" y="42" width="80" height="40" rx="2" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="48" y="66" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="10">PROMPT</text>
                              </g>
                              <g class="fv-diagram-node is-selected" data-fv-node="gemma" tabindex="0">
                                <rect x="152" y="34" width="106" height="56" rx="2" fill="var(--fv-surface-2)" stroke="var(--fv-accent)" stroke-width="1.4" />
                                <text x="205" y="59" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="10">GEMMA 3 4B</text>
                                <text x="205" y="75" text-anchor="middle" fill="var(--fv-ink-2)" font-family="Geist Mono, monospace" font-size="8.5">OLLAMA LOCAL</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="copilot" tabindex="0">
                                <rect x="314" y="14" width="98" height="28" rx="2" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="363" y="32" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="9.5">COPILOTKIT</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="mcp" tabindex="0">
                                <rect x="314" y="48" width="98" height="28" rx="2" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
                                <text x="363" y="66" text-anchor="middle" fill="var(--fv-ink)" font-family="Geist Mono, monospace" font-size="9.5">MCP BRIDGE</text>
                              </g>
                              <g class="fv-diagram-node" data-fv-node="ui" tabindex="0">
                                <rect x="314" y="82" width="98" height="28" rx="2" fill="var(--fv-surface)" stroke="var(--fv-line-strong)" />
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
                            ${b.liveUrl ? `<a class="fv-hbtn fv-hbtn--ink fv-hbtn--sm" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">${hankoBtnMarkup('Open Live ↗', esc)}</a>` : ''}
                            ${b.repoUrl ? `<a class="fv-hbtn fv-hbtn--hair fv-hbtn--sm" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">${hankoBtnMarkup('GitHub ↗', esc)}</a>` : ''}
                          </div>
                        </div>
                      </article>`;
                    })
                    .join('')}
                </div>
              </div>
            </section>

            <!-- ── 04 / Capabilities ── -->
            <section class="fv-section" id="fv-process">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">※ 04 — Craft &amp; Systems</span>
                    <h2 class="fv-h2">Capabilities</h2>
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

            <!-- ── 05 / Field Moments Archive ── -->
            <section class="fv-section" id="fv-archive">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div>
                    <span class="fv-eyebrow">※ 05 — Unfiltered Archive</span>
                    <h2 class="fv-h2">Field Moments<span class="fv-h2-count">0${GALLERY_ITEMS.length}</span></h2>
                  </div>
                  <p class="fv-section-sub">Hackathon frames &amp; team milestones — click any plate to expand.</p>
                </div>

                <div class="fv-archive-grid">
                  ${GALLERY_ITEMS.map((g, idx) => {
                    const isWide = !g.portrait;
                    return `
                      <button
                        type="button"
                        class="fv-archive-btn fv-reg-frame ${isWide ? 'fv-archive-btn--wide' : ''}"
                        data-fv-gallery="${idx}"
                        data-fv-cursor="INSPECT"
                        aria-label="Inspect ${esc(g.title)}"
                      >
                        ${regCornersMarkup()}
                        <span class="fv-archive-inner">
                          <img data-fv-vt-gal="${idx}" src="${esc(g.imageUrl)}" alt="${esc(g.title)}" loading="lazy" decoding="async" />
                        </span>
                        <span class="fv-archive-hover-label">
                          <span class="fv-archive-title">${esc(g.shortTitle)}</span>
                          <span class="fv-archive-year">${esc(g.year)} ↗</span>
                        </span>
                      </button>`;
                  }).join('')}
                </div>
              </div>
            </section>
          </main>

          <!-- ── 06 / Monumental Contact & Printer's Colophon Footer ── -->
          <footer class="fv-contact" id="fv-contact">
            <div class="fv-shell">
              <span class="fv-eyebrow">※ 06 — Contact · ${esc(owner.availability)}</span>
              <h2 class="fv-contact-display">
                ${esc(contact.headlinePrefix)} <span class="fv-accent-word">${esc(contact.headlineItalic)}</span>
              </h2>
              <p class="fv-contact-note">${esc(contact.note)}</p>

              <button type="button" class="fv-email-row" id="fv-copy-email" data-fv-cursor="COPY EMAIL" aria-label="Copy email address ${esc(owner.email)}">
                <span class="fv-email-text">${esc(owner.email)}</span>
                <span class="fv-copy-stamp" id="fv-copy-stamp" aria-live="polite">Copy</span>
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
                  <button type="button" class="fv-hbtn fv-hbtn--ink fv-magnetic" data-fv-enter3d data-fv-cursor="3D WORLD ↗">
                    ${hankoBtnMarkup('Launch 3D Cabin ↗', esc)}
                  </button>
                </div>
              </div>

              <!-- Printer's Colophon: Braille Seal + 12-Cell ASCII Gauge + Coordinate Whisper -->
              <div class="fv-colophon">
                <div class="fv-colophon-left">
                  <pre class="fv-braille-seal" aria-hidden="true">${esc(BRAILLE_COLOPHON_MARK)}</pre>
                  <div>
                    <div class="fv-colophon-title">Kyoto Washi Folio · © ${new Date().getFullYear()} ${esc(owner.name)}</div>
                    <div class="fv-colophon-sub">Canvas 2D Plotter · Zero WebGL · 8×8 Bayer Proof</div>
                  </div>
                </div>

                <div class="fv-colophon-mid">
                  <button type="button" class="fv-ascii-toggle" data-fv-ascii-toggle aria-label="Toggle plotter ASCII glyph mode">
                    <span class="fv-ascii-kome" aria-hidden="true">※</span>
                    <span data-fv-ascii-label>DOTS</span>
                  </button>
                  <span class="fv-ascii-gauge" id="fv-ascii-gauge" aria-hidden="true">◆···········</span>
                  <span class="fv-colophon-coords" id="fv-colophon-coords" aria-hidden="true">X 000 · Y 000</span>
                </div>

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
    const asciiCanvas = this.root.querySelector<HTMLCanvasElement>('#fv-ascii-canvas');
    const heroHost = this.root.querySelector<HTMLElement>('#fv-hero-stage');
    if (asciiCanvas && heroHost) {
      this.asciiField = new PlotterAsciiField(asciiCanvas, heroHost, {
        theme: this.theme,
        mode: 'dots',
        onCellMove: (col, row) => {
          const readout = this.root?.querySelector('#fv-colophon-coords');
          if (readout) {
            readout.textContent = `X ${String(col).padStart(3, '0')} · Y ${String(row).padStart(3, '0')}`;
          }
        },
      });
    }

    this.overlays = new FastViewOverlays(this.root, (open) => {
      if (open) {
        this.motion?.setFloatPreview(false, 0);
        this.motion?.clearCursorPill();
      }
      const lock = open || this.menuOpen;
      document.documentElement.classList.toggle('fv-modal-open', lock);
      document.body.classList.toggle('fv-modal-open', lock);
    });

    this.bindStaticEvents();
    this.bindWorkEvents();
    this.bindProofToggles(this.root);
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
                data-fv-dir-row
                data-fv-project="${idx}"
                data-fv-preview-idx="${idx}"
                data-fv-cursor="OPEN CASE ↗"
              >
                <span class="fv-dir-bg" aria-hidden="true"></span>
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
                <div class="fv-plate-shell fv-reg-frame fv-proof-wrap" data-fv-proof-host="proj-${idx}">
                  ${regCornersMarkup()}
                  <button type="button" class="fv-plate-frame" data-fv-project="${idx}" data-fv-cursor="OPEN CASE ↗" aria-label="Open ${esc(p.title)} case study">
                    <img data-fv-vt-proj="${idx}" src="${esc(get2dPlateUrl(p.plateImage))}" alt="${esc(p.plateAlt)}" loading="lazy" decoding="async" />
                    <canvas class="fv-proof-canvas" aria-hidden="true"></canvas>
                  </button>
                  <button type="button" class="fv-proof-btn" data-fv-proof-toggle aria-pressed="false" aria-label="Toggle Bayer ASCII Risograph proof for ${esc(p.title)}">Proof</button>
                </div>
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
                  <button type="button" class="fv-hbtn fv-hbtn--ink fv-hbtn--sm" data-fv-project="${idx}">${hankoBtnMarkup('Read Case Study →', esc)}</button>
                  ${p.links.live ? `<a class="fv-hbtn fv-hbtn--hair fv-hbtn--sm" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">${hankoBtnMarkup('Open Live ↗', esc)}</a>` : ''}
                  ${p.links.source ? `<a class="fv-hbtn fv-hbtn--hair fv-hbtn--sm" href="${esc(p.links.source)}" target="_blank" rel="noreferrer">${hankoBtnMarkup('GitHub ↗', esc)}</a>` : ''}
                </div>
              </div>
            </article>`
          )
          .join('')}
      </div>`;
  }

  private setShojiMenu(open: boolean): void {
    if (this.menuOpen === open) return;
    this.menuOpen = open;
    const menu = this.root?.querySelector<HTMLElement>('#fv-shoji-menu');
    const stage = this.root?.querySelector<HTMLElement>('#fv-stage-wrap');
    const btn = this.root?.querySelector<HTMLButtonElement>('#fv-menu-toggle');
    if (open) {
      this.shojiReturnFocus = document.activeElement as HTMLElement | null;
      this.motion?.setFloatPreview(false, 0);
      this.motion?.clearCursorPill();
      if (menu) {
        menu.hidden = false;
        void menu.offsetWidth;
        menu.classList.add('is-open');
      }
      stage?.classList.add('is-receded');
      btn?.setAttribute('aria-expanded', 'true');
      window.setTimeout(() => {
        this.root?.querySelector<HTMLButtonElement>('#fv-shoji-close')?.focus();
      }, 60);
    } else {
      menu?.classList.remove('is-open');
      stage?.classList.remove('is-receded');
      btn?.setAttribute('aria-expanded', 'false');
      window.setTimeout(() => {
        if (!this.menuOpen && menu) menu.hidden = true;
      }, 300);
      this.shojiReturnFocus?.focus?.();
      this.shojiReturnFocus = null;
    }
    const lock = open || Boolean(this.overlays?.isOpen());
    document.documentElement.classList.toggle('fv-modal-open', lock);
    document.body.classList.toggle('fv-modal-open', lock);
  }

  private setShojiActive(idx: number): void {
    if (idx === this.activeShojiIdx) return;
    this.activeShojiIdx = idx;
    const item = this.shojiItems[idx];
    if (!item) return;
    this.root?.querySelectorAll<HTMLElement>('[data-fv-shoji-idx]').forEach((el) => {
      el.classList.toggle('is-active', Number(el.dataset.fvShojiIdx) === idx);
    });
    this.root?.querySelectorAll<HTMLElement>('.fv-shoji-img').forEach((img, i) => {
      img.classList.toggle('is-active', i === idx);
    });
    const cap = this.root?.querySelector('#fv-shoji-cap');
    const metaA = this.root?.querySelector('#fv-shoji-meta-a');
    const metaB = this.root?.querySelector('#fv-shoji-meta-b');
    if (cap) cap.textContent = `ACTIVE PREVIEW · ${item.num} / 06`;
    if (metaA) metaA.textContent = item.metaA;
    if (metaB) metaB.textContent = item.metaB;
  }

  private bindProofToggles(scope: HTMLElement): void {
    scope.querySelectorAll<HTMLButtonElement>('[data-fv-proof-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const wrap = btn.closest<HTMLElement>('.fv-proof-wrap');
        const img = wrap?.querySelector<HTMLImageElement>('img');
        const cv = wrap?.querySelector<HTMLCanvasElement>('.fv-proof-canvas');
        if (!wrap || !img || !cv) return;
        const willShow = !wrap.classList.contains('fv-proof-active');
        if (willShow) {
          const run = () => {
            renderBayerProofCanvas(img, cv, this.theme);
            wrap.classList.add('fv-proof-active');
          };
          if (img.complete && img.naturalWidth > 0) run();
          else img.addEventListener('load', run, { once: true });
        } else {
          wrap.classList.remove('fv-proof-active');
        }
        btn.setAttribute('aria-pressed', String(willShow));
        btn.textContent = willShow ? 'Photo' : 'Proof';
      });
    });
  }

  private bindStaticEvents(): void {
    if (!this.root) return;

    // 3D Portal handoff
    this.root.querySelectorAll<HTMLElement>('[data-fv-enter3d]').forEach((el) => {
      el.addEventListener('click', () => {
        this.setShojiMenu(false);
        this.motion?.playPortalWipe(() => this.cb.onEnter3D());
      });
    });

    // Zero-smear Dual-Theme switch
    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
      });
    });

    // ASCII glyph mode toggle (※ DOTS <-> STROKES)
    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-ascii-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = this.asciiField?.toggleMode() ?? 'dots';
        const txt = nextMode === 'dots' ? 'DOTS' : 'STROKES';
        this.root?.querySelectorAll('[data-fv-ascii-label]').forEach((el) => {
          el.textContent = txt;
        });
      });
    });

    // Shoji Curtain Menu triggers & hover preview swapping
    this.root.querySelector('#fv-menu-toggle')?.addEventListener('click', () => this.setShojiMenu(!this.menuOpen));
    this.root.querySelector('#fv-shoji-close')?.addEventListener('click', () => this.setShojiMenu(false));
    this.root.querySelector('#fv-shoji-backdrop')?.addEventListener('click', () => this.setShojiMenu(false));
    this.root.querySelectorAll('[data-fv-shoji-link]').forEach((el) => {
      el.addEventListener('click', () => this.setShojiMenu(false));
    });
    this.root.querySelectorAll<HTMLElement>('[data-fv-shoji-idx]').forEach((row) => {
      const idx = Number(row.dataset.fvShojiIdx);
      row.addEventListener('mouseenter', () => {
        if (this.menuOpen) this.setShojiActive(idx);
      });
      row.addEventListener('focus', () => {
        if (this.menuOpen) this.setShojiActive(idx);
      });
    });

    // Hero 4-Plate Expandable Contact Strip
    const stripStatus = this.root.querySelector('#fv-strip-status');
    const activateStrip = (idx: number) => {
      this.activeStripIdx = idx;
      this.root?.querySelectorAll<HTMLElement>('[data-fv-strip-idx]').forEach((el) => {
        el.classList.toggle('is-active', Number(el.dataset.fvStripIdx) === idx);
      });
      if (stripStatus) stripStatus.textContent = `0${idx + 1} ACTIVE`;
    };
    this.root.querySelectorAll<HTMLElement>('[data-fv-strip-idx]').forEach((plate) => {
      const idx = Number(plate.dataset.fvStripIdx);
      plate.addEventListener('mouseenter', () => activateStrip(idx));
      plate.addEventListener('focus', () => activateStrip(idx));
      plate.addEventListener('click', () => this.overlays?.openProject(idx, plate));
    });

    // Tactile Hanko COPIED Stamp
    const emailBtn = this.root.querySelector<HTMLElement>('#fv-copy-email');
    emailBtn?.addEventListener('click', () => {
      this.cb.onCopyEmail(PORTFOLIO.owner.email);
      emailBtn.classList.remove('is-copied');
      void emailBtn.offsetWidth;
      emailBtn.classList.add('is-copied');
      const stamp = this.root?.querySelector('#fv-copy-stamp');
      if (stamp) {
        stamp.textContent = 'COPIED';
        window.setTimeout(() => {
          if (stamp.isConnected) {
            emailBtn.classList.remove('is-copied');
            stamp.textContent = 'Copy';
          }
        }, 2200);
      }
    });

    this.root.querySelector('#fv-back-top')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Plates / Index sliding toggle with View Transitions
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
        const container = this.root?.querySelector<HTMLElement>('#fv-work-container');
        if (container) {
          void runViewTransition(() => {
            container.innerHTML = this.renderWork(PORTFOLIO.projects);
            this.motion?.setFloatPreview(false, 0);
            this.bindWorkEvents();
            this.bindProofToggles(container);
          });
        }
      });
    });

    // Capabilities 0fr -> 1fr CSS Grid Accordion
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
    const container = this.root?.querySelector<HTMLElement>('#fv-work-container');
    if (!container) return;

    container.querySelectorAll<HTMLElement>('[data-fv-project]').forEach((el) => {
      el.addEventListener('click', () => {
        this.motion?.setFloatPreview(false, 0);
        const idx = Number(el.dataset.fvProject);
        if (Number.isFinite(idx)) this.overlays?.openProject(idx, el);
      });
    });

    if (this.workMode !== 'index') return;
    this.motion?.bindDirectionalRows(container);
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
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape' && this.menuOpen) {
      this.setShojiMenu(false);
      return;
    }
    if (this.menuOpen && e.key === 'Tab') {
      const panel = this.root?.querySelector<HTMLElement>('#fv-shoji-menu');
      if (panel) {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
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
      return;
    }
    if (this.menuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const total = this.shojiItems.length;
      const next = (this.activeShojiIdx + (e.key === 'ArrowDown' ? 1 : -1) + total) % total;
      this.setShojiActive(next);
      this.root?.querySelector<HTMLElement>(`[data-fv-shoji-idx="${next}"]`)?.focus();
      return;
    }
    if ((e.key === 'm' || e.key === 'M') && !this.overlays?.isOpen()) {
      this.setShojiMenu(!this.menuOpen);
      return;
    }
    this.overlays?.handleKey(e);
  }
}
