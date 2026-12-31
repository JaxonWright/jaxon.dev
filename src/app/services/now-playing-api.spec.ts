import { loadNowPlaying, parseNowPlayingHtml } from '../../../functions/now-playing';

/** Recent-track row shape taken from the archived jxnw profile, with the now-scrobbling class Last.fm adds while a track is playing. */
const nowPlayingHtml = `
<section id="recent-tracks-section">
  <h2>Recent Tracks</h2>
  <table class="chartlist">
    <tbody>
      <tr class="chartlist-row chartlist-row--with-artist chartlist-row--now-scrobbling js-focus-controls-container" data-scrobble-row>
        <td class="chartlist-play">
          <a class="chartlist-play-button js-playlink" data-track-name="Let It All Work Out" data-artist-name="Lil Wayne" data-track-url="/music/Lil+Wayne/_/Let+It+All+Work+Out">Play track</a>
        </td>
        <td class="chartlist-image">
          <a href="/music/Lil%27+Wayne/Tha+Carter+V" class="cover-art">
            <img src="https://lastfm.freetls.fastly.net/i/u/64s/97d8a6695d6b93396b0ccbd63a81d564.jpg" alt="Tha Carter V" loading="lazy"/>
          </a>
        </td>
        <td class="chartlist-name">
          <a href="/music/Lil+Wayne/_/Let+It+All+Work+Out" title="Let It All Work Out">Let It All Work Out</a>
        </td>
        <td class="chartlist-artist">
          <a href="/music/Lil+Wayne" title="Lil Wayne">Lil Wayne</a>
        </td>
        <td class="chartlist-timestamp"><span title="Saturday 11 Oct 2025, 9:55pm">Scrobbling now</span></td>
      </tr>
      <tr class="chartlist-row chartlist-row--with-artist" data-scrobble-row>
        <td class="chartlist-name"><a href="/music/Lil+Wayne/_/A+Milli" title="A Milli">A Milli</a></td>
        <td class="chartlist-artist"><a href="/music/Lil+Wayne" title="Lil Wayne">Lil Wayne</a></td>
      </tr>
    </tbody>
  </table>
</section>`;

const notPlayingHtml = `
<section id="recent-tracks-section">
  <table class="chartlist">
    <tbody>
      <tr class="chartlist-row chartlist-row--with-artist chartlist-row--with-buylinks js-focus-controls-container" data-scrobble-row data-timestamp="1760244935">
        <td class="chartlist-play">
          <a class="chartlist-play-button js-playlink" data-track-name="Let It All Work Out" data-artist-name="Lil Wayne" data-track-url="/music/Lil+Wayne/_/Let+It+All+Work+Out">Play track</a>
        </td>
        <td class="chartlist-image">
          <img src="https://lastfm.freetls.fastly.net/i/u/64s/97d8a6695d6b93396b0ccbd63a81d564.jpg" alt="Tha Carter V"/>
        </td>
        <td class="chartlist-name">
          <a href="/music/Lil+Wayne/_/Let+It+All+Work+Out" title="Let It All Work Out">Let It All Work Out</a>
        </td>
        <td class="chartlist-artist">
          <a href="/music/Lil+Wayne" title="Lil Wayne">Lil Wayne</a>
        </td>
        <td class="chartlist-timestamp"><span title="Saturday 11 Oct 2025, 9:55pm">10 hours ago</span></td>
      </tr>
    </tbody>
  </table>
</section>`;

describe('parseNowPlayingHtml', () => {
  it('reads the now-scrobbling row from Last.fm recent-tracks markup', () => {
    expect(parseNowPlayingHtml(nowPlayingHtml)).toEqual({
      track: {
        nowPlaying: true,
        track: 'Let It All Work Out',
        artist: 'Lil Wayne',
        album: 'Tha Carter V',
        imageUrl: 'https://lastfm.freetls.fastly.net/i/u/300x300/97d8a6695d6b93396b0ccbd63a81d564.jpg',
        url: 'https://www.last.fm/music/Lil+Wayne/_/Let+It+All+Work+Out',
        playedAt: null,
      },
    });
  });

  it('returns no track when the profile is not currently scrobbling', () => {
    expect(parseNowPlayingHtml(notPlayingHtml)).toEqual({ track: null });
  });

  it('returns no track for changed, empty, or garbage markup', () => {
    expect(parseNowPlayingHtml('<div class="chartlist-row--now-scrobbling">Let It All Work Out</div>')).toEqual({ track: null });
    expect(parseNowPlayingHtml('<tr class="chartlist-row chartlist-row--now-scrobbling"><td>missing cells</td></tr>')).toEqual({ track: null });
    expect(parseNowPlayingHtml('not html')).toEqual({ track: null });
    expect(parseNowPlayingHtml('')).toEqual({ track: null });
    expect(parseNowPlayingHtml(null)).toEqual({ track: null });
  });
});

describe('loadNowPlaying', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to jxnw and fetches the public profile with a browser user agent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(nowPlayingHtml, { status: 200 }));
    const res = await loadNowPlaying({}, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://www.last.fm/user/jxnw');
    const headers = fetchImpl.mock.calls[0][1].headers as Record<string, string>;
    expect(headers['User-Agent']).toContain('Mozilla/5.0');
    expect(res.headers.get('Cache-Control')).toContain('max-age=30');
    expect((await res.json()).track.track).toBe('Let It All Work Out');
  });

  it('lets LASTFM_USERNAME override the default', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(notPlayingHtml, { status: 200 }));
    const res = await loadNowPlaying({ LASTFM_USERNAME: 'rj' }, fetchImpl);
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://www.last.fm/user/rj');
    expect(await res.json()).toEqual({ track: null });
  });

  it('fails quietly when Last.fm errors, blocks, or returns junk', async () => {
    const blocked = vi.fn().mockResolvedValue(new Response('<title>Last.fm - Rate Limited</title>', { status: 406 }));
    expect(await (await loadNowPlaying({}, blocked)).json()).toEqual({ track: null });

    const junk = vi.fn().mockResolvedValue(new Response('<<<', { status: 200 }));
    expect(await (await loadNowPlaying({}, junk)).json()).toEqual({ track: null });

    const offline = vi.fn().mockRejectedValue(new Error('network'));
    expect(await (await loadNowPlaying({}, offline)).json()).toEqual({ track: null });
  });
});
