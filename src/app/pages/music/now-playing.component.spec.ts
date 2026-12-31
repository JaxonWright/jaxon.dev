import { TestBed } from '@angular/core/testing';
import { NowPlayingComponent } from './now-playing.component';
import { parseNowPlaying } from '@services/now-playing';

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
  it('accepts a now-playing track and ignores last-played payloads', () => {
    expect(parseNowPlaying(playing)?.track).toBe('Apocalypse Dreams');
    expect(parseNowPlaying({ track: { ...playing.track, nowPlaying: false } })).toBeNull();
    expect(parseNowPlaying({ track: null })).toBeNull();
    expect(parseNowPlaying({ track: { track: '', artist: 'x', nowPlaying: true } })).toBeNull();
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
    expect(el.textContent).not.toContain('Last played');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('https://lastfm.example/art.jpg');
    const link = el.querySelector('a.np') as HTMLAnchorElement;
    expect(link.href).toBe(playing.track.url);
    expect(link.getAttribute('aria-label')).toContain('Now playing: Apocalypse Dreams by Tame Impala');
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toBe('Now playing: Apocalypse Dreams by Tame Impala');
  });

  it('hides itself when nothing is scrobbling or the API errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ track: null })));
    const empty = await render();
    expect(empty.el.querySelector('.now-playing')).toBeNull();
    expect(empty.el.querySelector('[aria-live="polite"]')).not.toBeNull();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      track: { nowPlaying: false, track: 'Old Song', artist: 'Someone', album: null, imageUrl: null, url: null, playedAt: '2026-12-31T16:00:00.000Z' },
    })));
    const lastPlayed = await render();
    expect(lastPlayed.el.querySelector('.now-playing')).toBeNull();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const failed = await render();
    expect(failed.el.querySelector('.now-playing')).toBeNull();
    expect(failed.el.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('');
  });
});
