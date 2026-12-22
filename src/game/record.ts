// 시도 기록(4.2 계측). 저장은 구현 순서 7(IndexedDB)에서 붙인다. 여기서는 기록 모양을 만든다.
import { alignedErrors, detectDrift, median } from '../judge/diagnose.ts';
import type { Judge } from '../judge/judge.ts';
import { type ScoreSummary, summarize } from '../judge/score.ts';
import type { PresetName } from '../judge/windows.ts';
import type { InputDevice } from '../input/types.ts';
import type { DrumPart } from '../schema/types.ts';

export interface AttemptRecord {
  patternId: string;
  track: 'practice' | 'sight';
  mode: 'single' | 'parts';
  playParts: DrumPart[];
  inputDevice: InputDevice | null;
  kitProfile?: string;
  calibrated: boolean;
  bpm: number;
  preset: PresetName;
  ts: number;
  hintsUsed: number;
  /** 모든 파트를 친 시도인가(부분 연습이 아님) — 진도·별점은 이때만 */
  fullParts: boolean;
  result: { perfect: number; good: number; earlyMiss: number; lateMiss: number; miss: number; wrongPart: number; extra: number; stars: number; accuracy: number; perfectRate: number; score: number; maxCombo: number };
  byPart: Partial<Record<DrumPart, { f1: number; perfectRate: number }>>;
  notes: { tick: number; part?: DrumPart; value?: string; tags: string[]; grade: string; errMs: number | null; hitPart?: DrumPart; hitArticulation?: string }[];
  extras: { atMs: number; part?: DrumPart; nearestTick: number | null; errMs: number | null }[];
  offPartHits: number;
  offsetMedianMs: number | null;
  offsetByPartMs: Partial<Record<DrumPart, number>>;
  aligned: { errMs: (number | null)[] };
  drift: { recalibrate: boolean; direction: 'late' | 'early' | null; partHabit: DrumPart[] };
}

export interface RecordContext {
  patternId: string;
  track: 'practice' | 'sight';
  playParts: DrumPart[];
  allParts: DrumPart[];
  inputDevice: InputDevice | null;
  kitProfile?: string;
  calibrated: boolean;
  bpm: number;
  preset: PresetName;
  hintsUsed: number;
}

export function buildRecord(judge: Judge, ctx: RecordContext, now = Date.now()): { record: AttemptRecord; summary: ScoreSummary } {
  const notes = judge.notes();
  const extras = judge.extraResults();
  const summary = summarize({ notes, extras, inputCount: judge.inputCount });
  const errs = notes.filter((n) => n.errMs !== null && n.grade !== 'wrong-part').map((n) => n.errMs as number);
  const byPartErr: Partial<Record<DrumPart, number>> = {};
  for (const [k, list] of judge.errorsByPart()) if (k !== 'all' && list.length) byPartErr[k] = median(list);
  const aligned = alignedErrors(judge.windows, judge.inputList(), notes);
  const drift = detectDrift(judge.errorsByPart(), notes, { calibrated: ctx.calibrated });
  const fullParts = judge.mode === 'single' || ctx.playParts.length === 0 || ctx.allParts.every((p) => ctx.playParts.includes(p));
  const t = summary.tally;
  const record: AttemptRecord = {
    patternId: ctx.patternId,
    track: ctx.track,
    mode: judge.mode,
    playParts: judge.mode === 'parts' ? (ctx.playParts.length ? ctx.playParts : ctx.allParts) : [],
    inputDevice: ctx.inputDevice,
    kitProfile: ctx.kitProfile,
    calibrated: ctx.calibrated,
    bpm: ctx.bpm,
    preset: ctx.preset,
    ts: now,
    hintsUsed: ctx.hintsUsed,
    fullParts,
    result: {
      perfect: t.perfect,
      good: t.good,
      earlyMiss: t.earlyMiss,
      lateMiss: t.lateMiss,
      miss: t.miss,
      wrongPart: t.wrongPart,
      extra: t.extra,
      stars: fullParts ? summary.stars : 0,
      accuracy: summary.accuracy,
      perfectRate: summary.perfectRate,
      score: summary.score,
      maxCombo: summary.maxCombo,
    },
    byPart: Object.fromEntries(Object.entries(summary.byPart).map(([k, v]) => [k, { f1: v!.f1, perfectRate: v!.perfectRate }])),
    notes: notes.map((n) => ({ tick: n.tick, part: n.part, value: n.value, tags: n.tags, grade: n.grade, errMs: n.errMs, hitPart: n.hitPart, hitArticulation: n.hitArticulation })),
    extras: extras.map((e) => ({ atMs: e.atMs, part: e.part, nearestTick: e.nearestTick, errMs: e.errMs })),
    offPartHits: judge.offPartHits,
    offsetMedianMs: errs.length ? median(errs) : null,
    offsetByPartMs: byPartErr,
    aligned: { errMs: notes.map((n) => aligned.get(n.index) ?? null) },
    drift: { recalibrate: drift.recalibrate, direction: drift.direction, partHabit: drift.partHabit },
  };
  return { record, summary };
}
