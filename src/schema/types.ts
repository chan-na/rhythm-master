// RhythmMaster 패턴 스키마 (기획 문서 6장, 결정 1~8).
//
// ⚠ 저장 포맷의 `tick`은 항상 straight(등분)이다.
//   `feel`(스윙)은 저장값을 바꾸지 않고 tick → ms 변환 함수만 교체한다(결정 5-b).
//   tick에 손대서 스윙을 표현하지 말 것.

export type DrumPart =
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'hihat-foot'
  | 'ride'
  | 'crash'
  | 'tom-high'
  | 'tom-mid'
  | 'tom-floor';

export type Voice = 1 | 2;

export type BeatUnit = 'quarter' | 'dotted-quarter' | 'eighth' | 'half';

export type Course = 'drum' | 'meter' | 'groove' | 'custom';

export interface Tuplet {
  /** 같은 id를 가진 연속된 음표(쉼표 포함)가 하나의 잇단음표 묶음이다(결정 6). */
  id: string;
  /** num개를 den개의 시간에. 셋잇단 = 3:2, 6/8 2잇단 = 2:3 */
  num: number;
  den: number;
}

export interface Note {
  /** 패턴 시작점 기준 절대 위치(정수 tick, 1박 = 480). 항상 straight. */
  tick: number;
  /** 길이(tick). 표기 가능한 음가여야 한다(I11). */
  dur: number;
  rest?: boolean;
  /** 다음 음표(같은 성부·같은 파트)와 이어짐. 뒷 음표는 judgeable이 아니다. */
  tie?: boolean;
  tuplet?: Tuplet;
  /** 음가 태그. 배타적 1개. 비어 있으면 도구가 추론한다. */
  value?: string;
  /** 맥락 태그. 다중. 도구가 추론하고 수동 태그는 보존한다. */
  tags?: string[];
  /** 드럼 파트. 파트 모드에서 쉼표가 아닌 모든 음표에 필수. */
  part?: DrumPart;
  /** 파트별 주법. 소리·악보 전용, 채점하지 않는다. */
  articulation?: string;
  /** 1 = 손(기둥 위), 2 = 발(기둥 아래). 미지정 시 part에서 파생. 파트 모드 쉼표에는 필수. */
  voice?: Voice;
  /** 표시 전용. 판정하지 않는다. */
  sticking?: 'R' | 'L';
  /** 0 = 여림(고스트), 1 = 보통, 2 = 강 */
  accent?: 0 | 1 | 2;
}

export interface Feel {
  type: 'straight' | 'swing';
  /** 한 쌍에서 앞 음이 차지하는 비율. 0.5 = 등분, 허용 [0.5, 0.75] */
  swingRatio?: number;
  swingUnit?: '8th' | '16th';
}

export interface Listening {
  videoId: string;
  start?: number;
  end?: number;
  /** 콘텐츠 제작 시 실제로 임베드를 시도해 확인한 값(KR 기준) */
  embeddable: boolean;
  title?: string;
  artist?: string;
}

export interface Pattern {
  id: string;
  course?: Course;
  level?: number;
  title?: string;
  timeSignature: string;
  beatUnit?: BeatUnit;
  beatGroups?: number[];
  bars: number;
  ppq?: number;
  pickupTicks?: number;
  recommendedBpm: number;
  /** 다른 템포로 연습할 BPM 목록(템포 축). */
  tempos?: number[];
  feel?: Feel;
  groove?: string;
  genre?: string;
  listening?: Listening;
  /** 부분 연습 권장 쌓기 순서(파트 집합의 배열, 3.6) */
  layering?: DrumPart[][];
  /** 배경 기준 성부. 채점 대상이 아니다. */
  referenceLayer?: Note[];
  notes: Note[];
}

export type PatternMode = 'single' | 'parts';
