// 오디오 엔진: AudioContext(마스터 클록) + 킷 샘플 + 두 버스(시범·입력) + 스케줄러 + 클록 브리지.
// AudioContext는 사용자 첫 제스처에서 만들고 resume한다(모바일 오디오 언락).
import { ClockBridge } from './clock.ts';
import { KIT_SAMPLES, type KitSample, synthesize } from './kit.ts';
import { LookaheadScheduler, type ScheduledSound } from './scheduler.ts';

export type InterruptReason = 'suspended' | 'hidden';

export interface EngineOptions {
  /** 시범음 버스: 입력음보다 한 단계 작게, 스테레오 한쪽으로(3.3) */
  demoGain?: number;
  demoPan?: number;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly bridge: ClockBridge;
  readonly scheduler: LookaheadScheduler;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly demoBus: GainNode;
  private readonly inputBus: GainNode;
  private readonly interruptListeners = new Set<(why: InterruptReason) => void>();

  /** 첫 제스처 안에서 불러야 한다. */
  static async create(opts: EngineOptions = {}): Promise<AudioEngine> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const engine = new AudioEngine(ctx, opts);
    await ctx.resume();
    engine.loadKit();
    engine.bridge.anchor();
    return engine;
  }

  private constructor(ctx: AudioContext, opts: EngineOptions) {
    this.ctx = ctx;
    this.bridge = new ClockBridge(ctx, performance);
    this.scheduler = new LookaheadScheduler(ctx, (s, when) => this.playAt(s, when), undefined, {
      onWake: () => this.bridge.sample(),
    });
    const master = ctx.createDynamicsCompressor();
    master.connect(ctx.destination);
    this.inputBus = ctx.createGain();
    this.inputBus.connect(master);
    this.demoBus = ctx.createGain();
    this.demoBus.gain.value = opts.demoGain ?? 0.7;
    const pan = ctx.createStereoPanner();
    pan.pan.value = opts.demoPan ?? -0.3;
    this.demoBus.connect(pan).connect(master);

    // 전화·백그라운드 전환 등으로 오디오가 멈추면 시도를 interrupted로 버린다(7.1).
    ctx.addEventListener('statechange', () => {
      if (ctx.state !== 'running') this.emitInterrupt('suspended');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.emitInterrupt('hidden');
    });
  }

  /** 킷 샘플을 합성해 메모리에 올린다(사전 디코드와 같은 효과). */
  loadKit(): void {
    for (const name of KIT_SAMPLES) {
      const data = synthesize(name, this.ctx.sampleRate);
      const buf = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
      buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.buffers.set(name, buf);
    }
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** 소리를 오디오 클록 when(초)에 예약한다. 스케줄러가 쓰는 유일한 발음 경로. */
  playAt(s: ScheduledSound, when: number): void {
    const buf = this.buffers.get(s.sound);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = s.gain ?? 1;
    src.connect(g).connect(s.bus === 'input' ? this.inputBus : this.demoBus);
    src.start(Math.max(when, this.ctx.currentTime));
  }

  /** 사용자 입력음: 지금 바로 친 파트의 소리 */
  hit(sound: KitSample | string, gain = 1): void {
    this.playAt({ at: 0, sound, bus: 'input', gain }, this.ctx.currentTime);
  }

  /** 소리 목록을 지금부터 delay초 뒤를 0으로 놓고 예약 재생한다. 시작 시각(오디오 클록)을 돌려준다. */
  start(sounds: Iterable<ScheduledSound>, delay = 0.1): number {
    const t0 = this.ctx.currentTime + delay;
    this.scheduler.start(sounds, t0);
    return t0;
  }

  stop(): void {
    this.scheduler.stop();
  }

  onInterrupt(fn: (why: InterruptReason) => void): () => void {
    this.interruptListeners.add(fn);
    return () => this.interruptListeners.delete(fn);
  }

  private emitInterrupt(why: InterruptReason): void {
    this.scheduler.stop();
    for (const fn of this.interruptListeners) fn(why);
  }

  /** 출력 지연 보조 신호(판정에 쓰지 않는다, 3.2.2). 모르면 null. */
  get outputLatency(): number | null {
    const v = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency;
    return typeof v === 'number' && v > 0 ? v : null;
  }
}
