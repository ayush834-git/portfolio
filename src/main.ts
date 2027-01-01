import './styles/main.css';
import { inject } from '@vercel/analytics';
import { CabinAmbience } from './audio/cabinAmbience.ts';
import { SurfaceFootsteps } from './audio/footsteps.ts';
import { detectBootMode, saveViewMode } from './boot/gpuGate.ts';
import { BLOG_ENTRIES } from './config/blog.ts';
import { GALLERY_ITEMS } from './config/gallery.ts';
import { PORTFOLIO, validatePortfolioConfig } from './config/portfolio.ts';
import type { ExperienceController } from './scene/experience.ts';
import type { QualityTier } from './scene/qualityTier.ts';
import type { ChaptersOverlay } from './ui/ChaptersOverlay.ts';
import { ContentModal } from './ui/ContentModal.ts';
import { CabinCursor } from './ui/Cursor.ts';
import { FastView } from './ui/FastView.ts';
import { Hud } from './ui/Hud.ts';
import { PhonographPlayer } from './ui/PhonographPlayer.ts';
import { Preloader } from './ui/Preloader.ts';
import { ProjectDrawer } from './ui/ProjectDrawer.ts';

// Initialize Vercel Web Analytics
inject();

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

function isWebGLSupportedInline(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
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
  // Synchronous < 5 ms GPU & preference gate BEFORE any Three.js / GLB import or download.
  const decision = detectBootMode();
  const configErrors = validatePortfolioConfig(PORTFOLIO);
  if (configErrors.length > 0) {
    console.error('[portfolio] Invalid config:', configErrors);
  }

  document.title = `${PORTFOLIO.owner.name} — Timber & Code`;

  if (!PORTFOLIO.sceneOptions.enableFilmGrain) {
    document.querySelector('.film-grain')?.remove();
  }

  const cursor = new CabinCursor();
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const scrollTrack = document.getElementById('scroll-track');
  const slowFpsToast = document.getElementById('slow-fps-toast');
  const slowFpsSwitchBtn = document.getElementById('slow-fps-switch-btn');
  const slowFpsDismissBtn = document.getElementById('slow-fps-dismiss-btn');

  let experience: ExperienceController | null = null;
  let booting3D = false;
  let bootGen = 0;
  let disposed = false;
  let activeView: '2d' | '3d' = decision.mode;
  let updateDebug: ((p: number, label: string, fps?: number, calls?: number, tris?: number) => void) | null = null;
  let hudRef: Hud | null = null;
  let hudMounted = false;
  let overlayRef: ChaptersOverlay | null = null;

  const hideSlowToast = () => {
    if (slowFpsToast) slowFpsToast.hidden = true;
  };

  const drawer = new ProjectDrawer((locked) => {
    experience?.setScrollLocked(locked);
  });
  const modal = new ContentModal((locked) => {
    experience?.setScrollLocked(locked);
  });

  const ambience = new CabinAmbience();
  const footsteps = new SurfaceFootsteps();
  const curiosities = new Set<string>();

  const phonographPlayer = new PhonographPlayer((playing) => {
    ambience.setYouTubeActive(playing);
    syncSoundHud();
  });

  const syncSoundHud = () => {
    const active = phonographPlayer.isPlayingNow() || ambience.isActive();
    hudRef?.setMusicPlaying(active);
    footsteps.setEnabled(active && !ambience.isMuted());
  };

  const recordCuriosity = (key: string, title: string) => {
    curiosities.add(key);
    showToast(`Curiosity ${curiosities.size}/3 · ${title}`, 3200);
  };

  const playRealSound = () => {
    const availability = ambience.getAvailability();
    if (availability === 'yes') {
      if (ambience.playIfAvailable()) {
        syncSoundHud();
        showToast('Background music on', 1800);
        return;
      }
    }
    if (availability === 'no') {
      phonographPlayer.openAndPlay();
      syncSoundHud();
      return;
    }
    void ambience.probe().then((exists) => {
      if (exists && ambience.playIfAvailable()) {
        syncSoundHud();
        showToast('Background music on', 1800);
      } else {
        phonographPlayer.openAndPlay();
        syncSoundHud();
      }
    });
  };

  const navigate = (progress: number) => {
    if (experience) {
      experience.scrollToProgress(progress);
    } else if (scrollTrack) {
      const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
      window.scrollTo({ top: progress * maxScroll, behavior: 'smooth' });
    }
  };

  const fastView = new FastView({
    onEnter3D: () => {
      saveViewMode('3d');
      fastView.hide();
      hideSlowToast();
      activeView = '3d';
      if (experience) {
        experience.setPaused(false);
        cursor.activate();
      } else {
        const safeTier: QualityTier =
          decision.tier === 'low'
            ? decision.reason === 'mobile-device' || decision.reason === 'software-gpu'
              ? 'low'
              : 'medium'
            : decision.tier;
        void start3D(safeTier);
      }
    },
    onCopyEmail: (email) => copyEmail(email),
  });

  const switchTo2D = () => {
    // Bump bootGen immediately so any in-flight 3D boot/import/ready callback aborts cleanly.
    bootGen += 1;
    booting3D = false;
    activeView = '2d';
    saveViewMode('2d');
    hideSlowToast();
    cursor.deactivate();
    experience?.setPaused(true);
    experience?.setPreloaderActive(false);
    ambience.pauseAndMute();
    footsteps.setEnabled(false);
    phonographPlayer.closeAndPause();
    syncSoundHud();
    preloader.hideImmediate();
    fastView.show();
  };

  const preloader = new Preloader('Ayush Singh', {
    onEnter: (audioPreferred) => {
      experience?.setPreloaderActive(false);
      if (audioPreferred) {
        playRealSound();
      }
    },
    onFast2D: () => switchTo2D(),
  });

  slowFpsSwitchBtn?.addEventListener('click', () => switchTo2D());
  slowFpsDismissBtn?.addEventListener('click', () => hideSlowToast());

  const ensure3DShellMounted = async () => {
    if (hudMounted) return;
    hudMounted = true;
    const { ChaptersOverlay: ChaptersOverlayCtor } = await import('./ui/ChaptersOverlay.ts');
    const hud = new Hud(PORTFOLIO, {
      onNavigate: navigate,
      onToggleExplore: () => experience?.toggleExploreMode(),
      onToggleZone: () => experience?.toggleZone(),
      onSelectMood: (moodId) => experience?.setMoodPreset(moodId),
      onSelectQuality: (pref) => {
        experience?.setQualityPreference(pref);
        const label = pref === 'auto' ? `Auto (${experience?.getQualityTier() ?? 'high'})` : pref;
        showToast(`Quality: ${label}`, 2000);
      },
      onToggleSound: () => {
        if (phonographPlayer.isPlayingNow() || phonographPlayer.isOpenNow() || ambience.isActive()) {
          ambience.pauseAndMute();
          footsteps.setEnabled(false);
          phonographPlayer.closeAndPause();
          syncSoundHud();
          showToast('Audio muted', 1800);
        } else {
          playRealSound();
        }
      },
      onSwitchTo2D: () => switchTo2D(),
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

    const overlay = new ChaptersOverlayCtor(PORTFOLIO, {
      onScrollTo: navigate,
      onEnterWithSound: () => playRealSound(),
      onOpenProject: (project, trigger) => drawer.open(project, trigger),
      onOpenContact: () => modal.openContact(PORTFOLIO, () => copyEmail(PORTFOLIO.owner.email)),
      onOpenBlog: () => modal.openBlog(BLOG_ENTRIES),
      onOpenProcess: () => modal.openProcess(PORTFOLIO),
      onOpenPhonograph: () => phonographPlayer.openAndPlay(),
      onResumeClick: handleResumeClick,
      onCopyEmail: () => copyEmail(PORTFOLIO.owner.email),
    });
    overlay.update(0);
    overlayRef = overlay;
  };

  const ctxOverlay = document.getElementById('context-lost-overlay');
  document.getElementById('context-lost-reload')?.addEventListener('click', () => {
    window.location.reload();
  });

  const start3D = async (initialTier: QualityTier) => {
    if (experience || booting3D) return;
    const gen = ++bootGen;
    booting3D = true;
    void ambience.probe();
    await ensure3DShellMounted();
    if (disposed || gen !== bootGen || activeView !== '3d') {
      if (gen === bootGen) booting3D = false;
      return;
    }
    preloader.show();

    if (!canvas || !scrollTrack || !isWebGLSupportedInline()) {
      if (gen === bootGen) booting3D = false;
      preloader.hideImmediate();
      const fallback = document.getElementById('webgl-fallback');
      if (fallback) fallback.hidden = false;
      document.body.dataset.themeMode = 'dark';
      return;
    }

    try {
      // Dynamic import keeps Three.js + GLTFLoader + GSAP 3D code strictly out of Fast 2D loads.
      const { createCabinExperience } = await import('./scene/experience.ts');
      if (disposed || gen !== bootGen || activeView !== '3d') {
        preloader.hideImmediate();
        return;
      }

      experience = createCabinExperience(
        canvas,
        scrollTrack,
        PORTFOLIO,
        (frame) => {
          ambience.updateProgress(frame.progress);
          footsteps.updateProgress(frame.progress);
          hudRef?.update(frame);
          overlayRef?.update(frame.progress);
          updateDebug?.(
            frame.progress,
            `${frame.zone === 'interior' ? 'INT' : 'EXT'} · ${frame.mode === 'explore' ? 'Explore' : frame.moodId}`,
            frame.fps,
            frame.stats.drawCalls,
            frame.stats.triangles
          );
        },
        () => {
          if (disposed || gen !== bootGen || activeView !== '3d') return;
          const isClean = new URLSearchParams(window.location.search).get('clean') === '1';
          if (isClean) experience?.setPreloaderActive(false);
          preloader.markReady(() => {
            if (!disposed && gen === bootGen && activeView === '3d') {
              experience?.setPreloaderActive(false);
              cursor.activate();
            }
          });
        },
        (pct, message) => {
          if (disposed || gen !== bootGen || activeView !== '3d') return;
          preloader.setProgress(pct, message);
        },
        {
          initialTier,
          onInteract: (payload) => {
            if (activeView !== '3d') return;
            if (payload.kind === 'project') {
              const dummyBtn = document.createElement('button');
              drawer.open(payload.project, dummyBtn);
            } else if (payload.kind === 'blog') {
              modal.openBlog(BLOG_ENTRIES);
            } else if (payload.kind === 'resume') {
              handleResumeClick();
            } else if (payload.kind === 'skills') {
              modal.openProcess(PORTFOLIO);
            } else if (payload.kind === 'gallery') {
              modal.openGallery(payload.item, GALLERY_ITEMS);
            } else if (payload.kind === 'contact') {
              modal.openContact(PORTFOLIO, () => copyEmail(PORTFOLIO.owner.email));
            } else if (payload.kind === 'phonograph') {
              phonographPlayer.openAndPlay();
            } else if (payload.kind === 'lantern') {
              const bright = experience?.toggleLanternBoost() ?? false;
              recordCuriosity('lantern', bright ? 'Porch Lantern Brightened' : 'Porch Lantern Softened');
            } else if (payload.kind === 'fireplace') {
              experience?.stokeFireplace();
              recordCuriosity('fireplace', 'Stoked Hearth');
            } else if (payload.kind === 'moon') {
              experience?.triggerWishMeteor();
              recordCuriosity('moon', 'Shooting Star');
            }
          },
          getPlaybackState: () => phonographPlayer.getPlaybackState(),
          onHoverProp: (label) => cursor.setPropHoverLabel(label),
          onExploreModeChange: (exploring) => cursor.setExploreMode(exploring),
          onExploreDragChange: (dragging) => cursor.setDragging(dragging),
          onQualityDowngrade: (tier) => {
            if (activeView !== '3d') return;
            const msg =
              tier === 'low'
                ? 'Switched to Low mode for smoother motion'
                : 'Switched to Medium mode for smoother motion';
            showToast(msg, 3500);
          },
          onSuggest2D: () => {
            if (activeView === '3d' && slowFpsToast) {
              slowFpsToast.hidden = false;
            }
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
    } catch (err) {
      if (gen === bootGen && activeView === '3d') {
        console.error('[scene] Failed to boot WebGL experience; switching to Fast 2D View.', err);
        switchTo2D();
      }
    } finally {
      if (gen === bootGen) booting3D = false;
    }
  };

  window.addEventListener('beforeunload', () => {
    disposed = true;
    bootGen += 1;
    preloader.hideImmediate();
    cursor.destroy();
    drawer.destroy();
    modal.destroy();
    phonographPlayer.dispose();
    footsteps.dispose();
    ambience.dispose();
    experience?.destroy();
  });

  if (decision.mode === '2d') {
    preloader.hideImmediate();
    fastView.show();
    return;
  }

  void start3D(decision.tier);
}

boot();
