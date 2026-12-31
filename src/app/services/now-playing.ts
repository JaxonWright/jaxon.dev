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
  if (typeof track.track !== 'string' || !track.track.trim()) return null;
  if (typeof track.artist !== 'string' || !track.artist.trim()) return null;
  return {
    nowPlaying: !!track.nowPlaying,
    track: track.track.trim(),
    artist: track.artist.trim(),
    album: typeof track.album === 'string' && track.album.trim() ? track.album.trim() : null,
    imageUrl: typeof track.imageUrl === 'string' && track.imageUrl.trim() ? track.imageUrl.trim() : null,
    url: typeof track.url === 'string' && track.url.trim() ? track.url.trim() : null,
    playedAt: typeof track.playedAt === 'string' && track.playedAt.trim() ? track.playedAt.trim() : null,
  };
}

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "12 minutes ago", or a short absolute date when the stamp is older than a week. */
export function formatPlayedAt(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const deltaSec = Math.round((then - now) / 1000);
  const abs = Math.abs(deltaSec);
  if (abs < 45) return RELATIVE.format(0, 'second');
  if (abs < 3600) return RELATIVE.format(Math.round(deltaSec / 60), 'minute');
  if (abs < 86400) return RELATIVE.format(Math.round(deltaSec / 3600), 'hour');
  if (abs < 86400 * 7) return RELATIVE.format(Math.round(deltaSec / 86400), 'day');
  return new Date(then).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}
