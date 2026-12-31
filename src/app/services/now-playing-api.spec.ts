import { loadNowPlaying, mapRecentTracks } from '../../../functions/now-playing';

const lastPlayed = {
  recenttracks: {
    track: [{
      artist: { '#text': 'Tame Impala' },
      album: { '#text': 'Lonerism' },
      image: [
        { size: 'small', '#text': 'https://img.example/s.jpg' },
        { size: 'extralarge', '#text': 'https://img.example/xl.jpg' },
      ],
      date: { uts: '1603188238' },
      url: 'https://www.last.fm/music/Tame+Impala/_/Feels+Like+We+Only+Go+Backwards',
      name: 'Feels Like We Only Go Backwards',
    }],
  },
};

const nowPlaying = {
  recenttracks: {
    track: [
      {
        '@attr': { nowplaying: 'true' },
        artist: { name: 'Tame Impala' },
        album: { '#text': 'Lonerism' },
        image: [{ size: 'large', '#text': 'http://img.example/now.jpg' }],
        url: 'www.last.fm/music/Tame+Impala/_/Apocalypse+Dreams',
        name: 'Apocalypse Dreams',
      },
      {
        artist: { '#text': 'Tame Impala' },
        name: 'Endors Toi',
        date: { uts: '1603186824' },
        url: 'https://www.last.fm/music/Tame+Impala/_/Endors+Toi',
      },
    ],
  },
};

describe('mapRecentTracks', () => {
  it('maps the latest scrobble, preferring extra-large art', () => {
    expect(mapRecentTracks(lastPlayed)).toEqual({
      track: {
        nowPlaying: false,
        track: 'Feels Like We Only Go Backwards',
        artist: 'Tame Impala',
        album: 'Lonerism',
        imageUrl: 'https://img.example/xl.jpg',
        url: 'https://www.last.fm/music/Tame+Impala/_/Feels+Like+We+Only+Go+Backwards',
        playedAt: '2020-10-20T10:03:58.000Z',
      },
    });
  });

  it('picks the now-playing track when Last.fm also returns the previous scrobble', () => {
    const mapped = mapRecentTracks(nowPlaying).track!;
    expect(mapped.nowPlaying).toBe(true);
    expect(mapped.track).toBe('Apocalypse Dreams');
    expect(mapped.playedAt).toBeNull();
    expect(mapped.imageUrl).toBe('https://img.example/now.jpg');
    expect(mapped.url).toBe('https://www.last.fm/music/Tame+Impala/_/Apocalypse+Dreams');
  });

  it('accepts a single track object and returns null for errors or empty lists', () => {
    expect(mapRecentTracks({ recenttracks: { track: lastPlayed.recenttracks.track[0] } }).track?.track)
      .toBe('Feels Like We Only Go Backwards');
    expect(mapRecentTracks({ error: 6, message: 'User not found' })).toEqual({ track: null });
    expect(mapRecentTracks({ recenttracks: { track: [] } })).toEqual({ track: null });
    expect(mapRecentTracks(null)).toEqual({ track: null });
  });
});

describe('loadNowPlaying', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns an empty payload and never calls Last.fm when env vars are missing', async () => {
    const fetchImpl = vi.fn();
    const res = await loadNowPlaying({}, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=30');
    expect(await res.json()).toEqual({ track: null });
  });

  it('calls user.getrecenttracks with limit=1 and does not echo the API key', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify(nowPlaying), { status: 200 }));
    const res = await loadNowPlaying({ LASTFM_API_KEY: 'secret-key', LASTFM_USERNAME: 'listener' }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const requested = String(fetchImpl.mock.calls[0][0]);
    expect(requested).toContain('method=user.getrecenttracks');
    expect(requested).toContain('user=listener');
    expect(requested).toContain('limit=1');
    expect(requested).toContain('format=json');
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain('secret-key');
    expect(body.track.nowPlaying).toBe(true);
    expect(body.track.track).toBe('Apocalypse Dreams');
  });

  it('fails quietly when Last.fm errors', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('network'));
    const res = await loadNowPlaying({ LASTFM_API_KEY: 'k', LASTFM_USERNAME: 'u' }, fetchImpl);
    expect(await res.json()).toEqual({ track: null });
  });
});
