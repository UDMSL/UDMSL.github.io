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

시험 시계는 **TimeAPI.io HTTPS API에 직접 동기화**합니다. 별도 서버, API 키, 환경 변수 없이 GitHub Pages에서도 동작합니다. [실측 비교와 동기화 방식](server/time-comparison.md)을 확인하세요. 기존 NTP 중계 코드는 선택적 진단 도구로 남겨 두었습니다.

홈페이지 마지막 **Exam Clock** 탭 또는 `/#/exam-clock`에서 시험 시계를 엽니다. 전체 화면에서는 홈페이지 메뉴도 숨기고 시계와 메모만 표시합니다. 독립 미리보기도 계속 사용할 수 있습니다.

```sh
npm run dev:clock
```

개발 서버의 `/exam-clock-preview.html`을 엽니다. 12/24시간, 시계 좌우 배치, Enter 기준 줄바꿈과 메모 자동 크기, 메모 및 설정의 브라우저 저장을 지원합니다. 메모는 공백에서 자동으로 줄을 나누지 않으며, 입력한 각 줄이 영역 안에 들어가도록 전체 글자 크기를 조절합니다. UTC 시각을 받아 브라우저 시간대로 시·분·초를 표시합니다. 기기의 현재 시각 대신 서버 시각과 단조 시계 경과 시간을 사용합니다. 처음 및 60초마다 3회 조회 중 왕복 지연이 가장 작은 응답을 선택하고 RTT 절반을 보정합니다. 화면의 왕복 지연은 정확도 수치가 아닙니다. 탭 복귀·온라인 복귀에도 동기화하며, 실패 시 최대 15분간 마지막 동기화 시각으로 진행하고 경고합니다. 최초 실패 또는 15분 경과 시 `--:--:--`를 표시합니다. TimeAPI.io는 지정 NTP 서버 선택 기능을 제공하지 않으므로 현재 화면의 시각 출처는 TimeAPI.io로 고정합니다.

다이얼은 발뮤다 The Clock의 Light Hour 개념에서 영감을 받아 바늘 없이 표시합니다. 현재 시의 숫자를 백색으로 밝히고, 12시부터 현재 분까지 60개 대시가 시계 방향으로 채워집니다. 현재 분의 대시는 서서히 밝아지며 미세하게 빛이 흔들립니다. 다이얼 바깥의 작은 원은 매초 이동하며 살짝 지나친 뒤 흔들리며 멈춥니다. 움직임 줄이기 설정에서는 분 대시의 흔들림을 생략합니다. 초 반동은 별도 버튼으로 켜고 끄며 기본값은 ON입니다. 중앙에는 시·분·초만 표시합니다. 숫자와 분 대시는 간격을 두어 배치하고, 브랜드 문구와 날짜는 표시하지 않습니다. 실제 제품의 LED 구동이나 광학 구조를 복제한 것은 아닙니다.

F11 또는 전체 화면 버튼으로 진입하면 설정·하단 정보를 숨기고 시계와 메모만 표시합니다. F11 또는 Esc로 종료합니다. 일반 화면의 집중 모드는 Esc 또는 설정 표시 버튼으로 해제합니다. 좁은 화면에서는 시계와 메모를 위아래로 표시합니다.

`npm run build`에는 홈페이지의 시험 시계 탭이 포함됩니다. `npm run build:clock`은 독립 미리보기만 `dist-clock-preview/`에 빌드합니다.

---

### License
- Code: MIT © Wonwoo Shin@UDMSL, Inha University
- Images, Logos, and Documents: CC BY-NC 4.0

## 웹 관리 화면

코딩 없이 구성원·논문·갤러리·뉴스를 수정하는 화면은 `/#/admin`입니다. 로컬에서 시험 편집, 초안 저장·백업, 이미지 업로드 및 내용 미리보기를 사용할 수 있습니다. GitHub 저장 권한이 있는 담당자가 연결 키로 연결하고 변경 검토 후 게시하면 단일 커밋으로 저장되고 기존 Actions로 자동 배포됩니다. 연결 키는 메모리에만 보관합니다. 자세한 사용법은 [콘텐츠 관리 안내](CONTENT-MANAGEMENT.md)를 참고하세요.


## Cloudflare 시간 API

시험 시계는 `.env.production`의 `VITE_TIME_WORKER_URL`에 설정된 Cloudflare Worker 시각을 사용합니다. `worker/index.mjs`는 외부 호출 없이 UTC 밀리초 타임스탬프만 반환합니다. 클라이언트는 서버 처리 시간을 뺀 왕복 지연의 절반을 보정하고 3개 표본 중 네트워크 지연이 가장 작은 것을 선택합니다. Worker 응답 실패 시 다른 출처나 기기 시각으로 자동 전환하지 않습니다.

- `npm run time:worker:dev`: 로컬 시간 API (8787)
- `npm run time:worker:check`: 배포 없는 번들 검증
- `npm run time:worker:deploy`: 인증된 Cloudflare 계정에 API 배포

API 주소·인증·한계·실측 결과는 [Worker 안내](worker/README.md)를 참고하세요. GitHub Pages 자동 배포는 홈페이지를 배포하며 Worker 코드 변경은 Wrangler 명령으로 별도 배포합니다. `.wrangler/`, `.dev.vars*`, `*.local`은 저장소에서 제외됩니다. 운영 API URL은 공개 정보이며 토큰을 포함하지 않습니다.
