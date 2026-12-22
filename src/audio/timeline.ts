// 패턴 → 예약할 소리 목록. 시각은 모두 "시도 시작 기준 초"이며 tick → ms 변환(스윙 포함)을 거친다.
import { meterOf, tickToMs, tieContinuations } from '../schema/derive.ts';
import type { DrumPart, Note, Pattern } from '../schema/types.ts';
import type { ScheduledSound } from './scheduler.ts';

/** 파트·아티큘레이션 → 킷 샘플 이름 */
export function sampleFor(part: DrumPart | undefined, articulation?: string): string {
  if (!part) return 'woodblock';
  switch (part) {
    case 'snare':
      return articulation === 'cross-stick' ? 'snare-cross-stick' : articulation === 'rimshot' ? 'snare-rimshot' : 'snare';
    case 'hihat':
      return articulation === 'open' ? 'hihat-open' : 'hihat-closed';
    case 'ride':
      return articulation === 'bell' ? 'ride-bell' : 'ride';
    default:
      return part;
  }
}

/** 악센트 → 음량 배율(고스트 0.35, 보통 0.8, 강 1.0) */
export function accentGain(accent: Note['accent']): number {
  return accent === 0 ? 0.35 : accent === 2 ? 1 : 0.8;
}

export interface Countable {
  /** 카운트인 마디 수(기본 1) */
  countInBars?: number;
}

/**
 * 시도의 시간 틀. 0초 = 카운트인 첫 클릭. 패턴의 tick 0(첫 마디 머리, 여린내기 마디 포함)은
 * 카운트인 끝에서 여린내기 마디의 빈 앞부분만큼 앞선 자리에 온다 → 여린내기 첫 음은 카운트인 직후(3.1.1).
 */
export interface AttemptFrame {
  bpm: number;
  /** 카운트인 길이(초) */
  countInSec: number;
  /** 패턴 tick 0이 놓이는 시각(초) */
  tickZeroSec: number;
  /** 패턴 한 바퀴(첫 음 ~ 끝) 길이(초) */
  patternSec: number;
  /** 첫 음(pickupTicks)의 시각(초) */
  firstNoteSec: number;
}

export function attemptFrame(p: Pattern, bpm: number = p.recommendedBpm, opts: Countable = {}): AttemptFrame {
  const m = meterOf(p);
  if (!m) throw new Error(`박자표 "${p.timeSignature}"를 읽을 수 없어요.`);
  const countInBars = opts.countInBars ?? 1;
  const barSec = tickToMs({ ...p, feel: undefined }, m.barTicks, bpm) / 1000;
  const countInSec = barSec * countInBars;
  const pickupSec = tickToMs(p, m.pickupTicks, bpm) / 1000;
  const tickZeroSec = countInSec - pickupSec;
  const endSec = tickToMs(p, p.bars * m.barTicks, bpm) / 1000;
  return { bpm, countInSec, tickZeroSec, patternSec: endSec - pickupSec, firstNoteSec: countInSec };
}

/** 카운트인 클릭(박 = beatGroups 또는 균등 박). 마디 머리는 강한 클릭. */
export function countInSounds(p: Pattern, bpm: number = p.recommendedBpm, opts: Countable = {}): ScheduledSound[] {
  const m = meterOf(p)!;
  const plain = { ...p, feel: undefined };
  const out: ScheduledSound[] = [];
  const bars = opts.countInBars ?? 1;
  for (let b = 0; b < bars; b++) {
    for (const [i, pos] of m.beatStarts.entries()) {
      out.push({ at: tickToMs(plain, b * m.barTicks + pos, bpm) / 1000, sound: i === 0 ? 'click-high' : 'click', bus: 'demo', tag: 'count-in' });
    }
  }
  return out;
}

export interface PatternSoundOptions {
  /** 울릴 파트(파트 모드). 비우면 전부. */
  parts?: DrumPart[];
  /** 메트로놈 클릭을 함께 */
  metronome?: boolean;
  /** 시범·앱 연주의 음량 */
  gain?: number;
  /** referenceLayer도 울림 */
  reference?: boolean;
  /** 패턴 음표를 울림(기본 true). false면 메트로놈·기준 성부만 */
  notes?: boolean;
}

/** 패턴 한 바퀴의 소리(시각 = 패턴 tick 0 기준 초). judgeable 음표만 발음한다(쉼표·tie 연속음 제외). */
export function patternSounds(p: Pattern, bpm: number = p.recommendedBpm, opts: PatternSoundOptions = {}): ScheduledSound[] {
  const m = meterOf(p)!;
  const out: ScheduledSound[] = [];
  const gain = opts.gain ?? 1;
  const cont = tieContinuations(p);
  const partSet = opts.parts ? new Set<DrumPart>(opts.parts) : null;
  p.notes.forEach((n, i) => {
    if (opts.notes === false || n.rest || cont.has(i)) return;
    if (partSet && n.part && !partSet.has(n.part)) return;
    out.push({ at: tickToMs(p, n.tick, bpm) / 1000, sound: sampleFor(n.part, n.articulation), bus: 'demo', gain: gain * accentGain(n.accent), tag: i });
  });
  if (opts.reference && p.referenceLayer) {
    for (const n of p.referenceLayer) {
      if (n.rest) continue;
      out.push({ at: tickToMs(p, n.tick, bpm) / 1000, sound: sampleFor(n.part, n.articulation), bus: 'demo', gain: 0.6 * gain * accentGain(n.accent), tag: 'reference' });
    }
  }
  if (opts.metronome) {
    const plain = { ...p, feel: undefined };
    for (let b = 0; b < p.bars; b++) {
      for (const [k, pos] of m.beatStarts.entries()) {
        const tick = b * m.barTicks + pos;
        if (tick < m.pickupTicks) continue;
        out.push({ at: tickToMs(plain, tick, bpm) / 1000, sound: k === 0 ? 'click-high' : 'click', bus: 'demo', gain: 0.7, tag: 'click' });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * 한 바퀴 소리 목록을 cycleSec 주기로 끝없이(또는 times번) 되풀이한다.
 * k번째 바퀴의 시각 = offset + k × cycleSec + at — 곱으로 계산하므로 몇 분을 돌아도 밀리지 않는다.
 */
export function* repeatSounds(
  cycle: readonly ScheduledSound[],
  cycleSec: number,
  offset = 0,
  times = Infinity,
): Generator<ScheduledSound> {
  if (cycle.length === 0 || cycleSec <= 0) return;
  for (let k = 0; k < times; k++) {
    for (const s of cycle) yield { ...s, at: offset + k * cycleSec + s.at };
  }
}

/** 오프셋만 옮긴 소리 목록 */
export function shift(sounds: Iterable<ScheduledSound>, by: number): ScheduledSound[] {
  return [...sounds].map((s) => ({ ...s, at: s.at + by }));
}

/** 메트로놈만(패턴 박자로) 끝없이. */
export function metronomeLoop(p: Pattern, bpm: number = p.recommendedBpm): Generator<ScheduledSound> {
  const m = meterOf(p)!;
  const plain = { ...p, feel: undefined };
  const bar = m.beatStarts.map((pos, k) => ({ at: tickToMs(plain, pos, bpm) / 1000, sound: k === 0 ? 'click-high' : 'click', bus: 'demo' as const, tag: 'click' }));
  return repeatSounds(bar, tickToMs(plain, m.barTicks, bpm) / 1000);
}

/**
 * 시범 재생: 카운트인 + 패턴을 loops번(무한 가능). 앞쪽 패턴 tick 0 = attemptFrame.tickZeroSec.
 * 되풀이 주기는 첫 음부터 끝까지(마디 수 × 마디 길이 − 여린내기). 다음 바퀴의 여린내기는 앞 바퀴 끝에 바로 이어진다.
 */
export function demoSounds(p: Pattern, bpm: number = p.recommendedBpm, opts: PatternSoundOptions & Countable & { loops?: number } = {}): Iterable<ScheduledSound> {
  const frame = attemptFrame(p, bpm, opts);
  const m = meterOf(p)!;
  const cycleSec = tickToMs({ ...p, feel: undefined }, p.bars * m.barTicks - m.pickupTicks, bpm) / 1000;
  const one = patternSounds(p, bpm, opts);
  const countIn = countInSounds(p, bpm, opts);
  const loops = opts.loops ?? 1;
  return {
    *[Symbol.iterator]() {
      yield* countIn;
      yield* repeatSounds(one, cycleSec, frame.tickZeroSec, loops);
    },
  };
}
