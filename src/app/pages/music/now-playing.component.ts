import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject } from '@angular/core';
import { NowPlayingPoll } from '@services/now-playing-poll';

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

  ngOnInit(): void {
    this.poll.claimAnnouncement(this.owner);
    this.poll.connect();
    this.destroyRef.onDestroy(() => {
      this.poll.disconnect();
      this.poll.releaseAnnouncement(this.owner);
    });
  }
}
