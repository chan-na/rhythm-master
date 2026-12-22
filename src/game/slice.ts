// 구간 반복(3.5): 패턴에서 마디 몇 개만 떼어 새 패턴을 만든다.
// 구간 밖으로 이어지는 이음줄은 끊고, 구간 앞에서 이어져 들어오는 연속음은 새로 치는 음표가 된다.
import { columnsByVoice, meterOf, modeOf } from '../schema/derive.ts';
import type { Note, Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';
import { annotatePattern } from '../schema/infer.ts';

/** fromBar 이상 toBar 미만(0부터, 여린내기 마디 포함)의 마디만. 검증을 통과하지 못하면 null. */
export function slicePattern(p: Pattern, fromBar: number, toBar: number): Pattern | null {
  const m = meterOf(p);
  if (!m || fromBar < 0 || toBar > p.bars || fromBar >= toBar) return null;
  const start = fromBar * m.barTicks;
  const end = toBar * m.barTicks;
  const pickup = fromBar === 0 ? m.pickupTicks : 0;
  const inRange = (n: Note) => n.tick >= start && n.tick < end;

  // 이음줄 처리: 성부별로 앞 열의 음표가 구간 밖에서 tie로 들어오는지 본다
  const cut = new Set<Note>();
  for (const cols of columnsByVoice(p).values()) {
    for (let c = 0; c < cols.length; c++) {
      for (const x of cols[c].members) {
        if (!x.note.tie) continue;
        const next = cols[c + 1]?.members.find((y) => !y.note.rest && y.note.part === x.note.part);
        if (inRange(x.note) && (!next || !inRange(next.note))) cut.add(x.note); // 구간 끝에서 끊김
      }
    }
  }
  const notes: Note[] = p.notes.filter(inRange).map((n) => {
    const copy: Note = { ...n, tick: n.tick - start, tags: undefined, value: undefined };
    if (cut.has(n)) delete copy.tie;
    return copy;
  });
  const out: Pattern = {
    ...p,
    id: `${p.id}@${fromBar + 1}-${toBar}`,
    bars: toBar - fromBar,
    pickupTicks: pickup,
    layering: p.layering?.map((set) => set.filter((part) => notes.some((n) => n.part === part))).filter((s) => s.length > 0),
    referenceLayer: p.referenceLayer?.filter(inRange).map((n) => ({ ...n, tick: n.tick - start })),
    notes,
  };
  if (modeOf(p) === 'parts' && out.layering?.length === 0) delete out.layering;
  return validatePattern(out).ok ? annotatePattern(out) : null;
}
