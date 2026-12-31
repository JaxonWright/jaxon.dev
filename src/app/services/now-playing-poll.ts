import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { NowPlayingTrack, parseNowPlaying } from './now-playing';

const POLL_MS = 30_000;

/** One poll loop for every now-playing widget on screen. */
@Injectable({ providedIn: 'root' })
export class NowPlayingPoll {
  private readonly destroyRef = inject(DestroyRef);
  readonly current = signal<NowPlayingTrack | null>(null);
  readonly announcement = signal('');
  private listeners = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight: Promise<void> | null = null;
  private lastAnnouncedKey = '';
  private announcer: object | null = null;
  private readonly onVis = () => { if (document.visibilityState === 'visible') void this.refresh(); };

  /** The first mounted widget owns the live region so two copies do not announce the same track twice. */
  claimAnnouncement(owner: object): boolean {
    if (this.announcer && this.announcer !== owner) return false;
    this.announcer = owner;
    return true;
  }

  releaseAnnouncement(owner: object): void {
    if (this.announcer === owner) this.announcer = null;
  }

  constructor() {
    this.destroyRef.onDestroy(() => this.stop());
  }

  /** Start polling while at least one widget is mounted. */
  connect(): void {
    this.listeners++;
    if (this.listeners === 1) this.start();
  }

  disconnect(): void {
    this.listeners = Math.max(0, this.listeners - 1);
    if (this.listeners === 0) this.stop();
  }

  private start(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
    document.addEventListener('visibilitychange', this.onVis);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener('visibilitychange', this.onVis);
  }

  private refresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.load().finally(() => { this.inflight = null; });
    return this.inflight;
  }

  private async load(): Promise<void> {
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
    const key = track ? `${track.track}|${track.artist}` : '';
    if (key === this.lastAnnouncedKey) return;
    this.lastAnnouncedKey = key;
    this.announcement.set(track ? `Now playing: ${track.track} by ${track.artist}` : '');
  }
}
