import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { formatPlayedAt, NowPlayingTrack, parseNowPlaying } from '@services/now-playing';

const POLL_MS = 30_000;

@Component({
  selector: 'app-now-playing',
  templateUrl: './now-playing.component.html',
  styleUrl: './now-playing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NowPlayingComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly current = signal<NowPlayingTrack | null>(null);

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
      if (!res.ok) { this.current.set(null); return; }
      this.current.set(parseNowPlaying(await res.json()));
    } catch {
      this.current.set(null);
    }
  }
}
