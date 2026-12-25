import { CHAPTERS, getActiveChapter } from '../config/chapters.ts';
import type { PortfolioConfig } from '../config/portfolio.ts';
import type { FrameUpdate } from '../scene/experience.ts';
import {
  DEFAULT_MOOD_PRESET_ID,
  MOOD_PRESET_ORDER,
  MOOD_PRESETS,
  type MoodPresetId,
} from '../scene/mood.ts';

export class Hud {
  private readonly statusText: HTMLElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly railFill: HTMLElement | null;
  private readonly exploreBtn: HTMLButtonElement | null;
  private readonly exploreHint: HTMLElement | null;
  private readonly railButtons = new Map<string, HTMLButtonElement>();
  private readonly navButtons = new Map<string, HTMLButtonElement>();
  private readonly moodButtons = new Map<MoodPresetId, HTMLButtonElement>();
  private lastChapterId = '';
  private lastTelemetryKey = '';
  private lastMode = '';
  private lastMoodId: MoodPresetId | '' = '';

  constructor(
    config: PortfolioConfig,
    onNavigate: (anchorProgress: number) => void,
    onToggleExplore?: () => void,
    onSelectMood?: (id: MoodPresetId) => void
  ) {
    const topbar = document.getElementById('hud-topbar');
    const rail = document.getElementById('hud-rail');
    const moodDock = document.getElementById('hud-mood-dock');
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.exploreHint = document.getElementById('explore-hint');

    if (topbar) {
      const navButtonsHtml = CHAPTERS.slice(1)
        .map(
          (ch) =>
            `<button type="button" data-nav="${ch.id}">${ch.navLabel}</button>`
        )
        .join('');

      topbar.innerHTML = `
        <button type="button" class="hud-brand" data-home="true" aria-label="Scroll to start">
          <span class="hud-monogram">${config.owner.monogram}</span>
          <span>${config.owner.wordmark}</span>
        </button>
        <div class="hud-center-status" aria-hidden="true">
          <span class="hud-dot"></span>
          <span id="hud-status-text">01 / APPROACH · ${MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].mood.label.toUpperCase()}</span>
        </div>
        <nav class="hud-nav" aria-label="Primary sections">
          ${navButtonsHtml}
          <button type="button" class="hud-explore-btn" id="hud-explore-toggle" aria-pressed="false" title="Toggle Free Roam (E)">
            Explore
          </button>
        </nav>
      `;

      topbar.querySelector('[data-home]')?.addEventListener('click', () => onNavigate(0));
      for (const ch of CHAPTERS.slice(1)) {
        const btn = topbar.querySelector<HTMLButtonElement>(`[data-nav="${ch.id}"]`);
        if (btn) {
          btn.addEventListener('click', () => onNavigate(ch.anchor));
          this.navButtons.set(ch.id, btn);
        }
      }
      this.exploreBtn = topbar.querySelector<HTMLButtonElement>('#hud-explore-toggle');
      this.exploreBtn?.addEventListener('click', () => onToggleExplore?.());
    } else {
      this.exploreBtn = null;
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
          btn.addEventListener('click', () => onNavigate(ch.anchor));
          this.railButtons.set(ch.id, btn);
        }
      }
    }

    if (moodDock) {
      moodDock.innerHTML = MOOD_PRESET_ORDER.map((id) => {
        const p = MOOD_PRESETS[id];
        const isDefault = id === DEFAULT_MOOD_PRESET_ID;
        return `<button type="button" class="mood-btn${isDefault ? ' is-active' : ''}" data-mood-btn="${id}" aria-pressed="${isDefault}">
          <span>${p.label}</span>
          <kbd>${p.shortcut}</kbd>
        </button>`;
      }).join('');

      for (const id of MOOD_PRESET_ORDER) {
        const btn = moodDock.querySelector<HTMLButtonElement>(`[data-mood-btn="${id}"]`);
        if (btn) {
          btn.addEventListener('click', () => {
            btn.blur();
            onSelectMood?.(id);
          });
          this.moodButtons.set(id, btn);
        }
      }
    }

    this.statusText = document.getElementById('hud-status-text');
    this.railFill = document.getElementById('rail-fill');
  }

  public update(frame: FrameUpdate): void {
    const ch = getActiveChapter(frame.progress);
    const exploring = frame.mode === 'explore';

    if (this.lastMoodId !== frame.moodId) {
      this.lastMoodId = frame.moodId;
      for (const [id, btn] of this.moodButtons) {
        const active = id === frame.moodId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }

    if (this.exploreHint) {
      const zoneAction = frame.zone === 'interior' ? 'Step Outside' : 'Step Inside';
      const nextHint = `<span>WASD</span> Move <span class="hud-sep">·</span> <span>Shift</span> Sprint <span class="hud-sep">·</span> <span>Drag</span> Look <span class="hud-sep">·</span> <span>F</span> ${zoneAction} <span class="hud-sep">·</span> <span>E</span> Story`;
      if (this.exploreHint.dataset.zone !== frame.zone) {
        this.exploreHint.dataset.zone = frame.zone;
        this.exploreHint.innerHTML = nextHint;
      }
    }

    if (this.lastMode !== frame.mode) {
      this.lastMode = frame.mode;
      if (this.exploreBtn) {
        this.exploreBtn.textContent = exploring ? 'Story' : 'Explore';
        this.exploreBtn.setAttribute('aria-pressed', String(exploring));
        this.exploreBtn.classList.toggle('is-active', exploring);
      }
      if (this.exploreHint) {
        this.exploreHint.hidden = !exploring;
      }
    }

    if (this.railFill) {
      this.railFill.style.height = `${(frame.progress * 100).toFixed(1)}%`;
    }

    if (this.lastChapterId !== ch.id) {
      this.lastChapterId = ch.id;
      for (const [id, btn] of this.railButtons) {
        btn.classList.toggle('is-active', id === ch.id);
        btn.setAttribute('aria-current', id === ch.id ? 'step' : 'false');
      }
      for (const [id, btn] of this.navButtons) {
        btn.classList.toggle('is-active', id === ch.id);
      }
    }

    if (this.statusText) {
      const idx = String(CHAPTERS.findIndex((c) => c.id === ch.id) + 1).padStart(2, '0');
      const next = exploring
        ? `FREE ROAM · ${frame.mood.label.toUpperCase()}`
        : `${idx} / ${ch.title.toUpperCase()} · ${frame.mood.label.toUpperCase()}`;
      if (this.statusText.textContent !== next) {
        this.statusText.textContent = next;
      }
    }

    if (this.telemetryEl) {
      const t = frame.telemetry;
      const fpsInt = Math.round(frame.fps);
      const key = `${frame.mode}-${t.axisCode}-${t.elevationM}-${t.headingDeg}-${t.progressPct}-${fpsInt}`;
      if (key !== this.lastTelemetryKey) {
        this.lastTelemetryKey = key;
        this.telemetryEl.innerHTML = exploring
          ? `
          <span><strong>FREE ROAM</strong></span>
          <span class="hud-sep">·</span>
          <span>Y ${t.elevationM.toFixed(1)}M</span>
          <span class="hud-sep">·</span>
          <span>HDG ${String(t.headingDeg).padStart(3, '0')}°</span>
          <span class="hud-sep">·</span>
          <span>${fpsInt} FPS</span>
        `
          : `
          <span><strong>${t.axisLabel}</strong></span>
          <span class="hud-sep">·</span>
          <span>Y ${t.elevationM.toFixed(1)}M</span>
          <span class="hud-sep">·</span>
          <span>HDG ${String(t.headingDeg).padStart(3, '0')}°</span>
          <span class="hud-sep">·</span>
          <span>${String(t.progressPct).padStart(2, '0')}%</span>
        `;
      }
    }
  }
}
