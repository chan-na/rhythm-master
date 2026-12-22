// 리듬 연습(장르 그루브) 12계열 큐레이션 패턴(부속 커리큘럼, 구현 순서 11).
// 사용자는 한 성부(리듬 표기)를 치고, 앱은 그 장르의 타임라인을 기준 성부(referenceLayer, 채점 안 함)로 깐다.
// 계열 순서(단계)는 부속 문서의 티어 순서: 입문 G·F·A → 중급 B·I·C·D → 상급 E·H·J·K·L.
import type { GrooveDef } from '../author.ts';

const r = (bar: string, n = 2) => Array(n).fill(bar).join('|');
const SWING = { type: 'swing' as const, swingRatio: 2 / 3, swingUnit: '8th' as const };
const B = { timeSignature: '4/4', bars: 2 };

function g(level: number, n: number, def: Omit<GrooveDef, 'id' | 'course' | 'level'>): GrooveDef {
  return { id: `groove-${String(level).padStart(2, '0')}-${String(n).padStart(2, '0')}`, course: 'groove', level, ...def };
}

export const GROOVE: GrooveDef[] = [
  // 1 · G 록/팝/댄스
  g(1, 1, { ...B, title: '백비트(2·4박)', genre: 'G', groove: 'backbeat', recommendedBpm: 90, tempos: [70, 80, 90, 100, 110], rhythm: 'r4 4> r4 4> | r4 4> r4 4>', reference: { step: 240, parts: { hihat: r('xxxxxxxx'), kick: r('x---x---') } } }),
  g(1, 2, { ...B, title: '포온더플로어', genre: 'G', groove: 'four-on-the-floor', recommendedBpm: 110, tempos: [90, 100, 110, 120, 124], rhythm: '4 4 4 4 | 4 4 4 4', reference: { step: 240, parts: { hihat: r('-o-o-o-o'), snare: r('--x---x-') } } }),
  g(1, 3, { ...B, title: '붐뱁 백비트', genre: 'G', groove: 'boom-bap', recommendedBpm: 85, tempos: [75, 85, 95], rhythm: 'r4 4> r4 4> | r4 4> r4 r8 8>', reference: { step: 120, parts: { hihat: r('x-x-x-x-x-x-x-x-'), kick: r('x-----x-x-----x-') } } }),
  // 2 · F 레게
  g(2, 1, { ...B, title: '원드롭(1박을 비우고 3박에)', genre: 'F', groove: 'one-drop', recommendedBpm: 70, tempos: [60, 70, 80], rhythm: 'r2 4> r4 | r2 4> r4', reference: { step: 240, parts: { hihat: r('-x-x-x-x') } } }),
  g(2, 2, { ...B, title: '스테퍼스(매 박 킥)', genre: 'F', groove: 'steppers', recommendedBpm: 75, tempos: [65, 75, 85], rhythm: '4 4 4 4 | 4 4 4 4', reference: { step: 240, parts: { hihat: r('-x-x-x-x'), snare: r('----c---') } } }),
  // 3 · A 아프로-쿠반(클라베)
  g(3, 1, { ...B, title: '손 클라베 3-2', genre: 'A', groove: 'son-clave-3-2', recommendedBpm: 90, tempos: [70, 80, 90, 100], rhythm: '4. 4. 4 | r2 4 4', reference: { step: 240, parts: { hihat: r('xxxxxxxx'), kick: r('---x---x') } } }),
  g(3, 2, { ...B, title: '손 클라베 2-3', genre: 'A', groove: 'son-clave-2-3', recommendedBpm: 90, tempos: [70, 80, 90, 100], rhythm: 'r2 4 4 | 4. 4. 4', reference: { step: 240, parts: { hihat: r('xxxxxxxx'), kick: r('---x---x') } } }),
  g(3, 3, { ...B, title: '룸바 클라베 3-2', genre: 'A', groove: 'rumba-clave-3-2', recommendedBpm: 90, tempos: [70, 80, 90, 100], rhythm: '4. 4. r8 8 | r2 4 4', reference: { step: 240, parts: { hihat: r('xxxxxxxx'), kick: r('---x---x') } } }),
  // 4 · B 브라질
  g(4, 1, { ...B, title: '보사노바(둘째 마디로 넘어가는 당김음)', genre: 'B', groove: 'bossa-nova', recommendedBpm: 70, tempos: [60, 70, 80], rhythm: '4. 4. 4 | r4 4. 4.', reference: { step: 240, parts: { ride: r('xxxxxxxx'), kick: r('x--xx--x'), 'hihat-foot': r('--x---x-') } } }),
  g(4, 2, { ...B, title: '삼바 수르두(2박에 무게)', genre: 'B', groove: 'samba-surdo', recommendedBpm: 70, tempos: [60, 70, 80, 90], rhythm: '4g 4> 4g 4> | 4g 4> 4g 4>', reference: { step: 120, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('x--x--x---x--x--') } } }),
  // 5 · I 라틴 어반
  g(5, 1, { ...B, title: '뎀보우', genre: 'I', groove: 'dembow', recommendedBpm: 90, tempos: [80, 90, 100], rhythm: 'r8. 16 r8 8 r8. 16 r8 8 | r8. 16 r8 8 r8. 16 r8 8', reference: { step: 240, parts: { hihat: r('xxxxxxxx'), kick: r('x-x-x-x-') } } }),
  g(5, 2, { ...B, title: '쿰비아 야마도르(뒷박)', genre: 'I', groove: 'cumbia', recommendedBpm: 90, tempos: [80, 90, 100], rhythm: 'r8 8 r8 8 r8 8 r8 8 | r8 8 r8 8 r8 8 r8 8', reference: { step: 120, parts: { hihat: r('x-xxx-xxx-xxx-xx'), kick: r('x-------x-------') } } }),
  // 6 · C 재즈/스윙 (스윙은 BPM 100 이하에서 시작, 부속 문서 4장)
  g(6, 1, { ...B, title: '스윙 8분', genre: 'C', groove: 'swing', feel: SWING, recommendedBpm: 80, tempos: [60, 70, 80, 90, 100], rhythm: '8 8 8 8 8 8 8 8 | 8 8 8 8 2', reference: { step: 240, parts: { ride: r('x-xxx-xx'), 'hihat-foot': r('--x---x-') } } }),
  g(6, 2, { ...B, title: '스윙 뒷 8분', genre: 'C', groove: 'swing', feel: SWING, recommendedBpm: 80, tempos: [60, 70, 80, 90, 100], rhythm: 'r8 8 r8 8 4 r8 8 | r8 8 4 r8 8 4', reference: { step: 240, parts: { ride: r('x-xxx-xx'), 'hihat-foot': r('--x---x-') } } }),
  // 7 · D 블루스 셔플
  g(7, 1, { ...B, title: '블루스 셔플(셋잇단 가운데 쉼)', genre: 'D', groove: 'shuffle', recommendedBpm: 70, tempos: [60, 70, 80, 90], rhythm: '[8 r8 8] [8 r8 8] [8 r8 8] [8 r8 8] | [8 r8 8] [8 r8 8] [8 r8 8] [8 r8 8]', reference: { step: 240, parts: { snare: r('--x---x-'), kick: r('x---x---') } } }),
  g(7, 2, { timeSignature: '4/4', bars: 4, title: '셔플 네 마디(끝에 쉬기)', genre: 'D', groove: 'shuffle', recommendedBpm: 70, tempos: [60, 70, 80, 90], rhythm: '[8 r8 8] [8 r8 8] [8 r8 8] [8 r8 8] | [8 r8 8] [8 r8 8] [8 r8 8] [8 r8 8] | [8 r8 8] [8 r8 8] [8 r8 8] [8 r8 8] | [8 r8 8] [8 r8 8] 4 r4', reference: { step: 240, parts: { snare: r('--x---x-', 4), kick: r('x---x---', 4) } } }),
  // 8 · E 펑크(The One)
  g(8, 1, { ...B, title: 'The One(1박 강세 + 16분 당김)', genre: 'E', groove: 'funk-the-one', recommendedBpm: 85, tempos: [70, 80, 90, 100], rhythm: '4> r8 16 16 r16 16 8 r8. 16 | 4> r8 16 16 r16 16 8 r4', reference: { step: 120, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('----x-------x---') } } }),
  g(8, 2, { ...B, title: '펑크 16분 당김', genre: 'E', groove: 'funk', recommendedBpm: 85, tempos: [70, 80, 90, 100], rhythm: '8> 16 16 r8 8 16 8 16 r4 | 8> 16 16 r8 8 16 8 16 r8 8', reference: { step: 120, parts: { hihat: r('xxxxxxxxxxxxxxxx'), snare: r('----x-------x---') } } }),
  // 9 · H 아프리카(벨 패턴·폴리리듬)
  g(9, 1, { timeSignature: '12/8', beatUnit: 'dotted-quarter', bars: 2, title: '벨 패턴 위에서 박 유지하기', genre: 'H', groove: 'bell-12-8', recommendedBpm: 60, tempos: [50, 60, 70], rhythm: '4. 4. 4. 4. | 4. 4. 4. 4.', reference: { step: 240, parts: { ride: r('b-b-bb-b-b-b') } } }),
  g(9, 2, { timeSignature: '12/8', beatUnit: 'dotted-quarter', bars: 2, title: '벨 패턴 치기', genre: 'H', groove: 'bell-12-8', recommendedBpm: 55, tempos: [45, 55, 65], rhythm: '4 8~ 8 8 8~ 8 4 4 8 | 4 8~ 8 8 8~ 8 4 4 8', reference: { step: 240, parts: { kick: r('x--x--x--x--') } } }),
  // 10 · J 뉴올리언스(세컨드라인)
  g(10, 1, { ...B, title: '세컨드라인 스네어', genre: 'J', groove: 'second-line', recommendedBpm: 85, tempos: [70, 80, 90, 100], rhythm: '8.> 16g r8 8> 8g 8> 8> 8g | 8.> 16g r8 8> 8g 8> 8> 8g', reference: { step: 240, parts: { kick: r('x-x-x-x-') } } }),
  // 11 · K 플라멩코(콤파스 12박)
  g(11, 1, { timeSignature: '12/8', beatUnit: 'eighth', beatGroups: [3, 2, 2, 2, 3], bars: 2, title: '불레리아 콤파스(3·6·8·10·12박 강세)', genre: 'K', groove: 'buleria', recommendedBpm: 150, tempos: [120, 150, 180, 210], rhythm: '8 8 8> 8 8 8> 8 8> 8 8> 8 8> | 8 8 8> 8 8 8> 8 8> 8 8> 8 8>', reference: { step: 240, parts: { snare: r('--c--c-c-c-c') } } }),
  g(11, 2, { timeSignature: '12/8', beatUnit: 'eighth', beatGroups: [3, 2, 2, 2, 3], bars: 2, title: '콤파스 강세만 치기', genre: 'K', groove: 'buleria', recommendedBpm: 150, tempos: [120, 150, 180, 210], rhythm: 'r8 r8 8> r8 r8 8> r8 8> r8 8> r8 8> | r8 r8 8> r8 r8 8> r8 8> r8 8> r8 8>', reference: { step: 240, parts: { hihat: r('xxxxxxxxxxxx') } } }),
  // 12 · L 변박/애디티브
  g(12, 1, { timeSignature: '7/8', beatUnit: 'eighth', beatGroups: [2, 2, 3], bars: 2, title: '7/8 (2+2+3)', genre: 'L', groove: 'aksak-7', recommendedBpm: 180, tempos: [140, 160, 180, 200], rhythm: '8> 8 8> 8 8> 8 8 | 8> 8 8> 8 8> 8 8', reference: { step: 240, parts: { kick: r('x-x-x--') } } }),
  g(12, 2, { timeSignature: '9/8', beatUnit: 'eighth', beatGroups: [2, 2, 2, 3], bars: 2, title: '9/8 (2+2+2+3)', genre: 'L', groove: 'aksak-9', recommendedBpm: 180, tempos: [140, 160, 180, 200], rhythm: '8> 8 8> 8 8> 8 8> 8 8 | 8> 8 8> 8 8> 8 8> 8 8', reference: { step: 240, parts: { kick: r('x-x-x-x--') } } }),
  g(12, 3, { timeSignature: '5/4', bars: 2, title: '5/4 (3+2)', genre: 'L', groove: 'five-four', recommendedBpm: 100, tempos: [80, 100, 120], rhythm: '4> 4 4 4> 4 | 4> 4 4 4> 4', reference: { step: 240, parts: { ride: r('xxxxxxxxxx') } } }),
];
