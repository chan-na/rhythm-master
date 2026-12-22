// 트랙별 단계 안내(5.2, 5.4). 홈 화면이 단계별로 패턴을 묶어 보여 줄 때 쓴다.
import type { Course } from '../schema/types.ts';

export interface Stage {
  level: number;
  title: string;
  /** 한 줄 설명 */
  about: string;
  /** 먼저 해 보면 좋은 박자 연습 단계(안내일 뿐 잠그지 않는다, 5.4) */
  meterPrereq?: number[];
  /** 리듬 연습: 계열 기호(부속 문서 A~L)와 티어 */
  family?: string;
  tier?: '입문' | '중급' | '상급';
  /** 리듬 연습: 역사 카드(부속 문서 요약) */
  history?: string;
  /** 리듬 연습 감상: 대표곡. videoId·embeddable은 임베드를 실측한 곡에만 둔다(6.4) */
  listening?: ListeningItem[];
}

export interface ListeningItem {
  title: string;
  artist: string;
  videoId?: string;
  start?: number;
  end?: number;
  embeddable?: boolean;
}

export const METER_STAGES: Stage[] = [
  { level: 1, title: '4분음표', about: '한 박에 한 번. 2분·온음표는 길게 세기만 해요.' },
  { level: 2, title: '8분음표', about: '한 박을 둘로 나눠요.' },
  { level: 3, title: '4분 + 8분', about: '두 음가를 섞어 읽어요.' },
  { level: 4, title: '쉼표', about: '쉬는 곳에서 치지 않는 것도 실력이에요.' },
  { level: 5, title: '점음표', about: '점은 길이를 1.5배로 늘려요.' },
  { level: 6, title: '이음줄', about: '소리는 하나, 길이는 둘. 이어진 뒤쪽은 치지 않아요.' },
  { level: 7, title: '셋잇단음표', about: '한 박을 셋으로 고르게 나눠요.' },
  { level: 8, title: '16분음표', about: '한 박을 넷으로 나눠요.' },
  { level: 9, title: '당김음', about: '박 사이에서 치고 다음 박을 넘겨요.' },
  { level: 10, title: '여린내기', about: '첫 마디가 박 중간에서 시작해요.' },
  { level: 11, title: '3/4', about: '한 마디가 세 박이에요.' },
  { level: 12, title: '6/8', about: '8분 여섯 개가 아니라 점4분 두 박으로 세요.' },
];

export const DRUM_STAGES: Stage[] = [
  { level: 1, title: '파트 익히기·손발 맞추기', about: '킥·스네어·하이햇 자리와 동시에 치기를 익혀요.', meterPrereq: [1, 2, 3] },
  { level: 2, title: '기본 비트(4비트 → 8비트)', about: '록·팝·가요 대부분의 뼈대예요.', meterPrereq: [1, 2, 3] },
  { level: 3, title: '8비트 킥 변형', about: '손은 그대로 두고 발만 바꿔요.', meterPrereq: [4, 9] },
  { level: 4, title: '필인과 크래시', about: '마디 끝 필인, 다음 마디 첫 박 크래시.', meterPrereq: [8] },
  { level: 5, title: '16비트', about: '한 손 16분, 그다음 양손 교대.', meterPrereq: [8] },
  { level: 6, title: '오픈 하이햇과 디스코', about: '하이햇을 열고 닫고, 4분 킥 위에 얹어요.', meterPrereq: [4] },
  { level: 7, title: '셔플과 12/8', about: '셋잇단 위에서 치는 그루브. 스윙 느낌이 처음 나와요.', meterPrereq: [7, 12] },
  { level: 8, title: '하프타임', about: '스네어를 3박에 한 번만. 같은 템포, 느낌은 반으로.', meterPrereq: [3, 8] },
  { level: 9, title: '2비트와 3/4 왈츠', about: '쿵짝, 그리고 세 박짜리 마디.', meterPrereq: [11] },
  { level: 10, title: '고스트 노트와 악센트', about: '여리게, 세게. 강약 채점은 MIDI 패드에서만 해요.', meterPrereq: [8, 9] },
  { level: 11, title: '보사노바와 삼바', about: '크로스스틱·라이드·하이햇 페달이 나와요.', meterPrereq: [9] },
  { level: 12, title: '재즈 4비트', about: '라이드 레가토와 하이햇 페달 2·4박, 스윙 느낌.', meterPrereq: [7, 12] },
  { level: 13, title: '장르 심화', about: '레게·셔플·세컨드라인·아프로비트·6/8·변박 중 골라서.', meterPrereq: [12] },
];

/**
 * 리듬 연습 12계열(부속 커리큘럼). 단계 = 티어 순서(입문 G·F·A → 중급 B·I·C·D → 상급 E·H·J·K·L).
 * 감상 곡은 아직 KR 임베드를 실측하지 않아 videoId 없이 두고, 화면은 자체 시범 + 유튜브 검색 링크로 대체한다.
 */
export const GROOVE_STAGES: Stage[] = [
  {
    level: 1, family: 'G', tier: '입문', title: '록·팝·댄스(백비트·포온더플로어)', meterPrereq: [3, 4],
    about: '강세의 자리가 그루브를 정해요. 2·4박 스네어, 매 박 킥.',
    history: '백비트는 블루스·재즈·R&B에서 와서 1940년대 말 R&B 히트곡으로 로큰롤과 팝의 표준이 됐어요. 포온더플로어는 1970년대 디스코에서 드러머 얼 영이 정착시켜 하우스·EDM으로 이어졌어요.',
    listening: [{ title: 'The Love I Lost', artist: 'Harold Melvin & the Blue Notes' }, { title: 'Good Rockin\' Tonight', artist: 'Wynonie Harris' }],
  },
  {
    level: 2, family: 'F', tier: '입문', title: '레게(원드롭)', meterPrereq: [4],
    about: '당연히 있을 1박을 비우고 3박에 놓아요. 1박을 치면 감점이에요.',
    history: '원드롭은 밥 말리 앤 더 웨일러스의 드러머 칼턴 배럿이 널리 알렸어요(누가 처음 만들었는지는 이견이 있어요). 1박을 비우는 여백이 레게의 느긋한 흔들림을 만들어요.',
    listening: [{ title: 'One Drop', artist: 'Bob Marley & The Wailers' }, { title: 'Three Little Birds', artist: 'Bob Marley & The Wailers' }],
  },
  {
    level: 3, family: 'A', tier: '입문', title: '아프로-쿠반(클라베)', meterPrereq: [5, 9],
    about: '두 마디에 다섯 번. 한 마디에 셋, 다른 마디에 둘.',
    history: '클라베는 사하라 이남 아프리카의 드럼 전통에서 카리브·쿠바로 건너온 타임라인이에요. 손 쿠바노, 맘보, 차차차, 살사가 모두 이 위에 서 있어요. 3-2·2-3이라는 말은 1940년대 뉴욕의 마리오 바우사가 정리했어요.',
    listening: [{ title: 'Chan Chan', artist: 'Buena Vista Social Club' }, { title: 'Oye Como Va', artist: 'Tito Puente' }],
  },
  {
    level: 4, family: 'B', tier: '중급', title: '브라질(보사노바·삼바)', meterPrereq: [9],
    about: '둘째 마디로 넘어가는 당김음, 2박에 무게가 실리는 수르두.',
    history: '보사노바는 1950년대 후반 리우에서 조빙과 주앙 지우베르투가 삼바를 실내악처럼 줄여 만들었어요. 삼바는 바이아의 아프리카계 타악에서 싹터 20세기 초 리우에서 지금 모습이 됐어요.',
    listening: [{ title: 'The Girl from Ipanema', artist: 'Stan Getz & João Gilberto' }, { title: 'Chega de Saudade', artist: 'João Gilberto' }],
  },
  {
    level: 5, family: 'I', tier: '중급', title: '라틴 어반(뎀보우·쿰비아)', meterPrereq: [8],
    about: '킥은 박에, 스네어는 박 사이에 튀어요.',
    history: '뎀보우는 1980년대 말 자메이카 스틸리 앤 클레비의 리딤에서 나와 레게톤의 심장이 됐어요. 쿰비아는 콜롬비아 카리브 연안에서 원주민·아프리카·스페인 문화가 만나 생겼어요.',
    listening: [{ title: 'Dem Bow', artist: 'Shabba Ranks' }, { title: 'La Pollera Colorá', artist: 'Wilson Choperena' }],
  },
  {
    level: 6, family: 'C', tier: '중급', title: '재즈·스윙', meterPrereq: [7],
    about: '같은 8분음표를 앞은 길게, 뒤는 짧게(약 2:1). 악보는 그대로, 소리만 흔들려요.',
    history: '스윙이라는 말은 1930년대 재즈 연주자들이 만들었어요. 엘링턴, 카운트 베이시, 베니 굿맨의 빅밴드가 이 느낌을 춤 열풍으로 만들었어요.',
    listening: [{ title: 'Take the "A" Train', artist: 'Duke Ellington' }, { title: 'One O\'Clock Jump', artist: 'Count Basie' }],
  },
  {
    level: 7, family: 'D', tier: '중급', title: '블루스 셔플', meterPrereq: [7],
    about: '셋잇단의 가운데를 쉬어요. 스윙보다 더 딱딱하게 고정된 흔들림.',
    history: '블루스는 20세기 초 흑인 노동요와 영가에서 나왔고, W. C. 핸디가 처음 악보로 정리했어요. 12마디 블루스는 재즈·R&B·로큰롤의 공통 뼈대가 됐어요.',
    listening: [{ title: 'Pride and Joy', artist: 'Stevie Ray Vaughan' }, { title: 'The Thrill Is Gone', artist: 'B.B. King' }],
  },
  {
    level: 8, family: 'E', tier: '상급', title: '펑크(The One)', meterPrereq: [8, 9],
    about: '1박을 세게, 나머지는 16분으로 당겨 채워요. 강약 채점은 MIDI에서만 해요.',
    history: '펑크는 1960년대 중반 제임스 브라운이 멜로디보다 베이스와 드럼의 그루브에 초점을 옮기며 시작됐어요. 마디 첫 박 "The One"을 강조하는 것이 서명이고, 힙합의 토대가 됐어요.',
    listening: [{ title: 'Cold Sweat', artist: 'James Brown' }, { title: 'Funky Drummer', artist: 'James Brown' }],
  },
  {
    level: 9, family: 'H', tier: '상급', title: '아프리카(벨 패턴·폴리리듬)', meterPrereq: [12],
    about: '남의 리듬 위에서 내 리듬을 유지해요.',
    history: '아프로비트는 1960년대 후반 나이지리아의 펠라 쿠티가 전통 음악에 재즈·펑크를 섞어 만들었고, 드러머 토니 앨런이 그 리듬을 정의했어요. 뿌리는 서아프리카의 벨 패턴 폴리리듬이에요.',
    listening: [{ title: 'Zombie', artist: 'Fela Kuti' }],
  },
  {
    level: 10, family: 'J', tier: '상급', title: '뉴올리언스(세컨드라인)', meterPrereq: [8, 9],
    about: '곧은 행진 박 위에 굴러가는 스네어.',
    history: '세컨드라인은 19세기 뉴올리언스 흑인 퍼레이드 전통에서 나왔어요. 콩고 스퀘어의 원무와 행진곡·카리브 리듬이 합쳐졌고, 뉴올리언스 펑크 백비트의 뿌리가 됐어요.',
    listening: [{ title: 'Do Whatcha Wanna', artist: 'Rebirth Brass Band' }],
  },
  {
    level: 11, family: 'K', tier: '상급', title: '플라멩코(콤파스 12박)', meterPrereq: [12],
    about: '12박을 3·6·8·10·12박 강세로 묶어요. 강세 자리를 틀리면 다른 리듬이 돼요.',
    history: '플라멩코는 스페인 안달루시아 집시 전통이에요. 불레리아는 19세기 중반 헤레스에서 생긴 빠른 형식으로, 솔레아와 같은 12박 콤파스를 강세 위치만 달리 써요.',
    listening: [{ title: 'Bulerías', artist: 'Paco de Lucía' }],
  },
  {
    level: 12, family: 'L', tier: '상급', title: '변박(아크사크·5/4)', meterPrereq: [11, 12],
    about: '박을 2와 3의 덩어리로 더해요(2+2+3).',
    history: '발칸 민속음악은 5·7·9박 같은 홀수 박(아크사크, 터키어로 "절뚝임")을 즐겨 써요. 데이브 브루벡의 "Take Five"(5/4)와 "Blue Rondo à la Turk"(9/8)가 재즈로 가져왔어요.',
    listening: [{ title: 'Take Five', artist: 'Dave Brubeck Quartet' }, { title: 'Blue Rondo à la Turk', artist: 'Dave Brubeck Quartet' }],
  },
];

export const STAGES: Partial<Record<Course, Stage[]>> = { drum: DRUM_STAGES, meter: METER_STAGES, groove: GROOVE_STAGES };

/** 감상: 임베드 실측한 곡은 youtube-nocookie 임베드, 아니면 유튜브 검색 링크(새 창). 악보는 플레이어 위에 겹치지 않는다. */
export function listeningLink(it: ListeningItem): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${it.artist} ${it.title}`)}`;
}

export function stageOf(course: Course | undefined, level: number | undefined): Stage | undefined {
  return STAGES[course ?? 'custom']?.find((s) => s.level === level);
}
