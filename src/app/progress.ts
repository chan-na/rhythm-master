// 진도·시도 기록·리포트(임시 저장). 구현 순서 7에서 IndexedDB + 내보내기로 옮긴다.
import type { AttemptRecord } from '../game/record.ts';

export interface Progress {
  /** 패턴별 최고 기록(모든 파트를 친 시도만) */
  best: Record<string, { stars: number; accuracy: number; sight: boolean }>;
  /** 최근 시도(롤링) */
  attempts: AttemptRecord[];
}

const KEY = 'rm.progress.v1';
const REPORTS = 'rm.reports.v1';
const MAX_ATTEMPTS = 200;

export function loadProgress(storage: Storage | undefined = globalThis.localStorage): Progress {
  try {
    const raw = storage?.getItem(KEY);
    if (raw) return { best: {}, attempts: [], ...JSON.parse(raw) };
  } catch {
    // 손상된 값은 무시
  }
  return { best: {}, attempts: [] };
}

function save(p: Progress, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(p));
  } catch {
    // 공간 부족: 오래된 시도를 줄여 다시
    try {
      storage?.setItem(KEY, JSON.stringify({ ...p, attempts: p.attempts.slice(-50) }));
    } catch {
      /* 포기 */
    }
  }
}

/** 시도를 쌓는다. counted가 false면(구간 반복) 진도는 건드리지 않는다. */
export function recordAttempt(p: Progress, rec: AttemptRecord, counted: boolean, storage?: Storage): Progress {
  const next: Progress = { best: { ...p.best }, attempts: [...p.attempts, rec].slice(-MAX_ATTEMPTS) };
  if (counted && rec.fullParts) {
    const prev = next.best[rec.patternId];
    const sight = rec.track === 'sight' && rec.result.stars > 0;
    next.best[rec.patternId] = {
      stars: Math.max(prev?.stars ?? 0, rec.result.stars),
      accuracy: Math.max(prev?.accuracy ?? 0, rec.result.accuracy),
      sight: (prev?.sight ?? false) || sight,
    };
  }
  save(next, storage);
  return next;
}

/** "판정이 이상해요" 스냅샷을 쌓는다(내보내기에 실려 나감). */
export function saveReport(snapshot: unknown, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    const list = JSON.parse(storage?.getItem(REPORTS) ?? '[]') as unknown[];
    list.push(snapshot);
    storage?.setItem(REPORTS, JSON.stringify(list.slice(-50)));
  } catch {
    /* 저장 실패는 조용히 */
  }
}
