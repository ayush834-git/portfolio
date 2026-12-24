import './styles/main.css';
import { PORTFOLIO, validatePortfolioConfig } from './config/portfolio.ts';
import { createCabinExperience, type ExperienceController } from './scene/experience.ts';
import { isWebGLAvailable } from './scene/renderer.ts';
import { ChaptersOverlay } from './ui/ChaptersOverlay.ts';
import { Hud } from './ui/Hud.ts';
import { Preloader } from './ui/Preloader.ts';
import { ProjectDrawer } from './ui/ProjectDrawer.ts';

function showToast(message: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  window.clearTimeout(Number(el.dataset.timer || '0'));
  const timer = window.setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2400);
  el.dataset.timer = String(timer);
}

function copyEmail(email: string): void {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard
      .writeText(email)
      .then(() => showToast(`Copied ${email}`))
      .catch(() => showToast(email));
  } else {
    showToast(email);
  }
}

function setupDebugPanel(
  controller: ExperienceController
): ((p: number, label: string, fps?: number, calls?: number, tris?: number) => void) | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get('debug') !== '1') return null;

  const panel = document.getElementById('debug-panel');
  if (!panel) return null;
  panel.hidden = params.get('clean') === '1';
  panel.innerHTML = `
    <div id="debug-readout">t=0.00 · Golden Hour</div>
    <div id="debug-perf" style="opacity:0.75;margin-top:0.25rem;">fps=— · dc=— · tris=—</div>
    <input id="debug-scrubber" type="range" min="0" max="1" step="0.002" value="0" aria-label="Debug scroll progress" />
  `;
  const scrubber = panel.querySelector<HTMLInputElement>('#debug-scrubber')!;
  const readout = panel.querySelector<HTMLElement>('#debug-readout')!;
  const perf = panel.querySelector<HTMLElement>('#debug-perf')!;
  const initialT = params.get('t');
  if (initialT !== null && Number.isFinite(Number(initialT))) {
    const tVal = Math.max(0, Math.min(1, Number(initialT)));
    scrubber.value = String(tVal);
    controller.setProgressManual(tVal);
  }
  scrubber.addEventListener('input', () => {
    controller.setProgressManual(Number(scrubber.value));
  });

  return (p: number, label: string, fps = 0, calls = 0, tris = 0) => {
    readout.textContent = `t=${p.toFixed(3)} · ${label}`;
    perf.textContent = `fps=${Math.round(fps)} · dc=${calls} · tris=${Math.round(tris / 1000)}k`;
    if (document.activeElement !== scrubber) {
      scrubber.value = String(p);
    }
  };
}

function boot(): void {
  const configErrors = validatePortfolioConfig(PORTFOLIO);
  if (configErrors.length > 0) {
    console.error('[portfolio] Invalid config:', configErrors);
  }

  document.title = `${PORTFOLIO.owner.name} — Timber & Code`;

  if (!PORTFOLIO.sceneOptions.enableFilmGrain) {
    document.querySelector('.film-grain')?.remove();
  }

  const preloader = new Preloader(PORTFOLIO.owner.name);
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const scrollTrack = document.getElementById('scroll-track');

  let experience: ExperienceController | null = null;
  let updateDebug: ((p: number, label: string, fps?: number, calls?: number, tris?: number) => void) | null = null;

  const drawer = new ProjectDrawer((locked) => {
    experience?.setScrollLocked(locked);
  });

  const navigate = (progress: number) => {
    if (experience) {
      experience.scrollToProgress(progress);
    } else if (scrollTrack) {
      const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
      window.scrollTo({ top: progress * maxScroll, behavior: 'smooth' });
    }
  };

  const hud = new Hud(
    PORTFOLIO,
    navigate,
    () => experience?.toggleExploreMode(),
    (moodId) => experience?.setMoodPreset(moodId)
  );
  const overlay = new ChaptersOverlay(PORTFOLIO, {
    onScrollTo: navigate,
    onOpenProject: (project, trigger) => drawer.open(project, trigger),
    onCopyEmail: () => copyEmail(PORTFOLIO.owner.email),
  });
  overlay.update(0);

  if (!canvas || !scrollTrack || !isWebGLAvailable()) {
    const fallback = document.getElementById('webgl-fallback');
    if (fallback) fallback.hidden = false;
    document.body.dataset.themeMode = 'dark';
    preloader.hide();

    // Keep full portfolio browsable via native scroll even without WebGL
    window.addEventListener(
      'scroll',
      () => {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const p = Math.max(0, Math.min(1, window.scrollY / max));
        overlay.update(p);
      },
      { passive: true }
    );
    return;
  }

  try {
    experience = createCabinExperience(
      canvas,
      scrollTrack,
      PORTFOLIO,
      (frame) => {
        hud.update(frame);
        overlay.update(frame.progress);
        updateDebug?.(
          frame.progress,
          frame.mode === 'explore' ? `Explore · ${frame.moodId}` : frame.mood.label,
          frame.fps,
          frame.stats.drawCalls,
          frame.stats.triangles
        );
      },
      () => preloader.hide(),
      (pct, message) => preloader.setProgress(pct, message)
    );
    updateDebug = setupDebugPanel(experience);

    // Optional keyboard chapter navigation when drawer is closed
    window.addEventListener('beforeunload', () => {
      drawer.destroy();
      experience?.destroy();
    });
  } catch (err) {
    console.error('[scene] Failed to boot WebGL experience; activating fallback.', err);
    const fallback = document.getElementById('webgl-fallback');
    if (fallback) fallback.hidden = false;
    document.body.dataset.themeMode = 'dark';
    preloader.hide();
  }
}

boot();
