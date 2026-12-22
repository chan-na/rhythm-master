// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { ClockBridge } from '../../audio/clock.ts';
import { InputHub } from '../hub.ts';
import type { HitEvent } from '../types.ts';

function hubWith(mode: 'single' | 'parts') {
  // 오디오 축 = performance 축 + 2초
  const bridge = new ClockBridge({ get currentTime() { return 12; } }, { now: () => 10000 });
  bridge.anchor();
  const hub = new InputHub(bridge, { mode });
  const hits: HitEvent[] = [];
  hub.onHit((h) => hits.push(h));
  return { hub, hits };
}

it('키보드: 파트 매핑, event.timeStamp를 오디오 축으로, 리핏 무시', () => {
  const { hub, hits } = hubWith('parts');
  const space = new KeyboardEvent('keydown', { code: 'Space', cancelable: true });
  window.dispatchEvent(space);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat: true }));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
  expect(hits.map((h) => h.part)).toEqual(['kick']);
  expect(hits[0].time).toBeCloseTo(space.timeStamp / 1000 + 2, 6);
  expect(space.defaultPrevented).toBe(true);
  hub.destroy();
});

it('화면 패드: pointerdown 하나로 히트, 포인터마다 따로', () => {
  const { hub, hits } = hubWith('parts');
  const el = document.createElement('div');
  document.body.append(el);
  hub.attachPad(el, 'snare');
  el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch', cancelable: true }));
  el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'touch', cancelable: true }));
  expect(hits.map((h) => [h.part, h.device, h.source])).toEqual([
    ['snare', 'touch', 'pointer:1'],
    ['snare', 'touch', 'pointer:2'],
  ]);
  expect(el.style.touchAction).toBe('none');
  hub.destroy();
});

it('단일 성부 모드는 파트 없이 아무 키나', () => {
  const { hub, hits } = hubWith('single');
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
  expect(hits).toHaveLength(1);
  expect(hits[0].part).toBeUndefined();
  hub.destroy();
});

describe('MIDI 장치 끊김', () => {
  it('입력 포트가 disconnected가 되면 알린다(출력 포트·연결은 무시)', () => {
    const { hub } = hubWith('parts');
    const lost: string[] = [];
    hub.onDeviceLost((n) => lost.push(n));
    hub.midiStateChanged({ type: 'output', state: 'disconnected', name: 'Out' });
    hub.midiStateChanged({ type: 'input', state: 'connected', name: 'TD-07' });
    hub.midiStateChanged({ type: 'input', state: 'disconnected', name: 'TD-07' });
    expect(lost).toEqual(['TD-07']);
  });
});
