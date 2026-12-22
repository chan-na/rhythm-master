// 악보 렌더(구현 순서 5): 악보 데이터(schema/score.ts) → VexFlow SVG + 앵커 x 좌표.
// - VexFlow는 정확한 버전으로 핀한다(5.12.0). 앵커 추출이 좌표 API에 직접 기대기 때문이다(8장).
// - 항상 한 시스템(줄바꿈 없음). 폭이 모자라면 축소하고, 최소 가독 크기 아래면 가로 모드를 권한다(7장).
// - 앵커 x는 바운딩박스 왼쪽이 아니라 음표머리 중심, 쉼표는 기호 중심(8장).
// - 정적 레이어: 문제 로드·리사이즈에서만 다시 그린다. 커서·판정 표시는 오버레이(playhead.ts)가 맡는다.
import {
  Annotation,
  Articulation,
  Beam,
  Dot,
  Formatter,
  ModifierPosition,
  Parenthesis,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
} from 'vexflow/bravura';
import type { Anchor } from '../schema/derive.ts';
import type { Score, ScoreEntry, ScoreVoice } from '../schema/score.ts';

/** 오선 간격(px) 기준 최소 가독 배율. 기본 간격 10px × 0.65 = 6.5px */
export const MIN_SCALE = 0.65;
const STAVE_HEIGHT = 150;
/** 발 성부(아래 기둥) 잇단음표 괄호가 보표 아래로 내려갈 때 더하는 높이 */
const BOTTOM_TUPLET_ROOM = 40;
const STAVE_TOP = 40;
const FIRST_BAR_EXTRA = 70; // 음자리표·박자표 자리
const BAR_PADDING = 24;

export interface RenderedAnchor extends Anchor {
  /** 컨테이너 기준 x(px, 축소 반영) */
  x: number;
}

export interface RenderedNote {
  /** pattern.notes 인덱스 */
  noteIndex: number;
  tick: number;
  x: number;
  y: number;
}

export interface RenderResult {
  svg: SVGSVGElement;
  width: number;
  height: number;
  scale: number;
  /** 줄이 너무 좁아 최소 가독 크기 아래로 내려감 → 가로 모드 권유 */
  tooNarrow: boolean;
  /** 커서 궤적(앵커 목록). 쉼표·tie 연속음·마디선 포함 */
  anchors: RenderedAnchor[];
  /** 음표머리 위치(판정 표시용, 음표마다) */
  noteHeads: RenderedNote[];
  /** 첫 음표 앞의 시작 x(카운트인 동안 커서가 기다리는 자리) */
  startX: number;
}

export interface RenderOptions {
  width: number;
  /** 흐리게 표시할 파트 인덱스(부분 연습에서 앱이 연주하는 파트) */
  dimNoteIndices?: Set<number>;
  /** 스티킹 표시 */
  showSticking?: boolean;
}

function timeSigOf(score: Score): string {
  return score.timeSignature;
}

function buildNote(e: ScoreEntry, v: ScoreVoice, dim: Set<number> | undefined, sticking: boolean): StaveNote {
  const note = new StaveNote({
    keys: e.heads.map((h) => h.key),
    duration: e.duration,
    clef: 'percussion',
    stemDirection: v.stem === 'up' ? 1 : -1,
    alignCenter: false,
  });
  if (e.dots) Dot.buildAndAttach([note], { all: true });
  if (!e.rest) {
    if (e.accent === 2) note.addModifier(new Articulation('a>').setPosition(v.stem === 'up' ? 3 : 4));
    e.heads.forEach((h, i) => {
      if (h.ghost) {
        note.addModifier(new Parenthesis(ModifierPosition.LEFT), i);
        note.addModifier(new Parenthesis(ModifierPosition.RIGHT), i);
      }
      if (h.part === 'hihat' && h.articulation === 'open') note.addModifier(new Articulation('ah').setPosition(3), i);
    });
    if (sticking && e.sticking) note.addModifier(new Annotation(e.sticking).setVerticalJustification(Annotation.VerticalJustify.TOP));
  }
  if (dim && e.heads.every((h) => dim.has(h.noteIndex))) note.setStyle({ fillStyle: '#9a9aa0', strokeStyle: '#9a9aa0' });
  return note;
}

/** 악보를 container 안에 그린다. 이전 내용은 지운다. */
export function renderScore(container: HTMLElement, score: Score, opts: RenderOptions): RenderResult {
  container.innerHTML = '';
  const m = score.meter;
  const bars = score.bars;

  // 1) 마디마다 VexFlow 음표·성부를 만든다.
  type BarData = { voices: Voice[]; notesByVoice: StaveNote[][] };
  const barData: BarData[] = Array.from({ length: bars }, () => ({ voices: [], notesByVoice: [] }));
  /** entry → StaveNote (성부별) */
  const staveNotes: StaveNote[][] = score.voices.map(() => []);
  score.voices.forEach((v, vi) => {
    for (let b = 0; b < bars; b++) {
      const entries = v.entries.filter((e) => e.bar === b);
      const notes = entries.map((e) => buildNote(e, v, opts.dimNoteIndices, opts.showSticking ?? true));
      entries.forEach((e, k) => (staveNotes[vi][v.entries.indexOf(e)] = notes[k]));
      if (notes.length === 0) continue;
      const voice = new Voice({ numBeats: m.sig.numerator, beatValue: m.sig.denominator }).setMode(Voice.Mode.SOFT);
      voice.addTickables(notes);
      barData[b].voices.push(voice);
      barData[b].notesByVoice.push(notes);
    }
  });

  // 2) 잇단음표·빔은 포맷 전에 만든다(빔이 기둥 방향을 정한다).
  const tuplets: Tuplet[] = [];
  const beams: Beam[] = [];
  score.voices.forEach((v, vi) => {
    for (const t of v.tuplets) {
      const notes = t.entries.map((i) => staveNotes[vi][i]);
      tuplets.push(new Tuplet(notes, { numNotes: t.num, notesOccupied: t.den, ratioed: false, location: v.stem === 'up' ? Tuplet.LOCATION_TOP : Tuplet.LOCATION_BOTTOM, bracketed: notes.some((n) => n.isRest()) || !v.beams.some((b) => t.entries.every((i) => b.includes(i))) }));
    }
    for (const b of v.beams) beams.push(new Beam(b.map((i) => staveNotes[vi][i])));
  });

  // 3) 마디 폭: 최소 폭 비율로 나눈다.
  const minWidths = barData.map((bd) => {
    if (bd.voices.length === 0) return 60;
    const f = new Formatter();
    f.joinVoices(bd.voices);
    return f.preCalculateMinTotalWidth(bd.voices) + BAR_PADDING;
  });
  const natural = minWidths.reduce((a, b) => a + b, 0) * 1.2 + FIRST_BAR_EXTRA + 20;
  const scale = Math.min(1, opts.width / natural);
  const tooNarrow = scale < MIN_SCALE;
  const useScale = Math.max(scale, MIN_SCALE);
  // 넓으면 폭을 채우고, 좁으면 축소하고, 최소 크기 아래면 자연 폭 그대로(가로 스크롤 + 가로 모드 권유)
  const logicalWidth = tooNarrow ? natural : opts.width / useScale;
  const renderer = new Renderer(container as HTMLDivElement, Renderer.Backends.SVG);
  const height = STAVE_HEIGHT + (score.voices.some((v) => v.stem === 'down' && v.tuplets.length > 0) ? BOTTOM_TUPLET_ROOM : 0);
  renderer.resize(Math.round(logicalWidth * useScale), Math.round(height * useScale));
  const ctx = renderer.getContext();
  ctx.scale(useScale, useScale);

  const totalMin = minWidths.reduce((a, b) => a + b, 0);
  const avail = logicalWidth - FIRST_BAR_EXTRA - 20;
  let x = 10;
  const staves: Stave[] = [];
  barData.forEach((bd, b) => {
    const w = (minWidths[b] / totalMin) * avail + (b === 0 ? FIRST_BAR_EXTRA : 0);
    const stave = new Stave(x, STAVE_TOP, w);
    if (b === 0) stave.addClef('percussion').addTimeSignature(timeSigOf(score));
    stave.setContext(ctx).draw();
    staves.push(stave);
    if (bd.voices.length) {
      new Formatter().joinVoices(bd.voices).formatToStave(bd.voices, stave);
      for (const voice of bd.voices) voice.draw(ctx, stave);
    }
    x += w;
  });
  for (const b of beams) b.setContext(ctx).draw();
  for (const t of tuplets) t.setContext(ctx).draw();
  score.voices.forEach((v, vi) => {
    for (const tie of v.ties) {
      new StaveTie({
        firstNote: staveNotes[vi][tie.from],
        lastNote: staveNotes[vi][tie.to],
        firstIndexes: tie.heads.map((h) => h[0]),
        lastIndexes: tie.heads.map((h) => h[1]),
      })
        .setContext(ctx)
        .draw();
    }
  });

  // 4) 앵커: 열(tick)마다 음표머리 중심 x. 여러 성부가 같은 tick이면 첫 성부 것.
  const colX = new Map<number, number>();
  const noteHeads: RenderedNote[] = [];
  score.voices.forEach((v, vi) => {
    v.entries.forEach((e, i) => {
      const n = staveNotes[vi][i];
      const cx = e.rest ? n.getAbsoluteX() + n.getWidth() / 2 : (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2;
      if (!colX.has(e.tick)) colX.set(e.tick, cx);
      if (!e.rest) {
        const ys = n.getYs();
        e.heads.forEach((h, k) => noteHeads.push({ noteIndex: h.noteIndex, tick: e.tick, x: cx * useScale, y: (ys[k] ?? ys[0]) * useScale }));
      }
    });
  });
  const anchors: RenderedAnchor[] = score.anchors.map((a) => {
    if (a.kind === 'barline') {
      const b = Math.round(a.tick / m.barTicks) - 1;
      const st = staves[b];
      return { ...a, x: (st.getX() + st.getWidth()) * useScale };
    }
    return { ...a, x: (colX.get(a.tick) ?? 0) * useScale };
  });
  const firstStave = staves[0];
  const startX = firstStave.getNoteStartX() * useScale;

  const svg = container.querySelector('svg') as SVGSVGElement;
  svg.setAttribute('role', 'img');
  // 스티킹(R/L)은 빔·기둥과 겹치지 않게 맨 위 한 줄에 맞춘다
  const sticks = [...svg.querySelectorAll<SVGTextElement>('.vf-annotation text')];
  if (sticks.length) {
    const top = Math.min(...sticks.map((t) => Number(t.getAttribute('y'))));
    for (const t of sticks) t.setAttribute('y', String(top));
  }
  return { svg, width: logicalWidth * useScale, height: height * useScale, scale: useScale, tooNarrow, anchors, noteHeads, startX };
}
