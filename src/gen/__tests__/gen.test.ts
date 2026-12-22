import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../../content/index.ts';
import { judgeableNotes, tieContinuations } from '../../schema/derive.ts';
import { buildScore } from '../../schema/score.ts';
import type { Pattern } from '../../schema/types.ts';
import { validatePattern } from '../../schema/validate.ts';
import { canVary, groovePattern, tryGroove } from '../groove.ts';
import { generatedById, grooveBases, stageCleared, weaknessDrill } from '../index.ts';
import { meterPattern, tryMeterPattern } from '../rhythm.ts';

const values = (p: Pattern) => new Set(p.notes.filter((n) => !n.rest).map((n) => n.value));
const hasRest = (p: Pattern) => p.notes.some((n) => n.rest);

describe('박자 연습 무한 랜덤(음형 사전, 5.2)', () => {
  it('단계마다 시드 300개: 내놓는 패턴은 모두 검증·악보 변환을 통과한다(위반률 0)', () => {
    for (let stage = 1; stage <= 12; stage++) {
      let rejected = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const p = tryMeterPattern(stage, seed);
        if (!p) {
          rejected++;
          continue;
        }
        expect({ stage, seed, errors: validatePattern(p).errors }).toEqual({ stage, seed, errors: [] });
        expect(() => buildScore(p)).not.toThrow();
      }
      // 검증 루프가 거르는 비율도 낮아야 한다(음형 사전이 제 역할을 한다)
      expect({ stage, rate: rejected / 300 < 0.05 }).toEqual({ stage, rate: true });
    }
  });

  it('그 단계까지 나온 음표만 쓴다', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s1 = meterPattern(1, seed);
      expect([...values(s1)].every((v) => ['quarter', 'half', 'dotted-half', 'whole'].includes(v!))).toBe(true);
      expect(hasRest(s1)).toBe(false);
      const s2 = meterPattern(2, seed);
      expect([...values(s2)].every((v) => ['quarter', 'half', 'dotted-half', 'whole', '8th'].includes(v!))).toBe(true);
      const s4 = meterPattern(4, seed);
      expect([...values(s4)].some((v) => v?.includes('16') || v?.startsWith('triplet') || v?.startsWith('dotted-q'))).toBe(false);
      expect(tieContinuations(meterPattern(5, seed)).size).toBe(0); // 이음줄은 6단계부터
      expect(meterPattern(11, seed).timeSignature).toBe('3/4');
      expect(meterPattern(12, seed)).toMatchObject({ timeSignature: '6/8', beatUnit: 'dotted-quarter' });
      expect(meterPattern(10, seed).pickupTicks).toBeGreaterThan(0);
    }
  });

  it('단계의 새 음형이 들어간다(7단계 셋잇단, 8단계 16분, 4단계 쉼표)', () => {
    let tri = 0;
    let six = 0;
    let rest = 0;
    for (let seed = 1; seed <= 50; seed++) {
      if (values(meterPattern(7, seed)).has('triplet-8th') || values(meterPattern(7, seed)).has('triplet-quarter')) tri++;
      if (values(meterPattern(8, seed)).has('16th')) six++;
      if (hasRest(meterPattern(4, seed))) rest++;
    }
    expect(tri).toBeGreaterThanOrEqual(45);
    expect(six).toBeGreaterThanOrEqual(40);
    expect(rest).toBeGreaterThanOrEqual(45);
  });

  it('첫 박은 소리로 시작하고, 같은 시드면 같은 패턴(기록에서 복원)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const p = meterPattern(4, seed);
      expect(p.notes[0].rest).toBeUndefined();
      expect(generatedById(p.id, PATTERNS)!.notes).toEqual(p.notes);
    }
  });

  it('약점 드릴: 그 유형 비중이 높은 패턴을 고른다', () => {
    const p = weaknessDrill('value', 'triplet-8th', 7)!;
    const notes = [...judgeableNotes(p).values()].flat();
    expect(notes.filter((n) => n.value === 'triplet-8th').length / notes.length).toBeGreaterThan(0.4);
    expect(weaknessDrill('tag', 'syncopation', 3)!.level).toBe(9);
    expect(weaknessDrill('value', '32nd', 1)).toBeNull();
  });
});

describe('드럼 그루브 변형(5.2)', () => {
  const bases = PATTERNS.filter(canVary);

  it('8비트·16비트·하프타임 등 그루브 단계만 바탕이 되고, 장르 그루브는 빠진다', () => {
    expect(bases.length).toBeGreaterThan(20);
    expect(bases.every((p) => [2, 3, 4, 5, 6, 8, 10].includes(p.level!))).toBe(true);
    expect(grooveBases(11, PATTERNS)).toEqual([]);
    expect(canVary(PATTERNS.find((p) => p.id === 'drum-06-03')!)).toBe(false); // 포온더플로어
  });

  it('바탕마다 시드 40개: 모두 검증을 통과하고, 마디 첫 박 킥과 손 패턴은 그대로다', () => {
    for (const base of bases) {
      for (let seed = 1; seed <= 40; seed++) {
        const p = tryGroove(base, seed);
        expect({ id: base.id, seed, ok: !!p }).toEqual({ id: base.id, seed, ok: true });
        expect(validatePattern(p!).ok).toBe(true);
        for (let bar = 0; bar < p!.bars; bar++) expect(p!.notes.some((n) => n.part === 'kick' && n.tick === bar * 1920)).toBe(true);
        // 필인이 없는 첫 마디 2박의 스네어(백비트)는 바탕과 같다
        const sn = (q: Pattern) => q.notes.filter((n) => n.part === 'snare' && n.tick >= 480 && n.tick < 960).map((n) => n.tick);
        expect(sn(p!)).toEqual(sn(base));
      }
    }
  });

  it('필인이 들어가면 다음 바퀴 첫 박에 크래시가 있다', () => {
    const base = PATTERNS.find((p) => p.id === 'drum-05-03')!;
    const p = groovePattern(base, 3);
    if (p.notes.some((n) => n.part?.startsWith('tom') || (n.part === 'snare' && n.tick >= p.bars * 1920 - 480 && n.tick % 480 !== 0))) {
      expect(p.notes.some((n) => n.part === 'crash' && n.tick === 0)).toBe(true);
    }
    expect(generatedById(p.id, PATTERNS)!.notes).toEqual(p.notes);
  });
});

describe('열림 조건', () => {
  it('단계 패턴 절반 이상에서 별을 받으면 연다', () => {
    const lv = PATTERNS.filter((p) => p.course === 'meter' && p.level === 2);
    const best = (n: number) => Object.fromEntries(lv.slice(0, n).map((p) => [p.id, { stars: 1, accuracy: 0.8, sight: false, lastTs: 1, clearedTs: 1, attempts: 1 }]));
    expect(stageCleared('meter', 2, PATTERNS, best(Math.ceil(lv.length / 2) - 1))).toBe(false);
    expect(stageCleared('meter', 2, PATTERNS, best(Math.ceil(lv.length / 2)))).toBe(true);
  });
});
