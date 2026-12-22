// lookahead 스케줄러(3.2.2, 8장). setTimeout으로 짧게 깨어나 "앞으로 lookahead 안에 울릴 소리"를
// Web Audio에 미리 예약한다. setTimeout 시점에 직접 소리를 내지 않는다.
// 메트로놈·시범·기준 성부·앱이 대신 연주하는 파트가 모두 이 경로 하나를 쓴다.
//
// 밀림 방지: 각 소리의 시각은 "시작 시각 + 절대 오프셋"으로 계산한다(앞 소리에 간격을 더해 누적하지 않는다).
import type { AudioClock } from './clock.ts';

export interface ScheduledSound {
  /** 시작 기준 오프셋(초). 단조 증가해야 한다. */
  at: number;
  /** 소리 이름(킷 샘플 키) */
  sound: string;
  /** 출력 버스: demo = 시범·메트로놈·앱 연주, input = 사용자 입력음 */
  bus?: 'demo' | 'input';
  gain?: number;
  /** 화면 표시용 꼬리표(예: 음표 인덱스, 'click') */
  tag?: string | number;
}

/** 실제 발음 함수: when(오디오 클록 초)에 소리를 예약한다. */
export type PlayFn = (sound: ScheduledSound, when: number) => void;

export interface Timer {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const browserTimer: Timer = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface SchedulerOptions {
  /** 미리 예약하는 창(초). 권장 ≥ 0.3 */
  lookahead?: number;
  /** 깨어나는 주기(ms) */
  intervalMs?: number;
  /** 깨어날 때마다 부르는 콜백(클록 브리지 표본 수집용) */
  onWake?: () => void;
}

/**
 * 소리 목록(무한일 수 있는 이터러블)을 받아 시작 시각부터 예약한다.
 * 이미 지나간 소리(깨어남이 늦어 lookahead를 넘긴 경우)는 건너뛰고 missed로 센다.
 */
export class LookaheadScheduler {
  readonly lookahead: number;
  readonly intervalMs: number;
  private handle: unknown = null;
  private iter: Iterator<ScheduledSound> | null = null;
  private pending: ScheduledSound | null = null;
  private startTime = 0;
  /** 늦게 깨어나 못 울린 소리 수 */
  missed = 0;
  scheduled = 0;

  constructor(
    private readonly clock: AudioClock,
    private readonly play: PlayFn,
    private readonly timer: Timer = browserTimer,
    private readonly opts: SchedulerOptions = {},
  ) {
    this.lookahead = opts.lookahead ?? 0.35;
    this.intervalMs = opts.intervalMs ?? 25;
  }

  get running(): boolean {
    return this.iter !== null;
  }

  /** 오디오 클록 startTime(초)을 0으로 놓고 sounds를 예약하기 시작한다. */
  start(sounds: Iterable<ScheduledSound>, startTime: number): void {
    this.stop();
    this.iter = sounds[Symbol.iterator]();
    this.pending = null;
    this.startTime = startTime;
    this.missed = 0;
    this.scheduled = 0;
    this.wake();
  }

  stop(): void {
    if (this.handle !== null) this.timer.clear(this.handle);
    this.handle = null;
    this.iter = null;
    this.pending = null;
  }

  /** 시작 시각(오디오 클록 초) */
  get origin(): number {
    return this.startTime;
  }

  private next(): ScheduledSound | null {
    if (this.pending) return this.pending;
    if (!this.iter) return null;
    const r = this.iter.next();
    this.pending = r.done ? null : r.value;
    return this.pending;
  }

  private wake(): void {
    this.handle = null;
    this.opts.onWake?.();
    const now = this.clock.currentTime;
    const horizon = now + this.lookahead;
    for (let s = this.next(); s; s = this.next()) {
      const when = this.startTime + s.at;
      if (when > horizon) break;
      this.pending = null;
      if (when < now) {
        this.missed++;
        continue;
      }
      this.play(s, when);
      this.scheduled++;
    }
    if (!this.next()) {
      this.iter = null;
      return;
    }
    this.handle = this.timer.set(() => this.wake(), this.intervalMs);
  }
}
