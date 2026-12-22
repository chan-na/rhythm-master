// 표기 가능 음가(I11)와 음가 이름(value), VexFlow duration 코드.
import { PPQ } from './constants.ts';
import type { Tuplet } from './types.ts';

interface BaseValue {
  name: string;
  /** VexFlow duration 코드 */
  code: string;
  /** ppq = 480 기준 tick */
  ticks: number;
}

const BASES: BaseValue[] = [
  { name: 'whole', code: 'w', ticks: 1920 },
  { name: 'half', code: 'h', ticks: 960 },
  { name: 'quarter', code: 'q', ticks: 480 },
  { name: '8th', code: '8', ticks: 240 },
  { name: '16th', code: '16', ticks: 120 },
  { name: '32nd', code: '32', ticks: 60 },
  { name: '64th', code: '64', ticks: 30 },
];

export interface NotatedValue {
  /** value 이름(예: dotted-quarter) */
  name: string;
  base: string;
  code: string;
  dots: 0 | 1 | 2;
  ticks: number;
}

function buildTable(ppq: number): Map<number, NotatedValue> {
  const table = new Map<number, NotatedValue>();
  for (const b of BASES) {
    const t = (b.ticks * ppq) / PPQ;
    if (!Number.isInteger(t)) continue;
    const variants: [0 | 1 | 2, number, string][] = [
      [0, t, b.name],
      [1, t * 1.5, `dotted-${b.name}`],
      [2, t * 1.75, `double-dotted-${b.name}`],
    ];
    for (const [dots, ticks, name] of variants) {
      if (!Number.isInteger(ticks) || table.has(ticks)) continue;
      table.set(ticks, { name, base: b.name, code: b.code, dots, ticks });
    }
  }
  return table;
}

const TABLES = new Map<number, Map<number, NotatedValue>>();

function tableFor(ppq: number): Map<number, NotatedValue> {
  let t = TABLES.get(ppq);
  if (!t) {
    t = buildTable(ppq);
    TABLES.set(ppq, t);
  }
  return t;
}

/** 단일 음표로 그릴 수 있는 길이인가({2^k × ppq} × 점 0~2개). */
export function notatedValue(ticks: number, ppq: number = PPQ): NotatedValue | undefined {
  return tableFor(ppq).get(ticks);
}

/** 잇단음표 멤버가 악보에 적히는 명목 길이(dur × num / den). 정수가 아니면 null. */
export function nominalTicks(dur: number, tuplet: Tuplet): number | null {
  const v = (dur * tuplet.num) / tuplet.den;
  return Number.isInteger(v) ? v : null;
}

const TUPLET_NAMES: Record<string, string> = {
  '3:2': 'triplet',
  '2:3': 'duplet',
  '4:3': 'quadruplet',
  '5:4': 'quintuplet',
  '6:4': 'sextuplet',
  '7:4': 'septuplet',
};

export function tupletName(t: Tuplet): string {
  return TUPLET_NAMES[`${t.num}:${t.den}`] ?? `tuplet-${t.num}-${t.den}`;
}

/** 음가 이름(value)을 dur + tuplet에서 추론한다. 표기 불가면 null. */
export function inferValue(dur: number, tuplet: Tuplet | undefined, ppq: number = PPQ): string | null {
  if (tuplet) {
    const nominal = nominalTicks(dur, tuplet);
    if (nominal === null) return null;
    const v = notatedValue(nominal, ppq);
    return v ? `${tupletName(tuplet)}-${v.name}` : null;
  }
  return notatedValue(dur, ppq)?.name ?? null;
}

/** VexFlow duration 코드(예: "8", "qd", "16r"). 표기 불가면 null. */
export function vexDuration(dur: number, tuplet: Tuplet | undefined, rest: boolean, ppq: number = PPQ): string | null {
  const ticks = tuplet ? nominalTicks(dur, tuplet) : dur;
  if (ticks === null) return null;
  const v = notatedValue(ticks, ppq);
  if (!v) return null;
  return v.code + 'd'.repeat(v.dots) + (rest ? 'r' : '');
}
