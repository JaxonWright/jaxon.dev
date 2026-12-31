/** Minimal JSON the widget reads. `track` is null when nothing should be shown. */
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

export interface LastfmEnv {
  LASTFM_API_KEY?: string;
  LASTFM_USERNAME?: string;
}

const LASTFM_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const CACHE_SECONDS = 30;
const IMAGE_SIZES = ['extralarge', 'large', 'medium', 'small'];

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  const rec = asRecord(value);
  if (!rec) return '';
  if (typeof rec['#text'] === 'string') return rec['#text'].trim();
  if (typeof rec['name'] === 'string') return rec['name'].trim();
  return '';
}

function tracksOf(payload: unknown): Json[] {
  const root = asRecord(payload);
  const recent = asRecord(root?.recenttracks);
  const track = recent?.track;
  if (Array.isArray(track)) return track.map(asRecord).filter((t): t is Json => t !== null);
  const single = asRecord(track);
  return single ? [single] : [];
}

function isNowPlaying(track: Json): boolean {
  const attr = asRecord(track['@attr']);
  return attr?.nowplaying === 'true' || attr?.nowplaying === true;
}

function imageUrlOf(track: Json): string | null {
  const images = track.image;
  if (!Array.isArray(images)) return null;
  const bySize = new Map<string, string>();
  for (const entry of images) {
    const rec = asRecord(entry);
    const size = typeof rec?.size === 'string' ? rec.size : '';
    const url = typeof rec?.['#text'] === 'string' ? rec['#text'].trim() : '';
    if (size && url) bySize.set(size, url);
  }
  for (const size of IMAGE_SIZES) {
    const url = bySize.get(size);
    if (url) return httpsUrl(url);
  }
  return null;
}

function httpsUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('www.last.fm/') || trimmed.startsWith('last.fm/')) return `https://${trimmed}`;
  return null;
}

function playedAtOf(track: Json): string | null {
  const date = asRecord(track.date);
  const uts = date?.uts;
  const seconds = typeof uts === 'string' || typeof uts === 'number' ? Number(uts) : NaN;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}

/** Map a Last.fm user.getrecenttracks payload to the widget JSON. */
export function mapRecentTracks(payload: unknown): NowPlayingResponse {
  const root = asRecord(payload);
  if (!root || root.error != null) return { track: null };

  const tracks = tracksOf(payload);
  const chosen = tracks.find(isNowPlaying) ?? tracks[0];
  if (!chosen) return { track: null };

  const name = textOf(chosen.name);
  const artist = textOf(chosen.artist);
  if (!name || !artist) return { track: null };

  const nowPlaying = isNowPlaying(chosen);
  const album = textOf(chosen.album) || null;
  const url = typeof chosen.url === 'string' ? httpsUrl(chosen.url) : null;

  return {
    track: {
      nowPlaying,
      track: name,
      artist,
      album,
      imageUrl: imageUrlOf(chosen),
      url,
      playedAt: nowPlaying ? null : playedAtOf(chosen),
    },
  };
}

export function jsonResponse(body: NowPlayingResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`,
    },
  });
}

export async function loadNowPlaying(
  env: LastfmEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const key = env.LASTFM_API_KEY?.trim();
  const user = env.LASTFM_USERNAME?.trim();
  if (!key || !user) return jsonResponse({ track: null });

  const url = new URL(LASTFM_ENDPOINT);
  url.searchParams.set('method', 'user.getrecenttracks');
  url.searchParams.set('user', user);
  url.searchParams.set('api_key', key);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');

  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'jaxon.dev now-playing' },
    });
    const payload = await res.json().catch(() => null);
    return jsonResponse(mapRecentTracks(payload));
  } catch {
    return jsonResponse({ track: null });
  }
}
