import { CHAPTERS, getActiveChapter } from '../config/chapters.ts';
import type { PortfolioConfig } from '../config/portfolio.ts';
import type { FrameUpdate } from '../scene/experience.ts';

export class Hud {
  private readonly statusText: HTMLElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly railFill: HTMLElement | null;
  private readonly railButtons = new Map<string, HTMLButtonElement>();
  private readonly navButtons = new Map<string, HTMLButtonElement>();
  private lastChapterId = '';
  private lastTelemetryKey = '';

  constructor(config: PortfolioConfig, onNavigate: (anchorProgress: number) => void) {
    const topbar = document.getElementById('hud-topbar');
    const rail = document.getElementById('hud-rail');
    this.telemetryEl = document.getElementById('hud-telemetry');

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
          <span id="hud-status-text">01 / APPROACH · DAWN MIST</span>
        </div>
        <nav class="hud-nav" aria-label="Primary sections">
          ${navButtonsHtml}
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

    this.statusText = document.getElementById('hud-status-text');
    this.railFill = document.getElementById('rail-fill');
  }

  public update(frame: FrameUpdate): void {
    const ch = getActiveChapter(frame.progress);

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
      const next = `${idx} / ${ch.title.toUpperCase()} · ${frame.mood.label.toUpperCase()}`;
      if (this.statusText.textContent !== next) {
        this.statusText.textContent = next;
      }
    }

    if (this.telemetryEl) {
      const t = frame.telemetry;
      const key = `${t.axisCode}-${t.elevationM}-${t.headingDeg}-${t.progressPct}`;
      if (key !== this.lastTelemetryKey) {
        this.lastTelemetryKey = key;
        this.telemetryEl.innerHTML = `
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
