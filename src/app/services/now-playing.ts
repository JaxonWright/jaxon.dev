export interface NowPlayingTrack {
  nowPlaying: boolean;
  track: string;
  artist: string;
  album: string | null;
  imageUrl: string | null;
  url: string | null;
  playedAt: string | null;
}

export interface NowPlayingResponse {
  track: NowPlayingTrack | null;
}

export function parseNowPlaying(payload: unknown): NowPlayingTrack | null {
  if (payload === null || typeof payload !== 'object') return null;
  const track = (payload as NowPlayingResponse).track;
  if (!track || typeof track !== 'object') return null;
  if (!track.nowPlaying) return null;
  if (typeof track.track !== 'string' || !track.track.trim()) return null;
  if (typeof track.artist !== 'string' || !track.artist.trim()) return null;
  return {
    nowPlaying: true,
    track: track.track.trim(),
    artist: track.artist.trim(),
    album: typeof track.album === 'string' && track.album.trim() ? track.album.trim() : null,
    imageUrl: typeof track.imageUrl === 'string' && track.imageUrl.trim() ? track.imageUrl.trim() : null,
    url: typeof track.url === 'string' && track.url.trim() ? track.url.trim() : null,
    playedAt: null,
  };
}
