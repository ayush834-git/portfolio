import { CHAPTERS, getChapterOpacity, type ChapterId } from '../config/chapters.ts';
import type { PortfolioConfig, ProjectItem } from '../config/portfolio.ts';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Spatial 6-stop editorial overlay:
 *  - Leaves the vaulted 3D Craft Wall, Study Desk, Hearth & Gallery fully unobstructed!
 *  - Provides subtle side/corner cues + fast buttons for recruiters and keyboard users.
 */
export class ChaptersOverlay {
  private readonly panels = new Map<ChapterId, HTMLElement>();

  constructor(
    config: PortfolioConfig,
    actions: {
      onScrollTo: (progress: number) => void;
      onOpenProject: (project: ProjectItem, trigger: HTMLButtonElement) => void;
      onOpenContact: () => void;
      onOpenBlog: () => void;
      onResumeClick: () => void;
      onCopyEmail: () => void;
    }
  ) {
    const root = document.getElementById('chapters-root');
    if (!root) return;

    const projectPills = config.projects
      .map(
        (p) =>
          `<button type="button" class="mini-chip" data-project-id="${escapeHtml(p.id)}">${escapeHtml(p.index)} · ${escapeHtml(p.title)}</button>`
      )
      .join('');

    const capabilitiesHtml = config.capabilities
      .map(
        (c) => `
        <div class="cap-row">
          <span class="mono-label">${escapeHtml(c.index)}</span>
          <div>
            <div class="cap-title">${escapeHtml(c.title)}</div>
            <div class="cap-desc">${escapeHtml(c.description)}</div>
            <div class="cap-tools">${c.tools.map(escapeHtml).join(' · ')}</div>
          </div>
        </div>`
      )
      .join('');

    root.innerHTML = `
      <!-- 01. Approach (Exterior Trailhead) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--approach" data-chapter="approach" aria-label="Introduction">
        <div class="chapter-content">
          <div class="eyebrow">${escapeHtml(config.hero.eyebrow)}</div>
          <h1 class="hero-title">${escapeHtml(config.hero.headlinePrefix)}<br /><em>${escapeHtml(config.hero.headlineItalic)}</em></h1>
          <p class="lead-copy">${escapeHtml(config.hero.subline)}</p>
          <button type="button" class="scroll-cue" id="hero-scroll-cue">
            <span class="scroll-cue-line" aria-hidden="true"></span>
            <span>Walk toward the porch</span>
          </button>
        </div>
      </section>

      <!-- 02. Porch Nameplate / Contact (Exterior — docked bottom-right so brass plaque stays 100% clear!) -->
      <section class="chapter-panel chapter-panel--right chapter-panel--corner" data-chapter="threshold" aria-label="Porch Contact">
        <div class="chapter-content corner-card">
          <div class="eyebrow">02 / PORCH · CONTACT</div>
          <h2 class="corner-title">Click the brass <em>plaque</em>.</h2>
          <p class="corner-copy">${escapeHtml(config.contact.note)}</p>
          <div class="corner-actions">
            <button type="button" class="btn-primary" id="porch-contact-btn">Open Contact Card</button>
            <button type="button" class="btn-ghost" id="porch-copy-email">Copy Email</button>
          </div>
        </div>
      </section>

      <!-- 03. Craft Wall / Work (Interior — 3D frames unobstructed!) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--corner" data-chapter="craft" aria-label="Craft Wall Work">
        <div class="chapter-content corner-card">
          <div class="eyebrow">03 / CRAFT WALL · WORK</div>
          <h2 class="corner-title">Built to <em>endure</em> scrutiny.</h2>
          <p class="corner-copy">Click any framed project on the timber wall ahead, or jump straight to a case study:</p>
          <div class="chip-row">${projectPills}</div>
        </div>
      </section>

      <!-- 04. Study Desk & Tea (Interior — Blog + Resume) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--corner" data-chapter="desk" aria-label="Study Desk Blog and Resume">
        <div class="chapter-content corner-card">
          <div class="eyebrow">04 / STUDY DESK · BLOG &amp; RESUME</div>
          <h2 class="corner-title">Field notes &amp; <em>tea</em>.</h2>
          <p class="corner-copy">Click the open leather journal for build notes or the brass-clipped folio for the resume.</p>
          <div class="corner-actions">
            <button type="button" class="btn-primary" id="desk-blog-btn">Read Journal</button>
            <button type="button" class="btn-ghost" id="desk-resume-btn">Resume PDF</button>
          </div>
        </div>
      </section>

      <!-- 05. Hearth & Drafting Corner (Interior — Process docked bottom-right so stove, chair, cabinet, oil lamp & drafting board stay wide open!) -->
      <section class="chapter-panel chapter-panel--right chapter-panel--corner" data-chapter="hearth" aria-label="Process and Capabilities">
        <div class="chapter-content hearth-card">
          <div class="eyebrow">05 / HEARTH · PROCESS</div>
          <h2 class="corner-title">From <em>memory layout</em> to motion.</h2>
          <div class="cap-list">${capabilitiesHtml}</div>
        </div>
      </section>

      <!-- 06. Gallery Wall (Interior) -->
      <section class="chapter-panel chapter-panel--right chapter-panel--corner" data-chapter="gallery" aria-label="Gallery Wall">
        <div class="chapter-content corner-card">
          <div class="eyebrow">06 / GALLERY WALL</div>
          <h2 class="corner-title">Studies &amp; <em>moments</em>.</h2>
          <p class="corner-copy">Click any framed painting on the South-West wall to view the unfiltered original up close.</p>
          <button type="button" class="btn-ghost" id="gallery-top-btn">Sit on the Porch →</button>
        </div>
      </section>

      <!-- 07. Porch Chair Night-Sky Finale (Exterior) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--corner" data-chapter="finale" aria-label="Night Sky Finale">
        <div class="chapter-content corner-card">
          <div class="eyebrow">07 / PORCH CHAIR · NIGHT SKY</div>
          <h2 class="corner-title">Stay a while under the <em>pines</em>.</h2>
          <p class="corner-copy">Thanks for walking through the cabin. Pull up the Adirondack chair, or head back to the trailhead.</p>
          <div class="corner-actions">
            <button type="button" class="btn-primary" id="finale-contact-btn">Get in Touch</button>
            <button type="button" class="btn-ghost" id="finale-top-btn">Back to Trailhead ↑</button>
          </div>
        </div>
      </section>
    `;

    for (const ch of CHAPTERS) {
      const el = root.querySelector<HTMLElement>(`[data-chapter="${ch.id}"]`);
      if (el) this.panels.set(ch.id, el);
    }

    root.querySelector('#hero-scroll-cue')?.addEventListener('click', () => {
      actions.onScrollTo(CHAPTERS[1]!.anchor);
    });
    root.querySelector('#porch-contact-btn')?.addEventListener('click', actions.onOpenContact);
    root.querySelector('#porch-copy-email')?.addEventListener('click', actions.onCopyEmail);
    root.querySelector('#desk-blog-btn')?.addEventListener('click', actions.onOpenBlog);
    root.querySelector('#desk-resume-btn')?.addEventListener('click', actions.onResumeClick);
    root.querySelector('#gallery-top-btn')?.addEventListener('click', () => actions.onScrollTo(CHAPTERS[6]!.anchor));
    root.querySelector('#finale-contact-btn')?.addEventListener('click', actions.onOpenContact);
    root.querySelector('#finale-top-btn')?.addEventListener('click', () => actions.onScrollTo(0));

    for (const project of config.projects) {
      const btn = root.querySelector<HTMLButtonElement>(`[data-project-id="${project.id}"]`);
      if (btn) {
        btn.addEventListener('click', () => actions.onOpenProject(project, btn));
      }
    }
  }

  public update(progress: number): void {
    for (const ch of CHAPTERS) {
      const panel = this.panels.get(ch.id);
      if (!panel) continue;
      const opacity = getChapterOpacity(progress, ch, 0.032);
      const mid = (ch.range[0] + ch.range[1]) * 0.5;
      const shiftY = Math.max(-18, Math.min(18, (mid - progress) * 70));

      panel.style.opacity = opacity.toFixed(3);
      panel.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;

      const interactive = opacity > 0.45;
      panel.classList.toggle('is-interactive', interactive);
      panel.setAttribute('aria-hidden', interactive ? 'false' : 'true');
    }
  }
}
