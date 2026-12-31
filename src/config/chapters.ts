export type ChapterId =
  | 'approach'
  | 'threshold'
  | 'craft'
  | 'desk'
  | 'hearth'
  | 'gallery'
  | 'finale';

export type ChapterZone = 'exterior' | 'interior';

export interface ChapterDefinition {
  id: ChapterId;
  roman: string;
  title: string;
  navLabel: string;
  axisCode: string;
  axisLabel: string;
  zone: ChapterZone;
  /** Scroll range in [0, 1], aligned with the 5-Act weighted camera choreography */
  range: readonly [number, number];
  /** Target scroll stop for nav dot clicks */
  anchor: number;
  align: 'left' | 'right' | 'center';
}

// 5-Act Weighted Scroll Allocation:
//   Act 1 — Clearing Approach:   0.00 -> 0.22 (22%)
//   Act 2 — Porch Threshold:     0.22 -> 0.38 (16%, brisk doorway arc)
//   Act 3 — Maker's Desk (Work + Desk): 0.38 -> 0.68 (30%, generous linger)
//   Act 4 — Hearth (+ Gallery):  0.68 -> 0.86 (18%)
//   Act 5 — Night Sky Crane-Up:  0.86 -> 1.00 (14%)
export const DOOR_THRESHOLD_OPEN_START = 0.3;
export const WINDOW_SWAP_T = 0.38;
export const DOOR_SWAP_T = WINDOW_SWAP_T;
export const DOOR_THRESHOLD_OPEN_END = 0.375;
export const DESK_CUT_T = 0.49;
export const HEARTH_CUT_T = 0.68;
export const GALLERY_CUT_T = 0.8;
export const FINALE_SWAP_T = 0.855;

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    id: 'approach',
    roman: 'I',
    title: 'Approach',
    navLabel: 'Home',
    axisCode: 'ACT 1',
    axisLabel: 'EXT · CLEARING APPROACH',
    zone: 'exterior',
    range: [0.0, 0.22],
    anchor: 0.0,
    align: 'left',
  },
  {
    id: 'threshold',
    roman: 'II',
    title: 'Porch',
    navLabel: 'Contact',
    axisCode: 'ACT 2',
    axisLabel: 'EXT · PORCH THRESHOLD',
    zone: 'exterior',
    range: [0.22, 0.38],
    anchor: 0.29,
    align: 'left',
  },
  {
    id: 'craft',
    roman: 'III',
    title: 'Work',
    navLabel: 'Work',
    axisCode: 'ACT 3',
    axisLabel: 'INT · CRAFT WALL',
    zone: 'interior',
    range: [0.38, 0.49],
    anchor: 0.435,
    align: 'left',
  },
  {
    id: 'desk',
    roman: 'IV',
    title: 'Desk',
    navLabel: 'Desk',
    axisCode: 'ACT 3',
    axisLabel: 'INT · MAKERS DESK',
    zone: 'interior',
    range: [0.49, 0.68],
    anchor: 0.585,
    align: 'left',
  },
  {
    id: 'hearth',
    roman: 'V',
    title: 'Process',
    navLabel: 'Process',
    axisCode: 'ACT 4',
    axisLabel: 'INT · HEARTH LOUNGE',
    zone: 'interior',
    range: [0.68, 0.8],
    anchor: 0.74,
    align: 'right',
  },
  {
    id: 'gallery',
    roman: 'VI',
    title: 'Gallery',
    navLabel: 'Gallery',
    axisCode: 'ACT 4',
    axisLabel: 'INT · GALLERY WALL',
    zone: 'interior',
    range: [0.8, 0.855],
    anchor: 0.825,
    align: 'right',
  },
  {
    id: 'finale',
    roman: 'VII',
    title: 'Night Sky',
    navLabel: 'Sky',
    axisCode: 'ACT 5',
    axisLabel: 'EXT · NIGHT SKY FINALE',
    zone: 'exterior',
    range: [0.855, 1.0],
    anchor: 0.974,
    align: 'left',
  },
];

export function getActiveChapter(progress: number): ChapterDefinition {
  const t = Math.max(0, Math.min(1, progress));
  for (let i = 0; i < CHAPTERS.length; i++) {
    const chapter = CHAPTERS[i]!;
    const isLast = i === CHAPTERS.length - 1;
    if (t >= chapter.range[0] && (t < chapter.range[1] || (isLast && t <= 1))) {
      return chapter;
    }
  }
  return CHAPTERS[0]!;
}

/** Smooth 0->1->0 visibility envelope for a chapter's DOM panel */
export function getChapterOpacity(progress: number, chapter: ChapterDefinition, feather = 0.024): number {
  const [start, end] = chapter.range;
  const t = Math.max(0, Math.min(1, progress));

  const fadeIn =
    start <= 0.001
      ? 1
      : smoothstep(start - feather * 0.3, start + feather * 0.85, t);

  const fadeOut =
    end >= 0.999
      ? 1
      : 1 - smoothstep(end - feather * 0.85, end + feather * 0.3, t);

  return Math.max(0, Math.min(1, fadeIn * fadeOut));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}
