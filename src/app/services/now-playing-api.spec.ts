import { loadNowPlaying, parseCurrentlyPlaying, resetSpotifyTokenCache } from '../../../functions/now-playing';

const env = {
  SPOTIFY_CLIENT_ID: 'client-id',
  SPOTIFY_CLIENT_SECRET: 'client-secret',
  SPOTIFY_REFRESH_TOKEN: 'refresh-token',
};

const playingPayload = {
  is_playing: true,
  currently_playing_type: 'track',
  item: {
    type: 'track',
    name: 'Apocalypse Dreams',
    artists: [{ name: 'Tame Impala' }, { name: 'Guest' }],
    album: {
      name: 'Lonerism',
      images: [
        { url: 'https://i.scdn.co/image/large', width: 640, height: 640 },
        { url: 'https://i.scdn.co/image/medium', width: 300, height: 300 },
        { url: 'https://i.scdn.co/image/small', width: 64, height: 64 },
      ],
    },
    external_urls: { spotify: 'https://open.spotify.com/track/abc123' },
  },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function spotifyFetch(playing: Response | (() => Response)) {
  return vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://accounts.spotify.com/api/token') {
      return json({ access_token: 'access-token', token_type: 'Bearer', expires_in: 3600 });
    }
    if (url === 'https://api.spotify.com/v1/me/player/currently-playing') {
      return typeof playing === 'function' ? playing() : playing;
    }
    throw new Error(`unexpected fetch ${url}`);
  });
}

describe('parseCurrentlyPlaying', () => {
  it('reads a playing track, artists, album art, and Spotify link', () => {
    expect(parseCurrentlyPlaying(playingPayload)).toEqual({
      track: {
        nowPlaying: true,
        track: 'Apocalypse Dreams',
        artist: 'Tame Impala, Guest',
        album: 'Lonerism',
        imageUrl: 'https://i.scdn.co/image/medium',
        url: 'https://open.spotify.com/track/abc123',
      },
    });
  });

  it('hides paused playback, podcasts, ads, and incomplete payloads', () => {
    expect(parseCurrentlyPlaying({ ...playingPayload, is_playing: false })).toEqual({ track: null });
    expect(parseCurrentlyPlaying({ ...playingPayload, currently_playing_type: 'episode', item: { ...playingPayload.item, type: 'episode' } })).toEqual({ track: null });
    expect(parseCurrentlyPlaying({ ...playingPayload, currently_playing_type: 'ad', item: null })).toEqual({ track: null });
    expect(parseCurrentlyPlaying({ is_playing: true, currently_playing_type: 'track', item: null })).toEqual({ track: null });
    expect(parseCurrentlyPlaying(null)).toEqual({ track: null });
  });
});

describe('loadNowPlaying', () => {
  beforeEach(() => resetSpotifyTokenCache());
  afterEach(() => {
    resetSpotifyTokenCache();
    vi.unstubAllGlobals();
  });

  it('exchanges the refresh token and returns the playing track', async () => {
    const fetchImpl = spotifyFetch(json(playingPayload));
    const res = await loadNowPlaying(env, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://accounts.spotify.com/api/token');
    const tokenInit = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(tokenInit.method).toBe('POST');
    expect(String(tokenInit.body)).toContain('grant_type=refresh_token');
    expect(String(tokenInit.body)).toContain('refresh_token=refresh-token');
    expect((tokenInit.headers as Record<string, string>).Authorization).toBe('Basic ' + btoa('client-id:client-secret'));
    expect(String(fetchImpl.mock.calls[1][0])).toBe('https://api.spotify.com/v1/me/player/currently-playing');
    expect((fetchImpl.mock.calls[1][1] as RequestInit).headers).toEqual({ Authorization: 'Bearer access-token' });
    expect(res.headers.get('Cache-Control')).toContain('max-age=30');
    expect(await res.json()).toEqual(parseCurrentlyPlaying(playingPayload));
  });

  it('reuses a cached access token on the next request', async () => {
    const fetchImpl = spotifyFetch(json(playingPayload));
    await loadNowPlaying(env, fetchImpl);
    await loadNowPlaying(env, fetchImpl);
    const tokenCalls = fetchImpl.mock.calls.filter(call => String(call[0]).includes('/api/token'));
    expect(tokenCalls).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('hides the widget when playback is paused', async () => {
    const fetchImpl = spotifyFetch(json({ ...playingPayload, is_playing: false }));
    expect(await (await loadNowPlaying(env, fetchImpl)).json()).toEqual({ track: null });
  });

  it('hides the widget on a 204 with no current playback', async () => {
    const fetchImpl = spotifyFetch(new Response(null, { status: 204 }));
    expect(await (await loadNowPlaying(env, fetchImpl)).json()).toEqual({ track: null });
  });

  it('fails quietly when the token exchange or currently-playing request errors', async () => {
    const tokenFail = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).includes('/api/token')) return json({ error: 'invalid_grant' }, 400);
      throw new Error('currently-playing should not be called');
    });
    expect(await (await loadNowPlaying(env, tokenFail)).json()).toEqual({ track: null });

    resetSpotifyTokenCache();
    const playingFail = spotifyFetch(json({ error: 'server' }, 500));
    expect(await (await loadNowPlaying(env, playingFail)).json()).toEqual({ track: null });

    resetSpotifyTokenCache();
    const offline = vi.fn().mockRejectedValue(new Error('network'));
    expect(await (await loadNowPlaying(env, offline)).json()).toEqual({ track: null });

    const missing = vi.fn();
    expect(await (await loadNowPlaying({}, missing)).json()).toEqual({ track: null });
    expect(missing).not.toHaveBeenCalled();
  });
});
