import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../../content/index.ts';
import { buildRecord } from '../../game/record.ts';
import { Judge } from '../../judge/judge.ts';
import { computeWindows } from '../../judge/windows.ts';
import { alignFromSums, uncalibrated } from '../../input/calibration.ts';
import { MAX_ATTEMPTS, Store } from '../db.ts';

function attempt(id = 'meter-01-01', offset = 0, ts = 1000) {
  const p = PATTERNS.find((x) => x.id === id)!;
  const judge = new Judge(p);
  for (const [, list] of computeWindows(p)) for (const w of list) judge.input({ time: w.t + offset, part: w.part });
  judge.finish();
  return buildRecord(judge, { patternId: p.id, track: 'practice', playParts: [], allParts: [], inputDevice: 'keyboard', calibrated: true, bpm: p.recommendedBpm, preset: 'default', hintsUsed: 0 }, ts).record;
}

describe('IndexedDB 저장소', () => {
  it('anonId는 한 번 만들고 유지된다', async () => {
    const f = new IDBFactory();
    const a = await Store.open('t', f);
    const id = await a.anonId();
    a.close();
    const b = await Store.open('t', f);
    expect(await b.anonId()).toBe(id);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('시도 저장: 진도(최고 별점)·집계, 첫 클리어 알림, 구간 반복은 진도 제외', async () => {
    const s = await Store.open('t', new IDBFactory());
    const r1 = await s.addAttempt(attempt(), true);
    expect(r1.firstClear).toBe(true);
    expect(r1.best['meter-01-01']).toMatchObject({ stars: 3, attempts: 1 });
    const r2 = await s.addAttempt(attempt('meter-01-01', 200, 2000), true);
    expect(r2.firstClear).toBe(false);
    expect(r2.best['meter-01-01'].stars).toBe(3); // 최고 기록 유지
    await s.addAttempt({ ...attempt(), patternId: 'meter-01-01@1-1' }, false);
    expect((await s.getProgress())['meter-01-01@1-1']).toBeUndefined();
    const aggs = await s.getAggregates();
    expect(aggs['value:quarter'].n).toBe(24);
    expect(aggs['attempts'].n).toBe(3);
  });

  it('롤링 윈도우: 오래된 시도는 버리고 집계는 남는다', async () => {
    const s = await Store.open('t', new IDBFactory());
    const rec = attempt();
    for (let i = 0; i < MAX_ATTEMPTS + 5; i++) await s.addAttempt({ ...rec, ts: i }, true);
    const list = await s.listAttempts();
    expect(list).toHaveLength(MAX_ATTEMPTS);
    expect(list[0].ts).toBe(5);
    expect((await s.getAggregates())['attempts'].n).toBe(MAX_ATTEMPTS + 5);
  });

  it('내보내기 → 다른 브라우저에서 가져오기: anonId·키 매핑·킷 프로필·진도는 이어지고 캘리브레이션은 버린다', async () => {
    const a = await Store.open('a', new IDBFactory());
    const settings = await a.getSettings();
    settings.keyMap = { ...settings.keyMap, KeyX: 'snare' };
    settings.profiles = [{ ...settings.profiles[0], name: 'TD-07', deviceNames: ['TD-07'] }];
    settings.calibration = { ...uncalibrated(), sA: 180, sV: 60, alignment: alignFromSums(180, 60), calibrated: true, device: 'keyboard' };
    await a.saveSettings(settings);
    await a.addAttempt(attempt(), true);
    await a.addReport({ note: '판정 이상' });
    await a.saveCustomPattern({ ...PATTERNS[0], id: 'mine-1' });
    const file = await a.exportAll({ ua: 'test', platform: 'test', inputMethods: ['keyboard'] });
    expect(JSON.parse(JSON.stringify(file))).toEqual(file); // 순수 JSON

    const b = await Store.open('b', new IDBFactory());
    expect(await b.anonId()).not.toBe(file.anonId);
    await b.importAll(JSON.parse(JSON.stringify(file)));
    expect(await b.anonId()).toBe(file.anonId);
    const bs = await b.getSettings();
    expect(bs.keyMap.KeyX).toBe('snare');
    expect(bs.profiles[0].name).toBe('TD-07');
    expect(bs.calibration.calibrated).toBe(false);
    expect((await b.getProgress())['meter-01-01'].stars).toBe(3);
    expect(await b.listAttempts()).toHaveLength(1);
    expect(await b.listReports()).toHaveLength(1);
    expect((await b.customPatterns()).map((p) => p.id)).toEqual(['mine-1']);
  });

  it('엉뚱한 파일은 가져오지 않는다', async () => {
    const s = await Store.open('t', new IDBFactory());
    await expect(s.importAll({} as never)).rejects.toThrow('내보내기 파일');
  });

  it('localStorage 옛 값을 한 번 옮긴다', async () => {
    const mem = new Map<string, string>();
    const ls = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as unknown as Storage;
    ls.setItem('rm.progress.v1', JSON.stringify({ best: {}, attempts: [attempt()] }));
    ls.setItem('rm.reports.v1', JSON.stringify([{ a: 1 }]));
    const s = await Store.open('t', new IDBFactory());
    expect(await s.migrateFromLocalStorage(ls)).toBe(true);
    expect(await s.listAttempts()).toHaveLength(1);
    expect(await s.listReports()).toHaveLength(1);
    expect(mem.size).toBe(0);
    expect(await s.migrateFromLocalStorage(ls)).toBe(false);
  });
});
