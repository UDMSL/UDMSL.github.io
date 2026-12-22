# Homepage of Ultrafast Dynamics & Materials Spectroscopy Laboratory

made by Wonwoo Shin by React & Vite

## 개발 및 검증

Node.js 24와 npm을 사용합니다. 프로젝트 폴더에서 실행합니다.

```sh
npm ci
npm run dev
```

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

`build`는 TypeScript 검사 후 `dist/`에 배포 파일을 생성합니다. GitHub Actions는 PR과 main 브랜치에서 린트, 이미지 URL 회귀 테스트, 빌드를 실행하고, main 푸시에서만 GitHub Pages에 배포합니다.

## 구조와 콘텐츠 수정

- `src/components/`: 페이지와 공통 UI. GitHub Pages에서 직접 경로 접근이 가능하도록 HashRouter를 사용합니다.
- `src/content/`: 교수 소개, 구성원, 연구, 논문, 갤러리, 소식의 Markdown 원본.
- `src/data/`: Markdown을 읽고 정렬하여 UI에 전달하는 모듈.
- `public/img/`: 로컬 이미지. 같은 이름의 `.webp` 파일을 우선 사용하며 없으면 원본으로 대체합니다. 외부 이미지 URL은 그대로 사용합니다.
- `src/utils/`, `src/hooks/`: 콘텐츠 파싱, 이미지 URL 처리, 이미지 미리 로딩.

기존 Markdown 파일의 frontmatter 형식을 따라 수정하면 됩니다. 연구 소개의 본문은 일반 텍스트로 표시합니다. 논문은 연도별 파일의 `items`에 추가하며, DOI가 없으면 Google Scholar 검색 링크가 표시됩니다.

교수의 `cvLink`가 비어 있거나 `#`이면 다운로드 버튼을 표시하지 않습니다. CV 파일을 `public/`에 추가하고 `src/content/professor.md`의 `cvLink`를 지정하면 버튼이 표시됩니다. 연구 이미지에는 현재 외부 placeholder가 포함되어 있으므로 실제 연구 이미지로 교체할 수 있습니다.

## 배포

현재 `vite.config.ts`의 `base: '/'`는 도메인 루트 배포용입니다. 로컬에서 `npm run build`와 `npm run preview`로 확인하거나, main 브랜치 푸시 시 기존 GitHub Pages 워크플로를 사용합니다.

## 시험 시계 및 미리보기

시험 시계는 같은 출처의 GitHub Pages와 Akamai 시간 URL을 브라우저에서 직접 조회합니다.

홈페이지 마지막 **Exam Clock** 탭 또는 `/#/exam-clock`에서 시험 시계를 엽니다. 전체 화면에서는 홈페이지 메뉴도 숨기고 시계와 메모만 표시합니다. 독립 미리보기도 계속 사용할 수 있습니다.

```sh
npm run dev:clock
```

개발 서버의 `/exam-clock-preview.html`을 엽니다. 12/24시간, 시계 좌우 배치, Enter 기준 줄바꿈과 메모 자동 크기, 메모 및 설정의 브라우저 저장을 지원합니다. 메모는 공백에서 자동으로 줄을 나누지 않으며, 입력한 각 줄이 영역 안에 들어가도록 전체 글자 크기를 조절합니다. UTC 시각을 받아 브라우저 시간대로 시·분·초를 표시합니다. 기기의 현재 시각 대신 서버 시각과 단조 시계 경과 시간을 사용합니다. 두 소스를 병렬로 최대 5회씩 측정하고 각각 가장 빠른 세 표본의 시차 중앙값을 계산합니다. 차이가 25ms 이하이면 최소 왕복 지연이 짧은 쪽을 사용하고, 동률이면 GitHub Pages를 선택합니다. 한 소스만 응답하면 해당 소스를 씁니다. 차이가 25ms를 넘으면 직전 안정 표본의 시각과 대조하고 화면에 불일치를 표시합니다. 정밀 표본이 모두 부족하면 같은 출처의 Date 초 경계를 추정합니다. 화면이 보이는 동안 5분마다 다시 측정합니다. 종료 시각을 설정하면 남은 시간이 현재 시각 아래에 표시됩니다.

다이얼은 발뮤다 The Clock의 Light Hour 개념에서 영감을 받아 바늘 없이 표시합니다. 현재 시의 숫자를 백색으로 밝히고, 12시부터 현재 분까지 60개 대시가 시계 방향으로 채워집니다. 디스플레이 모드에서는 다음 분 눈금이 지각 명도 곡선을 따라 청백색에서 밝은 중성색으로 이동하고, 완료되면 마지막 밝기와 광채를 유지합니다. 프로젝터 다크·라이트 모드에서는 고대비 색상을 사용하며, 진행 중인 분 눈금의 안쪽 채움 경계가 오목·평평·볼록하게 변하면서도 둥근 눈금 내부의 실제 채움 면적이 경과 초에 비례하도록 보정됩니다. 움직임 줄이기 설정에서는 초마다 추가되는 밝기 펄스를 끕니다. 다이얼 바깥의 작은 원은 매초 이동하며 살짝 지나친 뒤 흔들리며 멈춥니다. 초 반동은 별도 버튼으로 켜고 끄며 기본값은 ON입니다. 중앙에는 시·분·초만 표시합니다. 숫자와 분 대시는 간격을 두어 배치하고, 브랜드 문구와 날짜는 표시하지 않습니다. 실제 제품의 LED 구동이나 광학 구조를 복제한 것은 아닙니다.

F11 또는 전체 화면 버튼으로 진입하면 설정·하단 정보를 숨기고 시계와 메모만 표시합니다. F11 또는 Esc로 종료합니다. 일반 화면의 집중 모드는 Esc 또는 설정 표시 버튼으로 해제합니다. 좁은 화면에서는 시계와 메모를 위아래로 표시합니다.

`npm run build`에는 홈페이지의 시험 시계 탭이 포함됩니다. `npm run build:clock`은 독립 미리보기만 `dist-clock-preview/`에 빌드합니다.

---

### License
- Code: MIT © Wonwoo Shin@UDMSL, Inha University
- Images, Logos, and Documents: CC BY-NC 4.0

## 웹 관리 화면

코딩 없이 구성원·논문·갤러리·뉴스를 수정하는 화면은 `/#/admin`입니다. 로컬에서 시험 편집, 초안 저장·백업, 이미지 업로드 및 내용 미리보기를 사용할 수 있습니다. GitHub 저장 권한이 있는 담당자가 연결 키로 연결하고 변경 검토 후 게시하면 단일 커밋으로 저장되고 기존 Actions로 자동 배포됩니다. 연결 키는 메모리에만 보관합니다. 자세한 사용법은 [콘텐츠 관리 안내](CONTENT-MANAGEMENT.md)를 참고하세요.


## Cloudflare 시간 API

Cloudflare Worker 코드는 이전 방식의 참고용입니다. 현재 시험 시계는 이 Worker에 요청을 보내지 않습니다.

- `npm run time:worker:dev`: 로컬 시간 API (8787)
- `npm run time:worker:check`: 배포 없는 번들 검증
- `npm run time:worker:deploy`: 인증된 Cloudflare 계정에 API 배포

API 주소·인증·한계·실측 결과는 [Worker 안내](worker/README.md)를 참고하세요. GitHub Pages 자동 배포는 홈페이지를 배포하며 Worker 코드 변경은 Wrangler 명령으로 별도 배포합니다. `.wrangler/`, `.dev.vars*`, `*.local`은 저장소에서 제외됩니다. 운영 API URL은 공개 정보이며 토큰을 포함하지 않습니다.
