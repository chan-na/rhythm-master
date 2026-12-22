import { describe, expect, it } from 'vitest';
import {
  alignFromSimultaneity,
  alignFromSums,
  applyTapAudioOnly,
  applyVisualOnly,
  hitSoundDefaultOn,
  measureSimultaneity,
  measureTaps,
  recalibrationFor,
  robustMedian,
  uncalibrated,
} from '../calibration.ts';
import { DEFAULT_CHORDS, chordCaptured, summarizeChord } from '../ghosting.ts';
import { assignKey, decideKey, defaultKeyMap, keyLabel } from '../keyboard.ts';
import { decideNote, gmProfile, learnNote, parseNoteOn, pickProfile, thresholdsFromTaps, velocityToAccent } from '../midi.ts';

describe('키보드', () => {
  const map = defaultKeyMap();
  it('기본 키: 킥 Space · 스네어 F · 하이햇 J', () => {
    expect(map.Space).toBe('kick');
    expect(map.KeyF).toBe('snare');
    expect(map.KeyJ).toBe('hihat');
    expect(keyLabel('KeyJ')).toBe('J');
  });
  it('리핏은 버리고 스페이스 스크롤은 막는다', () => {
    expect(decideKey({ code: 'Space', repeat: true }, map, 'parts')).toEqual({ accept: false, part: 'kick', preventDefault: true });
    expect(decideKey({ code: 'Space', repeat: false }, map, 'parts')).toEqual({ accept: true, part: 'kick', preventDefault: true });
  });
  it('파트 모드는 매핑된 키만, 단일 성부는 아무 키나(조작 키 제외)', () => {
    expect(decideKey({ code: 'KeyQ', repeat: false }, map, 'parts').accept).toBe(false);
    expect(decideKey({ code: 'KeyQ', repeat: false }, map, 'single')).toEqual({ accept: true, part: undefined, preventDefault: false });
    expect(decideKey({ code: 'Tab', repeat: false }, map, 'single').accept).toBe(false);
    expect(decideKey({ code: 'KeyF', repeat: false, metaKey: true }, map, 'parts').accept).toBe(false);
  });
  it('키 바꾸기: 옛 키와 옛 파트가 떨어진다', () => {
    const next = assignKey(map, 'snare', 'KeyJ');
    expect(next.KeyJ).toBe('snare');
    expect(next.KeyF).toBeUndefined();
    expect(Object.values(next).filter((p) => p === 'hihat')).toHaveLength(0);
  });
});

describe('MIDI', () => {
  const gm = gmProfile();
  it('노트온만 꺼낸다(벨로시티 0은 노트오프)', () => {
    expect(parseNoteOn([0x99, 38, 100])).toEqual({ note: 38, velocity: 100, channel: 9 });
    expect(parseNoteOn([0x99, 38, 0])).toBeNull();
    expect(parseNoteOn([0xb9, 4, 64])).toBeNull(); // 하이햇 페달 CC4는 쓰지 않음
  });
  it('GM 기본: 같은 파트의 다른 노트는 아티큘레이션으로', () => {
    expect(decideNote(gm, 46, 'parts')).toEqual({ accept: true, target: { part: 'hihat', articulation: 'open' } });
    expect(decideNote(gm, 44, 'parts').target?.part).toBe('hihat-foot');
    expect(decideNote(gm, 99, 'parts').accept).toBe(false);
    expect(decideNote(gm, 99, 'single').accept).toBe(true);
    expect(decideNote({ ...gm, singleModeNotes: [38] }, 36, 'single').accept).toBe(false);
  });
  it('패드 쳐서 지정하기, 기기 이름으로 프로필 고르기', () => {
    const td = learnNote({ ...gm, name: 'TD-07', deviceNames: ['TD-07'] }, 26, { part: 'hihat', articulation: 'open' });
    expect(decideNote(td, 26, 'parts').target).toEqual({ part: 'hihat', articulation: 'open' });
    expect(pickProfile([td], 'Roland TD-07 MIDI 1').name).toBe('TD-07');
    expect(pickProfile([td], 'Alesis Nitro').name).toBe('GM 기본');
  });
  it('벨로시티 → 악센트, 탭으로 임계 개인화', () => {
    expect(velocityToAccent(gm, 'snare', 30)).toBe(0);
    expect(velocityToAccent(gm, 'snare', 80)).toBe(1);
    expect(velocityToAccent(gm, 'snare', 120)).toBe(2);
    const t = thresholdsFromTaps([20, 25, 30, 35], [100, 110, 115, 120]);
    expect(t[0]).toBeGreaterThan(30);
    expect(t[1]).toBeLessThan(110);
    expect(t[0]).toBeLessThan(t[1]);
  });
});

describe('캘리브레이션 계산', () => {
  it('중앙값 + IQR 이상치 제거', () => {
    const r = robustMedian([40, 42, 41, 39, 43, 40, 250]);
    expect(r.median).toBe(40.5);
    expect(r.kept).toBe(6);
  });
  it('탭-오디오: 도입 2탭을 버리고 합 지연을 낸다', () => {
    const stimuli = Array.from({ length: 14 }, (_, i) => 1 + i * 0.6);
    const taps = stimuli.map((s, i) => s + (i < 2 ? 0.2 : 0.045 + ((i % 3) - 1) * 0.004));
    const r = measureTaps(stimuli, taps);
    expect(r.sumMs).toBeCloseTo(45, 0);
    expect(r.accepted).toBe(true);
  });
  it('흩어진 탭은 채택하지 않는다(재측정)', () => {
    const stimuli = Array.from({ length: 14 }, (_, i) => i * 0.6);
    const taps = stimuli.map((s, i) => s + [0, 0.15, -0.1, 0.12, -0.08, 0.2][i % 6]);
    expect(measureTaps(stimuli, taps).accepted).toBe(false);
  });
  it('a = S_a − S_v, k = S_v. a < 0이면 뒤집는다', () => {
    expect(alignFromSums(180, 60)).toEqual({ a: 120, v: 0, k: 60 });
    expect(alignFromSums(50, 70)).toEqual({ a: 0, v: 20, k: 50 });
    expect(alignFromSimultaneity(180, 120)).toEqual({ a: 120, v: 0, k: 60 });
  });
  it('동시성 조정: 반복 평균, 편차가 크면 재측정', () => {
    expect(measureSimultaneity([110, 125, 118, 122])).toMatchObject({ accepted: true });
    expect(measureSimultaneity([40, 160, 90, 10]).accepted).toBe(false);
  });
  it('재캘리브레이션 트리거 표', () => {
    const rec = { ...uncalibrated(), device: 'keyboard' as const, outputId: 'spk', calibrated: true };
    expect(recalibrationFor(rec, { kind: 'output-changed', outputId: 'bt' })).toBe('visual');
    expect(recalibrationFor(rec, { kind: 'input-changed', device: 'midi', deviceName: 'TD-07' })).toBe('tap-audio');
    expect(recalibrationFor(rec, { kind: 'input-changed', device: 'keyboard' })).toBe('none');
    expect(recalibrationFor(rec, { kind: 'drift' })).toBe('choose');
    expect(recalibrationFor(rec, { kind: 'imported' })).toBe('full');
  });
  it('입력만 바뀌면 a를 재사용해 k를 복원, 출력만 바뀌면 a를 다시 낸다', () => {
    const base = { ...uncalibrated(), sA: 180, sV: 60, alignment: alignFromSums(180, 60), device: 'keyboard' as const, calibrated: true };
    const midi = applyTapAudioOnly(base, 150, 'midi', 'TD-07');
    expect(midi.alignment).toEqual({ a: 120, v: 0, k: 30 });
    const bt = applyVisualOnly(base, 30, 'bt');
    expect(bt.alignment).toEqual({ a: 150, v: 0, k: 30 });
  });
  it('고지연 출력은 입력 히트음을 기본으로 끈다', () => {
    expect(hitSoundDefaultOn({ ...uncalibrated(), calibrated: true, alignment: { a: 150, v: 0, k: 40 } }, null)).toBe(false);
    expect(hitSoundDefaultOn({ ...uncalibrated(), calibrated: true, alignment: { a: 20, v: 0, k: 40 } }, null)).toBe(true);
    expect(hitSoundDefaultOn(uncalibrated(), 0.18)).toBe(false);
  });
});

describe('동시 입력 확인', () => {
  it('창 안에 모든 파트가 들어와야 한다', () => {
    expect(chordCaptured(['kick', 'hihat'], [{ part: 'kick', time: 1 }, { part: 'hihat', time: 1.03 }]).ok).toBe(true);
    expect(chordCaptured(['kick', 'snare', 'hihat'], [{ part: 'kick', time: 1 }, { part: 'hihat', time: 1.01 }])).toEqual({ ok: false, missing: ['snare'] });
  });
  it('여러 번 시도한 결과 요약', () => {
    const r = summarizeChord(DEFAULT_CHORDS[3], [[{ part: 'kick', time: 0 }, { part: 'hihat', time: 0 }], [{ part: 'kick', time: 0 }, { part: 'snare', time: 0 }, { part: 'hihat', time: 0.01 }]]);
    expect(r).toEqual({ chord: ['kick', 'snare', 'hihat'], tries: 2, captured: 1, missingSeen: ['snare'] });
  });
});
