// 캘리브레이션 계산(3.2.2). 측정 화면과 분리된 순수 계산이다.
//
//   S_a = L_audio + L_input   (탭-오디오)
//   S_v = L_visual + L_input  (시각 측정)
//   a = S_a − S_v  (오디오 리드: 소리를 t − a에 예약)   v = 0
//   k = S_v        (입력 보정: hit = timeStamp − k)
//   a < 0으로 나오면 a = 0, v = S_v − S_a로 뒤집는다.
import type { InputDevice } from './types.ts';

export interface RobustStats {
  /** 이상치를 뺀 중앙값 */
  median: number;
  /** 이상치를 빼기 전 IQR */
  iqr: number;
  /** 남은 표본 수 / 전체 */
  kept: number;
  total: number;
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** 중앙값 + IQR 이상치 제거(1.5 × IQR 바깥을 버림) */
export function robustMedian(values: number[]): RobustStats {
  if (values.length === 0) return { median: NaN, iqr: NaN, kept: 0, total: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const kept = sorted.filter((v) => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr);
  return { median: quantile(kept, 0.5), iqr, kept: kept.length, total: values.length };
}

export interface TapMeasureOptions {
  /** 앞에서 버릴 도입 탭 수 */
  warmup?: number;
  /** 채택할 IQR 상한(ms). 넘으면 재측정 */
  maxIqrMs?: number;
  /** 채택에 필요한 최소 표본 */
  minKept?: number;
}

export interface TapResult extends RobustStats {
  /** 합 지연(ms) = 탭 시각 − 자극 시각의 대표값 */
  sumMs: number;
  accepted: boolean;
  /** 각 탭의 오차(ms) */
  errorsMs: number[];
}

/**
 * 동조 탭 측정. 자극 시각들(초, 오디오 축)과 탭 시각들(초, 같은 축)을 받아
 * 각 탭을 가장 가까운 자극에 짝지어 오차를 낸다.
 *   탭-오디오(①): 기본 12탭, 앞 2탭 버림 → S_a
 *   주기 펄스 탭(②-가): 16탭 → S_v
 */
export function measureTaps(stimuli: number[], taps: number[], opts: TapMeasureOptions = {}): TapResult {
  const warmup = opts.warmup ?? 2;
  const errors: number[] = [];
  for (const t of taps) {
    let best = Infinity;
    for (const s of stimuli) if (Math.abs(t - s) < Math.abs(best)) best = t - s;
    if (Number.isFinite(best)) errors.push(best * 1000);
  }
  const used = errors.slice(warmup);
  const stats = robustMedian(used);
  const accepted = stats.kept >= (opts.minKept ?? 6) && stats.iqr <= (opts.maxIqrMs ?? 40);
  return { ...stats, sumMs: stats.median, accepted, errorsMs: errors };
}

/**
 * 동시성 조정(②-나): 사용자가 "동시로 느껴질 때까지" 조절한 오프셋(ms, 소리가 플래시보다 앞서 나간 양)을
 * 상향·하향 여러 번 받는다. 평균이 곧 a, 반복 간 편차로 채택을 정한다.
 */
export function measureSimultaneity(settingsMs: number[], maxSpreadMs = 30): { aMs: number; spreadMs: number; accepted: boolean } {
  if (settingsMs.length === 0) return { aMs: NaN, spreadMs: NaN, accepted: false };
  const mean = settingsMs.reduce((x, y) => x + y, 0) / settingsMs.length;
  const sd = Math.sqrt(settingsMs.reduce((x, y) => x + (y - mean) ** 2, 0) / settingsMs.length);
  return { aMs: mean, spreadMs: sd, accepted: settingsMs.length >= 4 && sd <= maxSpreadMs };
}

export interface Alignment {
  /** 오디오 리드(ms): 예약 소리를 이만큼 앞당긴다 */
  a: number;
  /** 시각 리드(ms): 보통 0 */
  v: number;
  /** 입력 보정(ms): hit = timeStamp − k */
  k: number;
}

/** 두 합에서 감각 정렬 파라미터를 낸다. */
export function alignFromSums(sA: number, sV: number): Alignment {
  const a = sA - sV;
  if (a >= 0) return { a, v: 0, k: sV };
  return { a: 0, v: sV - sA, k: sA };
}

/** 동시성 조정으로 a를 직접 잰 경우: S_v = S_a − a */
export function alignFromSimultaneity(sA: number, aMs: number): Alignment {
  return alignFromSums(sA, sA - aMs);
}

export interface CalibrationRecord {
  /** 탭-오디오 합(ms) */
  sA: number | null;
  /** 시각 합(ms) */
  sV: number | null;
  alignment: Alignment;
  /** 측정한 입력 방식(k가 묶임) */
  device: InputDevice | null;
  /** MIDI 기기·킷 이름(k가 묶임) */
  deviceName?: string;
  /** 측정한 오디오 출력 장치 식별(바뀌면 a 재측정) */
  outputId?: string;
  calibrated: boolean;
  measuredAt: number | null;
}

/** 건너뛰기 기본값: a = 0, k = 0, calibrated: false */
export function uncalibrated(): CalibrationRecord {
  return { sA: null, sV: null, alignment: { a: 0, v: 0, k: 0 }, device: null, calibrated: false, measuredAt: null };
}

export type RecalTrigger =
  | { kind: 'output-changed'; outputId?: string }
  | { kind: 'input-changed'; device: InputDevice; deviceName?: string }
  | { kind: 'drift' }
  | { kind: 'imported' };

export type RecalPlan = 'visual' | 'tap-audio' | 'choose' | 'full' | 'none';

/** 재캘리브레이션 트리거 표(3.2.2) */
export function recalibrationFor(rec: CalibrationRecord, t: RecalTrigger): RecalPlan {
  switch (t.kind) {
    case 'output-changed':
      return rec.outputId === t.outputId ? 'none' : 'visual';
    case 'input-changed':
      return rec.device === t.device && (rec.deviceName ?? '') === (t.deviceName ?? '') ? 'none' : 'tap-audio';
    case 'drift':
      return 'choose';
    case 'imported':
      return 'full';
  }
}

/**
 * 입력 방식만 바뀌어 탭-오디오만 다시 잰 경우: 저장된 a를 그대로 쓰고 S_v = S_a − a로 k를 복원한다.
 */
export function applyTapAudioOnly(rec: CalibrationRecord, sA: number, device: InputDevice, deviceName?: string): CalibrationRecord {
  const a = rec.calibrated ? rec.alignment.a - rec.alignment.v : 0;
  return {
    ...rec,
    sA,
    sV: sA - a,
    alignment: alignFromSums(sA, sA - a),
    device,
    deviceName,
    calibrated: rec.calibrated,
    measuredAt: Date.now(),
  };
}

/** 출력 장치만 바뀌어 시각 측정만 다시 잰 경우: a를 새로 내고 k = S_a − a로 갱신한다. */
export function applyVisualOnly(rec: CalibrationRecord, sV: number, outputId?: string): CalibrationRecord {
  if (rec.sA === null) return rec;
  return { ...rec, sV, alignment: alignFromSums(rec.sA, sV), outputId, measuredAt: Date.now() };
}

/** 고지연 출력: 오디오 리드 a가 60ms를 넘으면 입력 히트음을 기본으로 끈다(3.3). */
export function hitSoundDefaultOn(rec: CalibrationRecord, outputLatencySec: number | null, thresholdMs = 60): boolean {
  if (rec.calibrated) return rec.alignment.a <= thresholdMs;
  return outputLatencySec === null || outputLatencySec * 1000 <= thresholdMs;
}

/** 무선 출력 의심(보조 신호, 판정에 쓰지 않음) */
export function suspectWireless(outputLatencySec: number | null, thresholdMs = 80): boolean {
  return outputLatencySec !== null && outputLatencySec * 1000 > thresholdMs;
}
