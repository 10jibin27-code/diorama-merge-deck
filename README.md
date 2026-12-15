# 디오라마 머지 디펜스 — A안 프로토타입

3×3 3D 디오라마 위에서 유닛을 소환·병합하고, 라인 빙고 시너지로 배율을 터뜨려 15웨이브를 버티는
**덱빌딩 × 운빨 머지 디펜스**의 실행 가능한 프로토타입입니다.

설계서: [`documents/3D_머지_덱빌딩_게임_설계서.md`](../../documents/3D_머지_덱빌딩_게임_설계서.md)

## 실행

```bash
# 이 컨테이너에는 Node가 기본 설치되어 있지 않아 포터블 Node를 사용합니다.
export PATH=/workspace/tmp/nodenv/node-v20.18.0-linux-x64/bin:$PATH

npm install        # 최초 1회
npm run dev        # http://127.0.0.1:5177
npm run build      # tsc --noEmit && vite build → dist/
npm run preview    # 빌드 결과 미리보기 (http://127.0.0.1:4177)
```

## 검증

```bash
npm run sim              # 헤드리스 밸런스 시뮬 (12시드, 불변식 검증)
python3 scripts/shot.py  # 헤드리스 Chromium(WebGL2)으로 스크린샷 → shots/
python3 scripts/e2e.py   # 실제 UI 클릭 E2E 9종
```

최근 결과: 빌드 통과 · E2E 9/9 · 시뮬 승률 5/12(42%) · 불변식 통과.

## 조작

| 동작 | 방법 |
|---|---|
| 소환 | 하단 카드 선택 → 빈 타일 클릭 |
| 병합 | 같은 계열·같은 티어 유닛 2기를 차례로 클릭 |
| 초월 | Ⅴ+Ⅴ 병합 → 보드 배율 +35% (자리 1칸 비움) |
| 이동 | 유닛 선택 → 빈 타일 클릭 |
| 판매 | 유닛 선택 → 카드의 판매 버튼 |
| 전투 | `전투 시작 ▶` (보드에 1기 이상) |

## 구조

```
src/game/     엔진 (DOM·Three 의존 없음 → 헤드리스 시뮬·서버 리플레이 재사용)
  engine.ts   전투·경제·병합·웨이브 상태 머신
  synergy.ts  라인 빙고·계열 배율 계산
  data.ts     밸런스 데이터 (설계서 §4·§6과 1:1)
  rng.ts      결정론 RNG (mulberry32) · 일일 시드
  store.ts    구독/이벤트 큐 (React 12Hz 스로틀)
src/three/    Diorama(씬·연출), procModels(절차적 모델), assetManifest(GLB 대응표)
src/audio/    WebAudio 신스 (외부 음원 0)
src/App.tsx   HUD·모달·반응형 UI
scripts/      sim.ts(밸런스), shot.py(스크린샷), e2e.py(UI 테스트)
```

## QA 훅

브라우저 콘솔에서 `window.__DM`으로 상태를 검사/조작할 수 있습니다(스크린샷·E2E용).

```js
__DM.store.state            // 현재 게임 상태
__DM.showcase([[0,'blade',5]])   // 보드 강제 구성
__DM.gold(30)               // 골드 설정
__DM.startWave()            // 전투 시작
```

## 3D 자산 교체 (나노바나나 → GLB)

1. `src/three/assetManifest.ts`의 키 규칙대로 파일명을 맞춥니다. 예: `unit_blade_t3.glb`
2. 파일을 `public/assets/models/`에 넣습니다.
3. 브라우저 콘솔에서 `__DM.diorama().setModelSource('unit_blade_t3', '/assets/models/unit_blade_t3.glb')`
   → 해당 유닛이 즉시 교체됩니다(없으면 절차적 메시 폴백).

자세한 프롬프트·품질 기준은 설계서 §12 참고.
