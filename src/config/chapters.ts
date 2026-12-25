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
  /** Scroll range in [0, 1], contiguous across all 7 stops */
  range: readonly [number, number];
  /** Target scroll stop for nav dot clicks */
  anchor: number;
  align: 'left' | 'right' | 'center';
}

export const DOOR_THRESHOLD_OPEN_START = 0.22;
export const WINDOW_SWAP_T = 0.29;
export const DOOR_SWAP_T = WINDOW_SWAP_T;
export const DOOR_THRESHOLD_OPEN_END = 0.29;
export const DESK_CUT_T = 0.485;
export const HEARTH_CUT_T = 0.6;
export const GALLERY_CUT_T = 0.74;
export const FINALE_SWAP_T = 0.88;

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    id: 'approach',
    roman: 'I',
    title: 'Approach',
    navLabel: 'Home',
    axisCode: 'Z-AXIS',
    axisLabel: 'EXT · TRAIL APPROACH',
    zone: 'exterior',
    range: [0.0, 0.14],
    anchor: 0.0,
    align: 'left',
  },
  {
    id: 'threshold',
    roman: 'II',
    title: 'Porch',
    navLabel: 'Contact',
    axisCode: 'PORCH',
    axisLabel: 'EXT · NAMEPLATE & WINDOW',
    zone: 'exterior',
    range: [0.14, 0.29],
    anchor: 0.22,
    align: 'left',
  },
  {
    id: 'craft',
    roman: 'III',
    title: 'Work',
    navLabel: 'Work',
    axisCode: 'NORTH',
    axisLabel: 'INT · CRAFT WALL',
    zone: 'interior',
    range: [0.29, 0.44],
    anchor: 0.37,
    align: 'left',
  },
  {
    id: 'desk',
    roman: 'IV',
    title: 'Desk',
    navLabel: 'Desk',
    axisCode: 'EAST',
    axisLabel: 'INT · MACRO STUDY DESK',
    zone: 'interior',
    range: [0.44, 0.6],
    anchor: 0.55,
    align: 'left',
  },
  {
    id: 'hearth',
    roman: 'V',
    title: 'Process',
    navLabel: 'Process',
    axisCode: 'WEST',
    axisLabel: 'INT · HEARTH LOUNGE',
    zone: 'interior',
    range: [0.6, 0.74],
    anchor: 0.67,
    align: 'right',
  },
  {
    id: 'gallery',
    roman: 'VI',
    title: 'Gallery',
    navLabel: 'Gallery',
    axisCode: 'SOUTH',
    axisLabel: 'INT · GALLERY WALL',
    zone: 'interior',
    range: [0.74, 0.88],
    anchor: 0.855,
    align: 'right',
  },
  {
    id: 'finale',
    roman: 'VII',
    title: 'Night Sky',
    navLabel: 'Sky',
    axisCode: 'PORCH',
    axisLabel: 'EXT · PORCH CHAIR FINALE',
    zone: 'exterior',
    range: [0.88, 1.0],
    anchor: 0.96,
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
export function getChapterOpacity(progress: number, chapter: ChapterDefinition, feather = 0.026): number {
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
