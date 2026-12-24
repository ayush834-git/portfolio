export interface GalleryItem {
  id: string;
  title: string;
  artist: string;
  year: string;
  caption: string;
  /** Drop personal/hackathon photos into public/gallery/ and update this path anytime. */
  imageUrl: string;
  /** Wall position inside the vaulted interior gallery wall (South-West). */
  wallPos: readonly [number, number, number];
  frameScale: number;
  portrait?: boolean;
}

export const GALLERY_ITEMS: readonly GalleryItem[] = [
  {
    id: 'gallery-01',
    title: 'Twilight in the Wilderness',
    artist: 'Frederic Edwin Church (Public Domain)',
    year: '1860',
    caption: 'Placeholder study — replace with a favorite hackathon moment or field snapshot.',
    imageUrl: './gallery/gallery-01-twilight.jpg',
    wallPos: [-5.55, 2.22, 5.34],
    frameScale: 0.94,
  },
  {
    id: 'gallery-02',
    title: 'Among the Sierra Nevada',
    artist: 'Albert Bierstadt (Public Domain)',
    year: '1868',
    caption: 'Placeholder study — swap in project photography, talks, or team memories.',
    imageUrl: './gallery/gallery-02-sierra.jpg',
    wallPos: [-4.15, 2.34, 5.34],
    frameScale: 1.0,
  },
  {
    id: 'gallery-03',
    title: 'Morning in a Pine Forest',
    artist: 'Ivan Shishkin (Public Domain)',
    year: '1889',
    caption: 'Placeholder study — configurable cleanly inside src/config/gallery.ts.',
    imageUrl: './gallery/gallery-03-pines.jpg',
    wallPos: [-2.75, 2.2, 5.34],
    frameScale: 0.92,
  },
  {
    id: 'gallery-04',
    title: 'The Chasseur in the Forest',
    artist: 'Caspar David Friedrich (Public Domain)',
    year: '1814',
    caption: 'Placeholder study — replace with personal art or engineering sketches.',
    imageUrl: './gallery/gallery-04-forest.jpg',
    wallPos: [-1.42, 2.3, 5.34],
    frameScale: 0.9,
    portrait: true,
  },
];
