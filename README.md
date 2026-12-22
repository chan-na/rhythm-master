# RhythmMaster

드럼 악보를 읽고, 파트(킥·스네어·하이햇 등)마다 정확한 박자에 쳐서 그루브와 리듬을 익히는 웹 연습 앱이에요.

- 사이트: https://chan-na.github.io/rhythm-master/
- 지금 상태: 준비 중 화면만 있어요. 기능은 기획 문서 9장의 구현 순서대로 만들어 갈 예정이에요.

## 기획 문서

| 문서 | 내용 |
|---|---|
| [docs/plan/RhythmMaster_기획문서.md](docs/plan/RhythmMaster_기획문서.md) | 기준 문서(r3). 판정 엔진, 데이터 구조, 화면, 기술 스택, 구현 순서, 리스크 |
| [docs/plan/RhythmMaster_리듬연습_커리큘럼.md](docs/plan/RhythmMaster_리듬연습_커리큘럼.md) | 장르별 리듬 연습 커리큘럼 |
| [docs/plan/archive/](docs/plan/archive/) | 기획 문서에 이미 합쳐진 2026년 7월 개정안(기록용) |

## 개발

Node 22 이상이 필요해요.

```bash
npm install
npm run dev      # http://localhost:5173/rhythm-master/
npm run build    # 타입 검사 + dist/ 생성
npm run preview  # 빌드 결과 미리 보기
```

## 배포

`main`에 push하면 GitHub Actions(`.github/workflows/deploy.yml`)가 빌드해서 GitHub Pages에 올려요. 저장소 Settings → Pages의 Source가 **GitHub Actions**여야 해요.

Pull request에서는 빌드만 확인하고 배포하지 않아요.

## 기술 스택

TypeScript + Vite. 정적 사이트라 서버가 없어요. 이후 VexFlow(악보), Web Audio API(소리·박자 기준 시계), Web MIDI(전자드럼), IndexedDB(로컬 저장)를 붙일 예정이에요.
