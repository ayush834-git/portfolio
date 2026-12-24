export type ChapterId = 'approach' | 'threshold' | 'craft' | 'canopy' | 'hearth';

export interface ChapterDefinition {
  id: ChapterId;
  roman: string;
  title: string;
  navLabel: string;
  axisCode: string;
  axisLabel: string;
  /** Scroll range in [0, 1], contiguous across all chapters */
  range: readonly [number, number];
  /** Target scroll stop for nav dot clicks */
  anchor: number;
  /** Horizontal negative-space side where text comfortably sits */
  align: 'left' | 'right' | 'center';
}

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    id: 'approach',
    roman: 'I',
    title: 'Approach',
    navLabel: 'Home',
    axisCode: 'Z-AXIS',
    axisLabel: 'Z-AXIS · DOLLY IN',
    range: [0.0, 0.19],
    anchor: 0.0,
    align: 'left',
  },
  {
    id: 'threshold',
    roman: 'II',
    title: 'Threshold',
    navLabel: 'About',
    axisCode: 'X-AXIS',
    axisLabel: 'X-AXIS · LATERAL TRACK',
    range: [0.19, 0.39],
    anchor: 0.285,
    align: 'right',
  },
  {
    id: 'craft',
    roman: 'III',
    title: 'Craft',
    navLabel: 'Work',
    axisCode: 'ORBIT',
    axisLabel: 'ORBIT · AXIS SWITCH 90°',
    range: [0.39, 0.63],
    anchor: 0.505,
    align: 'left',
  },
  {
    id: 'canopy',
    roman: 'IV',
    title: 'Canopy',
    navLabel: 'Process',
    axisCode: 'Y-AXIS',
    axisLabel: 'Y-AXIS · ELEVATED CRANE',
    range: [0.63, 0.82],
    anchor: 0.725,
    align: 'left',
  },
  {
    id: 'hearth',
    roman: 'V',
    title: 'Hearth',
    navLabel: 'Contact',
    axisCode: 'Z-AXIS',
    axisLabel: 'Z-AXIS · RETURN TO PORCH',
    range: [0.82, 1.0],
    anchor: 0.96,
    align: 'right',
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

/** Smooth 0→1→0 visibility envelope for a chapter's DOM panel */
export function getChapterOpacity(progress: number, chapter: ChapterDefinition, feather = 0.04): number {
  const [start, end] = chapter.range;
  const t = Math.max(0, Math.min(1, progress));

  // Keep Approach legible at t = 0 and Hearth legible at t = 1
  const fadeIn =
    start <= 0.001
      ? 1
      : smoothstep(start - feather * 0.35, start + feather * 0.9, t);

  const fadeOut =
    end >= 0.999
      ? 1
      : 1 - smoothstep(end - feather * 0.9, end + feather * 0.35, t);

  return Math.max(0, Math.min(1, fadeIn * fadeOut));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}
