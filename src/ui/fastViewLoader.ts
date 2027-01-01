/**
 * Awwwards-grade "Plotter Calibration" Custom Preloader for Fast 2D Folio.
 * - Zero lamp! Pure Kyoto Washi drafting sheet with 4 corner tonbo crop marks,
 *   stroke-dashoffset Enso Arch + Gable Elevation draw, tabular 000->100 counter,
 *   and ASCII density rule (· : + = #).
 * - First visit: ~1.45s crisp choreographed handoff with 0.45s overlap into hero.
 * - Repeat loads within same tab (sessionStorage): instant skip (0 ms).
 * - Reduced motion: instant skip (0 ms). Click anywhere to skip immediately.
 */

const INTRO_KEY = 'fv_intro_seen_v2';

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function shouldPlayIntro(): boolean {
  if (typeof window === 'undefined' || prefersReduced()) return false;
  if (new URLSearchParams(window.location.search).get('intro') === '1') return true;
  try {
    return window.sessionStorage.getItem(INTRO_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_KEY, '1');
  } catch {
    /* ignore private storage errors */
  }
}

export function buildPlotterLoaderMarkup(): string {
  return `
    <div class="fv-loader" id="fv-loader" role="status" aria-live="polite" aria-label="Loading Ayush Singh portfolio" hidden>
      <div class="fv-loader-frame" id="fv-loader-frame" aria-hidden="true">
        <span class="fv-lcrop fv-lcrop--tl"></span>
        <span class="fv-lcrop fv-lcrop--tr"></span>
        <span class="fv-lcrop fv-lcrop--bl"></span>
        <span class="fv-lcrop fv-lcrop--br"></span>

        <div class="fv-loader-core">
          <svg class="fv-loader-svg" viewBox="0 0 180 120" fill="none" aria-hidden="true">
            <!-- Ground datum line -->
            <path class="fv-draw fv-draw--1" d="M16 98 H164" stroke="currentColor" stroke-width="1" opacity="0.32" />
            <!-- Minimalist Gabled Ridge Elevation -->
            <path class="fv-draw fv-draw--2" d="M44 98 V58 L90 24 L136 58 V98" stroke="currentColor" stroke-width="1.35" />
            <!-- Left & right drafting ticks -->
            <path class="fv-draw fv-draw--3" d="M90 12 V24 M30 58 H44 M136 58 H150" stroke="currentColor" stroke-width="1" opacity="0.45" />
            <!-- Glowing Cinnabar Hearth / Enso Sun Core -->
            <circle class="fv-draw fv-draw--core" cx="90" cy="68" r="13" stroke="var(--fv-accent)" stroke-width="1.5" />
            <circle class="fv-loader-dot" cx="90" cy="68" r="5" fill="var(--fv-accent)" />
          </svg>

          <div class="fv-loader-brand">AYUSH SINGH</div>
          <div class="fv-loader-meta">
            <span id="fv-loader-stage">CALIBRATING SHEET</span>
            <span id="fv-loader-count">000</span>
          </div>
          <div class="fv-loader-ascii" id="fv-loader-ascii" aria-hidden="true">················</div>
        </div>
      </div>
      <span class="fv-loader-skip" aria-hidden="true">CLICK TO SKIP</span>
    </div>
  `;
}

export function playPlotterLoader(root: HTMLElement, onReveal: () => void): () => void {
  const el = root.querySelector<HTMLElement>('#fv-loader');
  if (!el || !shouldPlayIntro()) {
    onReveal();
    return () => {};
  }

  markIntroSeen();
  const countEl = el.querySelector<HTMLElement>('#fv-loader-count');
  const stageEl = el.querySelector<HTMLElement>('#fv-loader-stage');
  const asciiEl = el.querySelector<HTMLElement>('#fv-loader-ascii');

  el.hidden = false;
  el.classList.remove('is-exit');
  document.documentElement.classList.add('fv-modal-open');

  let done = false;
  let rafId = 0;
  let exitTimer = 0;
  const start = performance.now();
  const TOTAL_MS = 1020; // crisp 0->100 calibration; 450ms overlapping exit => ~1.47s total!
  const ramp = ['·', ':', '+', '=', '#'];

  const finish = (instant = false) => {
    if (done) return;
    done = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.clearTimeout(exitTimer);
    if (instant) {
      el.hidden = true;
      document.documentElement.classList.remove('fv-modal-open');
      onReveal();
      return;
    }
    el.classList.add('is-exit');
    // Overlap Rule: reveal hero & start entrance 380ms BEFORE curtain finishes clearing!
    window.setTimeout(() => {
      document.documentElement.classList.remove('fv-modal-open');
      onReveal();
    }, 120);
    window.setTimeout(() => {
      el.hidden = true;
    }, 520);
  };

  el.addEventListener('click', () => finish(true), { once: true });

  const tick = (now: number) => {
    if (done) return;
    const raw = Math.min(1, (now - start) / TOTAL_MS);
    // Weighted cubic easeInOutQuart pacing
    const eased = raw < 0.5 ? 8 * raw * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 4) / 2;
    const pct = Math.round(eased * 100);
    if (countEl) countEl.textContent = String(pct).padStart(3, '0');
    if (stageEl) {
      stageEl.textContent = pct >= 95 ? 'READY' : pct >= 55 ? 'INKING MONOLITH' : 'CALIBRATING SHEET';
    }
    if (asciiEl) {
      const cells = 16;
      const filled = eased * cells;
      let out = '';
      for (let i = 0; i < cells; i++) {
        const d = Math.max(0, Math.min(1, filled - i));
        out += ramp[Math.min(ramp.length - 1, Math.floor(d * (ramp.length - 0.01)))] ?? '·';
      }
      asciiEl.textContent = out;
    }
    if (raw < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      // Wait briefly for webfonts (capped so slow network never traps!)
      void Promise.race([
        document.fonts?.ready ?? Promise.resolve(),
        new Promise((r) => window.setTimeout(r, 260)),
      ]).then(() => finish(false));
    }
  };

  rafId = requestAnimationFrame(tick);
  // Hard safety ceiling so loader can never trap a visitor
  exitTimer = window.setTimeout(() => finish(false), 2400);

  return () => {
    done = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.clearTimeout(exitTimer);
    document.documentElement.classList.remove('fv-modal-open');
  };
}
