import type { DrumPart } from '../schema/types.ts';

export type InputDevice = 'keyboard' | 'touch' | 'midi';

/**
 * 히트 이벤트(3.2). 어느 입력이든 판정 엔진에는 이 모양으로 들어간다.
 * time은 마스터 클록(AudioContext.currentTime) 축의 초이며, 입력 보정 k는 아직 빼지 않은 값이다.
 */
export interface HitEvent {
  time: number;
  /** 입력 매핑이 정한 파트. 매핑 없는 입력(단일 성부용 아무 키)은 undefined */
  part?: DrumPart;
  /** MIDI에서만. 나머지는 null */
  velocity: number | null;
  /** MIDI에서 받은 아티큘레이션(기록용, 채점하지 않음) */
  articulation?: string;
  device: InputDevice;
  /** 원래 입력: 키 코드, 포인터 id, MIDI 노트 */
  source: string;
}

export type HitListener = (hit: HitEvent) => void;
