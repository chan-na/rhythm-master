// 입력 확인·캘리브레이션 화면(구현 순서 3).
// ① 탭-오디오 ② 시각 측정 (가) 주기 펄스 탭 / (나) 동시성 조정 ③ 검산 ④ 동시 입력 확인, MIDI 패드 지정.
// 자극은 실전과 같은 경로: 클릭은 lookahead 스케줄러·같은 버퍼, 화면 자극은 transform + rAF 오버레이.
// 시각 측정 방식은 여기서 모은 스파이크 기록(흩어짐)으로 정한다(10장: 감으로 정하지 않는다).
import '../style.css';
import './input.css';
import type { AudioEngine } from '../audio/engine.ts';
import type { ScheduledSound } from '../audio/scheduler.ts';
import {
  alignFromSimultaneity,
  alignFromSums,
  hitSoundDefaultOn,
  measureSimultaneity,
  measureTaps,
  suspectWireless,
} from '../input/calibration.ts';
import { ALTERNATIVE_LAYOUTS, DEFAULT_CHORDS, type KeyPress, summarizeChord } from '../input/ghosting.ts';
import { InputHub } from '../input/hub.ts';
import { assignKey } from '../input/keyboard.ts';
import { learnNote, midiSupported } from '../input/midi.ts';
import type { HitEvent, InputDevice } from '../input/types.ts';
import { DRUM_PARTS, PARTS } from '../schema/constants.ts';
import type { DrumPart } from '../schema/types.ts';
import { Store } from '../store/db.ts';
import { type Settings, type SpikeRun, defaults } from '../store/settings.ts';

// 설정은 IndexedDB에서 읽는다. 읽기 전에는 기본값(시작 버튼을 누를 때 다 읽혀 있다).
const settings: Settings = defaults();
let store: Store | null = null;
const ready = Store.open()
  .then(async (s) => {
    store = s;
    await s.migrateFromLocalStorage();
    Object.assign(settings, await s.getSettings());
  })
  .catch(() => {
    /* 저장 불가: 이번 세션만 */
  });
const root = document.querySelector<HTMLElement>('#tool')!;

root.innerHTML = `
  <header class="tool-head">
    <h1>입력 확인 · 캘리브레이션</h1>
    <p>소리·화면·입력의 지연을 재서 판정 0점을 맞춰요. 측정 결과는 이 브라우저에만 저장돼요.</p>
  </header>
  <section class="card-block" id="start-block">
    <button id="start" type="button" class="big">시작하기 (소리 켜기)</button>
    <p class="note">휴대폰은 무음 모드를 끄고, 블루투스 이어폰이면 그대로 두고 재세요. 실제로 연습할 환경 그대로가 좋아요.</p>
  </section>
  <div id="main" hidden>
    <section class="card-block">
      <h2>지금 상태</h2>
      <div id="status"></div>
    </section>
    <section class="card-block">
      <h2>입력 확인</h2>
      <p class="note">키보드, 아래 패드, 전자드럼을 쳐 보세요. 들어온 입력이 아래에 보여요.</p>
      <div id="pads" class="pads"></div>
      <div class="row"><button id="midi" type="button">전자드럼(MIDI) 연결</button><span id="midi-state" class="note"></span></div>
      <ol id="log" class="log"></ol>
    </section>
    <section class="card-block">
      <h2>① 소리에 맞춰 치기 <small>약 20초</small></h2>
      <p class="note">딸깍 소리 14번에 맞춰 아무 키나 패드를 쳐 주세요. 앞 두 번은 연습이에요.</p>
      <button id="tap-audio" type="button">시작</button>
      <div id="tap-audio-out" class="out"></div>
    </section>
    <section class="card-block">
      <h2>② 화면에 맞춰 맞추기</h2>
      <p class="note">두 방식을 다 해 보면 어느 쪽이 더 고르게 재지는지 기록이 남아요. 그 기록으로 기본 방식을 정해요.</p>
      <h3>(가) 선이 표시를 지날 때 치기 <small>소리 없음, 18번</small></h3>
      <div class="lane" id="lane"><div class="marks" id="marks"></div><div class="cursor" id="cursor"></div></div>
      <button id="visual-pulse" type="button">시작</button>
      <div id="visual-pulse-out" class="out"></div>
      <h3>(나) 소리와 깜빡임이 동시로 느껴지게 맞추기</h3>
      <div class="flash" id="flash"></div>
      <div class="row">
        <button id="sim-start" type="button">반복 재생</button>
        <input id="sim-offset" type="range" min="-100" max="300" step="5" value="0" aria-label="소리를 앞당기는 양(ms)" />
        <output id="sim-value">0 ms</output>
        <button id="sim-record" type="button" disabled>동시로 느껴져요</button>
      </div>
      <p class="note">슬라이더를 끝에서 끝으로 옮기며 "동시"인 자리를 4번 찾아 주세요(한 번은 왼쪽에서, 한 번은 오른쪽에서 다가오며).</p>
      <div id="sim-out" class="out"></div>
    </section>
    <section class="card-block">
      <h2>③ 검산</h2>
      <p class="note">맞춘 값으로 딸깍과 깜빡임을 함께 재생해요. 동시로 들리고 보이나요?</p>
      <div class="flash" id="flash2"></div>
      <div class="row">
        <button id="check-play" type="button">재생</button>
        <button id="check-yes" type="button" disabled>네, 동시예요</button>
        <button id="check-no" type="button" disabled>아니요</button>
      </div>
      <div id="check-out" class="out"></div>
    </section>
    <section class="card-block">
      <h2>④ 키보드 동시 누름 확인</h2>
      <p class="note">노트북 키보드는 몇몇 키 조합을 동시에 못 받기도 해요. 보이는 키를 한꺼번에 세 번씩 눌러 주세요.</p>
      <button id="ghost" type="button">시작</button>
      <div id="ghost-out" class="out"></div>
    </section>
    <section class="card-block">
      <h2>키 바꾸기 · 패드 지정</h2>
      <div id="keys" class="keys"></div>
      <p class="note">파트를 누른 뒤 쓸 키를 누르거나 전자드럼 패드를 치면 그 파트로 지정돼요.</p>
    </section>
    <section class="card-block">
      <h2>측정 기록</h2>
      <div id="spike"></div>
      <div class="row"><button id="copy" type="button">기록 복사하기</button><button id="reset" type="button">캘리브레이션 지우기</button></div>
    </section>
  </div>
`;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
let engine: AudioEngine;
let hub: InputHub;
let currentDevice: InputDevice = 'keyboard';
let currentDeviceName = '';
const log = $('#log');

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}

function deviceLabel(d: InputDevice): string {
  return d === 'keyboard' ? '키보드' : d === 'touch' ? '화면 터치' : '전자드럼(MIDI)';
}

function renderStatus(): void {
  const c = settings.calibration;
  const lat = engine.outputLatency;
  const wireless = suspectWireless(lat);
  const hitOn = settings.hitSound ?? hitSoundDefaultOn(c, lat);
  $('#status').innerHTML = `
    <ul>
      <li>캘리브레이션: ${c.calibrated ? `<b>됨</b> (오디오 리드 a = ${c.alignment.a.toFixed(0)}ms, 입력 보정 k = ${c.alignment.k.toFixed(0)}ms, ${deviceLabel(c.device ?? 'keyboard')}${c.deviceName ? ' ' + esc(c.deviceName) : ''})` : '<b>안 됨</b> — 판정은 기본값으로 돌아요'}</li>
      <li>지금 입력: ${deviceLabel(currentDevice)}${currentDeviceName ? ' ' + esc(currentDeviceName) : ''}</li>
      <li>출력 지연(브라우저 보고, 참고용): ${lat === null ? '알 수 없음' : (lat * 1000).toFixed(0) + 'ms'}</li>
      <li>입력 히트음: ${hitOn ? '켜짐' : '꺼짐(고지연 출력)'}</li>
    </ul>
    ${wireless && !c.calibrated ? '<p class="bad">블루투스 같은 무선 출력으로 보여요. 캘리브레이션을 하지 않으면 판정이 크게 어긋날 수 있어요. 유선 이어폰이나 내장 스피커를 권해요.</p>' : ''}
    ${c.calibrated && c.device && c.device !== currentDevice ? '<p class="warn">입력 방식이 바뀌었어요. ①만 다시 재면 돼요(오디오 리드는 그대로 써요).</p>' : ''}
  `;
}

function persist(): void {
  void store?.saveSettings(settings);
  renderStatus();
  renderSpike();
}

function addSpike(run: SpikeRun): void {
  settings.spike.push(run);
  persist();
}

function renderSpike(): void {
  const byMethod = new Map<string, SpikeRun[]>();
  for (const r of settings.spike) {
    if (!byMethod.has(r.method)) byMethod.set(r.method, []);
    byMethod.get(r.method)!.push(r);
  }
  const name: Record<SpikeRun['method'], string> = { 'tap-audio': '① 소리 탭', 'visual-pulse': '②(가) 펄스 탭', 'visual-simultaneity': '②(나) 동시성', check: '③ 검산' };
  const rows = [...byMethod.entries()].map(([m, runs]) => {
    const spreads = runs.map((r) => r.spreadMs).filter((x) => Number.isFinite(x));
    const avg = spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : NaN;
    const ok = runs.filter((r) => r.accepted).length;
    return `<tr><td>${name[m as SpikeRun['method']]}</td><td>${runs.length}</td><td>${ok}</td><td>${Number.isFinite(avg) ? avg.toFixed(1) + 'ms' : '—'}</td></tr>`;
  });
  $('#spike').innerHTML = rows.length
    ? `<table class="stats"><thead><tr><th>방식</th><th>횟수</th><th>채택</th><th>평균 흩어짐</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    : '<p class="note">아직 기록이 없어요.</p>';
}

// ── 입력 확인 ────────────────────────────────────────
function showHit(h: HitEvent): void {
  if (h.device !== currentDevice || (h.device === 'midi' && !currentDeviceName)) {
    currentDevice = h.device;
    renderStatus();
  }
  const li = document.createElement('li');
  const part = h.part ? PARTS[h.part].label : '(파트 없음)';
  li.textContent = `${deviceLabel(h.device)} · ${part}${h.velocity !== null ? ` · 세기 ${h.velocity}` : ''}${h.articulation ? ` · ${h.articulation}` : ''} · ${h.source}`;
  log.prepend(li);
  while (log.children.length > 8) log.lastElementChild!.remove();
  if (h.part && (settings.hitSound ?? hitSoundDefaultOn(settings.calibration, engine.outputLatency)) && h.device !== 'midi') {
    engine.hit(h.part === 'snare' ? 'snare' : h.part === 'hihat' ? 'hihat-closed' : h.part);
  }
}

function buildPads(): void {
  const pads = $('#pads');
  pads.innerHTML = '';
  for (const part of ['hihat', 'snare', 'kick'] as DrumPart[]) {
    const el = document.createElement('div');
    el.className = 'pad';
    el.textContent = PARTS[part].label;
    pads.append(el);
    hub.attachPad(el, part);
  }
}

// ── 측정 공통: 일정 시간 탭 모으기 ───────────────────
function collectTaps(untilAudio: number, onEach?: (h: HitEvent) => void): Promise<number[]> {
  return new Promise((resolve) => {
    const taps: number[] = [];
    const off = hub.onHit((h) => {
      taps.push(h.time);
      onEach?.(h);
    });
    const wait = () => {
      if (engine.now >= untilAudio) {
        off();
        resolve(taps);
      } else setTimeout(wait, 50);
    };
    wait();
  });
}

function busy(btn: HTMLButtonElement, on: boolean, label = '시작'): void {
  btn.disabled = on;
  btn.textContent = on ? '재는 중…' : label;
}

// ── ① 탭-오디오 ──────────────────────────────────────
$('#tap-audio').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  busy(btn, true);
  engine.bridge.anchor();
  const interval = 0.6; // 100 BPM
  const clicks: ScheduledSound[] = Array.from({ length: 14 }, (_, i) => ({ at: i * interval, sound: 'click-high', bus: 'demo' }));
  const t0 = engine.start(clicks, 0.5);
  const stimuli = clicks.map((c) => t0 + c.at);
  const taps = await collectTaps(t0 + 14 * interval + 0.3);
  const r = measureTaps(stimuli, taps, { warmup: 2, maxIqrMs: 40 });
  addSpike({ method: 'tap-audio', at: Date.now(), device: currentDevice, valueMs: r.sumMs, spreadMs: r.iqr, accepted: r.accepted, samples: r.errorsMs });
  if (r.accepted) {
    const c = settings.calibration;
    c.sA = r.sumMs;
    if (c.sV !== null && c.device === currentDevice) {
      c.alignment = alignFromSums(r.sumMs, c.sV);
    } else if (c.calibrated) {
      // 입력 방식만 바뀜: a 재사용
      const a = c.alignment.a - c.alignment.v;
      c.sV = r.sumMs - a;
      c.alignment = alignFromSums(r.sumMs, c.sV);
    }
    c.device = currentDevice;
    c.deviceName = currentDeviceName || undefined;
    c.measuredAt = Date.now();
    persist();
  }
  $('#tap-audio-out').innerHTML = taps.length < 8
    ? '<p class="bad">탭이 너무 적어요. 다시 해 주세요.</p>'
    : `<p class="${r.accepted ? 'good' : 'bad'}">${r.accepted ? '채택' : '흩어짐이 커서 다시 재야 해요'} · 합 지연 S_a = ${r.sumMs.toFixed(0)}ms · 흩어짐(IQR) ${r.iqr.toFixed(0)}ms · ${r.kept}/${r.total}탭 사용</p>`;
  busy(btn, false, '다시 재기');
});

// ── ②(가) 주기 펄스 탭 ───────────────────────────────
const lane = $('#lane');
const cursor = $('#cursor');
const MARKS = 6;
$('#marks').innerHTML = Array.from({ length: MARKS }, (_, i) => `<span style="left:${((i + 0.5) / MARKS) * 100}%"></span>`).join('');

/** 오디오 축 t를 화면 rAF에서 그린다: rAF 시각(performance) → 오디오 축으로 옮겨 위치를 계산 */
function runOverlay(frame: (audioNow: number) => boolean): void {
  const step = (perfNow: number) => {
    const audioNow = engine.bridge.perfToAudio(perfNow);
    if (frame(audioNow)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

$('#visual-pulse').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  busy(btn, true);
  engine.bridge.anchor();
  const interval = 0.6;
  const count = 18;
  const t0 = engine.now + 1.2;
  const stimuli = Array.from({ length: count }, (_, i) => t0 + i * interval);
  const sweep = interval * MARKS; // 커서가 한 번 지나가는 시간
  runOverlay((now) => {
    const t = now - (t0 - interval / 2);
    const x = ((((t % sweep) + sweep) % sweep) / sweep) * lane.clientWidth;
    cursor.style.transform = `translateX(${x}px)`;
    return now < stimuli[count - 1] + interval;
  });
  const taps = await collectTaps(stimuli[count - 1] + 0.4);
  const r = measureTaps(stimuli, taps, { warmup: 2, maxIqrMs: 60 });
  addSpike({ method: 'visual-pulse', at: Date.now(), device: currentDevice, valueMs: r.sumMs, spreadMs: r.iqr, accepted: r.accepted, samples: r.errorsMs });
  const c = settings.calibration;
  if (r.accepted && c.sA !== null) {
    c.sV = r.sumMs;
    c.alignment = alignFromSums(c.sA, r.sumMs);
    c.calibrated = true;
    c.measuredAt = Date.now();
    persist();
    void store?.addCalibration(c, 'visual-pulse', r.iqr);
  }
  $('#visual-pulse-out').innerHTML = `<p class="${r.accepted ? 'good' : 'bad'}">${r.accepted ? '채택' : '흩어짐이 커요'} · S_v = ${r.sumMs.toFixed(0)}ms · 흩어짐(IQR) ${r.iqr.toFixed(0)}ms${
    c.sA === null ? ' · ①을 먼저 하면 정렬값이 계산돼요' : ''
  }</p>`;
  busy(btn, false, '다시 재기');
});

// ── ②(나) 동시성 조정 ────────────────────────────────
const flash = $('#flash');
const simSlider = $<HTMLInputElement>('#sim-offset');
const simValue = $<HTMLOutputElement>('#sim-value');
const simRecord = $<HTMLButtonElement>('#sim-record');
let simSettings: number[] = [];
let simRunning = false;

function flashLoop(el: HTMLElement, getLeadMs: () => number, period: number, until: () => boolean): void {
  // 깜빡임은 오디오 축의 정박(t0 + n·period)에, 소리는 그보다 lead만큼 앞서 예약한다.
  const t0 = engine.now + 0.5;
  function* clicks(): Generator<ScheduledSound> {
    for (let n = 0; ; n++) yield { at: n * period, sound: 'click-high', bus: 'demo' };
  }
  let scheduledLead = getLeadMs();
  engine.start(
    (function* () {
      for (const c of clicks()) {
        scheduledLead = getLeadMs();
        yield { ...c, at: c.at + 0.5 - scheduledLead / 1000 };
      }
    })(),
    t0 - 0.5,
  );
  runOverlay((now) => {
    const phase = (now - t0) / period;
    const frac = phase - Math.floor(phase);
    el.classList.toggle('on', phase >= 0 && frac < 0.08);
    const go = until();
    if (!go) {
      el.classList.remove('on');
      engine.stop();
    }
    return go;
  });
}

simSlider.addEventListener('input', () => (simValue.textContent = `${simSlider.value} ms`));
$('#sim-start').addEventListener('click', (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  if (simRunning) {
    simRunning = false;
    btn.textContent = '반복 재생';
    simRecord.disabled = true;
    return;
  }
  simRunning = true;
  simSettings = [];
  btn.textContent = '멈추기';
  simRecord.disabled = false;
  engine.bridge.anchor();
  flashLoop(flash, () => Number(simSlider.value), 0.8, () => simRunning);
  $('#sim-out').innerHTML = '';
});
simRecord.addEventListener('click', () => {
  simSettings.push(Number(simSlider.value));
  const r = measureSimultaneity(simSettings);
  let msg = `${simSettings.length}번 기록: ${simSettings.join(', ')} ms`;
  if (simSettings.length >= 4) {
    addSpike({ method: 'visual-simultaneity', at: Date.now(), device: currentDevice, valueMs: r.aMs, spreadMs: r.spreadMs, accepted: r.accepted, samples: [...simSettings] });
    const c = settings.calibration;
    if (r.accepted && c.sA !== null) {
      c.alignment = alignFromSimultaneity(c.sA, r.aMs);
      c.sV = c.sA - r.aMs;
      c.calibrated = true;
      c.measuredAt = Date.now();
      persist();
      void store?.addCalibration(c, 'visual-simultaneity', r.spreadMs);
    }
    msg += ` → <span class="${r.accepted ? 'good' : 'bad'}">a = ${r.aMs.toFixed(0)}ms, 편차 ${r.spreadMs.toFixed(0)}ms ${r.accepted ? '채택' : '편차가 커요'}</span>`;
    simRunning = false;
    $('#sim-start').textContent = '반복 재생';
    simRecord.disabled = true;
  }
  $('#sim-out').innerHTML = `<p>${msg}</p>`;
});

// ── ③ 검산 ───────────────────────────────────────────
let checkRunning = false;
$('#check-play').addEventListener('click', () => {
  if (checkRunning) return;
  checkRunning = true;
  const a = settings.calibration.alignment.a;
  const stopAt = engine.now + 5;
  flashLoop($('#flash2'), () => a, 0.8, () => engine.now < stopAt);
  setTimeout(() => {
    checkRunning = false;
    $<HTMLButtonElement>('#check-yes').disabled = false;
    $<HTMLButtonElement>('#check-no').disabled = false;
  }, 5200);
});
for (const [id, ok] of [['#check-yes', true], ['#check-no', false]] as const) {
  $(id).addEventListener('click', () => {
    addSpike({ method: 'check', at: Date.now(), device: currentDevice, valueMs: settings.calibration.alignment.a, spreadMs: NaN, accepted: ok, samples: [] });
    $('#check-out').innerHTML = ok ? '<p class="good">좋아요. 이 값으로 판정해요.</p>' : '<p class="bad">②를 다시 재 주세요. 다른 방식으로 해 봐도 좋아요.</p>';
    $<HTMLButtonElement>('#check-yes').disabled = true;
    $<HTMLButtonElement>('#check-no').disabled = true;
  });
}

// ── ④ 동시 누름 ──────────────────────────────────────
$('#ghost').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  btn.disabled = true;
  const out = $('#ghost-out');
  const reports = [];
  const hints = hub.keyHints();
  for (const chord of DEFAULT_CHORDS) {
    const attempts: KeyPress[][] = [];
    for (let k = 0; k < 3; k++) {
      out.innerHTML = `<p class="big-hint">${chord.map((p) => `<kbd>${hints[p] ?? '?'}</kbd>`).join(' + ')} <small>(${k + 1}/3)</small></p>`;
      const presses: KeyPress[] = await new Promise((resolve) => {
        const got: KeyPress[] = [];
        let timer: ReturnType<typeof setTimeout> | null = null;
        const off = hub.onHit((h) => {
          if (h.device !== 'keyboard' || !h.part) return;
          got.push({ part: h.part, time: h.time });
          if (!timer) timer = setTimeout(() => (off(), resolve(got)), 400);
        });
      });
      attempts.push(presses);
      await new Promise((r) => setTimeout(r, 300));
    }
    reports.push(summarizeChord(chord, attempts));
  }
  const bad = reports.filter((r) => r.captured === 0);
  out.innerHTML = `<ul>${reports
    .map((r) => `<li class="${r.captured ? 'good' : 'bad'}">${r.chord.map((p) => PARTS[p].label).join('+')}: ${r.captured}/${r.tries}${r.missingSeen.length && !r.captured ? ` (놓친 키: ${r.missingSeen.map((p) => PARTS[p].label).join(', ')})` : ''}</li>`)
    .join('')}</ul>${
    bad.length
      ? `<p class="bad">이 키보드는 일부 조합을 동시에 못 받아요. 다른 키 배치를 골라 다시 확인해 주세요.</p><div class="row">${Object.keys(ALTERNATIVE_LAYOUTS)
          .map((n) => `<button type="button" data-layout="${n}">${n}</button>`)
          .join('')}</div>`
      : '<p class="good">기본 키 조합을 모두 동시에 받아요.</p>'
  }`;
  out.querySelectorAll<HTMLButtonElement>('[data-layout]').forEach((b) =>
    b.addEventListener('click', () => {
      const layout = ALTERNATIVE_LAYOUTS[b.dataset.layout!];
      for (const [part, code] of Object.entries(layout) as [DrumPart, string][]) settings.keyMap = assignKey(settings.keyMap, part, code);
      hub.keyMap = settings.keyMap;
      persist();
      renderKeys();
      out.insertAdjacentHTML('beforeend', `<p>${b.dataset.layout} 배치로 바꿨어요. "시작"을 다시 눌러 확인해 주세요.</p>`);
      btn.disabled = false;
    }),
  );
  btn.disabled = false;
  btn.textContent = '다시 확인';
});

// ── 키 바꾸기 · 패드 지정 ────────────────────────────
let learning: DrumPart | null = null;
function renderKeys(): void {
  const hints = hub.keyHints();
  $('#keys').innerHTML = DRUM_PARTS.map(
    (p) => `<button type="button" data-part="${p}" class="${learning === p ? 'learning' : ''}">${PARTS[p].label} <kbd>${hints[p] ?? '—'}</kbd></button>`,
  ).join('');
  $('#keys')
    .querySelectorAll<HTMLButtonElement>('[data-part]')
    .forEach((b) =>
      b.addEventListener('click', () => {
        learning = learning === b.dataset.part ? null : (b.dataset.part as DrumPart);
        renderKeys();
      }),
    );
}
window.addEventListener(
  'keydown',
  (e) => {
    if (!learning || e.repeat || e.code === 'Escape') {
      if (e.code === 'Escape') learning = null;
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    settings.keyMap = assignKey(settings.keyMap, learning, e.code);
    hub.keyMap = settings.keyMap;
    learning = null;
    persist();
    renderKeys();
  },
  { capture: true },
);

// ── 시작 ─────────────────────────────────────────────
$('#start').addEventListener('click', async () => {
  await ready;
  const { AudioEngine } = await import('../audio/engine.ts');
  engine = await AudioEngine.create();
  hub = new InputHub(engine.bridge, { mode: 'parts', keyMap: settings.keyMap, profiles: settings.profiles });
  hub.onHit(showHit);
  hub.onRawMidi((m) => {
    currentDevice = 'midi';
    currentDeviceName = m.deviceName;
    if (!learning) return;
    const name = m.deviceName;
    const idx = settings.profiles.findIndex((p: { deviceNames: string[] }) => p.deviceNames.includes(name));
    const base = idx >= 0 ? settings.profiles[idx] : { ...hub.activeProfiles.get(name)!, name, deviceNames: [name] };
    const next = learnNote(base, m.note, { part: learning });
    if (idx >= 0) settings.profiles[idx] = next;
    else settings.profiles.push(next);
    hub.profiles = settings.profiles;
    hub.activeProfiles.set(name, next);
    learning = null;
    persist();
    renderKeys();
  });
  engine.onInterrupt(() => {
    simRunning = false;
  });
  $('#start-block').hidden = true;
  $('#main').hidden = false;
  buildPads();
  renderKeys();
  renderStatus();
  renderSpike();
  if (!midiSupported()) {
    $<HTMLButtonElement>('#midi').hidden = true;
    $('#midi-state').textContent = '이 브라우저는 MIDI를 지원하지 않아요(Safari·iOS). 키보드나 화면 패드로 연습할 수 있어요.';
  }
});

$('#midi').addEventListener('click', async () => {
  const ok = await hub.connectMidi();
  $('#midi-state').textContent = ok
    ? `연결됨: ${[...hub.activeProfiles.entries()].map(([n, p]) => `${n} (${p.name})`).join(', ') || '기기를 연결하면 바로 잡혀요'}`
    : 'MIDI를 열 수 없어요. 브라우저 권한을 확인해 주세요.';
});

$('#copy').addEventListener('click', async () => {
  const text = JSON.stringify({ calibration: settings.calibration, spike: settings.spike, ua: navigator.userAgent, outputLatency: engine.outputLatency }, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    $('#copy').textContent = '복사했어요';
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    $('#spike').append(ta);
  }
});

$('#reset').addEventListener('click', () => {
  settings.calibration = defaults().calibration;
  persist();
});


