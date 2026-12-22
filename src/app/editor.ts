// '내 패턴' 그리드 에디터(6.5). 파트 × 칸 격자를 눌러 패턴을 만들고, 같은 검증기(I1~I19)를 통과하면
// course "custom"으로 이 기기에만 저장한다. 공유는 없고, 진도·별점에는 들어가지 않는다(계측·진단에는 들어간다).
import { autoLayering, grid, gridOf } from '../content/author.ts';
import { PARTS } from '../schema/constants.ts';
import { meterOf } from '../schema/derive.ts';
import { annotatePattern } from '../schema/infer.ts';
import { buildScore } from '../schema/score.ts';
import type { BeatUnit, DrumPart, Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';
import { renderScore } from '../score/render.ts';

export interface EditorOptions {
  existing?: Pattern;
  save: (p: Pattern) => Promise<void>;
  practice: (p: Pattern) => void;
  back: () => void;
}

const SIGS: { ts: string; beatUnit?: BeatUnit; label: string }[] = [
  { ts: '4/4', label: '4/4' },
  { ts: '3/4', label: '3/4' },
  { ts: '2/4', label: '2/4' },
  { ts: '6/8', beatUnit: 'dotted-quarter', label: '6/8' },
  { ts: '12/8', beatUnit: 'dotted-quarter', label: '12/8' },
];

const STEPS = [
  { step: 120, label: '16분' },
  { step: 240, label: '8분' },
  { step: 160, label: '셋잇단 8분' },
];

/** 위에서 아래로: 손(심벌 → 북) → 발 */
const ROW_ORDER: DrumPart[] = ['crash', 'ride', 'hihat', 'tom-high', 'snare', 'tom-mid', 'tom-floor', 'hihat-foot', 'kick'];

/** 칸을 누를 때 도는 기호 */
const CYCLE: Partial<Record<DrumPart, string[]>> = {
  hihat: ['-', 'x', 'o', 'X', 'g'],
  snare: ['-', 'x', 'X', 'g', 'c'],
  ride: ['-', 'x', 'b', 'X'],
};
const DEFAULT_CYCLE = ['-', 'x', 'X', 'g'];
const SHOW: Record<string, string> = { '-': '', x: '●', X: '▲', g: '(●)', o: '○', c: '⊗', b: '◇' };
const SHOW_LABEL: Record<string, string> = { '-': '쉼', x: '침', X: '강세', g: '고스트', o: '오픈', c: '크로스스틱', b: '벨' };

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

interface State {
  title: string;
  sig: number;
  bars: number;
  step: number;
  bpm: number;
  parts: DrumPart[];
  cells: Partial<Record<DrumPart, string[]>>;
}

function initial(existing?: Pattern): State {
  if (existing) {
    const g = gridOf(existing);
    const sig = Math.max(0, SIGS.findIndex((s) => s.ts === existing.timeSignature));
    if (g) {
      const parts = ROW_ORDER.filter((p) => g.parts[p]);
      const cells: State['cells'] = {};
      for (const p of parts) cells[p] = g.parts[p]!.split('');
      return { title: existing.title ?? '', sig, bars: existing.bars, step: g.step, bpm: existing.recommendedBpm, parts, cells };
    }
  }
  return { title: '', sig: 0, bars: 1, step: 120, bpm: 80, parts: ['hihat', 'snare', 'kick'], cells: {} };
}

/** 상태 → 패턴(검증 전). 친 칸이 없으면 null */
export function patternFromState(s: State, id: string): Pattern | null {
  const sig = SIGS[s.sig];
  const head = { timeSignature: sig.ts, beatUnit: sig.beatUnit, bars: s.bars };
  const m = meterOf({ id, ...head, recommendedBpm: s.bpm, notes: [] })!;
  const cells = (m.barTicks * s.bars) / s.step;
  const parts: Partial<Record<DrumPart, string>> = {};
  for (const p of s.parts) {
    const row = Array.from({ length: cells }, (_, i) => s.cells[p]?.[i] ?? '-');
    if (row.some((c) => c !== '-')) parts[p] = row.join('');
  }
  const used = Object.keys(parts) as DrumPart[];
  if (used.length === 0) return null;
  const notes = grid({ step: s.step, parts }, head);
  const p: Pattern = {
    id,
    course: 'custom',
    title: s.title.trim() || '내 패턴',
    timeSignature: sig.ts,
    ...(sig.beatUnit ? { beatUnit: sig.beatUnit } : {}),
    bars: s.bars,
    pickupTicks: 0,
    recommendedBpm: s.bpm,
    tempos: [...new Set([Math.max(30, s.bpm - 20), Math.max(30, s.bpm - 10), s.bpm, s.bpm + 10])],
    notes,
  };
  const layering = autoLayering(ROW_ORDER.filter((x) => used.includes(x)).sort((a, b) => PARTS[a].voice - PARTS[b].voice));
  if (layering) p.layering = layering;
  return p;
}

export function openEditor(root: HTMLElement, opts: EditorOptions): void {
  const s = initial(opts.existing);
  const id = opts.existing?.id ?? `custom-${Date.now().toString(36)}`;
  let current: Pattern | null = null;

  root.innerHTML = `
    <div class="editor">
      <header class="p-head">
        <button type="button" class="back">← 목록</button>
        <div class="p-title"><b>내 패턴</b> · ${opts.existing ? '고치기' : '새로 만들기'}</div>
      </header>
      <p class="note">레슨에서 받은 비트나 곡의 한 구간을 칸을 눌러 적어요. 칸을 누를 때마다 기호가 바뀌어요(침 → 다른 주법 → 강세 → 고스트 → 쉼). 이 기기에만 저장되고, 별점·진도에는 들어가지 않아요.</p>
      <div class="p-controls">
        <label>이름 <input type="text" id="e-title" maxlength="40" value="${esc(s.title)}" placeholder="내 패턴" /></label>
        <label>박자 <select id="e-sig">${SIGS.map((x, i) => `<option value="${i}" ${i === s.sig ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <label>마디 <select id="e-bars">${[1, 2, 3, 4].map((n) => `<option ${n === s.bars ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>칸 <select id="e-step">${STEPS.map((x) => `<option value="${x.step}" ${x.step === s.step ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <label>템포 <input type="number" id="e-bpm" min="30" max="240" value="${s.bpm}" /></label>
      </div>
      <fieldset class="e-parts"><legend>쓰는 파트</legend>${ROW_ORDER.map((p) => `<label><input type="checkbox" value="${p}" ${s.parts.includes(p) ? 'checked' : ''} /> ${PARTS[p].label}</label>`).join(' ')}</fieldset>
      <div class="e-grid-wrap"><table class="e-grid" id="e-grid"></table></div>
      <div id="e-msg" class="note" role="status"></div>
      <div class="score-wrap"><div id="e-score" class="score"></div></div>
      <div class="row">
        <button type="button" id="e-practice" class="primary">저장하고 연습하기</button>
        <button type="button" id="e-save">저장</button>
      </div>
    </div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const sig = () => SIGS[s.sig];

  const drawGrid = () => {
    const m = meterOf({ id, timeSignature: sig().ts, beatUnit: sig().beatUnit, bars: s.bars, recommendedBpm: 60, notes: [] })!;
    const total = (m.barTicks * s.bars) / s.step;
    const rows = ROW_ORDER.filter((p) => s.parts.includes(p));
    const beatStartCells = new Set<number>();
    const barStartCells = new Set<number>();
    for (let b = 0; b < s.bars; b++) {
      barStartCells.add((b * m.barTicks) / s.step);
      for (const bs of m.beatStarts) beatStartCells.add((b * m.barTicks + bs) / s.step);
    }
    $('#e-grid').innerHTML = rows
      .map((p) => {
        const row = s.cells[p] ?? [];
        const tds = Array.from({ length: total }, (_, i) => {
          const c = row[i] ?? '-';
          const cls = [barStartCells.has(i) ? 'bar' : beatStartCells.has(i) ? 'beat' : '', c !== '-' ? 'on' : ''].join(' ').trim();
          return `<td><button type="button" class="${cls}" data-part="${p}" data-i="${i}" aria-label="${PARTS[p].label} ${i + 1}번째 칸: ${SHOW_LABEL[c] ?? c}">${SHOW[c] ?? c}</button></td>`;
        }).join('');
        return `<tr><th scope="row">${PARTS[p].label}</th>${tds}</tr>`;
      })
      .join('');
  };

  const refresh = () => {
    const msg = $('#e-msg');
    const scoreEl = $('#e-score');
    current = null;
    let p: Pattern | null = null;
    try {
      p = patternFromState(s, id);
    } catch (e) {
      msg.textContent = (e as Error).message;
      scoreEl.innerHTML = '';
      return;
    }
    if (!p) {
      msg.textContent = '칸을 눌러 음표를 넣어 보세요.';
      scoreEl.innerHTML = '';
      return;
    }
    const r = validatePattern(p);
    if (!r.ok) {
      msg.textContent = r.errors.map((e) => e.message).join(' ');
      scoreEl.innerHTML = '';
      return;
    }
    current = annotatePattern(p);
    msg.textContent = '';
    try {
      renderScore(scoreEl, buildScore(current), { width: Math.max(320, scoreEl.clientWidth || 800) });
    } catch (e) {
      msg.textContent = `악보를 그리지 못했어요: ${(e as Error).message}`;
    }
  };

  $('#e-grid').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest('button');
    if (!b) return;
    const p = b.dataset.part as DrumPart;
    const i = Number(b.dataset.i);
    const cyc = CYCLE[p] ?? DEFAULT_CYCLE;
    const row = (s.cells[p] ??= []);
    const cur = row[i] ?? '-';
    row[i] = cyc[(cyc.indexOf(cur) + 1) % cyc.length];
    drawGrid();
    refresh();
  });
  $('#e-title').addEventListener('input', (e) => {
    s.title = (e.target as HTMLInputElement).value;
    refresh();
  });
  const remap = (oldStep: number) => {
    // 칸 크기를 바꾸면 같은 tick에 있던 칸만 옮긴다(맞는 칸이 없으면 버린다)
    for (const p of Object.keys(s.cells) as DrumPart[]) {
      const row = s.cells[p]!;
      const next: string[] = [];
      row.forEach((c, i) => {
        const t = i * oldStep;
        if (c !== '-' && t % s.step === 0) next[t / s.step] = c;
      });
      s.cells[p] = Array.from(next, (c) => c ?? '-');
    }
  };
  $('#e-sig').addEventListener('change', (e) => {
    s.sig = Number((e.target as HTMLSelectElement).value);
    if (s.step === 160 && sig().ts.endsWith('/8')) {
      remap(160);
      s.step = 240;
      ($('#e-step') as HTMLSelectElement).value = '240';
    }
    drawGrid();
    refresh();
  });
  $('#e-bars').addEventListener('change', (e) => {
    s.bars = Number((e.target as HTMLSelectElement).value);
    drawGrid();
    refresh();
  });
  $('#e-step').addEventListener('change', (e) => {
    const old = s.step;
    s.step = Number((e.target as HTMLSelectElement).value);
    if (s.step === 160 && sig().ts.endsWith('/8')) {
      $('#e-msg').textContent = '셋잇단 칸은 4분음표 박자(4/4·3/4·2/4)에서만 써요.';
      s.step = old;
      (e.target as HTMLSelectElement).value = String(old);
      return;
    }
    remap(old);
    drawGrid();
    refresh();
  });
  $('#e-bpm').addEventListener('change', (e) => {
    const v = Math.round(Number((e.target as HTMLInputElement).value));
    s.bpm = Math.min(240, Math.max(30, Number.isFinite(v) ? v : 80));
    (e.target as HTMLInputElement).value = String(s.bpm);
    refresh();
  });
  root.querySelectorAll<HTMLInputElement>('.e-parts input').forEach((cb) =>
    cb.addEventListener('change', () => {
      s.parts = [...root.querySelectorAll<HTMLInputElement>('.e-parts input:checked')].map((x) => x.value as DrumPart);
      drawGrid();
      refresh();
    }),
  );
  $('.back').addEventListener('click', () => opts.back());
  const saveThen = async (after: (p: Pattern) => void) => {
    if (!current) {
      $('#e-msg').textContent ||= '저장할 수 있는 패턴이 아직 없어요.';
      return;
    }
    const p = current;
    await opts.save(p);
    after(p);
  };
  $('#e-save').addEventListener('click', () => void saveThen(() => opts.back()));
  $('#e-practice').addEventListener('click', () => void saveThen((p) => opts.practice(p)));

  drawGrid();
  refresh();
}
