// 복습 큐(4.4)와 "하루 5분" 계획. 클리어한 패턴도 간격을 두고 다시 꺼낸다(1일 → 3일 → 7일 → 3주).
// 날짜는 사용자 기기의 지역 날짜(자정 기준)로 센다.
import type { Best } from '../store/db.ts';
import type { Pattern } from '../schema/types.ts';
import { judgeableNotes } from '../schema/derive.ts';

export const INTERVALS_DAYS = [1, 3, 7, 21];

export interface ReviewItem {
  /** INTERVALS_DAYS의 몇 번째 간격을 기다리는 중인가 */
  step: number;
  /** 다시 꺼낼 날(지역 날짜 번호) */
  due: number;
}

export type ReviewQueue = Record<string, ReviewItem>;

const DAY = 86_400_000;

/** 지역 날짜 번호(1970-01-01부터 며칠째, 기기 시간대 기준) */
export function dayNumber(ts: number): number {
  const d = new Date(ts);
  return Math.floor((ts - d.getTimezoneOffset() * 60_000) / DAY);
}

/**
 * 진도에 들어가는 시도 하나를 큐에 반영한다(진도에 안 들어가는 시도는 부르지 않는다).
 * - 처음 별을 받으면 1일 뒤 복습
 * - 복습 날(이후)에 별을 받으면 다음 간격으로, 못 받으면 1일 뒤 다시
 * - 복습 날 전에 친 것은 바꾸지 않는다(몰아치기는 간격을 줄이지 않는다)
 */
export function applyAttempt(q: ReviewQueue, patternId: string, stars: number, ts: number): ReviewQueue {
  const today = dayNumber(ts);
  const cur = q[patternId];
  const next = { ...q };
  if (!cur) {
    if (stars > 0) next[patternId] = { step: 0, due: today + INTERVALS_DAYS[0] };
    return next;
  }
  if (today < cur.due) return next;
  if (stars > 0) {
    const step = Math.min(cur.step + 1, INTERVALS_DAYS.length - 1);
    next[patternId] = { step, due: today + INTERVALS_DAYS[step] };
  } else {
    next[patternId] = { step: 0, due: today + INTERVALS_DAYS[0] };
  }
  return next;
}

/** 오늘 복습할 패턴(오래 밀린 것부터) */
export function dueToday(q: ReviewQueue, now: number, exists: (id: string) => boolean = () => true): string[] {
  const today = dayNumber(now);
  return Object.entries(q)
    .filter(([id, it]) => it.due <= today && exists(id))
    .sort((a, b) => a[1].due - b[1].due || a[0].localeCompare(b[0]))
    .map(([id]) => id);
}

/** 출석 스트릭: 오늘(또는 어제)까지 이어진 연습한 날 수. 정확도가 아니라 출석에 붙인다(4.4). */
export function attendanceStreak(days: number[], now: number): number {
  const set = new Set(days);
  let d = dayNumber(now);
  if (!set.has(d)) d--;
  let n = 0;
  while (set.has(d)) {
    n++;
    d--;
  }
  return n;
}

export interface PlanItem {
  kind: 'review' | 'new' | 'sight';
  patternId: string;
}

/**
 * "하루 5분" 루틴: 복습 2 + 신규 1 + 초견 1(4.4).
 * - 신규: 지금 하는 코스(마지막으로 친 패턴의 코스, 없으면 드럼)에서 아직 별이 없는 첫 패턴
 * - 초견: 같은 코스에서 아직 한 번도 안 친 패턴 중 지금 단계 이하인 것(없으면 다음 단계 것)
 */
export function dailyPlan(q: ReviewQueue, progress: Record<string, Best>, patterns: Pattern[], now: number): PlanItem[] {
  const ids = new Set(patterns.map((p) => p.id));
  const plan: PlanItem[] = dueToday(q, now, (id) => ids.has(id))
    .slice(0, 2)
    .map((id) => ({ kind: 'review' as const, patternId: id }));
  const last = Object.entries(progress)
    .filter(([id]) => ids.has(id))
    .sort((a, b) => b[1].lastTs - a[1].lastTs)[0];
  const course = (last && patterns.find((p) => p.id === last[0])?.course) ?? 'drum';
  const list = patterns.filter((p) => p.course === course);
  const fresh = list.find((p) => (progress[p.id]?.stars ?? 0) === 0 && !plan.some((x) => x.patternId === p.id));
  if (fresh) plan.push({ kind: 'new', patternId: fresh.id });
  const level = fresh?.level ?? Math.max(0, ...list.filter((p) => progress[p.id]).map((p) => p.level ?? 0));
  const unseen = list.filter((p) => !progress[p.id] && p.id !== fresh?.id);
  const sight = unseen.filter((p) => (p.level ?? 0) <= level).at(-1) ?? unseen[0];
  if (sight) plan.push({ kind: 'sight', patternId: sight.id });
  return plan;
}

/**
 * 약점 드릴 대체안(9장 "범위가 줄어들 수 있는 지점"): 큐레이션 패턴 중 그 유형 음표 비중이 높은 것.
 * 랜덤 생성(구현 순서 10)이 들어오면 그쪽이 먼저 쓰인다.
 */
export function drillPatterns(type: 'value' | 'tag', key: string, patterns: Pattern[], limit = 3): Pattern[] {
  const scored = patterns
    .filter((p) => p.course === 'meter' || p.course === 'drum')
    .map((p) => {
      const notes = [...judgeableNotes(p).values()].flat();
      const hit = notes.filter((n) => (type === 'value' ? n.value === key : n.tags.includes(key))).length;
      return { p, share: notes.length ? hit / notes.length : 0, hit };
    })
    .filter((x) => x.hit >= 2);
  scored.sort((a, b) => b.share - a.share || (a.p.level ?? 0) - (b.p.level ?? 0));
  return scored.slice(0, limit).map((x) => x.p);
}
