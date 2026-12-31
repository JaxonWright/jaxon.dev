import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { NowPlayingPoll } from '@services/now-playing-poll';

let nextHeading = 0;

const BAR_COUNT = 7;
const LEVEL_COUNT = 6;
/** Static frame used when the visitor prefers reduced motion. */
const STATIC_LEVELS = [2.2, 4.4, 3.1, 5.3, 2.8, 4.7, 3.6];

function cellsFor(level: number): number[] {
  // Top cell first. A square fades in as the eased level passes it; unlit squares stay faint.
  return Array.from({ length: LEVEL_COUNT }, (_, row) => {
    const fromBottom = LEVEL_COUNT - 1 - row;
    const lit = Math.min(1, Math.max(0, level - fromBottom));
    return 0.16 + lit * 0.84;
  });
}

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
  readonly meter = signal(STATIC_LEVELS.map(cellsFor));
  private levels = [...STATIC_LEVELS];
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
        this.levels = [...STATIC_LEVELS];
        this.meter.set(STATIC_LEVELS.map(cellsFor));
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
      if (this.motionQuery?.matches) this.meter.set(STATIC_LEVELS.map(cellsFor));
      return;
    }
    const tick = (now: number) => {
      this.raf = 0;
      if (!this.current() || document.visibilityState === 'hidden') return;
      this.levels = this.levels.map((level, bar) => {
        const wave = Math.sin(now / 420 + bar * 0.85) * 0.5 + 0.5;
        const target = 0.7 + wave * (LEVEL_COUNT - 0.9);
        return level + (target - level) * 0.08;
      });
      this.meter.set(this.levels.map(cellsFor));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopMeter(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
