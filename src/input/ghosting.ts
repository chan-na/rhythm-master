// 키보드 동시 입력 확인(3.2.5, 11장 A8). 노트북 키보드 다수는 일부 키 조합의 동시 누름을 놓친다.
// 첫 파트 패턴 진입 시 "킥+하이햇", "킥+스네어+하이햇"을 동시에 누르게 해서 확인한다.
import type { DrumPart } from '../schema/types.ts';

export const DEFAULT_CHORDS: DrumPart[][] = [
  ['kick', 'hihat'],
  ['kick', 'snare'],
  ['snare', 'hihat'],
  ['kick', 'snare', 'hihat'],
];

export interface KeyPress {
  part: DrumPart;
  /** 초 */
  time: number;
}

/**
 * 한 번의 "동시 누름" 시도에서 들어온 키들을 보고, 목표 화음의 파트가 모두 창 안에 들어왔는지 본다.
 * 사람 손의 동시 누름은 수십 ms 벌어질 수 있으므로 창은 넉넉히(기본 120ms).
 */
export function chordCaptured(target: DrumPart[], presses: KeyPress[], windowSec = 0.12): { ok: boolean; missing: DrumPart[] } {
  if (presses.length === 0) return { ok: false, missing: [...target] };
  const first = Math.min(...presses.map((p) => p.time));
  const inWindow = new Set(presses.filter((p) => p.time - first <= windowSec).map((p) => p.part));
  const missing = target.filter((p) => !inWindow.has(p));
  return { ok: missing.length === 0, missing };
}

export interface GhostingReport {
  chord: DrumPart[];
  /** 시도 횟수와 성공 횟수 */
  tries: number;
  captured: number;
  missingSeen: DrumPart[];
}

/** 같은 화음을 여러 번 눌러 본 결과를 모은다. 한 번이라도 모두 들어왔으면 키보드가 받을 수 있는 조합이다. */
export function summarizeChord(chord: DrumPart[], attempts: KeyPress[][], windowSec?: number): GhostingReport {
  const missing = new Set<DrumPart>();
  let captured = 0;
  for (const a of attempts) {
    const r = chordCaptured(chord, a, windowSec);
    if (r.ok) captured++;
    else r.missing.forEach((m) => missing.add(m));
  }
  return { chord, tries: attempts.length, captured, missingSeen: [...missing] };
}

/** 놓친 조합이 있으면 바꿔 볼 키 배치 후보(서로 다른 손·다른 줄에 흩어 놓은 배치) */
export const ALTERNATIVE_LAYOUTS: Record<string, Partial<Record<DrumPart, string>>> = {
  '아래 줄': { kick: 'KeyB', snare: 'KeyV', hihat: 'KeyN' },
  '가운데 줄': { kick: 'Space', snare: 'KeyD', hihat: 'KeyK' },
  '방향키 쪽': { kick: 'Space', snare: 'KeyA', hihat: 'ArrowUp' },
};
