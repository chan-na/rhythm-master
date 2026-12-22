// I12(b) 허용 시작 위치 표(6.3). 음형 사전의 배치 계층에 해당하는 데이터다.
// 위치는 마디 머리 기준 tick(ppq = 480). 표는 콘텐츠 정책으로 넓힐 수 있다(10장 튜닝).
//
// 규칙의 형태:
//   - at: 허용 시작 위치 목록
//   - grid: 이 간격의 배수 위치면 허용(정박·엇8분 = 240)
//   - groupOffsets: 그룹(점4분 720) 안에서 허용되는 위치(6/8·12/8의 4분음표)

export interface PlacementRule {
  at?: number[];
  grid?: number;
  group?: number;
  groupOffsets?: number[];
}

export type PlacementTable = Record<string, Record<string, PlacementRule>>;

const EIGHTH_GRID: PlacementRule = { grid: 240 };
const COMPOUND_QUARTER: PlacementRule = { group: 720, groupOffsets: [0, 240] };
const COMPOUND_DOTTED_QUARTER: PlacementRule = { group: 720, groupOffsets: [0] };

export const PLACEMENT: PlacementTable = {
  '4/4': {
    whole: { at: [0] },
    'dotted-half': { at: [0] },
    half: { at: [0, 480, 960] },
    'dotted-quarter': EIGHTH_GRID,
    quarter: EIGHTH_GRID,
  },
  '3/4': {
    half: { at: [0, 480] },
    'dotted-half': { at: [0] },
    quarter: EIGHTH_GRID,
    'dotted-quarter': EIGHTH_GRID,
  },
  '2/4': {
    half: { at: [0] },
    quarter: EIGHTH_GRID,
    'dotted-quarter': EIGHTH_GRID,
  },
  '6/8': {
    'dotted-half': { at: [0] },
    'dotted-quarter': COMPOUND_DOTTED_QUARTER,
    quarter: COMPOUND_QUARTER,
  },
  '12/8': {
    'dotted-whole': { at: [0] },
    'dotted-half': { at: [0, 1440] },
    'dotted-quarter': COMPOUND_DOTTED_QUARTER,
    quarter: COMPOUND_QUARTER,
  },
};

export function ruleAllows(rule: PlacementRule, pos: number): boolean {
  if (rule.at && rule.at.includes(pos)) return true;
  if (rule.grid && pos % rule.grid === 0) return true;
  if (rule.group && rule.groupOffsets && rule.groupOffsets.includes(pos % rule.group)) return true;
  return false;
}
