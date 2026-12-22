// 시도 상태 머신(7.1).
//
//   idle ──(힌트 시연)──> demo ──> idle
//     └──> countIn ──> playing ──> result ──┬──> retry
//              │           │                └──> next
//              └───────────┴──> interrupted ──> idle   (시도 폐기)
//
// 일시정지는 없다. 끊긴 시도는 버린다.

export type GameState = 'idle' | 'demo' | 'countIn' | 'playing' | 'result' | 'interrupted';

const ALLOWED: Record<GameState, GameState[]> = {
  idle: ['demo', 'countIn'],
  demo: ['idle', 'interrupted'],
  countIn: ['playing', 'interrupted', 'idle'],
  playing: ['result', 'interrupted', 'idle'],
  result: ['idle', 'countIn', 'demo'],
  interrupted: ['idle'],
};

export function canTransition(from: GameState, to: GameState): boolean {
  return ALLOWED[from].includes(to);
}

export class StateMachine {
  private current: GameState = 'idle';
  private readonly listeners: ((to: GameState, from: GameState) => void)[] = [];

  get state(): GameState {
    return this.current;
  }

  on(fn: (to: GameState, from: GameState) => void): void {
    this.listeners.push(fn);
  }

  /** 허용되지 않는 전이는 무시하고 false */
  go(to: GameState): boolean {
    const from = this.current;
    if (from === to || !canTransition(from, to)) return false;
    this.current = to;
    for (const fn of this.listeners) fn(to, from);
    return true;
  }
}

/** 상태별 UI 노출·활성(7장·7.1) */
export function uiFor(state: GameState, track: 'practice' | 'sight') {
  return {
    padsActive: state === 'countIn' || state === 'playing',
    hintEnabled: (state === 'idle' || state === 'result') && track === 'practice',
    trackSwitch: state === 'idle' || state === 'result',
    partSelect: (state === 'idle' || state === 'result') && track === 'practice',
    start: state === 'idle' || state === 'result',
    quit: state === 'countIn' || state === 'playing' || state === 'demo',
  };
}

/**
 * 입력 수집 창(7.1): 수집 시작 = 첫 judgeable 음표 − EARLY_GRACE(파트마다 첫 음표 중 가장 이른 것).
 * 그 이전 입력(카운트인을 따라 치는 탭)은 무벌점으로 무시하고 어디에도 기록하지 않는다.
 * 결과로 넘어가는 시각 = 마지막 judgeable 음표 + LATE_GRACE(파트마다 가장 늦은 것).
 */
export function collectionWindow(windows: Iterable<{ t: number; earlyGrace: number; lateGrace: number; claimStart: number; absorbEnd: number }[]>): { start: number; end: number } {
  let start = Infinity;
  let end = -Infinity;
  for (const list of windows) {
    if (list.length === 0) continue;
    start = Math.min(start, list[0].t - list[0].earlyGrace);
    const last = list[list.length - 1];
    end = Math.max(end, last.t + last.lateGrace);
  }
  return { start, end };
}
