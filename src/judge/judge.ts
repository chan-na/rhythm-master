// 시도 하나의 판정(3.2, 3.2.5): 파트마다 엔진 하나, 파트 착오 짝짓기, 치지 않는 파트 입력 무시, 결과 합치기.
// 단일 성부 모드면 'all' 엔진 하나만 돈다.
import type { DrumPart, Pattern } from '../schema/types.ts';
import { type EngineEvent, type EngineOptions, PartEngine } from './engine.ts';
import { type Grade, type NoteWindow, type Preset, type PresetName, computeWindows } from './windows.ts';

export interface JudgeInput {
  /** ms, 패턴 tick 0 기준, k 보정 후 */
  time: number;
  part?: DrumPart;
  velocity?: number | null;
  articulation?: string;
}

export interface NoteResult {
  /** pattern.notes 인덱스 */
  index: number;
  tick: number;
  part?: DrumPart;
  value?: string;
  tags: string[];
  /** 목표 시각(ms) */
  t: number;
  grade: Grade;
  /** 음수 = 빠름. Miss는 null, late-miss·wrong-part는 값이 있다 */
  errMs: number | null;
  /** wrong-part일 때 실제로 친 파트 */
  hitPart?: DrumPart;
  hitArticulation?: string;
  /** MIDI 벨로시티(있을 때) */
  velocity?: number | null;
  /** 악보의 악센트(0 여림·1 보통·2 강) */
  accent?: 0 | 1 | 2;
  /** 정밀 구간(간격 클램프 발동) */
  precise: boolean;
  /** 결정된 시각(ms) — 화면 표시 순서용 */
  decidedAt: number;
}

export interface ExtraResult {
  atMs: number;
  part?: DrumPart;
  /** 가장 가까운 음표 tick(같은 파트) */
  nearestTick: number | null;
  errMs: number | null;
}

export type JudgeEvent =
  | { type: 'note'; result: NoteResult }
  | { type: 'extra'; extra: ExtraResult }
  | { type: 'off-part'; part?: DrumPart; atMs: number };

export interface JudgeOptions extends EngineOptions {
  bpm?: number;
  preset?: PresetName | Preset;
  /** 칠 파트(부분 연습). 비우면 모든 파트 */
  playParts?: DrumPart[];
  /** 파트 착오를 한 번의 Miss로 묶는다(기본). false면 두 번 감점(엔진 독립) */
  pairWrongPart?: boolean;
}

interface PendingExtra {
  input: number;
  time: number;
  part?: DrumPart;
  /** 짝지을 후보 음표(다른 파트) */
  candidate: { key: DrumPart | 'all'; seq: number } | null;
  /** 이미 정상 입력을 받아 후보에서 빠진 음표 */
  tried: Set<string>;
}

export class Judge {
  readonly windows: Map<DrumPart | 'all', NoteWindow[]>;
  readonly engines = new Map<DrumPart | 'all', PartEngine>();
  readonly mode: 'single' | 'parts';
  readonly playParts: Set<DrumPart> | null;
  private readonly inputs: JudgeInput[] = [];
  private readonly noteResults = new Map<string, NoteResult>();
  private readonly extras: ExtraResult[] = [];
  private readonly pendingExtras: PendingExtra[] = [];
  /** 짝지어진 입력 번호 → 음표 */
  private readonly pairedInputs = new Set<number>();
  private readonly pairedNotes = new Set<string>();
  offPartHits = 0;
  private readonly listeners: ((e: JudgeEvent) => void)[] = [];
  private readonly pairWrongPart: boolean;

  constructor(p: Pattern, opts: JudgeOptions = {}) {
    this.windows = computeWindows(p, opts.bpm ?? p.recommendedBpm, opts.preset ?? 'default');
    this.mode = this.windows.has('all') ? 'single' : 'parts';
    this.playParts = this.mode === 'parts' && opts.playParts?.length ? new Set(opts.playParts) : null;
    this.pairWrongPart = opts.pairWrongPart ?? true;
    const engineList: PartEngine[] = [];
    // 전체 d̂(파트 표본이 적을 때 씀): 모든 파트의 귀속 오차를 합친 이동 중앙값
    const globalDHat = () => {
      const all = engineList.flatMap((e) => e.attributedErrors().slice(-8));
      if (all.length === 0) return 0;
      const s = [...all].sort((a, b) => a - b);
      return s[s.length >> 1];
    };
    for (const [key, notes] of this.windows) {
      if (this.playParts && key !== 'all' && !this.playParts.has(key)) continue;
      const engine = new PartEngine(notes, { ...opts, dHatFallback: this.mode === 'parts' ? globalDHat : undefined });
      engine.on((e) => this.onEngineEvent(key, e));
      this.engines.set(key, engine);
      engineList.push(engine);
    }
  }

  on(fn: (e: JudgeEvent) => void): void {
    this.listeners.push(fn);
  }

  private emit(e: JudgeEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  private keyOf(key: DrumPart | 'all', seq: number): string {
    return `${key}#${seq}`;
  }

  /** 입력 하나(시간 순서대로 넣는다). */
  input(hit: JudgeInput): void {
    this.advance(hit.time, false);
    const id = this.inputs.length;
    this.inputs.push(hit);
    if (this.mode === 'single') {
      this.engines.get('all')!.input(hit.time, id);
      return;
    }
    if (!hit.part || !this.engines.has(hit.part)) {
      // 치지 않는 파트(부분 연습)나 매핑 없는 입력: 판정·감점 없음
      if (hit.part && this.windows.has(hit.part) && this.playParts && !this.playParts.has(hit.part)) {
        this.offPartHits++;
        this.emit({ type: 'off-part', part: hit.part, atMs: hit.time });
        return;
      }
      if (hit.part && !this.windows.has(hit.part)) {
        // 이 패턴에 없는 파트를 친 것: 과잉 입력이지만 다른 파트의 착오일 수 있다
        this.handleExtra(id, hit.time, hit.part);
        return;
      }
      this.offPartHits++;
      this.emit({ type: 'off-part', part: hit.part, atMs: hit.time });
      return;
    }
    this.engines.get(hit.part)!.input(hit.time, id);
  }

  /** now(ms)까지 시한 처리 */
  advance(now: number, inclusive = true): void {
    for (const e of this.engines.values()) e.advance(now, inclusive);
    this.flushPendingExtras(now);
  }

  finish(): void {
    for (const e of this.engines.values()) e.finish();
    this.flushPendingExtras(Infinity);
  }

  private onEngineEvent(key: DrumPart | 'all', e: EngineEvent): void {
    if (e.type === 'extra') {
      this.handleExtra(e.input, e.time, key === 'all' ? undefined : key);
      return;
    }
    if (e.type === 'final') {
      this.tryPairOnFinal(key, e.seq, e.at);
      return;
    }
    const w = this.windows.get(key)![e.seq];
    const hit = e.input !== undefined ? this.inputs[e.input] : undefined;
    const result: NoteResult = {
      index: w.index,
      tick: w.tick,
      part: w.part,
      value: w.value,
      tags: w.tags,
      t: w.t,
      grade: e.grade,
      errMs: e.errMs,
      velocity: hit?.velocity ?? null,
      accent: w.accent,
      hitArticulation: hit?.articulation,
      precise: w.precise,
      decidedAt: e.at,
    };
    this.noteResults.set(this.keyOf(key, e.seq), result);
    this.emit({ type: 'note', result });
    // 이 음표가 정상 입력을 받았으면, 이 음표를 기다리던 과잉 입력은 그대로 과잉
    if (e.grade !== 'miss') this.releaseExtrasWaitingOn(key, e.seq);
  }

  // ── 파트 착오 ─────────────────────────────────────
  private handleExtra(input: number, time: number, part?: DrumPart): void {
    if (this.mode === 'parts' && this.pairWrongPart && !this.pairedInputs.has(input)) {
      const tried = new Set<string>();
      const cand = this.findWrongPartCandidate(time, part, tried);
      if (cand) {
        // 표시를 미룬다: 후보 음표가 결정될 때까지
        this.pendingExtras.push({ input, time, part, candidate: cand, tried });
        return;
      }
    }
    this.commitExtra(time, part);
  }

  /** 다른 치는 파트의 미처리 음표 중, 입력 시각이 귀속 창 안이며 가장 가까운 것 */
  private findWrongPartCandidate(time: number, part: DrumPart | undefined, tried: Set<string>): { key: DrumPart; seq: number } | null {
    let best: { key: DrumPart; seq: number; dist: number } | null = null;
    for (const [key, engine] of this.engines) {
      if (key === 'all' || key === part) continue;
      engine.notes.forEach((n, seq) => {
        if (!engine.isOpen(seq) || this.pairedNotes.has(this.keyOf(key, seq)) || tried.has(this.keyOf(key, seq))) return;
        if (time < n.claimStart || time > n.claimEnd) return;
        if (this.pendingExtras.some((p) => p.candidate && p.candidate.key === key && p.candidate.seq === seq)) return;
        const dist = Math.abs(time - n.t);
        if (!best || dist < best.dist) best = { key, seq, dist };
      });
    }
    return best ? { key: (best as { key: DrumPart }).key, seq: (best as { seq: number }).seq } : null;
  }

  private tryPairOnFinal(key: DrumPart | 'all', seq: number, _at: number): void {
    const i = this.pendingExtras.findIndex((p) => p.candidate && p.candidate.key === key && p.candidate.seq === seq);
    if (i < 0) return;
    const pe = this.pendingExtras.splice(i, 1)[0];
    const engine = this.engines.get(key)!;
    if (engine.noteState(seq).grade !== 'miss') {
      this.commitExtra(pe.time, pe.part);
      return;
    }
    const w = this.windows.get(key)![seq];
    const err = pe.time - w.t;
    engine.markWrongPart(seq, err);
    this.pairedInputs.add(pe.input);
    this.pairedNotes.add(this.keyOf(key, seq));
    const prev = this.noteResults.get(this.keyOf(key, seq))!;
    const result: NoteResult = { ...prev, grade: 'wrong-part', errMs: err, hitPart: pe.part, decidedAt: Math.max(prev.decidedAt, _at) };
    this.noteResults.set(this.keyOf(key, seq), result);
    this.emit({ type: 'note', result });
  }

  private releaseExtrasWaitingOn(key: DrumPart | 'all', seq: number): void {
    for (let i = this.pendingExtras.length - 1; i >= 0; i--) {
      const p = this.pendingExtras[i];
      if (p.candidate && p.candidate.key === key && p.candidate.seq === seq) {
        // 그 음표는 정상 입력을 받았다 → 다른 후보가 있으면 계속 기다리고, 없으면 과잉 입력
        p.tried.add(this.keyOf(key, seq));
        const next = this.findWrongPartCandidate(p.time, p.part, p.tried);
        if (next) p.candidate = next;
        else {
          this.pendingExtras.splice(i, 1);
          this.commitExtra(p.time, p.part);
        }
      }
    }
  }

  private flushPendingExtras(now: number): void {
    // 후보 음표가 이미 정상 결정됐는데 남아 있는 것은 과잉으로(안전망)
    for (let i = this.pendingExtras.length - 1; i >= 0; i--) {
      const p = this.pendingExtras[i];
      if (!p.candidate) continue;
      const engine = this.engines.get(p.candidate.key)!;
      if (!engine.isOpen(p.candidate.seq) && engine.noteState(p.candidate.seq).grade !== 'miss') {
        this.pendingExtras.splice(i, 1);
        this.commitExtra(p.time, p.part);
      }
    }
    if (now === Infinity) {
      for (const p of this.pendingExtras.splice(0)) this.commitExtra(p.time, p.part);
    }
  }

  private commitExtra(time: number, part?: DrumPart): void {
    const list = this.windows.get(part ?? 'all') ?? [];
    let nearest: NoteWindow | null = null;
    for (const n of list) if (!nearest || Math.abs(n.t - time) < Math.abs(nearest.t - time)) nearest = n;
    const extra: ExtraResult = { atMs: time, part, nearestTick: nearest?.tick ?? null, errMs: nearest ? time - nearest.t : null };
    this.extras.push(extra);
    this.emit({ type: 'extra', extra });
  }

  // ── 결과 ──────────────────────────────────────────
  /** 치는 파트의 모든 judgeable 음표 결과(목표 시각 순) */
  notes(): NoteResult[] {
    const out: NoteResult[] = [];
    for (const [key, engine] of this.engines) {
      engine.notes.forEach((w, seq) => {
        out.push(
          this.noteResults.get(this.keyOf(key, seq)) ?? {
            index: w.index,
            tick: w.tick,
            part: w.part,
            value: w.value,
            tags: w.tags,
            t: w.t,
            grade: 'miss',
            errMs: null,
            precise: w.precise,
            decidedAt: Infinity,
          },
        );
      });
    }
    return out.sort((a, b) => a.t - b.t || (a.part ?? '').localeCompare(b.part ?? ''));
  }

  extraResults(): ExtraResult[] {
    return [...this.extras];
  }

  /** 판정에 들어간 입력 수(치지 않는 파트 입력 제외) */
  get inputCount(): number {
    return this.inputs.length - this.offPartHits;
  }

  /** 파트별 실시간 귀속 오차 */
  errorsByPart(): Map<DrumPart | 'all', number[]> {
    const out = new Map<DrumPart | 'all', number[]>();
    for (const [key, e] of this.engines) out.set(key, e.attributedErrors());
    return out;
  }

  inputList(): readonly JudgeInput[] {
    return this.inputs;
  }
}
