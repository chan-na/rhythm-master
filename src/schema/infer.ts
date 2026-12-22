// value·tags 자동 추론(4.2, 6.5). 수동 태그(AUTO_TAGS 밖)는 보존한다.
import { AUTO_TAGS, PPQ } from './constants.ts';
import {
  beatSpanAt,
  columnsByVoice,
  isBeatStart,
  isCompound,
  meterOf,
  modeOf,
  posInBar,
  tieChainEnd,
  tieContinuations,
} from './derive.ts';
import { inferValue } from './notation.ts';
import type { Note, Pattern } from './types.ts';

const AUTO = new Set<string>(AUTO_TAGS);
const TAG_ORDER = new Map<string, number>(AUTO_TAGS.map((t, i) => [t, i]));

/**
 * 한 패턴의 음표마다 추론한 태그 목록(원래 인덱스 순).
 *
 * - tie-start / tie-continuation: 이음줄 묶음의 첫 음 / 나머지
 * - cross-bar: 이음줄 묶음이 마디선을 넘음
 * - syncopation: 박 머리가 아닌 곳에서 시작해 다음 박 머리를 넘어 울리는 음(잇단음표 제외)
 * - beat-off: 박 머리가 아닌 8분 자리(엇박)에서 시작(당김음이 아닐 때, 잇단음표 제외)
 * - pickup: 여린내기 마디의 음
 * - after-rest: 단일 성부 모드에서 쉼표 바로 뒤의 음(파트 모드의 쉼표는 성부를 채우는 자리일 뿐이라 붙이지 않는다)
 * - compound: 복합 박자(6/8·12/8 등)의 음
 * - accented: accent 2
 * - unison: 같은 tick에 다른 파트가 함께 침
 * - backbeat: 짝수 박(2·4박) 스네어(마디 박 수가 짝수일 때)
 */
export function inferTags(p: Pattern): string[][] {
  const m = meterOf(p);
  const out: string[][] = p.notes.map(() => []);
  if (!m) return out;
  const ppq = p.ppq ?? PPQ;
  const mode = modeOf(p);
  const cont = tieContinuations(p);
  const eighth = ppq / 2;
  const compound = isCompound(m.sig);

  // 같은 tick에 울리는 judgeable 음의 파트 목록
  const partsAt = new Map<number, Set<string>>();
  p.notes.forEach((n, i) => {
    if (n.rest || cont.has(i) || !n.part) return;
    if (!partsAt.has(n.tick)) partsAt.set(n.tick, new Set());
    partsAt.get(n.tick)!.add(n.part);
  });

  // 단일 성부 모드: 쉼표 바로 뒤
  const afterRest = new Set<number>();
  if (mode === 'single') {
    for (const list of columnsByVoice(p).values()) {
      for (let c = 1; c < list.length; c++) {
        if (list[c - 1].members[0].note.rest) afterRest.add(list[c].members[0].index);
      }
    }
  }

  p.notes.forEach((n, i) => {
    if (n.rest) return;
    const tags = out[i];
    if (cont.has(i)) {
      tags.push('tie-continuation');
      return;
    }
    const pos = posInBar(n.tick, m);
    const onBeat = isBeatStart(pos, m);
    const end = tieChainEnd(p, i);
    if (n.tie) tags.push('tie-start');

    let syncopated = false;
    if (!n.tuplet && !onBeat) {
      const [, spanEnd] = beatSpanAt(pos, m);
      const barStart = n.tick - pos;
      syncopated = end > barStart + spanEnd;
    }
    if (syncopated) tags.push('syncopation');

    const startBar = Math.floor(n.tick / m.barTicks);
    const endBar = Math.floor((end - 1) / m.barTicks);
    if (endBar > startBar) tags.push('cross-bar');

    if (m.pickupTicks > 0 && n.tick < m.barTicks) tags.push('pickup');
    if (afterRest.has(i)) tags.push('after-rest');
    if (!n.tuplet && !onBeat && !syncopated && pos % eighth === 0) tags.push('beat-off');
    if (compound) tags.push('compound');
    if (n.accent === 2) tags.push('accented');
    if (n.part && (partsAt.get(n.tick)?.size ?? 0) > 1) tags.push('unison');
    if (n.part === 'snare' && m.beatStarts.length % 2 === 0) {
      const beatIndex = m.beatStarts.indexOf(pos);
      if (beatIndex >= 0 && beatIndex % 2 === 1) tags.push('backbeat');
    }
  });

  // 표기 순서를 일정하게: 자동 태그 목록 순서
  for (const tags of out) tags.sort((a, b) => (TAG_ORDER.get(a) ?? 99) - (TAG_ORDER.get(b) ?? 99));
  return out;
}

export interface AnnotateOptions {
  /** 이미 적힌 value를 덮어쓸지(기본 false: 비어 있을 때만 채움) */
  overwriteValue?: boolean;
}

/**
 * value와 tags를 채운 새 패턴을 돌려준다.
 * tags = 추론한 자동 태그 + 원래 있던 수동 태그(자동 태그 목록 밖의 것).
 */
export function annotatePattern(p: Pattern, opts: AnnotateOptions = {}): Pattern {
  const ppq = p.ppq ?? PPQ;
  const tagList = inferTags(p);
  const notes: Note[] = p.notes.map((n, i) => {
    const inferred = inferValue(n.dur, n.tuplet, ppq) ?? undefined;
    const value = opts.overwriteValue || n.value === undefined ? inferred : n.value;
    const manual = (n.tags ?? []).filter((t) => !AUTO.has(t));
    const tags = [...tagList[i], ...manual.filter((t) => !tagList[i].includes(t))];
    return { ...n, value, tags };
  });
  return { ...p, notes };
}
