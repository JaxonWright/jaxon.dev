import { TestBed } from '@angular/core/testing';
import { NowPlayingComponent } from './now-playing.component';
import { formatPlayedAt, parseNowPlaying } from '@services/now-playing';

const playing = {
  track: {
    nowPlaying: true,
    track: 'Apocalypse Dreams',
    artist: 'Tame Impala',
    album: 'Lonerism',
    imageUrl: 'https://lastfm.example/art.jpg',
    url: 'https://www.last.fm/music/Tame+Impala/_/Apocalypse+Dreams',
    playedAt: null,
  },
};

const recent = {
  track: {
    nowPlaying: false,
    track: 'Feels Like We Only Go Backwards',
    artist: 'Tame Impala',
    album: 'Lonerism',
    imageUrl: '',
    url: 'https://www.last.fm/music/Tame+Impala/_/Feels+Like+We+Only+Go+Backwards',
    playedAt: '2026-12-31T16:00:00.000Z',
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function render() {
  const fixture = TestBed.createComponent(NowPlayingComponent);
  await fixture.whenStable();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('parseNowPlaying', () => {
  it('accepts a complete track and drops blanks', () => {
    expect(parseNowPlaying(playing)?.track).toBe('Apocalypse Dreams');
    expect(parseNowPlaying({ track: null })).toBeNull();
    expect(parseNowPlaying({ track: { track: '', artist: 'x' } })).toBeNull();
  });
});

describe('formatPlayedAt', () => {
  it('uses a relative stamp for recent plays', () => {
    const now = Date.parse('2026-12-31T16:12:00.000Z');
    expect(formatPlayedAt('2026-12-31T16:00:00.000Z', now)).toBe('12 minutes ago');
  });
});

describe('NowPlayingComponent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows the current scrobble with album art and a Last.fm link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(playing)));
    const { el } = await render();
    expect(el.querySelector('h2')?.textContent).toBe('Now playing');
    expect(el.textContent).toContain('Apocalypse Dreams');
    expect(el.textContent).toContain('Tame Impala');
    expect(el.textContent).toContain('scrobbling now');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('https://lastfm.example/art.jpg');
    const link = el.querySelector('a.np') as HTMLAnchorElement;
    expect(link.href).toBe(playing.track.url);
    expect(link.getAttribute('aria-label')).toContain('Now playing: Apocalypse Dreams by Tame Impala');
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toBe('Now playing: Apocalypse Dreams by Tame Impala');
  });

  it('labels the most recent scrobble as last played and shows when', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T16:12:00.000Z'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(recent)));
    const { el } = await render();
    expect(el.querySelector('h2')?.textContent).toBe('Last played');
    expect(el.textContent).toContain('Feels Like We Only Go Backwards');
    expect(el.querySelector('time')?.getAttribute('datetime')).toBe(recent.track.playedAt);
    expect(el.querySelector('time')?.textContent).toBe('12 minutes ago');
    expect(el.querySelector('.art-fallback')).not.toBeNull();
    expect(el.querySelector('[aria-live="polite"]')?.textContent)
      .toBe('Last played: Feels Like We Only Go Backwards by Tame Impala, 12 minutes ago');
  });

  it('does not re-announce the same last-played track when only the relative time changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T16:12:00.000Z'));
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(recent))));
    const { fixture, el } = await render();
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent;
    expect(live()).toBe('Last played: Feels Like We Only Go Backwards by Tame Impala, 12 minutes ago');

    vi.setSystemTime(new Date('2026-12-31T16:14:00.000Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(el.querySelector('time')?.textContent).toBe('14 minutes ago'));
    await fixture.whenStable();
    expect(live()).toBe('Last played: Feels Like We Only Go Backwards by Tame Impala, 12 minutes ago');
  });

  it('hides itself when the API errors or returns nothing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ track: null })));
    const empty = await render();
    expect(empty.el.querySelector('.now-playing')).toBeNull();
    expect(empty.el.querySelector('[aria-live="polite"]')).not.toBeNull();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const failed = await render();
    expect(failed.el.querySelector('.now-playing')).toBeNull();
    expect(failed.el.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('');
  });
});
