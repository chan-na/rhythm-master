// playhead 좌표(3.1): 시간에 선형 매핑하지 않고 앵커 사이를 구간 선형 보간한다.
// 앵커 시각은 판정 목표 시각과 같은 데이터(tick → ms, feel 포함)에서 나온다 → 보이는 위치와 채점 기준이 일치.
// 스윙에서 커서가 절뚝이는 것은 의도다(결정 5-b): 앵커 x는 straight 조판, 시각은 swing 매핑.
import { tickToMs } from '../schema/derive.ts';
import type { Pattern } from '../schema/types.ts';
import type { RenderedAnchor } from './render.ts';

export interface TimedAnchor {
  /** ms, 패턴 tick 0 기준 */
  t: number;
  x: number;
}

/** 앵커에 시각을 붙인다. 시작점(첫 음표 한 박 앞, startX)을 맨 앞에 더한다. */
export function timeAnchors(p: Pattern, anchors: RenderedAnchor[], startX: number, bpm: number = p.recommendedBpm, beatMs = 0): TimedAnchor[] {
  const out = anchors.map((a) => ({ t: tickToMs(p, a.tick, bpm), x: a.x })).sort((a, b) => a.t - b.t || a.x - b.x);
  // 같은 시각에 둘(마디 끝 마디선 + 다음 마디 첫 음표)이면 커서는 음표 쪽으로 곧장 간다
  const dedup: TimedAnchor[] = [];
  for (const a of out) {
    const last = dedup[dedup.length - 1];
    if (last && Math.abs(last.t - a.t) < 1e-9) last.x = Math.max(last.x, a.x);
    else dedup.push({ ...a });
  }
  if (dedup.length && beatMs > 0) dedup.unshift({ t: dedup[0].t - beatMs, x: startX });
  return dedup;
}

/** 시각 t(ms)의 커서 x. 첫 앵커 전에는 첫 x, 마지막 뒤에는 마지막 x에 머문다. */
export function playheadX(anchors: TimedAnchor[], t: number): number {
  if (anchors.length === 0) return 0;
  if (t <= anchors[0].t) return anchors[0].x;
  // 이진 탐색
  let lo = 0;
  let hi = anchors.length - 1;
  if (t >= anchors[hi].t) return anchors[hi].x;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = anchors[lo];
  const b = anchors[hi];
  return a.x + ((b.x - a.x) * (t - a.t)) / (b.t - a.t);
}
