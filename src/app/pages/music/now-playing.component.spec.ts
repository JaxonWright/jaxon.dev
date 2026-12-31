import { TestBed } from '@angular/core/testing';
import { NowPlayingComponent } from './now-playing.component';
import { parseNowPlaying } from '@services/now-playing';

const playing = {
  track: {
    nowPlaying: true,
    track: 'Apocalypse Dreams',
    artist: 'Tame Impala',
    album: 'Lonerism',
    imageUrl: 'https://i.scdn.co/image/medium',
    url: 'https://open.spotify.com/track/abc123',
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
  it('accepts a now-playing track and ignores hidden payloads', () => {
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

  it('shows the current track with album art and a Spotify link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(playing)));
    const { el } = await render();
    expect(el.querySelector('h2')?.textContent).toBe('Now playing');
    expect(el.textContent).toContain('Apocalypse Dreams');
    expect(el.textContent).toContain('Tame Impala');
    expect(el.textContent).not.toContain('playing now');
    expect(el.textContent).toContain('open on spotify');
    expect(el.textContent).not.toContain('Last played');
    const meter = el.querySelector('.eq');
    expect(meter?.getAttribute('aria-hidden')).toBe('true');
    expect(meter?.querySelectorAll('.bar').length).toBe(7);
    expect(meter?.querySelectorAll('.bar i').length).toBe(42);
    const row = el.querySelector('.np')!;
    expect(row.lastElementChild).toBe(meter);
    expect(el.querySelector('img')?.getAttribute('src')).toBe('https://i.scdn.co/image/medium');
    const link = el.querySelector('a.np') as HTMLAnchorElement;
    expect(link.href).toBe(playing.track.url);
    expect(link.getAttribute('aria-label')).toContain('Now playing: Apocalypse Dreams by Tame Impala on Spotify');
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toBe('Now playing: Apocalypse Dreams by Tame Impala');
  });

  it('hides itself when nothing is playing or the API errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ track: null })));
    const empty = await render();
    expect(empty.el.querySelector('.now-playing')).toBeNull();
    expect(empty.el.querySelector('[aria-live="polite"]')).not.toBeNull();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      track: { nowPlaying: false, track: 'Old Song', artist: 'Someone', album: null, imageUrl: null, url: null },
    })));
    const paused = await render();
    expect(paused.el.querySelector('.now-playing')).toBeNull();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const failed = await render();
    expect(failed.el.querySelector('.now-playing')).toBeNull();
    expect(failed.el.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('');
  });

  it('shares one fetch when two widgets are on screen', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(playing));
    vi.stubGlobal('fetch', fetchMock);
    const first = TestBed.createComponent(NowPlayingComponent);
    const second = TestBed.createComponent(NowPlayingComponent);
    await first.whenStable();
    await second.whenStable();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await first.whenStable();
    await second.whenStable();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((first.nativeElement as HTMLElement).textContent).toContain('Apocalypse Dreams');
    expect((second.nativeElement as HTMLElement).textContent).toContain('Apocalypse Dreams');
    const live = [first, second].filter(fixture => (fixture.nativeElement as HTMLElement).querySelector('[aria-live="polite"]'));
    expect(live.length).toBe(1);

    first.destroy();
    second.detectChanges();
    expect((second.nativeElement as HTMLElement).querySelector('[aria-live="polite"]')).not.toBeNull();
  });

  it('does not flash the previous track when the widget mounts again', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(playing)));
    const first = await render();
    expect(first.el.textContent).toContain('Apocalypse Dreams');
    first.fixture.destroy();

    let release: (value: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(resolve => { release = resolve; })));
    const again = TestBed.createComponent(NowPlayingComponent);
    await again.whenStable();
    expect((again.nativeElement as HTMLElement).querySelector('.now-playing')).toBeNull();
    release(jsonResponse({ track: null }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await again.whenStable();
    expect((again.nativeElement as HTMLElement).querySelector('.now-playing')).toBeNull();
  });

  it('keeps a static meter frame when the visitor prefers reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(playing)));
    const { el } = await render();
    const opacities = [...el.querySelectorAll('.bar i')].map(cell => (cell as HTMLElement).style.opacity);
    expect(opacities).toHaveLength(42);
    expect(new Set(opacities).size).toBeGreaterThan(1);
    await new Promise(resolve => setTimeout(resolve, 40));
    expect([...el.querySelectorAll('.bar i')].map(cell => (cell as HTMLElement).style.opacity)).toEqual(opacities);
  });

  it('ignores a now-playing response that arrives after the widget has unmounted', async () => {
    let releaseFirst: (value: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(resolve => { releaseFirst = resolve; })));
    const first = TestBed.createComponent(NowPlayingComponent);
    await first.whenStable();
    first.destroy();

    releaseFirst(jsonResponse(playing));
    await Promise.resolve();
    await first.whenStable();

    let releaseSecond: (value: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(resolve => { releaseSecond = resolve; })));
    const again = TestBed.createComponent(NowPlayingComponent);
    await again.whenStable();
    expect((again.nativeElement as HTMLElement).querySelector('.now-playing')).toBeNull();
    releaseSecond(jsonResponse({ track: null }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await again.whenStable();
    expect((again.nativeElement as HTMLElement).textContent).not.toContain('Apocalypse Dreams');
  });
});
