export const BAR_COUNT = 7;
export const LEVEL_COUNT = 6;
/** Static frame used when the visitor prefers reduced motion. */
export const STATIC_LEVELS = [2.2, 4.4, 3.1, 5.3, 2.8, 4.7, 3.6];

export type Rng = () => number;

export interface MeterFrame {
  levels: number[];
  peaks: number[];
}

type Band = 'low' | 'mid' | 'high';

interface BarState {
  band: Band;
  level: number;
  peak: number;
  peakHoldMs: number;
  fallSpeed: number;
  target: number;
  nextWanderAt: number;
  nextSpikeAt: number;
  spikeUntil: number;
  thumpAt: number;
  thump: number;
}

const BANDS: Band[] = ['low', 'low', 'mid', 'mid', 'mid', 'high', 'high'];
const GRAVITY: Record<Band, number> = { low: 22, mid: 16, high: 28 };
const ATTACK_TAU: Record<Band, number> = { low: 0.028, mid: 0.04, high: 0.022 };

/** Deterministic 32-bit generator for tests. Live playback uses Math.random. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIM_CELL = 0.07;

export function cellsFor(level: number, peak = 0): number[] {
  const peakCell = Math.min(LEVEL_COUNT - 1, Math.max(0, Math.ceil(peak) - 1));
  const showPeak = peak > level + 0.35;
  return Array.from({ length: LEVEL_COUNT }, (_, row) => {
    const fromBottom = LEVEL_COUNT - 1 - row;
    const lit = Math.min(1, Math.max(0, level - fromBottom));
    if (showPeak && fromBottom === peakCell) return 1;
    if (lit <= 0) return DIM_CELL;
    return DIM_CELL + lit * (1 - DIM_CELL);
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Fast attack, then gravity decay so bars jump up and fall back smoothly. */
export function followEnvelope(
  level: number,
  target: number,
  fallSpeed: number,
  dt: number,
  band: Band,
): { level: number; fallSpeed: number } {
  if (target > level) {
    const next = level + (target - level) * (1 - Math.exp(-dt / ATTACK_TAU[band]));
    return { level: next, fallSpeed: 0 };
  }
  const speed = fallSpeed + GRAVITY[band] * dt;
  let next = level - speed * dt;
  if (next <= target) return { level: target, fallSpeed: 0 };
  return { level: next, fallSpeed: speed };
}

/**
 * Pseudo-music driver for the now-playing meter. Each bar has its own band:
 * lows thump on a jittered beat, mids wander, highs flicker with sparse spikes.
 * Section energy and transient hits keep the pattern from looping.
 */
export class MeterSim {
  private readonly bars: BarState[];
  private lastNow = 0;
  private bpm: number;
  private swingMs: number;
  private beatIndex = 0;
  private nextBeatAt = 0;
  private energy = 0.78;
  private nextSectionAt = 0;
  private nextTransientAt = 0;
  private started = false;
  private readonly rng: Rng;

  constructor(rng: Rng = Math.random) {
    this.rng = rng;
    this.bpm = 110 + this.rng() * 18;
    this.swingMs = 16 + this.rng() * 22;
    this.bars = BANDS.map(band => ({
      band,
      level: 1.1,
      peak: 1.1,
      peakHoldMs: 0,
      fallSpeed: 0,
      target: 1.1,
      nextWanderAt: 0,
      nextSpikeAt: 0,
      spikeUntil: 0,
      thumpAt: 0,
      thump: 0,
    }));
  }

  step(now: number): MeterFrame {
    if (!this.started) {
      this.started = true;
      this.lastNow = now;
      this.nextBeatAt = now + 40 + this.rng() * 80;
      this.nextSectionAt = now + 2200 + this.rng() * 2600;
      this.nextTransientAt = now + 280 + this.rng() * 700;
      for (const bar of this.bars) {
        bar.nextWanderAt = now + this.rng() * 220;
        bar.nextSpikeAt = now + 180 + this.rng() * 900;
      }
      return this.frame();
    }

    const dt = clamp((now - this.lastNow) / 1000, 0.001, 0.05);
    this.lastNow = now;
    this.advanceSong(now);
    for (let i = 0; i < this.bars.length; i++) this.driveBar(this.bars[i], i, now, dt);
    return this.frame();
  }

  private frame(): MeterFrame {
    return {
      levels: this.bars.map(bar => bar.level),
      peaks: this.bars.map(bar => bar.peak),
    };
  }

  private advanceSong(now: number): void {
    if (now >= this.nextSectionAt) {
      const roll = this.rng();
      this.energy = roll < 0.28 ? 0.34 + this.rng() * 0.14
        : roll < 0.62 ? 0.62 + this.rng() * 0.16
        : 0.9 + this.rng() * 0.1;
      this.bpm = 110 + this.rng() * 18;
      this.swingMs = 14 + this.rng() * 26;
      this.nextSectionAt = now + 2300 + this.rng() * 3200;
    }

    while (now >= this.nextBeatAt) {
      this.beatIndex += 1;
      const swing = this.beatIndex % 2 === 1 ? this.swingMs : 0;
      const jitter = (this.rng() * 2 - 1) * (12 + this.rng() * 18);
      this.nextBeatAt += 60000 / this.bpm + swing + jitter;
      const skipKick = this.rng() < 0.08;
      const ghost = this.rng() < 0.16;
      this.bars[0].thumpAt = now + this.rng() * 14;
      this.bars[0].thump = skipKick ? 0 : (ghost ? 1.8 + this.rng() * 1.1 : 3.4 + this.rng() * 2.4) * this.energy;
      this.bars[1].thumpAt = now + 8 + this.rng() * 36;
      this.bars[1].thump = this.rng() < 0.12 ? 0 : (2.6 + this.rng() * 2.5) * this.energy;
      if (this.rng() < 0.14 + this.energy * 0.18) {
        const hat = this.rng() < 0.5 ? 5 : 6;
        this.bars[hat].spikeUntil = now + 35 + this.rng() * 55;
        this.bars[hat].target = (3.2 + this.rng() * 2.5) * this.energy;
      }
    }

    if (now >= this.nextTransientAt) {
      const bar = this.bars[Math.floor(this.rng() * this.bars.length)];
      bar.target = clamp(bar.target + 1.4 + this.rng() * 2.2, 0.4, LEVEL_COUNT);
      if (bar.band === 'high') bar.spikeUntil = now + 50 + this.rng() * 70;
      this.nextTransientAt = now + 320 + this.rng() * 980;
    }
  }

  private driveBar(bar: BarState, index: number, now: number, dt: number): void {
    if (bar.band === 'low') {
      if (bar.thump > 0 && now >= bar.thumpAt) {
        bar.target = clamp(bar.thump, 0.5, LEVEL_COUNT);
        bar.thump = 0;
      } else if (bar.thump === 0) {
        const floor = (index === 0 ? 0.28 : 0.42) + this.energy * 0.22;
        bar.target = Math.max(floor, bar.target - (index === 0 ? 9.5 : 7.2) * dt);
      }
    } else if (bar.band === 'mid') {
      if (now >= bar.nextWanderAt) {
        const span = 1.3 + this.energy * 3.4;
        const leap = this.rng() < 0.22;
        bar.target = clamp(0.55 + this.rng() * span + (leap ? this.rng() * 1.4 : 0), 0.45, LEVEL_COUNT - 0.1);
        bar.nextWanderAt = now + 160 + this.rng() * (index === 3 ? 420 : 340);
      }
    } else {
      if (now >= bar.nextSpikeAt) {
        if (this.rng() < 0.34 + this.energy * 0.28) {
          bar.target = clamp((2.8 + this.rng() * 3.0) * (0.5 + this.energy * 0.5), 0.4, LEVEL_COUNT);
          bar.spikeUntil = now + 30 + this.rng() * 75;
        }
        bar.nextSpikeAt = now + 260 + this.rng() * 1100;
      }
      if (now >= bar.spikeUntil) {
        const flicker = 0.28 + this.rng() * (0.55 + this.energy * 0.7);
        bar.target = clamp(flicker, 0.22, 2.1);
      }
    }

    const env = followEnvelope(bar.level, bar.target, bar.fallSpeed, dt, bar.band);
    bar.level = clamp(env.level, 0.18, LEVEL_COUNT);
    bar.fallSpeed = env.fallSpeed;

    if (bar.level >= bar.peak) {
      bar.peak = bar.level;
      bar.peakHoldMs = 160 + this.rng() * 140;
    } else {
      bar.peakHoldMs -= dt * 1000;
      if (bar.peakHoldMs <= 0) {
        bar.peak = Math.max(bar.level, bar.peak - 1.55 * dt);
      }
    }
  }
}
