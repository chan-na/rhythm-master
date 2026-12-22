// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../../content/index.ts';
import { buildScore } from '../../schema/score.ts';
import { playheadX, timeAnchors } from '../playhead.ts';
import { renderScore } from '../render.ts';
import { setupVexflowMeasurement } from './vexflow-env.ts';

setupVexflowMeasurement();
const byId = (id: string) => PATTERNS.find((p) => p.id === id)!;

describe('VexFlow 렌더(한 시스템)', () => {
  it('모든 패턴이 그려지고 앵커가 왼쪽→오른쪽으로 늘어선다', () => {
    for (const p of PATTERNS) {
      const host = document.createElement('div');
      const r = renderScore(host, buildScore(p), { width: 1000 });
      expect(host.querySelectorAll('svg')).toHaveLength(1);
      const cols = r.anchors.filter((a) => a.kind === 'column').map((a) => a.x);
      for (let i = 1; i < cols.length; i++) expect({ id: p.id, i, ok: cols[i] > cols[i - 1] }).toEqual({ id: p.id, i, ok: true });
      expect(r.startX).toBeLessThan(cols[0]);
    }
  });

  it('앵커 x는 그 열의 음표머리 중심과 같다(쉼표·tie 연속음도 앵커에 있다)', () => {
    const p = byId('meter-06-01');
    const r = renderScore(document.createElement('div'), buildScore(p), { width: 1000 });
    expect(r.anchors.filter((a) => a.kind === 'column')).toHaveLength(p.notes.length);
    for (const h of r.noteHeads) {
      const a = r.anchors.find((x) => x.kind === 'column' && x.tick === h.tick)!;
      expect(Math.abs(a.x - h.x)).toBeLessThan(0.01);
    }
  });

  it('드럼 보표: 두 성부가 같은 tick이면 앵커 하나', () => {
    const r = renderScore(document.createElement('div'), buildScore(byId('drum-02-03')), { width: 1000 });
    expect(r.anchors.filter((a) => a.kind === 'column')).toHaveLength(8);
    const kickAt0 = r.noteHeads.find((h) => h.tick === 0 && h.y > 0 && h.noteIndex === 10)!;
    const hhAt0 = r.noteHeads.find((h) => h.tick === 0 && h.noteIndex === 0)!;
    expect(Math.abs(kickAt0.x - hhAt0.x)).toBeLessThan(1);
  });

  it('최악의 경우(16비트 2마디 + 두 성부): 세로 휴대폰 폭에서는 가로 모드를 권한다', () => {
    const s = buildScore(byId('drum-05-01'));
    const narrow = renderScore(document.createElement('div'), s, { width: 344 });
    const wide = renderScore(document.createElement('div'), s, { width: 1200 });
    expect(narrow.tooNarrow).toBe(true);
    expect(wide.tooNarrow).toBe(false);
    // 박자 연습 2마디(8분)는 휴대폰 세로에서도 들어간다
    expect(renderScore(document.createElement('div'), buildScore(byId('meter-03-01')), { width: 344 }).tooNarrow).toBe(false);
  });
});

describe('playhead 앵커 보간', () => {
  it('구간 선형 보간, 시작 전·끝 뒤에는 머문다', () => {
    const a = [
      { t: 0, x: 10 },
      { t: 100, x: 50 },
      { t: 300, x: 60 },
    ];
    expect(playheadX(a, -50)).toBe(10);
    expect(playheadX(a, 50)).toBe(30);
    expect(playheadX(a, 200)).toBe(55);
    expect(playheadX(a, 999)).toBe(60);
  });

  it('앵커 시각은 판정 목표 시각과 같은 tick → ms에서 나온다(스윙이면 절뚝인다)', () => {
    const p = { ...byId('meter-02-01'), feel: { type: 'swing' as const, swingRatio: 2 / 3 } };
    const r = renderScore(document.createElement('div'), buildScore(p), { width: 1000 });
    const timed = timeAnchors(p, r.anchors, r.startX, 60);
    const eighth = r.anchors.filter((a) => a.kind === 'column');
    // 둘째 8분음표 머리에 커서가 닿는 시각 = 스윙 매핑된 666.7ms
    expect(playheadX(timed, 2000 / 3)).toBeCloseTo(eighth[1].x, 6);
  });
});
