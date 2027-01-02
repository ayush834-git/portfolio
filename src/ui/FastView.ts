import '../styles/fastView.css';
import { BLOG_ENTRIES } from '../config/blog.ts';
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { PORTFOLIO, type ProjectItem } from '../config/portfolio.ts';
import {
  BRAILLE_COLOPHON_MARK,
  renderBayerProofCanvas,
  renderCircularAsciiPortrait,
  type AsciiTheme,
} from './fastViewAscii.ts';
import { buildPlotterLoaderMarkup, playPlotterLoader } from './fastViewLoader.ts';
import { MONOLITH_LABELS, MonolithHero, type MonolithForm } from './fastViewMonolith.ts';
import {
  FastViewMotion,
  get2dPlateUrl,
  hankoBtnMarkup,
  runViewTransition,
  slotLinkMarkup,
  splitWordsMarkup,
} from './fastViewMotion.ts';
import { FastViewOverlays } from './fastViewOverlays.ts';
import {
  PALETTE_SYSTEMS,
  applyPigmentVars,
  applyPigmentWithWipe,
  getInitialState,
  resolvePigment,
  savePaletteState,
  type PalettePolarity,
  type PaletteSystemId,
  type Pigment,
} from './fastViewPigments.ts';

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

function bracketCornersMarkup(): string {
  return `<span class="fv-bcorner fv-bcorner--tl" aria-hidden="true"></span><span class="fv-bcorner fv-bcorner--tr" aria-hidden="true"></span><span class="fv-bcorner fv-bcorner--bl" aria-hidden="true"></span><span class="fv-bcorner fv-bcorner--br" aria-hidden="true"></span>`;
}

/** Organic hand-carved vermilion Hanko seal SVG (static irregular perimeter, zero fake kanji). */
function hankoSealSvg(): string {
  return `<span class="fv-hanko-seal" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><path d="M12,7 C24,5.5 41,6.2 52,8.5 C57.2,10 58,23 57.5,35 C57,46 56,55.2 51,56.5 C39,58.2 22,57.8 11,55.8 C6.5,54.8 5.8,43 6.2,31 C6.6,19 7.2,8.4 12,7 Z" fill="var(--fv-accent)"/><path d="M31,5 L32,8 M57,28 L54,29 M14,57 L15,54" stroke="var(--fv-bg)" stroke-width="1.6" opacity="0.72"/><text x="32" y="40" text-anchor="middle" fill="var(--fv-accent-ink)" font-family="Clash Display, sans-serif" font-size="22" font-weight="600" letter-spacing="0.02em">AS</text></svg></span>`;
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
  'GLSL RAYMARCH',
  'BAYER 8×8 DITHER',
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
 * Kyoto Washi & Cinnabar Edition v2 — Standalone Flagship Fast 2D Portfolio.
 * - Custom Plotter Calibration Awwwards Loader (0 lamp, sessionStorage repeat-skip)
 * - Standalone 100dvh interactive WebGL2 Bayer-Dithered Raymarched SDF Monolith hero (0 KB Three.js)
 * - Cohesive "Fold, Punch, Rule, Seal" custom button geometry family
 */
export class FastView {
  private readonly root: HTMLElement | null;
  private mounted = false;
  private workMode: 'plates' | 'index' = 'plates';
  private archiveMode: 'strip' | 'sheet' = 'strip';
  private activeStripIdx = 3; // Highlight Invenza'26 3rd-place winner frame by default!
  private systemId: PaletteSystemId = 'S01';
  private polarity: PalettePolarity = 'dark';
  private pigment: Pigment = resolvePigment('S01', 'dark');
  private theme: AsciiTheme = 'dark';
  private menuOpen = false;
  private activeShojiIdx = 1;
  private shojiReturnFocus: HTMLElement | null = null;
  private clockTimer: number | null = null;
  private motion: FastViewMotion | null = null;
  private overlays: FastViewOverlays | null = null;
  private monolith: MonolithHero | null = null;
  private stopLoader: (() => void) | null = null;
  private tetherRaf = 0;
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
    const init = getInitialState();
    this.systemId = init.systemId;
    this.polarity = init.polarity;
    this.pigment = resolvePigment(this.systemId, this.polarity);
    this.theme = this.polarity;
  }

  private applyPalette(systemId: PaletteSystemId, polarity: PalettePolarity, triggerEl?: HTMLElement | null): void {
    if (systemId === this.systemId && polarity === this.polarity) return;
    const next = resolvePigment(systemId, polarity);
    void applyPigmentWithWipe(triggerEl ?? null, () => {
      this.systemId = systemId;
      this.polarity = polarity;
      this.pigment = next;
      this.theme = polarity;
      applyPigmentVars(next);
      savePaletteState(systemId, polarity);
      this.monolith?.setPigment(next, true);
      this.motion?.setTheme(polarity, next);
      this.syncPigmentUI(next);
      this.root?.querySelectorAll<HTMLElement>('.fv-proof-active').forEach((wrap) => {
        const img = wrap.querySelector<HTMLImageElement>('img');
        const cv = wrap.querySelector<HTMLCanvasElement>('.fv-proof-canvas');
        if (img && cv) {
          renderBayerProofCanvas(img, cv, polarity, {
            paper: next.hex.bg,
            ink: next.hex.ink,
            accent: next.hex.accent,
          });
        }
      });
      this.paintAsciiPortrait(next);
    });
  }

  private syncPigmentUI(p: Pigment): void {
    const dock = this.root?.querySelector<HTMLElement>('#fv-pigment-dock');
    dock?.querySelectorAll<HTMLButtonElement>('[data-fv-system]').forEach((btn) => {
      const sid = btn.dataset.fvSystem as PaletteSystemId;
      const sys = PALETTE_SYSTEMS.find((s) => s.id === sid);
      if (sys) {
        const m = sys[p.polarity];
        btn.style.setProperty('--sw-bg', m.bg);
        btn.style.setProperty('--sw-acc', m.accent);
      }
      const active = sid === p.systemId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const modeBtn = this.root?.querySelector<HTMLButtonElement>('#fv-mode-toggle');
    if (modeBtn) {
      const isLight = p.polarity === 'light';
      modeBtn.setAttribute('aria-pressed', String(isLight));
      modeBtn.setAttribute('aria-label', isLight ? `Switch ${p.name} to dark mode` : `Switch ${p.name} to light mode`);
      const lbl = modeBtn.querySelector('.fv-theme-label');
      if (lbl) lbl.textContent = isLight ? 'Dark' : 'Light';
    }
    const readout = this.root?.querySelector('#fv-pigment-readout');
    if (readout) readout.textContent = p.shortName;
  }

  public show(): void {
    if (!this.root) return;
    applyPigmentVars(this.pigment);
    if (!this.mounted) {
      this.render();
      this.mounted = true;
    }
    document.documentElement.classList.add('is-fast-2d', 'fv-motion-ready');
    document.documentElement.classList.remove('lenis-stopped');
    document.body.classList.add('is-fast-2d');
    document.body.style.overflow = '';
    this.root.hidden = false;
    window.addEventListener('keydown', this.onKeyDownBound);
    this.motion?.setTheme(this.theme, this.pigment);
    this.motion?.attach();
    this.motion?.syncModePill(this.workMode);
    this.syncPigmentUI(this.pigment);
    this.monolith?.start();
    this.paintAsciiPortrait(this.pigment);
    this.clockTimer = window.setInterval(() => {
      const clock = this.root?.querySelector('#fv-clock');
      if (clock) clock.textContent = `HYD · ${getHyderabadTime()} IST`;
    }, 30_000);
    window.scrollTo({ top: 0, behavior: 'auto' });

    const hero = this.root.querySelector<HTMLElement>('#fv-hero-stage');
    hero?.classList.remove('is-revealed');
    this.stopLoader?.();
    this.stopLoader = playPlotterLoader(this.root, () => {
      hero?.classList.add('is-revealed');
    });
  }

  public hide(): void {
    if (!this.root) return;
    this.stopLoader?.();
    this.stopLoader = null;
    if (this.tetherRaf) {
      cancelAnimationFrame(this.tetherRaf);
      this.tetherRaf = 0;
    }
    this.overlays?.close();
    this.setShojiMenu(false);
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.motion?.detach();
    this.monolith?.destroy();
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    document.documentElement.classList.remove('is-fast-2d', 'fv-motion-ready');
    document.body.classList.remove('is-fast-2d');
    this.root.hidden = true;
  }

  private render(): void {
    if (!this.root) return;
    const { owner, hero, about, projects, capabilities, process, contact } = PORTFOLIO;
    const bonusEntries = BLOG_ENTRIES.filter((b) => b.tag === 'AniSpin' || b.tag === 'Forma');
    const marqueeHalf = TICKER_ITEMS.map((item) => `<span class="fv-marquee-item">${esc(item)}</span>`).join('');
    const gh = owner.socials.find((s) => s.label.toLowerCase() === 'github');
    const li = owner.socials.find((s) => s.label.toLowerCase() === 'linkedin');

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
        ${buildPlotterLoaderMarkup()}
        <a class="fv-skip-link" href="#fv-work">Skip to selected work</a>
        <div class="fv-progress-track" aria-hidden="true">
          <div class="fv-progress-bar" id="fv-progress-bar"></div>
        </div>

        <header class="fv-header" id="fv-header">
          <div class="fv-shell fv-header-inner">
            <div class="fv-brand-group">
              <a class="fv-wordmark" href="#fv-top">
                ${hankoSealSvg()}
                <span>${esc(owner.name)}</span>
              </a>
              <span class="fv-clock" id="fv-clock">HYD · ${esc(getHyderabadTime())} IST</span>
            </div>

            <div class="fv-header-right">
              <div class="fv-pigment-dock" id="fv-pigment-dock" role="group" aria-label="Color systems (light and dark)">
                <div class="fv-pigment-strip">
                  ${PALETTE_SYSTEMS.map(
                    (s) => {
                      const m = s[this.polarity];
                      const active = s.id === this.systemId;
                      return `
                    <button
                      type="button"
                      class="fv-swatch ${active ? 'is-active' : ''}"
                      data-fv-system="${esc(s.id)}"
                      style="--sw-bg:${esc(m.bg)};--sw-acc:${esc(m.accent)};"
                      aria-pressed="${active ? 'true' : 'false'}"
                      aria-label="${esc(s.id)} ${esc(s.name)}"
                      title="${esc(s.id)} · ${esc(s.name)}"
                    ></button>`;
                    }
                  ).join('')}
                </div>
                <span class="fv-pigment-readout" id="fv-pigment-readout" aria-hidden="true">${esc(this.pigment.shortName)}</span>
              </div>

              <button
                type="button"
                class="fv-quiet-mode"
                id="fv-mode-toggle"
                aria-pressed="${this.polarity === 'light' ? 'true' : 'false'}"
                aria-label="${this.polarity === 'light' ? `Switch ${esc(this.pigment.name)} to dark mode` : `Switch ${esc(this.pigment.name)} to light mode`}"
                title="Toggle Light / Dark mode (T)"
              >
                <span class="fv-theme-label">${this.polarity === 'light' ? 'Dark' : 'Light'}</span>
              </button>

              <button
                type="button"
                class="fv-bracket-btn"
                id="fv-menu-toggle"
                aria-expanded="false"
                aria-controls="fv-shoji-menu"
              >
                ${bracketCornersMarkup()}
                ${slotLinkMarkup('Menu [06]', esc)}
              </button>

              <span class="fv-shape-wrap">
                <button type="button" class="fv-ticket fv-magnetic" data-fv-enter3d data-fv-cursor="3D CABIN ↗">
                  <span>3D<span class="fv-ticket-sub"> Cabin</span></span>
                  <span class="fv-ticket-sep" aria-hidden="true"></span>
                  <span aria-hidden="true">↗</span>
                </button>
              </span>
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
                  ${hankoSealSvg()}
                  <span>${esc(owner.name)}</span>
                </a>
                <span class="fv-eyebrow fv-eyebrow--muted">FOLIO INDEX · 2026</span>
              </div>
              <div class="fv-header-right">
                <span class="fv-shoji-kbd" aria-hidden="true">[ESC]</span>
                <button type="button" class="fv-bracket-btn" id="fv-shoji-close" aria-label="Close navigation menu">
                  ${bracketCornersMarkup()}
                  Close ×
                </button>
              </div>
            </div>

            <div class="fv-shoji-body">
              <nav class="fv-shoji-nav" aria-label="Portfolio sections">
                ${this.shojiItems
                  .map(
                    (item, i) => `
                    <a
                      href="#${item.id}"
                      class="fv-shoji-item ${i === this.activeShojiIdx ? 'is-active' : ''}"
                      data-fv-shoji-link
                      data-fv-shoji-idx="${i}"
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
                    <span class="fv-fact-v">Software Eng. Internships</span>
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
            <!-- ── 00 / Pure 100dvh Hero — Bayer-Dithered Raymarched SDF Monolith ── -->
            <section class="fv-hero-stage" id="fv-hero-stage" aria-label="Introduction">
              <canvas
                class="fv-monolith-canvas"
                id="fv-monolith-canvas"
                data-fv-cursor="CLICK TO MORPH"
                role="img"
                aria-label="Interactive Bayer-dithered 3D sculpture morphing between an Enso arch, fluted torus, and gabled cabin. Click to morph."
              ></canvas>

              <div class="fv-shell fv-hero-overlay">
                <div class="fv-hero-center">
                  <span class="fv-hero-eyebrow">${esc(hero.eyebrow)}</span>
                  <h1 class="fv-display-title">
                    <span class="fv-clip-line"><span style="--fv-d:0ms;">${esc(hero.headlinePrefix)}</span></span>
                    <span class="fv-clip-line"><span style="--fv-d:90ms;" class="fv-accent-word">${esc(hero.headlineItalic)}</span></span>
                  </h1>
                  <p class="fv-hero-lead">${esc(hero.subline)}</p>

                  <div class="fv-hero-cta-row">
                    <span class="fv-shape-wrap">
                      <a class="fv-dogear fv-magnetic" href="#fv-work">Selected Work ↓</a>
                    </span>
                    ${
                      owner.resumeUrl
                        ? `<span class="fv-shape-wrap"><a class="fv-hangtag" href="${esc(owner.resumeUrl)}" target="_blank" rel="noreferrer">Resume PDF ↗</a></span>`
                        : ''
                    }
                  </div>
                </div>

                <div class="fv-hero-foot">
                  <div class="fv-hero-foot-left">
                    <span class="fv-hero-index-tag">01 / 06</span>
                    <a class="fv-tether" id="fv-hero-tether" href="#fv-about">
                      <span>Scroll</span>
                      <svg class="fv-tether-svg" width="52" height="20" viewBox="0 0 52 20" aria-hidden="true">
                        <path class="fv-tether-line" id="fv-tether-line" d="M 0,10 Q 24,10 46,10" />
                        <circle class="fv-tether-dot" cx="47" cy="10" r="2.6" />
                      </svg>
                    </a>
                  </div>

                  <div class="fv-form-switcher" role="group" aria-label="Morph hero sculpture">
                    ${MONOLITH_LABELS.map(
                      (lbl, i) => `
                      <button
                        type="button"
                        class="fv-form-chip ${i === 1 ? 'is-active' : ''}"
                        data-fv-form="${i}"
                        aria-pressed="${i === 1 ? 'true' : 'false'}"
                      >${esc(lbl)}</button>`
                    ).join('')}
                  </div>
                </div>
              </div>
            </section>

            <!-- Hairline Facts Ledger + Bespoke Fold/Stamp/Punch Dispatch Trio -->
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

                <div class="fv-dispatch-trio" aria-label="Direct contact links">
                  <!-- 01 · Perforated Correspondence Stamp Ticket (Click copies w/ Hanko seal slam, right stub opens mail) -->
                  <div class="fv-dp fv-dp--mail">
                    <button
                      type="button"
                      class="fv-dp-mail-btn"
                      id="fv-dispatch-copy-email"
                      data-fv-cursor="COPY EMAIL"
                      aria-label="Copy email address ${esc(owner.email)}"
                    >
                      <span class="fv-dp-top">
                        <span class="fv-dp-k">01 / Correspondence</span>
                        <span class="fv-dp-seal" id="fv-dispatch-stamp" aria-live="polite">Copy</span>
                      </span>
                      <span class="fv-dp-bottom">
                        <span class="fv-dp-title">Email</span>
                        <span class="fv-dp-sub">${esc(owner.email)}</span>
                      </span>
                    </button>
                    <a
                      class="fv-dp-stub"
                      href="mailto:${esc(owner.email)}"
                      data-fv-cursor="OPEN MAIL ↗"
                      aria-label="Open mail client to ${esc(owner.email)}"
                    >
                      <span class="fv-dp-stub-arrow" aria-hidden="true">↗</span>
                      <span class="fv-dp-stub-lbl">Mail</span>
                    </a>
                  </div>

                  <!-- 02 · Origami Dog-Ear Source Plate w/ animated 7x3 commit-matrix ripple -->
                  <a
                    class="fv-dp fv-dp--git"
                    href="${esc(gh?.href ?? 'https://github.com/ayush834-git')}"
                    target="_blank"
                    rel="noreferrer"
                    data-fv-cursor="GITHUB ↗"
                  >
                    <span class="fv-dp-top">
                      <span class="fv-dp-k">02 / Source Code</span>
                      <span class="fv-dp-matrix" aria-hidden="true">${Array.from(
                        { length: 21 },
                        (_, i) => `<i style="--d:${(i % 7) * 32 + Math.floor(i / 7) * 28}ms;--lvl:${(i * 7 + 3) % 4};"></i>`
                      ).join('')}</span>
                    </span>
                    <span class="fv-dp-bottom">
                      <span class="fv-dp-title">GitHub</span>
                      <span class="fv-dp-sub">${esc(gh?.handle ?? '@ayush834-git')} · Repo ↗</span>
                    </span>
                  </a>

                  <!-- 03 · Punched Ema / Studio Pass (swings gently from its lanyard hole!) -->
                  <a
                    class="fv-dp fv-dp--li"
                    href="${esc(li?.href ?? 'https://linkedin.com/in/ayush-singh-214030380')}"
                    target="_blank"
                    rel="noreferrer"
                    data-fv-cursor="LINKEDIN ↗"
                  >
                    <span class="fv-dp-top">
                      <span class="fv-dp-k">03 / Studio Pass</span>
                      <span class="fv-dp-open"><span class="fv-avail-dot" aria-hidden="true"></span>Open</span>
                    </span>
                    <span class="fv-dp-bottom">
                      <span class="fv-dp-title">LinkedIn</span>
                      <span class="fv-dp-sub">in/${esc(li?.handle ?? 'ayush-singh')} · Connect ↗</span>
                    </span>
                  </a>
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

                    <div class="fv-portrait-card" id="fv-portrait-card">
                      <button
                        type="button"
                        class="fv-portrait-btn"
                        id="fv-portrait-toggle"
                        data-fv-cursor="REVEAL PHOTO"
                        aria-pressed="false"
                        aria-label="Toggle circular ASCII portrait and studio photograph of Ayush Singh"
                      >
                        <svg class="fv-portrait-ring" viewBox="0 0 260 260" fill="none" aria-hidden="true">
                          <circle cx="130" cy="130" r="126" stroke="var(--fv-line-strong)" stroke-width="1" stroke-dasharray="2 5" />
                          <circle cx="130" cy="130" r="118" stroke="var(--fv-line)" stroke-width="1" />
                          <path d="M130 0 V10 M130 250 V260 M0 130 H10 M250 130 H260" stroke="var(--fv-ink-3)" stroke-width="1" />
                          <circle cx="130" cy="5" r="3" fill="var(--fv-accent)" />
                        </svg>
                        <span class="fv-portrait-aperture">
                          <img
                            id="fv-portrait-img"
                            src="/ayush-portrait.webp"
                            alt="Ayush Singh"
                            loading="eager"
                            decoding="async"
                          />
                          <canvas id="fv-portrait-canvas" aria-hidden="true"></canvas>
                        </span>
                      </button>
                      <div class="fv-portrait-meta">
                        <span class="fv-portrait-cap">FIG 01 · AYUSH SINGH</span>
                        <span class="fv-portrait-mode" id="fv-portrait-mode">ASCII · HOVER / CLICK</span>
                      </div>
                    </div>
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

            <!-- ── 03 / Lab & Experiments ── -->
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
                            ${b.liveUrl ? `<span class="fv-shape-wrap"><a class="fv-dogear fv-dogear--sm" href="${esc(b.liveUrl)}" target="_blank" rel="noreferrer">Open Live ↗</a></span>` : ''}
                            ${b.repoUrl ? `<span class="fv-shape-wrap"><a class="fv-hangtag fv-hangtag--sm" href="${esc(b.repoUrl)}" target="_blank" rel="noreferrer">GitHub ↗</a></span>` : ''}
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

            <!-- ── 05 / Field Moments Archive (Filmstrip Accordion ↔ 35mm Contact Sheet) ── -->
            <section class="fv-section" id="fv-archive">
              <div class="fv-shell">
                <div class="fv-section-head">
                  <div class="fv-section-head-left">
                    <span class="fv-eyebrow">※ 05 — Unfiltered Archive · 35mm Log</span>
                    <h2 class="fv-h2">Field Moments<span class="fv-h2-count">0${GALLERY_ITEMS.length}</span></h2>
                  </div>
                  <div class="fv-archive-head-right">
                    <p class="fv-section-sub">Hackathon frames &amp; team milestones — hover any slice to unfold or click to inspect.</p>
                    <div class="fv-mode-switch" role="group" aria-label="Archive gallery layout">
                      <span class="fv-mode-thumb" id="fv-archive-thumb" aria-hidden="true"></span>
                      <button type="button" class="fv-mode-btn is-active" data-fv-archive-view="strip" aria-pressed="true">Strip</button>
                      <button type="button" class="fv-mode-btn" data-fv-archive-view="sheet" aria-pressed="false">Sheet</button>
                    </div>
                  </div>
                </div>

                <div id="fv-archive-container">${this.renderArchive()}</div>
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
                  <p class="fv-section-sub" style="margin-bottom:1rem;">Step inside the moonlit cedar log cabin in real-time WebGL2 with spatial ambience.</p>
                  <span class="fv-shape-wrap">
                    <button type="button" class="fv-ticket fv-magnetic" data-fv-enter3d data-fv-cursor="3D WORLD ↗">
                      <span>Launch 3D Cabin</span>
                      <span class="fv-ticket-sep" aria-hidden="true"></span>
                      <span aria-hidden="true">↗</span>
                    </button>
                  </span>
                </div>
              </div>

              <!-- Printer's Colophon -->
              <div class="fv-colophon">
                <div class="fv-colophon-left">
                  <pre class="fv-braille-seal" aria-hidden="true">${esc(BRAILLE_COLOPHON_MARK)}</pre>
                  <div>
                    <div class="fv-colophon-title">Kyoto Washi Folio · © ${new Date().getFullYear()} ${esc(owner.name)}</div>
                    <div class="fv-colophon-sub">WebGL2 Bayer SDF · Zero Three.js · Fold / Punch / Seal</div>
                  </div>
                </div>

                <div class="fv-colophon-mid">
                  <span class="fv-ascii-gauge" id="fv-ascii-gauge" aria-hidden="true">◆···········</span>
                  <span class="fv-colophon-coords" aria-hidden="true">17.38°N · 78.48°E</span>
                </div>

                <button type="button" class="fv-bracket-btn" id="fv-back-top">
                  ${bracketCornersMarkup()}
                  Top ↑
                </button>
              </div>
            </div>
          </footer>
        </div>

        <div class="fv-float-preview" id="fv-float-preview" aria-hidden="true">
          <div class="fv-float-strip" id="fv-float-strip">${floatSlides}</div>
        </div>
        <div class="fv-reticle" id="fv-reticle" aria-hidden="true">
          <span class="fv-reticle-dot" id="fv-reticle-dot"></span>
          <span class="fv-reticle-frame" id="fv-reticle-frame">
            <i class="fv-rc fv-rc--tl"></i><i class="fv-rc fv-rc--tr"></i>
            <i class="fv-rc fv-rc--bl"></i><i class="fv-rc fv-rc--br"></i>
          </span>
          <span class="fv-reticle-hud" id="fv-reticle-hud">
            <span class="fv-reticle-coords" id="fv-reticle-coords">0000·000</span>
            <span class="fv-reticle-tag" id="fv-reticle-tag"></span>
          </span>
        </div>
        <div class="fv-portal-curtain" id="fv-portal-curtain" hidden aria-hidden="true">
          <span class="fv-eyebrow">Entering Cabin</span>
          <div class="fv-portal-line"></div>
        </div>
        <div id="fv-overlay-slot"></div>
      </div>
    `;

    this.motion = new FastViewMotion(this.root);
    const monolithCanvas = this.root.querySelector<HTMLCanvasElement>('#fv-monolith-canvas');
    const heroHost = this.root.querySelector<HTMLElement>('#fv-hero-stage');
    if (monolithCanvas && heroHost) {
      this.monolith = new MonolithHero(monolithCanvas, heroHost, this.pigment, (form) => {
        this.syncFormChips(form);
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
    this.bindArchiveEvents();
    this.bindProofToggles(this.root);
    this.bindPortrait();
    this.bindSilkTether();
  }

  private syncFormChips(form: MonolithForm): void {
    this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-form]').forEach((b) => {
      const active = Number(b.dataset.fvForm) === form;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  private bindSilkTether(): void {
    const tether = this.root?.querySelector<HTMLElement>('#fv-hero-tether');
    const pathEl = this.root?.querySelector<SVGPathElement>('#fv-tether-line');
    if (!tether || !pathEl || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let cy = 10;
    let targetY = 10;
    let vy = 0;
    const step = () => {
      this.tetherRaf = 0;
      vy += (targetY - cy) * 0.16;
      vy *= 0.78;
      cy += vy;
      pathEl.setAttribute('d', `M 0,10 Q 24,${cy.toFixed(2)} 46,10`);
      if (Math.abs(targetY - cy) > 0.05 || Math.abs(vy) > 0.05) {
        this.tetherRaf = requestAnimationFrame(step);
      }
    };
    tether.addEventListener('pointermove', (e) => {
      const r = tether.getBoundingClientRect();
      targetY = 10 + Math.max(-10, Math.min(10, (e.clientY - (r.top + r.height * 0.5)) * 0.7));
      if (!this.tetherRaf) this.tetherRaf = requestAnimationFrame(step);
    });
    tether.addEventListener('pointerleave', () => {
      targetY = 10;
      if (!this.tetherRaf) this.tetherRaf = requestAnimationFrame(step);
    });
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
            <article class="fv-plate ${idx % 2 === 1 ? 'fv-plate--flip' : ''} ${idx === 2 ? 'fv-plate--velora' : ''}">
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
                  <span class="fv-shape-wrap"><button type="button" class="fv-dogear fv-dogear--sm" data-fv-project="${idx}">Case Study →</button></span>
                  ${p.links.live ? `<span class="fv-shape-wrap"><a class="fv-hangtag fv-hangtag--sm" href="${esc(p.links.live)}" target="_blank" rel="noreferrer">Live ↗</a></span>` : ''}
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

  private paintAsciiPortrait(pigment: Pigment = this.pigment): void {
    const img = this.root?.querySelector<HTMLImageElement>('#fv-portrait-img');
    const cv = this.root?.querySelector<HTMLCanvasElement>('#fv-portrait-canvas');
    if (!img || !cv) return;
    const cols = { paper: pigment.hex.bg, ink: pigment.hex.ink };
    if (img.complete && img.naturalWidth > 0) {
      renderCircularAsciiPortrait(img, cv, pigment.polarity, cols);
    } else {
      img.addEventListener(
        'load',
        () => renderCircularAsciiPortrait(img, cv, this.pigment.polarity, { paper: this.pigment.hex.bg, ink: this.pigment.hex.ink }),
        { once: true }
      );
    }
  }

  private bindPortrait(): void {
    const btn = this.root?.querySelector<HTMLButtonElement>('#fv-portrait-toggle');
    const card = this.root?.querySelector<HTMLElement>('#fv-portrait-card');
    const modeEl = this.root?.querySelector<HTMLElement>('#fv-portrait-mode');
    this.paintAsciiPortrait();
    if (!btn || !card) return;
    btn.addEventListener('click', () => {
      const showingPhoto = !card.classList.contains('is-photo');
      card.classList.toggle('is-photo', showingPhoto);
      btn.setAttribute('aria-pressed', String(showingPhoto));
      btn.dataset.fvCursor = showingPhoto ? 'SHOW ASCII' : 'REVEAL PHOTO';
      if (modeEl) modeEl.textContent = showingPhoto ? 'PHOTO · CLICK FOR ASCII' : 'ASCII · HOVER / CLICK';
    });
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
            renderBayerProofCanvas(img, cv, this.pigment.polarity, {
              paper: this.pigment.hex.bg,
              ink: this.pigment.hex.ink,
              accent: this.pigment.hex.accent,
            });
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

    // Curated Atlas dual-mode system dock (blends into active palette at rest)
    const pigmentDock = this.root.querySelector<HTMLElement>('#fv-pigment-dock');
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-system]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        if (isCoarse && pigmentDock && !pigmentDock.classList.contains('is-open')) {
          e.preventDefault();
          pigmentDock.classList.add('is-open');
          return;
        }
        const sid = btn.dataset.fvSystem as PaletteSystemId;
        this.applyPalette(sid, this.polarity, btn);
        pigmentDock?.classList.remove('is-open');
      });
    });
    if (isCoarse && pigmentDock) {
      document.addEventListener('click', (e) => {
        if (!pigmentDock.contains(e.target as Node)) {
          pigmentDock.classList.remove('is-open');
        }
      });
    }

    // Quiet Light / Dark polarity switch within the active system
    const modeBtn = this.root.querySelector<HTMLButtonElement>('#fv-mode-toggle');
    modeBtn?.addEventListener('click', () => {
      this.applyPalette(this.systemId, this.polarity === 'dark' ? 'light' : 'dark', modeBtn);
    });

    // Hero Monolith click-to-morph + direct form chips
    this.root.querySelector('#fv-monolith-canvas')?.addEventListener('click', () => {
      this.monolith?.cycleForm();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-form]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const idx = Number(chip.dataset.fvForm) as MonolithForm;
        if (idx === 0 || idx === 1 || idx === 2) this.monolith?.setForm(idx);
      });
    });

    // Shoji Curtain Menu triggers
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

    // Tactile Hanko COPIED Stamp (both top Dispatch card & footer monumental email row)
    const triggerEmailCopy = (hostEl: HTMLElement | null, stampEl: HTMLElement | null, defaultText: string) => {
      this.motion?.clearCursorPill();
      this.cb.onCopyEmail(PORTFOLIO.owner.email);
      hostEl?.classList.remove('is-copied');
      if (hostEl) void hostEl.offsetWidth;
      hostEl?.classList.add('is-copied');
      if (stampEl) {
        stampEl.textContent = 'COPIED ✓';
        window.setTimeout(() => {
          if (stampEl.isConnected) {
            hostEl?.classList.remove('is-copied');
            stampEl.textContent = defaultText;
          }
        }, 2200);
      }
    };

    const dispatchCopyBtn = this.root.querySelector<HTMLElement>('#fv-dispatch-copy-email');
    dispatchCopyBtn?.addEventListener('click', () => {
      const host = dispatchCopyBtn.closest<HTMLElement>('.fv-dp--mail');
      const stamp = this.root?.querySelector<HTMLElement>('#fv-dispatch-stamp') ?? null;
      this.motion?.clearCursorPill();
      this.cb.onCopyEmail(PORTFOLIO.owner.email);
      host?.classList.remove('is-copied');
      if (host) void host.offsetWidth;
      host?.classList.add('is-copied');
      if (stamp) {
        stamp.textContent = 'COPIED';
        window.setTimeout(() => {
          if (stamp.isConnected) {
            host?.classList.remove('is-copied');
            stamp.textContent = 'Copy';
          }
        }, 2200);
      }
    });

    const emailBtn = this.root.querySelector<HTMLElement>('#fv-copy-email');
    emailBtn?.addEventListener('click', () => {
      triggerEmailCopy(emailBtn, this.root?.querySelector<HTMLElement>('#fv-copy-stamp') ?? null, 'Copy');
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

    // Archive Strip / Contact Sheet sliding toggle with View Transitions
    this.root.querySelectorAll<HTMLButtonElement>('[data-fv-archive-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.fvArchiveView === 'sheet' ? 'sheet' : 'strip';
        if (next === this.archiveMode) return;
        this.archiveMode = next;
        const thumb = this.root?.querySelector<HTMLElement>('#fv-archive-thumb');
        if (thumb) {
          thumb.style.transform = next === 'sheet' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
        }
        this.root?.querySelectorAll<HTMLButtonElement>('[data-fv-archive-view]').forEach((b) => {
          const active = b.dataset.fvArchiveView === next;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const container = this.root?.querySelector<HTMLElement>('#fv-archive-container');
        if (container) {
          void runViewTransition(() => {
            container.innerHTML = this.renderArchive();
            this.bindArchiveEvents();
          });
        }
      });
    });
  }

  private renderArchive(): string {
    // Per-frame focal points so people, signs, and certificates stay properly framed in both Strip and Sheet modes.
    const focalPos = ['center 74%', 'center 46%', 'center 68%', 'center 42%'];
    const sprockets = '<div class="fv-sprockets" aria-hidden="true">' + '<i></i>'.repeat(18) + '</div>';
    if (this.archiveMode === 'sheet') {
      return `
        <div class="fv-csheet">
          <div class="fv-csheet-meta" aria-hidden="true">
            <span>ROLL 026 · HYDERABAD FIELD LOG</span>
            <span>400 ISO · UNFILTERED · NON-COMMERCIAL</span>
          </div>
          <div class="fv-csheet-grid">
            ${GALLERY_ITEMS.map((g, idx) => {
              const isKeep = idx === 3;
              const objPos = focalPos[idx] ?? 'center 40%';
              return `
                <button
                  type="button"
                  class="fv-csheet-frame ${isKeep ? 'is-keep' : ''}"
                  data-fv-gallery="${idx}"
                  data-fv-cursor="INSPECT PRINT"
                  aria-label="Inspect ${esc(g.title)}"
                >
                  <span class="fv-csheet-edge" aria-hidden="true">
                    <span>FRAME 0${idx + 1}A</span>
                    <span>${isKeep ? '★ KEEP · 3RD' : esc(g.year).toUpperCase()}</span>
                  </span>
                  <span class="fv-csheet-mat">
                    <span class="fv-csheet-crop fv-csheet-crop--tl" aria-hidden="true"></span>
                    <span class="fv-csheet-crop fv-csheet-crop--br" aria-hidden="true"></span>
                    <img data-fv-vt-gal="${idx}" src="${esc(g.imageUrl)}" alt="${esc(g.title)}" style="object-position:${objPos};" loading="lazy" decoding="async" />
                  </span>
                  <span class="fv-csheet-caption">
                    <span class="fv-csheet-title">${esc(g.shortTitle)}</span>
                    <span class="fv-csheet-sub">${esc(g.title)}</span>
                  </span>
                </button>`;
            }).join('')}
          </div>
        </div>`;
    }

    return `
      <div class="fv-filmstrip-shell">
        ${sprockets}
        <div class="fv-filmstrip" id="fv-filmstrip" role="list">
          ${GALLERY_ITEMS.map((g, idx) => {
            const isActive = idx === this.activeStripIdx;
            const isKeep = idx === 3;
            const objPos = focalPos[idx] ?? 'center 40%';
            return `
              <button
                type="button"
                role="listitem"
                class="fv-strip-slice ${isActive ? 'is-active' : ''}"
                data-fv-gallery="${idx}"
                data-fv-strip-idx="${idx}"
                data-fv-cursor="INSPECT 0${idx + 1}A"
                aria-label="Inspect ${esc(g.title)}"
              >
                <img data-fv-vt-gal="${idx}" src="${esc(g.imageUrl)}" alt="${esc(g.title)}" style="object-position:${objPos};" loading="lazy" decoding="async" />
                <span class="fv-strip-shade" aria-hidden="true"></span>
                <span class="fv-strip-spine" aria-hidden="true">
                  <span class="fv-strip-num">0${idx + 1}A</span>
                  <span class="fv-strip-vname">${esc(g.shortTitle)}</span>
                </span>
                <span class="fv-strip-info">
                  <span class="fv-strip-kicker">FRAME 0${idx + 1}A · ${esc(g.year).toUpperCase()}${isKeep ? ' · ★ 3RD PLACE' : ''}</span>
                  <span class="fv-strip-title">${esc(g.shortTitle)}</span>
                  <span class="fv-strip-sub">${esc(g.title)}</span>
                </span>
              </button>`;
          }).join('')}
        </div>
        ${sprockets}
      </div>`;
  }

  private bindArchiveEvents(): void {
    const container = this.root?.querySelector<HTMLElement>('#fv-archive-container');
    if (!container) return;

    const slices = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-fv-strip-idx]'));
    const activateSlice = (idx: number) => {
      if (this.activeStripIdx === idx) return;
      this.activeStripIdx = idx;
      slices.forEach((s) => s.classList.toggle('is-active', Number(s.dataset.fvStripIdx) === idx));
    };

    slices.forEach((slice) => {
      const idx = Number(slice.dataset.fvStripIdx);
      slice.addEventListener('pointerenter', () => activateSlice(idx));
      slice.addEventListener('focus', () => activateSlice(idx));
    });

    container.querySelectorAll<HTMLButtonElement>('[data-fv-gallery]').forEach((btn) => {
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
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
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
    if (e.key === ']' && !this.overlays?.isOpen()) {
      const idx = PALETTE_SYSTEMS.findIndex((s) => s.id === this.systemId);
      const nextSys = PALETTE_SYSTEMS[(idx + 1) % PALETTE_SYSTEMS.length]!;
      const btn = this.root?.querySelector<HTMLElement>(`[data-fv-system="${nextSys.id}"]`);
      this.applyPalette(nextSys.id, this.polarity, btn ?? null);
      return;
    }
    if ((e.key === 't' || e.key === 'T') && !this.overlays?.isOpen()) {
      const btn = this.root?.querySelector<HTMLElement>('#fv-mode-toggle');
      this.applyPalette(this.systemId, this.polarity === 'dark' ? 'light' : 'dark', btn ?? null);
      return;
    }
    this.overlays?.handleKey(e);
  }
}
