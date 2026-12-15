#!/usr/bin/env python3
"""실제 UI 클릭으로 플레이 가능 여부를 검증한다 (카드 선택 → 3D 타일 클릭 배치 → 병합 → 전투 시작)."""
from __future__ import annotations

import functools
import http.server
import json
import os
import pathlib
import socketserver
import threading

L = pathlib.Path("/workspace/work/.browsers/root")
os.environ["LD_LIBRARY_PATH"] = ":".join([str(L / "usr/lib/x86_64-linux-gnu"), str(L / "lib/x86_64-linux-gnu"), str(L / "usr/lib")])
os.environ["FONTCONFIG_PATH"] = str(L / "etc/fonts")
os.environ["XDG_DATA_DIRS"] = str(L / "usr/share")

from playwright.sync_api import sync_playwright  # noqa: E402

DIST = pathlib.Path(__file__).resolve().parent.parent / "dist"
OUT = pathlib.Path(__file__).resolve().parent.parent / "shots"
OUT.mkdir(exist_ok=True)


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # noqa: ANN002
        pass


socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(("127.0.0.1", 8143), functools.partial(Q, directory=str(DIST)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

results: list[tuple[str, bool, str]] = []


def screen_of(page, slot: int) -> tuple[float, float]:
    """보드 슬롯의 월드 좌표를 화면 좌표로 투영한다(카메라 실제 행렬 사용)."""
    pt = page.evaluate(
        """(slot) => {
          const d = window.__DM.diorama();
          const col = slot % 3, row = Math.floor(slot / 3);
          const V = d.camera.position.constructor;
          const p = new V((col - 1) * 2.15, 0.9, (row - 1) * 2.15).project(d.camera);
          return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
        }""",
        slot,
    )
    return pt["x"], pt["y"]


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, ok, detail))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""))


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width": 1600, "height": 1000})
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    page.goto("http://127.0.0.1:8143/", wait_until="load")
    page.wait_for_timeout(2500)

    check("타이틀 화면 렌더", page.get_by_text("디오라마").count() > 0)
    page.get_by_text("게임 시작", exact=False).click()
    page.wait_for_timeout(800)
    page.evaluate("window.__DM.gold(30)")  # 테스트용 골드 (실제 판에서는 처치로 벌어들임)

    # 1) 소환 카드 클릭 → 3D 타일 클릭 배치
    page.locator(".offer").first.click()
    page.wait_for_timeout(200)
    check("카드 선택 상태", page.locator(".offer.held").count() == 1, "held 클래스")
    cx, cy = screen_of(page, 4)
    page.mouse.click(cx, cy)
    page.wait_for_timeout(300)
    count1 = page.evaluate("window.__DM.store.state.board.filter(Boolean).length")
    check("3D 타일 클릭으로 배치", count1 == 1, f"보드 {count1}기")

    # 2) 세 기 더 배치 후 같은 계열 병합 확인 (오퍼가 같을 때까지 리롤)
    placed = count1
    for _ in range(6):
        if placed >= 4:
            break
        page.locator(".offer:not(.sold)").first.click()
        page.wait_for_timeout(120)
        # 빈 타일 좌표(중앙 기준 격자) — 실제 좌표는 클릭 후 결과로 확인
        for slot in [0, 2, 6, 8, 4]:
            x, y = screen_of(page, slot)
            page.mouse.click(x, y)
            page.wait_for_timeout(120)
            now = page.evaluate("window.__DM.store.state.board.filter(Boolean).length")
            if now > placed:
                placed = now
                break
        reroll = page.locator(".btn.ghost").first
        if reroll.is_enabled():
            reroll.click()
            page.wait_for_timeout(150)
    check("여러 기 배치", placed >= 3, f"보드 {placed}기")

    troll = page.evaluate("window.__DM.store.state.gold")
    check("골드 차감(30G에서 소환)", troll < 30, f"남은 골드 {troll}")

    # 3) 병합: 같은 계열·티어를 강제로 만들어 엔진 경로 검증
    merged = page.evaluate(
        """(() => {
          const s = window.__DM.store.state;
          s.board = new Array(9).fill(null);
          s.board[0] = {id: 501, family:'blade', tier:1, slot:0, dealt:0, cd:0};
          s.board[1] = {id: 502, family:'blade', tier:1, slot:1, dealt:0, cd:0};
          window.__DM.store.emit();
          return true;
        })()"""
    )
    page.wait_for_timeout(300)
    ax, ay = screen_of(page, 0)
    bx, by = screen_of(page, 1)
    page.mouse.click(ax, ay)
    page.wait_for_timeout(200)
    page.mouse.click(bx, by)
    page.wait_for_timeout(500)
    tier = page.evaluate("Math.max(0, ...window.__DM.store.state.board.filter(Boolean).map(u => u.tier))")
    check("클릭으로 병합(티어 상승)", merged and tier >= 2, f"tier={tier}")

    # 4) 전투 시작 → 적 스폰/피해/연쇄 확인
    page.locator(".btn.primary").click()
    page.wait_for_timeout(2600)
    battle = page.evaluate(
        "({phase: window.__DM.store.state.phase, enemies: window.__DM.store.state.enemies.length,"
        " kills: window.__DM.store.state.kills, dmg: window.__DM.store.state.totalDamage,"
        " combo: window.__DM.store.state.comboMult})"
    )
    check("전투 진행", battle["phase"] in ("battle", "relic"), json.dumps(battle, ensure_ascii=False))
    check("적 스폰 또는 처치 발생", battle["kills"] > 0 or battle["enemies"] > 0, f"kills={battle['kills']}")
    page.screenshot(path=str(OUT / "e2e-battle.png"))

    check("런타임 에러 없음", len(errors) == 0, "; ".join(errors[:2]))
    browser.close()

httpd.shutdown()
failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} 통과")
raise SystemExit(1 if failed else 0)
