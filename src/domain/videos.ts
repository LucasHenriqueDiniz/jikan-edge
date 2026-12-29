import { orNull } from './stored-fields';

export interface EpisodeVideoEntry {
  episode: number;
  title: string | null;
  url: string;
  imageUrl: string | null;
}

export interface PromoVideoEntry {
  title: string;
  videoUrl: string | null;
  imageUrl: string | null;
}

export interface MusicVideoEntry extends PromoVideoEntry {
  songTitle: string | null;
  songArtist: string | null;
}

export interface TitleVideos {
  promos: PromoVideoEntry[];
  musicVideos: MusicVideoEntry[];
  episodes: EpisodeVideoEntry[];
}

const storedMusicVideo = orNull<MusicVideoEntry>({ songTitle: null, songArtist: null });

export const storedVideos = (stored: TitleVideos): TitleVideos => ({
  ...stored,
  musicVideos: stored.musicVideos.map(storedMusicVideo),
});

export const VIDEOS_PARSER_VERSION = 'videos-html-v2';
