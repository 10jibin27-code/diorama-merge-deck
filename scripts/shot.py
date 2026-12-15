#!/usr/bin/env python3
"""로컬 빌드(dist)를 헤드리스 Chromium으로 실제 렌더링해 스크린샷을 남긴다.

사용:
  python3 scripts/shot.py            # 스크린샷 → documents/ + work/diorama-merge-deck/shots/
"""
from __future__ import annotations

import functools
import http.server
import json
import os
import pathlib
import socketserver
import threading

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
OUT = ROOT / "shots"
OUT.mkdir(exist_ok=True)
DOCS = ROOT.parent.parent / "documents"
LIBROOT = pathlib.Path("/workspace/work/.browsers/root")

# 이전 런에서 쓰던 폰트/라이브러리 루트 (한글 폰트 + WebGL용 시스템 라이브러리)
if LIBROOT.exists():
    os.environ["LD_LIBRARY_PATH"] = ":".join(
        [str(LIBROOT / "usr/lib/x86_64-linux-gnu"), str(LIBROOT / "lib/x86_64-linux-gnu"), str(LIBROOT / "usr/lib")]
    )
    os.environ["FONTCONFIG_PATH"] = str(LIBROOT / "etc/fonts")
    os.environ["XDG_DATA_DIRS"] = str(LIBROOT / "usr/share")

from playwright.sync_api import sync_playwright  # noqa: E402


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # noqa: ANN002
        pass


def serve(port: int) -> socketserver.TCPServer:
    handler = functools.partial(Quiet, directory=str(DIST))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main() -> None:
    httpd = serve(8139)
    logs: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            args=["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--force-device-scale-factor=1"]
        )
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        page.on("console", lambda m: logs.append(f"{m.type}: {m.text[:300]}"))
        page.on("pageerror", lambda e: logs.append(f"PAGEERROR: {str(e)[:600]}"))
        page.goto("http://127.0.0.1:8139/", wait_until="load")
        page.wait_for_timeout(2600)

        webgl = page.evaluate(
            "(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl');"
            " return gl ? gl.getParameter(gl.VERSION) + ' | ' + gl.getParameter(gl.RENDERER) : 'NO WEBGL'; })()"
        )
        print("WEBGL:", webgl)
        print("canvas count:", page.evaluate("document.querySelectorAll('canvas').length"))

        page.screenshot(path=str(OUT / "v2-01-title.png"))
        print("shot title")

        # 시작 → 빈 보드
        page.get_by_text("게임 시작", exact=False).click()
        page.wait_for_timeout(900)

        # 쇼케이스 보드: 3계열 × 3줄, 티어 3~5 (실제 엔진/렌더러 그대로)
        page.evaluate(
            """window.__DM.showcase([
              [0,'blade',4],[1,'blade',3],[2,'blade',5],
              [3,'arrow',3],[4,'arrow',2],[5,'arrow',4],
              [6,'arcane',3],[7,'arcane',5],[8,'arcane',3]
            ]); window.__DM.gold(28);"""
        )
        page.wait_for_timeout(1400)
        page.screenshot(path=str(OUT / "v2-02-board.png"))
        print("shot board")

        # 전투: 8웨이브 보스, 유닛들이 실제로 쏘고 숫자가 뜨는 순간
        # 전투 연출: 중간 티어 보드로 8웨이브 → 적이 코어로 걸어 들어오는 장면
        page.evaluate(
            """window.__DM.showcase([
              [0,'blade',2],[1,'blade',3],[2,'blade',2],
              [3,'arrow',2],[4,'arrow',2],[5,'arrow',2],
              [6,'arcane',2],[7,'arcane',3],[8,'spirit',2]
            ]); window.__DM.store.state.wave = 15; window.__DM.startWave();"""
        )
        page.wait_for_timeout(1600)
        page.screenshot(path=str(OUT / "v2-03-battle.png"))
        print("shot battle")
        page.wait_for_timeout(1800)
        page.screenshot(path=str(OUT / "v2-04-battle-later.png"))
        print("shot battle-later")

        # 유물 선택 모달
        page.evaluate(
            """window.__DM.store.state.phase='relic';
               window.__DM.store.state.relicChoices=['crown_shard','dragon_heart','silver_quiver'];
               window.__DM.store.state.lastWaveCleared=9; window.__DM.store.emit();"""
        )
        page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / "v2-05-relic.png"))

        # 모바일 뷰포트
        page2 = browser.new_page(viewport={"width": 412, "height": 915}, device_scale_factor=1)
        page2.goto("http://127.0.0.1:8139/", wait_until="load")
        page2.wait_for_timeout(2200)
        page2.get_by_text("게임 시작", exact=False).click()
        page2.wait_for_timeout(600)
        page2.evaluate(
            """window.__DM.showcase([
              [0,'blade',3],[1,'blade',2],[2,'blade',4],
              [3,'arrow',2],[4,'arrow',3],[5,'arrow',2],
              [6,'spirit',2],[7,'spirit',3],[8,'spirit',2]
            ]); window.__DM.gold(21);"""
        )
        page2.wait_for_timeout(1400)
        page2.screenshot(path=str(OUT / "v2-06-mobile.png"))

        state = page.evaluate(
            "({phase: window.__DM.store.state.phase, wave: window.__DM.store.state.wave, "
            "enemies: window.__DM.store.state.enemies.length, mult: window.__DM.store.state.synergy.boardMult, "
            "lines: window.__DM.store.state.synergy.lines.length})"
        )
        print("STATE:", json.dumps(state, ensure_ascii=False))
        browser.close()
    httpd.shutdown()

    print("\nLOGS:")
    for line in logs[:25]:
        print(" ", line)


if __name__ == "__main__":
    main()
