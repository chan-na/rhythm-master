// 시도 하나를 돌린다(구현 순서 6): 카운트인 → 연주 → 결과, 시범(demo), interrupted.
// 시간 축: 오디오 클록(초) → 시도 시작 t0 → 패턴 tick 0(tickZero) → ms.
// 감각 정렬(3.2.2): 예약 소리는 a만큼 앞당기고, 입력은 timeStamp − k, 화면은 t를 t에(v 리드가 있으면 그만큼 앞서) 그린다.
import type { AudioEngine } from '../audio/engine.ts';
import type { ScheduledSound } from '../audio/scheduler.ts';
import { type AttemptFrame, attemptFrame, countInSounds, patternSounds, sampleFor } from '../audio/timeline.ts';
import type { Alignment } from '../input/calibration.ts';
import type { InputHub } from '../input/hub.ts';
import type { HitEvent } from '../input/types.ts';
import { Judge, type JudgeEvent, type NoteResult } from '../judge/judge.ts';
import type { PresetName } from '../judge/windows.ts';
import type { DrumPart, Pattern } from '../schema/types.ts';
import { type GameState, StateMachine, collectionWindow } from './state.ts';

export interface AttemptConfig {
  pattern: Pattern;
  bpm: number;
  track: 'practice' | 'sight';
  preset: PresetName;
  /** 칠 파트(파트 모드). 비우면 전부 */
  playParts?: DrumPart[];
  metronome: boolean;
  /** 입력 히트음(고지연 출력에서는 기본 끔) */
  hitSound: boolean;
  alignment: Alignment;
  calibrated: boolean;
  countInBars?: number;
  /** 기준 성부(referenceLayer)를 깔까(리듬 연습 play-along = true, solo = false). 기본 true */
  reference?: boolean;
}

export interface AttemptHooks {
  onState?: (s: GameState) => void;
  onJudge?: (e: JudgeEvent) => void;
  /** 매 프레임: 패턴 시각(ms, 화면용) */
  onFrame?: (tMs: number, phase: 'countIn' | 'playing' | 'demo', beat: number | null) => void;
  onFinish?: (judge: Judge) => void;
}

/** 입력 처리 여유: 이벤트 전달이 늦게 와도 Miss를 너무 일찍 확정하지 않게 */
const ADVANCE_MARGIN_MS = 60;

export class Session {
  readonly sm = new StateMachine();
  judge: Judge | null = null;
  private frame: AttemptFrame | null = null;
  private t0 = 0;
  private config: AttemptConfig | null = null;
  private collect = { start: Infinity, end: -Infinity };
  private raf = 0;
  private offHit: (() => void) | null = null;
  private hooks: AttemptHooks = {};
  /** 카운트인 박 시각(ms, 패턴 축) */
  private beatTimes: number[] = [];

  constructor(
    private readonly engine: AudioEngine,
    private readonly hub: InputHub,
  ) {
    this.sm.on((to) => this.hooks.onState?.(to));
    engine.onInterrupt(() => this.interrupt());
    hub.onDeviceLost(() => this.interrupt());
  }

  get state(): GameState {
    return this.sm.state;
  }

  /** 패턴 축 ms → 오디오 클록 초 */
  private audioAt(tMs: number): number {
    return this.t0 + this.frame!.tickZeroSec + tMs / 1000;
  }

  /** 지금 오디오 시각 → 패턴 축 ms */
  private nowMs(audioNow: number = this.engine.now): number {
    return (audioNow - this.t0 - this.frame!.tickZeroSec) * 1000;
  }

  start(config: AttemptConfig, hooks: AttemptHooks = {}): void {
    if (this.sm.state !== 'idle' && this.sm.state !== 'result') return;
    this.hooks = hooks;
    this.config = config;
    const p = config.pattern;
    this.frame = attemptFrame(p, config.bpm, { countInBars: config.countInBars });
    this.judge = new Judge(p, { bpm: config.bpm, preset: config.preset, playParts: config.playParts });
    this.judge.on((e) => this.hooks.onJudge?.(e));
    this.collect = collectionWindow(this.judge.engines.size ? [...this.judge.engines.values()].map((e) => e.notes) : []);

    // 소리: 카운트인 + (메트로놈) + 앱이 대신 연주하는 파트 + 기준 성부. 모두 a만큼 앞당겨 예약.
    const sounds: ScheduledSound[] = [...countInSounds(p, config.bpm, { countInBars: config.countInBars })];
    this.beatTimes = sounds.map((s) => (s.at - this.frame!.tickZeroSec) * 1000);
    const others = config.playParts?.length ? patternSounds(p, config.bpm, { parts: allParts(p).filter((x) => !config.playParts!.includes(x)) }) : [];
    const extra = [
      ...others,
      ...patternSounds(p, config.bpm, { notes: false, metronome: config.metronome, reference: config.reference ?? true }),
    ].map((s) => ({ ...s, at: s.at + this.frame!.tickZeroSec }));
    const lead = Math.max(0, config.alignment.a) / 1000;
    const all = [...sounds, ...extra].sort((a, b) => a.at - b.at);
    this.engine.bridge.anchor(); // 시도 사이에만 재앵커, 시도 중에는 고정
    // 소리는 a만큼 일찍 내보내 귀에 정시 도달하게 한다. 시작 여유를 a만큼 더 둬 과거에 예약하지 않는다.
    // t0 = 카운트인 첫 클릭이 "들리는" 시각.
    this.t0 = this.engine.start(
      all.map((s) => ({ ...s, at: s.at - lead })),
      0.25 + lead,
    );

    this.offHit = this.hub.onHit((h) => this.onHit(h));
    this.sm.go('countIn');
    this.loop();
  }

  /** 시범(demo): 느린 템포 커서 시연. 입력·판정 없음. */
  demo(pattern: Pattern, bpm: number, alignment: Alignment, hooks: AttemptHooks = {}, parts?: DrumPart[]): void {
    if (this.sm.state !== 'idle' && this.sm.state !== 'result') return;
    this.hooks = hooks;
    this.sm.go('demo');
    this.config = null;
    this.judge = null;
    this.frame = attemptFrame(pattern, bpm);
    const lead = Math.max(0, alignment.a) / 1000;
    const sounds = [
      ...countInSounds(pattern, bpm),
      ...patternSounds(pattern, bpm, { parts, reference: true }).map((s) => ({ ...s, at: s.at + this.frame!.tickZeroSec })),
    ].sort((a, b) => a.at - b.at);
    this.beatTimes = countInSounds(pattern, bpm).map((s) => (s.at - this.frame!.tickZeroSec) * 1000);
    this.t0 = this.engine.start(sounds.map((s) => ({ ...s, at: s.at - lead })), 0.25 + lead);
    this.collect = { start: Infinity, end: (this.frame.firstNoteSec - this.frame.tickZeroSec + this.frame.patternSec) * 1000 + 200 };
    this.loop();
  }

  private onHit(h: HitEvent): void {
    const st = this.sm.state;
    if ((st !== 'countIn' && st !== 'playing') || !this.judge || !this.config) return;
    const tMs = this.nowMs(h.time) - this.config.alignment.k;
    // 입력 히트음(MIDI는 킷이 소리를 내므로 끔)
    if (this.config.hitSound && h.device !== 'midi') this.engine.hit(sampleFor(h.part), 1);
    if (tMs < this.collect.start) return; // 카운트인을 따라 친 탭: 무시
    this.judge.input({ time: tMs, part: h.part, velocity: h.velocity, articulation: h.articulation });
  }

  private loop(): void {
    cancelAnimationFrame(this.raf);
    const step = (perfNow: number) => {
      const st = this.sm.state;
      if (st !== 'countIn' && st !== 'playing' && st !== 'demo') return;
      const audioNow = this.engine.bridge.perfToAudio(perfNow);
      const tMs = this.nowMs(audioNow);
      const v = this.config?.alignment.v ?? 0;
      const firstMs = (this.frame!.firstNoteSec - this.frame!.tickZeroSec) * 1000;
      if (st === 'countIn' && tMs >= firstMs) this.sm.go('playing');
      // 판정 시한은 오디오 클록으로(rAF 시각을 판정에 쓰지 않는다): 지금 들어올 입력의 축 = now − k
      if (this.judge && this.config) this.judge.advance(this.nowMs() - this.config.alignment.k - ADVANCE_MARGIN_MS);
      const beat = this.beatTimes.findIndex((b, i) => tMs >= b && tMs < (this.beatTimes[i + 1] ?? firstMs));
      this.hooks.onFrame?.(tMs + v, st === 'demo' ? 'demo' : tMs < firstMs ? 'countIn' : 'playing', tMs < firstMs ? beat : null);
      const end = this.collect.end + ADVANCE_MARGIN_MS;
      if (tMs - (this.config?.alignment.k ?? 0) > end) {
        this.finish();
        return;
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private finish(): void {
    cancelAnimationFrame(this.raf);
    this.offHit?.();
    this.offHit = null;
    if (this.sm.state === 'demo') {
      this.engine.stop();
      this.sm.go('idle');
      return;
    }
    this.judge?.finish();
    this.sm.go('result');
    if (this.judge) this.hooks.onFinish?.(this.judge);
  }

  /** 사용자 중단 */
  quit(): void {
    const st = this.sm.state;
    if (st !== 'countIn' && st !== 'playing' && st !== 'demo') return;
    cancelAnimationFrame(this.raf);
    this.engine.stop();
    this.offHit?.();
    this.offHit = null;
    this.judge = null;
    this.sm.go('idle');
  }

  /** 외부 요인으로 끊김: 시도를 버린다(계측에 남기지 않음) */
  interrupt(): void {
    const st = this.sm.state;
    if (st !== 'countIn' && st !== 'playing' && st !== 'demo') return;
    cancelAnimationFrame(this.raf);
    this.engine.stop();
    this.offHit?.();
    this.offHit = null;
    this.judge = null;
    this.sm.go('interrupted');
    this.sm.go('idle');
  }

  /** 다음 시도를 위해 결과 상태에서 대기로 */
  reset(): void {
    if (this.sm.state === 'result') this.sm.go('idle');
  }

  /** 오디오 클록 시각(초)에 패턴 ms가 놓이는 곳 — 화면 표시용 */
  audioTimeOf(tMs: number): number {
    return this.audioAt(tMs);
  }
}

export function allParts(p: Pattern): DrumPart[] {
  return [...new Set(p.notes.filter((n) => !n.rest && n.part).map((n) => n.part as DrumPart))];
}

/** 결과 화면에서 다시 칠 구간을 제안: 실수가 가장 많은 마디(0부터) */
export function worstBar(results: NoteResult[], barMs: number, firstBarStartMs = 0): number | null {
  const counts = new Map<number, number>();
  for (const r of results) {
    if (r.grade === 'perfect' || r.grade === 'good') continue;
    const bar = Math.floor((r.t - firstBarStartMs) / barMs);
    counts.set(bar, (counts.get(bar) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [bar, c] of counts) if (best === null || c > (counts.get(best) ?? 0)) best = bar;
  return best;
}
