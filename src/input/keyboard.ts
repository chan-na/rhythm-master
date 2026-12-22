// 키보드 입력(3.2, 3.2.5): event.code로 파트를 찾고(자판 배열과 무관), 리핏을 버리고, 스페이스 스크롤을 막는다.
import { DRUM_PARTS, PARTS } from '../schema/constants.ts';
import type { DrumPart } from '../schema/types.ts';

/** event.code → 파트 */
export type KeyMap = Record<string, DrumPart>;

export function defaultKeyMap(): KeyMap {
  const map: KeyMap = {};
  for (const part of DRUM_PARTS) map[PARTS[part].key] = part;
  return map;
}

/** 파트 → 키 코드(표시용) */
export function keysByPart(map: KeyMap): Partial<Record<DrumPart, string>> {
  const out: Partial<Record<DrumPart, string>> = {};
  for (const [code, part] of Object.entries(map)) out[part] = code;
  return out;
}

/** 키 하나를 다른 파트에 붙인다. 그 파트에 붙어 있던 옛 키와, 그 키에 붙어 있던 옛 파트는 떨어진다. */
export function assignKey(map: KeyMap, part: DrumPart, code: string): KeyMap {
  const next: KeyMap = {};
  for (const [c, p] of Object.entries(map)) if (p !== part && c !== code) next[c] = p;
  next[code] = part;
  return next;
}

/** 화면에 보일 키 이름 */
export function keyLabel(code: string): string {
  if (code === 'Space') return 'Space';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

export interface KeyDecision {
  /** 히트로 받을지 */
  accept: boolean;
  /** 파트(매핑 있는 키) */
  part?: DrumPart;
  /** 브라우저 기본 동작(스크롤 등)을 막을지 */
  preventDefault: boolean;
}

interface KeyLike {
  code: string;
  repeat: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}

function isTextField(t: EventTarget | null | undefined): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true;
}

/**
 * keydown 하나를 어떻게 다룰지 정한다.
 * - 리핏(event.repeat)은 버린다.
 * - 단축키(Ctrl/⌘/Alt 조합)와 글 입력 칸 안의 키는 건드리지 않는다.
 * - 파트 모드: 매핑된 키만 히트. 단일 성부 모드: 아무 키나 히트(Tab·Escape 등 조작 키 제외).
 */
export function decideKey(e: KeyLike, map: KeyMap, mode: 'single' | 'parts'): KeyDecision {
  if (e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target)) return { accept: false, preventDefault: false };
  const part = map[e.code];
  const mapped = part !== undefined;
  const control = ['Tab', 'Escape', 'Enter', 'ShiftLeft', 'ShiftRight', 'CapsLock'].includes(e.code) || e.code.startsWith('Arrow') || /^F\d+$/.test(e.code);
  const accept = !e.repeat && (mode === 'parts' ? mapped : !control);
  const preventDefault = e.code === 'Space' || mapped;
  return { accept, part: mode === 'parts' ? part : undefined, preventDefault };
}
