# RhythmMaster

드럼 악보를 읽고, 파트(킥·스네어·하이햇 등)마다 정확한 박자에 쳐서 그루브와 리듬을 익히는 웹 연습 앱이에요.

- 사이트: https://chan-na.github.io/rhythm-master/
- 지금 상태: 기획 문서 9장 구현 순서 1~12를 모두 만들었어요. 실기기 확인 항목은 docs/device-tests.md에 모아 두었어요.

## 기획 문서

| 문서 | 내용 |
|---|---|
| [docs/plan/RhythmMaster_기획문서.md](docs/plan/RhythmMaster_기획문서.md) | 기준 문서(r3). 판정 엔진, 데이터 구조, 화면, 기술 스택, 구현 순서, 리스크 |
| [docs/plan/RhythmMaster_리듬연습_커리큘럼.md](docs/plan/RhythmMaster_리듬연습_커리큘럼.md) | 장르별 리듬 연습 커리큘럼 |
| [docs/plan/archive/](docs/plan/archive/) | 기획 문서에 이미 합쳐진 2026년 7월 개정안(기록용) |

## 구현 진행

| 순서 | 만드는 것 | 상태 |
|---|---|---|
| 1 | 스키마·검증기·도구 | 완료 — `src/schema/`, `npm run patterns`, [패턴 도구](https://chan-na.github.io/rhythm-master/tools/pattern.html) |
| 2 | 클록·오디오 | 완료 — `src/audio/`, 패턴 도구의 "들어 보기", 소리 출처는 [docs/audio-sources.md](docs/audio-sources.md) |
| 3 | 입력·캘리브레이션 | 완료 — `src/input/`, [입력 확인 화면](https://chan-na.github.io/rhythm-master/tools/input.html) |
| 4 | 판정 엔진 | 완료 — `src/judge/`, 화면 없는 시나리오 테스트 |
| 5 | 악보·커서 | 완료 — `src/score/`, 패턴 도구에 악보와 재생 커서 |
| 6 | 게임 루프 | 완료 — `src/game/`, `src/app/`, 첫 화면이 연습 앱 |
| 7 | 저장·계측 | 완료 — `src/store/db.ts`(IndexedDB), 첫 화면의 기록 내보내기·가져오기 |
| 8 | 큐레이션 콘텐츠 | 완료 — 박자 연습 12단계·드럼 코스 13단계, 단계마다 5~8개 패턴과 템포 축, `src/content/defs/` |
| 9 | 학습 기능 | 완료 — `src/learn/`(약점 진단·복습 큐·하루 5분), 첫 화면의 오늘의 연습·내 리듬 습관·내 패턴 에디터 |
| 10 | 랜덤 생성 | 완료 — `src/gen/`(음형 사전 기반 무한 연습, 드럼 그루브 변형, 약점 겨냥 드릴). 단계 패턴 절반에서 별을 받으면 열려요 |
| 11 | 리듬 연습 심화 | 완료 — 12계열 26개 패턴(`src/content/defs/groove.ts`), 역사·감상(유튜브 링크), 함께 치기·혼자 치기, 스윙 없이 듣기 |
| 12 | 마감 | 완료 — 박 표시(청각 비의존), 판정음(선택), 홈 화면 추가 안내(manifest·아이콘), MIDI 장치가 끊기면 시도 폐기. 실기기 한 바퀴는 [docs/device-tests.md](docs/device-tests.md) |

실기기·사람 귀로만 확인할 수 있는 항목은 [docs/device-tests.md](docs/device-tests.md)에 모아 두고 한 번에 확인해요.

## 패턴 만들기

패턴은 `content/patterns/<코스>/<id>.json`에 둬요. 형식은 기획 문서 6장(결정 1~8, 불변식 I1~I19)을 따라요.

- `value`·`tags`는 비워 둬도 돼요. 불러올 때 자동으로 추론하고, 직접 적은 태그(자동 태그 목록 밖)는 그대로 남아요.
- `npm run patterns`가 모든 패턴을 검사해요. 특정 파일만 보려면 `npm run patterns -- 파일.json`, 추론 결과까지 보려면 `npm run patterns -- --show 파일.json`.
- 브라우저에서는 `/tools/pattern.html` 패턴 도구로 붙여 넣고 바로 검사할 수 있어요.

### 큐레이션 패턴은 짧은 표기로 써요

박자 연습·드럼 코스·리듬 연습 패턴 대부분은 JSON을 손으로 쓰지 않고 `src/content/defs/meter.ts`·`drum.ts`·`groove.ts`에 짧은 표기로 적은 뒤 `npm run content`로 JSON을 만들어요. 각 단계 `-01` 패턴 몇 개는 손으로 쓴 JSON이에요.

- 리듬 표기(박자 연습·리듬 연습의 사용자 성부): `4 8 8 | 4. 8 2 | [8 8 8] 4 r4 2~ | 4 …` — 숫자 = 음가, `.` 점, `r` 쉼표, `~` 이음줄, `>` 강세, `g` 고스트, `[ ]` 셋잇단, `|` 마디선(검사용)
- 리듬 연습의 기준 성부(`reference`)는 그리드 표기로 써요. 채점하지 않고 배경으로만 울려요
- 그리드 표기(드럼): 파트마다 한 줄, 한 칸 = `step` tick. `x` 침, `X` 강세, `g` 고스트, `o` 오픈 하이햇, `c` 크로스스틱, `b` 라이드 벨, `-` 쉼. 음표 길이·쉼표·셋잇단 묶음·쌓기 순서는 자동으로 정해요
- 테스트가 정의와 JSON이 같은지 확인하니, 정의를 고치면 `npm run content`를 꼭 돌려요
- 단계 이름·설명·먼저 해 보면 좋은 박자 연습 단계는 `src/content/courses.ts`에 있어요

## 개발

Node 22 이상이 필요해요.

```bash
npm install
npm run dev      # http://localhost:5173/rhythm-master/
npm test         # 단위 테스트(vitest)
npm run patterns # 패턴 검사
npm run content  # 짧은 표기 정의로 패턴 JSON 다시 쓰기
npm run build    # 타입 검사 + dist/ 생성
npm run preview  # 빌드 결과 미리 보기
```

## 배포

`main`에 push하면 GitHub Actions(`.github/workflows/deploy.yml`)가 빌드해서 GitHub Pages에 올려요. 저장소 Settings → Pages의 Source가 **GitHub Actions**여야 해요.

Pull request에서는 테스트·패턴 검사·빌드만 확인하고 배포하지 않아요.

## 기술 스택

TypeScript + Vite. 정적 사이트라 서버가 없어요. VexFlow 5.12.0(악보, 정확한 버전 핀), Web Audio API(소리·박자 기준 시계), Web MIDI(전자드럼), IndexedDB(로컬 저장)를 써요. 서버는 없어요.
