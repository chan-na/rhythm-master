// 드럼 코스 1~13단계 큐레이션 패턴(5.4). 손으로 쓴 JSON(drum-01-01 등)과 번호가 겹치지 않게 둔다.
// 그리드 표기는 src/content/author.ts 머리말 참고. npm run content 로 JSON을 다시 쓴다.
import type { DrumPart } from '../../schema/types.ts';
import type { DrumDef, GridSpec } from '../author.ts';

/** 마디 하나를 n번 되풀이 */
const r = (bar: string, n = 2) => Array(n).fill(bar).join('|');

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

type Extra = Partial<Omit<DrumDef, 'grid'>>;
type Row = [num: number, title: string, grid: GridSpec, extra?: Extra];

const BASE = { timeSignature: '4/4', bars: 2, recommendedBpm: 70, tempos: [60, 70, 80, 90] };

function lv(level: number, rows: Row[], common: Extra = {}): DrumDef[] {
  return rows.map(([num, title, grid, extra]) => {
    const parts = Object.keys(grid.parts) as DrumPart[];
    return {
      id: `drum-${String(level).padStart(2, '0')}-${String(num).padStart(2, '0')}`,
      course: 'drum',
      level,
      title,
      ...BASE,
      layering: autoLayering(parts),
      ...common,
      ...extra,
      grid,
    };
  });
}

const E = 240; // 8분 그리드
const S = 120; // 16분 그리드
const TR = 160; // 셋잇단 8분 그리드

export const DRUM: DrumDef[] = [
  // 1. 파트 익히기·손발 맞추기
  ...lv(1, [
    [3, '킥만 4분음표', { step: E, parts: { kick: r('x-x-x-x-') } }],
    [4, '하이햇만 8분음표', { step: E, parts: { hihat: r('xxxxxxxx') }, sticking: r('RRRRRRRR') }],
    [5, '스네어 양손 번갈아', { step: E, parts: { snare: r('xxxxxxxx') }, sticking: r('RLRLRLRL') }],
    [6, '킥과 스네어 번갈아', { step: E, parts: { snare: r('--x---x-'), kick: r('x---x---') } }],
    [7, '하이햇 8분 + 킥 4분', { step: E, parts: { hihat: r('xxxxxxxx'), kick: r('x-x-x-x-') } }],
    [8, '하이햇과 스네어 번갈아', { step: E, parts: { hihat: r('x-x-x-x-'), snare: r('-x-x-x-x') }, sticking: r('RLRLRLRL') }],
  ]),
  // 2. 기본 비트(4분 하이햇 비트 → 8비트)
  ...lv(2, [
    [2, '4비트에서 8비트로', { step: E, parts: { hihat: 'x-x-x-x-|xxxxxxxx', snare: r('--x---x-'), kick: r('x---x---') } }],
    [4, '8비트 네 마디', { step: E, parts: { hihat: r('xxxxxxxx', 4), snare: r('--x---x-', 4), kick: r('x---x---', 4) } }, { bars: 4, recommendedBpm: 80, tempos: [70, 80, 90, 100, 110] }],
    [5, '8비트 빠르게', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 110, tempos: [100, 110, 120, 130] }],
    [6, '8비트 끝박 스네어 두 번', { step: E, parts: { hihat: r('xxxxxxxx'), snare: '--x---x-|--x---xx', kick: r('x---x---') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
  ]),
  // 3. 8비트 킥 변형
  ...lv(3, [
    [2, '1박 &에 킥', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('--x---x-'), kick: r('xx--x---') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [3, '3박에 킥 두 번', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('--x---x-'), kick: r('x---xx--') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [4, '4박 &에 킥', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('--x---x-'), kick: r('x---x--x') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [5, '쉼표 있는 하이햇', { step: E, parts: { hihat: r('xxx-xxx-'), snare: r('--x---x-'), kick: r('x--xx---') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [6, '킥 변형 네 마디', { step: E, parts: { hihat: r('xxxxxxxx', 4), snare: r('--x---x-', 4), kick: 'x---x---|xx--x---|x---xx--|x---x--x' } }, { bars: 4, recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
  ]),
  // 4. 필인과 크래시
  ...lv(4, [
    [1, '4박 스네어 16분 필인', {
      step: S,
      parts: { crash: '----------------|x---------------', hihat: 'x-x-x-x-x-x-----|--x-x-x-x-x-x-x-', snare: '----x-------xxxx|----x-------x---', kick: 'x-------x-------|x-------x-------' },
    }],
    [2, '4박 탐 필인', {
      step: S,
      parts: { crash: '----------------|x---------------', hihat: 'x-x-x-x-x-x-----|--x-x-x-x-x-x-x-', snare: '----x-------xx--|----x-------x---', 'tom-high': '--------------x-|----------------', 'tom-floor': '---------------x|----------------', kick: 'x-------x-------|x-------x-------' },
    }],
    [3, '3·4박 8분 스네어 필인', {
      step: E,
      parts: { crash: '--------|x-------', hihat: 'xxxx----|-xxxxxxx', snare: '--x-xxxx|--x---x-', kick: 'x---x---|x---x---' },
    }],
    [4, '3·4박 16분 탐 필인', {
      step: S,
      parts: {
        crash: '----------------|x---------------',
        hihat: 'x-x-x-x---------|--x-x-x-x-x-x-x-',
        snare: '----x---xxxx----|----x-------x---',
        'tom-high': '------------xx--|----------------',
        'tom-mid': '--------------xx|----------------',
        kick: 'x-------x-------|x-------x-------',
      },
    }, { recommendedBpm: 60, tempos: [50, 60, 70, 80] }],
    [5, '크래시로 여는 8비트', { step: E, parts: { crash: r('x-------'), hihat: r('-xxxxxxx'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 80 }],
    [6, '세 마디 비트 + 필인', {
      step: S,
      parts: {
        hihat: r('x-x-x-x-x-x-x-x-', 3) + '|x-x-x-x---------',
        snare: r('----x-------x---', 3) + '|----x---xxxxxxxx',
        kick: r('x-------x-------', 4),
      },
    }, { bars: 4 }],
  ]),
  // 5. 16비트
  ...lv(5, [
    [2, '한 손 16분 하이햇', { step: S, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('----x-------x---'), kick: r('x-------x-------') }, sticking: r('RRRRRRRRRRRRRRRR') }, { recommendedBpm: 60, tempos: [50, 60, 70] }],
    [3, '16비트 킥 2박 &', { step: S, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('----x-------x---'), kick: r('x-----x-x-------') }, sticking: r('RLRLRLRLRLRLRLRL') }],
    [4, '16비트 킥 16분 당김', { step: S, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('----x-------x---'), kick: r('x--x--x---x-----') }, sticking: r('RLRLRLRLRLRLRLRL') }, { recommendedBpm: 60, tempos: [50, 60, 70, 80] }],
    [5, '16비트 정박 악센트', { step: S, parts: { hihat: r('XxxxXxxxXxxxXxxx'), snare: r('----x-------x---'), kick: r('x-------x-x-----') }, sticking: r('RLRLRLRLRLRLRLRL') }],
    [6, '16비트 네 마디', { step: S, parts: { hihat: r('xxxxxxxxxxxxxxxx', 4), snare: r('----x-------x---', 4), kick: 'x-------x-------|x-x-----x-------|x-------x-x-----|x--x--x---x-----' }, sticking: r('RLRLRLRLRLRLRLRL', 4) }, { bars: 4 }],
  ]),
  // 6. 오픈 하이햇과 디스코
  ...lv(6, [
    [1, '4박 &에 오픈 하이햇', { step: E, parts: { hihat: r('xxxxxxxo'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 80 }],
    [2, '2박·4박 &에 오픈', { step: E, parts: { hihat: r('xxxoxxxo'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 80 }],
    [3, '디스코: 4분 킥 + & 오픈', { step: E, parts: { hihat: r('xoxoxoxo'), snare: r('--x---x-'), kick: r('x-x-x-x-') } }, { recommendedBpm: 100, tempos: [90, 100, 110, 120] }],
    [4, '디스코 + 하이햇 페달', { step: E, parts: { hihat: r('-o-o-o-o'), snare: r('--x---x-'), kick: r('x-x-x-x-'), 'hihat-foot': r('x-x-x-x-') } }, { recommendedBpm: 90, tempos: [80, 90, 100, 110] }],
    [5, '1박·4박 &에 오픈', { step: E, parts: { hihat: 'xoxxxxxo|xxxxxxxo', snare: r('--x---x-'), kick: r('x---xx--') } }, { recommendedBpm: 80 }],
    [6, '포온더플로어 네 마디', { step: S, parts: { hihat: r('x-o-x-o-x-o-x-o-', 4), snare: r('----x-------x---', 4), kick: r('x---x---x---x---', 4) } }, { bars: 4, recommendedBpm: 110, tempos: [100, 110, 120, 125] }],
  ]),
  // 7. 셔플과 12/8 슬로우 록
  ...lv(7, [
    [1, '셔플 하이햇', { step: TR, parts: { hihat: r('x-xx-xx-xx-x'), snare: r('---x-----x--'), kick: r('x-----x-----') } }],
    [2, '셔플 킥 변형', { step: TR, parts: { hihat: r('x-xx-xx-xx-x'), snare: r('---x-----x--'), kick: r('x-----x-x---') } }],
    [3, '셋잇단 하이햇', { step: TR, parts: { hihat: r('xxxxxxxxxxxx'), snare: r('---x-----x--'), kick: r('x-----x-----') } }, { recommendedBpm: 60, tempos: [50, 60, 70, 80] }],
    [4, '12/8 슬로우 록', { step: E, parts: { hihat: r('xxxxxxxxxxxx'), snare: r('---x-----x--'), kick: r('x-----x-----') } }, { timeSignature: '12/8', beatUnit: 'dotted-quarter', recommendedBpm: 50, tempos: [40, 50, 60] }],
    [5, '12/8 킥 변형', { step: E, parts: { hihat: r('xxxxxxxxxxxx'), snare: r('---x-----x--'), kick: r('x----xx-----') } }, { timeSignature: '12/8', beatUnit: 'dotted-quarter', recommendedBpm: 50, tempos: [40, 50, 60] }],
    [6, '스윙 느낌으로 친 셔플', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('--x---x-'), kick: r('x---x---') } }, { feel: { type: 'swing', swingRatio: 2 / 3, swingUnit: '8th' } }],
  ]),
  // 8. 하프타임
  ...lv(8, [
    [1, '하프타임 기본', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('----x---'), kick: r('x-------') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [2, '하프타임 킥 변형', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('----x---'), kick: r('x--x---x') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [3, '하프타임 16분 하이햇', { step: S, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('--------x-------'), kick: r('x-----x-------x-') }, sticking: r('RLRLRLRLRLRLRLRL') }, { recommendedBpm: 70 }],
    [4, '8비트에서 하프타임으로', { step: E, parts: { hihat: r('xxxxxxxx'), snare: '--x---x-|----x---', kick: 'x---x---|x-------' } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [5, '하프타임 네 마디', { step: E, parts: { hihat: r('xxxxxxxx', 4), snare: r('----x---', 4), kick: 'x-------|x--x----|x-------|x--x---x' } }, { bars: 4, recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
  ]),
  // 9. 2비트(쿵짝)와 3/4 왈츠
  ...lv(9, [
    [1, '2비트 쿵짝', { step: E, parts: { hihat: r('--x-', 4), snare: r('--x-', 4), kick: r('x---', 4) } }, { timeSignature: '2/4', bars: 4, recommendedBpm: 100, tempos: [80, 100, 120] }],
    [2, '2비트 8분 하이햇', { step: E, parts: { hihat: r('xxxx', 4), snare: r('--x-', 4), kick: r('x---', 4) } }, { timeSignature: '2/4', bars: 4, recommendedBpm: 100, tempos: [80, 100, 120] }],
    [3, '4/4 쿵짝(뒷박 하이햇)', { step: E, parts: { hihat: r('-x-x-x-x'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 100, tempos: [80, 100, 120] }],
    [4, '왈츠', { step: E, parts: { hihat: r('--x-x-', 4), snare: r('--x-x-', 4), kick: r('x-----', 4) } }, { timeSignature: '3/4', bars: 4, recommendedBpm: 90, tempos: [70, 90, 110] }],
    [5, '왈츠 8분 하이햇', { step: E, parts: { hihat: r('xxxxxx', 4), snare: r('----x-', 4), kick: r('x-----', 4) } }, { timeSignature: '3/4', bars: 4, recommendedBpm: 90, tempos: [70, 90, 110] }],
    [6, '3/4 록 킥 변형', { step: E, parts: { hihat: r('xxxxxx', 4), snare: r('--x---', 4), kick: r('x---x-', 4) } }, { timeSignature: '3/4', bars: 4, recommendedBpm: 90, tempos: [70, 90, 110] }],
  ]),
  // 10. 고스트 노트와 악센트(펑크)
  ...lv(10, [
    [1, '하이햇 정박 악센트', { step: E, parts: { hihat: r('XxXxXxXx'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 80 }],
    [2, '하이햇 뒷박 악센트', { step: E, parts: { hihat: r('xXxXxXxX'), snare: r('--x---x-'), kick: r('x---x---') } }, { recommendedBpm: 80 }],
    [3, '스네어 고스트 하나', { step: S, parts: { hihat: r('x-x-x-x-x-x-x-x-'), snare: r('----X------gX---'), kick: r('x-------x-------') } }, { recommendedBpm: 70 }],
    [4, '펑크 고스트 노트', { step: S, parts: { hihat: r('x-x-x-x-x-x-x-x-'), snare: r('----X--g-g--X--g'), kick: r('x-x-----x-x-----') } }, { recommendedBpm: 70 }],
    [5, '고스트 네 마디', { step: S, parts: { hihat: r('x-x-x-x-x-x-x-x-', 4), snare: r('----X--g-g--X---', 3) + '|----X--g-g--X-gg', kick: r('x-----x-x-x-----', 4) } }, { bars: 4, recommendedBpm: 70 }],
  ]),
  // 11. 보사노바와 삼바
  ...lv(11, [
    [1, '보사노바 라이드 + 킥', { step: E, parts: { ride: r('xxxxxxxx'), kick: r('x--xx--x'), 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 70 }],
    [2, '보사노바 크로스스틱', { step: E, parts: { snare: 'c--c--c-|--c--c--', kick: r('x--xx--x') } }, { recommendedBpm: 70 }],
    [3, '보사노바 전부', { step: E, parts: { ride: r('xxxxxxxx'), snare: 'c--c--c-|--c--c--', kick: r('x--xx--x'), 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 70 }],
    [4, '삼바 킥', { step: S, parts: { hihat: r('x-x-x-x-x-x-x-x-'), kick: r('x--xx--xx--xx--x') } }, { recommendedBpm: 60, tempos: [50, 60, 70, 80] }],
    [5, '삼바 전부', { step: S, parts: { hihat: r('x-x-x-x-x-x-x-x-'), snare: r('c--c--c---c--c--'), kick: r('x--xx--xx--xx--x'), 'hihat-foot': r('----x-------x---') } }, { recommendedBpm: 60, tempos: [50, 60, 70, 80] }],
  ]),
  // 12. 재즈 4비트
  ...lv(12, [
    [1, '라이드 레가토', { step: E, parts: { ride: r('x-xxx-xx'), 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 100, tempos: [80, 100, 120, 140] }],
    [2, '라이드 + 킥 피더링', { step: E, parts: { ride: r('x-xxx-xx'), kick: r('g-g-g-g-'), 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 100, tempos: [80, 100, 120, 140] }],
    [3, '스네어 콤핑', { step: E, parts: { ride: r('x-xxx-xx'), snare: '-------x|---x----', 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 100, tempos: [80, 100, 120, 140] }],
    [4, '라이드 4분 + 하이햇 페달', { step: E, parts: { ride: r('x-x-x-x-'), 'hihat-foot': r('--x---x-') } }, { recommendedBpm: 120, tempos: [100, 120, 140, 160] }],
    [5, '재즈 4비트 네 마디', { step: E, parts: { ride: r('x-xxx-xx', 4), snare: '--------|-------x|--------|---x--x-', kick: r('g-g-g-g-', 4), 'hihat-foot': r('--x---x-', 4) } }, { bars: 4, recommendedBpm: 100, tempos: [80, 100, 120, 140] }],
  ], { feel: { type: 'swing', swingRatio: 2 / 3, swingUnit: '8th' } }),
  // 13. 장르 심화
  ...lv(13, [
    [1, '레게 원드롭', { step: E, parts: { hihat: r('xxxxxxxx'), snare: r('----c---'), kick: r('----x---') } }, { recommendedBpm: 70, groove: 'reggae-one-drop' }],
    [2, '하프타임 셔플', { step: TR, parts: { hihat: r('x-xx-xx-xx-x'), snare: r('-g--g-x-g--g'), kick: r('x-------x---') } }, { recommendedBpm: 70, tempos: [60, 70, 80] }],
    [3, '세컨드라인', { step: S, parts: { snare: r('X--g--X-g-X-X-g-'), kick: r('x-----x-x---x---') } }, { recommendedBpm: 80, tempos: [70, 80, 90, 100] }],
    [4, '아프로비트', { step: S, parts: { hihat: r('x-xxx-xxx-xxx-xx'), snare: r('----x--g--g-x---'), kick: r('x------x--x-----') } }, { recommendedBpm: 90, tempos: [80, 90, 100, 110] }],
    [5, '6/8 아프로쿠반', { step: E, parts: { ride: 'b-b-bb|-b-b-b', kick: r('x--x--'), 'hihat-foot': r('-x--x-') } }, { timeSignature: '6/8', beatUnit: 'dotted-quarter', recommendedBpm: 60, tempos: [50, 60, 70] }],
    [6, '7/8 변박(2+2+3)', { step: E, parts: { hihat: r('xxxxxxx'), snare: r('--x--x-'), kick: r('x---x--') } }, { timeSignature: '7/8', beatUnit: 'eighth', beatGroups: [2, 2, 3], recommendedBpm: 180, tempos: [140, 160, 180, 200] }],
  ]),
];
