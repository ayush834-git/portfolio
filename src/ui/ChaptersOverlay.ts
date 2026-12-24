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

export class ChaptersOverlay {
  private readonly panels = new Map<ChapterId, HTMLElement>();

  constructor(
    config: PortfolioConfig,
    actions: {
      onScrollTo: (progress: number) => void;
      onOpenProject: (project: ProjectItem, trigger: HTMLButtonElement) => void;
      onCopyEmail: () => void;
    }
  ) {
    const root = document.getElementById('chapters-root');
    if (!root) return;

    const projectsHtml = config.projects
      .map(
        (p) => `
        <button type="button" class="project-card" data-project-id="${escapeHtml(p.id)}">
          <div class="project-card-media">
            <img src="${escapeHtml(p.plateImage)}" alt="${escapeHtml(p.plateAlt)}" loading="eager" decoding="async" />
            <span class="project-card-index">${escapeHtml(p.index)} / ${escapeHtml(p.year)}</span>
          </div>
          <div class="project-card-body">
            <div>
              <div class="project-card-title">${escapeHtml(p.title)}</div>
              <div class="project-card-sub">${escapeHtml(p.subtitle)}</div>
            </div>
            <span class="project-card-arrow">Case Study →</span>
          </div>
        </button>`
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

    const processHtml = config.process
      .map(
        (s) => `
        <div class="process-item">
          <span class="mono-label">${escapeHtml(s.phase)}</span>
          <strong>${escapeHtml(s.title)}</strong>
          <p>${escapeHtml(s.detail)}</p>
        </div>`
      )
      .join('');

    const socialsHtml = config.owner.socials
      .map(
        (s) => `
        <a class="social-link" href="${escapeHtml(s.href)}" ${s.href.startsWith('http') ? 'target="_blank" rel="noreferrer"' : ''}>
          <span>${escapeHtml(s.label)}</span>
          <span>${escapeHtml(s.handle)}</span>
        </a>`
      )
      .join('');

    root.innerHTML = `
      <!-- I. Approach (Dawn Mist) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--approach" data-chapter="approach" aria-label="Introduction">
        <div class="chapter-content">
          <div class="eyebrow">${escapeHtml(config.hero.eyebrow)}</div>
          <h1 class="hero-title">${escapeHtml(config.hero.headlinePrefix)}<br /><em>${escapeHtml(config.hero.headlineItalic)}</em></h1>
          <p class="lead-copy">${escapeHtml(config.hero.subline)}</p>
          <button type="button" class="scroll-cue" id="hero-scroll-cue">
            <span class="scroll-cue-line" aria-hidden="true"></span>
            <span>Scroll along the trail</span>
          </button>
        </div>
      </section>

      <!-- II. Threshold (Morning Porch Track) -->
      <section class="chapter-panel chapter-panel--right" data-chapter="threshold" aria-label="About">
        <div class="chapter-content">
          <div class="eyebrow">${escapeHtml(config.about.eyebrow)}</div>
          <h2 class="section-title">${escapeHtml(config.about.heading)}</h2>
          ${config.about.paragraphs.map((p) => `<p class="body-copy">${escapeHtml(p)}</p>`).join('')}
          <dl class="facts-grid">
            ${config.about.highlights
              .map(
                (h) => `
              <div>
                <dt class="fact-label">${escapeHtml(h.label)}</dt>
                <dd class="fact-value">${escapeHtml(h.value)}</dd>
              </div>`
              )
              .join('')}
          </dl>
        </div>
      </section>

      <!-- III. Craft (Golden Hour Side Orbit — Selected Work) -->
      <section class="chapter-panel chapter-panel--left chapter-panel--craft" data-chapter="craft" aria-label="Selected Work">
        <div class="chapter-content work-layout">
          <div class="work-header">
            <div>
              <div class="eyebrow">03 / CRAFT · SELECTED WORK</div>
              <h2 class="section-title">Built to <em>endure</em> scrutiny.</h2>
            </div>
            <span class="mono-label">[01 — 0${config.projects.length}] SAMPLE CASE STUDIES</span>
          </div>
          <div class="work-grid">${projectsHtml}</div>
        </div>
      </section>

      <!-- IV. Canopy (Blue Hour Y-Axis Crane — Capabilities & Process) -->
      <section class="chapter-panel chapter-panel--left" data-chapter="canopy" aria-label="Capabilities and Process">
        <div class="chapter-content canopy-layout">
          <div class="eyebrow">04 / CANOPY · CAPABILITIES</div>
          <h2 class="section-title">From <em>memory layout</em> to motion.</h2>
          <div class="cap-list">${capabilitiesHtml}</div>
          <div class="process-strip">${processHtml}</div>
        </div>
      </section>

      <!-- V. Hearth (Twilight Lantern Return — Contact) -->
      <section class="chapter-panel chapter-panel--right" data-chapter="hearth" aria-label="Contact">
        <div class="chapter-content">
          <div class="eyebrow">${escapeHtml(config.contact.eyebrow)}</div>
          <h2 class="section-title">${escapeHtml(config.contact.headlinePrefix)}<br /><em>${escapeHtml(config.contact.headlineItalic)}</em></h2>
          <p class="lead-copy">${escapeHtml(config.contact.note)}</p>
          <div class="contact-actions">
            <button type="button" class="btn-primary" id="copy-email-btn">Copy Email · ${escapeHtml(config.owner.email)}</button>
            <button type="button" class="btn-ghost" id="back-top-btn">Back to Trailhead ↑</button>
          </div>
          <div class="socials-list">${socialsHtml}</div>
          <div class="contact-meta">
            <span>${escapeHtml(config.owner.availability)}</span>
            <span>${escapeHtml(config.owner.coordinates)}</span>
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
    root.querySelector('#copy-email-btn')?.addEventListener('click', () => actions.onCopyEmail());
    root.querySelector('#back-top-btn')?.addEventListener('click', () => actions.onScrollTo(0));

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
      const opacity = getChapterOpacity(progress, ch, 0.042);
      const mid = (ch.range[0] + ch.range[1]) * 0.5;
      const shiftY = Math.max(-22, Math.min(22, (mid - progress) * 90));

      panel.style.opacity = opacity.toFixed(3);
      panel.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;

      const interactive = opacity > 0.45;
      panel.classList.toggle('is-interactive', interactive);
      panel.setAttribute('aria-hidden', interactive ? 'false' : 'true');
    }
  }
}
