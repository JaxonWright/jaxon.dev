/** Minimal JSON the widget reads. `track` is null when nothing should be shown. */
export interface NowPlayingTrack {
  nowPlaying: boolean;
  track: string;
  artist: string;
  album: string | null;
  imageUrl: string | null;
  url: string | null;
}

export interface NowPlayingResponse {
  track: NowPlayingTrack | null;
}

export interface SpotifyEnv {
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  SPOTIFY_REFRESH_TOKEN?: string;
}

const CACHE_SECONDS = 30;
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const NOW_PLAYING_URL = 'https://api.spotify.com/v1/me/player/currently-playing';
/** Refresh a minute before Spotify's expiry so a cached token is still valid for the request. */
const TOKEN_SKEW_MS = 60_000;

interface TokenCache {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/** Per-isolate cache. A new isolate starts empty and refreshes on the next request. */
let tokenCache: TokenCache | null = null;

export function resetSpotifyTokenCache(): void {
  tokenCache = null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function httpsUrl(value: unknown): string | null {
  const trimmed = text(value);
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function spotifyTrackUrl(value: unknown): string | null {
  const href = httpsUrl(value);
  if (!href) return null;
  try {
    return new URL(href).hostname === 'open.spotify.com' ? href : null;
  } catch {
    return null;
  }
}

/** Prefer a cover near 300px. Spotify lists album images widest first. */
function albumArt(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  const usable = images
    .map(image => {
      if (!image || typeof image !== 'object') return null;
      const url = httpsUrl((image as { url?: unknown }).url);
      if (!url) return null;
      const width = (image as { width?: unknown }).width;
      return { url, width: typeof width === 'number' ? width : 0 };
    })
    .filter((image): image is { url: string; width: number } => image !== null);
  if (!usable.length) return null;
  usable.sort((a, b) => Math.abs((a.width || 300) - 300) - Math.abs((b.width || 300) - 300));
  return usable[0].url;
}

function artistNames(artists: unknown): string {
  if (!Array.isArray(artists)) return '';
  return artists
    .map(artist => (artist && typeof artist === 'object' ? text((artist as { name?: unknown }).name) : ''))
    .filter(Boolean)
    .join(', ');
}

/** Keep a track only while Spotify says it is playing. Pause, ads, episodes, and junk hide the widget. */
export function parseCurrentlyPlaying(payload: unknown): NowPlayingResponse {
  try {
    if (!payload || typeof payload !== 'object') return { track: null };
    const body = payload as {
      is_playing?: unknown;
      currently_playing_type?: unknown;
      item?: unknown;
    };
    if (body.is_playing !== true) return { track: null };
    if (body.currently_playing_type !== 'track') return { track: null };
    if (!body.item || typeof body.item !== 'object') return { track: null };

    const item = body.item as {
      type?: unknown;
      name?: unknown;
      artists?: unknown;
      album?: { name?: unknown; images?: unknown } | null;
      external_urls?: { spotify?: unknown } | null;
    };
    if (item.type !== 'track') return { track: null };

    const track = text(item.name);
    const artist = artistNames(item.artists);
    if (!track || !artist) return { track: null };

    const album = item.album && typeof item.album === 'object' ? text(item.album.name) : '';
    return {
      track: {
        nowPlaying: true,
        track,
        artist,
        album: album || null,
        imageUrl: albumArt(item.album && typeof item.album === 'object' ? item.album.images : null),
        url: spotifyTrackUrl(item.external_urls && typeof item.external_urls === 'object' ? item.external_urls.spotify : null),
      },
    };
  } catch {
    return { track: null };
  }
}

export function jsonResponse(body: NowPlayingResponse): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`,
    },
  });
}

function credentials(env: SpotifyEnv): { clientId: string; clientSecret: string; refreshToken: string } | null {
  const clientId = env.SPOTIFY_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.SPOTIFY_CLIENT_SECRET?.trim() ?? '';
  const refreshToken = env.SPOTIFY_REFRESH_TOKEN?.trim() ?? '';
  if (!clientId || !clientSecret || !refreshToken) return null;
  return { clientId, clientSecret, refreshToken };
}

function basicAuth(clientId: string, clientSecret: string): string {
  return 'Basic ' + btoa(`${clientId}:${clientSecret}`);
}

async function refreshAccessToken(
  creds: { clientId: string; clientSecret: string; refreshToken: string },
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const refreshToken = tokenCache?.refreshToken || creds.refreshToken;
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(creds.clientId, creds.clientSecret),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  if (!res.ok) {
    tokenCache = null;
    return null;
  }
  const payload = await res.json() as { access_token?: unknown; expires_in?: unknown; refresh_token?: unknown };
  const accessToken = text(payload.access_token);
  if (!accessToken) {
    tokenCache = null;
    return null;
  }
  const expiresIn = typeof payload.expires_in === 'number' && payload.expires_in > 0 ? payload.expires_in : 3600;
  const rotated = text(payload.refresh_token);
  tokenCache = {
    accessToken,
    // Spotify may rotate the refresh token. Keep the new one for this isolate; the env var stays the fallback.
    refreshToken: rotated || refreshToken,
    expiresAt: Date.now() + Math.max(expiresIn * 1000 - TOKEN_SKEW_MS, 30_000),
  };
  return accessToken;
}

async function accessToken(
  creds: { clientId: string; clientSecret: string; refreshToken: string },
  fetchImpl: typeof fetch,
  forceRefresh: boolean,
): Promise<string | null> {
  if (!forceRefresh && tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.accessToken;
  return refreshAccessToken(creds, fetchImpl);
}

async function fetchCurrentlyPlaying(token: string, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(NOW_PLAYING_URL, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function loadNowPlaying(
  env: SpotifyEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  try {
    const creds = credentials(env);
    if (!creds) return jsonResponse({ track: null });

    let token = await accessToken(creds, fetchImpl, false);
    if (!token) return jsonResponse({ track: null });

    let playing = await fetchCurrentlyPlaying(token, fetchImpl);
    if (playing.status === 401) {
      tokenCache = null;
      token = await accessToken(creds, fetchImpl, true);
      if (!token) return jsonResponse({ track: null });
      playing = await fetchCurrentlyPlaying(token, fetchImpl);
    }

    // 204 means Spotify has nothing to report. Paused playback still returns 200 with is_playing false.
    if (playing.status === 204 || !playing.ok) return jsonResponse({ track: null });
    return jsonResponse(parseCurrentlyPlaying(await playing.json()));
  } catch {
    return jsonResponse({ track: null });
  }
}
