import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HomeComponent } from './home.component';

async function renderOn(date: Date): Promise<string> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(date);
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'projects', children: [] }])] });
  const fixture = TestBed.createComponent(HomeComponent);
  await fixture.whenStable();
  return (fixture.nativeElement as HTMLElement).textContent!;
}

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

describe('HomeComponent', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ track: null }), { status: 200 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('counts age and tenure in whole years, turning over on the day', async () => {
    const before = await renderOn(new Date(2026, 1, 24, 23, 59));
    expect(before).toContain('I am a 30-year-old');
    expect(before).toContain('(8 years)');
    TestBed.resetTestingModule();
    const after = await renderOn(new Date(2026, 6, 13, 0, 1));
    expect(after).toContain('I am a 31-year-old');
    expect(after).toContain('(9 years)');
    TestBed.resetTestingModule();
    expect(await renderOn(new Date(2026, 6, 12, 23, 59))).toContain('(8 years)');
  });

  it('greets by time of day', async () => {
    expect(await renderOn(new Date(2026, 0, 1, 9))).toContain('Good Morning');
    TestBed.resetTestingModule();
    expect(await renderOn(new Date(2026, 0, 1, 14))).toContain('Good Afternoon');
    TestBed.resetTestingModule();
    expect(await renderOn(new Date(2026, 0, 1, 20))).toContain('Good Evening');
  });

  it('labels the block-art photo and logos for screen readers', async () => {
    await renderOn(new Date(2026, 0, 1));
    const labels = [...document.querySelectorAll('[role=img]')].map(e => e.getAttribute('aria-label'));
    expect(labels).toEqual(expect.arrayContaining(['Photo of Jaxon Wright', 'Volgistics logo', 'Configura logo']));
  });

  it('opens projects through the router, keeping the session alive', async () => {
    await renderOn(new Date(2026, 0, 1));
    const link = document.querySelector<HTMLAnchorElement>('a[href="/projects"]')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    await new Promise(r => setTimeout(r));
    expect(click.defaultPrevented).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/projects');
  });

  it('shows the now-playing widget directly below the bio', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(playing), { status: 200 })));
    await renderOn(new Date(2026, 0, 1));
    await vi.waitFor(() => expect(document.body.textContent).toContain('Apocalypse Dreams'));
    const page = document.querySelector('article.t-page')!;
    const bio = page.querySelector('.with-art')!;
    const widget = page.querySelector('app-now-playing .now-playing');
    const experience = [...page.querySelectorAll('h2')].find(h => h.textContent === 'Experience')!;
    expect(widget).not.toBeNull();
    expect(page.querySelector('app-now-playing h2')?.textContent).toBe('Now playing');
    expect(widget!.classList.contains('block')).toBe(true);
    expect(widget!.classList.contains('with-art')).toBe(true);
    expect(widget!.querySelector('h3')?.textContent).toContain('Apocalypse Dreams');
    expect(widget!.querySelector('p.dim')?.textContent).toContain('Tame Impala');
    expect(page.querySelector('app-now-playing .np')).toBeNull();
    expect(bio.compareDocumentPosition(widget!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(widget!.compareDocumentPosition(experience) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(widget!.textContent).toContain('Tame Impala');
  });

  it('hides the now-playing widget when nothing is playing, without leaving the card', async () => {
    await renderOn(new Date(2026, 0, 1));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(document.querySelector('app-now-playing .now-playing')).toBeNull();
    expect(document.body.textContent).toContain('Experience');
  });
});
