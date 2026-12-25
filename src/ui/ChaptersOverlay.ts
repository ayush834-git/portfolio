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
 * Non-blocking spatial editorial overlay:
 *  - Stop 01 (Hero): Clean floating Instrument Serif typography on the left.
 *  - Stops 02–07: Sleek, compact bottom-edge frosted squircle caption bars leaving
 *    80–85% of the 3D cabin unobstructed. Full details open cleanly in a rounded glass drawer.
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
      onOpenProcess: () => void;
      onResumeClick: () => void;
      onCopyEmail: () => void;
    }
  ) {
    const root = document.getElementById('chapters-root');
    if (!root) return;

    const projectPills = config.projects
      .map(
        (p) =>
          `<button type="button" class="pill-btn" data-project-id="${escapeHtml(p.id)}">${escapeHtml(p.index)} ${escapeHtml(p.title)}</button>`
      )
      .join('');

    root.innerHTML = `
      <!-- 01. Approach (Exterior Trailhead — clean floating serif hero, zero card) -->
      <section class="chapter-panel chapter-panel--approach" data-chapter="approach" aria-label="Introduction">
        <div class="chapter-content hero-content">
          <div class="eyebrow">${escapeHtml(config.hero.eyebrow)}</div>
          <h1 class="hero-title">${escapeHtml(config.hero.headlinePrefix)}<br /><em>${escapeHtml(config.hero.headlineItalic)}</em></h1>
          <p class="lead-copy">${escapeHtml(config.hero.subline)}</p>
          <button type="button" class="scroll-cue" id="hero-scroll-cue">
            <span class="scroll-cue-line" aria-hidden="true"></span>
            <span>Walk toward the porch</span>
          </button>
        </div>
      </section>

      <!-- 02. Porch Nameplate & Window Push-In -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="threshold" aria-label="Porch Contact">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">02 / Porch</span>
            <h2 class="caption-title">Click the brass <em>plaque</em> to connect.</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="porch-contact-btn">Contact</button>
            <button type="button" class="pill-btn" id="porch-copy-email">Copy Email</button>
          </div>
        </div>
      </section>

      <!-- 03. Craft Wall / Work -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="craft" aria-label="Craft Wall Work">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">03 / Work</span>
            <h2 class="caption-title">Selected <em>projects</em></h2>
          </div>
          <div class="caption-bar-actions">${projectPills}</div>
        </div>
      </section>

      <!-- 04. Macro Study Desk / Blog & Resume -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="desk" aria-label="Study Desk Blog and Resume">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">04 / Desk</span>
            <h2 class="caption-title">Field notes &amp; <em>resume</em>.</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="desk-blog-btn">Journal</button>
            <button type="button" class="pill-btn" id="desk-resume-btn">Resume PDF</button>
          </div>
        </div>
      </section>

      <!-- 05. Hearth Lounge / Process (full capabilities open in frosted drawer on demand!) -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="hearth" aria-label="Process and Capabilities">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">05 / Process</span>
            <h2 class="caption-title">From <em>memory layout</em> to motion.</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="hearth-process-btn">Capabilities &amp; Process</button>
          </div>
        </div>
      </section>

      <!-- 06. Gallery Wall -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="gallery" aria-label="Gallery Wall">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">06 / Gallery</span>
            <h2 class="caption-title">Click any painting for the <em>unfiltered</em> original.</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn" id="gallery-next-btn">Night Sky →</button>
          </div>
        </div>
      </section>

      <!-- 07. Porch Chair Night-Sky Finale -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="finale" aria-label="Night Sky Finale">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow">07 / Night Sky</span>
            <h2 class="caption-title">Stay a while under the <em>pines</em>.</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="finale-contact-btn">Get in Touch</button>
            <button type="button" class="pill-btn" id="finale-top-btn">Trailhead ↑</button>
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
    root.querySelector('#hearth-process-btn')?.addEventListener('click', actions.onOpenProcess);
    root.querySelector('#gallery-next-btn')?.addEventListener('click', () => actions.onScrollTo(CHAPTERS[6]!.anchor));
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
      const opacity = getChapterOpacity(progress, ch, 0.024);
      const mid = (ch.range[0] + ch.range[1]) * 0.5;
      const shiftY = Math.max(-14, Math.min(14, (mid - progress) * 55));

      panel.style.opacity = opacity.toFixed(3);
      panel.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;
      // Hide inactive panels from Chromium compositor so strictly <= 4 backdrop-filter layers allocate at once
      panel.style.visibility = opacity <= 0.01 ? 'hidden' : 'visible';

      const interactive = opacity > 0.45;
      panel.classList.toggle('is-interactive', interactive);
      panel.setAttribute('aria-hidden', interactive ? 'false' : 'true');
    }
  }
}
