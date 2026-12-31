import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { formatPlayedAt, NowPlayingTrack, parseNowPlaying } from '@services/now-playing';

const POLL_MS = 30_000;

function announce(track: NowPlayingTrack, when: string): string {
  const status = track.nowPlaying ? 'Now playing' : 'Last played';
  const played = !track.nowPlaying && when ? `, ${when}` : '';
  return `${status}: ${track.track} by ${track.artist}${played}`;
}

@Component({
  selector: 'app-now-playing',
  templateUrl: './now-playing.component.html',
  styleUrl: './now-playing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NowPlayingComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly current = signal<NowPlayingTrack | null>(null);
  /** Kept on a region that stays in the DOM so screen readers hear track changes. */
  readonly announcement = signal('');
  private lastAnnouncedKey = '';

  ngOnInit(): void {
    void this.refresh();
    const timer = setInterval(() => void this.refresh(), POLL_MS);
    const onVis = () => { if (document.visibilityState === 'visible') void this.refresh(); };
    document.addEventListener('visibilitychange', onVis);
    this.destroyRef.onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    });
  }

  playedLabel(track: NowPlayingTrack): string {
    if (!track.playedAt) return '';
    return formatPlayedAt(track.playedAt);
  }

  private async refresh(): Promise<void> {
    try {
      const res = await fetch('/api/now-playing', { headers: { Accept: 'application/json' } });
      if (!res.ok) { this.show(null); return; }
      this.show(parseNowPlaying(await res.json()));
    } catch {
      this.show(null);
    }
  }

  private show(track: NowPlayingTrack | null): void {
    this.current.set(track);
    const key = track ? `${track.nowPlaying}|${track.track}|${track.artist}|${track.playedAt ?? ''}` : '';
    if (key === this.lastAnnouncedKey) return;
    this.lastAnnouncedKey = key;
    this.announcement.set(track ? announce(track, this.playedLabel(track)) : '');
  }
}
