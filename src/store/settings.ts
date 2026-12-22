// 설정 모양과 기본값. 저장은 IndexedDB(store/db.ts).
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
  /** 판정 피드백음(옵션, 기본 끔): Perfect 맑은 톤 / 실수 둔탁한 톤(3.3) */
  feedbackSound: boolean;
  /** 홈 화면 추가 안내를 닫았는가 */
  installHintDismissed: boolean;
}

export function defaults(): Settings {
  return { keyMap: defaultKeyMap(), profiles: [gmProfile()], calibration: uncalibrated(), spike: [], hitSound: null, feedbackSound: false, installHintDismissed: false };
}
