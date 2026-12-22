// 앱 화면(구현 순서 6): 홈(코스·단계 목록) → 연습 화면(악보·커서·패드·판정·결과).
// 화면 디자인은 나중에 다듬는다(7장: 디자인 단계). 여기서는 필요한 요소와 상태별 노출을 갖춘다.
import type { AudioEngine } from '../audio/engine.ts';
import { PATTERNS } from '../content/index.ts';
import { Session, allParts, worstBar } from '../game/session.ts';
import { buildRecord, type AttemptRecord } from '../game/record.ts';
import { slicePattern } from '../game/slice.ts';
import { type GameState, uiFor } from '../game/state.ts';
import { hitSoundDefaultOn, suspectWireless } from '../input/calibration.ts';
import { InputHub } from '../input/hub.ts';
import { keyLabel, keysByPart } from '../input/keyboard.ts';
import type { InputDevice } from '../input/types.ts';
import type { JudgeEvent } from '../judge/judge.ts';
import { type ScoreSummary, comboKind, ComboCounter } from '../judge/score.ts';
import { computeWindows, type PresetName } from '../judge/windows.ts';
import { PARTS } from '../schema/constants.ts';
import { meterOf, modeOf, tickToMs } from '../schema/derive.ts';
import { buildScore } from '../schema/score.ts';
import type { DrumPart, Pattern } from '../schema/types.ts';
import { GRADE_MARK, ScoreOverlay } from '../score/overlay.ts';
import { type TimedAnchor, playheadX, timeAnchors } from '../score/playhead.ts';
import { type RenderResult, renderScore } from '../score/render.ts';
import { loadSettings } from '../store/settings.ts';
import { loadProgress, recordAttempt, saveReport, type Progress } from './progress.ts';

const COURSE_LABEL: Record<string, string> = { drum: '드럼 코스', meter: '박자 연습', groove: '리듬 연습', custom: '내 패턴' };
const BEAT_SYMBOL: Record<string, string> = { quarter: '♩', 'dotted-quarter': '♩.', eighth: '♪', half: '𝅗𝅥' };

const settings = loadSettings();
let progress: Progress = loadProgress();
let engine: AudioEngine | null = null;
let hub: InputHub | null = null;
let session: Session | null = null;
let lastDevice: InputDevice | null = null;
let offResize: (() => void) | null = null;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

// ── 홈 ──────────────────────────────────────────────
export function mountApp(root: HTMLElement): void {
  const showHome = () => {
    const courses = ['drum', 'meter'].filter((c) => PATTERNS.some((p) => p.course === c));
    root.innerHTML = `
      <header class="app-head">
        <h1>RhythmMaster</h1>
        <p class="lead">악보를 읽고, 파트마다 정확한 박자에 쳐서 그루브를 익혀요.</p>
        ${settings.calibration.calibrated ? '' : '<p class="calib-hint">소리·화면 지연을 아직 안 맞췄어요. <a href="tools/input.html">캘리브레이션</a>을 하면 판정이 정확해져요.</p>'}
      </header>
      ${courses
        .map(
          (c) => `<section class="course"><h2>${COURSE_LABEL[c]}</h2><ol class="levels">${PATTERNS.filter((p) => p.course === c)
            .map((p) => {
              const best = progress.best[p.id];
              return `<li><button type="button" class="pattern" data-id="${esc(p.id)}"><span class="lv">${p.level ?? ''}단계</span> <span class="ttl">${esc(p.title ?? p.id)}</span> <span class="stars" aria-label="별 ${best?.stars ?? 0}개">${stars(best?.stars ?? 0)}</span>${best?.sight ? ' <span class="badge">초견</span>' : ''}</button></li>`;
            })
            .join('')}</ol></section>`,
        )
        .join('')}
      <footer class="app-foot"><a href="tools/input.html">입력·캘리브레이션</a> · <a href="tools/pattern.html">패턴 도구</a> · 빌드 ${__BUILD_TIME__}</footer>
    `;
    root.querySelectorAll<HTMLButtonElement>('.pattern').forEach((b) => b.addEventListener('click', () => openPractice(root, PATTERNS.find((p) => p.id === b.dataset.id)!, showHome)));
  };
  showHome();
}

// ── 연습 화면 ───────────────────────────────────────
function openPractice(root: HTMLElement, base: Pattern, back: () => void): void {
  let pattern = base;
  const isParts = modeOf(base) === 'parts';
  const parts = allParts(base);
  let track: 'practice' | 'sight' = 'practice';
  let preset: PresetName = 'default';
  let bpm = base.recommendedBpm;
  let playParts: DrumPart[] = [...parts];
  let hintsUsed = 0;
  let rendered: RenderResult | null = null;
  let anchors: TimedAnchor[] = [];
  let combo = new ComboCounter();
  const seen = new Map<string, string>();
  let lastResult: { record: AttemptRecord; summary: ScoreSummary } | null = null;

  const m = meterOf(base)!;
  const tempos = [...new Set([...(base.tempos ?? []), base.recommendedBpm])].sort((a, b) => a - b);
  root.innerHTML = `
    <div class="practice">
      <header class="p-head">
        <button type="button" class="back">← 목록</button>
        <div class="p-title">
          <b>${esc(COURSE_LABEL[base.course ?? 'custom'])} ${base.level ?? ''}단계</b> · ${esc(base.title ?? base.id)}
          <span class="meta">${esc(base.timeSignature)} ${BEAT_SYMBOL[base.beatUnit ?? 'quarter']}=<span id="bpm-label">${bpm}</span>${base.feel?.type === 'swing' ? ' · Swing' : ''}</span>
        </div>
      </header>
      <div class="p-controls">
        <label>트랙 <select id="track"><option value="practice">연습</option><option value="sight">초견(힌트 없음)</option></select></label>
        <label>템포 <select id="tempo">${tempos.map((t) => `<option value="${t}" ${t === bpm ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>판정 <select id="preset"><option value="lenient">관대</option><option value="default" selected>기본</option><option value="strict">정밀</option></select></label>
        <label><input type="checkbox" id="metro" checked /> 메트로놈</label>
      </div>
      ${
        isParts
          ? `<div class="p-parts" id="parts"><span>칠 파트</span>${parts.map((p) => `<label><input type="checkbox" value="${p}" checked /> ${PARTS[p].label}</label>`).join('')}<span class="note" id="layer-hint"></span></div>`
          : ''
      }
      <div class="countin" id="countin" aria-live="polite"></div>
      <div id="score" class="p-score"></div>
      <p id="landscape" class="landscape-hint" hidden>이 패턴은 화면이 좁아 악보가 작아져요. 가로로 돌려 보세요.</p>
      <div class="live" aria-live="polite"><span id="grade"></span><span id="combo"></span></div>
      <div class="p-actions">
        <button type="button" id="start" class="primary">시작</button>
        <button type="button" id="quit" hidden>그만두기</button>
        <details class="hints" id="hints"><summary>힌트</summary>
          <button type="button" data-hint="all">전체 듣기</button>
          <button type="button" data-hint="slow">느리게 보기</button>
          ${isParts ? parts.map((p) => `<button type="button" data-hint="part:${p}">${PARTS[p].label}만 듣기</button>`).join('') : ''}
          ${Array.from({ length: base.bars }, (_, b) => `<button type="button" data-hint="bar:${b}">${b + 1}마디만 듣기</button>`).join('')}
        </details>
      </div>
      <div class="pads" id="pads"></div>
      <div class="result" id="result" hidden></div>
    </div>
  `;
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const scoreHost = $('#score');
  const svgHost = document.createElement('div');
  scoreHost.append(svgHost);
  const overlay = new ScoreOverlay(scoreHost);

  const draw = () => {
    try {
      const dim = new Set<number>();
      if (isParts) pattern.notes.forEach((n, i) => n.part && !playParts.includes(n.part) && dim.add(i));
      rendered = renderScore(svgHost, buildScore(pattern), { width: Math.max(280, scoreHost.clientWidth || 800), dimNoteIndices: dim });
      overlay.attach(rendered);
      overlay.markPrecise([...computeWindows(pattern, bpm, preset).values()].flat().filter((w) => w.precise && (!w.part || playParts.includes(w.part))).map((w) => w.index));
      $('#landscape').hidden = !rendered.tooNarrow;
      anchors = timeAnchors(pattern, rendered.anchors, rendered.startX, bpm, 60000 / bpm);
    } catch (e) {
      svgHost.textContent = `악보를 그리지 못했어요: ${(e as Error).message}`;
    }
  };

  const keyHints = () => keysByPart(settings.keyMap);
  const buildPads = () => {
    const pads = $('#pads');
    pads.innerHTML = '';
    // 실제 킷 배치 순서: 왼쪽 하이햇, 가운데 스네어, 아래 킥
    const order: DrumPart[] = ['crash', 'hihat', 'ride', 'tom-high', 'tom-mid', 'snare', 'tom-floor', 'hihat-foot', 'kick'];
    const list = isParts ? order.filter((p) => playParts.includes(p)) : [undefined];
    pads.style.setProperty('--cols', String(Math.min(3, list.length)));
    for (const part of list) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pad';
      const key = part ? keyHints()[part] : 'Space';
      el.innerHTML = `${part ? PARTS[part].label : '치기'}<small>${key ? keyLabel(key) : ''}</small>`;
      pads.append(el);
      hub?.attachPad(el, part);
    }
  };

  const setState = (s: GameState) => {
    const ui = uiFor(s, track);
    $<HTMLButtonElement>('#start').hidden = !ui.start;
    $<HTMLButtonElement>('#quit').hidden = !ui.quit;
    $<HTMLSelectElement>('#track').disabled = !ui.trackSwitch;
    $<HTMLSelectElement>('#tempo').disabled = !ui.trackSwitch;
    $<HTMLSelectElement>('#preset').disabled = !ui.trackSwitch;
    $('#hints').toggleAttribute('hidden', !ui.hintEnabled && s !== 'demo');
    root.querySelectorAll<HTMLInputElement>('#parts input').forEach((i) => (i.disabled = !ui.partSelect));
    $('#pads').classList.toggle('active', ui.padsActive);
    if (s === 'idle') {
      overlay.setCursor(rendered?.startX ?? 0);
      $('#countin').textContent = '';
    }
    if (s === 'countIn') {
      $('#result').hidden = true;
      overlay.clear();
      draw();
    }
  };

  const ensureAudio = async () => {
    if (engine && hub && session) return;
    const { AudioEngine } = await import('../audio/engine.ts');
    engine = await AudioEngine.create();
    hub = new InputHub(engine.bridge, { mode: isParts ? 'parts' : 'single', keyMap: settings.keyMap, profiles: settings.profiles });
    hub.onHit((h) => (lastDevice = h.device));
    hub.connectMidi().catch(() => {});
    session = new Session(engine, hub);
    buildPads();
  };

  const onJudge = (e: JudgeEvent) => {
    if (e.type === 'off-part') return;
    if (e.type === 'extra') {
      combo.pushExtra();
      const x = playheadX(anchors, e.extra.atMs);
      overlay.flashExtra(x);
      $('#grade').textContent = `${GRADE_MARK.extra.symbol} ${GRADE_MARK.extra.label}`;
      $('#combo').textContent = '';
      return;
    }
    const r = e.result;
    const key = `${r.part ?? 'all'}#${r.index}`;
    if (!seen.has(key)) combo.pushNote(comboKind(r));
    seen.set(key, r.grade);
    const g = GRADE_MARK[r.grade];
    const detail = r.grade === 'wrong-part' && r.hitPart ? `${PARTS[r.hitPart].label}을(를) 쳤어요` : undefined;
    overlay.flashNote(r.index, r.grade, r.errMs, detail);
    const dir = r.errMs === null || r.grade === 'perfect' ? '' : r.errMs < 0 ? ` ↑빠름 ${Math.round(-r.errMs)}ms` : ` ↓늦음 ${Math.round(r.errMs)}ms`;
    $('#grade').textContent = `${g.symbol} ${detail ?? g.label}${dir}`;
    $('#combo').textContent = combo.combo > 1 ? `콤보 ${combo.combo} · Perfect ${Math.round(combo.perfectRate * 100)}%` : '';
  };

  const showResult = (judge: import('../judge/judge.ts').Judge) => {
    const ctx = {
      patternId: base.id === pattern.id ? base.id : pattern.id,
      track,
      playParts: isParts ? playParts : [],
      allParts: parts,
      inputDevice: lastDevice,
      calibrated: settings.calibration.calibrated,
      bpm,
      preset,
      hintsUsed,
    };
    lastResult = buildRecord(judge, ctx);
    const { record, summary } = lastResult;
    const counted = pattern.id === base.id; // 구간 반복은 진도에 넣지 않는다
    progress = recordAttempt(progress, record, counted);
    const res = $('#result');
    const t = summary.tally;
    const partLine = Object.entries(summary.byPart)
      .map(([p, v]) => `${PARTS[p as DrumPart].label} ${Math.round(v!.f1 * 100)}%`)
      .join(' · ');
    const barMs = tickToMs({ ...pattern, feel: undefined }, m.barTicks, bpm);
    const bad = worstBar(judge.notes(), barMs);
    const drift = record.drift;
    res.innerHTML = `
      ${
        drift.recalibrate
          ? `<div class="drift"><p><b>입력이 전반적으로 ${drift.direction === 'late' ? '늦어요' : '빨라요'}</b>(중앙값 ${Math.round(Math.abs(record.offsetMedianMs ?? 0))}ms). 실력보다 지연 설정 문제일 수 있어요.</p><a class="primary" href="tools/input.html">캘리브레이션 다시 하기</a> <button type="button" id="show-score">점수 보기</button></div>`
          : ''
      }
      <div class="summary" ${drift.recalibrate ? 'hidden' : ''}>
        <p class="big-stars" aria-label="별 ${record.result.stars}개">${stars(record.result.stars)}${track === 'sight' && record.result.stars > 0 && record.fullParts ? ' <span class="badge">초견 배지</span>' : ''}</p>
        <p>정확도 <b>${Math.round(summary.accuracy * 100)}%</b> · Perfect 비율 ${Math.round(summary.perfectRate * 100)}% · 최대 콤보 ${summary.maxCombo} · 점수 ${summary.score}</p>
        ${partLine ? `<p class="note">${partLine}</p>` : ''}
        <p class="note">● Perfect ${t.perfect} · ◆ Good ${t.good} · ▲ 너무 빠름 ${t.earlyMiss} · ▼ 너무 늦음 ${t.lateMiss} · ✕ Miss ${t.miss}${isParts ? ` · ⇄ 파트 착오 ${t.wrongPart}` : ''} · ⚠ 과잉 ${t.extra}</p>
        ${!record.fullParts ? '<p class="note">부분 연습이라 별점·진도에는 들어가지 않아요. 모든 파트를 쳐서 통과해 보세요.</p>' : ''}
        ${drift.partHabit.length ? `<p class="note">${drift.partHabit.map((p) => PARTS[p].label).join('·')}이(가) 다른 파트와 다르게 ${(record.offsetByPartMs[drift.partHabit[0]] ?? 0) > 0 ? '늦어요' : '빨라요'}. 그 파트만 골라 연습해 보세요.</p>` : ''}
        <div class="row">
          <button type="button" id="retry" class="primary">다시 하기</button>
          ${bad !== null && pattern.bars > 1 ? `<button type="button" id="repeat-bar">${bad + 1}마디만 반복</button>` : ''}
          ${pattern.id !== base.id ? '<button type="button" id="whole">전체로 돌아가기</button>' : ''}
          <button type="button" id="next">다음 문제</button>
          <button type="button" id="report" class="quiet">판정이 이상해요</button>
        </div>
      </div>`;
    res.hidden = false;
    res.querySelector('#show-score')?.addEventListener('click', () => {
      res.querySelector('.drift')?.remove();
      (res.querySelector('.summary') as HTMLElement).hidden = false;
    });
    res.querySelector('#retry')?.addEventListener('click', () => start());
    res.querySelector('#repeat-bar')?.addEventListener('click', () => {
      const sliced = slicePattern(pattern, bad!, bad! + 1);
      if (sliced) {
        pattern = sliced;
        draw();
        start();
      }
    });
    res.querySelector('#whole')?.addEventListener('click', () => {
      pattern = base;
      session?.reset();
      res.hidden = true;
      draw();
    });
    res.querySelector('#next')?.addEventListener('click', () => {
      const list = PATTERNS.filter((p) => p.course === base.course);
      const next = list[list.indexOf(base) + 1];
      if (next) openPractice(root, next, back);
      else back();
    });
    res.querySelector('#report')?.addEventListener('click', (ev) => {
      saveReport({
        attempt: record,
        calibration: settings.calibration,
        outputLatency: engine?.outputLatency ?? null,
        keyMap: settings.keyMap,
        kitProfiles: settings.profiles.map((p) => p.name),
        ua: navigator.userAgent,
        ts: Date.now(),
      });
      (ev.currentTarget as HTMLButtonElement).textContent = '기록해 뒀어요';
      (ev.currentTarget as HTMLButtonElement).disabled = true;
    });
  };

  const start = async () => {
    await ensureAudio();
    if (!session || !engine) return;
    if (session.state === 'result') session.reset();
    if (track === 'sight') hintsUsed = 0;
    combo = new ComboCounter();
    seen.clear();
    $('#grade').textContent = '';
    $('#combo').textContent = '';
    const cal = settings.calibration;
    const hitSound = settings.hitSound ?? hitSoundDefaultOn(cal, engine.outputLatency);
    session.start(
      {
        pattern,
        bpm,
        track,
        preset,
        playParts: isParts ? playParts : undefined,
        metronome: $<HTMLInputElement>('#metro').checked,
        hitSound,
        alignment: cal.alignment,
        calibrated: cal.calibrated,
        countInBars: bpm < 70 ? 2 : 1,
      },
      {
        onState: setState,
        onJudge,
        onFrame: (tMs, phase, beat) => {
          overlay.setCursor(playheadX(anchors, tMs));
          $('#countin').textContent = phase === 'countIn' && beat !== null && beat >= 0 ? `${beat + 1}` : '';
        },
        onFinish: showResult,
      },
    );
    if (!cal.calibrated && suspectWireless(engine.outputLatency)) {
      $('#grade').textContent = '블루투스 같은 무선 출력으로 보여요. 캘리브레이션을 하지 않으면 판정이 크게 어긋날 수 있어요.';
    }
  };

  const hint = async (kind: string) => {
    await ensureAudio();
    if (!session || track === 'sight') return;
    if (session.state === 'result') session.reset();
    hintsUsed++;
    let p = pattern;
    let tempo = bpm;
    let partsOnly: DrumPart[] | undefined;
    if (kind === 'slow') tempo = Math.round(bpm * 0.6);
    if (kind.startsWith('part:')) partsOnly = [kind.slice(5) as DrumPart];
    if (kind.startsWith('bar:')) {
      const b = Number(kind.slice(4));
      p = slicePattern(pattern, b, b + 1) ?? pattern;
    }
    const tempAnchors = anchors;
    if (p !== pattern) {
      // 한 마디만: 커서 없이 소리만
      anchors = [];
    } else if (tempo !== bpm && rendered) anchors = timeAnchors(p, rendered.anchors, rendered.startX, tempo, 60000 / tempo);
    session.demo(p, tempo, settings.calibration.alignment, {
      onState: (s) => {
        setState(s);
        if (s === 'idle') anchors = tempAnchors;
      },
      onFrame: (tMs, _phase, beat) => {
        if (anchors.length) overlay.setCursor(playheadX(anchors, tMs));
        $('#countin').textContent = beat !== null && beat >= 0 ? `${beat + 1}` : '';
      },
    }, partsOnly);
  };

  // ── 연결 ──
  $('.back').addEventListener('click', () => {
    session?.quit();
    back();
  });
  $('#start').addEventListener('click', () => start());
  $('#quit').addEventListener('click', () => session?.quit());
  $<HTMLSelectElement>('#track').addEventListener('change', (e) => {
    track = (e.target as HTMLSelectElement).value as 'practice' | 'sight';
    if (track === 'sight') {
      playParts = [...parts];
      root.querySelectorAll<HTMLInputElement>('#parts input').forEach((i) => (i.checked = true));
      buildPads();
      draw();
    }
    setState(session?.state ?? 'idle');
  });
  $<HTMLSelectElement>('#tempo').addEventListener('change', (e) => {
    bpm = Number((e.target as HTMLSelectElement).value);
    $('#bpm-label').textContent = String(bpm);
    draw();
  });
  $<HTMLSelectElement>('#preset').addEventListener('change', (e) => {
    preset = (e.target as HTMLSelectElement).value as PresetName;
    draw();
  });
  root.querySelectorAll<HTMLInputElement>('#parts input').forEach((i) =>
    i.addEventListener('change', () => {
      const chosen = [...root.querySelectorAll<HTMLInputElement>('#parts input')].filter((x) => x.checked).map((x) => x.value as DrumPart);
      if (chosen.length === 0) {
        i.checked = true; // 최소 한 파트
        return;
      }
      playParts = chosen;
      buildPads();
      draw();
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-hint]').forEach((b) => b.addEventListener('click', () => hint(b.dataset.hint!)));
  // 코스가 권하는 쌓기 순서(3.6)
  if (isParts && base.layering?.length) {
    $('#layer-hint').textContent = `권장 순서: ${base.layering.map((set) => set.map((p) => PARTS[p].label).join('+')).join(' → ')}`;
  }
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const onResize = () => {
    if (session && session.state !== 'idle' && session.state !== 'result') return; // 연주 중에는 다시 그리지 않는다
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(draw, 150);
  };
  offResize?.();
  window.addEventListener('resize', onResize);
  offResize = () => window.removeEventListener('resize', onResize);
  if (hub) hub.mode = isParts ? 'parts' : 'single';
  draw();
  buildPads();
  setState('idle');
}
