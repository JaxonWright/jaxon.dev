import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { NowPlayingTrack, parseNowPlaying } from './now-playing';

const POLL_MS = 30_000;

/** One poll loop for every now-playing widget on screen. */
@Injectable({ providedIn: 'root' })
export class NowPlayingPoll {
  private readonly destroyRef = inject(DestroyRef);
  readonly current = signal<NowPlayingTrack | null>(null);
  readonly announcement = signal('');
  /** The first mounted widget owns the live region so two copies do not announce the same track twice. */
  readonly announcer = signal<object | null>(null);
  private listeners = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight: Promise<void> | null = null;
  private lastAnnouncedKey = '';
  private owners: object[] = [];
  private generation = 0;
  private readonly onVis = () => { if (document.visibilityState === 'visible') void this.refresh(); };

  claimAnnouncement(owner: object): void {
    if (!this.owners.includes(owner)) this.owners.push(owner);
    this.announcer.set(this.owners[0] ?? null);
  }

  releaseAnnouncement(owner: object): void {
    this.owners = this.owners.filter(item => item !== owner);
    this.announcer.set(this.owners[0] ?? null);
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
    // Drop the last track so a later visit does not flash a song that may have stopped.
    this.generation++;
    this.inflight = null;
    this.current.set(null);
    this.announcement.set('');
    this.lastAnnouncedKey = '';
  }

  private refresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    const pending = this.load();
    this.inflight = pending;
    void pending.finally(() => { if (this.inflight === pending) this.inflight = null; });
    return pending;
  }

  private async load(): Promise<void> {
    const generation = this.generation;
    try {
      const res = await fetch('/api/now-playing', { headers: { Accept: 'application/json' } });
      if (generation !== this.generation || this.listeners === 0) return;
      if (!res.ok) { this.show(null); return; }
      this.show(parseNowPlaying(await res.json()));
    } catch {
      if (generation !== this.generation || this.listeners === 0) return;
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
