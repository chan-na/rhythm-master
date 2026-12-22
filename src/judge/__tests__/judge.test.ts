// 화면 없이 돌아가는 판정 시나리오 테스트(9장 구현 순서 4).
import { describe, expect, it } from 'vitest';
import drum from '../../schema/__tests__/fixtures/doc-example-drum-02-03.json';
import { annotatePattern } from '../../schema/infer.ts';
import type { DrumPart, Note, Pattern } from '../../schema/types.ts';
import { alignedErrors, detectDrift } from '../diagnose.ts';
import { Judge, type JudgeInput, type JudgeOptions } from '../judge.ts';
import { accentScore, summarize } from '../score.ts';
import { computeWindows, gradeFor } from '../windows.ts';

const DRUM = drum as Pattern;

/** 4분 하나 + 16분 12개(BPM 100: 박 600ms, 16분 150ms). 첫 4분이 d̂의 씨앗이 된다. */
function sixteenths(): Pattern {
  const notes: Note[] = [{ tick: 0, dur: 480 }];
  for (let t = 480; t < 1920; t += 120) notes.push({ tick: t, dur: 120 });
  return annotatePattern({ id: 's16', timeSignature: '4/4', bars: 1, recommendedBpm: 100, notes });
}

function eighths(bars = 1): Pattern {
  const notes: Note[] = [];
  for (let t = 0; t < 1920 * bars; t += 240) notes.push({ tick: t, dur: 240 });
  return annotatePattern({ id: 'e8', timeSignature: '4/4', bars, recommendedBpm: 120, notes });
}

function run(p: Pattern, hits: JudgeInput[], opts: JudgeOptions = {}) {
  const judge = new Judge(p, opts);
  for (const h of [...hits].sort((a, b) => a.time - b.time)) judge.input(h);
  judge.finish();
  const notes = judge.notes();
  const extras = judge.extraResults();
  return { judge, notes, extras, summary: summarize({ notes, extras, inputCount: judge.inputCount }) };
}

const targets = (p: Pattern, part?: DrumPart) => [...computeWindows(p).get(part ?? 'all')!].map((w) => w.t);

describe('판정 창(3.2.1)', () => {
  it('gap은 judgeable 음표 사이에서만, 창은 비대칭', () => {
    const p = annotatePattern({
      id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60,
      notes: [{ tick: 0, dur: 120 }, { tick: 120, dur: 120, rest: true }, { tick: 240, dur: 240 }, { tick: 480, dur: 1440 }],
    });
    const w = computeWindows(p).get('all')!;
    expect(w.map((n) => n.t)).toEqual([0, 500, 1000]);
    expect(w[0].late).toBe(80); // 쉼표까지(250ms)가 아니라 다음 음표까지 500ms
    expect(w[0].claimEnd).toBe(160); // min(250, LATE_GRACE 160)
    expect(w[1].early).toBe(80);
    expect(w[2].late).toBe(80); // 마지막: gap_next = ∞
    expect(w[2].claimEnd).toBe(1000 + 160); // LATE_GRACE 캡
    expect(w[0].claimStart).toBe(-160); // EARLY_GRACE 캡(첫 음표)
  });

  it('16분 @BPM 120은 정밀 구간: 창이 간격의 절반으로 클램프', () => {
    const w = computeWindows({ ...sixteenths(), recommendedBpm: 120 }).get('all')!;
    expect(w[3].early).toBe(62.5);
    expect(w[3].late).toBe(62.5);
    expect(w[3].perfectLate).toBe(31.25);
    expect(w[3].precise).toBe(true);
    expect(w[0].precise).toBe(false); // 첫 4분은 뒤 간격 500ms라 클램프 없음
  });

  it('스윙: 클램프는 feel 적용 후 ms에서', () => {
    const p = annotatePattern({ ...eighths(), feel: { type: 'swing', swingRatio: 2 / 3 } });
    const w = computeWindows(p).get('all')!;
    expect(w[1].t).toBeCloseTo(333.333, 2);
    expect(w[1].late).toBe(80); // 뒷음 간격 167ms → 83 > 80
    expect(w[1].early).toBe(80);
    const fast = computeWindows({ ...p, recommendedBpm: 140 }).get('all')!;
    expect(fast[1].late).toBeCloseTo(71.43, 1); // 문서 예시: 약 143ms 간격 → 71ms
  });

  it('등급', () => {
    const w = computeWindows(eighths()).get('all')![2];
    expect(gradeFor(w, 0)).toBe('perfect');
    expect(gradeFor(w, -40)).toBe('perfect');
    expect(gradeFor(w, 41)).toBe('good');
    expect(gradeFor(w, -80)).toBe('good');
    expect(gradeFor(w, -81)).toBe('early-miss');
    expect(gradeFor(w, 81)).toBe('late-miss');
  });
});

describe('단일 성부 시나리오', () => {
  it('정확히 친 입력: 전부 Perfect, 정확도 1, 별 셋', () => {
    const p = sixteenths();
    const { notes, extras, summary } = run(p, targets(p).map((time) => ({ time })));
    expect(notes.every((n) => n.grade === 'perfect')).toBe(true);
    expect(extras).toHaveLength(0);
    expect(summary.accuracy).toBe(1);
    expect(summary.stars).toBe(3);
    expect(summary.maxCombo).toBe(13);
  });

  it('일정하게 +90ms 늦은 입력: 전부 late-miss(+90). 부호가 뒤집히지 않는다', () => {
    const p = sixteenths();
    const { notes, extras, judge, summary } = run(p, targets(p).map((time) => ({ time: time + 90 })));
    expect(notes.map((n) => n.grade)).toEqual(new Array(13).fill('late-miss'));
    expect(notes.every((n) => Math.abs((n.errMs ?? 0) - 90) < 1e-6)).toBe(true);
    expect(extras).toHaveLength(0);
    expect(summary.recall).toBe(1);
    const drift = detectDrift(judge.errorsByPart(), notes);
    expect(drift).toMatchObject({ recalibrate: true, direction: 'late' });
  });

  it('고립 미스 후 정타 연쇄: 그 음표만 Miss, 연쇄 없음', () => {
    const p = sixteenths();
    const ts = targets(p);
    const { notes, extras } = run(p, ts.filter((_, i) => i !== 5).map((time) => ({ time })));
    expect(notes.map((n) => n.grade)).toEqual(ts.map((_, i) => (i === 5 ? 'miss' : 'perfect')));
    expect(extras).toHaveLength(0);
  });

  it('고립된 큰 지연 타건(+90): 그 음표만 late-miss, 다음 음표는 Perfect(한 번만 깎는다)', () => {
    const p = sixteenths();
    const ts = targets(p);
    const { notes, extras } = run(p, ts.map((time, i) => ({ time: i === 6 ? time + 90 : time })));
    expect(notes[6]).toMatchObject({ grade: 'late-miss', errMs: 90 });
    expect(notes[7].grade).toBe('perfect');
    expect(notes.filter((n) => n.grade !== 'perfect')).toHaveLength(1);
    expect(extras).toHaveLength(0);
  });

  it('조금 늦은 입력 하나: Miss + Extra가 아니라 late-miss 하나', () => {
    const p = eighths();
    const ts = targets(p);
    const { notes, extras } = run(p, ts.map((time, i) => ({ time: i === 3 ? time + 110 : time })));
    expect(notes[3]).toMatchObject({ grade: 'late-miss', errMs: 110 });
    expect(extras).toHaveLength(0);
  });

  it('너무 빠른 입력: early-miss(콤보는 끊기고 감점은 한 번)', () => {
    const p = eighths();
    const ts = targets(p);
    const { notes, extras, summary } = run(p, ts.map((time, i) => ({ time: i === 4 ? time - 100 : time })));
    expect(notes[4]).toMatchObject({ grade: 'early-miss', errMs: -100 });
    expect(extras).toHaveLength(0);
    expect(summary.maxCombo).toBe(4);
  });

  it('쉼표에서 친 입력과 같은 음표 두 번 친 입력은 과잉 입력', () => {
    const p = annotatePattern({
      id: 'r', timeSignature: '4/4', bars: 1, recommendedBpm: 60,
      notes: [{ tick: 0, dur: 480 }, { tick: 480, dur: 480, rest: true }, { tick: 960, dur: 480 }, { tick: 1440, dur: 480 }],
    });
    const { notes, extras, summary } = run(p, [{ time: 0 }, { time: 1000 }, { time: 2000 }, { time: 2030 }, { time: 3000 }]);
    expect(notes.map((n) => n.grade)).toEqual(['perfect', 'perfect', 'perfect']);
    expect(extras.map((e) => Math.round(e.atMs))).toEqual([1000, 2030]);
    expect(summary.precision).toBeCloseTo(3 / 5, 9);
  });

  it('마지막 음표 한참 뒤의 탭은 late-miss가 아니라 과잉 입력', () => {
    const p = eighths();
    const ts = targets(p);
    const { notes, extras } = run(p, [...ts.map((time) => ({ time })), { time: ts[ts.length - 1] + 400 }]);
    expect(notes.every((n) => n.grade === 'perfect')).toBe(true);
    expect(extras).toHaveLength(1);
  });

  it('난타는 정확도가 무너진다(F1)', () => {
    const p = eighths();
    const hits: JudgeInput[] = [];
    for (let t = -50; t < 2000; t += 62.5) hits.push({ time: t });
    const { summary } = run(p, hits);
    expect(summary.recall).toBe(1);
    expect(summary.accuracy).toBeLessThan(0.5);
  });

  it('아무것도 안 치면 정확도 0', () => {
    const { summary } = run(eighths(), []);
    expect(summary.accuracy).toBe(0);
    expect(summary.tally.miss).toBe(8);
  });

  it('스윙 뒷음: 스윙 시각에 치면 Perfect, 등분 시각에 치면 빠름', () => {
    const p = annotatePattern({ ...eighths(), feel: { type: 'swing', swingRatio: 2 / 3 } });
    const swung = run(p, targets(p).map((time) => ({ time })));
    expect(swung.notes.every((n) => n.grade === 'perfect')).toBe(true);
    const straight = run(p, targets(eighths()).map((time) => ({ time })));
    const offbeats = straight.notes.filter((_, i) => i % 2 === 1);
    expect(offbeats.every((n) => (n.errMs ?? 0) < -80 && n.grade === 'early-miss')).toBe(true);
    expect(straight.extras).toHaveLength(0);
  });

  it('진단 재정렬: 일정한 +90은 모든 음표가 +90으로 정렬된다', () => {
    const p = sixteenths();
    const r = run(p, targets(p).map((time) => ({ time: time + 90 })));
    const aligned = alignedErrors(r.judge.windows, r.judge.inputList(), r.notes);
    expect([...aligned.values()].every((v) => v !== null && Math.abs(v - 90) < 1e-6)).toBe(true);
  });
});

describe('파트 모드 시나리오(3.2.5)', () => {
  const D = annotatePattern(DRUM);
  const exact = (): JudgeInput[] => {
    const out: JudgeInput[] = [];
    for (const [part, list] of computeWindows(D)) for (const w of list) out.push({ time: w.t, part: part as DrumPart });
    return out;
  };

  it('정확히 친 8비트: 하이햇 8 · 스네어 2 · 킥 2 전부 Perfect', () => {
    const { notes, summary } = run(D, exact());
    expect(notes).toHaveLength(12);
    expect(notes.every((n) => n.grade === 'perfect')).toBe(true);
    expect(summary.byPart).toMatchObject({ hihat: { f1: 1, notes: 8 }, snare: { f1: 1 }, kick: { f1: 1 } });
  });

  it('같은 박의 킥은 하이햇의 창을 줄이지 않는다', () => {
    const w = computeWindows(D);
    expect(w.get('kick')![0].late).toBe(80); // 킥끼리 gap 1000ms(BPM 90 4분 두 개 간격)
    expect(w.get('hihat')![0].late).toBe(80);
  });

  it('스네어 자리에서 하이햇을 침: 파트 착오 한 번(Miss 하나), 과잉 입력으로 안 센다', () => {
    const snareT = computeWindows(D).get('snare')![0].t;
    const hits = exact().filter((h) => !(h.part === 'snare' && h.time === snareT));
    hits.push({ time: snareT + 10, part: 'hihat' });
    const { notes, extras, summary } = run(D, hits);
    const snare = notes.find((n) => n.part === 'snare' && n.t === snareT)!;
    expect(snare).toMatchObject({ grade: 'wrong-part', errMs: 10, hitPart: 'hihat' });
    expect(extras).toHaveLength(0);
    expect(summary.tally).toMatchObject({ wrongPart: 1, miss: 0, extra: 0, perfect: 11 });
    expect(summary.precision).toBe(1);
    expect(summary.recall).toBeCloseTo(11 / 12, 9);
  });

  it('파트 착오 후보가 정상 입력을 받으면 그 입력은 원래대로 과잉 입력', () => {
    const hits = exact();
    const snareT = computeWindows(D).get('snare')![0].t;
    hits.push({ time: snareT + 15, part: 'hihat' }); // 하이햇 두 번 + 스네어도 정상
    const { notes, extras } = run(D, hits);
    expect(notes.every((n) => n.grade === 'perfect')).toBe(true);
    expect(extras).toHaveLength(1);
    expect(extras[0].part).toBe('hihat');
  });

  it('패턴에 없는 파트(라이드)로 친 것도 파트 착오로 묶인다', () => {
    const hits = exact().filter((h) => !(h.part === 'kick' && h.time < 10));
    hits.push({ time: -5, part: 'ride' });
    const { notes, extras } = run(D, hits);
    expect(notes.find((n) => n.part === 'kick' && n.t === 0)).toMatchObject({ grade: 'wrong-part', hitPart: 'ride' });
    expect(extras).toHaveLength(0);
  });

  it('두 번 감점 선택지(pairWrongPart: false)', () => {
    const snareT = computeWindows(D).get('snare')![0].t;
    const hits = exact().filter((h) => !(h.part === 'snare' && h.time === snareT));
    hits.push({ time: snareT + 5, part: 'hihat' });
    const { summary } = run(D, hits, { pairWrongPart: false });
    expect(summary.tally).toMatchObject({ wrongPart: 0, miss: 1, extra: 1 });
  });

  it('부분 연습: 치지 않는 파트의 입력은 무시하고 offPartHits로 센다', () => {
    const hits = exact();
    const { notes, extras, judge, summary } = run(D, hits, { playParts: ['hihat'] });
    expect(notes).toHaveLength(8);
    expect(notes.every((n) => n.part === 'hihat' && n.grade === 'perfect')).toBe(true);
    expect(extras).toHaveLength(0);
    expect(judge.offPartHits).toBe(4);
    expect(summary.accuracy).toBe(1);
  });

  it('킥만 늦으면 캘리브레이션이 아니라 손발 습관', () => {
    const p = annotatePattern({
      id: 'k', timeSignature: '4/4', bars: 2, recommendedBpm: 90,
      notes: [
        ...Array.from({ length: 16 }, (_, i) => ({ tick: i * 240, dur: 240, part: 'hihat' as const })),
        ...Array.from({ length: 8 }, (_, i) => ({ tick: i * 480, dur: 480, part: 'kick' as const })),
      ],
    });
    const hits: JudgeInput[] = [];
    for (const [part, list] of computeWindows(p)) for (const w of list) hits.push({ time: w.t + (part === 'kick' ? 60 : 0), part: part as DrumPart });
    const r = run(p, hits);
    const drift = detectDrift(r.judge.errorsByPart(), r.notes, { thresholdMs: 45 });
    expect(drift.recalibrate).toBe(false);
    expect(drift.partHabit).toEqual(['kick']);
  });

  it('모든 파트가 같이 늦으면 캘리브레이션을 권한다', () => {
    const hits = exact().map((h) => ({ ...h, time: h.time + 60 }));
    const r = run(D, hits);
    expect(detectDrift(r.judge.errorsByPart(), r.notes).recalibrate).toBe(true);
  });
});

describe('실시간 사용: 시간 진행에 따라 Miss가 바로 확정된다', () => {
  it('advance로 시한을 지나면 Miss 이벤트가 나온다(마디 끝까지 기다리지 않음)', () => {
    const p = eighths();
    const judge = new Judge(p);
    const seen: string[] = [];
    judge.on((e) => e.type === 'note' && seen.push(`${e.result.t}:${e.result.grade}`));
    judge.input({ time: 0 });
    judge.advance(250 + 80 + 1);
    expect(seen).toEqual(['0:perfect', '250:miss']);
    judge.input({ time: 250 + 120 }); // 흡수 창 안 → late-miss로 바뀜
    expect(seen.at(-1)).toBe('250:late-miss');
  });
});

describe('불변 성질(무작위 입력)', () => {
  function rng(seed: number) {
    return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  }
  const D = annotatePattern(DRUM);

  it('입력 하나는 정확히 한 곳에: 귀속 + 파트 착오 + 과잉 = 입력 수, 음표마다 등급 하나', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const p = seed % 2 ? D : sixteenths();
      const parts: (DrumPart | undefined)[] = seed % 2 ? ['hihat', 'snare', 'kick', 'ride'] : [undefined];
      const hits: JudgeInput[] = [];
      const n = Math.floor(r() * 30);
      for (let i = 0; i < n; i++) hits.push({ time: r() * 3000 - 200, part: parts[Math.floor(r() * parts.length)] });
      const { notes, extras, judge, summary } = run(p, hits);
      const attributed = notes.filter((x) => ['perfect', 'good', 'early-miss', 'late-miss'].includes(x.grade)).length;
      expect(attributed + summary.tally.wrongPart + extras.length).toBe(judge.inputCount);
      expect(notes.length).toBe([...judge.windows.values()].reduce((a, l) => a + l.length, 0));
      expect(summary.accuracy).toBeGreaterThanOrEqual(0);
      expect(summary.accuracy).toBeLessThanOrEqual(1);
    }
  });

  it('실시간(잘게 advance)과 한꺼번에 넣은 결과가 같다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed * 7);
      const p = sixteenths();
      const ts = targets(p);
      const hits = ts.filter(() => r() > 0.15).map((t) => ({ time: t + (r() - 0.5) * 220 }));
      if (r() > 0.5) hits.push({ time: r() * 2400 });
      hits.sort((a, b) => a.time - b.time);
      const batch = run(p, hits);
      const live = new Judge(p);
      let k = 0;
      for (let now = -300; now < 3000; now += 16) {
        while (k < hits.length && hits[k].time <= now) live.input(hits[k++]);
        live.advance(now);
      }
      while (k < hits.length) live.input(hits[k++]);
      live.finish();
      expect(live.notes().map((x) => [x.grade, x.errMs])).toEqual(batch.notes.map((x) => [x.grade, x.errMs]));
      expect(live.extraResults().length).toBe(batch.extras.length);
    }
  });
});

describe('프리셋과 악센트', () => {
  it('프리셋은 등급만 바꾸고 귀속 경계는 그대로', () => {
    const p = eighths();
    const ts = targets(p);
    const hits = ts.map((time) => ({ time: time + 55 }));
    expect(run(p, hits, { preset: 'lenient' }).notes.every((n) => n.grade === 'good')).toBe(true);
    expect(run(p, hits, { preset: 'strict' }).notes.every((n) => n.grade === 'good')).toBe(true);
    expect(run(p, ts.map((time) => ({ time: time + 65 })), { preset: 'strict' }).notes.every((n) => n.grade === 'late-miss')).toBe(true);
  });

  it('악센트 채점은 벨로시티가 있는 입력만', () => {
    const p = annotatePattern({
      id: 'a', timeSignature: '4/4', bars: 1, recommendedBpm: 60,
      notes: [0, 480, 960, 1440].map((tick, i) => ({ tick, dur: 480, part: 'snare' as const, accent: (i % 2 ? 0 : 2) as 0 | 2 })),
    });
    const hits = computeWindows(p).get('snare')!.map((w, i) => ({ time: w.t, part: 'snare' as const, velocity: i === 3 ? 120 : i % 2 ? 30 : 110 }));
    const r = run(p, hits);
    const toAccent = (_: unknown, v: number) => (v <= 45 ? 0 : v >= 100 ? 2 : 1) as 0 | 1 | 2;
    expect(accentScore(r.notes, toAccent)).toEqual({ checked: 4, correct: 3, rate: 0.75 });
    const keys = run(p, hits.map((h) => ({ ...h, velocity: null })));
    expect(accentScore(keys.notes, toAccent).checked).toBe(0);
  });
});

describe('콤보 규칙(4.1)', () => {
  it('Perfect 누적, Good 유지(늘리지 않음), 나머지 초기화', () => {
    const p = eighths();
    const ts = targets(p);
    // P P G P P late P P
    const off = [0, 0, 60, 0, 0, 120, 0, 0];
    const { summary } = run(p, ts.map((t, i) => ({ time: t + off[i] })));
    expect(summary.tally).toMatchObject({ perfect: 6, good: 1, lateMiss: 1 });
    expect(summary.maxCombo).toBe(4); // P P (G 유지) P P → 4
  });
});
