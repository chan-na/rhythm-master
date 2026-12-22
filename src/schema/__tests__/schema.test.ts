import { describe, expect, it } from 'vitest';
import lv9 from './fixtures/doc-example-lv9-03.json';
import drum from './fixtures/doc-example-drum-02-03.json';
import { PATTERNS } from '../../content/index.ts';
import {
  type Pattern,
  annotatePattern,
  anchorTicks,
  buildScore,
  inferValue,
  judgeableNotes,
  meterOf,
  tickToMs,
  validatePattern,
} from '../index.ts';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const codes = (p: unknown) => validatePattern(p).errors.map((e) => e.code);
const strip = (p: Pattern): Pattern => ({ ...clone(p), notes: p.notes.map(({ value: _v, tags: _t, ...rest }) => clone(rest)) });

const LV9 = lv9 as Pattern;
const DRUM = drum as Pattern;

describe('6.1 예시', () => {
  it('두 예시가 검증을 통과한다', () => {
    for (const p of [LV9, DRUM]) {
      const r = validatePattern(p);
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
    }
  });

  it('value·tags를 지운 뒤 추론하면 문서에 적힌 값이 그대로 나온다', () => {
    for (const p of [LV9, DRUM]) {
      const out = annotatePattern(strip(p));
      out.notes.forEach((n, i) => {
        expect({ i, value: n.value, tags: n.tags }).toEqual({ i, value: p.notes[i].value, tags: p.notes[i].tags });
      });
    }
  });

  it('lv9-03의 judgeable은 9개(쉼표·tie 연속음 제외), 앵커는 쉼표·연속음을 포함한다', () => {
    const j = judgeableNotes(LV9).get('all')!.map((n) => n.tick);
    expect(j).toEqual([0, 960, 1440, 1680, 2400, 2560, 2720, 2880, 3360]);
    const anchors = anchorTicks(LV9);
    expect(anchors.filter((a) => a.kind === 'column').map((a) => a.tick)).toEqual([0, 480, 960, 1440, 1680, 1920, 2400, 2560, 2720, 2880, 3360]);
    expect(anchors.filter((a) => a.kind === 'barline').map((a) => a.tick)).toEqual([1920, 3840]);
  });

  it('드럼 예시의 judgeable은 하이햇 8 · 스네어 2 · 킥 2', () => {
    const j = judgeableNotes(DRUM);
    expect(j.get('hihat')!.length).toBe(8);
    expect(j.get('snare')!.map((n) => n.tick)).toEqual([480, 1440]);
    expect(j.get('kick')!.map((n) => n.tick)).toEqual([0, 960]);
    expect(j.has('all')).toBe(false);
    // 앵커는 tick 열 단위: 두 성부가 겹쳐도 열 하나
    expect(anchorTicks(DRUM).filter((a) => a.kind === 'column').map((a) => a.tick)).toEqual([0, 240, 480, 720, 960, 1200, 1440, 1680]);
  });
});

describe('파생값(결정 5)', () => {
  it('barTicks·카운트인 박 수', () => {
    const m = (ts: string, beatUnit?: Pattern['beatUnit'], beatGroups?: number[]) =>
      meterOf({ id: 'x', timeSignature: ts, beatUnit, beatGroups, bars: 1, recommendedBpm: 60, notes: [] })!;
    expect(m('4/4').barTicks).toBe(1920);
    expect(m('3/4').barTicks).toBe(1440);
    expect(m('6/8', 'dotted-quarter').barTicks).toBe(1440);
    expect(m('4/4').countInBeats).toBe(4);
    expect(m('3/4').countInBeats).toBe(3);
    expect(m('6/8', 'dotted-quarter').countInBeats).toBe(2);
    expect(m('7/8', 'eighth', [2, 2, 3]).beatStarts).toEqual([0, 480, 960]);
  });

  it('tick → ms: beatUnit 기준 BPM', () => {
    expect(tickToMs(LV9, 480, 60)).toBe(1000);
    expect(tickToMs(LV9, 1920, 120)).toBe(2000);
    const sixEight = PATTERNS.find((p) => p.id === 'meter-12-01')!;
    expect(tickToMs(sixEight, 720, 60)).toBe(1000); // 점4분 = 1박
  });

  it('스윙은 tick을 바꾸지 않고 뒷 8분만 민다(쌍 경계는 그대로)', () => {
    const swing: Pattern = { ...clone(LV9), feel: { type: 'swing', swingRatio: 2 / 3, swingUnit: '8th' } };
    expect(tickToMs(swing, 0, 60)).toBe(0);
    expect(tickToMs(swing, 240, 60)).toBeCloseTo(666.667, 2);
    expect(tickToMs(swing, 480, 60)).toBeCloseTo(1000, 6);
    expect(tickToMs(swing, 720, 60)).toBeCloseTo(1666.667, 2);
    const sixteenth: Pattern = { ...swing, feel: { type: 'swing', swingRatio: 0.6, swingUnit: '16th' } };
    expect(tickToMs(sixteenth, 120, 60)).toBeCloseTo(300, 6);
    expect(tickToMs(sixteenth, 240, 60)).toBeCloseTo(500, 6);
  });
});

describe('value 추론', () => {
  it('음가 이름', () => {
    expect(inferValue(480, undefined)).toBe('quarter');
    expect(inferValue(720, undefined)).toBe('dotted-quarter');
    expect(inferValue(360, undefined)).toBe('dotted-8th');
    expect(inferValue(160, { id: 't', num: 3, den: 2 })).toBe('triplet-8th');
    expect(inferValue(320, { id: 't', num: 3, den: 2 })).toBe('triplet-quarter');
    expect(inferValue(360, { id: 't', num: 2, den: 3 })).toBe('duplet-8th');
    expect(inferValue(600, undefined)).toBeNull();
  });
});

describe('박자 연습 패턴(content/patterns/meter)', () => {
  it('1~12단계 패턴이 모두 있고 검증을 통과한다', () => {
    const meter = PATTERNS.filter((p) => p.course === 'meter');
    expect(new Set(meter.map((p) => p.level))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
    for (const p of meter) expect({ id: p.id, errors: validatePattern(p).errors }).toEqual({ id: p.id, errors: [] });
  });

  it('단계별 핵심 태그가 추론된다', () => {
    const tagsOf = (id: string) => PATTERNS.find((p) => p.id === id)!.notes.flatMap((n) => n.tags ?? []);
    expect(tagsOf('meter-04-01')).toContain('after-rest');
    expect(tagsOf('meter-06-01')).toContain('tie-start');
    expect(tagsOf('meter-06-01')).toContain('tie-continuation');
    expect(tagsOf('meter-09-01')).toContain('syncopation');
    expect(tagsOf('meter-09-01')).toContain('cross-bar');
    expect(tagsOf('meter-10-01')).toContain('pickup');
    expect(tagsOf('meter-12-01')).toContain('compound');
    const valuesOf = (id: string) => PATTERNS.find((p) => p.id === id)!.notes.map((n) => n.value);
    expect(valuesOf('meter-07-01')).toContain('triplet-8th');
    expect(valuesOf('meter-08-01')).toContain('16th');
    expect(valuesOf('meter-05-01')).toContain('dotted-quarter');
  });
});

describe('일부러 깬 패턴은 정확한 불변식 번호로 걸린다', () => {
  const single = () => strip(LV9);
  const parts = () => strip(DRUM);

  const cases: [string, () => unknown, string][] = [
    ['I1 합계', () => { const p = single(); p.notes[p.notes.length - 1].dur = 240; return p; }, 'I1'],
    ['I2 시작점', () => { const p = single(); p.notes.forEach((n) => (n.tick += 0)); p.notes[0].tick = 240; p.notes[0].dur = 240; return p; }, 'I2'],
    ['I3 겹침', () => { const p = single(); p.notes[3].tick = 1400; return p; }, 'I3'],
    ['I4 길이 0', () => { const p = single(); p.notes.push({ tick: 3840, dur: 0 }); return p; }, 'I4'],
    ['I5 이음줄 다음 쉼표', () => { const p = single(); p.notes[0].tie = true; return p; }, 'I5'],
    ['I6 마지막 이음줄', () => { const p = single(); p.notes[p.notes.length - 1].tie = true; return p; }, 'I6'],
    ['I7 여린내기', () => { const p = single(); p.pickupTicks = 1920; return p; }, 'I7'],
    ['I8 beatUnit', () => { const p = single(); p.timeSignature = '3/8'; p.bars = 1; p.beatUnit = 'quarter'; return p; }, 'I8'],
    ['I9 잇단음표 미완결', () => { const p = single(); p.notes[8].tuplet = undefined; return p; }, 'I9'],
    ['I10 칠 음표 없음', () => ({ id: 'r', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 1920, rest: true }] }), 'I10'],
    ['I11 그릴 수 없는 길이', () => ({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 600 }, { tick: 600, dur: 120 }, { tick: 720, dur: 240 }, { tick: 960, dur: 960 }] }), 'I11'],
    ['I12(a) 8분이 박을 걸침', () => ({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 120 }, { tick: 120, dur: 240 }, { tick: 360, dur: 120 }, { tick: 480, dur: 1440 }] }), 'I12'],
    ['I12(b) 엇16분에서 시작하는 4분', () => ({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 120 }, { tick: 120, dur: 480 }, { tick: 600, dur: 120 }, { tick: 720, dur: 240 }, { tick: 960, dur: 960 }] }), 'I12'],
    ['I12 마디선 걸침', () => ({ id: 'x', timeSignature: '4/4', bars: 2, recommendedBpm: 60, notes: [{ tick: 0, dur: 960 }, { tick: 960, dur: 1920 }, { tick: 2880, dur: 960 }] }), 'I12'],
    ['I13 셋잇단 빔이 박을 넘음', () => ({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 240 }, ...[240, 400, 560].map((t) => ({ tick: t, dur: 160, tuplet: { id: 'a', num: 3, den: 2 } })), { tick: 720, dur: 240 }, { tick: 960, dur: 960 }] }), 'I13'],
    ['I14 ppq', () => { const p = single(); p.ppq = 100; return p; }, 'I14'],
    ['I15 모드 섞임', () => { const p = parts(); delete p.notes[1].part; return p; }, 'I15'],
    ['I16 같은 파트 같은 tick', () => { const p = parts(); p.notes[3].part = 'hihat'; return p; }, 'I16'],
    ['I17 코드 길이 다름', () => { const p = parts(); p.notes[3].dur = 480; return p; }, 'I17'],
    ['I18 이음줄 파트 다름', () => { const p = parts(); p.notes[0].tie = true; p.notes[1].part = 'ride'; p.layering = undefined; return p; }, 'I18'],
    ['I19 아티큘레이션', () => { const p = parts(); p.notes[0].articulation = 'rimshot'; return p; }, 'I19'],
    ['I19 쉼표에 파트', () => { const p = parts(); p.notes[11].part = 'kick'; return p; }, 'I19'],
  ];

  for (const [name, make, code] of cases) {
    it(name, () => {
      expect(codes(make())).toContain(code);
    });
  }

  it('형식 오류는 SCHEMA', () => {
    expect(codes({})).toContain('SCHEMA');
    const p = parts();
    p.notes[10].voice = 1; // 킥은 발 성부
    expect(codes(p)).toContain('SCHEMA');
  });

  it('손으로 적은 value가 추론값과 다르면 경고', () => {
    const p = clone(LV9);
    p.notes[0].value = '8th';
    const r = validatePattern(p);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(['VALUE']);
  });
});

describe('표기 허용', () => {
  const ok = (p: unknown) => expect(validatePattern(p).errors).toEqual([]);
  it('엇8분에서 시작하는 4분(표준 싱코페이션 표기)', () => {
    ok({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 240 }, { tick: 240, dur: 480 }, { tick: 720, dur: 240 }, { tick: 960, dur: 960 }] });
  });
  it('4분 셋잇단은 두 박에 걸쳐도 된다', () => {
    ok({ id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60, notes: [...[0, 320, 640].map((t) => ({ tick: t, dur: 320, tuplet: { id: 'q', num: 3, den: 2 } })), { tick: 960, dur: 960 }] });
  });
  it('셔플: 셋잇단 가운데 쉼표', () => {
    ok({
      id: 'x', timeSignature: '4/4', bars: 1, recommendedBpm: 60,
      notes: [0, 480, 960, 1440].flatMap((b) => [
        { tick: b, dur: 160, tuplet: { id: `s${b}`, num: 3, den: 2 } },
        { tick: b + 160, dur: 160, rest: true, tuplet: { id: `s${b}`, num: 3, den: 2 } },
        { tick: b + 320, dur: 160, tuplet: { id: `s${b}`, num: 3, den: 2 } },
      ]),
    });
  });
  it('6/8 2잇단(duplet)', () => {
    ok({ id: 'x', timeSignature: '6/8', beatUnit: 'dotted-quarter', bars: 1, recommendedBpm: 60, notes: [{ tick: 0, dur: 360, tuplet: { id: 'd', num: 2, den: 3 } }, { tick: 360, dur: 360, tuplet: { id: 'd', num: 2, den: 3 } }, { tick: 720, dur: 720 }] });
  });
  it('7/8 2+2+3 그룹', () => {
    ok({ id: 'x', timeSignature: '7/8', beatUnit: 'eighth', beatGroups: [2, 2, 3], bars: 1, recommendedBpm: 200, notes: [{ tick: 0, dur: 480 }, { tick: 480, dur: 480 }, { tick: 960, dur: 720 }] });
  });
});

describe('악보 데이터(buildScore)', () => {
  it('lv9-03: 셋잇단·이음줄·빔', () => {
    const s = buildScore(LV9);
    expect(s.voices).toHaveLength(1);
    const v = s.voices[0];
    expect(v.entries.map((e) => e.duration)).toEqual(['q', 'qr', 'q', '8', '8', 'q', '8', '8', '8', 'q', 'q']);
    expect(v.tuplets).toEqual([{ id: 't1', num: 3, den: 2, entries: [6, 7, 8] }]);
    expect(v.ties).toEqual([{ from: 4, to: 5, heads: [[0, 0]] }]);
    expect(v.beams).toEqual([[3, 4], [6, 7, 8]]);
    expect(v.entries[0].heads[0].key).toBe('b/4');
  });

  it('드럼 8비트: 손 성부 코드와 발 성부, × 머리', () => {
    const s = buildScore(DRUM);
    const hands = s.voices.find((v) => v.voice === 1)!;
    const feet = s.voices.find((v) => v.voice === 2)!;
    expect(hands.stem).toBe('up');
    expect(feet.stem).toBe('down');
    expect(hands.entries).toHaveLength(8);
    expect(hands.entries[2].heads.map((h) => h.key)).toEqual(['g/5/x2', 'c/5']);
    expect(hands.beams).toEqual([[0, 1], [2, 3], [4, 5], [6, 7]]);
    expect(feet.entries.map((e) => e.duration)).toEqual(['q', 'qr', 'q', 'qr']);
    expect(feet.entries[0].heads[0].key).toBe('f/4');
  });
});
