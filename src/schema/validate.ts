// 패턴 검증기: 불변식 I1~I19(6.3)와 기본 형식 검사.
// 산술(I1~I10) · 표기(I11~I14) · 드럼(I15~I19). 형식 오류는 코드 SCHEMA.
import { BEAT_UNIT_TICKS, PARTS, PPQ, isDrumPart } from './constants.ts';
import {
  type Column,
  type Meter,
  beatSpanAt,
  columnsByVoice,
  isBeatStart,
  judgeableNotes,
  meterOf,
  modeOf,
  parseTimeSignature,
  posInBar,
} from './derive.ts';
import { inferValue, nominalTicks, notatedValue } from './notation.ts';
import { PLACEMENT, ruleAllows } from './placement.ts';
import type { Note, Pattern, Voice } from './types.ts';

export type IssueCode =
  | 'SCHEMA'
  | 'I1' | 'I2' | 'I3' | 'I4' | 'I5' | 'I6' | 'I7' | 'I8' | 'I9' | 'I10'
  | 'I11' | 'I12' | 'I13' | 'I14'
  | 'I15' | 'I16' | 'I17' | 'I18' | 'I19'
  | 'VALUE';

export interface Issue {
  code: IssueCode;
  message: string;
  /** 문제가 된 음표의 notes 인덱스(있을 때) */
  noteIndex?: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: Issue[];
  /** 통과는 하지만 확인이 필요한 것(예: 손으로 적은 value가 추론값과 다름) */
  warnings: Issue[];
}

const VOICE_LABEL: Record<Voice, string> = { 1: '손 성부', 2: '발 성부' };

function noteLabel(p: Pattern, i: number): string {
  const n = p.notes[i];
  const part = n?.part ? ` ${n.part}` : '';
  return `음표 #${i} (tick ${n?.tick}${part})`;
}

function isInt(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x);
}

function sameTuplet(a: Note['tuplet'], b: Note['tuplet']): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.num === b.num && a.den === b.den;
}

export function validatePattern(input: unknown): ValidationResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const err = (code: IssueCode, message: string, noteIndex?: number) => errors.push({ code, message, noteIndex });
  const warn = (code: IssueCode, message: string, noteIndex?: number) => warnings.push({ code, message, noteIndex });
  const done = (): ValidationResult => ({ ok: errors.length === 0, errors, warnings });

  // ── 형식 ──────────────────────────────────────────────
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    err('SCHEMA', '패턴은 JSON 객체여야 해요.');
    return done();
  }
  const p = input as Pattern;
  if (typeof p.id !== 'string' || p.id.length === 0) err('SCHEMA', 'id가 비어 있어요.');
  if (!parseTimeSignature(p.timeSignature)) err('SCHEMA', `박자표 "${p.timeSignature}"를 읽을 수 없어요. 예: "4/4", "6/8"`);
  if (!isInt(p.bars) || p.bars < 1) err('SCHEMA', 'bars는 1 이상의 정수여야 해요.');
  if (typeof p.recommendedBpm !== 'number' || !(p.recommendedBpm > 0)) err('SCHEMA', 'recommendedBpm은 0보다 커야 해요.');
  if (p.beatUnit !== undefined && !(p.beatUnit in BEAT_UNIT_TICKS)) err('SCHEMA', `beatUnit "${p.beatUnit}"는 쓸 수 없어요.`);
  if (p.course !== undefined && !['drum', 'meter', 'groove', 'custom'].includes(p.course)) err('SCHEMA', `course "${p.course}"는 쓸 수 없어요.`);
  if (p.pickupTicks !== undefined && !isInt(p.pickupTicks)) err('SCHEMA', 'pickupTicks는 정수여야 해요.');
  if (p.ppq !== undefined && (!isInt(p.ppq) || p.ppq <= 0)) err('SCHEMA', 'ppq는 양의 정수여야 해요.');
  if (p.beatGroups !== undefined && (!Array.isArray(p.beatGroups) || p.beatGroups.length === 0 || !p.beatGroups.every((g) => isInt(g) && g > 0))) {
    err('SCHEMA', 'beatGroups는 양의 정수 배열이어야 해요.');
  }
  if (p.tempos !== undefined && (!Array.isArray(p.tempos) || !p.tempos.every((t) => typeof t === 'number' && t > 0))) {
    err('SCHEMA', 'tempos는 양수 BPM 배열이어야 해요.');
  }
  if (p.feel !== undefined) {
    if (!['straight', 'swing'].includes(p.feel.type)) err('SCHEMA', `feel.type "${p.feel.type}"는 쓸 수 없어요.`);
    const r = p.feel.swingRatio;
    if (r !== undefined && !(r >= 0.5 && r <= 0.75)) err('SCHEMA', `swingRatio ${r}는 0.5~0.75 범위여야 해요.`);
    if (p.feel.swingUnit !== undefined && !['8th', '16th'].includes(p.feel.swingUnit)) err('SCHEMA', `swingUnit "${p.feel.swingUnit}"는 쓸 수 없어요.`);
  }
  if (p.referenceLayer !== undefined && !Array.isArray(p.referenceLayer)) err('SCHEMA', 'referenceLayer는 음표 배열이어야 해요.');
  if (!Array.isArray(p.notes) || p.notes.length === 0) {
    err('SCHEMA', 'notes가 비어 있어요.');
    return done();
  }

  p.notes.forEach((n, i) => {
    if (typeof n !== 'object' || n === null) {
      err('SCHEMA', `음표 #${i}가 객체가 아니에요.`, i);
      return;
    }
    if (!isInt(n.tick) || !isInt(n.dur)) err('SCHEMA', `${noteLabel(p, i)}: tick과 dur는 정수여야 해요.`, i);
    if (n.part !== undefined && !isDrumPart(n.part)) err('SCHEMA', `${noteLabel(p, i)}: 파트 "${n.part}"는 없어요.`, i);
    if (n.voice !== undefined && n.voice !== 1 && n.voice !== 2) err('SCHEMA', `${noteLabel(p, i)}: voice는 1(손) 또는 2(발)여야 해요.`, i);
    if (isDrumPart(n.part) && n.voice !== undefined && n.voice !== PARTS[n.part].voice) {
      err('SCHEMA', `${noteLabel(p, i)}: ${n.part}의 성부는 ${PARTS[n.part].voice}예요. 손으로 치는 킥 같은 예외 표기는 쓰지 않아요.`, i);
    }
    if (n.accent !== undefined && ![0, 1, 2].includes(n.accent)) err('SCHEMA', `${noteLabel(p, i)}: accent는 0, 1, 2 중 하나예요.`, i);
    if (n.sticking !== undefined && !['R', 'L'].includes(n.sticking)) err('SCHEMA', `${noteLabel(p, i)}: sticking은 R 또는 L이에요.`, i);
    if (n.tuplet !== undefined) {
      const t = n.tuplet;
      if (typeof t.id !== 'string' || !isInt(t.num) || !isInt(t.den) || t.num < 2 || t.den < 1) {
        err('SCHEMA', `${noteLabel(p, i)}: tuplet은 {id, num, den} 형식이어야 해요.`, i);
      }
    }
    if (n.tags !== undefined && (!Array.isArray(n.tags) || !n.tags.every((t) => typeof t === 'string'))) {
      err('SCHEMA', `${noteLabel(p, i)}: tags는 문자열 배열이어야 해요.`, i);
    }
  });
  if (errors.length > 0) return done();

  // ── I14 ppq ──────────────────────────────────────────
  const ppq = p.ppq ?? PPQ;
  if (ppq % 12 !== 0) {
    err('I14', `ppq ${ppq}는 12로 나누어떨어져야 해요(점음표 ×1.5, 셋잇단 ÷3).`);
    return done();
  }

  const m = meterOf(p) as Meter;
  // ── I7 여린내기, I8 beatUnit ─────────────────────────
  if (!(m.pickupTicks >= 0 && m.pickupTicks < m.barTicks)) err('I7', `pickupTicks ${m.pickupTicks}는 0 이상, 마디 길이 ${m.barTicks} 미만이어야 해요.`);
  if (!Number.isInteger(m.barTicks) || m.barTicks % m.beatUnitTicks !== 0) {
    err('I8', `마디 길이 ${m.barTicks}가 beatUnit(${m.beatUnitTicks} tick)로 나누어떨어지지 않아요.`);
  }
  if (p.beatGroups) {
    const sum = p.beatGroups.reduce((a, b) => a + b, 0) * m.beatUnitTicks;
    if (sum !== m.barTicks) err('I8', `beatGroups 합 ${sum} tick이 마디 길이 ${m.barTicks}와 달라요.`);
  }
  if (errors.length > 0) return done();

  // ── I15 모드 ─────────────────────────────────────────
  const sounding = p.notes.filter((n) => !n.rest);
  const withPart = sounding.filter((n) => n.part !== undefined).length;
  if (withPart > 0 && withPart < sounding.length) {
    err('I15', `쉼표가 아닌 음표 ${sounding.length}개 중 ${withPart}개만 part가 있어요. 전부 갖거나 전부 갖지 않아야 해요.`);
    return done();
  }
  const mode = modeOf(p);

  // ── I4 양수 ──────────────────────────────────────────
  p.notes.forEach((n, i) => {
    if (n.dur <= 0) err('I4', `${noteLabel(p, i)}: 길이 ${n.dur}는 0보다 커야 해요.`, i);
  });
  if (errors.length > 0) return done();

  // ── I19 아티큘레이션·쉼표 / 파트 모드 쉼표의 voice ───
  p.notes.forEach((n, i) => {
    if (n.rest) {
      if (n.part !== undefined || n.articulation !== undefined) err('I19', `${noteLabel(p, i)}: 쉼표에는 part·articulation을 쓰지 않아요.`, i);
      if (mode === 'parts' && n.voice === undefined) err('SCHEMA', `${noteLabel(p, i)}: 파트 모드의 쉼표에는 voice가 필요해요.`, i);
    } else if (n.articulation !== undefined) {
      const allowed = n.part ? PARTS[n.part].articulations : [];
      if (!allowed.includes(n.articulation)) {
        const list = allowed.length ? allowed.join(', ') : '없음';
        err('I19', `${noteLabel(p, i)}: 아티큘레이션 "${n.articulation}"는 쓸 수 없어요(허용: ${list}).`, i);
      }
    }
  });

  // ── I16 같은 파트·같은 tick ──────────────────────────
  if (mode === 'parts') {
    const seen = new Map<string, number>();
    p.notes.forEach((n, i) => {
      if (n.rest || !n.part) return;
      const key = `${n.part}@${n.tick}`;
      if (seen.has(key)) err('I16', `${noteLabel(p, i)}: 같은 파트가 같은 tick에 둘 있어요(음표 #${seen.get(key)}).`, i);
      else seen.set(key, i);
    });
  }

  const cols = columnsByVoice(p);

  // ── I17 코드 ─────────────────────────────────────────
  if (mode === 'parts') {
    for (const list of cols.values()) {
      for (const col of list) {
        const first = col.members[0].note;
        if (col.members.length > 1 && col.members.some((x) => x.note.rest)) {
          err('I17', `${noteLabel(p, col.members[0].index)}: 같은 성부·같은 tick에 쉼표와 음표가 함께 있어요.`, col.members[0].index);
        }
        for (const x of col.members.slice(1)) {
          if (x.note.dur !== first.dur || !sameTuplet(x.note.tuplet, first.tuplet)) {
            err('I17', `${noteLabel(p, x.index)}: 같은 기둥의 음표는 dur·tuplet이 같아야 해요(#${col.members[0].index}과 다름).`, x.index);
          }
        }
      }
    }
  }
  if (errors.some((e) => e.code === 'I17')) return done();

  // ── I1~I3 (성부마다) ─────────────────────────────────
  for (const [v, list] of cols) {
    const where = mode === 'parts' ? `${VOICE_LABEL[v]}: ` : '';
    if (list[0].tick !== m.pickupTicks) {
      err('I2', `${where}첫 음표가 tick ${list[0].tick}에서 시작해요. pickupTicks(${m.pickupTicks})에서 시작해야 해요.`, list[0].members[0].index);
    }
    for (let c = 1; c < list.length; c++) {
      const prev = list[c - 1];
      const expected = prev.tick + prev.dur;
      if (list[c].tick !== expected) {
        const kind = list[c].tick < expected ? '겹쳐요' : '빈틈이 있어요';
        err('I3', `${where}${noteLabel(p, list[c].members[0].index)}: 앞 음표가 ${expected}에서 끝나는데 ${list[c].tick}에서 시작해 ${kind}.`, list[c].members[0].index);
      }
    }
    const sum = list.reduce((a, col) => a + col.dur, 0);
    if (sum !== m.totalTicks) err('I1', `${where}길이 합 ${sum}이 패턴 길이 ${m.totalTicks}(= ${p.bars}마디 × ${m.barTicks} − 여린내기 ${m.pickupTicks})와 달라요.`);
  }

  // ── I5 I6 I18 이음줄 ─────────────────────────────────
  for (const list of cols.values()) {
    list.forEach((col, c) => {
      for (const x of col.members) {
        if (!x.note.tie) continue;
        if (x.note.rest) {
          err('I5', `${noteLabel(p, x.index)}: 쉼표에는 이음줄을 쓰지 않아요.`, x.index);
          continue;
        }
        if (c === list.length - 1) {
          err('I6', `${noteLabel(p, x.index)}: 마지막 음표는 이음줄로 끝날 수 없어요.`, x.index);
          continue;
        }
        const next = list[c + 1].members;
        if (next.every((y) => y.note.rest)) {
          err('I5', `${noteLabel(p, x.index)}: 이음줄 다음이 쉼표예요.`, x.index);
        } else if (!next.some((y) => !y.note.rest && y.note.part === x.note.part)) {
          err('I18', `${noteLabel(p, x.index)}: 이음줄 다음 음표가 같은 파트(${x.note.part})가 아니에요.`, x.index);
        }
      }
    });
  }

  // ── I11 표기 가능 음가 ───────────────────────────────
  p.notes.forEach((n, i) => {
    if (n.tuplet) {
      const nominal = nominalTicks(n.dur, n.tuplet);
      if (nominal === null || !notatedValue(nominal, ppq)) {
        err('I11', `${noteLabel(p, i)}: 잇단음표 안의 길이 ${n.dur}(${n.tuplet.num}:${n.tuplet.den})는 그릴 수 있는 음가가 아니에요.`, i);
      }
    } else if (!notatedValue(n.dur, ppq)) {
      err('I11', `${noteLabel(p, i)}: 길이 ${n.dur}는 음표 하나로 그릴 수 없어요. 이음줄로 나눠 주세요.`, i);
    }
  });

  // ── I9 잇단음표 묶음, I13 빔 ─────────────────────────
  const scale = PPQ / ppq; // 표·규칙은 ppq 480 기준
  const quarter = ppq;
  for (const list of cols.values()) {
    const closed = new Set<string>();
    let c = 0;
    while (c < list.length) {
      const t = list[c].members[0].note.tuplet;
      if (!t) {
        c++;
        continue;
      }
      const firstIndex = list[c].members[0].index;
      if (closed.has(t.id)) {
        err('I9', `${noteLabel(p, firstIndex)}: 잇단음표 묶음 "${t.id}"가 연속되지 않아요.`, firstIndex);
      }
      const group: Column[] = [];
      while (c < list.length && list[c].members[0].note.tuplet?.id === t.id) {
        group.push(list[c]);
        c++;
      }
      closed.add(t.id);
      if (!group.every((g) => sameTuplet(g.members[0].note.tuplet, t))) {
        err('I9', `${noteLabel(p, firstIndex)}: 묶음 "${t.id}" 안에서 num/den이 달라요.`, firstIndex);
        continue;
      }
      const actual = group.reduce((a, g) => a + g.dur, 0);
      const nominalSum = (actual * t.num) / t.den;
      const unit = nominalSum / t.num;
      const complete = Number.isInteger(nominalSum) && Number.isInteger(unit) && notatedValue(unit, ppq) && actual === unit * t.den;
      if (!complete) {
        err('I9', `${noteLabel(p, firstIndex)}: 잇단음표 묶음 "${t.id}"(${t.num}:${t.den})가 완결되지 않았어요(실제 길이 합 ${actual}).`, firstIndex);
        continue;
      }
      // 묶음은 마디선을 넘지 않는다(I12), 8분 이하 묶음은 박을 넘지 않는다(I13).
      const start = posInBar(group[0].tick, m);
      const end = start + actual;
      if (end > m.barTicks) {
        err('I12', `${noteLabel(p, firstIndex)}: 잇단음표 묶음 "${t.id}"가 마디선을 넘어요.`, firstIndex);
        continue;
      }
      const beamable = group.every((g) => (nominalTicks(g.dur, t) ?? Infinity) < quarter);
      if (beamable) {
        const [, spanEnd] = beatSpanAt(start, m);
        if (end > spanEnd) err('I13', `${noteLabel(p, firstIndex)}: 잇단음표 묶음 "${t.id}"의 빔이 박 경계를 넘어요.`, firstIndex);
      }
    }
  }

  // ── I12 배치 ─────────────────────────────────────────
  const table = PLACEMENT[p.timeSignature];
  for (const list of cols.values()) {
    for (const col of list) {
      const first = col.members[0];
      if (first.note.tuplet) continue;
      const v = notatedValue(col.dur, ppq);
      if (!v) continue; // I11에서 이미 걸림
      const pos = posInBar(col.tick, m);
      const end = pos + col.dur;
      const label = noteLabel(p, first.index);
      if (end > m.barTicks) {
        err('I12', `${label}: 마디선을 걸쳐요. 이음줄로 나눠 주세요.`, first.index);
        continue;
      }
      if (col.dur < quarter) {
        const [, spanEnd] = beatSpanAt(pos, m);
        if (end > spanEnd) err('I12', `${label}: ${v.name}가 박 경계(${spanEnd})를 걸쳐요. 이음줄로 나눠 주세요.`, first.index);
        continue;
      }
      if (pos === 0 && col.dur === m.barTicks) continue; // 한 마디를 채우는 음표·쉼표
      if (table) {
        const rule = table[v.name];
        if (!rule) {
          err('I12', `${label}: ${p.timeSignature}에서는 ${v.name}를 단일 음표로 쓰지 않아요. 이음줄로 나눠 주세요.`, first.index);
        } else if (!ruleAllows(rule, pos * scale)) {
          err('I12', `${label}: ${v.name}가 마디 안 위치 ${pos}에서 시작할 수 없어요. 이음줄로 나눠 주세요.`, first.index);
        }
      } else if (!isBeatStart(pos, m)) {
        err('I12', `${label}: ${p.timeSignature}에서 4분음표 이상은 박(그룹) 머리에서 시작해야 해요.`, first.index);
      }
    }
  }

  // ── I10 judgeable ────────────────────────────────────
  const judgeable = [...judgeableNotes(p).values()].reduce((a, l) => a + l.length, 0);
  if (judgeable === 0) err('I10', '칠 음표(judgeable)가 하나도 없어요.');

  // ── layering ─────────────────────────────────────────
  if (p.layering !== undefined) {
    const parts = new Set(p.notes.filter((n) => n.part).map((n) => n.part));
    if (!Array.isArray(p.layering) || !p.layering.every((s) => Array.isArray(s) && s.every((x) => parts.has(x)))) {
      err('SCHEMA', 'layering에 패턴에 없는 파트가 있어요.');
    }
  }

  // ── 손으로 적은 value 확인 ───────────────────────────
  p.notes.forEach((n, i) => {
    if (n.value === undefined) return;
    const inferred = inferValue(n.dur, n.tuplet, ppq);
    if (inferred && inferred !== n.value) warn('VALUE', `${noteLabel(p, i)}: value "${n.value}"가 길이로 추론한 "${inferred}"와 달라요.`, i);
  });

  return done();
}

/** 패턴에 오류가 있으면 메시지를 모아 던진다(콘텐츠 로더용). */
export function assertValidPattern(p: unknown): asserts p is Pattern {
  const r = validatePattern(p);
  if (!r.ok) {
    const id = (p as Pattern)?.id ?? '(id 없음)';
    throw new Error(`패턴 ${id} 검증 실패:\n` + r.errors.map((e) => `  [${e.code}] ${e.message}`).join('\n'));
  }
}
