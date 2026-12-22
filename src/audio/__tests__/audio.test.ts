import { describe, expect, it } from 'vitest';
import drum from '../../schema/__tests__/fixtures/doc-example-drum-02-03.json';
import { PATTERNS } from '../../content/index.ts';
import type { Pattern } from '../../schema/types.ts';
import { ClockBridge } from '../clock.ts';
import { KIT_SAMPLES, synthesize } from '../kit.ts';
import { LookaheadScheduler, type ScheduledSound, type Timer } from '../scheduler.ts';
import { attemptFrame, countInSounds, demoSounds, metronomeLoop, patternSounds, repeatSounds } from '../timeline.ts';

const DRUM = drum as Pattern;

/**
 * 가짜 오디오 클록 + 지터가 있는 가짜 타이머.
 * 타이머는 요청한 간격보다 0~maxJitterMs 늦게 깨어나고, 가끔(stallEvery마다) 크게 늦는다.
 */
function fakeWorld(maxJitterMs = 12, stallEvery = 0, stallMs = 0) {
  let now = 0; // 초
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const queue: { at: number; fn: () => void }[] = [];
  let wakes = 0;
  const timer: Timer = {
    set(fn, ms) {
      wakes++;
      const extra = stallEvery && wakes % stallEvery === 0 ? stallMs : rand() * maxJitterMs;
      const item = { at: now + (ms + extra) / 1000, fn };
      queue.push(item);
      return item;
    },
    clear(h) {
      const i = queue.indexOf(h as (typeof queue)[number]);
      if (i >= 0) queue.splice(i, 1);
    },
  };
  const clock = { get currentTime() { return now; } };
  const runUntil = (t: number) => {
    while (queue.length) {
      queue.sort((a, b) => a.at - b.at);
      if (queue[0].at > t) break;
      const item = queue.shift()!;
      now = item.at;
      item.fn();
    }
    now = t;
  };
  return { clock, timer, runUntil };
}

describe('lookahead 스케줄러', () => {
  it('메트로놈 5분: 모든 클릭이 정확한 시각에, 울리기 전에 예약된다(밀림 없음)', () => {
    const world = fakeWorld(15);
    const played: { s: ScheduledSound; when: number; at: number }[] = [];
    const sch = new LookaheadScheduler(world.clock, (s, when) => played.push({ s, when, at: world.clock.currentTime }), world.timer);
    const p = PATTERNS.find((x) => x.id === 'meter-01-01')!; // 4/4
    const bpm = 133; // 박 간격이 정수 ms가 아니어도
    sch.start(metronomeLoop(p, bpm), 0.1);
    world.runUntil(300);
    sch.stop();
    const beat = 60 / bpm;
    const expected = Math.floor((300 - 0.1) / beat);
    expect(played.length).toBeGreaterThanOrEqual(expected - 1);
    played.forEach((x, k) => {
      expect(Math.abs(x.when - (0.1 + k * beat))).toBeLessThan(1e-9);
      expect(x.at).toBeLessThanOrEqual(x.when); // 미리 예약
    });
    expect(sch.missed).toBe(0);
  });

  it('8비트 시범 5분 되풀이: 마지막 바퀴도 첫 바퀴와 같은 간격', () => {
    const world = fakeWorld(20);
    const whens: number[] = [];
    const sch = new LookaheadScheduler(world.clock, (_s, when) => whens.push(when), world.timer);
    const bpm = 97;
    const one = patternSounds(DRUM, bpm);
    const cycle = (60 / bpm) * 4;
    sch.start(repeatSounds(one, cycle), 0);
    world.runUntil(300);
    const loops = Math.floor(whens.length / one.length) - 1;
    expect(loops).toBeGreaterThan(100);
    for (let i = 0; i < one.length; i++) {
      expect(Math.abs(whens[loops * one.length + i] - (loops * cycle + one[i].at))).toBeLessThan(1e-9);
    }
    expect(sch.missed).toBe(0);
  });

  it('타이머가 lookahead보다 오래 멈추면 지나간 소리는 건너뛰고 센다(늦게 울리지 않는다)', () => {
    const world = fakeWorld(5, 40, 800);
    const played: { when: number; at: number }[] = [];
    const sch = new LookaheadScheduler(world.clock, (_s, when) => played.push({ when, at: world.clock.currentTime }), world.timer);
    sch.start(repeatSounds([{ at: 0, sound: 'click' }], 0.1), 0);
    world.runUntil(20);
    expect(sch.missed).toBeGreaterThan(0);
    for (const x of played) expect(x.at).toBeLessThanOrEqual(x.when);
  });

  it('유한한 목록은 다 예약하면 스스로 멈춘다', () => {
    const world = fakeWorld();
    const sch = new LookaheadScheduler(world.clock, () => {}, world.timer);
    sch.start(demoSounds(DRUM, 120), 0);
    world.runUntil(10);
    expect(sch.running).toBe(false);
    expect(sch.scheduled).toBe(4 + 12); // 카운트인 4박 + judgeable 12
  });
});

describe('시도 시간 틀', () => {
  it('카운트인은 1마디, beatGroups를 따른다', () => {
    expect(countInSounds(DRUM, 120).map((s) => s.at)).toEqual([0, 0.5, 1, 1.5]);
    const sixEight = PATTERNS.find((p) => p.id === 'meter-12-01')!;
    expect(countInSounds(sixEight, 60).map((s) => s.at)).toEqual([0, 1]); // 점4분 2박
    const seven: Pattern = { id: 's', timeSignature: '7/8', beatUnit: 'eighth', beatGroups: [2, 2, 3], bars: 1, recommendedBpm: 240, notes: [] };
    expect(countInSounds(seven, 240).map((s) => s.at)).toEqual([0, 0.5, 1]);
  });

  it('여린내기 첫 음은 카운트인 직후에 온다', () => {
    const pickup = PATTERNS.find((p) => p.id === 'meter-10-01')!; // 4/4, pickup 1440 (4박째)
    const f = attemptFrame(pickup, 60);
    expect(f.countInSec).toBe(4);
    expect(f.firstNoteSec).toBe(4);
    expect(f.tickZeroSec).toBe(1); // tick 0은 카운트인 둘째 박 자리(가상)
    const all = [...demoSounds(pickup, 60)];
    const firstNote = all.find((s) => s.tag !== 'count-in')!;
    expect(firstNote.at).toBe(4);
  });

  it('스윙 시범은 뒷 8분을 민다, 쉼표·tie 연속음은 울리지 않는다', () => {
    const swing: Pattern = { ...DRUM, feel: { type: 'swing', swingRatio: 2 / 3 } };
    const hh = patternSounds(swing, 60, { parts: ['hihat'] }).map((s) => s.at);
    expect(hh[1]).toBeCloseTo(2 / 3, 9);
    expect(hh[2]).toBeCloseTo(1, 9);
    const lv9 = PATTERNS.find((p) => p.id === 'meter-06-01')!;
    expect(patternSounds(lv9, 60).length).toBe(7); // 9개 중 tie 연속음 2개 제외
  });

  it('파트를 골라 울린다(부분 연습에서 앱이 연주할 파트)', () => {
    const kick = patternSounds(DRUM, 120, { parts: ['kick'] });
    expect(kick.map((s) => s.sound)).toEqual(['kick', 'kick']);
  });
});

describe('클록 브리지', () => {
  it('중앙값 오프셋, 시도 중 고정, 드리프트와 튐', () => {
    let perf = 1000;
    let audio = 0;
    const bridge = new ClockBridge({ get currentTime() { return audio; } }, { now: () => perf });
    for (let i = 0; i < 31; i++) {
      perf += 25 + (i % 3); // 표본마다 약간 흔들림
      audio = (perf - 1000) / 1000 + (i === 10 ? 0.05 : 0); // 한 번 튀는 값은 중앙값이 무시
      bridge.sample();
    }
    expect(bridge.anchor()).toBeCloseTo(-1000, 6);
    expect(bridge.perfToAudio(2500)).toBeCloseTo(1.5, 9);
    expect(bridge.audioToPerf(1.5)).toBeCloseTo(2500, 6);
    // 시도 중 표본이 바뀌어도 고정 오프셋은 그대로
    audio += 0.003;
    bridge.sample();
    expect(bridge.perfToAudio(2500)).toBeCloseTo(1.5, 9);
    // 축이 조금만 움직였으면 연속, 크게 튀면 끊김
    expect(bridge.checkContinuity()).toBe(true);
    audio += 0.1;
    expect(bridge.checkContinuity()).toBe(false);
  });
});

describe('킷 샘플(자체 합성)', () => {
  it('모든 샘플이 유한하고 −1~1 안이며 길이가 있다', () => {
    for (const name of KIT_SAMPLES) {
      const s = synthesize(name, 44100);
      expect(s.length).toBeGreaterThan(1000);
      let peak = 0;
      for (const v of s) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(Math.abs(s[s.length - 1])).toBeLessThan(1e-3);
    }
  });

  it('같은 입력이면 같은 소리', () => {
    expect(synthesize('snare', 48000)).toEqual(synthesize('snare', 48000));
  });
});
