// 설정 저장(임시). 구현 순서 7에서 IndexedDB로 옮긴다. 지금은 localStorage에 JSON 하나.
import { type CalibrationRecord, uncalibrated } from '../input/calibration.ts';
import { type KeyMap, defaultKeyMap } from '../input/keyboard.ts';
import { type KitProfile, gmProfile } from '../input/midi.ts';

export interface SpikeRun {
  method: 'tap-audio' | 'visual-pulse' | 'visual-simultaneity' | 'check';
  at: number;
  device: string;
  /** 결과값(ms): 합 지연 또는 a */
  valueMs: number;
  /** 흩어짐(ms): IQR 또는 표준편차 */
  spreadMs: number;
  accepted: boolean;
  samples: number[];
  note?: string;
}

export interface Settings {
  keyMap: KeyMap;
  profiles: KitProfile[];
  calibration: CalibrationRecord;
  /** 시각 측정 방식 스파이크 기록(방식 결정용) */
  spike: SpikeRun[];
  /** 입력 히트음(고지연 출력에서는 기본 끔) */
  hitSound: boolean | null;
}

const KEY = 'rm.settings.v1';

export function defaults(): Settings {
  return { keyMap: defaultKeyMap(), profiles: [gmProfile()], calibration: uncalibrated(), spike: [], hitSound: null };
}

export function loadSettings(storage: Storage | undefined = globalThis.localStorage): Settings {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return defaults();
    return { ...defaults(), ...JSON.parse(raw) };
  } catch {
    return defaults();
  }
}

export function saveSettings(s: Settings, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // 저장 공간이 없거나 막힘: 이번 세션에서만 유지
  }
}
