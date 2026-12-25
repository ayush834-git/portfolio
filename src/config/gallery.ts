export interface GalleryItem {
  id: string;
  title: string;
  shortTitle: string;
  artist: string;
  year: string;
  caption: string;
  /** Drop personal/hackathon photos into public/gallery/ and update this path anytime. */
  imageUrl: string;
  /** Wall position inside the cozy 9.2m x 7.8m vaulted cabin gallery wall (South-West). */
  wallPos: readonly [number, number, number];
  frameScale: number;
  portrait?: boolean;
}

export const GALLERY_ITEMS: readonly GalleryItem[] = [
  {
    id: 'gallery-01',
    title: 'Forge × Microsoft — At the Sign',
    shortTitle: 'At the Sign',
    artist: 'Personal Snapshot · Non-Commercial',
    year: 'Hackathon',
    caption:
      'Outside the Microsoft campus sign during the Forge × Microsoft AI Hackathon. Personal archive photo — commercial use prohibited; shown strictly for non-commercial portfolio display.',
    imageUrl: './gallery/forge-ms-solo.jpg',
    wallPos: [-3.52, 1.88, 3.78],
    frameScale: 0.84,
    portrait: true,
  },
  {
    id: 'gallery-02',
    title: 'Forge × Microsoft — Team Wall',
    shortTitle: 'Team Wall',
    artist: 'Personal Snapshot · Non-Commercial',
    year: 'Hackathon',
    caption:
      'Team portrait in front of the wooden Microsoft cork wall at the Forge × Microsoft AI Hackathon. Personal archive photo — commercial use prohibited; shown strictly for non-commercial portfolio display.',
    imageUrl: './gallery/forge-ms-team.jpg',
    wallPos: [-2.28, 1.94, 3.78],
    frameScale: 0.94,
  },
  {
    id: 'gallery-03',
    title: 'Forge × Microsoft — Campus at Dusk',
    shortTitle: 'Campus Dusk',
    artist: 'Personal Snapshot · Non-Commercial',
    year: 'Hackathon',
    caption:
      'Evening view looking toward the lit Microsoft building and campus sign after the Forge × Microsoft AI Hackathon. Personal archive photo — commercial use prohibited; shown strictly for non-commercial portfolio display.',
    imageUrl: './gallery/forge-ms-dusk.jpg',
    wallPos: [-1.04, 1.88, 3.78],
    frameScale: 0.84,
    portrait: true,
  },
  {
    id: 'gallery-04',
    title: 'INVENZA\'26 — 3rd Position (Team Velora)',
    shortTitle: 'Invenza \'26',
    artist: 'GCET Hyderabad · Team Project',
    year: 'Mar 2026',
    caption:
      'Team Velora holding the INVENZA\'26 Certificate of Merit after securing 3rd position (March 5–7, 2026) at Geethanjali College of Engineering and Technology, Hyderabad.',
    imageUrl: './gallery/invenza-team-photo.jpg',
    wallPos: [0.14, 1.9, 3.78],
    frameScale: 0.84,
    portrait: true,
  },
];
