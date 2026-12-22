// 판정 창 계산(3.2.1)과 귀속 창 공식(3.2).
// 순서: tick(straight) → feel 매핑 → ms 목표 시각 → 간격 클램프 → 판정 창.
// gap은 같은 파트의 judgeable 음표 사이에서만 잰다(쉼표·tie 연속음·다른 파트 제외).
import { judgeableNotes, tickToMs } from '../schema/derive.ts';
import type { DrumPart, Pattern } from '../schema/types.ts';

export type PresetName = 'lenient' | 'default' | 'strict';

export interface Preset {
  perfect: number;
  good: number;
}

/** 세 프리셋만 둔다(자유 슬라이더 없음). */
export const PRESETS: Record<PresetName, Preset> = {
  lenient: { perfect: 50, good: 100 },
  default: { perfect: 40, good: 80 },
  strict: { perfect: 30, good: 60 },
};

/** 귀속 경계 = 두 음표의 중간점(보로노이 경계). 확정값, 튜닝하지 않는다. */
export const CLAMP_K = 0.5;
/** GRACE 하한(ms) */
export const GRACE_FLOOR = 150;

export interface NoteWindow {
  /** pattern.notes 인덱스 */
  index: number;
  /** 파트 엔진 안에서의 순번 */
  seq: number;
  tick: number;
  part?: DrumPart;
  value?: string;
  tags: string[];
  accent?: 0 | 1 | 2;
  /** 목표 시각(ms, 패턴 tick 0 기준, feel 적용 후) */
  t: number;
  gapPrev: number;
  gapNext: number;
  early: number;
  late: number;
  perfectEarly: number;
  perfectLate: number;
  earlyGrace: number;
  lateGrace: number;
  /** 귀속 창 [claimStart, claimEnd] */
  claimStart: number;
  claimEnd: number;
  /** 흡수 창의 끝(t + LATE_GRACE) */
  absorbEnd: number;
  /** 간격 클램프가 발동해 등급 창이 프리셋보다 좁아진 음표("정밀 구간") */
  precise: boolean;
}

/** 파트(단일 성부는 'all')별 judgeable 음표의 창 목록 */
export function computeWindows(p: Pattern, bpm: number = p.recommendedBpm, preset: PresetName | Preset = 'default'): Map<DrumPart | 'all', NoteWindow[]> {
  const pr = typeof preset === 'string' ? PRESETS[preset] : preset;
  const out = new Map<DrumPart | 'all', NoteWindow[]>();
  for (const [key, list] of judgeableNotes(p)) {
    const ts = list.map((n) => tickToMs(p, n.tick, bpm));
    out.set(
      key,
      list.map((n, i) => {
        const t = ts[i];
        const gapPrev = i > 0 ? t - ts[i - 1] : Infinity;
        const gapNext = i + 1 < ts.length ? ts[i + 1] - t : Infinity;
        const early = Math.min(pr.good, gapPrev * CLAMP_K);
        const late = Math.min(pr.good, gapNext * CLAMP_K);
        const perfectEarly = Math.min(pr.perfect, early * 0.5);
        const perfectLate = Math.min(pr.perfect, late * 0.5);
        const earlyGrace = Math.max(early * 2, GRACE_FLOOR);
        const lateGrace = Math.max(late * 2, GRACE_FLOOR);
        return {
          index: n.index,
          seq: i,
          tick: n.tick,
          part: n.part,
          value: n.value,
          tags: n.tags,
          accent: n.accent,
          t,
          gapPrev,
          gapNext,
          early,
          late,
          perfectEarly,
          perfectLate,
          earlyGrace,
          lateGrace,
          claimStart: t - Math.min(gapPrev * CLAMP_K, earlyGrace),
          claimEnd: t + Math.min(gapNext * CLAMP_K, lateGrace),
          absorbEnd: t + lateGrace,
          precise: early < pr.good || late < pr.good,
        };
      }),
    );
  }
  return out;
}

export type Grade = 'perfect' | 'good' | 'early-miss' | 'late-miss' | 'miss' | 'wrong-part';

/** 귀속된 입력의 오차(ms, 음수 = 빠름)로 등급을 낸다. */
export function gradeFor(w: NoteWindow, errMs: number): Grade {
  if (errMs < -w.early) return 'early-miss';
  if (errMs > w.late) return 'late-miss';
  if (errMs >= -w.perfectEarly && errMs <= w.perfectLate) return 'perfect';
  return 'good';
}
