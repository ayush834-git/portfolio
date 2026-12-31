import { CHAPTERS, getActiveChapter } from '../config/chapters.ts';
import { GALLERY_ITEMS, type GalleryItem } from '../config/gallery.ts';
import type { PortfolioConfig, ProjectItem } from '../config/portfolio.ts';
import type { FrameUpdate } from '../scene/experience.ts';
import {
  DEFAULT_MOOD_PRESET_ID,
  MOOD_PRESET_ORDER,
  MOOD_PRESETS,
  type MoodPresetId,
} from '../scene/mood.ts';
import type { QualityPreference, QualityTier } from '../scene/qualityTier.ts';

function deriveInitials(wordmark: string): string {
  const words = wordmark.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  }
  const caps = wordmark.replace(/[^A-Z]/g, '');
  if (caps.length >= 2) return caps.slice(0, 2);
  return wordmark.slice(0, 2).toUpperCase();
}

export interface HudCallbacks {
  onNavigate: (anchorProgress: number) => void;
  onToggleExplore: () => void;
  onToggleZone?: () => void;
  onSelectMood: (id: MoodPresetId) => void;
  onSelectQuality: (pref: QualityPreference) => void;
  onToggleSound: () => void;
  onSwitchTo2D?: () => void;
  onFocusWallFrame: (wall: 'craft' | 'gallery', index: number) => void;
  onOpenProject: (project: ProjectItem) => void;
  onOpenGallery: (item: GalleryItem) => void;
  onTouchMove: (dir: 'forward' | 'back' | 'left' | 'right', active: boolean) => void;
  onLockScroll: (locked: boolean) => void;
}

/**
 * Minimal Apple Liquid Glass HUD (strictly <= 4 simultaneous backdrop-filter layers):
 *  - Desktop: Brand pill (#1), Nav pill (#2), Mood+Quality dock (#3), Caption bar (#4).
 *  - Mobile (<= 768px): Compact YN brand + Explore icon + Menu sheet, top 2px progress bar,
 *    horizontal Craft/Gallery swipe strip, and touch Explore directional pad.
 */
export class Hud {
  private readonly statusText: HTMLElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly railFill: HTMLElement | null;
  private readonly mobileProgressBar: HTMLElement | null;
  private readonly exploreBtn: HTMLButtonElement | null;
  private readonly exploreZoneBtn: HTMLButtonElement | null;
  private readonly mobileExploreBtn: HTMLButtonElement | null;
  private readonly mobileZoneBtn: HTMLButtonElement | null;
  private readonly mobileMenuBtn: HTMLButtonElement | null;
  private readonly mobileMenuSheet: HTMLElement | null;
  private readonly mobileFrameStrip: HTMLElement | null;
  private readonly mobileExploreControls: HTMLElement | null;
  private readonly exploreHint: HTMLElement | null;

  private readonly railButtons = new Map<string, HTMLButtonElement>();
  private readonly navButtons = new Map<string, HTMLButtonElement>();
  private readonly moodButtons = new Map<MoodPresetId, HTMLButtonElement[]>();
  private readonly qualityButtons = new Map<QualityPreference, HTMLButtonElement[]>();
  private readonly soundButtons: HTMLButtonElement[] = [];
  private readonly menuStopButtons = new Map<string, HTMLButtonElement>();

  private readonly config: PortfolioConfig;
  private readonly cb: HudCallbacks;

  private lastChapterId = '';
  private lastTelemetryKey = '';
  private lastMode = '';
  private lastZone = '';
  private lastMoodId: MoodPresetId | '' = '';
  private lastQualityPref: QualityPreference | '' = '';
  private lastQualityTier: QualityTier | '' = '';
  private lastStripWall: 'craft' | 'gallery' | '' = '';
  private lastStripActiveIndex = -1;
  private menuOpen = false;

  constructor(config: PortfolioConfig, cb: HudCallbacks) {
    this.config = config;
    this.cb = cb;

    const topbar = document.getElementById('hud-topbar');
    const rail = document.getElementById('hud-rail');
    const moodDock = document.getElementById('hud-mood-dock');
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.exploreHint = document.getElementById('explore-hint');
    this.mobileProgressBar = document.getElementById('mobile-progress-bar');
    this.mobileMenuSheet = document.getElementById('mobile-menu-sheet');
    this.mobileFrameStrip = document.getElementById('mobile-frame-strip');
    this.mobileExploreControls = document.getElementById('mobile-explore-controls');

    const initials = deriveInitials(config.owner.wordmark);

    if (topbar) {
      const navButtonsHtml = CHAPTERS.slice(1)
        .map((ch) => `<button type="button" data-nav="${ch.id}">${ch.navLabel}</button>`)
        .join('');

      topbar.innerHTML = `
        <div class="hud-left-cluster">
          <button type="button" class="hud-brand liquid-glass-pill" data-home="true" aria-label="Scroll to start">
            <span class="hud-dot" aria-hidden="true"></span>
            <span class="hud-wordmark hud-wordmark--full">${config.owner.wordmark}</span>
            <span class="hud-wordmark hud-wordmark--short" aria-hidden="true">${initials}</span>
            <span class="hud-brand-status" id="hud-status-text">${MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].mood.label}</span>
          </button>
          <button type="button" class="hud-sound-pill liquid-glass-pill" data-sound-toggle="true" aria-pressed="false" aria-label="Toggle phonograph music">
            <span class="sound-indicator" aria-hidden="true">
              <svg class="sound-icon-off" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
              <span class="sound-live-dot"></span>
            </span>
            <span class="sound-label">Sound Off</span>
          </button>
          <button type="button" class="hud-sound-pill hud-mode-2d-pill liquid-glass-pill" data-switch-2d="true" aria-label="Switch to Fast 2D View">
            Fast 2D View
          </button>
        </div>
        <nav class="hud-nav hud-nav--desktop liquid-glass-pill" aria-label="Primary sections">
          ${navButtonsHtml}
          ${
            config.owner.resumeUrl
              ? `<a class="hud-resume-link" href="${config.owner.resumeUrl}" target="_blank" rel="noopener" aria-label="Open Resume PDF">Resume ↗</a>`
              : ''
          }
          <button type="button" class="hud-explore-zone-btn" id="hud-explore-zone-btn" hidden title="Switch Inside / Outside (F)">
            Step Inside
          </button>
          <button type="button" class="hud-explore-btn" id="hud-explore-toggle" aria-pressed="false" title="Toggle Free Roam (E)">
            Explore
          </button>
        </nav>
        <div class="hud-nav--mobile liquid-glass-pill">
          <button type="button" class="mobile-icon-btn" id="mobile-explore-toggle" aria-label="Toggle Explore mode" aria-pressed="false">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>
          </button>
          <button type="button" class="mobile-icon-btn mobile-menu-btn" id="mobile-menu-toggle" aria-label="Open menu" aria-expanded="false">
            Menu
          </button>
        </div>
      `;
      this.registerSoundButtons(topbar);

      topbar.querySelector('[data-switch-2d]')?.addEventListener('click', () => {
        this.setMenuOpen(false);
        cb.onSwitchTo2D?.();
      });
      topbar.querySelector('[data-home]')?.addEventListener('click', () => {
        this.setMenuOpen(false);
        cb.onNavigate(0);
      });
      for (const ch of CHAPTERS.slice(1)) {
        const btn = topbar.querySelector<HTMLButtonElement>(`[data-nav="${ch.id}"]`);
        if (btn) {
          btn.addEventListener('click', () => cb.onNavigate(ch.anchor));
          this.navButtons.set(ch.id, btn);
        }
      }
      this.exploreBtn = topbar.querySelector<HTMLButtonElement>('#hud-explore-toggle');
      this.exploreBtn?.addEventListener('click', () => cb.onToggleExplore());
      this.exploreZoneBtn = topbar.querySelector<HTMLButtonElement>('#hud-explore-zone-btn');
      this.exploreZoneBtn?.addEventListener('click', () => cb.onToggleZone?.());
      this.mobileExploreBtn = topbar.querySelector<HTMLButtonElement>('#mobile-explore-toggle');
      this.mobileExploreBtn?.addEventListener('click', () => {
        this.setMenuOpen(false);
        cb.onToggleExplore();
      });
      this.mobileMenuBtn = topbar.querySelector<HTMLButtonElement>('#mobile-menu-toggle');
      this.mobileMenuBtn?.addEventListener('click', () => this.setMenuOpen(!this.menuOpen));
    } else {
      this.exploreBtn = null;
      this.exploreZoneBtn = null;
      this.mobileExploreBtn = null;
      this.mobileMenuBtn = null;
    }

    if (rail) {
      rail.innerHTML = `
        <div class="rail-line" aria-hidden="true"></div>
        <div class="rail-fill" id="rail-fill" aria-hidden="true"></div>
        ${CHAPTERS.map(
          (ch) => `
          <button
            type="button"
            class="rail-node"
            data-rail="${ch.id}"
            aria-label="Jump to ${ch.roman} ${ch.title}"
          >
            <span class="rail-node-label">${ch.roman} · ${ch.title}</span>
            <span class="rail-pip" aria-hidden="true"></span>
          </button>`
        ).join('')}
      `;

      for (const ch of CHAPTERS) {
        const btn = rail.querySelector<HTMLButtonElement>(`[data-rail="${ch.id}"]`);
        if (btn) {
          btn.addEventListener('click', () => cb.onNavigate(ch.anchor));
          this.railButtons.set(ch.id, btn);
        }
      }
    }

    if (moodDock) {
      moodDock.classList.add('hud-scene-popover-wrap');
      const moodHtml = MOOD_PRESET_ORDER.map((id) => {
        const p = MOOD_PRESETS[id];
        const isDefault = id === DEFAULT_MOOD_PRESET_ID;
        return `<button type="button" class="mood-btn${isDefault ? ' is-active' : ''}" data-mood-btn="${id}" aria-pressed="${isDefault}">
          <span>${p.label}</span>
          <kbd>${p.shortcut}</kbd>
        </button>`;
      }).join('');

      const qualOpts: Array<{ pref: QualityPreference; label: string }> = [
        { pref: 'auto', label: 'Auto' },
        { pref: 'high', label: 'High' },
        { pref: 'medium', label: 'Med' },
        { pref: 'low', label: 'Low' },
      ];
      const qualHtml = qualOpts
        .map(
          (q) =>
            `<button type="button" class="quality-btn" data-quality-btn="${q.pref}" aria-pressed="false">${q.label}</button>`
        )
        .join('');

      moodDock.innerHTML = `
        <div class="scene-popover-panel liquid-glass-pill" id="scene-popover-panel" hidden>
          <div class="dock-group dock-mood-group">${moodHtml}</div>
          <span class="dock-divider" aria-hidden="true"></span>
          <div class="dock-group dock-quality-group" role="group" aria-label="Render quality">${qualHtml}</div>
        </div>
        <button type="button" class="scene-popover-trigger liquid-glass-pill" id="scene-popover-toggle" aria-expanded="false" aria-controls="scene-popover-panel">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          <span>Scene</span>
        </button>
      `;

      const sceneToggle = moodDock.querySelector<HTMLButtonElement>('#scene-popover-toggle');
      const scenePanel = moodDock.querySelector<HTMLElement>('#scene-popover-panel');
      sceneToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!scenePanel) return;
        const open = scenePanel.hidden;
        scenePanel.hidden = !open;
        sceneToggle.setAttribute('aria-expanded', String(open));
      });
      document.addEventListener('click', (e) => {
        if (scenePanel && !scenePanel.hidden && !moodDock.contains(e.target as Node)) {
          scenePanel.hidden = true;
          sceneToggle?.setAttribute('aria-expanded', 'false');
        }
      });

      this.registerMoodButtons(moodDock);
      this.registerQualityButtons(moodDock);
    }

    this.buildMobileMenuSheet();
    this.buildMobileExploreControls();
    this.mobileZoneBtn =
      this.mobileExploreControls?.querySelector<HTMLButtonElement>('#mobile-zone-toggle-btn') ??
      null;

    this.statusText = document.getElementById('hud-status-text');
    this.railFill = document.getElementById('rail-fill');
  }

  private registerMoodButtons(scope: ParentNode): void {
    for (const id of MOOD_PRESET_ORDER) {
      const btn = scope.querySelector<HTMLButtonElement>(`[data-mood-btn="${id}"]`);
      if (!btn) continue;
      btn.addEventListener('click', () => {
        btn.blur();
        this.cb.onSelectMood(id);
      });
      const list = this.moodButtons.get(id) ?? [];
      list.push(btn);
      this.moodButtons.set(id, list);
    }
  }

  private registerQualityButtons(scope: ParentNode): void {
    for (const pref of ['auto', 'high', 'medium', 'low'] as QualityPreference[]) {
      const btn = scope.querySelector<HTMLButtonElement>(`[data-quality-btn="${pref}"]`);
      if (!btn) continue;
      btn.addEventListener('click', () => {
        btn.blur();
        this.cb.onSelectQuality(pref);
      });
      const list = this.qualityButtons.get(pref) ?? [];
      list.push(btn);
      this.qualityButtons.set(pref, list);
    }
  }

  private registerSoundButtons(scope: ParentNode): void {
    scope.querySelectorAll<HTMLButtonElement>('[data-sound-toggle="true"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        this.cb.onToggleSound();
      });
      this.soundButtons.push(btn);
    });
  }

  public setMusicPlaying(playing: boolean): void {
    for (const btn of this.soundButtons) {
      btn.classList.toggle('is-playing', playing);
      btn.setAttribute('aria-pressed', String(playing));
      const label = btn.querySelector<HTMLElement>('.sound-label');
      if (label) {
        label.textContent = playing ? 'Playing' : 'Sound Off';
      } else {
        btn.textContent = playing ? 'Playing' : 'Sound Off';
      }
    }
  }

  private buildMobileMenuSheet(): void {
    if (!this.mobileMenuSheet) return;
    const stopsHtml = CHAPTERS.map(
      (ch) => `
      <button type="button" class="sheet-stop-btn" data-menu-stop="${ch.id}">
        <span class="sheet-stop-roman">${ch.roman}</span>
        <span>${ch.title}</span>
      </button>`
    ).join('');

    const moodHtml = MOOD_PRESET_ORDER.map((id) => {
      const p = MOOD_PRESETS[id];
      return `<button type="button" class="mood-btn" data-mood-btn="${id}" aria-pressed="false">${p.label}</button>`;
    }).join('');

    const qualHtml = (
      [
        { pref: 'auto', label: 'Auto' },
        { pref: 'high', label: 'High' },
        { pref: 'medium', label: 'Med' },
        { pref: 'low', label: 'Low' },
      ] as Array<{ pref: QualityPreference; label: string }>
    )
      .map(
        (q) =>
          `<button type="button" class="quality-btn" data-quality-btn="${q.pref}" aria-pressed="false">${q.label}</button>`
      )
      .join('');

    this.mobileMenuSheet.innerHTML = `
      <div class="sheet-backdrop" data-sheet-close="true">
        <div class="sheet-panel liquid-glass-card" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div class="sheet-head">
            <span class="mono-label">Cabin Index</span>
            <button type="button" class="drawer-close" data-sheet-close="true">Close</button>
          </div>
          <div class="sheet-stops">${stopsHtml}</div>
          <div class="sheet-section">
            <span class="mono-label">Mood</span>
            <div class="sheet-row">${moodHtml}</div>
          </div>
          <div class="sheet-section">
            <span class="mono-label">Quality</span>
            <div class="sheet-row">${qualHtml}</div>
          </div>
          <div class="sheet-section">
            <span class="mono-label">Phonograph Audio</span>
            <div class="sheet-row">
              <button type="button" class="quality-btn" data-sound-toggle="true" aria-pressed="false">Sound Off</button>
              <button type="button" class="quality-btn" data-switch-2d="true">Fast 2D View</button>
              ${
                this.config.owner.resumeUrl
                  ? `<a class="quality-btn hud-resume-link" href="${this.config.owner.resumeUrl}" target="_blank" rel="noopener">Resume ↗</a>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;

    for (const ch of CHAPTERS) {
      const btn = this.mobileMenuSheet.querySelector<HTMLButtonElement>(`[data-menu-stop="${ch.id}"]`);
      if (btn) {
        btn.addEventListener('click', () => {
          this.setMenuOpen(false);
          this.cb.onNavigate(ch.anchor);
        });
        this.menuStopButtons.set(ch.id, btn);
      }
    }
    this.mobileMenuSheet.querySelectorAll('[data-sheet-close="true"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).dataset.sheetClose === 'true') {
          this.setMenuOpen(false);
        }
      });
    });

    this.mobileMenuSheet.querySelectorAll('[data-switch-2d="true"]').forEach((el) => {
      el.addEventListener('click', () => {
        this.setMenuOpen(false);
        this.cb.onSwitchTo2D?.();
      });
    });
    this.registerMoodButtons(this.mobileMenuSheet);
    this.registerQualityButtons(this.mobileMenuSheet);
    this.registerSoundButtons(this.mobileMenuSheet);
  }

  private buildMobileExploreControls(): void {
    if (!this.mobileExploreControls) return;
    this.mobileExploreControls.innerHTML = `
      <div class="mobile-explore-top-actions">
        <button type="button" class="mobile-zone-explore liquid-glass-pill" id="mobile-zone-toggle-btn">
          Step Inside
        </button>
        <button type="button" class="mobile-exit-explore liquid-glass-pill" id="mobile-exit-explore-btn">
          Exit Explore
        </button>
      </div>
      <div class="touch-dpad liquid-glass-card" role="group" aria-label="Move camera">
        <button type="button" class="dpad-btn dpad-up" data-dir="forward" aria-label="Move forward">↑</button>
        <button type="button" class="dpad-btn dpad-left" data-dir="left" aria-label="Move left">←</button>
        <button type="button" class="dpad-btn dpad-down" data-dir="back" aria-label="Move back">↓</button>
        <button type="button" class="dpad-btn dpad-right" data-dir="right" aria-label="Move right">→</button>
      </div>
    `;

    this.mobileExploreControls
      .querySelector('#mobile-zone-toggle-btn')
      ?.addEventListener('click', () => this.cb.onToggleZone?.());
    this.mobileExploreControls
      .querySelector('#mobile-exit-explore-btn')
      ?.addEventListener('click', () => this.cb.onToggleExplore());

    this.mobileExploreControls
      .querySelectorAll<HTMLButtonElement>('[data-dir]')
      .forEach((btn) => {
        const dir = btn.dataset.dir as 'forward' | 'back' | 'left' | 'right';
        const set = (active: boolean) => {
          btn.classList.toggle('is-pressed', active);
          this.cb.onTouchMove(dir, active);
        };
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.setPointerCapture?.(e.pointerId);
          set(true);
        });
        btn.addEventListener('pointerup', () => set(false));
        btn.addEventListener('pointercancel', () => set(false));
        btn.addEventListener('lostpointercapture', () => set(false));
      });
  }

  private setMenuOpen(open: boolean): void {
    if (this.menuOpen === open) return;
    this.menuOpen = open;
    if (this.mobileMenuSheet) this.mobileMenuSheet.hidden = !open;
    if (this.mobileMenuBtn) this.mobileMenuBtn.setAttribute('aria-expanded', String(open));
    this.cb.onLockScroll(open);
  }

  private syncFrameStrip(wall: 'craft' | 'gallery' | '', activeIndex: number): void {
    if (!this.mobileFrameStrip) return;
    if (!wall) {
      if (!this.mobileFrameStrip.hidden) this.mobileFrameStrip.hidden = true;
      this.lastStripWall = '';
      this.lastStripActiveIndex = -1;
      return;
    }

    this.mobileFrameStrip.hidden = false;
    this.mobileFrameStrip.dataset.wall = wall;
    if (this.lastStripWall !== wall) {
      this.lastStripWall = wall;
      this.lastStripActiveIndex = -1;
      const items =
        wall === 'craft'
          ? this.config.projects.map((p, i) => ({
              label: p.title,
              index: i,
              onOpen: () => this.cb.onOpenProject(p),
            }))
          : GALLERY_ITEMS.map((g, i) => ({
              label: g.shortTitle,
              index: i,
              onOpen: () => this.cb.onOpenGallery(g),
            }));

      this.mobileFrameStrip.innerHTML = items
        .map(
          (item) =>
            `<button type="button" class="strip-pill" data-strip-index="${item.index}">${item.label}</button>`
        )
        .join('');

      items.forEach((item) => {
        const btn = this.mobileFrameStrip!.querySelector<HTMLButtonElement>(
          `[data-strip-index="${item.index}"]`
        );
        btn?.addEventListener('click', () => {
          if (this.lastStripActiveIndex === item.index) {
            item.onOpen();
          } else {
            this.cb.onFocusWallFrame(wall, item.index);
          }
        });
      });
    }

    if (this.lastStripActiveIndex !== activeIndex) {
      this.lastStripActiveIndex = activeIndex;
      this.mobileFrameStrip
        .querySelectorAll<HTMLButtonElement>('.strip-pill')
        .forEach((btn) => {
          const isMatch = Number(btn.dataset.stripIndex) === activeIndex;
          btn.classList.toggle('is-active', isMatch);
          btn.setAttribute('aria-pressed', String(isMatch));
        });
    }
  }

  public update(frame: FrameUpdate): void {
    const ch = getActiveChapter(frame.progress);
    const exploring = frame.mode === 'explore';

    if (this.lastMoodId !== frame.moodId) {
      this.lastMoodId = frame.moodId;
      for (const [id, btns] of this.moodButtons) {
        const active = id === frame.moodId;
        for (const btn of btns) {
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
        }
      }
    }

    if (this.lastQualityPref !== frame.qualityPref || this.lastQualityTier !== frame.qualityTier) {
      this.lastQualityPref = frame.qualityPref;
      this.lastQualityTier = frame.qualityTier;
      for (const [pref, btns] of this.qualityButtons) {
        const active = pref === frame.qualityPref;
        for (const btn of btns) {
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
          if (pref === 'auto') {
            btn.title = `Auto quality (active: ${frame.qualityTier})`;
          }
        }
      }
    }

    if (this.lastMode !== frame.mode || this.lastZone !== frame.zone) {
      this.lastMode = frame.mode;
      this.lastZone = frame.zone;
      const zoneLabel = frame.zone === 'exterior' ? 'Step Inside' : 'Step Outside';
      if (this.exploreBtn) {
        this.exploreBtn.textContent = exploring ? 'Exit Explore' : 'Explore';
        this.exploreBtn.setAttribute('aria-pressed', String(exploring));
        this.exploreBtn.classList.toggle('is-active', exploring);
      }
      if (this.exploreZoneBtn) {
        this.exploreZoneBtn.hidden = !exploring;
        this.exploreZoneBtn.textContent = zoneLabel;
      }
      if (this.mobileZoneBtn) {
        this.mobileZoneBtn.textContent = zoneLabel;
      }
      if (this.mobileExploreBtn) {
        this.mobileExploreBtn.setAttribute('aria-pressed', String(exploring));
        this.mobileExploreBtn.classList.toggle('is-active', exploring);
      }
      if (this.exploreHint) {
        this.exploreHint.hidden = !exploring;
      }
      if (this.mobileExploreControls) {
        this.mobileExploreControls.hidden = !exploring;
      }
    }

    if (this.railFill) {
      this.railFill.style.height = `${(frame.progress * 100).toFixed(1)}%`;
    }
    if (this.mobileProgressBar) {
      this.mobileProgressBar.style.transform = `scaleX(${Math.max(0, Math.min(1, frame.progress)).toFixed(4)})`;
    }

    const wall: 'craft' | 'gallery' | '' =
      !exploring && ch.id === 'craft' ? 'craft' : !exploring && ch.id === 'gallery' ? 'gallery' : '';
    const activeIdx =
      wall && frame.focusedWall && frame.focusedWall.wall === wall ? frame.focusedWall.index : -1;
    this.syncFrameStrip(wall, activeIdx);

    if (this.lastChapterId !== ch.id) {
      this.lastChapterId = ch.id;
      for (const [id, btn] of this.railButtons) {
        btn.classList.toggle('is-active', id === ch.id);
        btn.setAttribute('aria-current', id === ch.id ? 'step' : 'false');
      }
      for (const [id, btn] of this.navButtons) {
        btn.classList.toggle('is-active', id === ch.id);
      }
      for (const [id, btn] of this.menuStopButtons) {
        btn.classList.toggle('is-active', id === ch.id);
      }
    }

    if (this.statusText) {
      const next = exploring
        ? `Free Roam · ${frame.mood.label}`
        : `${ch.title} · ${frame.mood.label}`;
      if (this.statusText.textContent !== next) {
        this.statusText.textContent = next;
      }
    }

    if (this.telemetryEl) {
      const t = frame.telemetry;
      const key = `${frame.mode}-${t.axisLabel}-${t.elevationM}-${t.headingDeg}-${t.progressPct}`;
      if (key !== this.lastTelemetryKey) {
        this.lastTelemetryKey = key;
        this.telemetryEl.innerHTML = exploring
          ? `<span>Free Roam</span><span class="hud-sep">·</span><span>${t.elevationM.toFixed(1)}m</span><span class="hud-sep">·</span><span>${String(t.headingDeg).padStart(3, '0')}°</span>`
          : `<span>${t.axisLabel}</span><span class="hud-sep">·</span><span>${String(t.progressPct).padStart(2, '0')}%</span>`;
      }
    }
  }
}
