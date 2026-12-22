// MIDI 입력(3.2.3): 노트 → 파트 킷 프로필, 패드 쳐서 지정하기, 벨로시티 → 악센트.
// Web MIDI는 HTTPS와 권한이 필요하고 Safari·iOS는 지원하지 않는다 → 기능 감지 후 숨긴다.
import type { DrumPart } from '../schema/types.ts';

export interface NoteTarget {
  part: DrumPart;
  articulation?: string;
}

export interface KitProfile {
  name: string;
  /** 이 프로필을 자동으로 고를 MIDI 기기 이름(포함 검색) */
  deviceNames: string[];
  /** 노트 번호 → 파트(+아티큘레이션) */
  notes: Record<number, NoteTarget>;
  /** 파트별 벨로시티 임계 [여림 상한, 강 하한]. 없으면 기본값 */
  accentThresholds?: Partial<Record<DrumPart, [number, number]>>;
  /** 단일 성부 모드에서 히트로 받을 노트(비우면 아무 노트) */
  singleModeNotes?: number[];
}

/** GM 드럼 맵 기본 프로필(3.2.5 파트 표) */
export function gmProfile(): KitProfile {
  const notes: Record<number, NoteTarget> = {
    35: { part: 'kick' },
    36: { part: 'kick' },
    37: { part: 'snare', articulation: 'cross-stick' },
    38: { part: 'snare', articulation: 'normal' },
    40: { part: 'snare', articulation: 'rimshot' },
    42: { part: 'hihat', articulation: 'closed' },
    46: { part: 'hihat', articulation: 'open' },
    44: { part: 'hihat-foot' },
    51: { part: 'ride', articulation: 'bow' },
    59: { part: 'ride', articulation: 'bow' },
    53: { part: 'ride', articulation: 'bell' },
    49: { part: 'crash' },
    57: { part: 'crash' },
    50: { part: 'tom-high' },
    48: { part: 'tom-high' },
    47: { part: 'tom-mid' },
    45: { part: 'tom-mid' },
    43: { part: 'tom-floor' },
    41: { part: 'tom-floor' },
  };
  return { name: 'GM 기본', deviceNames: [], notes };
}

/** 기기 이름으로 프로필을 고른다. 맞는 게 없으면 GM 기본. */
export function pickProfile(profiles: KitProfile[], deviceName: string): KitProfile {
  const lower = deviceName.toLowerCase();
  return profiles.find((p) => p.deviceNames.some((n) => n && lower.includes(n.toLowerCase()))) ?? gmProfile();
}

/** 패드 쳐서 지정하기: 친 노트를 그 파트로 바꾼다. 같은 노트의 옛 지정은 지운다. */
export function learnNote(profile: KitProfile, note: number, target: NoteTarget): KitProfile {
  return { ...profile, notes: { ...profile.notes, [note]: target } };
}

export const DEFAULT_THRESHOLDS: [number, number] = [45, 100];

/** 벨로시티 → 악센트(0 여림, 1 보통, 2 강). 임계는 파트별. */
export function velocityToAccent(profile: KitProfile, part: DrumPart, velocity: number): 0 | 1 | 2 {
  const [soft, loud] = profile.accentThresholds?.[part] ?? DEFAULT_THRESHOLDS;
  if (velocity <= soft) return 0;
  if (velocity >= loud) return 2;
  return 1;
}

/**
 * "세게 몇 번 / 여리게 몇 번" 탭으로 파트별 임계를 개인화한다.
 * 여린 탭의 상위값과 센 탭의 하위값 사이를 세 칸으로 나눈다.
 */
export function thresholdsFromTaps(soft: number[], loud: number[]): [number, number] {
  if (soft.length === 0 || loud.length === 0) return DEFAULT_THRESHOLDS;
  const s = [...soft].sort((a, b) => a - b);
  const l = [...loud].sort((a, b) => a - b);
  const softHigh = s[Math.floor((s.length - 1) * 0.75)];
  const loudLow = l[Math.floor((l.length - 1) * 0.25)];
  if (loudLow <= softHigh) return DEFAULT_THRESHOLDS;
  const gap = (loudLow - softHigh) / 3;
  return [Math.round(softHigh + gap), Math.round(loudLow - gap)];
}

export interface ParsedNote {
  note: number;
  velocity: number;
  channel: number;
}

/** MIDI 메시지에서 노트온만 꺼낸다(벨로시티 0 노트온은 노트오프). CC(하이햇 페달 CC4 등)는 쓰지 않는다. */
export function parseNoteOn(data: ArrayLike<number>): ParsedNote | null {
  if (data.length < 3) return null;
  const status = data[0] & 0xf0;
  if (status !== 0x90 || data[2] === 0) return null;
  return { note: data[1], velocity: data[2], channel: data[0] & 0x0f };
}

export interface MidiDecision {
  accept: boolean;
  target?: NoteTarget;
}

/** 노트 하나를 어떻게 받을지. 매핑에 없는 노트는 버린다(계측에만 남김). */
export function decideNote(profile: KitProfile, note: number, mode: 'single' | 'parts'): MidiDecision {
  if (mode === 'single') {
    const allowed = profile.singleModeNotes;
    return { accept: !allowed || allowed.length === 0 || allowed.includes(note) };
  }
  const target = profile.notes[note];
  return target ? { accept: true, target } : { accept: false };
}

export function midiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof (navigator as Navigator & { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';
}
