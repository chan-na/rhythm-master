// 드럼 그루브 변형(5.2, 구현 순서 10). 파트 조합을 자유 생성하면 치기 어색한 패턴이 쏟아지므로,
// 큐레이션 그루브를 바탕으로 킥 위치와 필인만 바꾼다. 손 패턴(하이햇·스네어)은 그대로 둔다.
import { autoLayering, grid, gridOf, type GridSpec } from '../content/author.ts';
import { meterOf } from '../schema/derive.ts';
import { annotatePattern } from '../schema/infer.ts';
import { buildScore } from '../schema/score.ts';
import type { DrumPart, Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';
import { rng } from './rhythm.ts';

/** 킥 위치를 바꿔도 그 그루브다운 단계(8비트·필인·16비트·오픈 하이햇·하프타임·고스트). 장르 그루브는 킥이 정체성이라 뺀다. */
export const GROOVE_LEVELS = [2, 3, 4, 5, 6, 8, 10];

/** 변형을 만들 수 있는 바탕: 위 단계의 4/4 straight, 16분 칸 그리드, 킥·스네어·박을 세는 손이 있고 포온더플로어가 아닌 그루브 */
export function canVary(p: Pattern): boolean {
  if (p.course !== 'drum' || !GROOVE_LEVELS.includes(p.level ?? 0)) return false;
  if (p.timeSignature !== '4/4' || p.feel?.type === 'swing' || p.pickupTicks) return false;
  const g = gridOf(p);
  if (!g || g.step !== 120 || g.parts['hihat-foot']) return false;
  if (!g.parts.kick || !(g.parts.hihat || g.parts.ride) || !g.parts.snare) return false;
  const fourOnFloor = [...g.parts.kick].filter((_, i) => i % 4 === 0).every((c) => c !== '-');
  return !fourOnFloor;
}

/** 박 하나(16분 4칸)의 킥 음형. 8분 그루브 단계는 8분 위치만 쓴다. */
const KICK_8 = ['x---', '--x-', 'x-x-', '----'];
const KICK_16 = [...KICK_8, '---x', 'x--x', '--xx'];

/** 마지막 박(들)에 넣는 필인(16분 4칸 × 박 수). [파트, 줄] 목록 */
const FILLS_1: [DrumPart, string][][] = [
  [['snare', 'xxxx']],
  [['snare', 'xx--'], ['tom-high', '--xx']],
  [['snare', 'x-x-'], ['tom-floor', '-x-x']],
  [['tom-high', 'xx--'], ['tom-floor', '--xx']],
];
const FILLS_2: [DrumPart, string][][] = [
  [['snare', 'x-x-xxxx']],
  [['snare', 'xxxx----'], ['tom-high', '----xx--'], ['tom-mid', '------xx']],
  [['snare', 'xx------'], ['tom-high', '--xx----'], ['tom-mid', '----xx--'], ['tom-floor', '------xx']],
];

const HANDS: DrumPart[] = ['hihat', 'ride', 'snare', 'crash', 'tom-high', 'tom-mid', 'tom-floor'];

function setRange(line: string, from: number, text: string): string {
  return line.slice(0, from) + text + line.slice(from + text.length);
}

/**
 * 변형 하나를 만든다. 실패(검증·악보 변환)하면 null.
 * - 킥: 1박 머리는 그대로 두고 나머지 박의 킥 음형을 바꾼다. 스네어 백비트와 같은 칸은 피한다.
 * - 필인(필인을 배운 4단계 이후 바탕이거나 2마디 이상일 때): 마지막 마디 끝 1~2박을 필인으로, 첫 박에 크래시.
 */
export function tryGroove(base: Pattern, seed: number): Pattern | null {
  if (!canVary(base)) return null;
  const r = rng(seed);
  const g = gridOf(base)!;
  const m = meterOf(base)!;
  const barCells = m.barTicks / g.step;
  const bars = Math.max(2, base.bars);
  const total = barCells * bars;
  // 1마디짜리 바탕은 2마디로 늘린다
  const parts: Partial<Record<DrumPart, string>> = {};
  for (const [part, line] of Object.entries(g.parts) as [DrumPart, string][]) parts[part] = line.repeat(bars / base.bars).slice(0, total);
  const sixteenth = Object.values(parts).some((l) => [...l!].some((c, i) => c !== '-' && i % 2 === 1));
  const kickCells = sixteenth ? KICK_16 : KICK_8;
  const snare = parts.snare ?? '-'.repeat(total);

  let kick = '';
  for (let b = 0; b < bars; b++) {
    for (let beat = 0; beat < 4; beat++) {
      const at = b * barCells + beat * 4;
      let cell = beat === 0 ? (r() < 0.7 ? 'x---' : kickCells[Math.floor(r() * 3)].replace(/^-/, 'x')) : kickCells[Math.floor(r() * kickCells.length)];
      // 백비트 스네어와 겹치는 킥은 뺀다(같이 쳐도 되지만 연습용 변형에서는 손발을 나눈다)
      cell = [...cell].map((c, k) => (c === 'x' && snare[at + k] !== '-' && beat !== 0 ? '-' : c)).join('');
      kick += cell;
    }
  }
  // 한 마디에 킥이 하나뿐이면 3박에 하나 더
  for (let b = 0; b < bars; b++) {
    const seg = kick.slice(b * barCells, (b + 1) * barCells);
    if ((seg.match(/x/g) ?? []).length < 2 && snare[b * barCells + 8] === '-') kick = setRange(kick, b * barCells + 8, 'x');
  }
  parts.kick = kick;

  const withFill = (base.level ?? 0) >= 4 || r() < 0.35;
  if (withFill) {
    const two = r() < 0.4;
    const fill = two ? FILLS_2[Math.floor(r() * FILLS_2.length)] : FILLS_1[Math.floor(r() * FILLS_1.length)];
    const len = two ? 8 : 4;
    const from = total - len;
    // 필인 박에서는 손 파트를 비우고 필인을 넣는다. 킥은 박 머리만 남긴다.
    for (const h of HANDS) if (parts[h]) parts[h] = setRange(parts[h]!, from, '-'.repeat(len));
    parts.kick = setRange(parts.kick!, from, [...'-'.repeat(len)].map((_, k) => (k % 4 === 0 && parts.kick![from + k] === 'x' ? 'x' : '-')).join(''));
    for (const [part, line] of fill) parts[part] = setRange(parts[part] ?? '-'.repeat(total), from, line);
    // 다음 바퀴 첫 박(= 패턴 첫 박)에 크래시. 하이햇 자리를 크래시로 바꾼다.
    parts.crash = setRange(parts.crash ?? '-'.repeat(total), 0, 'x');
    if (parts.hihat) parts.hihat = setRange(parts.hihat, 0, '-');
    if (parts.ride) parts.ride = setRange(parts.ride, 0, '-');
  }

  const ordered: Partial<Record<DrumPart, string>> = {};
  for (const part of ['crash', 'ride', 'hihat', 'snare', 'tom-high', 'tom-mid', 'tom-floor', 'hihat-foot', 'kick'] as DrumPart[]) {
    if (parts[part] && /[^-]/.test(parts[part]!)) ordered[part] = parts[part];
  }
  const spec: GridSpec = { step: g.step, parts: ordered };
  const head = { timeSignature: base.timeSignature, bars };
  let notes;
  try {
    notes = grid(spec, head);
  } catch {
    return null;
  }
  const used = Object.keys(ordered) as DrumPart[];
  const p: Pattern = {
    id: `gen-groove-${base.id}-${seed}`,
    course: 'drum',
    level: base.level,
    title: `${base.title ?? base.id} 변형`,
    timeSignature: base.timeSignature,
    bars,
    pickupTicks: 0,
    recommendedBpm: base.recommendedBpm,
    tempos: base.tempos,
    notes,
  };
  const layering = autoLayering(used.sort((a, z) => Number(a === 'kick' || a === 'hihat-foot') - Number(z === 'kick' || z === 'hihat-foot')));
  if (layering) p.layering = layering;
  if (!validatePattern(p).ok) return null;
  const annotated = annotatePattern(p);
  try {
    buildScore(annotated);
  } catch {
    return null;
  }
  return annotated;
}

export function groovePattern(base: Pattern, seed: number): Pattern {
  for (let k = 0; k < 100; k++) {
    const p = tryGroove(base, seed + k);
    if (p) return p;
  }
  throw new Error(`${base.id} 변형을 만들지 못했어요.`);
}
