// 무한 랜덤 연습(5.2, 구현 순서 10) — 박자 연습용 생성기.
// "합만 맞춘 랜덤"은 읽을 수 없는 악보를 만들기 때문에, 박 단위 음형 사전(rhythmic cell dictionary)에서
// 음형을 뽑아 조립한다. 생성물은 큐레이션 패턴과 같은 검증기(I1~I19)와 악보 변환을 통과해야만 내놓는다.
import { rhythm } from '../content/author.ts';
import { annotatePattern } from '../schema/infer.ts';
import { buildScore } from '../schema/score.ts';
import type { BeatUnit, Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';

/** 결정적 의사난수(mulberry32). 같은 시드면 같은 패턴이 나온다(기록 → 패턴 복원). */
export function rng(seed: number): () => number {
  // 이웃한 시드가 비슷한 첫 값을 내지 않도록 섞는다
  let a = Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b) >>> 0;
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Cell {
  /** 리듬 표기(author.ts) */
  tokens: string;
  /** 차지하는 박 수 */
  beats: number;
  /** 처음 나오는 박자 연습 단계 */
  stage: number;
  /** 쉼표로 시작하는가 */
  restLead?: boolean;
  /** 쉼표를 담고 있는가 */
  rest?: boolean;
  /** 이 마디 안 시작 박(0부터)으로 허용되는 위치. 비면 어디든 */
  at?: number[];
}

/**
 * 4분음표 박(4/4·3/4·2/4)의 음형 사전. I12(b) 허용 시작 위치 표(placement.ts)와 맞물린다:
 * 여러 박짜리 음형의 `at`이 곧 배치 계층이다.
 */
export const QUARTER_CELLS: Cell[] = [
  { tokens: '4', beats: 1, stage: 1 },
  { tokens: '2', beats: 2, stage: 1, at: [0, 1, 2] },
  { tokens: '2.', beats: 3, stage: 1, at: [0] },
  { tokens: '1', beats: 4, stage: 1, at: [0] },
  { tokens: '8 8', beats: 1, stage: 2 },
  { tokens: 'r4', beats: 1, stage: 4, restLead: true, rest: true },
  { tokens: '8 r8', beats: 1, stage: 4, rest: true },
  { tokens: 'r8 8', beats: 1, stage: 4, restLead: true, rest: true },
  { tokens: 'r2', beats: 2, stage: 4, restLead: true, rest: true, at: [0, 2] },
  { tokens: '4. 8', beats: 2, stage: 5 },
  { tokens: '[8 8 8]', beats: 1, stage: 7 },
  { tokens: '[4 8]', beats: 1, stage: 7 },
  { tokens: '[8 r8 8]', beats: 1, stage: 7, rest: true },
  { tokens: '16 16 16 16', beats: 1, stage: 8 },
  { tokens: '8 16 16', beats: 1, stage: 8 },
  { tokens: '16 16 8', beats: 1, stage: 8 },
  { tokens: '8. 16', beats: 1, stage: 8 },
  { tokens: '8 4 8', beats: 2, stage: 9 },
  { tokens: '8 4.', beats: 2, stage: 9 },
  { tokens: '16 8 16', beats: 1, stage: 9 },
];

/** 점4분음표 박(6/8·12/8)의 음형 사전 */
export const COMPOUND_CELLS: Cell[] = [
  { tokens: '4.', beats: 1, stage: 12 },
  { tokens: '8 8 8', beats: 1, stage: 12 },
  { tokens: '4 8', beats: 1, stage: 12 },
  { tokens: '8 4', beats: 1, stage: 12 },
  { tokens: '8 8 r8', beats: 1, stage: 12, rest: true },
  { tokens: 'r8 8 8', beats: 1, stage: 12, restLead: true, rest: true },
  { tokens: '2.', beats: 2, stage: 12, at: [0] },
];

export interface MeterGenSpec {
  stage: number;
  timeSignature: string;
  beatUnit?: BeatUnit;
  beatsPerBar: number;
  bars: number;
  pickupTicks: number;
  /** 여린내기 음형(리듬 표기) */
  pickup?: string;
  cells: Cell[];
  /** 이 단계에서 새로 나온 음형(비중을 높인다) */
  fresh: (c: Cell) => boolean;
  /** 이음줄을 넣을 확률(박 사이) */
  tieChance: number;
  recommendedBpm: number;
  tempos: number[];
}

export const MAX_METER_STAGE = 12;

/** 단계 → 생성 규칙. 단계까지 나온 음형만 쓴다(5.2 "그 단계까지의 음표값만"). */
export function specFor(stage: number, r: () => number): MeterGenSpec {
  const base = { stage, bars: 2, pickupTicks: 0, tieChance: stage >= 6 ? 0.18 : 0, recommendedBpm: 70, tempos: [60, 70, 80, 100] };
  if (stage === 12) {
    return { ...base, timeSignature: '6/8', beatUnit: 'dotted-quarter', beatsPerBar: 2, cells: COMPOUND_CELLS, fresh: () => true, tieChance: 0, recommendedBpm: 50, tempos: [40, 50, 60] };
  }
  if (stage === 11) {
    const cells = QUARTER_CELLS.filter((c) => c.stage <= 6 && c.tokens !== '1');
    return { ...base, timeSignature: '3/4', beatsPerBar: 3, cells, fresh: () => true, recommendedBpm: 80, tempos: [60, 80, 100] };
  }
  const cells = QUARTER_CELLS.filter((c) => c.stage <= Math.min(stage, 9));
  if (stage === 10) {
    const options: [number, string][] = [
      [1440, '4'],
      [1440, '8 8'],
      [1680, '8'],
      [960, '4 4'],
      [960, '8 8 4'],
    ];
    const [pickupTicks, pickup] = options[Math.floor(r() * options.length)];
    return { ...base, timeSignature: '4/4', beatsPerBar: 4, bars: 3, pickupTicks, pickup, cells: cells.filter((c) => c.stage <= 6), fresh: () => false, tieChance: 0.1 };
  }
  const slow = stage === 7 || stage === 8;
  return {
    ...base,
    timeSignature: '4/4',
    beatsPerBar: 4,
    cells,
    fresh: (c) => c.stage === stage || (stage === 3 && c.stage <= 2) || (stage === 6 && c.stage <= 2),
    ...(slow ? { recommendedBpm: 60, tempos: [50, 60, 70, 80] } : {}),
  };
}

function pick<T>(r: () => number, items: T[], weight: (t: T) => number): T {
  const total = items.reduce((a, t) => a + weight(t), 0);
  let x = r() * total;
  for (const t of items) {
    x -= weight(t);
    if (x <= 0) return t;
  }
  return items[items.length - 1];
}

/** 한 마디를 음형으로 채운다 */
function fillBar(spec: MeterGenSpec, r: () => number, first: boolean): Cell[] {
  for (let attempt = 0; attempt < 20; attempt++) {
    const out: Cell[] = [];
    let beat = 0;
    let rests = 0;
    while (beat < spec.beatsPerBar) {
      const left = spec.beatsPerBar - beat;
      const cands = spec.cells.filter(
        (c) =>
          c.beats <= left &&
          (!c.at || c.at.includes(beat)) &&
          !(c.beats === spec.beatsPerBar && spec.beatsPerBar > 1 && !(spec.stage <= 2)) && // 한 마디짜리 음은 앞 단계에서만
          !(first && beat === 0 && c.restLead) && // 첫 박은 소리로 시작(카운트인 뒤 바로 칠 수 있게)
          !(c.rest && rests >= 1), // 쉼표 음형은 마디에 하나까지
      );
      if (cands.length === 0) break;
      const c = pick(r, cands, (x) => (spec.fresh(x) ? 3 : 1) * (x.beats > 1 ? 0.6 : 1));
      out.push(c);
      if (c.rest) rests++;
      beat += c.beats;
    }
    if (beat === spec.beatsPerBar) return out;
  }
  return Array.from({ length: spec.beatsPerBar }, () => spec.cells[0]);
}

/** 음형 조립 → 리듬 표기. 같은 마디를 그대로 되풀이하지 않는다(초견 연습이 외우기가 되지 않게). */
export function composeRhythm(spec: MeterGenSpec, r: () => number): string {
  const bars: Cell[][] = [];
  const fullBars = spec.pickupTicks ? spec.bars - 1 : spec.bars;
  for (let b = 0; b < fullBars; b++) {
    let bar = fillBar(spec, r, b === 0 && !spec.pickupTicks);
    for (let k = 0; k < 4 && b > 0 && bar.map((c) => c.tokens).join() === bars[b - 1].map((c) => c.tokens).join(); k++) bar = fillBar(spec, r, false);
    bars.push(bar);
  }
  // 단계의 새 음형이 하나도 없으면 한 마디를 다시 뽑는다
  const hasFresh = () => bars.some((bar) => bar.some((c) => spec.fresh(c)));
  for (let k = 0; k < 6 && spec.cells.some((c) => spec.fresh(c)) && !hasFresh(); k++) {
    const b = Math.floor(r() * bars.length);
    bars[b] = fillBar(spec, r, b === 0 && !spec.pickupTicks);
  }
  const text = bars.map((bar) => bar.map((c) => c.tokens).join(' ')).join(' | ');
  return spec.pickup ? `${spec.pickup} | ${text}` : text;
}

/** 박 사이 이음줄(6단계~): 앞 음형 끝 음과 다음 음형 첫 음이 둘 다 소리이고 셋잇단이 아니면 확률로 잇는다. */
function addTies(p: Pattern, chance: number, r: () => number): void {
  if (chance <= 0) return;
  for (let i = 0; i + 1 < p.notes.length; i++) {
    const a = p.notes[i];
    const b = p.notes[i + 1];
    if (a.rest || b.rest || a.tuplet || b.tuplet || a.tie) continue;
    if (b.tick % 480 !== 0 && p.beatUnit !== 'dotted-quarter') continue; // 박 머리로 들어가는 것만
    if (b.dur > 480) continue;
    if (i + 2 >= p.notes.length) continue; // 마지막 음으로 잇지 않는다(끝이 흐려진다)
    if (p.pickupTicks && b.tick <= 1920) continue; // 여린내기에서 첫 마디 머리로는 잇지 않는다(첫 박을 쳐야 한다)
    if (r() < chance) {
      a.tie = true;
      i++; // 이어진 뒤 음에서 다시 잇지 않는다
    }
  }
}

export interface GeneratedMeta {
  kind: 'meter' | 'groove';
  /** 박자 연습 단계 또는 변형의 바탕 패턴 */
  stage?: number;
  baseId?: string;
  seed: number;
}

const STAGE_TITLE: Record<number, string> = {
  1: '4분음표',
  2: '8분음표',
  3: '4분 + 8분',
  4: '쉼표',
  5: '점음표',
  6: '이음줄',
  7: '셋잇단음표',
  8: '16분음표',
  9: '당김음',
  10: '여린내기',
  11: '3/4',
  12: '6/8',
};

/** 표기·검증·악보 변환까지 통과한 패턴만 돌려준다. 실패하면 null(다른 시드로 다시). */
export function tryMeterPattern(stage: number, seed: number): Pattern | null {
  const r = rng(seed);
  const spec = specFor(stage, r);
  const text = composeRhythm(spec, r);
  const head = { timeSignature: spec.timeSignature, beatUnit: spec.beatUnit, bars: spec.bars, pickupTicks: spec.pickupTicks };
  let notes;
  try {
    notes = rhythm(text, head);
  } catch {
    return null;
  }
  const p: Pattern = {
    id: `gen-meter-${stage}-${seed}`,
    course: 'meter',
    level: stage,
    title: `${STAGE_TITLE[stage]} 무한 연습`,
    timeSignature: spec.timeSignature,
    ...(spec.beatUnit ? { beatUnit: spec.beatUnit } : {}),
    bars: spec.bars,
    pickupTicks: spec.pickupTicks,
    recommendedBpm: spec.recommendedBpm,
    tempos: spec.tempos,
    notes,
  };
  addTies(p, spec.tieChance, r);
  if (!validatePattern(p).ok) return null;
  const annotated = annotatePattern(p);
  try {
    buildScore(annotated);
  } catch {
    return null;
  }
  return annotated;
}

/** 시드에서 시작해 통과할 때까지 다음 시드로 넘어간다(검증 루프, 5.2). */
export function meterPattern(stage: number, seed: number): Pattern {
  for (let k = 0; k < 200; k++) {
    const p = tryMeterPattern(stage, seed + k);
    if (p) return p;
  }
  throw new Error(`${stage}단계 패턴을 만들지 못했어요.`);
}

export function stageTitle(stage: number): string {
  return STAGE_TITLE[stage] ?? '';
}
