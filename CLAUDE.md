# CLAUDE.md

이 문서는 Claude Code(터미널)와 클라우드 스레드가 이 저장소에서 작업할 때 따르는 규칙입니다.

> 공개 저장소다. 비밀값·내부 계정·수익 정보·비공개 저장소 이름을 커밋하지 않는다.

## 0. 프로젝트
- 이름: 디오라마 머지 디펜스 (`diorama-merge-deck`)
- 한 줄 소개: 3×3 3D 디오라마 위에서 유닛을 소환·병합하고 라인 빙고 시너지로 배율을 터뜨려 15웨이브를 버티는 머지 덱빌딩 디펜스 웹게임 프로토타입
- 형태: 웹게임 (Vite 정적 빌드 → Vercel)
- 도메인: `https://diorama.trendtopichub.com/`
- 스택: React 18 + TypeScript 5.6 + Vite 5 + Three.js 0.160 — **Tailwind 없음**(`src/styles.css`), 서버·DB·유료 API 0원
- 엔진·렌더 분리: `src/game/`(DOM·Three 의존 없음, 헤드리스 시뮬 재사용) / `src/three/` / `src/audio/` / `src/App.tsx`

## 1. 명령 (이것만 쓴다)
```bash
npm ci                 # 설치 (lock 변경 금지)
npm run dev            # http://127.0.0.1:5177
npm run typecheck      # tsc --noEmit
npm run build          # tsc --noEmit && vite build → dist/
npm run preview        # http://127.0.0.1:4177
npm run sim            # 헤드리스 밸런스 시뮬 (12시드, 불변식 검증)
python3 scripts/shot.py   # 헤드리스 Chromium(WebGL2) 스크린샷
python3 scripts/e2e.py    # 실제 UI 클릭 E2E 9종
```
- 커밋 전 필수: `npm run typecheck` → `npm run build` → (밸런스·엔진 변경 시) `npm run sim`. 하나라도 실패하면 **커밋하지 않는다**.
- 배포: main 푸시 → Vercel 자동 배포. `vite.config.ts`의 `base: './'`는 정적 폴더·Tauri 래핑 겸용이므로 **바꾸지 않는다**.

## 2. 승인 경계 (위반 시 작업 중단)
스스로 해도 되는 것: 파일 읽기, 코드 수정, 로컬 빌드·테스트, 브랜치 생성, 커밋.
**먼저 물어야 하는 것**:
1. `main` 머지·푸시, 태그 푸시, `git push --force`
2. Vercel 프로덕션 배포·도메인/CNAME/DNS 변경
3. 유료 API·결제·외부 스크립트 추가
4. 파일 삭제·대량 리네임, `ads.txt`·`privacy.html`·`sitemap.xml`·`robots.txt` 수정
5. 비밀키·토큰이 필요한 단계
- 비밀값은 절대 커밋하지 않는다. `dist/`·`.sim/`·`shots/`·`node_modules/` 커밋 금지.

## 3. 작업 절차
1. 관련 파일을 먼저 읽고 현재 동작을 한 줄로 요약한다.
2. 계획을 **3줄 이내**로 먼저 쓰고(무엇을·왜·영향 범위), 그다음 코드를 고친다.
3. 변경은 **최소 diff**. 요청 밖 리팩터링·포맷팅·의존성 업그레이드를 섞지 않는다.
4. 빌드·테스트를 실제로 돌리고 출력을 그대로 붙인다. 못 돌렸으면 "못 돌림"이라고 쓴다.
5. 1커밋 = 1목적. 메시지는 `feat|fix|chore|refactor|docs(scope): 한국어 요약`.

## 4. 코드 규칙
- TypeScript `strict`. `any`·`@ts-ignore` 금지(불가피하면 `unknown` + 타입 가드).
- `src/game/`은 DOM·Three·React를 import하지 않는다(헤드리스 시뮬·서버 리플레이가 이 계층을 쓴다).
- 밸런스 수치는 `src/game/data.ts` 한 곳에 모은다. 코드 곳곳에 매직넘버를 흩뿌리지 않는다.
- RNG는 `src/game/rng.ts`의 결정론 RNG(mulberry32)만 쓴다. `Math.random()` 금지.
- 스타일은 `src/styles.css` 안에서만. 인라인 `style`은 캔버스 크기 등 불가피한 경우로 한정.
- 문구는 한국어, 버튼은 동사형. 모바일 360px에서 가로 스크롤 0, 터치 타깃 44px 이상.
- QA 훅(`window.__DM`)의 시그니처를 바꾸면 `scripts/e2e.py`·`scripts/shot.py`를 같이 고친다.

## 5. Three.js·게임 규칙
- 프레임마다 객체·배열·벡터를 새로 만들지 않는다(재사용 풀).
- `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` 상한 유지.
- 사운드는 사용자 제스처 뒤 `AudioContext` resume 후 재생(외부 음원 0, WebAudio 신스).
- `public/assets/models/`의 GLB 교체 규칙은 `src/three/assetManifest.ts` 키 규칙을 따른다. 없으면 절차적 메시 폴백.
- 저사양 fallback을 깨지 않는다. 랜덤성이 있는 연출에 `Math.random()`을 쓰지 않는다.

## 6. AdSense·개인정보 (필수)
- `public/ads.txt`(pub-2988340683154911)와 `public/privacy.html`을 지우거나 도메인을 바꾸지 않는다.
- AdSense 로더는 `index.html`에서 `trendtopichub.com` 계열 hostname에서만 동적으로 로드한다(프리뷰 가드). 이 가드를 없애지 않는다.
- 광고 슬롯 ID는 `src/components/AdSlot.tsx`의 `ADSENSE_SLOT` 한 곳에서만 읽는다.
- 광고가 게임 조작·CTA를 가리지 않게 모바일 390px에서 확인한다. 실제 광고 ID로 자체 클릭 금지.

## 7. 배포·검증 점검 (푸시 후)
| # | 항목 | 확인 |
|---|---|---|
| 1 | 빌드 | `npm run build` 통과, 경고 0 |
| 2 | 도메인 | `https://diorama.trendtopichub.com/` HTTP 200, 콘솔 에러 0 |
| 3 | 광고·방침 | `/ads.txt` 200, `/privacy.html` 200 |
| 4 | 모바일 | 390×844에서 HUD가 노치·제스처 바를 침범하지 않음, 가로 스크롤 0 |
| 5 | 게임 | 1웨이브 이상 소환·병합·전투·결과 화면까지 동작 |
| 6 | 색인 | sitemap의 URL이 실제 도메인과 일치 |

## 8. 커밋·PR
```bash
npm run typecheck && npm run build
git add -A && git commit -m "fix(game): 변경 요약"
git push origin <branch>
```
- PR 본문: ①무엇을 ②왜 ③검증(명령 출력) ④사용자 영향 ⑤롤백 방법.

## 9. 응답 형식
1. 결론 1줄
2. 변경 파일 목록(경로 + 한 줄 설명)
3. 실행한 명령과 결과 요약(실패는 그대로)
4. 다음에 운영자가 할 일(있다면 번호로)
5. 승인이 필요한 항목이 있으면 맨 끝에 `승인 필요: …` 한 줄

## 10. 하지 말 것
- 요청 없는 의존성 추가·메이저 업그레이드
- 승인 없는 프로덕션 배포·결제 연동
- 확인 없이 "배포 완료"라고 쓰기
- 사용자 데이터·키를 로그에 출력
- 광고 클릭 유도 문구, 실제 광고 ID로 자체 테스트

---

<!-- 초안 생성 2026-12-20 · documents/coding-setup/CLAUDE_AGENTS_PATCH_PLAN.md · 승인 후 커밋 -->
