// 오프셋 드리프트 감지(3.2)와 시도 종료 시 진단용 재정렬(4.2).
import type { DrumPart } from '../schema/types.ts';
import type { JudgeInput, NoteResult } from './judge.ts';
import type { NoteWindow } from './windows.ts';

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface DriftOptions {
  /** 최근 N개 귀속 오차(권장 12) */
  window?: number;
  /** 편향 임계(ms, 권장 ±45). 캘리브레이션을 안 했으면 더 낮게 */
  thresholdMs?: number;
  calibrated?: boolean;
  /** 파트 판정에 필요한 최소 표본 */
  minPartSamples?: number;
}

export interface DriftReport {
  /** 캘리브레이션을 권할지 */
  recalibrate: boolean;
  /** 편향 방향: 양수 = 늦음 */
  medianMs: number;
  direction: 'late' | 'early' | null;
  /** 파트 모드: 파트별 중앙값(표본이 충분한 파트만) */
  byPart: Partial<Record<DrumPart, number>>;
  /** 일부 파트만 치우침 → 캘리브레이션이 아니라 약점 진단으로 */
  partHabit: DrumPart[];
}

/**
 * 최근 N개 귀속 오차(late-miss 포함)의 중앙값이 임계를 넘으면 캘리브레이션을 권한다.
 * 파트 모드에서는 치는 파트 전부가 같은 방향으로 치우칠 때만 권하고, 일부만 치우치면 습관으로 본다.
 */
export function detectDrift(errorsByPart: Map<DrumPart | 'all', number[]>, results: NoteResult[], opts: DriftOptions = {}): DriftReport {
  const N = opts.window ?? 12;
  const threshold = opts.thresholdMs ?? (opts.calibrated === false ? 30 : 45);
  const minPart = opts.minPartSamples ?? 3;
  const recent = results
    .filter((r) => r.errMs !== null && r.grade !== 'wrong-part')
    .sort((a, b) => a.t - b.t)
    .slice(-N)
    .map((r) => r.errMs as number);
  const med = median(recent);
  const biased = Number.isFinite(med) && Math.abs(med) > threshold;
  const direction = biased ? (med > 0 ? 'late' : 'early') : null;
  const byPart: DriftReport['byPart'] = {};
  const partHabit: DrumPart[] = [];
  let allSame = true;
  let partsCounted = 0;
  for (const [key, errs] of errorsByPart) {
    if (key === 'all' || errs.length < minPart) continue;
    const m = median(errs.slice(-N));
    byPart[key] = m;
    partsCounted++;
    const partBiased = Math.abs(m) > threshold;
    if (partBiased) partHabit.push(key);
    if (!direction || !partBiased || Math.sign(m) !== (direction === 'late' ? 1 : -1)) allSame = false;
  }
  const single = errorsByPart.has('all');
  const recalibrate = biased && (single || partsCounted === 0 || allSame);
  return { recalibrate, medianMs: med, direction, byPart, partHabit: recalibrate ? [] : partHabit };
}

export interface AlignOptions {
  penaltyMs?: number;
  /** 보정 기준(보통 실시간 귀속 오차의 중앙값) */
  dHat?: number;
}

/**
 * 진단용 전역 재정렬: 입력열 × judgeable 음표열의 단조 정렬을 DP로 푼다.
 * 비용 = |errMs − d̂| (짝지은 쌍) + P (짝 없는 음표 = Miss, 짝 없는 입력 = Extra).
 * 짝은 음표의 [t − EARLY_GRACE, t + LATE_GRACE] 안에서만 맺는다.
 * 점수·화면의 등급은 바꾸지 않는다. 음표마다 재정렬된 errMs(없으면 null)를 돌려준다.
 */
export function alignForDiagnosis(notes: NoteWindow[], inputs: number[], opts: AlignOptions = {}): (number | null)[] {
  const P = opts.penaltyMs ?? 200;
  const d = opts.dHat ?? 0;
  const n = notes.length;
  const m = inputs.length;
  // dp[i][j]: 음표 i개, 입력 j개를 처리한 최소 비용
  const dp: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const back: Uint8Array[] = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  dp[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const cur = dp[i][j];
      if (cur === Infinity) continue;
      if (i < n && cur + P < dp[i + 1][j]) {
        dp[i + 1][j] = cur + P; // 음표 i Miss
        back[i + 1][j] = 1;
      }
      if (j < m && cur + P < dp[i][j + 1]) {
        dp[i][j + 1] = cur + P; // 입력 j Extra
        back[i][j + 1] = 2;
      }
      if (i < n && j < m) {
        const w = notes[i];
        const h = inputs[j];
        if (h >= w.t - w.earlyGrace && h <= w.absorbEnd) {
          const c = cur + Math.abs(h - w.t - d);
          if (c < dp[i + 1][j + 1]) {
            dp[i + 1][j + 1] = c;
            back[i + 1][j + 1] = 3;
          }
        }
      }
    }
  }
  const out: (number | null)[] = new Array(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const b = back[i][j];
    if (b === 3) {
      out[i - 1] = inputs[j - 1] - notes[i - 1].t;
      i--;
      j--;
    } else if (b === 1) i--;
    else j--;
  }
  return out;
}

/** 시도 전체의 진단용 errMs 계열(파트별로 따로 정렬, 파트 착오 짝짓기는 실시간 결과를 그대로 씀) */
export function alignedErrors(windows: Map<DrumPart | 'all', NoteWindow[]>, inputs: readonly JudgeInput[], results: NoteResult[]): Map<number, number | null> {
  const out = new Map<number, number | null>();
  for (const [key, notes] of windows) {
    const partInputs = inputs.filter((h) => (key === 'all' ? true : h.part === key)).map((h) => h.time);
    const realtime = results.filter((r) => (key === 'all' || r.part === key) && r.errMs !== null && r.grade !== 'wrong-part').map((r) => r.errMs as number);
    const aligned = alignForDiagnosis(notes, partInputs, { dHat: realtime.length ? median(realtime) : 0 });
    notes.forEach((w, k) => {
      const rt = results.find((r) => r.index === w.index);
      out.set(w.index, rt?.grade === 'wrong-part' ? rt.errMs : aligned[k]);
    });
  }
  return out;
}

export { median };
