import type { BeatUnit, DrumPart, Voice } from './types.ts';

/** 1박(4분음표) = 480 tick (MIDI PPQ 관례, 결정 1). */
export const PPQ = 480;

export const BEAT_UNIT_TICKS: Record<BeatUnit, number> = {
  quarter: 480,
  'dotted-quarter': 720,
  eighth: 240,
  half: 960,
};

export interface PartInfo {
  part: DrumPart;
  label: string;
  /** 1 = 손, 2 = 발 */
  voice: Voice;
  /** 허용 아티큘레이션. 첫 값이 기본값. 빈 배열이면 아티큘레이션 없음. */
  articulations: string[];
  /** 키보드 기본(event.code) */
  key: string;
  /** MIDI 기본 노트(GM). 첫 값이 대표 노트. */
  midi: number[];
  /** VexFlow 타악기 보표 위치 */
  staffKey: string;
  /** 음표머리 모양: 기본(검은 머리) 또는 × */
  notehead: 'normal' | 'x';
}

/** 기본 킷 파트 표(3.2.5). 킥 Space · 스네어 F · 하이햇 J는 확정, 나머지 키는 제안값. */
export const PARTS: Record<DrumPart, PartInfo> = {
  kick: { part: 'kick', label: '킥', voice: 2, articulations: [], key: 'Space', midi: [36, 35], staffKey: 'f/4', notehead: 'normal' },
  snare: {
    part: 'snare',
    label: '스네어',
    voice: 1,
    articulations: ['normal', 'cross-stick', 'rimshot'],
    key: 'KeyF',
    midi: [38, 40, 37],
    staffKey: 'c/5',
    notehead: 'normal',
  },
  hihat: { part: 'hihat', label: '하이햇', voice: 1, articulations: ['closed', 'open'], key: 'KeyJ', midi: [42, 46], staffKey: 'g/5', notehead: 'x' },
  'hihat-foot': { part: 'hihat-foot', label: '하이햇 페달', voice: 2, articulations: [], key: 'KeyV', midi: [44], staffKey: 'd/4', notehead: 'x' },
  ride: { part: 'ride', label: '라이드', voice: 1, articulations: ['bow', 'bell'], key: 'KeyK', midi: [51, 59, 53], staffKey: 'f/5', notehead: 'x' },
  crash: { part: 'crash', label: '크래시', voice: 1, articulations: [], key: 'KeyI', midi: [49, 57], staffKey: 'a/5', notehead: 'x' },
  'tom-high': { part: 'tom-high', label: '하이 탐', voice: 1, articulations: [], key: 'KeyG', midi: [50, 48], staffKey: 'e/5', notehead: 'normal' },
  'tom-mid': { part: 'tom-mid', label: '미드 탐', voice: 1, articulations: [], key: 'KeyH', midi: [47, 45], staffKey: 'd/5', notehead: 'normal' },
  'tom-floor': { part: 'tom-floor', label: '플로어 탐', voice: 1, articulations: [], key: 'KeyL', midi: [43, 41], staffKey: 'a/4', notehead: 'normal' },
};

export const DRUM_PARTS = Object.keys(PARTS) as DrumPart[];

export function isDrumPart(x: unknown): x is DrumPart {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(PARTS, x);
}

/** 도구가 자동으로 붙이는 맥락 태그. 이 밖의 태그는 수동 태그로 보존한다. */
export const AUTO_TAGS = [
  'tie-start',
  'tie-continuation',
  'syncopation',
  'cross-bar',
  'pickup',
  'after-rest',
  'beat-off',
  'compound',
  'accented',
  'backbeat',
  'unison',
] as const;
