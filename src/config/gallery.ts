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
    title: 'Twilight in the Wilderness',
    shortTitle: 'Twilight',
    artist: 'Frederic Edwin Church (Public Domain)',
    year: '1860',
    caption: 'Placeholder study — replace with a favorite hackathon moment or field snapshot.',
    imageUrl: './gallery/gallery-01-twilight.jpg',
    wallPos: [-3.52, 1.88, 3.78],
    frameScale: 0.8,
  },
  {
    id: 'gallery-02',
    title: 'Among the Sierra Nevada',
    shortTitle: 'Sierra Nevada',
    artist: 'Albert Bierstadt (Public Domain)',
    year: '1868',
    caption: 'Placeholder study — swap in project photography, talks, or team memories.',
    imageUrl: './gallery/gallery-02-sierra.jpg',
    wallPos: [-2.28, 1.96, 3.78],
    frameScale: 0.86,
  },
  {
    id: 'gallery-03',
    title: 'Morning in a Pine Forest',
    shortTitle: 'Pine Forest',
    artist: 'Ivan Shishkin (Public Domain)',
    year: '1889',
    caption: 'Placeholder study — configurable cleanly inside src/config/gallery.ts.',
    imageUrl: './gallery/gallery-03-pines.jpg',
    wallPos: [-1.04, 1.86, 3.78],
    frameScale: 0.8,
  },
  {
    id: 'gallery-04',
    title: 'The Chasseur in the Forest',
    shortTitle: 'Chasseur',
    artist: 'Caspar David Friedrich (Public Domain)',
    year: '1814',
    caption: 'Placeholder study — replace with personal art or engineering sketches.',
    imageUrl: './gallery/gallery-04-forest.jpg',
    wallPos: [0.08, 1.92, 3.78],
    frameScale: 0.78,
    portrait: true,
  },
];
