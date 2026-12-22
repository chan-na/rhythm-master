// 동적 오버레이 레이어(3.1): playhead, 음표머리 판정 표시, 과잉 입력 경고, 정밀 구간.
// 정적 악보(SVG)와 분리해 transform만 바꾼다 → 판정 점멸 때 VexFlow를 다시 그리지 않는다.
// 판정 표시는 색 + 모양 + 글자를 함께 쓴다(7.2 접근성).
import type { Grade } from '../judge/windows.ts';
import type { RenderResult } from './render.ts';

export const GRADE_MARK: Record<Grade | 'extra', { symbol: string; label: string; cls: string }> = {
  perfect: { symbol: '●', label: 'Perfect', cls: 'g-perfect' },
  good: { symbol: '◆', label: 'Good', cls: 'g-good' },
  'early-miss': { symbol: '▲', label: '너무 빠름', cls: 'g-early' },
  'late-miss': { symbol: '▼', label: '너무 늦음', cls: 'g-late' },
  miss: { symbol: '✕', label: 'Miss', cls: 'g-miss' },
  'wrong-part': { symbol: '⇄', label: '파트 착오', cls: 'g-wrong' },
  extra: { symbol: '⚠', label: '여기서 치면 안 돼요', cls: 'g-extra' },
};

export class ScoreOverlay {
  readonly root: HTMLElement;
  private readonly cursor: HTMLElement;
  private readonly marks: HTMLElement;
  private render: RenderResult | null = null;

  constructor(host: HTMLElement) {
    host.classList.add('score-host');
    this.root = document.createElement('div');
    this.root.className = 'score-overlay';
    this.root.setAttribute('aria-hidden', 'true');
    this.cursor = document.createElement('div');
    this.cursor.className = 'score-cursor';
    this.marks = document.createElement('div');
    this.marks.className = 'score-marks';
    this.root.append(this.marks, this.cursor);
    host.append(this.root);
  }

  /** 새 렌더 결과에 맞춘다(리사이즈마다 앵커를 다시 받는다). */
  attach(r: RenderResult): void {
    this.render = r;
    this.root.style.width = `${r.width}px`;
    this.root.style.height = `${r.height}px`;
    this.clear();
    this.setCursor(r.startX);
  }

  setCursor(x: number, visible = true): void {
    this.cursor.style.transform = `translateX(${x}px)`;
    this.cursor.style.opacity = visible ? '1' : '0';
  }

  clear(): void {
    this.marks.innerHTML = '';
  }

  /** 정밀 구간(간격 클램프 발동) 음표 아래에 띠를 깐다 */
  markPrecise(noteIndices: Iterable<number>): void {
    if (!this.render) return;
    const set = new Set(noteIndices);
    for (const h of this.render.noteHeads) {
      if (!set.has(h.noteIndex)) continue;
      const el = document.createElement('div');
      el.className = 'score-precise';
      el.style.transform = `translate(${h.x - 8}px, ${this.render.height - 14}px)`;
      el.title = '정밀 구간: 음표 간격이 좁아 판정 창이 좁아졌어요';
      this.marks.append(el);
    }
  }

  /** 음표머리 위에 판정 표시 */
  flashNote(noteIndex: number, grade: Grade, errMs: number | null, detail?: string): void {
    const h = this.render?.noteHeads.find((n) => n.noteIndex === noteIndex);
    if (!h) return;
    const g = GRADE_MARK[grade];
    const el = document.createElement('div');
    el.className = `score-mark ${g.cls}`;
    const dir = errMs === null || grade === 'perfect' ? '' : errMs < 0 ? ` ↑${Math.round(-errMs)}` : ` ↓${Math.round(errMs)}`;
    el.textContent = `${g.symbol}${dir}`;
    el.title = `${g.label}${detail ? ` · ${detail}` : ''}`;
    el.style.transform = `translate(${h.x}px, ${h.y}px)`;
    this.marks.append(el);
  }

  /** 과잉 입력: 커서 자리 위에 경고 */
  flashExtra(x: number): void {
    const g = GRADE_MARK.extra;
    const el = document.createElement('div');
    el.className = `score-mark ${g.cls}`;
    el.textContent = g.symbol;
    el.title = g.label;
    el.style.transform = `translate(${x}px, 6px)`;
    this.marks.append(el);
  }
}
