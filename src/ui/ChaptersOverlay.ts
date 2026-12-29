import gsap from 'gsap';
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';
import { SplitText } from 'gsap/SplitText';
import { CHAPTERS, getChapterOpacity, type ChapterId } from '../config/chapters.ts';
import type { PortfolioConfig, ProjectItem } from '../config/portfolio.ts';

gsap.registerPlugin(SplitText, ScrambleTextPlugin);

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const CHAPTER_GUIDANCE: Record<ChapterId, string> = {
  approach: 'Scroll to enter the clearing · Click Enter with Sound or the Sound pill for music',
  threshold: 'Click the brass plaque to connect · Keep scrolling to step inside',
  craft: 'Click any framed project on the timber wall to open its case study',
  desk: 'Click the open journal for notes or the clipboard for resume',
  hearth: 'Click the brass phonograph for YouTube music · Click the logs to stoke the fire',
  gallery: 'Click any painting to inspect the unfiltered original',
  finale: 'Click the moon to launch a shooting star · Try Explore to roam freely',
};

/**
 * Non-blocking spatial editorial overlay with actionable guidance cues
 * and GSAP SplitText + ScrambleTextPlugin arrival beats.
 */
export class ChaptersOverlay {
  private readonly panels = new Map<ChapterId, HTMLElement>();
  private readonly guidancePill: HTMLElement | null;
  private readonly reducedMotion: boolean;
  private lastArrivedChapter: ChapterId | '' = '';
  private activeSplit: SplitText | null = null;

  constructor(
    config: PortfolioConfig,
    actions: {
      onScrollTo: (progress: number) => void;
      onEnterWithSound: () => void;
      onOpenProject: (project: ProjectItem, trigger: HTMLButtonElement) => void;
      onOpenContact: () => void;
      onOpenBlog: () => void;
      onOpenProcess: () => void;
      onOpenPhonograph: () => void;
      onResumeClick: () => void;
      onCopyEmail: () => void;
    }
  ) {
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.guidancePill = document.getElementById('chapter-guidance');
    const root = document.getElementById('chapters-root');
    if (!root) return;

    const projectPills = config.projects
      .map(
        (p) =>
          `<button type="button" class="pill-btn" data-project-id="${escapeHtml(p.id)}">${escapeHtml(p.index)} ${escapeHtml(p.title)}</button>`
      )
      .join('');

    root.innerHTML = `
      <!-- 01. Approach (Exterior Trailhead) -->
      <section class="chapter-panel chapter-panel--approach" data-chapter="approach" aria-label="Introduction">
        <div class="chapter-content hero-content">
          <div class="eyebrow" data-scramble-label="01 / APPROACH">${escapeHtml(config.hero.eyebrow)}</div>
          <h1 class="hero-title" data-split-heading="true">${escapeHtml(config.hero.headlinePrefix)}<br /><span class="title-accent">${escapeHtml(config.hero.headlineItalic)}</span></h1>
          <p class="lead-copy">${escapeHtml(config.hero.subline)}</p>
          <div class="hero-cta-row">
            <button type="button" class="scroll-cue" id="hero-scroll-cue">
              <span class="scroll-cue-line" aria-hidden="true"></span>
              <span>Walk toward the porch</span>
            </button>
            <button type="button" class="pill-btn pill-btn--accent hero-sound-btn" id="hero-enter-sound">
              Enter with Sound
            </button>
            <button type="button" class="pill-btn hero-sec-btn liquid-glass-pill" id="hero-selected-work">
              Selected Work
            </button>
            ${
              config.owner.resumeUrl
                ? `<a class="pill-btn hero-sec-btn liquid-glass-pill" id="hero-resume-link" href="${escapeHtml(config.owner.resumeUrl)}" target="_blank" rel="noopener">Resume PDF ↗</a>`
                : ''
            }
          </div>
          <p class="hero-guidance-line">${CHAPTER_GUIDANCE.approach}</p>
        </div>
      </section>

      <!-- 02. Porch Nameplate & Window Push-In -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="threshold" aria-label="Porch Contact">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow" data-scramble-label="02 / PORCH">02 / Porch</span>
            <h2 class="caption-title" data-split-heading="true">Click the brass plaque to connect</h2>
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
            <span class="caption-eyebrow" data-scramble-label="03 / WORK">03 / Work</span>
            <h2 class="caption-title" data-split-heading="true">Selected projects</h2>
          </div>
          <div class="caption-bar-actions">${projectPills}</div>
        </div>
      </section>

      <!-- 04. Macro Study Desk / Blog & Resume -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="desk" aria-label="Study Desk Blog and Resume">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow" data-scramble-label="04 / DESK">04 / Desk</span>
            <h2 class="caption-title" data-split-heading="true">Field notes &amp; resume</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="desk-blog-btn">Journal</button>
            <button type="button" class="pill-btn" id="desk-resume-btn">Resume PDF</button>
          </div>
        </div>
      </section>

      <!-- 05. Hearth Lounge / Process -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="hearth" aria-label="Process and Capabilities">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow" data-scramble-label="05 / PROCESS">05 / Process</span>
            <h2 class="caption-title" data-split-heading="true">From memory layout to motion</h2>
          </div>
          <div class="caption-bar-actions">
            <button type="button" class="pill-btn pill-btn--accent" id="hearth-process-btn">Capabilities &amp; Process</button>
            <button type="button" class="pill-btn" id="hearth-phonograph-btn">Play Vinyl</button>
          </div>
        </div>
      </section>

      <!-- 06. Gallery Wall -->
      <section class="chapter-panel chapter-panel--bar" data-chapter="gallery" aria-label="Gallery Wall">
        <div class="caption-bar liquid-glass-card">
          <div class="caption-bar-copy">
            <span class="caption-eyebrow" data-scramble-label="06 / GALLERY">06 / Gallery</span>
            <h2 class="caption-title" data-split-heading="true">Click any painting for the unfiltered original</h2>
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
            <span class="caption-eyebrow" data-scramble-label="07 / NIGHT SKY">07 / Night Sky</span>
            <h2 class="caption-title" data-split-heading="true">Stay a while under the pines</h2>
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
    root.querySelector('#hero-enter-sound')?.addEventListener('click', () => {
      actions.onEnterWithSound();
      actions.onScrollTo(CHAPTERS[1]!.anchor);
    });
    root.querySelector('#hero-selected-work')?.addEventListener('click', () => {
      actions.onScrollTo(CHAPTERS[2]!.anchor);
    });
    root.querySelector('#porch-contact-btn')?.addEventListener('click', actions.onOpenContact);
    root.querySelector('#porch-copy-email')?.addEventListener('click', actions.onCopyEmail);
    root.querySelector('#desk-blog-btn')?.addEventListener('click', actions.onOpenBlog);
    root.querySelector('#desk-resume-btn')?.addEventListener('click', actions.onResumeClick);
    root.querySelector('#hearth-process-btn')?.addEventListener('click', actions.onOpenProcess);
    root.querySelector('#hearth-phonograph-btn')?.addEventListener('click', actions.onOpenPhonograph);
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

  private playArrivalBeat(chapterId: ChapterId, panel: HTMLElement): void {
    if (this.reducedMotion) return;
    // Revert previous SplitText safely so DOM stays clean across revisits
    if (this.activeSplit) {
      this.activeSplit.revert();
      this.activeSplit = null;
    }

    const labelEl = panel.querySelector<HTMLElement>('[data-scramble-label]');
    if (labelEl) {
      const finalText = labelEl.dataset.scrambleLabel ?? labelEl.textContent ?? '';
      gsap.fromTo(
        labelEl,
        { scrambleText: { text: finalText, chars: '0123456789/·_', speed: 0.65 } },
        { duration: 0.28, scrambleText: { text: finalText, chars: '0123456789/·_', speed: 0.65 }, overwrite: 'auto' }
      );
    }

    const headingEl = panel.querySelector<HTMLElement>('[data-split-heading]');
    if (headingEl && chapterId !== 'approach') {
      try {
        this.activeSplit = SplitText.create(headingEl, {
          type: 'lines',
          mask: 'lines',
          autoSplit: true,
        });
        gsap.from(this.activeSplit.lines, {
          yPercent: 105,
          opacity: 0,
          duration: 0.42,
          stagger: 0.05,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        });
      } catch {
        // Fallback silently if fonts haven't settled yet
      }
    }
  }

  public update(progress: number): void {
    let dominant: { id: ChapterId; opacity: number; panel: HTMLElement } | null = null;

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

      if (!dominant || opacity > dominant.opacity) {
        dominant = { id: ch.id, opacity, panel };
      }
    }

    if (dominant && dominant.opacity > 0.65 && dominant.id !== this.lastArrivedChapter) {
      this.lastArrivedChapter = dominant.id;
      this.playArrivalBeat(dominant.id, dominant.panel);
    }

    if (this.guidancePill) {
      const showDockGuidance = dominant && dominant.id !== 'approach' && dominant.opacity > 0.35;
      this.guidancePill.hidden = !showDockGuidance;
      if (showDockGuidance && dominant) {
        const text = CHAPTER_GUIDANCE[dominant.id];
        if (this.guidancePill.textContent !== text) {
          this.guidancePill.textContent = text;
        }
      }
    }
  }
}
