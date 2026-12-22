// 점수·콤보·정확도(F1)·별점·파트별 값(3.2 정확도의 정의, 3.2.5 합치기, 4.1).
import type { DrumPart } from '../schema/types.ts';
import type { ExtraResult, NoteResult } from './judge.ts';

/** 귀속(그 음표를 치긴 쳤다): Perfect·Good·early-miss·late-miss. Miss·파트 착오는 아님. */
export function isAttributed(r: NoteResult): boolean {
  return r.grade === 'perfect' || r.grade === 'good' || r.grade === 'early-miss' || r.grade === 'late-miss';
}

export interface Tally {
  perfect: number;
  good: number;
  earlyMiss: number;
  lateMiss: number;
  miss: number;
  wrongPart: number;
  extra: number;
}

export interface ScoreSummary {
  tally: Tally;
  /** 귀속 음표 / 전체 judgeable */
  recall: number;
  /** 귀속 입력 / 전체 입력 */
  precision: number;
  /** F1. 화면의 "정확도", 별점, 9.1 지표가 모두 이 값 */
  accuracy: number;
  /** 등급 품질(별개 축): Perfect / 전체 judgeable */
  perfectRate: number;
  score: number;
  maxCombo: number;
  stars: 0 | 1 | 2 | 3;
  byPart: Partial<Record<DrumPart, { f1: number; perfectRate: number; notes: number }>>;
}

export const POINTS = { perfect: 100, good: 60 } as const;

/** 콤보에 미치는 영향: Perfect 누적 · Good 유지 · 나머지 초기화 */
export function comboKind(n: NoteResult): 'up' | 'keep' | 'reset' {
  return n.grade === 'perfect' ? 'up' : n.grade === 'good' ? 'keep' : 'reset';
}

/** 실시간 콤보 카운터(결정 순서대로 넣는다) */
export class ComboCounter {
  combo = 0;
  max = 0;
  perfect = 0;
  judged = 0;
  /** 음표 판정 하나 */
  pushNote(kind: 'up' | 'keep' | 'reset'): number {
    this.judged++;
    if (kind === 'up') {
      this.combo++;
      this.perfect++;
    } else if (kind === 'reset') this.combo = 0;
    this.max = Math.max(this.max, this.combo);
    return this.combo;
  }

  /** 과잉 입력: 콤보만 끊는다 */
  pushExtra(): number {
    this.combo = 0;
    return 0;
  }
  get perfectRate(): number {
    return this.judged ? this.perfect / this.judged : 0;
  }
}

/** 별점 임계(정확도 기준, 10장 튜닝 항목): ★ 0.7 · ★★ 0.85 · ★★★ 0.95 + Perfect 비율 0.6 */
export const STAR_THRESHOLDS = { one: 0.7, two: 0.85, three: 0.95, threePerfect: 0.6 };

function f1(p: number, r: number): number {
  return p + r === 0 ? 0 : (2 * p * r) / (p + r);
}

export interface ScoreInput {
  notes: NoteResult[];
  extras: ExtraResult[];
  /** 판정에 들어간 입력 수(치지 않는 파트 입력 제외) */
  inputCount: number;
}

export function summarize({ notes, extras, inputCount }: ScoreInput): ScoreSummary {
  const tally: Tally = { perfect: 0, good: 0, earlyMiss: 0, lateMiss: 0, miss: 0, wrongPart: 0, extra: extras.length };
  for (const n of notes) {
    if (n.grade === 'perfect') tally.perfect++;
    else if (n.grade === 'good') tally.good++;
    else if (n.grade === 'early-miss') tally.earlyMiss++;
    else if (n.grade === 'late-miss') tally.lateMiss++;
    else if (n.grade === 'wrong-part') tally.wrongPart++;
    else tally.miss++;
  }
  const attributedNotes = tally.perfect + tally.good + tally.earlyMiss + tally.lateMiss;
  // 파트 착오 입력은 귀속된 입력으로 센다(정밀도 감점 없음) — 대신 그 음표는 재현율에서 빠진다
  const attributedInputs = attributedNotes + tally.wrongPart;
  const recall = notes.length ? attributedNotes / notes.length : 0;
  const precision = inputCount ? Math.min(1, attributedInputs / inputCount) : 0;
  const accuracy = f1(precision, recall);

  // 콤보(4.1): 모든 파트를 시간순으로 이어 하나로. Perfect에서 누적, Good에서 유지(늘리지 않음),
  // Miss·early-miss·late-miss·파트 착오·과잉 입력에서 초기화.
  const events: { at: number; kind: 'up' | 'keep' | 'reset' }[] = [
    ...notes.map((n) => ({ at: n.t + (n.errMs ?? 0), kind: comboKind(n) })),
    ...extras.map((e) => ({ at: e.atMs, kind: 'reset' as const })),
  ].sort((a, b) => a.at - b.at);
  let combo = 0;
  let maxCombo = 0;
  let comboBonus = 0;
  for (const e of events) {
    if (e.kind === 'up') {
      combo++;
      maxCombo = Math.max(maxCombo, combo);
      comboBonus += Math.min(combo, 50) - 1;
    } else if (e.kind === 'reset') combo = 0;
  }
  // 점수는 파트 합계. 과잉 입력 1회당 Good 하나만큼 깎는다.
  const raw = tally.perfect * POINTS.perfect + tally.good * POINTS.good + comboBonus - tally.extra * POINTS.good;
  const score = Math.max(0, Math.round(raw * accuracy));
  const perfectRate = notes.length ? tally.perfect / notes.length : 0;
  const t = STAR_THRESHOLDS;
  const stars: 0 | 1 | 2 | 3 = accuracy >= t.three && perfectRate >= t.threePerfect ? 3 : accuracy >= t.two ? 2 : accuracy >= t.one ? 1 : 0;

  const byPart: ScoreSummary['byPart'] = {};
  const parts = new Set(notes.map((n) => n.part).filter((p): p is DrumPart => !!p));
  for (const part of parts) {
    const pn = notes.filter((n) => n.part === part);
    const pe = extras.filter((e) => e.part === part).length;
    const att = pn.filter(isAttributed).length;
    const wrongInputs = notes.filter((n) => n.grade === 'wrong-part' && n.hitPart === part).length;
    const inputs = att + pe + wrongInputs;
    byPart[part] = {
      f1: f1(inputs ? (att + wrongInputs) / inputs : 0, pn.length ? att / pn.length : 0),
      perfectRate: pn.length ? pn.filter((n) => n.grade === 'perfect').length / pn.length : 0,
      notes: pn.length,
    };
  }
  return { tally, recall, precision, accuracy, perfectRate, score, maxCombo, stars, byPart };
}

export interface AccentScore {
  /** 악센트가 적힌 음표 중 벨로시티와 함께 귀속된 것 */
  checked: number;
  correct: number;
  rate: number;
}

/**
 * 악센트 채점(옵션, 3.2.3·3.2.4): MIDI 벨로시티가 있는 귀속 음표만 본다.
 * 비MIDI 입력은 강약을 낼 수 없으므로 타이밍만 채점하고 여기서 빠진다.
 */
export function accentScore(notes: NoteResult[], toAccent: (part: DrumPart | undefined, velocity: number) => 0 | 1 | 2): AccentScore {
  let checked = 0;
  let correct = 0;
  for (const n of notes) {
    if (n.accent === undefined || n.velocity === null || n.velocity === undefined || !isAttributed(n)) continue;
    checked++;
    if (toAccent(n.part, n.velocity) === n.accent) correct++;
  }
  return { checked, correct, rate: checked ? correct / checked : 0 };
}
