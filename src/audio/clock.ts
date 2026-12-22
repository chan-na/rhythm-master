// 단일 마스터 클록과 클록 브리지(3.2.2).
// 모든 시각은 AudioContext.currentTime(초)을 기준으로 한다.
// 입력의 event.timeStamp(Performance 클록, ms)는 이 브리지로 오디오 축에 옮긴다.

/** 오디오 클록(초). 실제로는 AudioContext, 테스트에서는 가짜 시계. */
export interface AudioClock {
  readonly currentTime: number;
}

/** Performance 클록(ms). 실제로는 performance, 테스트에서는 가짜 시계. */
export interface PerfClock {
  now(): number;
}

export interface BridgeOptions {
  /** 중앙값을 낼 최근 표본 수 */
  window?: number;
  /** 복귀 후 축 연속 확인에서 끊겼다고 볼 오프셋 차이(ms) */
  jumpThresholdMs?: number;
}

/**
 * performance.now() ↔ AudioContext.currentTime 브리지.
 *
 * - 스케줄러가 깨어날 때마다 sample()로 (perf, audio) 쌍을 모으고 오프셋을 중앙값으로 유지한다.
 * - anchor()는 시도 사이(idle·result)에서만 부른다. 시도 중(countIn~playing)에는 고정 오프셋을 쓴다.
 * - interrupted 복귀 때 checkContinuity()로 축이 끊겼는지 본다.
 */
export class ClockBridge {
  private readonly samples: number[] = [];
  private anchored: number | null = null;
  private readonly window: number;
  private readonly jumpThresholdMs: number;

  constructor(
    private readonly audio: AudioClock,
    private readonly perf: PerfClock,
    opts: BridgeOptions = {},
  ) {
    this.window = opts.window ?? 31;
    this.jumpThresholdMs = opts.jumpThresholdMs ?? 20;
  }

  /** 지금 시점의 (audio ms − perf ms) 표본 하나를 모은다. */
  sample(): void {
    const off = this.audio.currentTime * 1000 - this.perf.now();
    this.samples.push(off);
    if (this.samples.length > this.window) this.samples.shift();
  }

  /** 최근 표본의 중앙값 오프셋(ms). 표본이 없으면 즉석 표본 하나로 계산. */
  medianOffsetMs(): number {
    if (this.samples.length === 0) this.sample();
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /** 시도 사이에 오프셋을 다시 고정한다. 고정한 값(ms)을 돌려준다. */
  anchor(): number {
    this.anchored = this.medianOffsetMs();
    return this.anchored;
  }

  get isAnchored(): boolean {
    return this.anchored !== null;
  }

  /** 고정 오프셋(ms). anchor()를 한 번도 안 했으면 지금 고정한다. */
  offsetMs(): number {
    return this.anchored ?? this.anchor();
  }

  /** Performance 클록 시각(ms, event.timeStamp) → 오디오 클록 시각(초) */
  perfToAudio(perfMs: number): number {
    return (perfMs + this.offsetMs()) / 1000;
  }

  /** 오디오 클록 시각(초) → Performance 클록 시각(ms). 화면 그리기용. */
  audioToPerf(audioSec: number): number {
    return audioSec * 1000 - this.offsetMs();
  }

  /**
   * interrupted 복귀 시 축 연속 확인. 새 표본을 모아 고정 오프셋과 비교하고,
   * 차이가 임계 이상이면 false(축이 끊김 → 시도를 버리고 재시작).
   */
  checkContinuity(fresh: number = 5): boolean {
    this.samples.length = 0;
    for (let i = 0; i < fresh; i++) this.sample();
    if (this.anchored === null) return true;
    return Math.abs(this.medianOffsetMs() - this.anchored) < this.jumpThresholdMs;
  }
}
