// 입력 허브: 키보드·화면 패드·MIDI를 하나의 히트 이벤트 흐름으로 모은다(3.2).
// 입력 시각은 핸들러 실행 시각이 아니라 event.timeStamp를 클록 브리지로 오디오 축에 옮긴 값이다.
import type { ClockBridge } from '../audio/clock.ts';
import { PARTS } from '../schema/constants.ts';
import type { DrumPart } from '../schema/types.ts';
import { type KeyMap, decideKey, defaultKeyMap, keyLabel, keysByPart } from './keyboard.ts';
import { type KitProfile, decideNote, gmProfile, midiSupported, parseNoteOn, pickProfile } from './midi.ts';
import type { HitEvent, HitListener } from './types.ts';

export interface HubOptions {
  mode: 'single' | 'parts';
  keyMap?: KeyMap;
  profiles?: KitProfile[];
  /** 키보드 리스너를 붙일 곳(기본 window) */
  target?: Window | HTMLElement;
}

export class InputHub {
  private readonly listeners = new Set<HitListener>();
  private readonly lostListeners = new Set<(name: string) => void>();
  private readonly rawListeners = new Set<(e: { device: 'midi'; note: number; velocity: number; deviceName: string }) => void>();
  private readonly cleanups: (() => void)[] = [];
  mode: 'single' | 'parts';
  keyMap: KeyMap;
  profiles: KitProfile[];
  /** 현재 MIDI 입력 기기 이름 → 고른 프로필 */
  readonly activeProfiles = new Map<string, KitProfile>();
  /** 매핑에 없어 버린 MIDI 노트(계측용) */
  droppedNotes: number[] = [];

  constructor(
    private readonly bridge: ClockBridge,
    opts: HubOptions,
  ) {
    this.mode = opts.mode;
    this.keyMap = opts.keyMap ?? defaultKeyMap();
    this.profiles = opts.profiles ?? [gmProfile()];
    const target = opts.target ?? window;
    const onKey = (e: Event) => this.onKey(e as KeyboardEvent);
    target.addEventListener('keydown', onKey);
    this.cleanups.push(() => target.removeEventListener('keydown', onKey));
  }

  onHit(fn: HitListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 매핑과 상관없이 모든 MIDI 노트온(패드 지정·임계 측정용) */
  /** 입력 장치(MIDI)가 끊겼을 때. 연주 중이면 시도를 버린다(7.1 interrupted). */
  onDeviceLost(fn: (name: string) => void): () => void {
    this.lostListeners.add(fn);
    return () => this.lostListeners.delete(fn);
  }

  /** MIDI 연결 상태 변화(포트 하나). 끊긴 입력이면 알린다. */
  midiStateChanged(port: { type: string; state: string; name?: string | null }): void {
    if (port.type === 'input' && port.state === 'disconnected') for (const fn of this.lostListeners) fn(port.name ?? 'MIDI');
  }

  onRawMidi(fn: (e: { device: 'midi'; note: number; velocity: number; deviceName: string }) => void): () => void {
    this.rawListeners.add(fn);
    return () => this.rawListeners.delete(fn);
  }

  emit(hit: HitEvent): void {
    for (const fn of this.listeners) fn(hit);
  }

  private onKey(e: KeyboardEvent): void {
    const d = decideKey(e, this.keyMap, this.mode);
    if (d.preventDefault) e.preventDefault();
    if (!d.accept) return;
    this.emit({ time: this.bridge.perfToAudio(e.timeStamp), part: d.part, velocity: null, device: 'keyboard', source: e.code });
  }

  /** 화면 패드: pointerdown을 받는 요소를 붙인다. part 없으면 단일 성부용 패드. */
  attachPad(el: HTMLElement, part?: DrumPart): () => void {
    el.style.touchAction = 'none';
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      el.classList.add('pressed');
      setTimeout(() => el.classList.remove('pressed'), 90);
      this.emit({ time: this.bridge.perfToAudio(e.timeStamp), part: this.mode === 'parts' ? part : undefined, velocity: null, device: 'touch', source: `pointer:${e.pointerId}` });
    };
    const block = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('contextmenu', block);
    const off = () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('contextmenu', block);
    };
    this.cleanups.push(off);
    return off;
  }

  /** MIDI 연결. 미지원 브라우저면 false. */
  async connectMidi(): Promise<boolean> {
    if (!midiSupported()) return false;
    let access: MIDIAccess;
    try {
      access = await navigator.requestMIDIAccess();
    } catch {
      return false;
    }
    const bind = () => {
      access.inputs.forEach((input) => {
        const name = input.name ?? 'MIDI';
        this.activeProfiles.set(name, pickProfile(this.profiles, name));
        input.onmidimessage = (ev) => this.onMidi(ev, name);
      });
    };
    bind();
    access.onstatechange = (ev) => {
      const port = (ev as MIDIConnectionEvent).port;
      if (port) this.midiStateChanged(port);
      bind();
    };
    this.cleanups.push(() => access.inputs.forEach((i) => (i.onmidimessage = null)));
    return true;
  }

  private onMidi(ev: MIDIMessageEvent, deviceName: string): void {
    if (!ev.data) return;
    const n = parseNoteOn(ev.data);
    if (!n) return;
    for (const fn of this.rawListeners) fn({ device: 'midi', note: n.note, velocity: n.velocity, deviceName });
    const profile = this.activeProfiles.get(deviceName) ?? gmProfile();
    const d = decideNote(profile, n.note, this.mode);
    if (!d.accept) {
      this.droppedNotes.push(n.note);
      return;
    }
    this.emit({
      time: this.bridge.perfToAudio(ev.timeStamp),
      part: this.mode === 'parts' ? d.target?.part : undefined,
      articulation: d.target?.articulation,
      velocity: n.velocity,
      device: 'midi',
      source: `note:${n.note}`,
    });
  }

  /** 파트별 키 이름(화면 안내용) */
  keyHints(): Partial<Record<DrumPart, string>> {
    const out: Partial<Record<DrumPart, string>> = {};
    for (const [part, code] of Object.entries(keysByPart(this.keyMap)) as [DrumPart, string][]) out[part] = keyLabel(code);
    return out;
  }

  destroy(): void {
    for (const off of this.cleanups) off();
    this.cleanups.length = 0;
    this.listeners.clear();
  }
}

export function partLabel(part: DrumPart): string {
  return PARTS[part].label;
}
