// 로컬 저장소(구현 순서 7, 8장): IndexedDB가 진도·계측의 실제 저장소다(localStorage는 Safari ITP에 7일이면 지워진다).
// - 시도 기록은 롤링 윈도우(최근 N회) + 유형별 집계(원본이 잘려도 집계는 남는다)
// - storage.persist()는 첫 클리어처럼 사용자가 잃을 것이 생긴 순간에 요청한다
// - 내보내기/가져오기: 가져올 때 anonId·키 매핑·킷 프로필·내 패턴·진도는 옮기고, 캘리브레이션 값은 버린다(기기 속성)
import type { AttemptRecord } from '../game/record.ts';
import type { CalibrationRecord } from '../input/calibration.ts';
import type { Pattern } from '../schema/types.ts';
import { type Settings, defaults } from './settings.ts';
import { applyAttempt, dayNumber, type ReviewQueue } from '../learn/review.ts';

const DB_NAME = 'rhythm-master';
const DB_VERSION = 1;
export const MAX_ATTEMPTS = 500;

export interface Best {
  stars: number;
  accuracy: number;
  sight: boolean;
  /** 마지막으로 친 날(복습 큐용) */
  lastTs: number;
  /** 처음 클리어(별 1개 이상)한 날 */
  clearedTs: number | null;
  attempts: number;
}

/** 유형별 집계 한 칸 */
export interface Agg {
  /** 판정된 음표 수 */
  n: number;
  /** 귀속(errMs 있음) 수 */
  hits: number;
  /** errMs 합·제곱합(재정렬 값) */
  sum: number;
  sumSq: number;
  miss: number;
  wrongPart: number;
}

export interface CalibrationHistoryItem {
  ts: number;
  a: number;
  k: number;
  method: string;
  iqr: number | null;
  device: string | null;
}

export interface ExportFile {
  exportVersion: 1;
  anonId: string;
  device: { ua: string; platform: string; inputMethods: string[] };
  settings: { keyMap: Settings['keyMap']; kitProfiles: Settings['profiles'] };
  customPatterns: Pattern[];
  calibration: { history: CalibrationHistoryItem[] };
  attempts: AttemptRecord[];
  reports: unknown[];
  aggregates: Record<string, Agg>;
  progress: Record<string, Best>;
  /** 복습 큐·출석(4.4). 7단계 파일에는 없을 수 있다. */
  review?: ReviewQueue;
  days?: number[];
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** 시도 하나를 집계에 더한다: 값(value)·태그·파트·파트×값 */
export function aggregateAttempt(aggs: Record<string, Agg>, rec: AttemptRecord): void {
  rec.notes.forEach((n, i) => {
    const err = rec.aligned.errMs[i] ?? null;
    const keys = [`value:${n.value ?? '?'}`, ...n.tags.map((t) => `tag:${t}`)];
    if (n.part) keys.push(`part:${n.part}`, `part-value:${n.part}|${n.value ?? '?'}`);
    keys.push('all');
    for (const k of keys) {
      const a = (aggs[k] ??= { n: 0, hits: 0, sum: 0, sumSq: 0, miss: 0, wrongPart: 0 });
      a.n++;
      if (n.grade === 'miss') a.miss++;
      if (n.grade === 'wrong-part') a.wrongPart++;
      if (err !== null && n.grade !== 'wrong-part') {
        a.hits++;
        a.sum += err;
        a.sumSq += err * err;
      }
    }
  });
  const ex = (aggs['extra'] ??= { n: 0, hits: 0, sum: 0, sumSq: 0, miss: 0, wrongPart: 0 });
  ex.n += rec.extras.length;
  const wp = (aggs['attempts'] ??= { n: 0, hits: 0, sum: 0, sumSq: 0, miss: 0, wrongPart: 0 });
  wp.n++;
}

export class Store {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name: string = DB_NAME, factory: IDBFactory = indexedDB): Promise<Store> {
    const r = factory.open(name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('attempts')) db.createObjectStore('attempts', { autoIncrement: true });
      if (!db.objectStoreNames.contains('reports')) db.createObjectStore('reports', { autoIncrement: true });
      if (!db.objectStoreNames.contains('patterns')) db.createObjectStore('patterns', { keyPath: 'id' });
    };
    const store = new Store(await req(r));
    await store.anonId();
    return store;
  }

  close(): void {
    this.db.close();
  }

  private async getKv<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction('kv', 'readonly');
    return (await req(tx.objectStore('kv').get(key))) as T | undefined;
  }

  private async putKv(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    await done(tx);
  }

  /** 첫 실행 때 만드는 비식별 랜덤 id. 가져오기로 이전된다. */
  async anonId(): Promise<string> {
    let id = await this.getKv<string>('anonId');
    if (!id) {
      id = uuid();
      await this.putKv('anonId', id);
    }
    return id;
  }

  async getSettings(): Promise<Settings> {
    return { ...defaults(), ...((await this.getKv<Partial<Settings>>('settings')) ?? {}) };
  }

  async saveSettings(s: Settings): Promise<void> {
    await this.putKv('settings', s);
  }

  async getProgress(): Promise<Record<string, Best>> {
    return (await this.getKv<Record<string, Best>>('progress')) ?? {};
  }

  async getAggregates(): Promise<Record<string, Agg>> {
    return (await this.getKv<Record<string, Agg>>('aggregates')) ?? {};
  }

  /**
   * 시도를 쌓는다. counted가 false면(구간 반복) 진도는 건드리지 않는다.
   * 롤링 윈도우를 넘으면 오래된 시도부터 버린다(집계는 남는다).
   * 돌려주는 값: 이번에 처음 클리어했는가(persist 요청 시점).
   */
  async addAttempt(rec: AttemptRecord, counted: boolean): Promise<{ firstClear: boolean; best: Record<string, Best> }> {
    const tx = this.db.transaction(['kv', 'attempts'], 'readwrite');
    const kv = tx.objectStore('kv');
    const attempts = tx.objectStore('attempts');
    attempts.add(rec);
    const progress = ((await req(kv.get('progress'))) as Record<string, Best> | undefined) ?? {};
    const aggs = ((await req(kv.get('aggregates'))) as Record<string, Agg> | undefined) ?? {};
    aggregateAttempt(aggs, rec);
    let firstClear = false;
    if (counted) {
      const prev = progress[rec.patternId];
      const cleared = rec.fullParts && rec.result.stars > 0;
      firstClear = cleared && !Object.values(progress).some((b) => b.clearedTs !== null);
      progress[rec.patternId] = {
        stars: Math.max(prev?.stars ?? 0, rec.fullParts ? rec.result.stars : 0),
        accuracy: Math.max(prev?.accuracy ?? 0, rec.fullParts ? rec.result.accuracy : 0),
        sight: (prev?.sight ?? false) || (rec.track === 'sight' && cleared),
        lastTs: rec.ts,
        clearedTs: prev?.clearedTs ?? (cleared ? rec.ts : null),
        attempts: (prev?.attempts ?? 0) + 1,
      };
    }
    kv.put(progress, 'progress');
    kv.put(aggs, 'aggregates');
    // 출석(연습한 날)과 복습 큐(4.4)
    const days = ((await req(kv.get('days'))) as number[] | undefined) ?? [];
    const today = dayNumber(rec.ts);
    if (!days.includes(today)) kv.put([...days, today].slice(-400), 'days');
    if (counted && rec.fullParts) {
      const q = ((await req(kv.get('review'))) as ReviewQueue | undefined) ?? {};
      kv.put(applyAttempt(q, rec.patternId, rec.result.stars, rec.ts), 'review');
    }
    const count = await req(attempts.count());
    if (count > MAX_ATTEMPTS) {
      let drop = count - MAX_ATTEMPTS;
      const cursorReq = attempts.openCursor();
      await new Promise<void>((resolve, reject) => {
        cursorReq.onsuccess = () => {
          const c = cursorReq.result;
          if (!c || drop <= 0) return resolve();
          c.delete();
          drop--;
          c.continue();
        };
        cursorReq.onerror = () => reject(cursorReq.error);
      });
    }
    await done(tx);
    return { firstClear, best: progress };
  }

  async getReview(): Promise<ReviewQueue> {
    return (await this.getKv<ReviewQueue>('review')) ?? {};
  }

  async getDays(): Promise<number[]> {
    return (await this.getKv<number[]>('days')) ?? [];
  }

  async listAttempts(): Promise<AttemptRecord[]> {
    const tx = this.db.transaction('attempts', 'readonly');
    return (await req(tx.objectStore('attempts').getAll())) as AttemptRecord[];
  }

  async addReport(snapshot: unknown): Promise<void> {
    const tx = this.db.transaction('reports', 'readwrite');
    tx.objectStore('reports').add(snapshot);
    await done(tx);
  }

  async listReports(): Promise<unknown[]> {
    const tx = this.db.transaction('reports', 'readonly');
    return req(tx.objectStore('reports').getAll());
  }

  async addCalibration(rec: CalibrationRecord, method: string, iqr: number | null): Promise<void> {
    const list = (await this.getKv<CalibrationHistoryItem[]>('calibrationHistory')) ?? [];
    list.push({ ts: Date.now(), a: rec.alignment.a - rec.alignment.v, k: rec.alignment.k, method, iqr, device: rec.device });
    await this.putKv('calibrationHistory', list.slice(-50));
  }

  async customPatterns(): Promise<Pattern[]> {
    const tx = this.db.transaction('patterns', 'readonly');
    return (await req(tx.objectStore('patterns').getAll())) as Pattern[];
  }

  async saveCustomPattern(p: Pattern): Promise<void> {
    const tx = this.db.transaction('patterns', 'readwrite');
    tx.objectStore('patterns').put({ ...p, course: 'custom' });
    await done(tx);
  }

  async deleteCustomPattern(id: string): Promise<void> {
    const tx = this.db.transaction('patterns', 'readwrite');
    tx.objectStore('patterns').delete(id);
    await done(tx);
  }

  /** 내보내기 파일(8장). PII 없음. */
  async exportAll(env: { ua: string; platform: string; inputMethods: string[] } = { ua: '', platform: '', inputMethods: [] }): Promise<ExportFile> {
    const s = await this.getSettings();
    return {
      exportVersion: 1,
      anonId: await this.anonId(),
      device: env,
      settings: { keyMap: s.keyMap, kitProfiles: s.profiles },
      customPatterns: await this.customPatterns(),
      calibration: { history: (await this.getKv<CalibrationHistoryItem[]>('calibrationHistory')) ?? [] },
      attempts: await this.listAttempts(),
      reports: await this.listReports(),
      aggregates: await this.getAggregates(),
      progress: await this.getProgress(),
      review: await this.getReview(),
      days: await this.getDays(),
    };
  }

  /**
   * 가져오기: anonId·키 매핑·킷 프로필·내 패턴·진도·시도·리포트·집계는 옮기고,
   * 캘리브레이션 값은 버린다(새 기기에서 다시 잰다). 지금 기기의 캘리브레이션도 초기화한다.
   */
  async importAll(file: ExportFile): Promise<void> {
    if (!file || file.exportVersion !== 1 || typeof file.anonId !== 'string') throw new Error('RhythmMaster 내보내기 파일이 아니에요.');
    const s = await this.getSettings();
    const next: Settings = {
      ...s,
      keyMap: file.settings?.keyMap ?? s.keyMap,
      profiles: file.settings?.kitProfiles?.length ? file.settings.kitProfiles : s.profiles,
      calibration: defaults().calibration,
      hitSound: null,
    };
    const tx = this.db.transaction(['kv', 'attempts', 'reports', 'patterns'], 'readwrite');
    const kv = tx.objectStore('kv');
    kv.put(file.anonId, 'anonId');
    kv.put(next, 'settings');
    kv.put(file.progress ?? {}, 'progress');
    kv.put(file.aggregates ?? {}, 'aggregates');
    kv.put(file.review ?? {}, 'review');
    kv.put(file.days ?? [], 'days');
    kv.delete('calibrationHistory');
    tx.objectStore('attempts').clear();
    for (const a of (file.attempts ?? []).slice(-MAX_ATTEMPTS)) tx.objectStore('attempts').add(a);
    tx.objectStore('reports').clear();
    for (const r of file.reports ?? []) tx.objectStore('reports').add(r);
    for (const p of file.customPatterns ?? []) tx.objectStore('patterns').put({ ...p, course: 'custom' });
    await done(tx);
  }

  /** 예전(localStorage) 저장값을 한 번 옮긴다. */
  async migrateFromLocalStorage(storage: Storage | undefined = globalThis.localStorage): Promise<boolean> {
    if (!storage || (await this.getKv<boolean>('migratedLocal'))) return false;
    let moved = false;
    try {
      const settings = storage.getItem('rm.settings.v1');
      if (settings) {
        await this.saveSettings({ ...defaults(), ...JSON.parse(settings) });
        moved = true;
      }
      const progress = storage.getItem('rm.progress.v1');
      if (progress) {
        const p = JSON.parse(progress) as { attempts?: AttemptRecord[] };
        for (const a of p.attempts ?? []) await this.addAttempt(a, true);
        moved = true;
      }
      const reports = storage.getItem('rm.reports.v1');
      if (reports) for (const r of JSON.parse(reports) as unknown[]) await this.addReport(r);
    } catch {
      // 손상된 옛 값은 건너뛴다
    }
    await this.putKv('migratedLocal', true);
    for (const k of ['rm.settings.v1', 'rm.progress.v1', 'rm.reports.v1']) storage.removeItem(k);
    return moved;
  }
}

/** 지속 저장 권한 요청(첫 클리어 직후 등). 이미 지속이면 true. */
export async function requestPersist(): Promise<boolean | null> {
  const s = (globalThis.navigator as Navigator | undefined)?.storage;
  if (!s?.persist) return null;
  if (await s.persisted?.()) return true;
  return s.persist();
}

/** 저장 공간 압박(사용량 90% 이상) */
export async function storagePressure(): Promise<boolean> {
  const s = (globalThis.navigator as Navigator | undefined)?.storage;
  if (!s?.estimate) return false;
  const { usage = 0, quota = 0 } = await s.estimate();
  return quota > 0 && usage / quota > 0.9;
}
