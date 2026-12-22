// 큐레이션 패턴을 짧은 표기로 쓰는 도구(구현 순서 8).
// 콘텐츠의 단일 출처는 여전히 content/patterns/**.json이다. 이 모듈은 그 JSON을 손으로 쓰지 않도록
// 두 가지 압축 표기를 패턴으로 바꿔 준다. scripts/content.ts가 content/src/*.ts의 정의를 읽어 JSON을 쓴다.
//
// 1) 리듬 표기(박자 연습, 단일 성부): 음가 토큰을 차례로 적는다.
//      4 8 8 | 4. 8 2 | [8 8 8] 4 r4 2~ | 4 ...
//    - 1 2 4 8 16 32 = 온·2분·4분·8분·16분·32분, 뒤에 '.' = 점음표
//    - 앞에 r = 쉼표, 뒤에 ~ = 다음 음과 이음줄, 뒤에 > = 강세(accent 2), 뒤에 g = 고스트(accent 0)
//    - [ … ] = 셋잇단(3:2). 안의 음가는 이름값이고 실제 길이는 2/3이다
//    - | = 마디선(검사용. 마디 경계에 맞지 않으면 오류)
//
// 2) 그리드 표기(드럼 코스, 파트 모드): 파트마다 한 줄, 한 칸 = step tick.
//      hihat: 'x-x-x-x-|x-x-x-x-'   kick: 'x---x---|...'
//    - x = 침, X = 강세(2), g = 고스트(0), o = 오픈(하이햇), c = 크로스스틱(스네어), b = 벨(라이드)
//    - - 또는 . = 쉼, | = 마디선(검사용)
//    - 성부(손 1 / 발 2)마다 열을 모아 길이를 정한다. 음표는 박을 넘지 않고, 빈 곳은 박 단위 쉼표로 채운다.
//    - 한 박 안에서 셋잇단 위치(박 머리 + 160·320)에 치면 그 박은 셋잇단 묶음이 된다(step 160 권장).
import { PARTS } from '../schema/constants.ts';
import { meterOf, type Meter } from '../schema/derive.ts';
import { notatedValue } from '../schema/notation.ts';
import { PLACEMENT, ruleAllows } from '../schema/placement.ts';
import type { DrumPart, Note, Pattern, Voice } from '../schema/types.ts';

export type PatternHead = Omit<Pattern, 'notes'>;

// ── 리듬 표기 ─────────────────────────────────────────
const BASE: Record<string, number> = { '1': 1920, '2': 960, '4': 480, '8': 240, '16': 120, '32': 60 };

interface Tok {
  nominal: number;
  rest: boolean;
  tie: boolean;
  accent: boolean;
  ghost: boolean;
}

function parseTok(s: string): Tok {
  const m = /^(r)?(1|2|4|8|16|32)(\.?)(~?)([>g]?)$/.exec(s);
  if (!m) throw new Error(`리듬 토큰 "${s}"를 읽을 수 없어요.`);
  const base = BASE[m[2]];
  return { nominal: m[3] ? base * 1.5 : base, rest: !!m[1], tie: !!m[4], accent: m[5] === '>', ghost: m[5] === 'g' };
}

/** 리듬 표기 → 단일 성부 음표 목록 */
export function rhythm(text: string, head: Pick<PatternHead, 'timeSignature' | 'bars' | 'pickupTicks' | 'beatUnit' | 'beatGroups'>): Note[] {
  const m = meterOf({ id: '', ...head, recommendedBpm: 60, notes: [] })!;
  const notes: Note[] = [];
  let tick = m.pickupTicks;
  let tupletN = 0;
  const words = text.replace(/\[/g, ' [ ').replace(/\]/g, ' ] ').trim().split(/\s+/);
  let inTuplet: string | null = null;
  for (const w of words) {
    if (w === '|') {
      if ((tick + 0) % m.barTicks !== 0) throw new Error(`마디선 위치가 맞지 않아요(tick ${tick}).`);
      continue;
    }
    if (w === '[') {
      inTuplet = `t${++tupletN}`;
      continue;
    }
    if (w === ']') {
      inTuplet = null;
      continue;
    }
    const t = parseTok(w);
    const dur = inTuplet ? (t.nominal * 2) / 3 : t.nominal;
    const n: Note = { tick, dur };
    if (t.rest) n.rest = true;
    if (t.tie) n.tie = true;
    if (t.accent) n.accent = 2;
    if (t.ghost) n.accent = 0;
    if (inTuplet) n.tuplet = { id: inTuplet, num: 3, den: 2 };
    notes.push(n);
    tick += dur;
  }
  const end = m.barTicks * head.bars;
  if (tick !== end) throw new Error(`리듬 길이가 ${tick - m.pickupTicks} tick이에요. ${end - m.pickupTicks} tick이어야 해요.`);
  return notes;
}

// ── 그리드 표기 ───────────────────────────────────────
type Cell = { part: DrumPart; accent?: 0 | 2; articulation?: string };

const ARTIC: Record<string, Partial<Record<DrumPart, string>>> = {
  o: { hihat: 'open' },
  c: { snare: 'cross-stick' },
  b: { ride: 'bell' },
};

function cellAt(part: DrumPart, ch: string): Cell | null {
  if (ch === '-' || ch === '.') return null;
  if (ch === 'x') return { part };
  if (ch === 'X') return { part, accent: 2 };
  if (ch === 'g') return { part, accent: 0 };
  const a = ARTIC[ch]?.[part];
  if (a) return { part, articulation: a };
  throw new Error(`${part} 그리드 문자 "${ch}"를 읽을 수 없어요.`);
}

export interface GridSpec {
  /** 한 칸의 길이(tick). 16분 120, 8분 240, 셋잇단 8분 160 */
  step: number;
  parts: Partial<Record<DrumPart, string>>;
  /** 손 성부 스티킹(R/L/-). 같은 열의 첫 손 파트(파트 순서대로)에 붙는다. */
  sticking?: string;
}

const VALUES_DESC = [2880, 1920, 1440, 960, 720, 480, 360, 240, 120, 60];

function placementOk(m: Meter, ts: string, pos: number, dur: number): boolean {
  const v = notatedValue(dur, m.ppq);
  if (!v) return false;
  if (dur < 480) return true;
  const rule = PLACEMENT[ts]?.[v.name];
  if (rule) return ruleAllows(rule, pos);
  return m.beatStarts.includes(pos);
}

/** 길이 len을 pos부터 표기 가능한 값으로 쪼갠다(큰 값부터, 배치 규칙을 지키며). */
function split(m: Meter, ts: string, pos: number, len: number): number[] {
  const out: number[] = [];
  while (len > 0) {
    const v = VALUES_DESC.find((d) => d <= len && placementOk(m, ts, pos, d));
    if (!v) throw new Error(`위치 ${pos}에서 길이 ${len}를 표기할 수 없어요.`);
    out.push(v);
    pos += v;
    len -= v;
  }
  return out;
}

/** 그리드 표기 → 파트 모드 음표 목록 */
export function grid(spec: GridSpec, head: Pick<PatternHead, 'timeSignature' | 'bars' | 'pickupTicks' | 'beatUnit' | 'beatGroups'>): Note[] {
  const m = meterOf({ id: '', ...head, recommendedBpm: 60, notes: [] })!;
  if (m.pickupTicks) throw new Error('그리드 표기는 여린내기를 지원하지 않아요.');
  const total = m.barTicks * head.bars;
  const cells = total / spec.step;
  if (!Number.isInteger(cells)) throw new Error(`step ${spec.step}로 ${total} tick을 나눌 수 없어요.`);
  const barCells = m.barTicks / spec.step;

  // tick → 그 열의 셀들(성부별)
  const byVoice = new Map<Voice, Map<number, Cell[]>>([
    [1, new Map()],
    [2, new Map()],
  ]);
  const partOrder = Object.keys(spec.parts) as DrumPart[];
  for (const part of partOrder) {
    const line = spec.parts[part]!;
    const bars = line.split('|');
    if (bars.some((b) => b.length !== barCells) && line.replace(/\|/g, '').length !== cells) {
      throw new Error(`${part} 그리드 길이가 맞지 않아요(마디당 ${barCells}칸, 모두 ${cells}칸).`);
    }
    const flat = line.replace(/\|/g, '');
    if (flat.length !== cells) throw new Error(`${part} 그리드가 ${flat.length}칸이에요. ${cells}칸이어야 해요.`);
    for (let i = 0; i < cells; i++) {
      const c = cellAt(part, flat[i]);
      if (!c) continue;
      const voice = PARTS[part].voice;
      const col = byVoice.get(voice)!;
      const t = i * spec.step;
      if (!col.has(t)) col.set(t, []);
      col.get(t)!.push(c);
    }
  }
  const sticking = spec.sticking?.replace(/\|/g, '');
  if (sticking && sticking.length !== cells) throw new Error(`스티킹 줄이 ${sticking.length}칸이에요. ${cells}칸이어야 해요.`);

  const out: Note[] = [];
  let tupletN = 0;
  for (const voice of [1, 2] as Voice[]) {
    const cols = byVoice.get(voice)!;
    if (cols.size === 0) continue;
    const onsets = [...cols.keys()].sort((a, b) => a - b);
    for (let bar = 0; bar < head.bars; bar++) {
      const b0 = bar * m.barTicks;
      const inBar = onsets.filter((t) => t >= b0 && t < b0 + m.barTicks);
      if (inBar.length === 0) {
        out.push({ tick: b0, dur: m.barTicks, rest: true, voice });
        continue;
      }
      const starts = [...m.beatStarts, m.barTicks];
      for (let bi = 0; bi < m.beatStarts.length; bi++) {
        const bs = b0 + starts[bi];
        const be = b0 + starts[bi + 1];
        const beatLen = be - bs;
        const here = inBar.filter((t) => t >= bs && t < be);
        const triplet = here.some((t) => (t - bs) % 120 !== 0);
        const tuplet = triplet ? { id: `g${++tupletN}`, num: 3, den: 2 } : undefined;
        if (triplet && beatLen !== 480) throw new Error(`셋잇단은 4분음표 박에서만 쓸 수 있어요(tick ${bs}).`);
        const pushRest = (pos: number, len: number) => {
          if (len <= 0) return;
          if (tuplet) {
            out.push({ tick: pos, dur: len, rest: true, voice, tuplet });
            return;
          }
          for (const d of split(m, head.timeSignature, pos - b0, len)) {
            out.push({ tick: pos, dur: d, rest: true, voice });
            pos += d;
          }
        };
        if (here.length === 0) {
          pushRest(bs, beatLen);
          continue;
        }
        pushRest(bs, here[0] - bs);
        here.forEach((t, k) => {
          const next = k + 1 < here.length ? here[k + 1] : be;
          let dur = next - t;
          let restAfter = 0;
          if (!tuplet) {
            const parts = split(m, head.timeSignature, t - b0, dur);
            dur = parts[0];
            restAfter = next - t - dur;
          }
          const stickIdx = t / spec.step;
          let stuck = false;
          const colCells = [...cols.get(t)!].sort((a, z) => partOrder.indexOf(a.part) - partOrder.indexOf(z.part));
          for (const c of colCells) {
            const n: Note = { tick: t, dur, part: c.part };
            if (c.articulation) n.articulation = c.articulation;
            if (c.accent !== undefined) n.accent = c.accent;
            if (tuplet) n.tuplet = tuplet;
            const s = sticking?.[stickIdx];
            if (voice === 1 && !stuck && (s === 'R' || s === 'L')) {
              n.sticking = s;
              stuck = true;
            }
            out.push(n);
          }
          pushRest(t + dur, restAfter);
        });
      }
    }
  }
  return out;
}

// ── 패턴 조립 ─────────────────────────────────────────
const TIMEKEEPERS: DrumPart[] = ['hihat', 'ride', 'snare', 'crash'];
const FEET: DrumPart[] = ['kick', 'hihat-foot'];

/** 쌓기 순서(3.6) 기본값: 박을 세는 손 → 손 전부 → 발까지 */
export function autoLayering(parts: DrumPart[]): DrumPart[][] | undefined {
  if (parts.length < 2) return undefined;
  const hands = parts.filter((p) => !FEET.includes(p));
  const keeper = TIMEKEEPERS.find((p) => hands.includes(p)) ?? parts[0];
  const steps = [[keeper], hands, parts].filter((s) => s.length > 0);
  const out: DrumPart[][] = [];
  for (const s of steps) if (!out.some((o) => o.length === s.length)) out.push(s);
  return out;
}


export interface DrumDef extends PatternHead {
  grid: GridSpec;
}

export interface MeterDef extends PatternHead {
  rhythm: string;
}

/** 리듬 연습: 사용자가 치는 한 성부(리듬 표기) + 앱이 까는 기준 성부(그리드 표기, 채점 안 함) */
export interface GrooveDef extends PatternHead {
  rhythm: string;
  reference?: GridSpec;
}

export function buildGroove(def: GrooveDef): Pattern {
  const { rhythm: r, reference, ...head } = def;
  const p: Pattern = { pickupTicks: 0, ...head, course: 'groove', notes: rhythm(r, head) };
  if (reference) p.referenceLayer = grid(reference, head);
  return p;
}

export function buildDrum(def: DrumDef): Pattern {
  const { grid: g, ...head } = def;
  return { pickupTicks: 0, ...head, course: head.course ?? 'drum', notes: grid(g, head) };
}

export function buildMeter(def: MeterDef): Pattern {
  const { rhythm: r, ...head } = def;
  return { pickupTicks: 0, ...head, course: head.course ?? 'meter', notes: rhythm(r, head) };
}

/** JSON 파일 내용(음표 한 줄에 하나, 사람이 읽기 좋게) */
const KEY_ORDER = ['id', 'course', 'level', 'title', 'timeSignature', 'beatUnit', 'beatGroups', 'bars', 'pickupTicks', 'recommendedBpm', 'tempos', 'feel', 'groove', 'genre', 'layering'];

export function toJson(p: Pattern): string {
  const { notes, referenceLayer, ...rest } = p;
  const head: Record<string, unknown> = {};
  for (const k of KEY_ORDER) if ((rest as Record<string, unknown>)[k] !== undefined) head[k] = (rest as Record<string, unknown>)[k];
  for (const [k, v] of Object.entries(rest)) if (!(k in head) && v !== undefined) head[k] = v;
  const compact = JSON.stringify(head, null, 2).replace(/\[[^\[\]{}]*\]/g, (a) => a.replace(/\s+/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']'));
  const lines = compact.split('\n');
  lines.pop(); // }
  const last = lines.length - 1;
  lines[last] += ',';
  const row = (n: Note) => '    ' + JSON.stringify(n).replace(/,"/g, ', "').replace(/":/g, '": ');
  const ref = referenceLayer ? `  "referenceLayer": [\n${referenceLayer.map(row).join(',\n')}\n  ],\n` : '';
  return `${lines.join('\n')}\n${ref}  "notes": [\n${notes.map(row).join(',\n')}\n  ]\n}\n`;
}

/** 그리드 기호(cellAt의 반대) */
function charOf(n: Note): string {
  if (n.accent === 2) return 'X';
  if (n.accent === 0) return 'g';
  if (n.articulation === 'open') return 'o';
  if (n.articulation === 'cross-stick') return 'c';
  if (n.articulation === 'bell') return 'b';
  return 'x';
}

/**
 * 파트 모드 패턴 → 그리드 표기('내 패턴' 고치기). 칸은 셋잇단 위치가 있으면 160, 아니면 120.
 * 이음줄 뒤쪽 음표는 소리가 없으므로 넣지 않는다.
 */
export function gridOf(p: Pattern): GridSpec | null {
  const m = meterOf(p);
  if (!m || m.pickupTicks) return null;
  const hits = p.notes.filter((n) => !n.rest && n.part);
  if (hits.length === 0) return null;
  const step = hits.some((n) => n.tick % 120 !== 0) ? 160 : 120;
  if (hits.some((n) => n.tick % step !== 0)) return null;
  const cells = (m.barTicks * p.bars) / step;
  const parts: Partial<Record<DrumPart, string>> = {};
  const tiedInto = new Set<number>();
  p.notes.forEach((n, i) => {
    if (!n.tie) return;
    const next = p.notes.findIndex((x, j) => j > i && x.part === n.part && x.tick === n.tick + n.dur);
    if (next >= 0) tiedInto.add(next);
  });
  p.notes.forEach((n, i) => {
    if (n.rest || !n.part || tiedInto.has(i)) return;
    const row = (parts[n.part] ??= '-'.repeat(cells)).split('');
    row[n.tick / step] = charOf(n);
    parts[n.part] = row.join('');
  });
  return { step, parts };
}
