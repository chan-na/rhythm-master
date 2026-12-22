// 패턴에서 파생되는 값(6장): 박자, 마디 길이, 성부·열, judgeable 목록, 앵커 목록, tick → ms.
import { BEAT_UNIT_TICKS, PARTS, PPQ, isDrumPart } from './constants.ts';
import type { DrumPart, Note, Pattern, PatternMode, Voice } from './types.ts';

export interface TimeSig {
  numerator: number;
  denominator: number;
}

export function parseTimeSignature(ts: string): TimeSig | null {
  const m = /^(\d+)\/(\d+)$/.exec(ts ?? '');
  if (!m) return null;
  const numerator = Number(m[1]);
  const denominator = Number(m[2]);
  if (numerator < 1 || ![1, 2, 4, 8, 16].includes(denominator)) return null;
  return { numerator, denominator };
}

/** 복합 박자(6/8, 9/8, 12/8 …) 여부 */
export function isCompound(sig: TimeSig): boolean {
  return sig.denominator === 8 && sig.numerator % 3 === 0 && sig.numerator > 3;
}

export interface Meter {
  sig: TimeSig;
  ppq: number;
  /** barTicks = numerator × (4 / denominator) × ppq */
  barTicks: number;
  beatUnitTicks: number;
  pickupTicks: number;
  /** totalTicks = bars × barTicks − pickupTicks */
  totalTicks: number;
  /** 마디 안에서 박(그룹)이 시작하는 위치(마디 머리 기준 tick). 첫 값은 0. */
  beatStarts: number[];
  /** 카운트인 박 수(=beatStarts.length) */
  countInBeats: number;
}

/** 패턴의 박자 정보를 계산한다. 박자표가 잘못됐으면 null. */
export function meterOf(p: Pattern): Meter | null {
  const sig = parseTimeSignature(p.timeSignature);
  if (!sig) return null;
  const ppq = p.ppq ?? PPQ;
  const barTicks = (sig.numerator * 4 * ppq) / sig.denominator;
  const beatUnitTicks = (BEAT_UNIT_TICKS[p.beatUnit ?? 'quarter'] * ppq) / PPQ;
  const pickupTicks = p.pickupTicks ?? 0;
  const totalTicks = p.bars * barTicks - pickupTicks;
  const beatStarts: number[] = [];
  if (p.beatGroups && p.beatGroups.length > 0) {
    let pos = 0;
    for (const g of p.beatGroups) {
      beatStarts.push(pos);
      pos += g * beatUnitTicks;
    }
  } else if (beatUnitTicks > 0) {
    for (let pos = 0; pos < barTicks; pos += beatUnitTicks) beatStarts.push(pos);
  }
  return { sig, ppq, barTicks, beatUnitTicks, pickupTicks, totalTicks, beatStarts, countInBeats: beatStarts.length };
}

/** 마디 머리 기준 위치(여린내기도 실제 박 위치로 계산된다: 첫 음 tick = pickupTicks). */
export function posInBar(tick: number, m: Meter): number {
  return ((tick % m.barTicks) + m.barTicks) % m.barTicks;
}

/** 위치가 박(그룹) 경계인가 */
export function isBeatStart(pos: number, m: Meter): boolean {
  return m.beatStarts.includes(pos);
}

/** 위치 pos(마디 머리 기준)가 속한 박의 [시작, 끝) */
export function beatSpanAt(pos: number, m: Meter): [number, number] {
  let start = 0;
  let end = m.barTicks;
  for (let i = 0; i < m.beatStarts.length; i++) {
    if (m.beatStarts[i] <= pos) {
      start = m.beatStarts[i];
      end = i + 1 < m.beatStarts.length ? m.beatStarts[i + 1] : m.barTicks;
    }
  }
  return [start, end];
}

export function modeOf(p: Pattern): PatternMode {
  return p.notes.some((n) => !n.rest && n.part !== undefined) ? 'parts' : 'single';
}

/** 음표의 성부. 명시값이 있으면 그것, 없으면 part에서 파생(킥·하이햇 페달 = 2, 나머지 = 1). */
export function voiceOf(n: Note): Voice {
  if (n.voice === 1 || n.voice === 2) return n.voice;
  if (isDrumPart(n.part)) return PARTS[n.part].voice;
  return 1;
}

export interface IndexedNote {
  /** patterns.notes 안의 원래 인덱스 */
  index: number;
  note: Note;
}

/** 한 성부 안에서 같은 tick에 묶인 음표들(드럼에서는 코드, 단일 성부에서는 항상 1개). */
export interface Column {
  tick: number;
  dur: number;
  members: IndexedNote[];
}

/**
 * 성부별 열 목록. 파트 모드에서는 같은 성부·같은 tick의 음표를 한 열로 묶고,
 * 단일 성부 모드에서는 음표 하나가 열 하나다(겹치면 연속성 검사에서 걸린다).
 * 열은 tick 순으로 정렬한다(입력 순서가 같으면 원래 순서를 유지).
 */
export function columnsByVoice(p: Pattern): Map<Voice, Column[]> {
  const mode = modeOf(p);
  const byVoice = new Map<Voice, IndexedNote[]>();
  p.notes.forEach((note, index) => {
    const v = mode === 'parts' ? voiceOf(note) : 1;
    if (!byVoice.has(v)) byVoice.set(v, []);
    byVoice.get(v)!.push({ index, note });
  });
  const out = new Map<Voice, Column[]>();
  for (const v of [...byVoice.keys()].sort()) {
    const list = byVoice.get(v)!.slice().sort((a, b) => a.note.tick - b.note.tick || a.index - b.index);
    const cols: Column[] = [];
    for (const item of list) {
      const last = cols[cols.length - 1];
      if (mode === 'parts' && last && last.tick === item.note.tick) {
        last.members.push(item);
      } else {
        cols.push({ tick: item.note.tick, dur: item.note.dur, members: [item] });
      }
    }
    out.set(v, cols);
  }
  return out;
}

/** 음표가 tie 연속음인지 표시한 집합(원래 인덱스). 같은 성부·같은 파트의 다음 열 음표가 연속음이다. */
export function tieContinuations(p: Pattern): Set<number> {
  const cont = new Set<number>();
  for (const cols of columnsByVoice(p).values()) {
    for (let c = 0; c < cols.length - 1; c++) {
      for (const m of cols[c].members) {
        if (!m.note.tie || m.note.rest) continue;
        const next = cols[c + 1].members.find((x) => x.note.part === m.note.part && !x.note.rest);
        if (next) cont.add(next.index);
      }
    }
  }
  return cont;
}

/** 이음줄 묶음의 첫 음표에서 시작해 묶음 전체의 소리 길이 끝(tick)을 구한다. */
export function tieChainEnd(p: Pattern, index: number): number {
  const cols = columnsByVoice(p);
  const n = p.notes[index];
  const v = modeOf(p) === 'parts' ? voiceOf(n) : 1;
  const list = cols.get(v) ?? [];
  let c = list.findIndex((col) => col.members.some((m) => m.index === index));
  let cur = n;
  let end = n.tick + n.dur;
  while (cur.tie && c >= 0 && c + 1 < list.length) {
    const next = list[c + 1].members.find((x) => x.note.part === cur.part && !x.note.rest);
    if (!next) break;
    cur = next.note;
    end = cur.tick + cur.dur;
    c++;
  }
  return end;
}

export interface JudgeableNote {
  index: number;
  tick: number;
  part?: DrumPart;
  value?: string;
  tags: string[];
  accent?: 0 | 1 | 2;
}

/**
 * judgeable = 쉼표가 아니고 이음줄 묶음의 첫 음표(3.2).
 * 단일 성부 모드는 'all' 키 하나, 파트 모드는 파트별 목록.
 */
export function judgeableNotes(p: Pattern): Map<DrumPart | 'all', JudgeableNote[]> {
  const cont = tieContinuations(p);
  const mode = modeOf(p);
  const out = new Map<DrumPart | 'all', JudgeableNote[]>();
  p.notes.forEach((note, index) => {
    if (note.rest || cont.has(index)) return;
    const key: DrumPart | 'all' = mode === 'parts' && note.part ? note.part : 'all';
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push({ index, tick: note.tick, part: note.part, value: note.value, tags: note.tags ?? [], accent: note.accent });
  });
  for (const list of out.values()) list.sort((a, b) => a.tick - b.tick);
  return out;
}

export interface Anchor {
  tick: number;
  kind: 'column' | 'barline';
}

/**
 * 커서 궤적용 앵커 목록(3.1). 모든 렌더 요소(쉼표·tie 연속음 포함)의 tick 열 합집합 + 마디선.
 * judgeable 목록과는 별개다. x 좌표는 렌더(구현 순서 5)에서 채운다.
 */
export function anchorTicks(p: Pattern): Anchor[] {
  const m = meterOf(p);
  const ticks = new Set<number>();
  for (const n of p.notes) ticks.add(n.tick);
  const out: Anchor[] = [...ticks].map((tick) => ({ tick, kind: 'column' as const }));
  if (m) {
    for (let b = 1; b <= p.bars; b++) out.push({ tick: b * m.barTicks, kind: 'barline' });
  }
  return out.sort((a, b) => a.tick - b.tick || (a.kind === 'barline' ? -1 : 1));
}

/**
 * tick → ms (결정 5, 5-b). 0 ms = 첫 마디(여린내기 마디 포함)의 머리.
 * 스윙은 swingUnit 쌍의 첫 음은 제자리, 뒷 음만 swingRatio로 밀린다. 쌍 경계는 움직이지 않는다.
 * 쌍 안은 구간 선형 매핑이라 16분 같은 잘게 나뉜 위치도 단조롭게 옮겨진다.
 */
export function tickToMs(p: Pattern, tick: number, bpm: number = p.recommendedBpm): number {
  const ppq = p.ppq ?? PPQ;
  const beatUnitTicks = (BEAT_UNIT_TICKS[p.beatUnit ?? 'quarter'] * ppq) / PPQ;
  return (swingTick(p, tick) * 60000) / (bpm * beatUnitTicks);
}

/** 스윙 매핑을 거친 (소수) tick. straight면 그대로. */
export function swingTick(p: Pattern, tick: number): number {
  const feel = p.feel;
  if (!feel || feel.type !== 'swing') return tick;
  const ratio = feel.swingRatio ?? 2 / 3;
  const ppq = p.ppq ?? PPQ;
  const pair = feel.swingUnit === '16th' ? ppq / 2 : ppq;
  const half = pair / 2;
  const base = Math.floor(tick / pair) * pair;
  const off = tick - base;
  const swungMid = ratio * pair;
  if (off <= half) return base + (off / half) * swungMid;
  return base + swungMid + ((off - half) / half) * (pair - swungMid);
}
