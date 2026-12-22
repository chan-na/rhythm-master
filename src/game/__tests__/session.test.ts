import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PATTERNS } from '../../content/index.ts';
import type { AudioEngine } from '../../audio/engine.ts';
import { ClockBridge } from '../../audio/clock.ts';
import type { ScheduledSound } from '../../audio/scheduler.ts';
import type { InputHub } from '../../input/hub.ts';
import type { HitEvent } from '../../input/types.ts';
import { computeWindows } from '../../judge/windows.ts';
import { Session } from '../session.ts';
import { slicePattern } from '../slice.ts';
import { canTransition } from '../state.ts';
import { buildRecord } from '../record.ts';
import type { GameState } from '../state.ts';

// 가짜 세상: 오디오 시계 = performance 시계 / 1000 (오프셋 0)
let now = 10; // 초
let frames: ((t: number) => void)[] = [];
beforeEach(() => {
  now = 10;
  frames = [];
  globalThis.requestAnimationFrame = ((cb: (t: number) => void) => (frames.push(cb), frames.length)) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
});
afterEach(() => {
  frames = [];
});

function fakeEngine() {
  const scheduled: { s: ScheduledSound; when: number }[] = [];
  const interrupts: (() => void)[] = [];
  const bridge = new ClockBridge({ get currentTime() { return now; } }, { now: () => now * 1000 });
  const engine = {
    get now() { return now; },
    bridge,
    start(sounds: Iterable<ScheduledSound>, delay = 0.1) {
      const t0 = now + delay;
      for (const s of sounds) scheduled.push({ s, when: t0 + s.at });
      return t0;
    },
    stop() {},
    hit() {},
    onInterrupt(fn: () => void) { interrupts.push(fn); return () => {}; },
    outputLatency: null,
  };
  return { engine: engine as unknown as AudioEngine, scheduled, interrupt: () => interrupts.forEach((f) => f()) };
}

function fakeHub() {
  const listeners: ((h: HitEvent) => void)[] = [];
  const lost: ((name: string) => void)[] = [];
  return {
    hub: {
      onHit: (fn: (h: HitEvent) => void) => (listeners.push(fn), () => listeners.splice(listeners.indexOf(fn), 1)),
      onDeviceLost: (fn: (name: string) => void) => (lost.push(fn), () => {}),
    } as unknown as InputHub,
    loseDevice: () => lost.forEach((f) => f('TD-07')),
    hit: (audioTime: number, part?: HitEvent['part']) => listeners.forEach((f) => f({ time: audioTime, part, velocity: null, device: 'keyboard', source: 'test' })),
  };
}

/** now를 until까지 16ms씩 돌리며 rAF를 부른다 */
function runFrames(until: number, onTick?: (t: number) => void) {
  while (now < until) {
    now += 0.016;
    onTick?.(now);
    const fs = frames;
    frames = [];
    for (const f of fs) f(now * 1000);
  }
}

describe('시도 흐름', () => {
  it('카운트인 → 연주 → 결과, 정확히 친 입력은 Perfect. 카운트인을 따라 친 탭은 무시', () => {
    const p = PATTERNS.find((x) => x.id === 'meter-01-01')!; // 4분 8개, 70 BPM
    const { engine } = fakeEngine();
    const { hub, hit } = fakeHub();
    const s = new Session(engine, hub);
    const states: GameState[] = [];
    let finished = false;
    s.start(
      { pattern: p, bpm: 120, track: 'practice', preset: 'default', metronome: true, hitSound: false, alignment: { a: 0, v: 0, k: 0 }, calibrated: true },
      { onState: (st) => states.push(st), onFinish: () => (finished = true) },
    );
    const t0 = 10 + 0.25;
    // 카운트인 4박(0.5초 간격) 동안 박마다 탭 → 무시되어야 함
    const countInTaps = [0, 0.5, 1, 1.5].map((x) => t0 + x);
    const noteTimes = computeWindows(p, 120).get('all')!.map((w) => t0 + 2 + w.t / 1000);
    const pending = [...countInTaps, ...noteTimes];
    runFrames(t0 + 2 + 4 + 0.5, (t) => {
      while (pending.length && pending[0] <= t) hit(pending.shift()!);
    });
    expect(states).toEqual(['countIn', 'playing', 'result']);
    expect(finished).toBe(true);
    const results = s.judge!.notes();
    expect(results.every((r) => r.grade === 'perfect')).toBe(true);
    expect(s.judge!.extraResults()).toHaveLength(0);
  });

  it('감각 정렬: 소리는 a만큼 일찍 예약, 입력은 k만큼 빼서 판정', () => {
    const p = PATTERNS.find((x) => x.id === 'meter-01-01')!;
    const { engine, scheduled } = fakeEngine();
    const { hub, hit } = fakeHub();
    const s = new Session(engine, hub);
    s.start({ pattern: p, bpm: 120, track: 'practice', preset: 'default', metronome: false, hitSound: false, alignment: { a: 120, v: 0, k: 40 }, calibrated: true });
    const t0 = 10 + 0.25 + 0.12;
    expect(scheduled[0].when).toBeCloseTo(t0 - 0.12, 9); // 첫 카운트인 클릭은 a만큼 먼저
    const noteTimes = computeWindows(p, 120).get('all')!.map((w) => t0 + 2 + w.t / 1000 + 0.04); // 사람은 k만큼 늦게 도착
    runFrames(t0 + 6.5, (t) => {
      while (noteTimes.length && noteTimes[0] <= t) hit(noteTimes.shift()!);
    });
    expect(s.judge!.notes().every((r) => r.grade === 'perfect' && Math.abs(r.errMs!) < 1e-6)).toBe(true);
  });

  it('interrupted: 시도를 버리고 대기로', () => {
    const p = PATTERNS.find((x) => x.id === 'meter-01-01')!;
    const { engine, interrupt } = fakeEngine();
    const { hub } = fakeHub();
    const s = new Session(engine, hub);
    const states: GameState[] = [];
    s.start({ pattern: p, bpm: 120, track: 'practice', preset: 'default', metronome: false, hitSound: false, alignment: { a: 0, v: 0, k: 0 }, calibrated: true }, { onState: (st) => states.push(st) });
    runFrames(13);
    interrupt();
    expect(states).toEqual(['countIn', 'playing', 'interrupted', 'idle']);
    expect(s.judge).toBeNull();
  });

  it('연주 중 MIDI 장치가 끊기면 interrupted', () => {
    const p = PATTERNS.find((x) => x.id === 'meter-01-01')!;
    const { engine } = fakeEngine();
    const { hub, loseDevice } = fakeHub();
    const s = new Session(engine, hub);
    const states: GameState[] = [];
    s.start({ pattern: p, bpm: 120, track: 'practice', preset: 'default', metronome: false, hitSound: false, alignment: { a: 0, v: 0, k: 0 }, calibrated: true }, { onState: (st) => states.push(st) });
    runFrames(now + 3);
    loseDevice();
    expect(states.slice(-2)).toEqual(['interrupted', 'idle']);
  });

  it('부분 연습: 앱이 치지 않는 파트를 연주하고, 기록은 별점 없이 남는다', () => {
    const p = PATTERNS.find((x) => x.id === 'drum-02-03')!;
    const { engine, scheduled } = fakeEngine();
    const { hub, hit } = fakeHub();
    const s = new Session(engine, hub);
    let done = false;
    s.start(
      { pattern: p, bpm: 90, track: 'practice', preset: 'default', playParts: ['hihat'], metronome: false, hitSound: false, alignment: { a: 0, v: 0, k: 0 }, calibrated: true },
      { onFinish: () => (done = true) },
    );
    const sounds = scheduled.map((x) => x.s.sound);
    expect(sounds.filter((x) => x === 'kick')).toHaveLength(2);
    expect(sounds.filter((x) => x === 'snare')).toHaveLength(2);
    expect(sounds.filter((x) => x === 'hihat-closed')).toHaveLength(0);
    const t0 = 10.25;
    const beat = 60 / 90;
    const hh = computeWindows(p, 90).get('hihat')!.map((w) => t0 + 4 * beat + w.t / 1000);
    runFrames(t0 + 8 * beat + 0.5, (t) => {
      while (hh.length && hh[0] <= t) hit(hh.shift()!, 'hihat');
    });
    expect(done).toBe(true);
    const { record } = buildRecord(s.judge!, { patternId: p.id, track: 'practice', playParts: ['hihat'], allParts: ['hihat', 'snare', 'kick'], inputDevice: 'keyboard', calibrated: true, bpm: 90, preset: 'default', hintsUsed: 0 });
    expect(record.fullParts).toBe(false);
    expect(record.result.stars).toBe(0);
    expect(record.result.accuracy).toBe(1);
  });
});

describe('구간 반복과 상태 전이', () => {
  it('마디 하나 떼기: 마디를 넘는 이음줄은 끊기고 연속음은 새로 치는 음표', () => {
    const p = PATTERNS.find((x) => x.id === 'meter-09-01')!; // 1마디 끝 8분이 2마디 첫 4분과 이어짐
    const first = slicePattern(p, 0, 1)!;
    const second = slicePattern(p, 1, 2)!;
    expect(first.bars).toBe(1);
    expect(first.notes.every((n) => !n.tie)).toBe(true);
    expect(second.notes[0]).toMatchObject({ tick: 0, value: 'quarter' });
    expect(second.notes[0].tags).not.toContain('tie-continuation');
  });

  it('허용되지 않는 전이', () => {
    expect(canTransition('idle', 'playing')).toBe(false);
    expect(canTransition('playing', 'demo')).toBe(false);
    expect(canTransition('result', 'countIn')).toBe(true);
  });
});
