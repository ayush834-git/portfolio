import './styles/main.css';
import { CabinAmbience } from './audio/cabinAmbience.ts';
import { BLOG_ENTRIES } from './config/blog.ts';
import { GALLERY_ITEMS } from './config/gallery.ts';
import { PORTFOLIO, validatePortfolioConfig } from './config/portfolio.ts';
import { createCabinExperience, type ExperienceController } from './scene/experience.ts';
import type { MoodPresetId } from './scene/mood.ts';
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

function getLocalMoodSuggestion(date: Date): { id: MoodPresetId; label: string } {
  const hr = date.getHours();
  if (hr >= 5 && hr < 12) return { id: 'dawn', label: 'Dawn' };
  if (hr >= 12 && hr < 19) return { id: 'dusk', label: 'Dusk' };
  return { id: 'night', label: 'Night' };
}

function showActionToast(
  message: string,
  buttonLabel: string,
  onAction: () => void,
  durationMs = 6500
): void {
  const el = document.getElementById('action-toast');
  if (!el) return;
  el.hidden = false;
  el.innerHTML = '';

  const span = document.createElement('span');
  span.className = 'action-toast-text';
  span.textContent = message;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pill-btn pill-btn--accent action-toast-btn';
  btn.textContent = buttonLabel;
  btn.addEventListener('click', () => {
    onAction();
    el.classList.remove('is-visible');
    window.setTimeout(() => {
      el.hidden = true;
    }, 240);
  });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'action-toast-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => {
    el.classList.remove('is-visible');
    window.setTimeout(() => {
      el.hidden = true;
    }, 240);
  });

  el.append(span, btn, dismiss);
  requestAnimationFrame(() => el.classList.add('is-visible'));
  window.clearTimeout(Number(el.dataset.timer || '0'));
  const timer = window.setTimeout(() => {
    el.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!el.classList.contains('is-visible')) el.hidden = true;
    }, 240);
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
  const ambience = new CabinAmbience();
  const curiosities = new Set<string>();
  let userExplicitlyMuted = false;

  const phonographPlayer = new PhonographPlayer((playing) => {
    ambience.setYouTubeActive(playing);
    syncSoundHud();
  });

  const syncSoundHud = () => {
    hudRef?.setMusicPlaying(phonographPlayer.isPlayingNow() || ambience.isActive());
  };

  const recordCuriosity = (key: string, title: string) => {
    curiosities.add(key);
    showToast(`Curiosity ${curiosities.size}/4 · ${title}`, 3200);
  };

  const unlockAmbienceDefaultOn = () => {
    if (userExplicitlyMuted) return;
    ambience.setUserMuted(false);
    ambience.unlockAndFadeIn();
    syncSoundHud();
  };

  const onFirstGesture = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-sound-toggle], #hero-enter-sound')) return;
    unlockAmbienceDefaultOn();
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });

  // Pointer-tracked Liquid Glass specular sheen on desktop HIGH/BAL only
  const isCoarseTouch = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const onSheenMove = (e: PointerEvent) => {
    if (document.documentElement.dataset.quality === 'lite') return;
    const surfaces = document.querySelectorAll<HTMLElement>('.liquid-glass-pill, .liquid-glass-card');
    surfaces.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const mx = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      const my = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      el.style.setProperty('--mx', `${mx.toFixed(1)}%`);
      el.style.setProperty('--my', `${my.toFixed(1)}%`);
    });
  };
  if (!isCoarseTouch) {
    window.addEventListener('pointermove', onSheenMove, { passive: true });
  }

  const hud = new Hud(PORTFOLIO, {
    onNavigate: navigate,
    onToggleExplore: () => experience?.toggleExploreMode(),
    onSelectMood: (moodId) => experience?.setMoodPreset(moodId),
    onSelectQuality: (pref) => {
      experience?.setQualityPreference(pref);
      const label = pref === 'auto' ? `Auto (${experience?.getQualityTier() ?? 'high'})` : pref;
      showToast(`Quality: ${label}`, 2000);
    },
    onToggleSound: () => {
      if (phonographPlayer.isPlayingNow() || phonographPlayer.isOpenNow() || ambience.isActive()) {
        userExplicitlyMuted = true;
        ambience.setUserMuted(true);
        phonographPlayer.closeAndPause();
        syncSoundHud();
        showToast('Audio muted', 1800);
      } else {
        userExplicitlyMuted = false;
        ambience.setUserMuted(false);
        ambience.unlockAndFadeIn();
        syncSoundHud();
        showToast('Cabin ambience on', 1800);
      }
    },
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
    onEnterWithSound: () => {
      userExplicitlyMuted = false;
      ambience.setUserMuted(false);
      ambience.unlockAndFadeIn();
      syncSoundHud();
      showToast('Soothing cabin ambience on', 2000);
    },
    onOpenProject: (project, trigger) => drawer.open(project, trigger),
    onOpenContact: () => modal.openContact(PORTFOLIO, () => copyEmail(PORTFOLIO.owner.email)),
    onOpenBlog: () => modal.openBlog(BLOG_ENTRIES),
    onOpenProcess: () => modal.openProcess(PORTFOLIO),
    onOpenPhonograph: () => phonographPlayer.openAndPlay(),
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
          } else if (payload.kind === 'lantern') {
            const bright = experience?.toggleLanternBoost() ?? false;
            recordCuriosity('lantern', bright ? 'Porch Lantern Brightened' : 'Porch Lantern Softened');
          } else if (payload.kind === 'fireplace') {
            experience?.stokeFireplace();
            if (!userExplicitlyMuted) ambience.playStokePop();
            recordCuriosity('fireplace', 'Stoked Hearth');
          } else if (payload.kind === 'moon') {
            experience?.triggerWishMeteor();
            recordCuriosity('moon', 'Shooting Star');
          } else if (payload.kind === 'watch') {
            const now = new Date();
            const suggested = getLocalMoodSuggestion(now);
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            recordCuriosity('watch', `Pocket Watch (${timeStr})`);
            showActionToast(
              `Sync cabin mood to your local time? (${timeStr} → ${suggested.label})`,
              `Set ${suggested.label}`,
              () => {
                experience?.setMoodPreset(suggested.id);
                showToast(`Mood synced to ${suggested.label}`, 2000);
              }
            );
          }
        },
        onZoneChange: (zone) => ambience.setZone(zone),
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
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      if (!isCoarseTouch) {
        window.removeEventListener('pointermove', onSheenMove);
      }
      cursor.destroy();
      drawer.destroy();
      modal.destroy();
      phonographPlayer.dispose();
      ambience.dispose();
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
