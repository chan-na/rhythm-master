// 약점 진단(4.3). 저장된 시도 기록(롤링 윈도우, 4.2)에서 음표 유형·파트별 오차 방향과 일관성을 뽑아
// 통계적으로 뚜렷한 것만 문장으로 만든다. 오차는 진단용 재정렬 값(aligned.errMs)을 쓴다.
import type { AttemptRecord } from '../game/record.ts';
import { PARTS } from '../schema/constants.ts';
import type { DrumPart } from '../schema/types.ts';

/** 기준량(10장 튜닝). 이보다 적으면 진단 대신 "몇 번 더 치면 보여요"를 보여 준다. */
export const MIN_ATTEMPTS = 5;
export const MIN_NOTES = 60;
/** 유형 하나를 말하려면 필요한 귀속 수 */
export const MIN_HITS = 20;
/** 편향으로 말할 최소 크기(ms)와 유의성(|t|) */
export const BIAS_MS = 15;
export const BIAS_T = 3;
/** 편차가 크다고 말할 표준편차(ms) */
export const SPREAD_MS = 45;

export const VALUE_LABEL: Record<string, string> = {
  whole: '온음표',
  'dotted-half': '점2분음표',
  half: '2분음표',
  'dotted-quarter': '점4분음표',
  quarter: '4분음표',
  'dotted-8th': '점8분음표',
  '8th': '8분음표',
  '16th': '16분음표',
  '32nd': '32분음표',
  'triplet-8th': '셋잇단 8분',
  'triplet-quarter': '셋잇단 4분',
  'triplet-16th': '셋잇단 16분',
};

export const TAG_LABEL: Record<string, string> = {
  'tie-start': '이음줄로 이어지는 음',
  syncopation: '당김음',
  'cross-bar': '마디선을 넘는 음',
  pickup: '여린내기',
  'after-rest': '쉼표 바로 뒤 음',
  'beat-off': '뒷박(박 사이) 음',
  compound: '복합박(6/8 등)의 음',
  accented: '강세 음',
  backbeat: '2·4박 스네어',
  unison: '다른 파트와 함께 치는 음',
};

/** 유형별로 덧붙이는 한마디(4.3 예시 문장) */
const TIPS: Record<string, { rush?: string; drag?: string; spread?: string }> = {
  'value:triplet-8th': { rush: "셋잇단은 '3개를 빨리'가 아니라 '한 박을 셋으로' 나누는 거예요." },
  'value:16th': { rush: '16분은 손을 빨리 움직이기보다 한 박 안에 넷을 고르게 놓는 느낌으로 쳐 보세요.' },
  'tag:syncopation': { drag: '당김음 뒤에서 박을 다시 세느라 늦어질 수 있어요. 이음줄로 이어진 박을 속으로 세어 보세요.' },
  'tag:after-rest': { rush: "쉼표는 '아무것도 안 하는 것'이 아니라 '치지 않는 연주'예요. 쉼표 박도 세어 보세요.", drag: '쉼표 동안 박을 놓쳤다가 다시 찾느라 늦어질 수 있어요.' },
  'tag:beat-off': { rush: '뒷박은 박과 박의 한가운데예요. 발로 정박을 밟으며 쳐 보세요.' },
  'tag:pickup': { drag: '여린내기는 카운트인 마지막 박 뒤에 바로 들어와요.' },
};

export interface Stat {
  key: string;
  label: string;
  /** 귀속 수 */
  n: number;
  mean: number;
  sd: number;
  /** 놓친 음표(miss) 수 */
  miss: number;
}

export type FindingKind = 'bias' | 'spread' | 'offset' | 'part-lag' | 'unison' | 'wrong-part' | 'extra';

export interface Finding {
  kind: FindingKind;
  text: string;
  /** 드릴 대상: 음가·태그(그 유형이 많은 패턴) 또는 파트(그 파트만 치는 부분 연습) */
  drill?: { type: 'value' | 'tag'; key: string } | { type: 'part'; part: DrumPart };
  /** 정렬용 세기 */
  weight: number;
}

export interface Diagnosis {
  enough: boolean;
  /** 기준량까지 남은 시도 수(enough면 0) */
  remaining: number;
  attempts: number;
  overall: Stat | null;
  stats: Stat[];
  partStats: Stat[];
  findings: Finding[];
  /** 오차 히스토그램(−150 ~ +150 ms, 10 ms 칸). 맨 앞·뒤 칸은 범위 밖까지 포함 */
  histogram: { from: number; count: number }[];
}

class Acc {
  n = 0;
  sum = 0;
  sumSq = 0;
  miss = 0;
  push(x: number): void {
    this.n++;
    this.sum += x;
    this.sumSq += x * x;
  }
  get mean(): number {
    return this.n ? this.sum / this.n : 0;
  }
  get sd(): number {
    if (this.n < 2) return 0;
    const v = (this.sumSq - (this.sum * this.sum) / this.n) / (this.n - 1);
    return Math.sqrt(Math.max(0, v));
  }
  /** 평균이 0과 다른지(t 값) */
  get t(): number {
    const sd = this.sd;
    if (this.n < 2) return 0;
    if (sd === 0) return this.mean === 0 ? 0 : Infinity * Math.sign(this.mean);
    return this.mean / (sd / Math.sqrt(this.n));
  }
}

function labelOf(key: string): string {
  const [kind, rest] = key.split(/:(.*)/s);
  if (kind === 'value') return VALUE_LABEL[rest] ?? rest;
  if (kind === 'tag') return TAG_LABEL[rest] ?? rest;
  if (kind === 'part') return PARTS[rest as DrumPart]?.label ?? rest;
  if (kind === 'part-value') {
    const [p, v] = rest.split('|');
    return `${VALUE_LABEL[v] ?? v} ${PARTS[p as DrumPart]?.label ?? p}`;
  }
  return '전체';
}

const ms = (x: number) => `${Math.round(Math.abs(x))}ms`;

/** 받침에 따라 조사를 고른다(을/를, 이/가) */
function josa(word: string, withFinal: string, withoutFinal: string): string {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return `${word}${withFinal}(${withoutFinal})`;
  return `${word}${(last - 0xac00) % 28 ? withFinal : withoutFinal}`;
}
const eul = (w: string) => josa(w, '을', '를');
const iga = (w: string) => josa(w, '이', '가');

/** 파트를 비교할 기준(손으로 박을 세는 파트) */
const REFERENCE_PARTS: DrumPart[] = ['hihat', 'ride', 'snare'];

export interface DiagnoseOptions {
  /** 패턴에 쉼표가 있는지(과잉 입력 문장에 쓴다) */
  hasRest?: (patternId: string) => boolean;
}

export function diagnose(attempts: AttemptRecord[], opts: DiagnoseOptions = {}): Diagnosis {
  const byKey = new Map<string, Acc>();
  const acc = (k: string) => {
    let a = byKey.get(k);
    if (!a) byKey.set(k, (a = new Acc()));
    return a;
  };
  const all = acc('all');
  const hist = new Array(31).fill(0) as number[];
  let notes = 0;
  // 파트별 같은 박(유니즌) / 혼자
  const unison = new Map<DrumPart, { with: Acc; alone: Acc }>();
  // 파트 착오 짝(자리 → 친 파트)
  const wrongPairs = new Map<string, number>();
  let partsAttempts = 0;
  // 파트 간 지연: 같은 시도 안에서 기준 파트와의 차이
  const lag = new Map<DrumPart, { ref: DrumPart; acc: Acc }>();
  let extrasRest = 0;
  let attemptsRest = 0;

  for (const rec of attempts) {
    if (rec.mode === 'parts') partsAttempts++;
    rec.notes.forEach((n, i) => {
      notes++;
      const err = rec.aligned.errMs[i] ?? null;
      const keys = [`value:${n.value ?? '?'}`, ...n.tags.filter((t) => t !== 'tie-continuation').map((t) => `tag:${t}`)];
      if (n.part) keys.push(`part:${n.part}`, `part-value:${n.part}|${n.value ?? '?'}`);
      if (n.grade === 'wrong-part' && n.part && n.hitPart) {
        const k = `${n.part}>${n.hitPart}`;
        wrongPairs.set(k, (wrongPairs.get(k) ?? 0) + 1);
      }
      if (n.grade === 'miss') for (const k of keys) acc(k).miss++;
      if (err === null || n.grade === 'wrong-part') return;
      all.push(err);
      for (const k of keys) acc(k).push(err);
      hist[Math.max(0, Math.min(30, Math.floor((err + 150) / 10)))]++;
      if (n.part) {
        let u = unison.get(n.part);
        if (!u) unison.set(n.part, (u = { with: new Acc(), alone: new Acc() }));
        (n.tags.includes('unison') ? u.with : u.alone).push(err);
      }
    });
    const parts = Object.keys(rec.offsetByPartMs) as DrumPart[];
    const ref = REFERENCE_PARTS.find((p) => parts.includes(p));
    if (ref) {
      for (const p of parts) {
        if (p === ref) continue;
        let l = lag.get(p);
        if (!l || l.ref !== ref) {
          if (l && l.ref !== ref) continue; // 기준이 다른 시도는 섞지 않는다
          lag.set(p, (l = { ref, acc: new Acc() }));
        }
        l.acc.push(rec.offsetByPartMs[p]! - rec.offsetByPartMs[ref]!);
      }
    }
    if (opts.hasRest?.(rec.patternId)) {
      attemptsRest++;
      extrasRest += rec.extras.length;
    }
  }

  const toStat = (k: string, a: Acc): Stat => ({ key: k, label: labelOf(k), n: a.n, mean: a.mean, sd: a.sd, miss: a.miss });
  const stats = [...byKey.entries()].filter(([k, a]) => k !== 'all' && !k.startsWith('part') && a.n >= MIN_HITS).map(([k, a]) => toStat(k, a));
  stats.sort((x, y) => Math.abs(y.mean) - Math.abs(x.mean));
  const partStats = [...byKey.entries()].filter(([k, a]) => k.startsWith('part:') && a.n >= MIN_HITS).map(([k, a]) => toStat(k, a));
  const remaining = Math.max(0, MIN_ATTEMPTS - attempts.length);
  const enough = attempts.length >= MIN_ATTEMPTS && notes >= MIN_NOTES;
  const histogram = hist.map((count, i) => ({ from: -150 + i * 10, count }));
  const overall = all.n ? toStat('all', all) : null;
  if (!enough) return { enough, remaining: Math.max(remaining, 1), attempts: attempts.length, overall, stats, partStats, findings: [], histogram };

  const findings: Finding[] = [];
  // 1) 유형별 편향: 그 유형을 뺀 나머지 음표와 비교한다
  //    (고르게 늦은 사람에게 모든 유형이 늦다고 말하지 않고, 한 유형이 대부분인 기록에서도 그 유형을 짚는다)
  for (const s of stats) {
    const a = byKey.get(s.key)!;
    const restN = all.n - a.n;
    if (restN < MIN_HITS) continue;
    const restMean = (all.sum - a.sum) / restN;
    const restVar = Math.max(0, (all.sumSq - a.sumSq - restN * restMean * restMean) / Math.max(1, restN - 1));
    const rel = a.mean - restMean;
    const se = Math.sqrt(a.sd ** 2 / a.n + restVar / restN);
    if (Math.abs(rel) < BIAS_MS || se === 0 || Math.abs(rel / se) < BIAS_T) continue;
    const rush = rel < 0;
    const tip = TIPS[s.key]?.[rush ? 'rush' : 'drag'];
    const [type, key] = s.key.split(/:(.*)/s) as ['value' | 'tag', string];
    findings.push({
      kind: 'bias',
      text: `${eul(s.label)} 다른 음표보다 평균 ${ms(rel)} ${rush ? '서둘러요' : '늦게 쳐요'}.${tip ? ' ' + tip : ''}`,
      drill: { type, key },
      weight: Math.abs(rel),
    });
  }
  // 2) 전체: 고르게 늦다/빠르다(캘리브레이션) vs 편차가 크다(박을 못 잡음)
  if (all.n >= MIN_HITS && all.sd >= SPREAD_MS) {
    findings.push({
      kind: 'spread',
      text: `음마다 오차가 들쭉날쭉해요(편차 ±${ms(all.sd)}). 평균보다 이게 먼저예요. 느린 템포에서 메트로놈과 함께 쳐 보세요.`,
      weight: all.sd,
    });
  } else if (all.n >= MIN_HITS && Math.abs(all.mean) >= 25 && Math.abs(all.t) >= BIAS_T && !findings.length) {
    findings.push({
      kind: 'offset',
      text: `전체적으로 평균 ${ms(all.mean)} ${all.mean > 0 ? '늦지만' : '빠르지만'} 고르게 쳐요(편차 ±${ms(all.sd)}). 실력보다 지연 설정일 수 있어요. 캘리브레이션을 다시 해 보세요.`,
      weight: Math.abs(all.mean),
    });
  }
  // 3) 파트 간 지연(손발)
  for (const [p, { ref, acc: a }] of lag) {
    if (a.n < MIN_ATTEMPTS || Math.abs(a.mean) < BIAS_MS || Math.abs(a.t) < BIAS_T) continue;
    const late = a.mean > 0;
    const foot = PARTS[p].voice === 2 && PARTS[ref].voice === 1;
    findings.push({
      kind: 'part-lag',
      text: `${eul(PARTS[p].label)} ${PARTS[ref].label}보다 평균 ${ms(a.mean)} ${late ? '늦게' : '빨리'} 쳐요.${foot && late ? ' 발이 손을 따라가고 있어요.' : ''} ${PARTS[p].label}만 골라 메트로놈에 맞춰 보세요.`,
      drill: { type: 'part', part: p },
      weight: Math.abs(a.mean),
    });
  }
  // 4) 다른 파트와 함께 칠 때만 흔들림
  for (const [p, u] of unison) {
    if (u.with.n < MIN_HITS || u.alone.n < MIN_HITS) continue;
    const d = u.with.mean - u.alone.mean;
    const se = Math.sqrt(u.with.sd ** 2 / u.with.n + u.alone.sd ** 2 / u.alone.n);
    if (Math.abs(d) < BIAS_MS || se === 0 || Math.abs(d / se) < BIAS_T) continue;
    findings.push({
      kind: 'unison',
      text: `${iga(PARTS[p].label)} 다른 파트와 함께 칠 때만 평균 ${ms(d)} ${d < 0 ? '서둘러요' : '늦어요'}. 함께 치는 박에서 손발을 한 번에 내려 보세요.`,
      drill: { type: 'part', part: p },
      weight: Math.abs(d),
    });
  }
  // 5) 파트 착오 짝
  if (partsAttempts >= MIN_ATTEMPTS) {
    for (const [k, c] of wrongPairs) {
      const rate = c / partsAttempts;
      if (c < 3 || rate < 0.5) continue;
      const [want, hit] = k.split('>') as DrumPart[];
      findings.push({
        kind: 'wrong-part',
        text: `${PARTS[want].label} 자리에서 ${eul(PARTS[hit].label)} 치는 실수가 잦아요(시도당 ${rate.toFixed(1)}회). 키·패드 자리를 다시 확인해 보세요.`,
        drill: { type: 'part', part: want },
        weight: rate * 30,
      });
    }
  }
  // 6) 쉼표 자리의 과잉 입력
  if (attemptsRest >= MIN_ATTEMPTS) {
    const rate = extrasRest / attemptsRest;
    if (rate >= 1) {
      findings.push({
        kind: 'extra',
        text: `쉼표가 있는 패턴에서 치지 않아야 할 곳을 치는 일이 잦아요(시도당 ${rate.toFixed(1)}회). 쉼표는 '치지 않는 연주'예요.`,
        drill: { type: 'tag', key: 'after-rest' },
        weight: rate * 20,
      });
    }
  }
  findings.sort((a, b) => b.weight - a.weight);
  return { enough, remaining: 0, attempts: attempts.length, overall, stats, partStats, findings, histogram };
}

/** 한 시도만의 유형별 통계(결과 화면 "자세히") */
export function attemptStats(rec: AttemptRecord): Stat[] {
  const m = new Map<string, Acc>();
  rec.notes.forEach((n, i) => {
    const err = rec.aligned.errMs[i] ?? null;
    const keys = [`value:${n.value ?? '?'}`, ...(n.part ? [`part:${n.part}`] : [])];
    for (const k of keys) {
      let a = m.get(k);
      if (!a) m.set(k, (a = new Acc()));
      if (n.grade === 'miss') a.miss++;
      else if (err !== null && n.grade !== 'wrong-part') a.push(err);
    }
  });
  return [...m.entries()].filter(([, a]) => a.n > 0).map(([k, a]) => ({ key: k, label: labelOf(k), n: a.n, mean: a.mean, sd: a.sd, miss: a.miss }));
}
