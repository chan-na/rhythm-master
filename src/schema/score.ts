// JSON 패턴 → 악보 데이터(8장 "JSON → VexFlow 변환 유틸"의 데이터 부분).
// VexFlow 객체는 만들지 않는다. 렌더(구현 순서 5)는 이 결과로 StaveNote·Tuplet·Beam·Tie를 만들고
// 음표머리 중심 x를 뽑아 anchors에 채운다. 앵커 목록과 judgeable 목록은 따로 돌려준다.
import { PARTS, PPQ } from './constants.ts';
import {
  type Anchor,
  type JudgeableNote,
  type Meter,
  anchorTicks,
  beatSpanAt,
  columnsByVoice,
  judgeableNotes,
  meterOf,
  modeOf,
  posInBar,
} from './derive.ts';
import { nominalTicks, notatedValue } from './notation.ts';
import type { DrumPart, Pattern, PatternMode, Voice } from './types.ts';

/** 단일 성부 모드에서 쓰는 한 줄 리듬 보표 위치 */
export const SINGLE_LINE_KEY = 'b/4';

export interface ScoreHead {
  /** VexFlow key(예: "g/5/x2") */
  key: string;
  part?: DrumPart;
  articulation?: string;
  /** 고스트 노트(accent 0): 이 머리만 괄호로 감싼다 */
  ghost?: boolean;
  noteIndex: number;
}

export interface ScoreEntry {
  tick: number;
  /** 마디 번호(0부터, 여린내기 마디 포함) */
  bar: number;
  /** VexFlow duration 코드(점 포함, 쉼표면 끝에 r) */
  duration: string;
  dots: 0 | 1 | 2;
  rest: boolean;
  heads: ScoreHead[];
  /** 악센트: 0 고스트(괄호), 2 강세(>) */
  accent?: 0 | 1 | 2;
  sticking?: 'R' | 'L';
}

export interface ScoreTuplet {
  id: string;
  num: number;
  den: number;
  entries: number[];
}

export interface ScoreTie {
  from: number;
  to: number;
  /** 이어지는 음표머리의 heads 인덱스 쌍 [from, to] */
  heads: [number, number][];
}

export interface ScoreVoice {
  voice: Voice;
  /** 1 = 기둥 위, 2 = 기둥 아래 */
  stem: 'up' | 'down';
  entries: ScoreEntry[];
  tuplets: ScoreTuplet[];
  beams: number[][];
  ties: ScoreTie[];
}

export interface Score {
  mode: PatternMode;
  clef: 'percussion';
  timeSignature: string;
  bars: number;
  meter: Meter;
  voices: ScoreVoice[];
  /** 커서 궤적: 모든 렌더 요소의 tick 열 + 마디선(쉼표·tie 연속음 포함) */
  anchors: Anchor[];
  /** 판정 대상: 단일 성부는 'all', 파트 모드는 파트별 */
  judgeable: Map<DrumPart | 'all', JudgeableNote[]>;
}

function headKey(part: DrumPart | undefined, articulation: string | undefined): string {
  if (!part) return SINGLE_LINE_KEY;
  const info = PARTS[part];
  if (part === 'ride' && articulation === 'bell') return `${info.staffKey}/d2`;
  if (part === 'snare' && articulation === 'cross-stick') return `${info.staffKey}/x3`; // 동그라미 친 ×
  return info.notehead === 'x' ? `${info.staffKey}/x2` : info.staffKey;
}

/** 검증을 통과한 패턴을 악보 데이터로 바꾼다. 검증 전 패턴은 결과를 보장하지 않는다. */
export function buildScore(p: Pattern): Score {
  const meter = meterOf(p);
  if (!meter) throw new Error(`박자표 "${p.timeSignature}"를 읽을 수 없어요.`);
  const ppq = p.ppq ?? PPQ;
  const mode = modeOf(p);
  const voices: ScoreVoice[] = [];

  for (const [voice, cols] of columnsByVoice(p)) {
    const entries: ScoreEntry[] = [];
    const tuplets: ScoreTuplet[] = [];
    const ties: ScoreTie[] = [];
    cols.forEach((col) => {
      const first = col.members[0].note;
      const rest = !!first.rest;
      const ticks = first.tuplet ? nominalTicks(col.dur, first.tuplet) : col.dur;
      const v = ticks === null ? undefined : notatedValue(ticks, ppq);
      if (!v) throw new Error(`tick ${col.tick}의 길이 ${col.dur}는 그릴 수 없어요.`);
      const heads: ScoreHead[] = rest
        ? [{ key: mode === 'parts' ? (voice === 2 ? 'f/4' : 'c/5') : SINGLE_LINE_KEY, noteIndex: col.members[0].index }]
        : col.members.map((x) => ({
            key: headKey(x.note.part, x.note.articulation),
            part: x.note.part,
            articulation: x.note.articulation,
            ...(x.note.accent === 0 ? { ghost: true } : {}),
            noteIndex: x.index,
          }));
      // 화음 안의 악센트·스티킹은 가장 센 값 / 첫 값을 쓴다
      const accents = col.members.map((x) => x.note.accent).filter((a): a is 0 | 1 | 2 => a !== undefined);
      const entry: ScoreEntry = {
        tick: col.tick,
        bar: Math.floor(col.tick / meter.barTicks),
        duration: v.code + 'd'.repeat(v.dots) + (rest ? 'r' : ''),
        dots: v.dots,
        rest,
        heads,
      };
      if (accents.length) entry.accent = Math.max(...accents) as 0 | 1 | 2;
      const sticking = col.members.find((x) => x.note.sticking)?.note.sticking;
      if (sticking) entry.sticking = sticking;
      entries.push(entry);

      if (first.tuplet) {
        const last = tuplets[tuplets.length - 1];
        if (last && last.id === first.tuplet.id && last.entries[last.entries.length - 1] === entries.length - 2) {
          last.entries.push(entries.length - 1);
        } else {
          tuplets.push({ id: first.tuplet.id, num: first.tuplet.num, den: first.tuplet.den, entries: [entries.length - 1] });
        }
      }
    });

    // 이음줄: 같은 파트끼리 다음 열로
    cols.forEach((col, c) => {
      if (c + 1 >= cols.length) return;
      const pairs: [number, number][] = [];
      col.members.forEach((x, h) => {
        if (!x.note.tie || x.note.rest) return;
        const to = cols[c + 1].members.findIndex((y) => !y.note.rest && y.note.part === x.note.part);
        if (to >= 0) pairs.push([h, to]);
      });
      if (pairs.length) ties.push({ from: c, to: c + 1, heads: pairs });
    });

    // 빔: 4분음표보다 짧은 음표를 박(그룹) 안에서 묶는다. 쉼표에서 끊는다.
    const beams: number[][] = [];
    let current: number[] = [];
    let currentSpan = '';
    const flush = () => {
      if (current.length >= 2) beams.push(current);
      current = [];
      currentSpan = '';
    };
    cols.forEach((col, c) => {
      const first = col.members[0].note;
      const ticks = first.tuplet ? nominalTicks(col.dur, first.tuplet) ?? ppq : col.dur;
      if (first.rest || ticks >= ppq) {
        flush();
        return;
      }
      const pos = posInBar(col.tick, meter);
      const [s] = beatSpanAt(pos, meter);
      const span = `${Math.floor(col.tick / meter.barTicks)}:${s}:${first.tuplet?.id ?? ''}`;
      if (span !== currentSpan) flush();
      current.push(c);
      currentSpan = span;
    });
    flush();

    voices.push({ voice, stem: voice === 2 ? 'down' : 'up', entries, tuplets, beams, ties });
  }

  return {
    mode,
    clef: 'percussion',
    timeSignature: p.timeSignature,
    bars: p.bars,
    meter,
    voices,
    anchors: anchorTicks(p),
    judgeable: judgeableNotes(p),
  };
}
