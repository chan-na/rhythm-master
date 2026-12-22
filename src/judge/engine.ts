// 단일 성부 판정 엔진(3.2). 파트 모드에서는 파트마다 하나씩 돈다(3.2.5).
//
// - 단조 귀속: cursor(아직 해소되지 않은 가장 앞 음표)보다 앞선 음표에는 귀속하지 않는다.
// - 후보 A(흡수: cursor가 missed·미흡수이고 h ≤ t + LATE_GRACE) / C(귀속: 귀속 창이 h를 포함하는 pending 중 가장 가까운 음표)
// - A·C 둘 다면 모호 → 1칸 보류. 다음 입력(비용 비교) 또는 t(C)+late(C) 경과(d̂ 보정 거리)로 해소.
// - 한 번의 실수는 한 번만 깎는다(early-miss / late-miss).
//
// 시각은 모두 ms, 패턴 tick 0 기준(목표 시각과 같은 축). 입력은 이미 마스터 클록 축으로 옮기고 k를 뺀 값이다.
import { type Grade, type NoteWindow, gradeFor } from './windows.ts';

export interface EngineOptions {
  /** 모호 해소 비용의 Miss/Extra 1건당 페널티(ms). 권장 200 */
  penaltyMs?: number;
  /** 보정 거리 차가 이 이상이면 보류 없이 즉시 해소(10장 튜닝) */
  immediateMs?: number;
  /** d̂ 창 크기(최근 비모호 귀속 수) */
  dHatWindow?: number;
  /** d̂ 지수 가중(최근일수록 무거움) */
  dHatDecay?: number;
  /** d̂ 바깥 공급자(파트 표본이 적을 때 전체 d̂를 쓰는 데 씀) */
  dHatFallback?: () => number;
  /** 파트 d̂를 쓰기 시작할 최소 표본 */
  dHatMinSamples?: number;
}

export type EngineEvent =
  | { type: 'note'; seq: number; grade: Grade; errMs: number | null; at: number; input?: number; ambiguous: boolean }
  /** 확정 Miss가 이제 흡수될 수 없게 됨(파트 착오 짝짓기에 쓰임) */
  | { type: 'final'; seq: number; at: number }
  | { type: 'extra'; input: number; time: number; at: number };

interface NoteState {
  status: 'pending' | 'hit' | 'missed';
  grade?: Grade;
  errMs: number | null;
  absorbed: boolean;
  resolved: boolean;
  input?: number;
}

interface Deferred {
  h: number;
  input: number;
  a: number;
  c: number;
}

/** 가중 중앙값 */
function weightedMedian(values: number[], weights: number[]): number {
  const idx = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const total = weights.reduce((x, y) => x + y, 0);
  let acc = 0;
  for (const i of idx) {
    acc += weights[i];
    if (acc >= total / 2) return values[i];
  }
  return values[idx[idx.length - 1]] ?? 0;
}

export class PartEngine {
  readonly notes: NoteWindow[];
  private readonly state: NoteState[];
  private cursor = 0;
  private deferred: Deferred | null = null;
  private readonly samples: number[] = [];
  private readonly opts: Required<Omit<EngineOptions, 'dHatFallback'>> & Pick<EngineOptions, 'dHatFallback'>;
  private now = -Infinity;
  private readonly listeners: ((e: EngineEvent) => void)[] = [];

  constructor(notes: NoteWindow[], opts: EngineOptions = {}) {
    this.notes = notes;
    this.state = notes.map(() => ({ status: 'pending', errMs: null, absorbed: false, resolved: false }));
    this.opts = {
      penaltyMs: opts.penaltyMs ?? 200,
      immediateMs: opts.immediateMs ?? 100,
      dHatWindow: opts.dHatWindow ?? 8,
      dHatDecay: opts.dHatDecay ?? 0.8,
      dHatMinSamples: opts.dHatMinSamples ?? 3,
      dHatFallback: opts.dHatFallback,
    };
  }

  on(fn: (e: EngineEvent) => void): void {
    this.listeners.push(fn);
  }

  private emit(e: EngineEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  /** 최근 비모호 귀속 errMs의 지수 가중 이동 중앙값 */
  get dHat(): number {
    if (this.samples.length < this.opts.dHatMinSamples && this.opts.dHatFallback) return this.opts.dHatFallback();
    if (this.samples.length === 0) return 0;
    const recent = this.samples.slice(-this.opts.dHatWindow);
    const w = recent.map((_, i) => this.opts.dHatDecay ** (recent.length - 1 - i));
    return weightedMedian(recent, w);
  }

  /** 비모호 귀속 표본 수 */
  get sampleCount(): number {
    return this.samples.length;
  }

  /** 지금까지의 귀속 errMs(실시간 값, 드리프트 감지용) */
  attributedErrors(): number[] {
    return this.state.filter((s) => s.errMs !== null && s.grade !== 'wrong-part').map((s) => s.errMs as number);
  }

  noteState(seq: number): Readonly<NoteState> {
    return this.state[seq];
  }

  /** 아직 해소되지 않은(흡수·귀속 가능) 음표인가: 파트 착오 짝짓기 후보 판정용 */
  isOpen(seq: number): boolean {
    const s = this.state[seq];
    return !s.resolved && (s.status === 'pending' || (s.status === 'missed' && !s.absorbed));
  }

  // ── 시간 진행 ─────────────────────────────────────
  /** now(ms)까지의 시한(miss 확정, 보류 해소, 흡수 창 만료)을 처리한다. */
  advance(now: number, inclusive = true): void {
    for (;;) {
      const next = this.nextDeadline();
      if (!next || next.at > now || (!inclusive && next.at === now)) break;
      next.run();
    }
    this.now = Math.max(this.now, now);
  }

  private nextDeadline(): { at: number; run: () => void } | null {
    let best: { at: number; run: () => void } | null = null;
    const consider = (at: number, run: () => void) => {
      if (!best || at < best.at) best = { at, run };
    };
    if (this.deferred) {
      const d = this.deferred;
      const c = this.notes[d.c];
      consider(c.t + c.late, () => this.resolveByTimeout(c.t + c.late));
    }
    // pending 음표의 miss 확정
    for (let i = this.cursor; i < this.notes.length; i++) {
      const s = this.state[i];
      if (s.status === 'pending' && !(this.deferred && this.deferred.c === i)) {
        const n = this.notes[i];
        consider(n.t + n.late, () => this.confirmMiss(i, n.t + n.late));
        break; // 목표 시각 순이므로 첫 pending만 보면 된다
      }
    }
    // cursor 음표의 흡수 창 만료
    const cs = this.state[this.cursor];
    if (cs && cs.status === 'missed' && !cs.absorbed && !(this.deferred && this.deferred.a === this.cursor)) {
      const n = this.notes[this.cursor];
      consider(n.absorbEnd, () => this.expireCursor(n.absorbEnd));
    }
    return best;
  }

  private confirmMiss(i: number, at: number): void {
    const s = this.state[i];
    s.status = 'missed';
    s.grade = 'miss';
    s.errMs = null;
    this.emit({ type: 'note', seq: i, grade: 'miss', errMs: null, at, ambiguous: false });
    this.moveCursor(at);
  }

  private expireCursor(at: number): void {
    const s = this.state[this.cursor];
    s.resolved = true;
    this.emit({ type: 'final', seq: this.cursor, at });
    this.moveCursor(at);
  }

  /** cursor를 첫 미해소 음표로 옮긴다. 지나는 길에 흡수 창이 이미 끝난 missed 음표는 final 처리. */
  private moveCursor(at: number): void {
    while (this.cursor < this.notes.length) {
      const s = this.state[this.cursor];
      if (s.resolved) {
        this.cursor++;
        continue;
      }
      if (s.status === 'missed' && !s.absorbed && this.notes[this.cursor].absorbEnd < at) {
        s.resolved = true;
        this.emit({ type: 'final', seq: this.cursor, at });
        this.cursor++;
        continue;
      }
      break;
    }
  }

  // ── 입력 ──────────────────────────────────────────
  /** 입력 하나. h = 입력 시각(ms), input = 입력 번호(기록용). */
  input(h: number, input: number): void {
    this.advance(h, false);
    if (this.deferred) this.resolveByNextInput(h);
    this.process(h, input);
    this.now = Math.max(this.now, h);
  }

  private candidates(h: number): { a: number | null; c: number | null } {
    let a: number | null = null;
    const cs = this.state[this.cursor];
    if (cs && cs.status === 'missed' && !cs.absorbed && !cs.resolved && h <= this.notes[this.cursor].absorbEnd) a = this.cursor;
    let c: number | null = null;
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.claimStart > h) break;
      if (this.state[i].status !== 'pending') continue;
      if (h <= n.claimEnd && (c === null || Math.abs(h - n.t) < Math.abs(h - this.notes[c].t))) c = i;
    }
    return { a, c };
  }

  private process(h: number, input: number): void {
    const { a, c } = this.candidates(h);
    if (a === null && c === null) {
      this.emit({ type: 'extra', input, time: h, at: h });
      return;
    }
    if (a !== null && c === null) {
      this.absorb(a, h, input, h, false);
      return;
    }
    if (a === null && c !== null) {
      this.claim(c, h, input, h, false);
      return;
    }
    // 모호
    const d = this.dHat;
    const da = Math.abs(h - this.notes[a!].t - d);
    const dc = Math.abs(h - this.notes[c!].t - d);
    if (Math.abs(da - dc) >= this.opts.immediateMs) {
      if (da < dc) this.absorb(a!, h, input, h, true);
      else this.claim(c!, h, input, h, true);
      return;
    }
    this.deferred = { h, input, a: a!, c: c! };
  }

  /** (ii) t(C)+late(C)까지 다음 입력이 없음 → d̂ 보정 거리가 가까운 쪽. 동률이면 C. */
  private resolveByTimeout(at: number): void {
    const { h, input, a, c } = this.deferred!;
    this.deferred = null;
    const d = this.dHat;
    const da = Math.abs(h - this.notes[a].t - d);
    const dc = Math.abs(h - this.notes[c].t - d);
    if (da < dc) this.absorb(a, h, input, at, true);
    else this.claim(c, h, input, at, true);
  }

  /** (i) 다음 입력 h2 도착 → 두 배정의 비용 비교 */
  private resolveByNextInput(h2: number): void {
    const { h, input, a, c } = this.deferred!;
    this.deferred = null;
    const d = this.dHat;
    const P = this.opts.penaltyMs;
    const nc = this.notes[c];
    // α: h → A 흡수, h2 → C
    const alpha = Math.abs(h - this.notes[a].t - d) + Math.abs(h2 - nc.t - d);
    // β: h → C 귀속, h2 → C 다음의 정상 처리(다음 후보 귀속 또는 extra)
    let next: number | null = null;
    for (let i = c + 1; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.claimStart > h2) break;
      if (this.state[i].status === 'pending' && h2 <= n.claimEnd && (next === null || Math.abs(h2 - n.t) < Math.abs(h2 - this.notes[next].t))) next = i;
    }
    const beta = Math.abs(h - nc.t - d) + (next === null ? P : Math.abs(h2 - this.notes[next].t - d));
    if (alpha < beta) this.absorb(a, h, input, h2, true);
    else this.claim(c, h, input, h2, true);
  }

  private absorb(i: number, h: number, input: number, at: number, ambiguous: boolean): void {
    const s = this.state[i];
    s.absorbed = true;
    s.resolved = true;
    s.grade = 'late-miss';
    s.errMs = h - this.notes[i].t;
    s.input = input;
    if (!ambiguous) this.samples.push(s.errMs);
    this.emit({ type: 'note', seq: i, grade: 'late-miss', errMs: s.errMs, at, input, ambiguous });
    this.moveCursor(at);
  }

  private claim(i: number, h: number, input: number, at: number, ambiguous: boolean): void {
    // 단조: i 앞의 미해소 음표는 이제 흡수될 수 없다
    for (let j = this.cursor; j < i; j++) {
      const s = this.state[j];
      if (s.resolved) continue;
      if (s.status === 'pending') {
        s.status = 'missed';
        s.grade = 'miss';
        this.emit({ type: 'note', seq: j, grade: 'miss', errMs: null, at, ambiguous: false });
      }
      s.resolved = true;
      this.emit({ type: 'final', seq: j, at });
    }
    const s = this.state[i];
    const err = h - this.notes[i].t;
    s.status = 'hit';
    s.resolved = true;
    s.errMs = err;
    s.grade = gradeFor(this.notes[i], err);
    s.input = input;
    if (!ambiguous) this.samples.push(err);
    this.emit({ type: 'note', seq: i, grade: s.grade, errMs: err, at, input, ambiguous });
    this.moveCursor(at);
  }

  /** 시도 끝: 남은 시한을 모두 처리한다(보류 해소, miss 확정, 흡수 창 만료). */
  finish(): void {
    this.advance(Infinity);
  }

  /** 다른 엔진(파트 착오)이 이 음표를 wrong-part로 가져갔음을 기록한다. */
  markWrongPart(seq: number, errMs: number): void {
    const s = this.state[seq];
    s.grade = 'wrong-part';
    s.errMs = errMs;
  }

  results(): { seq: number; grade: Grade; errMs: number | null; input?: number }[] {
    return this.state.map((s, seq) => ({ seq, grade: s.grade ?? 'miss', errMs: s.errMs, input: s.input }));
  }
}
