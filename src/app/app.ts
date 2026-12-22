// 앱 화면(구현 순서 6): 홈(코스·단계 목록) → 연습 화면(악보·커서·패드·판정·결과).
// 화면 디자인은 나중에 다듬는다(7장: 디자인 단계). 여기서는 필요한 요소와 상태별 노출을 갖춘다.
import type { AudioEngine } from '../audio/engine.ts';
import { listeningLink, stageOf, type Stage } from '../content/courses.ts';
import { PATTERNS } from '../content/index.ts';
import { generatedById, grooveBases, isGenerated, meterStageSupported, nextGroove, nextMeter, stageCleared, weaknessDrill } from '../gen/index.ts';
import { type Diagnosis, diagnose } from '../learn/diagnose.ts';
import { attendanceStreak, dailyPlan, drillPatterns } from '../learn/review.ts';
import { assertValidPattern } from '../schema/validate.ts';
import { annotatePattern } from '../schema/infer.ts';
import { openEditor } from './editor.ts';
import { installHint, promptInstall } from './install.ts';
import { customSection, dailyCard, habitCard, resultDetail } from './learn-ui.ts';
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
import { type Best, type ExportFile, Store, requestPersist, storagePressure } from '../store/db.ts';
import type { Settings } from '../store/settings.ts';

const COURSE_LABEL: Record<string, string> = { drum: '드럼 코스', meter: '박자 연습', groove: '리듬 연습', custom: '내 패턴' };
const BEAT_SYMBOL: Record<string, string> = { quarter: '♩', 'dotted-quarter': '♩.', eighth: '♪', half: '𝅗𝅥' };

let store: Store;
let settings: Settings;
let best: Record<string, Best> = {};
let storageError: string | null = null;
/** 이 기기에 저장된 '내 패턴'(검증·추론을 마친 것) */
let customs: Pattern[] = [];
let lastDiagnosis: Diagnosis | null = null;

/** 이번 세션에 만든 생성 패턴(시드로 다시 만들 수 있지만 매번 만들지 않게) */
const generated = new Map<string, Pattern>();

function remember(p: Pattern): Pattern {
  generated.set(p.id, p);
  return p;
}

function findPattern(id: string): Pattern | undefined {
  const found = PATTERNS.find((p) => p.id === id) ?? customs.find((p) => p.id === id) ?? generated.get(id);
  if (found || !isGenerated(id)) return found;
  const g = generatedById(id, PATTERNS);
  return g ? remember(g) : undefined;
}

/** 생성 패턴의 "새 문제": 같은 단계·같은 종류로 하나 더 */
function nextGenerated(p: Pattern): Pattern | null {
  if (p.id.startsWith('gen-meter-')) return remember(nextMeter(p.level ?? 1));
  if (p.id.startsWith('gen-groove-')) {
    const g = nextGroove(p.level ?? 0, PATTERNS);
    return g ? remember(g) : null;
  }
  return null;
}

async function loadCustoms(): Promise<void> {
  if (!store) return;
  const out: Pattern[] = [];
  for (const raw of await store.customPatterns()) {
    try {
      assertValidPattern(raw);
      out.push(annotatePattern(raw));
    } catch {
      // 검증을 못 넘는 옛 패턴은 목록에서 뺀다(지우지는 않는다)
    }
  }
  customs = out.sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
}

const hasRest = (id: string) => !!findPattern(id)?.notes.some((n) => n.rest);

async function computeDiagnosis(): Promise<Diagnosis | null> {
  if (!store) return null;
  lastDiagnosis = diagnose(await store.listAttempts(), { hasRest });
  return lastDiagnosis;
}
let engine: AudioEngine | null = null;
let hub: InputHub | null = null;
let session: Session | null = null;
let lastDevice: InputDevice | null = null;
let offResize: (() => void) | null = null;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** 드럼 코스에서 결과가 나쁘면 선행 박자 연습을 다시 권한다(5.4: 안내이지 잠금이 아니다). */
function prereqHint(p: Pattern, starCount: number): string {
  if (p.course !== 'drum' || starCount > 0) return '';
  const st = stageOf('drum', p.level);
  if (!st?.meterPrereq?.length) return '';
  return `<p class="note">박이 잘 안 맞으면 박자 연습 ${st.meterPrereq.join('·')}단계를 먼저 해 보세요.</p>`;
}

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

// ── 홈 ──────────────────────────────────────────────
function patternButton(p: Pattern): string {
  const b = best[p.id];
  return `<li><button type="button" class="pattern" data-id="${esc(p.id)}"><span class="ttl">${esc(p.title ?? p.id)}</span> <span class="stars" aria-label="별 ${b?.stars ?? 0}개">${stars(b?.stars ?? 0)}</span>${b?.sight ? ' <span class="badge">초견</span>' : ''}</button></li>`;
}

/** 코스 한 개: 단계별로 접어 두고, 아직 다 못 깬 첫 단계만 펼친다. */
function courseSection(course: string): string {
  const list = PATTERNS.filter((p) => p.course === course);
  const levels = [...new Set(list.map((p) => p.level ?? 0))].sort((a, b) => a - b);
  let opened = false;
  const stagesHtml = levels
    .map((lv) => {
      const ps = list.filter((p) => (p.level ?? 0) === lv);
      const cleared = ps.filter((p) => (best[p.id]?.stars ?? 0) > 0).length;
      const st = stageOf(course as Pattern['course'], lv);
      const open = !opened && cleared < ps.length;
      if (open) opened = true;
      const prereq = st?.meterPrereq?.length ? `<p class="note">먼저 해 보면 좋은 박자 연습: ${st.meterPrereq.join('·')}단계</p>` : '';
      // 무한 랜덤 연습(박자 연습) · 그루브 변형(드럼): 단계 패턴 절반 이상에서 별을 받으면 열린다(5.2)
      const genKind = course === 'meter' && meterStageSupported(lv) ? 'meter' : course === 'drum' && grooveBases(lv, PATTERNS).length ? 'groove' : null;
      const unlocked = genKind ? stageCleared(course, lv, PATTERNS, best) : false;
      const genLabel = genKind === 'meter' ? '무한 연습' : '변형 연습';
      const gen = genKind
        ? unlocked
          ? `<p class="gen-row"><button type="button" class="gen" data-kind="${genKind}" data-level="${lv}">${genLabel}</button> <span class="note">${genKind === 'meter' ? '이 단계까지 배운 음표로 매번 새 문제가 나와요.' : '킥 위치와 필인을 바꾼 그루브가 매번 새로 나와요.'}</span></p>`
          : `<p class="note gen-locked">이 단계 패턴 절반에서 별을 받으면 ${genLabel}이 열려요.</p>`
        : '';
      return `<details class="stage" data-level="${lv}" ${open ? 'open' : ''}>
        <summary><span class="lv">${lv}단계</span> <span class="ttl">${esc(st?.title ?? '')}</span>${st?.tier ? ` <span class="tier">${st.tier}</span>` : ''} <span class="count">${cleared}/${ps.length}</span></summary>
        ${st ? `<p class="about">${esc(st.about)}</p>` : ''}${prereq}
        ${st?.history ? grooveIntro(st) : ''}
        <ol class="levels">${ps.map(patternButton).join('')}</ol>
        ${gen}
      </details>`;
    })
    .join('');
  const lead =
    course === 'groove'
      ? '<p class="note">장르마다 감상 → 함께 치기(기준 성부 위에) → 혼자 치기 순서로 해요. 박자 연습 5~6단계를 마친 뒤를 권해요.</p>'
      : '';
  return `<section class="course" data-course="${course}"><h2>${COURSE_LABEL[course]}</h2>${lead}${stagesHtml}</section>`;
}

/** 리듬 연습 계열 머리: 역사 카드 + 감상(1단계). 실측한 곡만 임베드하고, 나머지는 새 창 링크 + 자체 시범. */
function grooveIntro(st: Stage): string {
  const items = (st.listening ?? [])
    .map((it) =>
      it.videoId && it.embeddable
        ? `<li><div class="yt"><iframe title="${esc(`${it.artist} — ${it.title}`)}" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0${it.start ? `&start=${it.start}` : ''}${it.end ? `&end=${it.end}` : ''}" allow="encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div><span>${esc(it.artist)} — ${esc(it.title)}</span> <a href="${esc(listeningLink(it))}" target="_blank" rel="noopener">유튜브에서 열기</a></li>`
        : `<li>${esc(it.artist)} — ${esc(it.title)} <a href="${esc(listeningLink(it))}" target="_blank" rel="noopener">유튜브에서 찾아 듣기</a></li>`,
    )
    .join('');
  return `<div class="groove-intro">
    <p class="history">${esc(st.history ?? '')}</p>
    ${items ? `<p class="note"><b>감상</b> 대표곡을 들으며 그루브를 먼저 느껴 보세요. 패턴 화면의 "전체 듣기"는 이 장르의 기준 성부와 함께 시범을 들려줘요.</p><ul class="listening">${items}</ul>` : ''}
  </div>`;
}

export async function mountApp(root: HTMLElement): Promise<void> {
  try {
    store = await Store.open();
    await store.migrateFromLocalStorage();
    settings = await store.getSettings();
    best = await store.getProgress();
  } catch (e) {
    // IndexedDB를 못 열면(사생활 보호 모드 등) 이번 세션만 메모리로 돌고, 알린다
    storageError = `기록을 저장할 수 없어요(${(e as Error).message}). 이 창을 닫으면 진도가 사라져요.`;
    const { defaults } = await import('../store/settings.ts');
    settings = defaults();
  }
  try {
    await loadCustoms();
  } catch {
    customs = [];
  }
  const showHome = async () => {
    const courses = ['drum', 'meter', 'groove'].filter((c) => PATTERNS.some((p) => p.course === c));
    const now = Date.now();
    let today = '';
    let habit = '';
    if (store) {
      try {
        const [q, days] = [await store.getReview(), await store.getDays()];
        const all = [...PATTERNS, ...customs];
        today = dailyCard(dailyPlan(q, best, PATTERNS, now), attendanceStreak(days, now), (id) => all.find((p) => p.id === id));
        const d = await computeDiagnosis();
        if (d) habit = habitCard(d);
      } catch {
        // 학습 카드는 기록을 못 읽어도 연습을 막지 않는다
      }
    }
    root.innerHTML = `
      <header class="app-head">
        <h1>RhythmMaster</h1>
        <p class="lead">악보를 읽고, 파트마다 정확한 박자에 쳐서 그루브를 익혀요.</p>
        ${settings.calibration.calibrated ? '' : '<p class="calib-hint">소리·화면 지연을 아직 안 맞췄어요. <a href="tools/input.html">캘리브레이션</a>을 하면 판정이 정확해져요.</p>'}
        ${storageError ? `<p class="calib-hint bad">${esc(storageError)}</p>` : ''}
      </header>
      ${today}
      ${habit}
      ${courses.map((c) => courseSection(c)).join('')}
      ${customSection(customs)}
      <section class="backup">
        <h2>기록</h2>
        <p class="note">기록은 이 브라우저에만 저장돼요. 다른 기기로 옮기거나 백업하려면 내보내기 파일을 쓰세요.</p>
        ${installHint(settings.installHintDismissed)}
        <div class="row">
          <button type="button" id="export">기록 내보내기</button>
          <label class="file">기록 가져오기 <input type="file" id="import" accept="application/json,.json" /></label>
        </div>
        <div id="backup-out"></div>
      </section>
      <footer class="app-foot"><a href="tools/input.html">입력·캘리브레이션</a> · <a href="tools/pattern.html">패턴 도구</a> · 빌드 ${__BUILD_TIME__}</footer>
    `;
    const home = () => void showHome();
    root.querySelector('#export')!.addEventListener('click', () => exportFlow(root.querySelector('#backup-out')!));
    root.querySelector<HTMLInputElement>('#import')!.addEventListener('change', (e) => importFlow(e.target as HTMLInputElement, root.querySelector('#backup-out')!, home));
    root.querySelectorAll<HTMLButtonElement>('.pattern').forEach((b) => b.addEventListener('click', () => openPractice(root, findPattern(b.dataset.id!)!, home)));
    root.querySelectorAll<HTMLButtonElement>('.gen').forEach((b) =>
      b.addEventListener('click', () => {
        const lv = Number(b.dataset.level);
        const p = b.dataset.kind === 'meter' ? remember(nextMeter(lv)) : nextGroove(lv, PATTERNS);
        if (p) openPractice(root, remember(p), home);
      }),
    );
    root.querySelectorAll<HTMLButtonElement>('.plan').forEach((b) =>
      b.addEventListener('click', () => openPractice(root, findPattern(b.dataset.id!)!, home, { track: b.dataset.kind === 'sight' ? 'sight' : 'practice' })),
    );
    root.querySelectorAll<HTMLButtonElement>('.drill').forEach((b) =>
      b.addEventListener('click', () => {
        const f = lastDiagnosis?.findings[Number(b.dataset.finding)];
        if (!f?.drill) return;
        if (f.drill.type === 'part') {
          const part = f.drill.part;
          // 그 파트가 들어 있는 패턴 중 최근에 친 것(없으면 코스 앞쪽)을 그 파트만 치는 부분 연습으로
          const withPart = PATTERNS.filter((p) => allParts(p).includes(part) && allParts(p).length > 1);
          const recent = withPart.filter((p) => best[p.id]).sort((a, z) => best[z.id].lastTs - best[a.id].lastTs)[0] ?? withPart[0];
          if (recent) openPractice(root, recent, home, { playParts: [part] });
        } else {
          // 먼저 생성 드릴(그 유형 비중을 높인 랜덤 패턴), 못 만들면 큐레이션 패턴 중 그 유형이 많은 것
          const gen = weaknessDrill(f.drill.type, f.drill.key);
          const curated = drillPatterns(f.drill.type, f.drill.key, PATTERNS);
          const p = gen ? remember(gen) : (curated.find((x) => !best[x.id]?.stars) ?? curated[0]);
          if (p) openPractice(root, p, home);
        }
      }),
    );
    const edit = (existing?: Pattern) =>
      openEditor(root, {
        existing,
        save: async (p) => {
          await store?.saveCustomPattern(p);
          await loadCustoms();
        },
        practice: (p) => openPractice(root, findPattern(p.id) ?? p, home),
        back: home,
      });
    root.querySelector('#new-custom')?.addEventListener('click', () => edit());
    root.querySelector('#install')?.addEventListener('click', async () => {
      if (await promptInstall()) home();
    });
    root.querySelector('#install-close')?.addEventListener('click', () => {
      settings.installHintDismissed = true;
      void store?.saveSettings(settings);
      root.querySelector('.install-hint')?.remove();
    });
    root.querySelectorAll<HTMLButtonElement>('.custom-row .edit').forEach((b) => b.addEventListener('click', () => edit(findPattern(b.dataset.id!))));
    root.querySelectorAll<HTMLButtonElement>('.custom-row .del').forEach((b) =>
      b.addEventListener('click', async () => {
        const p = findPattern(b.dataset.id!);
        if (!p || !confirm(`"${p.title ?? p.id}"를 지울까요? 되돌릴 수 없어요.`)) return;
        await store?.deleteCustomPattern(p.id);
        await loadCustoms();
        home();
      }),
    );
  };
  await showHome();
}

// ── 연습 화면 ───────────────────────────────────────
interface PracticeInit {
  track?: 'practice' | 'sight';
  /** 이 파트만 치는 부분 연습으로 연다(약점 드릴) */
  playParts?: DrumPart[];
}

function openPractice(root: HTMLElement, base: Pattern, back: () => void, init: PracticeInit = {}): void {
  let pattern = base;
  const isParts = modeOf(base) === 'parts';
  const parts = allParts(base);
  let track: 'practice' | 'sight' = init.track ?? 'practice';
  /** 리듬 연습: 기준 성부와 함께(play-along) / 혼자(solo) */
  let withReference = true;
  const hasReference = !!base.referenceLayer?.length;
  let preset: PresetName = 'default';
  let bpm = base.recommendedBpm;
  let playParts: DrumPart[] = init.playParts?.filter((p) => parts.includes(p)).length ? init.playParts.filter((p) => parts.includes(p)) : [...parts];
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
          <b>${esc(COURSE_LABEL[base.course ?? 'custom'])}${base.level ? ` ${base.level}단계` : ''}</b> · ${esc(base.title ?? base.id)}
          <span class="meta">${esc(base.timeSignature)} ${BEAT_SYMBOL[base.beatUnit ?? 'quarter']}=<span id="bpm-label">${bpm}</span>${base.feel?.type === 'swing' ? ' · Swing' : ''}</span>
        </div>
      </header>
      <div class="p-controls">
        <label>트랙 <select id="track"><option value="practice">연습</option><option value="sight" ${track === 'sight' ? 'selected' : ''}>초견(힌트 없음)</option></select></label>
        <label>템포 <select id="tempo">${tempos.map((t) => `<option value="${t}" ${t === bpm ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>판정 <select id="preset"><option value="lenient">관대</option><option value="default" selected>기본</option><option value="strict">정밀</option></select></label>
        <label><input type="checkbox" id="metro" checked /> 메트로놈</label>
        <label title="Perfect는 맑은 톤, 실수는 둔탁한 톤"><input type="checkbox" id="fbsound" ${settings.feedbackSound ? 'checked' : ''} /> 판정음</label>
        ${hasReference ? '<label>연주 방식 <select id="playmode"><option value="along">함께 치기(기준 성부 위에)</option><option value="solo">혼자 치기</option></select></label>' : ''}
      </div>
      ${
        isParts
          ? `<div class="p-parts" id="parts"><span>칠 파트</span>${parts.map((p) => `<label><input type="checkbox" value="${p}" ${playParts.includes(p) ? 'checked' : ''} /> ${PARTS[p].label}</label>`).join('')}<span class="note" id="layer-hint"></span></div>`
          : ''
      }
      <div class="countin" id="countin" aria-live="polite"></div>
      <div class="beats" id="beats" aria-hidden="true">${m.beatStarts.map((_, i) => `<span class="beat${i === 0 ? ' down' : ''}"></span>`).join('')}</div>
      <div id="score" class="p-score"></div>
      <p id="precise-note" class="note" hidden>이 템포에서는 음표 사이가 좁아 판정 창이 줄어든 음표(정밀 구간)가 있어요. 처음에는 관대 판정이나 느린 템포를 권해요.</p>
      <p id="landscape" class="landscape-hint" hidden>이 패턴은 화면이 좁아 악보가 작아져요. 가로로 돌려 보세요.</p>
      <div class="live" aria-live="polite"><span id="grade"></span><span id="combo"></span></div>
      <div class="p-actions">
        <button type="button" id="start" class="primary">시작</button>
        <button type="button" id="quit" hidden>그만두기</button>
        <details class="hints" id="hints"><summary>힌트</summary>
          <button type="button" data-hint="all">전체 듣기</button>
          <button type="button" data-hint="slow">느리게 보기</button>
          ${isParts ? parts.map((p) => `<button type="button" data-hint="part:${p}">${PARTS[p].label}만 듣기</button>`).join('') : ''}
          ${base.feel?.type === 'swing' ? '<button type="button" data-hint="straight">스윙 없이 듣기</button>' : ''}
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

  // 청각 비의존(7.2): 카운트인·메트로놈 박을 눈으로도 보여 준다. 박 위치는 straight 시간으로 센다(박은 스윙하지 않는다).
  const beatDots = () => [...root.querySelectorAll<HTMLElement>('#beats .beat')];
  let litBeat = -1;
  const showBeat = (tMs: number | null) => {
    let idx = -1;
    if (tMs !== null) {
      const tick = (tMs * bpm * m.beatUnitTicks) / 60000;
      const pos = (((tick % m.barTicks) + m.barTicks) % m.barTicks);
      idx = m.beatStarts.reduce((acc, b, i) => (pos >= b ? i : acc), 0);
    }
    if (idx === litBeat) return;
    litBeat = idx;
    beatDots().forEach((d, i) => d.classList.toggle('on', i === idx));
  };
  const draw = () => {
    try {
      const dim = new Set<number>();
      if (isParts) pattern.notes.forEach((n, i) => n.part && !playParts.includes(n.part) && dim.add(i));
      rendered = renderScore(svgHost, buildScore(pattern), { width: Math.max(280, scoreHost.clientWidth || 800), dimNoteIndices: dim });
      overlay.attach(rendered);
      const precise = [...computeWindows(pattern, bpm, preset).values()].flat().filter((w) => w.precise && (!w.part || playParts.includes(w.part))).map((w) => w.index);
      overlay.markPrecise(precise);
      $('#precise-note').hidden = precise.length === 0 || preset === 'lenient';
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
    if (s === 'idle' || s === 'result') showBeat(null);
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

  const feedback = (sound: 'fb-perfect' | 'fb-miss', gain: number) => {
    if (settings.feedbackSound && session?.state === 'playing') engine?.hit(sound, gain);
  };
  const onJudge = (e: JudgeEvent) => {
    if (e.type === 'off-part') return;
    if (e.type === 'extra') {
      feedback('fb-miss', 0.25);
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
    if (r.grade === 'perfect') feedback('fb-perfect', 0.35);
    else if (r.grade !== 'good') feedback('fb-miss', 0.4);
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
    // 구간 반복·내 패턴·생성 패턴은 진도에 넣지 않는다(계측·진단에는 들어간다)
    const counted = pattern.id === base.id && base.course !== 'custom' && !isGenerated(base.id);
    saveAttempt(record, counted);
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
        ${prereqHint(base, record.result.stars)}
        ${resultDetail(record, lastDiagnosis)}
        ${!record.fullParts ? '<p class="note">부분 연습이라 별점·진도에는 들어가지 않아요. 모든 파트를 쳐서 통과해 보세요.</p>' : ''}
        ${drift.partHabit.length ? `<p class="note">${drift.partHabit.map((p) => PARTS[p].label).join('·')}이(가) 다른 파트와 다르게 ${(record.offsetByPartMs[drift.partHabit[0]] ?? 0) > 0 ? '늦어요' : '빨라요'}. 그 파트만 골라 연습해 보세요.</p>` : ''}
        <div class="row">
          <button type="button" id="retry" class="primary">다시 하기</button>
          ${bad !== null && pattern.bars > 1 ? `<button type="button" id="repeat-bar">${bad + 1}마디만 반복</button>` : ''}
          ${pattern.id !== base.id ? '<button type="button" id="whole">전체로 돌아가기</button>' : ''}
          <button type="button" id="next">${isGenerated(base.id) ? '새 문제' : '다음 문제'}</button>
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
      if (isGenerated(base.id)) {
        const g = nextGenerated(base);
        if (g) openPractice(root, g, back, { track });
        else back();
        return;
      }
      const list = base.course === 'custom' ? customs : PATTERNS.filter((p) => p.course === base.course);
      const next = list[list.indexOf(base) + 1];
      if (next) openPractice(root, next, back);
      else back();
    });
    res.querySelector('#report')?.addEventListener('click', (ev) => {
      void store?.addReport({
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
        reference: withReference,
      },
      {
        onState: setState,
        onJudge,
        onFrame: (tMs, phase, beat) => {
          overlay.setCursor(playheadX(anchors, tMs));
          $('#countin').textContent = phase === 'countIn' && beat !== null && beat >= 0 ? `${beat + 1}` : '';
          showBeat(tMs);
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
    // 같은 악보를 straight로: 스윙이 표기가 아니라 시간 매핑이라는 것을 귀로 비교한다(부속 문서 4장)
    if (kind === 'straight') p = { ...pattern, feel: undefined };
    if (kind.startsWith('part:')) partsOnly = [kind.slice(5) as DrumPart];
    if (kind.startsWith('bar:')) {
      const b = Number(kind.slice(4));
      p = slicePattern(pattern, b, b + 1) ?? pattern;
    }
    const tempAnchors = anchors;
    if (kind === 'straight' && rendered) {
      anchors = timeAnchors(p, rendered.anchors, rendered.startX, tempo, 60000 / tempo);
    } else if (p !== pattern) {
      // 한 마디만: 커서 없이 소리만
      anchors = [];
    } else if (tempo !== bpm && rendered) anchors = timeAnchors(p, rendered.anchors, rendered.startX, tempo, 60000 / tempo);
    session.demo(p, tempo, settings.calibration.alignment, {
      onState: (s) => {
        setState(s);
        if (s === 'idle') anchors = tempAnchors;
      },
      onFrame: (tMs, _phase, beat) => {
        showBeat(tMs);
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
  $<HTMLInputElement>('#fbsound').addEventListener('change', (e) => {
    settings.feedbackSound = (e.target as HTMLInputElement).checked;
    void store?.saveSettings(settings);
  });
  root.querySelector<HTMLSelectElement>('#playmode')?.addEventListener('change', (e) => {
    withReference = (e.target as HTMLSelectElement).value === 'along';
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

/** 시도 저장. 처음 클리어하면 지속 저장 권한을 요청한다(잃을 것이 생긴 순간). */
function saveAttempt(record: AttemptRecord, counted: boolean): void {
  if (!store) return;
  store
    .addAttempt(record, counted)
    .then(async (r) => {
      best = r.best;
      if (r.firstClear) await requestPersist();
      if (await storagePressure()) console.warn('저장 공간이 거의 찼어요');
    })
    .catch((e) => {
      storageError = `기록을 저장하지 못했어요(${(e as Error).message}).`;
      alert(storageError);
    });
}

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 원버튼 내보내기: 무엇이 나가는지 요약을 먼저 보여주고 받는다(8장). */
async function exportFlow(out: HTMLElement): Promise<void> {
  if (!store) return;
  const file = await store.exportAll({
    ua: navigator.userAgent,
    platform: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '',
    inputMethods: [...new Set(['keyboard', 'touch', ...(settings.profiles.length > 1 ? ['midi'] : [])])],
  });
  out.innerHTML = `
    <div class="export-summary">
      <p><b>내보낼 내용</b> — 이름·이메일 같은 개인 정보는 없어요.</p>
      <ul>
        <li>익명 번호 1개(기기를 옮겨도 같은 사람으로 이어 보기 위한 것)</li>
        <li>시도 기록 ${file.attempts.length}개(음표별 판정·오차), 판정 리포트 ${file.reports.length}개</li>
        <li>진도 ${Object.keys(file.progress).length}개 패턴, 키 배치·전자드럼 프로필, 내 패턴 ${file.customPatterns.length}개</li>
        <li>캘리브레이션 기록 ${file.calibration.history.length}개, 브라우저 정보</li>
      </ul>
      <div class="row"><button type="button" class="primary" id="do-export">파일로 받기</button></div>
    </div>`;
  out.querySelector('#do-export')!.addEventListener('click', () => {
    const date = new Date().toISOString().slice(0, 10);
    download(`rhythmmaster-${date}.json`, JSON.stringify(file));
    out.innerHTML = '<p class="note">파일을 받았어요.</p>';
  });
}

async function importFlow(input: HTMLInputElement, out: HTMLElement, refresh: () => void): Promise<void> {
  const f = input.files?.[0];
  if (!f || !store) return;
  try {
    const file = JSON.parse(await f.text()) as ExportFile;
    if (!confirm(`이 브라우저의 기록을 파일의 기록(시도 ${file.attempts?.length ?? 0}개)으로 바꿀까요? 캘리브레이션은 이 기기에서 다시 재야 해요.`)) return;
    await store.importAll(file);
    settings = await store.getSettings();
    best = await store.getProgress();
    refresh();
  } catch (e) {
    out.innerHTML = `<p class="bad">가져오지 못했어요: ${esc((e as Error).message)}</p>`;
  }
}
