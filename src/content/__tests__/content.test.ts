import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { autoLayering, buildDrum, buildGroove, buildMeter, grid, rhythm, toJson } from '../author.ts';
import { DRUM_STAGES, GROOVE_STAGES, METER_STAGES } from '../courses.ts';
import { GROOVE } from '../defs/groove.ts';
import { computeWindows } from '../../judge/windows.ts';
import { DRUM } from '../defs/drum.ts';
import { METER } from '../defs/meter.ts';
import { PATTERNS } from '../index.ts';
import { allParts } from '../../game/session.ts';
import { validatePattern } from '../../schema/validate.ts';

const H44 = { timeSignature: '4/4', bars: 1 };

describe('리듬 표기', () => {
  it('음가·점·쉼표·이음줄·강세를 읽는다', () => {
    const n = rhythm('4. 8~ 8 r8 4>', H44);
    expect(n.map((x) => [x.tick, x.dur])).toEqual([
      [0, 720],
      [720, 240],
      [960, 240],
      [1200, 240],
      [1440, 480],
    ]);
    expect(n[1].tie).toBe(true);
    expect(n[3].rest).toBe(true);
    expect(n[4].accent).toBe(2);
  });

  it('[ ]는 셋잇단 묶음이 되고 실제 길이는 2/3이다', () => {
    const n = rhythm('[8 r8 8] [4 4 4] 4', H44);
    expect(n.map((x) => x.dur)).toEqual([160, 160, 160, 320, 320, 320, 480]);
    expect(new Set(n.slice(0, 3).map((x) => x.tuplet!.id)).size).toBe(1);
    expect(n[3].tuplet!.id).not.toBe(n[0].tuplet!.id);
    expect(n[6].tuplet).toBeUndefined();
  });

  it('여린내기는 pickupTicks부터 시작하고, 마디선·전체 길이를 검사한다', () => {
    const n = rhythm('8 | 1', { timeSignature: '4/4', bars: 2, pickupTicks: 1680 });
    expect(n[0].tick).toBe(1680);
    expect(() => rhythm('4 4 | 2', H44)).toThrow(/마디선/);
    expect(() => rhythm('4 4 4', H44)).toThrow(/길이/);
    expect(() => rhythm('4 5', H44)).toThrow(/토큰/);
  });
});

describe('그리드 표기', () => {
  it('손·발 성부마다 열을 모으고, 음표는 박을 넘지 않으며 빈 곳은 쉼표로 채운다', () => {
    const n = grid({ step: 240, parts: { hihat: 'xxxxxxxx', snare: '--x---x-', kick: 'x---x---' } }, H44);
    const hands = n.filter((x) => (x.part ? x.part !== 'kick' : x.voice === 1));
    expect(hands.filter((x) => x.part === 'hihat').every((x) => x.dur === 240)).toBe(true);
    expect(n.filter((x) => x.part === 'snare').map((x) => [x.tick, x.dur])).toEqual([
      [480, 240],
      [1440, 240],
    ]);
    // 킥: 1박 4분 + 2박 4분 쉼표 + 3박 4분 + 4박 4분 쉼표
    const feet = n.filter((x) => x.part === 'kick' || x.voice === 2).sort((a, b) => a.tick - b.tick);
    expect(feet.map((x) => [x.tick, x.dur, !!x.rest])).toEqual([
      [0, 480, false],
      [480, 480, true],
      [960, 480, false],
      [1440, 480, true],
    ]);
  });

  it('빈 마디는 온쉼표, 기호는 강세·고스트·오픈·크로스스틱이 된다', () => {
    const n = grid({ step: 240, parts: { hihat: 'Xxxxxxxo|--------', snare: 'g-c-----|x-------' } }, { timeSignature: '4/4', bars: 2 });
    expect(n.find((x) => x.part === 'hihat' && x.tick === 0)!.accent).toBe(2);
    expect(n.find((x) => x.part === 'hihat' && x.tick === 1680)!.articulation).toBe('open');
    expect(n.find((x) => x.part === 'snare' && x.tick === 0)!.accent).toBe(0);
    expect(n.find((x) => x.part === 'snare' && x.tick === 480)!.articulation).toBe('cross-stick');
    expect(() => grid({ step: 240, parts: { kick: 'o-------' } }, H44)).toThrow(/문자/);
    expect(() => grid({ step: 240, parts: { kick: 'x------' } }, H44)).toThrow(/칸/);
  });

  it('셋잇단 위치를 치는 박만 셋잇단 묶음이 된다', () => {
    const n = grid({ step: 160, parts: { hihat: 'x-xx-xx--x--' } }, H44);
    const byTick = (t: number) => n.find((x) => x.tick === t && !x.rest)!;
    expect(byTick(0).dur).toBe(320);
    expect(byTick(320).dur).toBe(160);
    expect(byTick(0).tuplet!.id).toBe(byTick(320).tuplet!.id);
    expect(byTick(960).tuplet).toBeUndefined(); // 3박: 박 머리 한 번 → 4분음표
    expect(byTick(960).dur).toBe(480);
  });

  it('스티킹은 그 열의 첫 손 파트에만 붙는다', () => {
    const n = grid({ step: 240, parts: { hihat: 'xxxxxxxx', snare: '--x---x-' }, sticking: 'RLRLRLRL' }, H44);
    expect(n.filter((x) => x.tick === 480).map((x) => [x.part, x.sticking])).toEqual([
      ['hihat', 'R'],
      ['snare', undefined],
    ]);
  });
});

describe('큐레이션 콘텐츠(구현 순서 8)', () => {
  it('정의로 만든 패턴이 검증을 통과하고 JSON 파일과 똑같다(npm run content를 빠뜨리지 않았다)', () => {
    for (const p of [...METER.map(buildMeter), ...DRUM.map(buildDrum), ...GROOVE.map(buildGroove)]) {
      expect({ id: p.id, errors: validatePattern(p).errors }).toEqual({ id: p.id, errors: [] });
      const file = readFileSync(`content/patterns/${p.course}/${p.id}.json`, 'utf8');
      expect({ id: p.id, same: file === toJson(p) }).toEqual({ id: p.id, same: true });
    }
  });

  it('박자 연습 12단계·드럼 코스 13단계가 각각 5~8개 패턴을 갖고, 단계 안내가 있다', () => {
    for (const [course, stages] of [
      ['meter', METER_STAGES],
      ['drum', DRUM_STAGES],
    ] as const) {
      expect(stages.map((s) => s.level)).toEqual(stages.map((_, i) => i + 1));
      for (const s of stages) {
        const n = PATTERNS.filter((p) => p.course === course && p.level === s.level).length;
        expect({ course, level: s.level, ok: n >= 5 && n <= 8 }).toEqual({ course, level: s.level, ok: true });
      }
      expect(PATTERNS.filter((p) => p.course === course).every((p) => stages.some((s) => s.level === p.level))).toBe(true);
    }
  });

  it('모든 패턴에 제목·템포 축이 있고, 드럼 패턴의 쌓기 순서는 모든 파트로 끝난다', () => {
    for (const p of PATTERNS) {
      expect({ id: p.id, title: !!p.title, tempos: (p.tempos?.length ?? 0) >= 3 }).toEqual({ id: p.id, title: true, tempos: true });
      if (p.course !== 'drum') continue;
      const parts = allParts(p);
      if (parts.length < 2) continue;
      expect({ id: p.id, last: [...p.layering!.at(-1)!].sort() }).toEqual({ id: p.id, last: [...parts].sort() });
    }
  });

  it('쌓기 순서 기본값: 박을 세는 손 → 손 전부 → 발까지', () => {
    expect(autoLayering(['hihat', 'snare', 'kick'])).toEqual([['hihat'], ['hihat', 'snare'], ['hihat', 'snare', 'kick']]);
    expect(autoLayering(['ride', 'kick', 'hihat-foot'])).toEqual([['ride'], ['ride', 'kick', 'hihat-foot']]);
    expect(autoLayering(['kick'])).toBeUndefined();
  });

  it('리듬 연습 12계열: 계열마다 패턴이 있고, 모두 기준 성부를 갖는다', () => {
    expect(GROOVE_STAGES.map((s) => s.family).join('')).toBe('GFABICDEHJKL');
    for (const s of GROOVE_STAGES) {
      const list = PATTERNS.filter((p) => p.course === 'groove' && p.level === s.level);
      expect({ level: s.level, n: list.length > 0 }).toEqual({ level: s.level, n: true });
      expect(list.every((p) => (p.referenceLayer?.length ?? 0) > 0)).toBe(true);
      expect(s.history && s.listening?.length).toBeTruthy();
    }
    // 4/4 밖의 계열은 beatGroups를 명시한다(부속 문서 12·13장)
    for (const p of PATTERNS.filter((x) => x.course === 'groove' && /^(7|9|12)\/8$/.test(x.timeSignature) && x.beatUnit === 'eighth')) expect(p.beatGroups?.length).toBeGreaterThan(1);
  });

  it('스윙 콘텐츠는 BPM 100 이하로 시작하고, 그 템포들에서는 간격 클램프(정밀 구간)가 걸리지 않는다(3.2.1 ③)', () => {
    const swing = PATTERNS.filter((p) => p.course === 'groove' && p.feel?.type === 'swing');
    expect(swing.length).toBeGreaterThan(0);
    for (const p of swing) {
      expect(p.recommendedBpm).toBeLessThanOrEqual(100);
      for (const bpm of p.tempos!) {
        expect(bpm).toBeLessThanOrEqual(100);
        expect({ id: p.id, bpm, precise: [...computeWindows(p, bpm).values()].flat().some((w) => w.precise) }).toEqual({ id: p.id, bpm, precise: false });
      }
    }
    // 같은 스윙 8분이라도 140 BPM에서는 정밀 구간이 생긴다(화면에서 관대 판정을 권한다)
    const fast = [...computeWindows(swing[0], 140).values()].flat();
    expect(fast.some((w) => w.precise)).toBe(true);
  });
});
