// 랜덤 생성 진입점(구현 순서 10): 무한 연습·그루브 변형·약점 겨냥 드릴. 생성물의 id에 시드를 담아
// 기록(attempt)만으로 같은 패턴을 다시 만들 수 있게 한다.
import { judgeableNotes } from '../schema/derive.ts';
import type { Pattern } from '../schema/types.ts';
import type { Best } from '../store/db.ts';
import { canVary, groovePattern, tryGroove } from './groove.ts';
import { MAX_METER_STAGE, meterPattern, tryMeterPattern } from './rhythm.ts';

export { canVary } from './groove.ts';

export function isGenerated(id: string): boolean {
  return id.startsWith('gen-');
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** 생성 id → 패턴(같은 시드면 같은 패턴). 알 수 없으면 undefined */
export function generatedById(id: string, curated: Pattern[]): Pattern | undefined {
  let m = /^gen-meter-(\d+)-(\d+)$/.exec(id);
  if (m) return tryMeterPattern(Number(m[1]), Number(m[2])) ?? undefined;
  m = /^gen-groove-(.+)-(\d+)$/.exec(id);
  if (m) {
    const base = curated.find((p) => p.id === m![1]);
    return base ? (tryGroove(base, Number(m[2])) ?? undefined) : undefined;
  }
  return undefined;
}

/**
 * 단계가 "클리어"됐는가: 그 단계 큐레이션 패턴 중 절반 이상에서 별을 받았다.
 * 박자 연습은 클리어한 단계부터 무한 연습이 열린다(5.2). 드럼 변형도 같은 기준을 쓴다.
 */
export function stageCleared(course: string, level: number, curated: Pattern[], best: Record<string, Best>): boolean {
  const list = curated.filter((p) => p.course === course && p.level === level);
  if (list.length === 0) return false;
  const starred = list.filter((p) => (best[p.id]?.stars ?? 0) > 0).length;
  return starred >= Math.ceil(list.length / 2);
}

export function meterStageSupported(level: number): boolean {
  return level >= 1 && level <= MAX_METER_STAGE;
}

/** 그 단계의 변형 바탕이 될 수 있는 큐레이션 그루브 */
export function grooveBases(level: number, curated: Pattern[]): Pattern[] {
  return curated.filter((p) => p.course === 'drum' && p.level === level && canVary(p));
}

export function nextMeter(stage: number, seed = newSeed()): Pattern {
  return meterPattern(stage, seed);
}

export function nextGroove(level: number, curated: Pattern[], seed = newSeed()): Pattern | null {
  const bases = grooveBases(level, curated);
  if (bases.length === 0) return null;
  return groovePattern(bases[seed % bases.length], seed);
}

/** 음가·태그가 처음 나오는 박자 연습 단계(약점 드릴을 어느 단계로 만들지) */
const INTRO_STAGE: Record<string, number> = {
  'value:quarter': 1,
  'value:half': 1,
  'value:8th': 2,
  'tag:beat-off': 2,
  'tag:after-rest': 4,
  'value:dotted-quarter': 5,
  'value:dotted-8th': 8,
  'tag:tie-start': 6,
  'value:triplet-8th': 7,
  'value:triplet-quarter': 7,
  'value:16th': 8,
  'tag:syncopation': 9,
  'tag:cross-bar': 9,
  'tag:pickup': 10,
  'tag:compound': 12,
};

function share(p: Pattern, type: 'value' | 'tag', key: string): number {
  const notes = [...judgeableNotes(p).values()].flat();
  if (!notes.length) return 0;
  return notes.filter((n) => (type === 'value' ? n.value === key : n.tags.includes(key))).length / notes.length;
}

/**
 * 약점 겨냥 드릴(4.4): 그 유형이 처음 나오는 단계로 여러 개 만들어
 * 그 유형 비중이 가장 높은 것을 고른다. 만들 수 없는 유형이면 null(큐레이션 대체안을 쓴다).
 */
export function weaknessDrill(type: 'value' | 'tag', key: string, seed = newSeed(), tries = 30): Pattern | null {
  const intro = INTRO_STAGE[`${type}:${key}`];
  if (!intro) return null;
  // 그 유형이 처음 나오는 단계로 만든다(뒤 단계 음형이 섞이면 약점 말고 다른 것 때문에 틀린다)
  const stage = Math.min(intro, MAX_METER_STAGE);
  let bestP: Pattern | null = null;
  let bestShare = 0;
  for (let k = 0; k < tries; k++) {
    const p = tryMeterPattern(stage, seed + k);
    if (!p) continue;
    const s = share(p, type, key);
    if (s > bestShare) {
      bestShare = s;
      bestP = p;
    }
  }
  if (!bestP || bestShare === 0) return null;
  return { ...bestP, title: `약점 드릴 · ${bestP.title?.replace(' 무한 연습', '') ?? ''}` };
}
