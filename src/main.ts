import './styles/main.css';
import { BLOG_ENTRIES } from './config/blog.ts';
import { GALLERY_ITEMS } from './config/gallery.ts';
import { PORTFOLIO, validatePortfolioConfig } from './config/portfolio.ts';
import { createCabinExperience, type ExperienceController } from './scene/experience.ts';
import { isWebGLAvailable } from './scene/renderer.ts';
import { ChaptersOverlay } from './ui/ChaptersOverlay.ts';
import { ContentModal } from './ui/ContentModal.ts';
import { CabinCursor } from './ui/Cursor.ts';
import { Hud } from './ui/Hud.ts';
import { PhonographPlayer } from './ui/PhonographPlayer.ts';
import { Preloader } from './ui/Preloader.ts';
import { ProjectDrawer } from './ui/ProjectDrawer.ts';

function showToast(message: string, durationMs = 2800): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  window.clearTimeout(Number(el.dataset.timer || '0'));
  const timer = window.setTimeout(() => {
    el.classList.remove('is-visible');
  }, durationMs);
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

function handleResumeClick(): void {
  if (PORTFOLIO.owner.resumeUrl) {
    window.open(PORTFOLIO.owner.resumeUrl, '_blank', 'noreferrer');
  } else {
    showToast('Drop public/resume.pdf and set owner.resumeUrl to enable download');
  }
}

function setupDebugPanel(
  controller: ExperienceController
): ((p: number, label: string, fps?: number, calls?: number, tris?: number) => void) | null {
  if (!window.location.search.includes('debug=1')) return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('debug') !== '1') return null;

  const panel = document.getElementById('debug-panel');
  if (!panel) return null;
  panel.hidden = params.get('clean') === '1';
  panel.innerHTML = `
    <div id="debug-readout">t=0.00 · Night Hearth</div>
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
  // Resolve relative frosted glass micro-grain PNG cleanly for both dev & subpath prod builds
  document.documentElement.style.setProperty('--glass-grain-url', "url('./ui/glass-grain.png')");

  const preloader = new Preloader(PORTFOLIO.owner.name);
  const cursor = new CabinCursor();
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const scrollTrack = document.getElementById('scroll-track');

  let experience: ExperienceController | null = null;
  let updateDebug: ((p: number, label: string, fps?: number, calls?: number, tris?: number) => void) | null = null;

  const drawer = new ProjectDrawer((locked) => {
    experience?.setScrollLocked(locked);
  });
  const modal = new ContentModal((locked) => {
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

  let hudRef: Hud | null = null;
  const phonographPlayer = new PhonographPlayer((playing) => {
    hudRef?.setMusicPlaying(playing);
  });

  const hud = new Hud(PORTFOLIO, {
    onNavigate: navigate,
    onToggleExplore: () => experience?.toggleExploreMode(),
    onSelectMood: (moodId) => experience?.setMoodPreset(moodId),
    onSelectQuality: (pref) => {
      experience?.setQualityPreference(pref);
      const label = pref === 'auto' ? `Auto (${experience?.getQualityTier() ?? 'high'})` : pref;
      showToast(`Quality: ${label}`, 2000);
    },
    onToggleSound: () => phonographPlayer.toggleFromGlobalSound(),
    onFocusWallFrame: (wall, index) => experience?.focusWallFrame(wall, index),
    onOpenProject: (project) => {
      const dummyBtn = document.createElement('button');
      drawer.open(project, dummyBtn);
    },
    onOpenGallery: (item) => modal.openGallery(item, GALLERY_ITEMS),
    onTouchMove: (dir, active) => experience?.setTouchMoveInput(dir, active),
    onLockScroll: (locked) => experience?.setScrollLocked(locked),
  });
  hudRef = hud;

  const ctxOverlay = document.getElementById('context-lost-overlay');
  document.getElementById('context-lost-reload')?.addEventListener('click', () => {
    window.location.reload();
  });
  const overlay = new ChaptersOverlay(PORTFOLIO, {
    onScrollTo: navigate,
    onOpenProject: (project, trigger) => drawer.open(project, trigger),
    onOpenContact: () => modal.openContact(PORTFOLIO, () => copyEmail(PORTFOLIO.owner.email)),
    onOpenBlog: () => modal.openBlog(BLOG_ENTRIES),
    onOpenProcess: () => modal.openProcess(PORTFOLIO),
    onResumeClick: handleResumeClick,
    onCopyEmail: () => copyEmail(PORTFOLIO.owner.email),
  });
  overlay.update(0);

  if (!canvas || !scrollTrack || !isWebGLAvailable()) {
    const fallback = document.getElementById('webgl-fallback');
    if (fallback) fallback.hidden = false;
    document.body.dataset.themeMode = 'dark';
    preloader.hide();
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
          `${frame.zone === 'interior' ? 'INT' : 'EXT'} · ${frame.mode === 'explore' ? 'Explore' : frame.moodId}`,
          frame.fps,
          frame.stats.drawCalls,
          frame.stats.triangles
        );
      },
      () => preloader.hide(),
      (pct, message) => preloader.setProgress(pct, message),
      {
        onInteract: (payload) => {
          if (payload.kind === 'project') {
            const dummyBtn = document.createElement('button');
            drawer.open(payload.project, dummyBtn);
          } else if (payload.kind === 'blog') {
            modal.openBlog(BLOG_ENTRIES);
          } else if (payload.kind === 'resume') {
            handleResumeClick();
          } else if (payload.kind === 'gallery') {
            modal.openGallery(payload.item, GALLERY_ITEMS);
          } else if (payload.kind === 'contact') {
            modal.openContact(PORTFOLIO, () => copyEmail(PORTFOLIO.owner.email));
          } else if (payload.kind === 'phonograph') {
            phonographPlayer.openAndPlay();
          }
        },
        getPlaybackState: () => phonographPlayer.getPlaybackState(),
        onHoverProp: (label) => cursor.setPropHoverLabel(label),
        onExploreModeChange: (exploring) => cursor.setExploreMode(exploring),
        onExploreDragChange: (dragging) => cursor.setDragging(dragging),
        onQualityDowngrade: (tier) => {
          const msg =
            tier === 'lite'
              ? 'Switched to Lite mode for smoother motion'
              : 'Switched to Balanced mode for smoother motion';
          showToast(msg, 3500);
        },
        onContextLost: () => {
          if (ctxOverlay) ctxOverlay.hidden = false;
        },
        onContextRestored: () => {
          if (ctxOverlay) ctxOverlay.hidden = true;
          showToast('3D cabin restored', 2200);
        },
      }
    );
    updateDebug = setupDebugPanel(experience);

    window.addEventListener('beforeunload', () => {
      cursor.destroy();
      drawer.destroy();
      modal.destroy();
      phonographPlayer.dispose();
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
