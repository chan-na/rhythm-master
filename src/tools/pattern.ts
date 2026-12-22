// 내부 패턴 도구(6.5): JSON 입력 → 불변식 검증 + value·tags 추론 + 파트 × 시간 격자 미리보기.
// 재생은 구현 순서 2의 오디오 엔진(lookahead 스케줄러), 악보는 구현 순서 5의 VexFlow 렌더 + playhead 오버레이.
import '../style.css';
import './pattern.css';
import type { AudioEngine } from '../audio/engine.ts';
import { attemptFrame, demoSounds } from '../audio/timeline.ts';
import { PATTERNS } from '../content/index.ts';
import '../score/score.css';
import { computeWindows } from '../judge/windows.ts';
import { buildScore } from '../schema/score.ts';
import { ScoreOverlay } from '../score/overlay.ts';
import { type TimedAnchor, playheadX, timeAnchors } from '../score/playhead.ts';
import { type RenderResult, renderScore } from '../score/render.ts';
import { PARTS } from '../schema/constants.ts';
import { columnsByVoice, judgeableNotes, meterOf, modeOf } from '../schema/derive.ts';
import { annotatePattern } from '../schema/infer.ts';
import type { Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';

const root = document.querySelector<HTMLElement>('#tool')!;
root.innerHTML = `
  <header class="tool-head">
    <h1>패턴 도구</h1>
    <p>패턴 JSON을 붙여 넣으면 불변식 I1~I19를 검사하고, value·tags를 추론하고, 격자로 보여줘요.</p>
  </header>
  <div class="tool-grid">
    <section>
      <label>예시 불러오기
        <select id="sample"><option value="">— 고르기 —</option>${PATTERNS.map((p) => `<option value="${p.id}">${p.id} ${p.title ?? ''}</option>`).join('')}</select>
      </label>
      <textarea id="src" spellcheck="false" aria-label="패턴 JSON"></textarea>
      <div class="row">
        <button id="check" type="button">검사</button>
        <button id="fill" type="button">value·tags 채우기</button>
      </div>
      <div class="row play">
        <button id="play" type="button">▶ 들어 보기</button>
        <label>BPM <input id="bpm" type="number" min="20" max="300" step="1" /></label>
        <label><input id="metro" type="checkbox" checked /> 메트로놈</label>
        <label><input id="loop" type="checkbox" /> 반복</label>
      </div>
    </section>
    <section>
      <div id="result" aria-live="polite"></div>
      <div id="score"></div>
      <p id="landscape" class="landscape-hint" hidden>이 패턴은 화면이 좁아 악보가 작아져요. 가로로 돌려 보세요.</p>
      <div id="grid"></div>
    </section>
  </div>
`;

const src = root.querySelector<HTMLTextAreaElement>('#src')!;
const result = root.querySelector<HTMLElement>('#result')!;
const grid = root.querySelector<HTMLElement>('#grid')!;
const sample = root.querySelector<HTMLSelectElement>('#sample')!;
const scoreHost = root.querySelector<HTMLElement>('#score')!;
const landscape = root.querySelector<HTMLElement>('#landscape')!;
const overlay = new ScoreOverlay(scoreHost);
let rendered: RenderResult | null = null;
let shown: Pattern | null = null;

/** 악보를 다시 그린다(문제 전환·리사이즈에서만). 앵커는 캐시하지 않는다. */
function drawScore(p: Pattern): void {
  shown = p;
  try {
    const svgHost = scoreHost.querySelector<HTMLElement>('.svg-host') ?? scoreHost.insertBefore(document.createElement('div'), overlay.root);
    svgHost.className = 'svg-host';
    rendered = renderScore(svgHost, buildScore(p), { width: Math.max(280, scoreHost.clientWidth || 800) });
    overlay.attach(rendered);
    const precise = [...computeWindows(p).values()].flat().filter((w) => w.precise).map((w) => w.index);
    overlay.markPrecise(precise);
    landscape.hidden = !rendered.tooNarrow;
  } catch (e) {
    scoreHost.querySelector('.svg-host')?.replaceChildren();
    rendered = null;
    result.insertAdjacentHTML('beforeend', `<p class="bad">악보를 그리지 못했어요: ${esc((e as Error).message)}</p>`);
  }
}

let resizeTimer: ReturnType<typeof setTimeout> | null = null;
window.addEventListener('resize', () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => shown && drawScore(shown), 150);
});

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function pretty(p: Pattern): string {
  const { notes, ...head } = p;
  const lines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  return `{\n${lines.join('\n')}\n  "notes": [\n${notes.map((n) => '    ' + JSON.stringify(n)).join(',\n')}\n  ]\n}\n`;
}

function parse(): Pattern | null {
  try {
    return JSON.parse(src.value);
  } catch (e) {
    result.innerHTML = `<p class="bad">JSON을 읽을 수 없어요: ${esc((e as Error).message)}</p>`;
    grid.innerHTML = '';
    return null;
  }
}

function check(): void {
  const p = parse();
  if (!p) return;
  const r = validatePattern(p);
  const list = (items: typeof r.errors, cls: string) =>
    items.map((e) => `<li class="${cls}"><b>${e.code}</b> ${esc(e.message)}</li>`).join('');
  if (!r.ok) {
    result.innerHTML = `<p class="bad">오류 ${r.errors.length}개</p><ul>${list(r.errors, 'bad')}${list(r.warnings, 'warn')}</ul>`;
    grid.innerHTML = '';
    return;
  }
  const j = judgeableNotes(p);
  const counts = [...j.entries()].map(([k, l]) => (k === 'all' ? `${l.length}타` : `${PARTS[k].label} ${l.length}`)).join(' · ');
  const m = meterOf(p)!;
  result.innerHTML = `<p class="good">통과 · ${modeOf(p) === 'parts' ? '파트 모드' : '단일 성부'} · ${p.timeSignature} · ${p.bars}마디 · 카운트인 ${m.countInBeats}박 · ${counts}</p>${
    r.warnings.length ? `<ul>${list(r.warnings, 'warn')}</ul>` : ''
  }`;
  const annotated = annotatePattern(p);
  drawScore(annotated);
  drawGrid(annotated);
}

/** 행 = 파트(단일 성부면 한 줄), 열 = 가장 짧은 간격의 칸. 칸 안에 value 약어와 태그를 보인다. */
function drawGrid(p: Pattern): void {
  const m = meterOf(p)!;
  const step = gcdAll(p.notes.flatMap((n) => [n.tick, n.dur]).concat(m.barTicks, m.beatUnitTicks));
  const end = p.bars * m.barTicks;
  const cols: number[] = [];
  for (let t = 0; t < end; t += step) cols.push(t);
  const rows: { label: string; match: (i: number) => boolean }[] =
    modeOf(p) === 'parts'
      ? Object.values(PARTS)
          .filter((info) => p.notes.some((n) => n.part === info.part))
          .map((info) => ({ label: info.label, match: (i: number) => p.notes[i].part === info.part }))
      : [{ label: '리듬', match: () => true }];
  const byTick = new Map<number, number[]>();
  p.notes.forEach((n, i) => {
    if (!byTick.has(n.tick)) byTick.set(n.tick, []);
    byTick.get(n.tick)!.push(i);
  });
  const restsByVoice = [...columnsByVoice(p).values()].flatMap((list) => list.filter((c) => c.members[0].note.rest).map((c) => c.tick));
  const head = cols
    .map((t) => {
      const bar = t % m.barTicks === 0;
      const beat = m.beatStarts.includes(((t % m.barTicks) + m.barTicks) % m.barTicks);
      return `<th class="${bar ? 'bar' : beat ? 'beat' : ''}">${bar ? Math.floor(t / m.barTicks) + 1 : beat ? '·' : ''}</th>`;
    })
    .join('');
  const body = rows
    .map((row) => {
      const cells = cols
        .map((t) => {
          const hit = (byTick.get(t) ?? []).find((i) => !p.notes[i].rest && row.match(i));
          const bar = t % m.barTicks === 0 ? 'bar' : '';
          if (hit === undefined) {
            const rest = modeOf(p) === 'single' && restsByVoice.includes(t);
            return `<td class="${bar}${rest ? ' rest' : ''}">${rest ? '𝄽' : ''}</td>`;
          }
          const n = p.notes[hit];
          const cont = n.tags?.includes('tie-continuation');
          const title = `tick ${n.tick} · ${n.value} · ${(n.tags ?? []).join(', ') || '태그 없음'}`;
          return `<td class="${bar} ${cont ? 'cont' : 'hit'}${n.accent === 0 ? ' ghost' : ''}" title="${esc(title)}">${cont ? '⌒' : '●'}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${row.label}</th>${cells}</tr>`;
    })
    .join('');
  grid.innerHTML = `<p class="note">한 칸 = ${step} tick. 칸에 마우스를 올리면 value·tags가 보여요.</p>
    <div class="scroll"><table><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}
function gcdAll(xs: number[]): number {
  return xs.filter((x) => x > 0).reduce((a, b) => gcd(a, b), 0) || 480;
}

root.querySelector('#check')!.addEventListener('click', check);
root.querySelector('#fill')!.addEventListener('click', () => {
  const p = parse();
  if (!p) return;
  if (!validatePattern(p).ok) return check();
  src.value = pretty(annotatePattern(p, { overwriteValue: true }));
  check();
});
sample.addEventListener('change', () => {
  const p = PATTERNS.find((x) => x.id === sample.value);
  if (!p) return;
  src.value = pretty(p);
  check();
});

// ── 재생 ──────────────────────────────────────────────
const playBtn = root.querySelector<HTMLButtonElement>('#play')!;
const bpmInput = root.querySelector<HTMLInputElement>('#bpm')!;
const metro = root.querySelector<HTMLInputElement>('#metro')!;
const loop = root.querySelector<HTMLInputElement>('#loop')!;
let engine: AudioEngine | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;

function setPlaying(on: boolean): void {
  playBtn.textContent = on ? '■ 멈추기' : '▶ 들어 보기';
  playBtn.dataset.playing = on ? '1' : '';
}

playBtn.addEventListener('click', async () => {
  if (playBtn.dataset.playing) {
    engine?.stop();
    if (stopTimer) clearTimeout(stopTimer);
    setPlaying(false);
    return;
  }
  const p = parse();
  if (!p || !validatePattern(p).ok) return check();
  if (!engine) {
    const { AudioEngine } = await import('../audio/engine.ts');
    engine = await AudioEngine.create();
    engine.onInterrupt(() => setPlaying(false));
  }
  const bpm = Number(bpmInput.value) || p.recommendedBpm;
  const loops = loop.checked ? Infinity : 1;
  const t0 = engine.start(demoSounds(p, bpm, { metronome: metro.checked, reference: true, loops }));
  setPlaying(true);
  runCursor(annotatePattern(p), bpm, t0);
  if (loops === 1) {
    const f = attemptFrame(p, bpm);
    stopTimer = setTimeout(() => setPlaying(false), (f.firstNoteSec + f.patternSec + 0.5) * 1000);
  }
});

sample.addEventListener('change', () => {
  const p = PATTERNS.find((x) => x.id === sample.value);
  if (p) bpmInput.value = String(p.recommendedBpm);
});

/** 재생 중 커서: rAF 시각 → 오디오 축 → 패턴 시각 → 앵커 보간. 판정에는 rAF를 쓰지 않는다. */
function runCursor(p: Pattern, bpm: number, t0: number): void {
  if (!rendered || !engine) return;
  const frame = attemptFrame(p, bpm);
  const beatMs = (60000 / bpm) * (frame.countInSec > 0 ? 1 : 0);
  const anchors: TimedAnchor[] = timeAnchors(p, rendered.anchors, rendered.startX, bpm, beatMs);
  const cycleMs = frame.patternSec * 1000;
  const step = (perfNow: number) => {
    if (!playBtn.dataset.playing || !engine) {
      overlay.setCursor(rendered?.startX ?? 0, false);
      return;
    }
    const audioNow = engine.bridge.perfToAudio(perfNow);
    let tMs = (audioNow - t0 - frame.tickZeroSec) * 1000;
    const firstMs = frame.firstNoteSec * 1000 - frame.tickZeroSec * 1000;
    if (loop.checked && tMs > firstMs + cycleMs) tMs = firstMs + ((tMs - firstMs) % cycleMs);
    overlay.setCursor(playheadX(anchors, tMs));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

sample.value = PATTERNS[0]?.id ?? '';
sample.dispatchEvent(new Event('change'));
