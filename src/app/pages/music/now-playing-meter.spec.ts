import { cellsFor, followEnvelope, MeterSim, mulberry32, BAR_COUNT, LEVEL_COUNT } from './now-playing-meter';

function run(sim: MeterSim, durationMs: number, stepMs = 16, start = 1000) {
  const frames = [];
  for (let t = start; t <= start + durationMs; t += stepMs) frames.push(sim.step(t));
  return frames;
}

function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let meanA = 0, meanB = 0;
  for (let i = 0; i < n; i++) { meanA += a[i]; meanB += b[i]; }
  meanA /= n; meanB /= n;
  let num = 0, denA = 0, denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den === 0 ? 1 : num / den;
}

describe('cellsFor', () => {
  it('lights one column from its own level and leaves a detached peak square', () => {
    const cells = cellsFor(2, 4.6);
    const fromBottom = [...cells].reverse();
    expect(fromBottom[0]).toBeGreaterThan(0.9);
    expect(fromBottom[1]).toBeGreaterThan(0.9);
    expect(fromBottom[2]).toBeLessThan(0.2);
    expect(fromBottom[3]).toBeLessThan(0.2);
    expect(fromBottom[4]).toBe(1);
    expect(fromBottom[5]).toBeLessThan(0.2);
  });
});

describe('MeterSim', () => {
  it('replays the same motion from a seed and diverges across seeds', () => {
    const a = run(new MeterSim(mulberry32(7)), 2400);
    const b = run(new MeterSim(mulberry32(7)), 2400);
    const c = run(new MeterSim(mulberry32(99)), 2400);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('attacks faster than it decays, with gravity on the way down', () => {
    const attack = followEnvelope(1, 5, 0, 0.05, 'low');
    const decayStart = followEnvelope(5, 1, 0, 0.05, 'low');
    const decayLater = followEnvelope(decayStart.level, 1, decayStart.fallSpeed, 0.05, 'low');
    expect(attack.level - 1).toBeGreaterThan(5 - decayStart.level);
    expect(decayStart.level - decayLater.level).toBeGreaterThan(5 - decayStart.level);
    expect(decayLater.fallSpeed).toBeGreaterThan(decayStart.fallSpeed);
  });

  it('holds a peak above a falling bar, then lets the peak drop slowly', () => {
    const sim = new MeterSim(mulberry32(3));
    const frames = run(sim, 1800);
    let held = false;
    let peakFellSlower = false;
    for (let i = 1; i < frames.length; i++) {
      for (let bar = 0; bar < BAR_COUNT; bar++) {
        const prev = frames[i - 1];
        const cur = frames[i];
        if (cur.peaks[bar] > cur.levels[bar] + 0.25) held = true;
        const levelDrop = prev.levels[bar] - cur.levels[bar];
        const peakDrop = prev.peaks[bar] - cur.peaks[bar];
        if (levelDrop > 0.08 && peakDrop >= 0 && peakDrop < levelDrop) peakFellSlower = true;
      }
    }
    expect(held).toBe(true);
    expect(peakFellSlower).toBe(true);
  });

  it('keeps bars independent instead of locking or sweeping left to right', () => {
    const frames = run(new MeterSim(mulberry32(11)), 5000);
    const series = Array.from({ length: BAR_COUNT }, (_, bar) => frames.map(frame => frame.levels[bar]));
    let maxPair = 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      for (let j = i + 1; j < BAR_COUNT; j++) {
        maxPair = Math.max(maxPair, Math.abs(correlation(series[i], series[j])));
      }
    }
    expect(maxPair).toBeLessThan(0.82);

    let sameDirection = 0;
    for (let i = 1; i < frames.length; i++) {
      const dirs = frames[i].levels.map((level, bar) => Math.sign(level - frames[i - 1].levels[bar]));
      if (dirs.every(dir => dir !== 0 && dir === dirs[0])) sameDirection += 1;
    }
    expect(sameDirection / (frames.length - 1)).toBeLessThan(0.18);

    const peaks = frames.map(frame => frame.levels.indexOf(Math.max(...frame.levels)));
    let sweeps = 0;
    for (let i = 1; i < peaks.length; i++) {
      if (peaks[i] === peaks[i - 1] + 1) sweeps += 1;
    }
    expect(sweeps / (peaks.length - 1)).toBeLessThan(0.28);
  });

  it('does not repeat a visible pattern over a few seconds', () => {
    const frames = run(new MeterSim(mulberry32(21)), 7000);
    const window = 60;
    for (let start = 0; start + window < frames.length; start += 12) {
      for (let later = start + 75; later + window < frames.length; later += 12) {
        let diff = 0;
        for (let i = 0; i < window; i++) {
          for (let bar = 0; bar < BAR_COUNT; bar++) {
            diff += Math.abs(frames[start + i].levels[bar] - frames[later + i].levels[bar]);
          }
        }
        const similarity = 1 - diff / (window * BAR_COUNT * LEVEL_COUNT);
        expect(similarity).toBeLessThan(0.9);
      }
    }
  });

  it('thumps the low bars harder than the high bars around the beat', () => {
    const frames = run(new MeterSim(mulberry32(5)), 4000);
    const jumps = (bar: number) => frames.slice(1).filter((frame, i) => frame.levels[bar] - frames[i].levels[bar] > 0.55).length;
    expect(jumps(0) + jumps(1)).toBeGreaterThan(jumps(5) + jumps(6));
    for (const frame of frames) {
      for (const level of frame.levels) {
        expect(level).toBeGreaterThanOrEqual(0.18);
        expect(level).toBeLessThanOrEqual(LEVEL_COUNT);
      }
    }
  });
});
