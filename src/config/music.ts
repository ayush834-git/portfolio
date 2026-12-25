/**
 * Editable YouTube playlist for the interactive 3D Vintage Phonograph in `05 Hearth`.
 * Swap any `youtubeId` below with another embeddable YouTube video ID anytime.
 */
export interface MusicTrack {
  id: string;
  youtubeId: string;
  title: string;
  artist: string;
}

export const PHONOGRAPH_TRACKS: readonly MusicTrack[] = [
  {
    id: 'track-1am',
    youtubeId: 'lTRiuFIWV54',
    title: '1 A.M. Study Session',
    artist: 'Lofi Girl',
  },
  {
    id: 'track-lofi-study',
    youtubeId: 'jfKfPfyJRdk',
    title: 'Beats to Relax / Study To',
    artist: 'Lofi Girl',
  },
  {
    id: 'track-chillhop-radio',
    youtubeId: '7NOSDKb0HlU',
    title: 'Calm Lofi Radio',
    artist: 'Chillhop Music',
  },
  {
    id: 'track-synth-night',
    youtubeId: '4xDzrJKXOOY',
    title: 'Late Night Synth Radio',
    artist: 'Lofi Girl',
  },
];
