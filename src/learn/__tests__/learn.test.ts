import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../../content/index.ts';
import { buildRecord, type AttemptRecord } from '../../game/record.ts';
import { allParts } from '../../game/session.ts';
import { Judge } from '../../judge/judge.ts';
import { type NoteWindow, computeWindows } from '../../judge/windows.ts';
import { MIN_ATTEMPTS, diagnose } from '../diagnose.ts';
import { applyAttempt, attendanceStreak, dailyPlan, dayNumber, drillPatterns, dueToday } from '../review.ts';

/** 결정적 의사난수(시드) */
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

/** 패턴을 치는 시도를 만든다. offset(w)로 음표마다 오차를 준다. */
function play(id: string, offset: (w: NoteWindow) => number, seed = 1, ts = 1000): AttemptRecord {
  const p = PATTERNS.find((x) => x.id === id)!;
  const r = rng(seed);
  const judge = new Judge(p);
  const hits = [...computeWindows(p).values()].flat().map((w) => ({ time: w.t + offset(w) + (r() - 0.5) * 16, part: w.part }));
  hits.sort((a, b) => a.time - b.time);
  for (const h of hits) judge.input(h);
  judge.finish();
  const parts = allParts(p);
  return buildRecord(judge, { patternId: p.id, track: 'practice', playParts: parts, allParts: parts, inputDevice: 'keyboard', calibrated: true, bpm: p.recommendedBpm, preset: 'default', hintsUsed: 0 }, ts).record;
}

describe('약점 진단(4.3)', () => {
  it('기준량 전에는 진단 대신 남은 횟수를 알려 준다', () => {
    const d = diagnose([play('meter-01-01', () => 0)]);
    expect(d.enough).toBe(false);
    expect(d.remaining).toBe(MIN_ATTEMPTS - 1);
    expect(d.findings).toEqual([]);
  });

  it('셋잇단만 서두르면 셋잇단을 짚고, 드릴 대상이 셋잇단이다', () => {
    const recs = Array.from({ length: 8 }, (_, i) => play(i % 2 ? 'meter-07-01' : 'meter-07-03', (w) => (w.value === 'triplet-8th' ? -35 : 0), i + 1));
    const d = diagnose(recs);
    expect(d.enough).toBe(true);
    const f = d.findings.find((x) => x.kind === 'bias' && x.drill && 'key' in x.drill && x.drill.key === 'triplet-8th');
    expect(f?.text).toMatch(/셋잇단 8분을 다른 음표보다 평균 3\dms 서둘러요/);
    expect(d.findings.some((x) => x.kind === 'bias' && x.drill && 'key' in x.drill && x.drill.key === 'quarter')).toBe(false);
  });

  it('고르게 늦으면 유형 탓이 아니라 캘리브레이션을 권한다', () => {
    const recs = Array.from({ length: 6 }, (_, i) => play('meter-03-01', () => 40, i + 1));
    const d = diagnose(recs);
    expect(d.findings[0].kind).toBe('offset');
    expect(d.findings[0].text).toContain('캘리브레이션');
    expect(d.findings.filter((x) => x.kind === 'bias')).toEqual([]);
  });

  it('킥만 늦으면 파트 지연을 말하고 킥 부분 연습을 권한다', () => {
    const recs = Array.from({ length: 6 }, (_, i) => play('drum-02-04', (w) => (w.part === 'kick' ? 30 : 0), i + 1));
    const d = diagnose(recs);
    const f = d.findings.find((x) => x.kind === 'part-lag');
    expect(f?.text).toMatch(/킥을 하이햇보다 평균 \d+ms 늦게 쳐요\. 발이 손을 따라가고 있어요/);
    expect(f?.drill).toEqual({ type: 'part', part: 'kick' });
  });

  it('들쭉날쭉하면 편차를 먼저 말한다', () => {
    const r = rng(7);
    const recs = Array.from({ length: 10 }, (_, i) => play('meter-01-01', () => (r() - 0.5) * 180, i + 1));
    const d = diagnose(recs);
    expect(d.findings.some((x) => x.kind === 'spread')).toBe(true);
  });

  it('쉼표 패턴의 과잉 입력이 잦으면 알려 준다', () => {
    const recs = Array.from({ length: 10 }, (_, i) => {
      const rec = play('meter-04-01', () => 0, i + 1);
      rec.extras.push({ atMs: 500, nearestTick: 480, errMs: 300 }, { atMs: 2500, nearestTick: 2400, errMs: 300 });
      return rec;
    });
    const d = diagnose(recs, { hasRest: (id) => id === 'meter-04-01' });
    expect(d.findings.some((x) => x.kind === 'extra' && x.text.includes('시도당 2.0회'))).toBe(true);
  });
});

describe('복습 큐와 하루 5분(4.4)', () => {
  const DAY = 86_400_000;
  const t0 = new Date(2026, 11, 1, 12).getTime();

  it('간격: 처음 클리어 → 1일 → 3일 → 7일 → 21일, 실패하면 1일로', () => {
    let q = applyAttempt({}, 'a', 2, t0);
    expect(q.a).toEqual({ step: 0, due: dayNumber(t0) + 1 });
    q = applyAttempt(q, 'a', 3, t0 + 3_600_000); // 같은 날 다시 쳐도 간격은 그대로
    expect(q.a.due).toBe(dayNumber(t0) + 1);
    q = applyAttempt(q, 'a', 2, t0 + DAY);
    expect(q.a).toEqual({ step: 1, due: dayNumber(t0) + 4 });
    q = applyAttempt(q, 'a', 2, t0 + 4 * DAY);
    expect(q.a.step).toBe(2);
    q = applyAttempt(q, 'a', 2, t0 + 11 * DAY);
    expect(q.a).toEqual({ step: 3, due: dayNumber(t0) + 32 });
    q = applyAttempt(q, 'a', 0, t0 + 40 * DAY);
    expect(q.a).toEqual({ step: 0, due: dayNumber(t0) + 41 });
    expect(applyAttempt({}, 'b', 0, t0)).toEqual({}); // 별이 없으면 큐에 넣지 않는다
  });

  it('오늘 복습은 오래 밀린 것부터', () => {
    const today = dayNumber(t0);
    const q = { x: { step: 1, due: today - 1 }, y: { step: 0, due: today - 3 }, z: { step: 0, due: today + 1 } };
    expect(dueToday(q, t0)).toEqual(['y', 'x']);
  });

  it('출석 스트릭은 오늘(또는 어제)까지 이어진 날 수', () => {
    const d = dayNumber(t0);
    expect(attendanceStreak([d - 2, d - 1, d], t0)).toBe(3);
    expect(attendanceStreak([d - 3, d - 2, d - 1], t0)).toBe(3);
    expect(attendanceStreak([d - 5, d - 2], t0)).toBe(0);
  });

  it('하루 5분: 복습 2 + 신규 1 + 초견 1', () => {
    const today = dayNumber(t0);
    const q = { 'drum-01-01': { step: 0, due: today }, 'drum-01-02': { step: 0, due: today - 1 }, 'drum-01-03': { step: 0, due: today } };
    const best = (stars: number, lastTs: number) => ({ stars, accuracy: 0.9, sight: false, lastTs, clearedTs: stars ? lastTs : null, attempts: 1 });
    const progress = { 'drum-01-01': best(2, t0 - DAY), 'drum-01-02': best(1, t0 - 2 * DAY), 'drum-01-03': best(3, t0 - DAY) };
    const plan = dailyPlan(q, progress, PATTERNS, t0);
    expect(plan.map((x) => x.kind)).toEqual(['review', 'review', 'new', 'sight']);
    expect(plan[0].patternId).toBe('drum-01-02');
    const fresh = PATTERNS.find((p) => p.id === plan[2].patternId)!;
    expect(fresh.course).toBe('drum');
    expect(progress[plan[3].patternId as keyof typeof progress]).toBeUndefined();
  });

  it('약점 드릴(대체안): 그 유형 비중이 높은 큐레이션 패턴', () => {
    const list = drillPatterns('value', 'triplet-8th', PATTERNS);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((p) => p.notes.some((n) => n.value === 'triplet-8th'))).toBe(true);
    expect(drillPatterns('tag', 'syncopation', PATTERNS)[0].notes.some((n) => n.tags?.includes('syncopation'))).toBe(true);
  });
});
