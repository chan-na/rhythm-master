// 트랙별 단계 안내(5.2, 5.4). 홈 화면이 단계별로 패턴을 묶어 보여 줄 때 쓴다.
import type { Course } from '../schema/types.ts';

export interface Stage {
  level: number;
  title: string;
  /** 한 줄 설명 */
  about: string;
  /** 먼저 해 보면 좋은 박자 연습 단계(안내일 뿐 잠그지 않는다, 5.4) */
  meterPrereq?: number[];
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

export const STAGES: Partial<Record<Course, Stage[]>> = { drum: DRUM_STAGES, meter: METER_STAGES };

export function stageOf(course: Course | undefined, level: number | undefined): Stage | undefined {
  return STAGES[course ?? 'custom']?.find((s) => s.level === level);
}
