import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { NowPlayingPoll } from '@services/now-playing-poll';
import { MeterSim, STATIC_LEVELS, cellsFor } from './now-playing-meter';

let nextHeading = 0;

@Component({
  selector: 'app-now-playing',
  templateUrl: './now-playing.component.html',
  styleUrl: './now-playing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NowPlayingComponent implements OnInit {
  private readonly poll = inject(NowPlayingPoll);
  private readonly destroyRef = inject(DestroyRef);
  private readonly owner = {};
  readonly current = this.poll.current;
  /** Kept on a region that stays in the DOM so screen readers hear track changes. */
  readonly announcement = this.poll.announcement;
  readonly headingId = `now-playing-heading-${++nextHeading}`;
  readonly announceLive = computed(() => this.poll.announcer() === this.owner);
  /** Home uses the same section markup as Experience. Playlists keeps the card row. */
  readonly variant = input<'card' | 'section'>('card');
  readonly meter = signal(STATIC_LEVELS.map(level => cellsFor(level)));
  private sim: MeterSim | null = null;
  private raf = 0;
  private readonly motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  constructor() {
    effect(() => {
      if (this.current()) this.startMeter();
      else this.stopMeter();
    });
  }

  ngOnInit(): void {
    this.poll.claimAnnouncement(this.owner);
    this.poll.connect();
    const onVis = () => {
      if (document.visibilityState === 'hidden') this.stopMeter();
      else if (this.current()) this.startMeter();
    };
    document.addEventListener('visibilitychange', onVis);
    const onMotion = () => {
      if (this.motionQuery?.matches) {
        this.stopMeter();
        this.sim = null;
        this.meter.set(STATIC_LEVELS.map(level => cellsFor(level)));
      } else if (this.current()) {
        this.startMeter();
      }
    };
    this.motionQuery?.addEventListener('change', onMotion);
    this.destroyRef.onDestroy(() => {
      this.stopMeter();
      document.removeEventListener('visibilitychange', onVis);
      this.motionQuery?.removeEventListener('change', onMotion);
      this.poll.disconnect();
      this.poll.releaseAnnouncement(this.owner);
    });
  }

  private startMeter(): void {
    if (this.motionQuery?.matches || this.raf || document.visibilityState === 'hidden') {
      if (this.motionQuery?.matches) this.meter.set(STATIC_LEVELS.map(level => cellsFor(level)));
      return;
    }
    if (!this.sim) this.sim = new MeterSim();
    const tick = (now: number) => {
      this.raf = 0;
      if (!this.current() || document.visibilityState === 'hidden') return;
      const frame = this.sim!.step(now);
      // Each column is drawn from its own band level and peak, never from a neighbor.
      this.meter.set(frame.levels.map((level, bar) => cellsFor(level, frame.peaks[bar])));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopMeter(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
