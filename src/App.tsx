import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Family, GameEvent, GameState } from './game/types';
import { ACT_WAVES, FAMILIES, FAMILY_ORDER, RARITY_META, RELIC_MAP, TIER_DMG, TIER_NAMES, TIER_VALUE } from './game/data';
import { GameStore } from './game/store';
import * as engine from './game/engine';
import { computeSynergy } from './game/synergy';
import { createRng } from './game/rng';
import { Diorama } from './three/Diorama';
import { synth } from './audio/synth';
import AdSlot from './components/AdSlot';
import './styles.css';

const ICON: Record<Family, string> = {
  blade: '⚔️',
  arrow: '🏹',
  arcane: '🔮',
  aegis: '🛡️',
  dagger: '🗡️',
  spirit: '✨',
};

const fmt = (n: number) => (n >= 100000 ? `${(n / 1000).toFixed(0)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${Math.round(n)}`);

function handleSound(ev: GameEvent) {
  switch (ev.type) {
    case 'hit':
      synth.hit(ev.family, ev.crit, ev.crit ? 1.2 : 0.9);
      break;
    case 'kill':
      if (ev.kind !== 'boss') synth.coin();
      break;
    case 'merge':
      synth.merge(ev.tier);
      break;
    case 'overdrive':
      synth.overdrive();
      break;
    case 'combo':
      synth.combo(ev.chain);
      break;
    case 'coreHit':
      synth.coreHit();
      break;
    case 'waveStart':
      synth.waveStart(ev.isBoss);
      break;
    case 'summon':
      synth.summon();
      break;
    case 'coreDead':
      synth.defeat();
      break;
    case 'victory':
      synth.victory();
      break;
    default:
      break;
  }
}

function effectiveDamage(state: GameState, slot: number): number {
  const u = state.board[slot];
  if (!u) return 0;
  const fam = FAMILIES[u.family];
  return (
    TIER_DMG[u.tier] *
    fam.dmg *
    (1 + 0.2 * (u.tier - 1)) *
    state.synergy.familyMult[u.family] *
    state.synergy.boardMult
  );
}

function boardDps(state: GameState): number {
  let dps = 0;
  for (let i = 0; i < 9; i += 1) {
    const u = state.board[i];
    if (!u) continue;
    const interval = FAMILIES[u.family].interval;
    dps += effectiveDamage(state, i) / interval;
  }
  return dps;
}

export default function App() {
  const storeRef = useRef<GameStore | null>(null);
  if (!storeRef.current) storeRef.current = new GameStore();
  const store = storeRef.current;
  const version = useSyncExternalStore(store.subscribe, store.getVersion);
  const state = store.state;

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dioramaRef = useRef<Diorama | null>(null);
  const clickRef = useRef<(slot: number) => void>(() => {});

  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(synth.muted);
  const [selected, setSelected] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [help, setHelp] = useState(false);

  const selRef = useRef<number | null>(selected);
  const heldRef = useRef<number | null>(held);
  selRef.current = selected;
  heldRef.current = held;

  // ── QA/데모 훅 (스크린샷·자동 테스트용) ─────────────────────
  useEffect(() => {
    const w = window as unknown as { __DM?: unknown };
    w.__DM = {
      store,
      engine,
      startWave: () => store.startWave(),
      summon: (offer: number, slot: number) => store.summon(offer, slot),
      pick: (index: number) => store.pickRelic(index),
      showcase: (spec: [number, string, number][]) => {
        store.state.board = new Array(9).fill(null);
        spec.forEach(([slot, family, tier]) => {
          store.state.board[slot] = { id: 900 + slot, family: family as Family, tier, slot, dealt: 0, cd: 0 };
        });
        store.state.synergy = computeSynergy(store.state);
        store.emit();
      },
      diorama: () => dioramaRef.current,
      gold: (n: number) => {
        store.state.gold = n;
        store.emit();
      },
    };
  }, [store]);

  // ── 3D + 게임 루프 ──────────────────────────────────────────
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const d = new Diorama(el, { onSlotClick: (slot) => clickRef.current(slot) });
    dioramaRef.current = d;
    let raf = 0;
    let last = performance.now();
    // 치명타 히트스톱은 0.25초에 한 번만 — 후반 치명타 연타 때 화면이 뚝뚝 끊겨 보이지 않게
    const CRIT_HITSTOP_COOLDOWN_MS = 250;
    let lastCritStop = -Infinity;
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const st = store.state;
      if (store.hitstop > 0) {
        store.hitstop -= dt;
      } else {
        engine.tick(st, dt);
      }
      const events = store.drain();
      for (const ev of events) {
        handleSound(ev);
        d.handleEvent(ev);
        if (ev.type === 'kill' && ev.kind === 'boss') store.hitstop = 0.14;
        else if (ev.type === 'hit' && ev.crit && now - lastCritStop >= CRIT_HITSTOP_COOLDOWN_MS) {
          store.hitstop = Math.max(store.hitstop, 0.045);
          lastCritStop = now;
        }
        else if (ev.type === 'overdrive') store.hitstop = 0.12;
      }
      if (st.phase === 'battle') store.touch(now);
      d.update(st, dt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      d.dispose();
      dioramaRef.current = null;
    };
  }, [store]);

  // ── 보드 클릭 ───────────────────────────────────────────────
  clickRef.current = (slot: number) => {
    const st = store.state;
    if (st.phase !== 'prep') return;
    const heldIdx = heldRef.current;
    const sel = selRef.current;
    if (heldIdx !== null) {
      if (store.summon(heldIdx, slot)) {
        setHeld(null);
        setSelected(slot);
        synth.init();
      }
      return;
    }
    const unit = st.board[slot];
    if (sel !== null) {
      if (sel === slot) {
        setSelected(null);
        return;
      }
      const selUnit = st.board[sel];
      if (selUnit && unit && selUnit.family === unit.family && selUnit.tier === unit.tier) {
        store.merge(sel, slot);
        setSelected(slot);
        return;
      }
      if (selUnit) {
        store.move(sel, slot);
        setSelected(slot);
        return;
      }
    }
    setSelected(unit ? slot : null);
  };

  // ── 선택 하이라이트 ─────────────────────────────────────────
  useEffect(() => {
    const d = dioramaRef.current;
    if (!d) return;
    const compatible: number[] = [];
    if (held !== null) {
      for (let i = 0; i < 9; i += 1) if (!state.board[i]) compatible.push(i);
    } else if (selected !== null) {
      const selUnit = state.board[selected];
      if (selUnit) {
        for (let i = 0; i < 9; i += 1) {
          const u = state.board[i];
          if (!u) compatible.push(i);
          else if (u.family === selUnit.family && u.tier === selUnit.tier && i !== selected) compatible.push(i);
        }
      }
    }
    d.setSelection(selected, compatible);
  }, [selected, held, version, state]);

  const mute = () => {
    const next = !muted;
    setMuted(next);
    synth.init();
    synth.setMuted(next);
  };

  const startBattle = () => {
    synth.init();
    store.startWave();
    setSelected(null);
    setHeld(null);
  };

  const restart = () => {
    // 다음 판 시드는 현재 시드에서 결정론적으로 파생 — 같은 첫 시드면 재도전 순서도 재현된다
    store.restart(createRng(store.seed).int(1e9));
    setSelected(null);
    setHeld(null);
    setStarted(true);
  };

  const boardCount = state.board.filter(Boolean).length;
  const dps = boardDps(state);
  const corePct = Math.max(0, Math.min(100, (state.coreHp / state.coreMaxHp) * 100));
  const comboLvl = Math.min(1, state.combo / 90);
  const isBossWave = state.wave % 5 === 0;

  return (
    <div className="app">
      <div className="stage" ref={canvasRef} />

      {/* ── 상단 HUD ── */}
      {started && (<header className="hud">
        <div className="hud-left">
          <div className={`chip wave ${isBossWave ? 'danger' : ''}`}>
            <span className="chip-label">WAVE</span>
            <b>{state.wave}</b>
            <span className="chip-tail">/{ACT_WAVES}</span>
            {isBossWave && <em>BOSS</em>}
          </div>
          <div className="relic-row">
            {state.relics.map((id) => (
              <span key={id} className="relic-pill" title={`${RELIC_MAP[id]?.name} — ${RELIC_MAP[id]?.desc}`}>
                {RELIC_MAP[id]?.icon}
              </span>
            ))}
          </div>
        </div>

        <div className="hud-center">
          <div className="mult-box">
            <span className="mult-label">보드 배율</span>
            <b className="mult-value">×{state.synergy.boardMult.toFixed(2)}</b>
            <div className="mult-breakdown">
              <span>라인 {state.synergy.lines.length}</span>
              <span>유물 ×{state.synergy.relicMult.toFixed(2)}</span>
              {state.overdrive > 0 && <span className="hot">초월 ×{state.synergy.overdrive.toFixed(2)}</span>}
            </div>
          </div>
          <div className={`combo ${state.chain > 0 ? 'on' : ''}`}>
            <span className="combo-label">연쇄</span>
            <b>×{state.comboMult.toFixed(2)}</b>
            <div className="combo-bar">
              <i style={{ width: `${comboLvl * 100}%` }} />
            </div>
            {state.chain > 0 && <span className="combo-chain">{state.chain} CHAIN</span>}
          </div>
        </div>

        <div className="hud-right">
          <div className="chip gold">
            <span>🪙</span>
            <b>{Math.floor(state.gold)}</b>
          </div>
          <div className="core">
            <span className="core-label">코어</span>
            <div className="core-bar">
              <i style={{ width: `${corePct}%` }} />
            </div>
            <b>
              {Math.ceil(state.coreHp)}
              <small>/{state.coreMaxHp}</small>
            </b>
          </div>
          <button className="icon-btn" onClick={mute} title="소리" aria-label={muted ? '소리 켜기' : '소리 끄기'}>
            {muted ? '🔇' : '🔊'}
          </button>
          <button className="icon-btn" onClick={() => setHelp((v) => !v)} title="규칙" aria-label="규칙 보기">
            ?
          </button>
        </div>
      </header>)}

      {/* ── 좌측 시너지 패널 ── */}
      {started && (<aside className="side">
        <h3>계열 시너지</h3>
        <ul className="fam-list">
          {FAMILY_ORDER.map((f) => {
            const count = state.synergy.familyCounts[f];
            return (
              <li key={f} className={count > 0 ? 'on' : ''}>
                <span className="fam-icon" style={{ color: FAMILIES[f].cssColor }}>
                  {ICON[f]}
                </span>
                <span className="fam-name">{FAMILIES[f].name}</span>
                <span className="pips">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <i key={n} className={count >= n ? 'fill' : ''} style={count >= n ? { background: FAMILIES[f].cssColor } : undefined} />
                  ))}
                </span>
                <b className="fam-mult">×{state.synergy.familyMult[f].toFixed(2)}</b>
              </li>
            );
          })}
        </ul>
        <h3>라인 빙고</h3>
        {state.synergy.lines.length === 0 ? (
          <p className="dim">가로·세로·대각선 3칸을 같은 계열로 채우면 ×2.2 이상 폭발</p>
        ) : (
          <ul className="line-list">
            {state.synergy.lines.map((l) => (
              <li key={l.index} className={`line-${l.kind}`}>
                <span>{l.label}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="stat-box">
          <div>
            <span>보드 DPS</span>
            <b>{fmt(dps)}</b>
          </div>
          <div>
            <span>최고 한방</span>
            <b>{fmt(state.bestHit)}</b>
          </div>
          <div>
            <span>처치</span>
            <b>{state.kills}</b>
          </div>
        </div>
      </aside>)}

      {/* ── 토스트 ── */}
      {started && <div className="toast">{state.message}</div>}

      {/* ── 하단 독 ── */}
      {started && state.phase === 'prep' && (
        <footer className="dock">
          <div className="dock-left">
            <button className="btn ghost" onClick={() => store.reroll()} disabled={state.gold < 1}>
              🎲 리롤 <b>{1}G</b>
            </button>
            <div className="hint">카드 선택 → 빈 타일 클릭 배치 · 같은 계열 같은 티어끼리 클릭하면 병합</div>
          </div>
          <div className="offers">
            {state.offers.map((o, i) => (
              <button
                key={`${o.family}-${i}`}
                className={`offer ${held === i ? 'held' : ''} ${o.locked ? 'sold' : ''}`}
                style={{ ['--fam' as string]: FAMILIES[o.family].cssColor }}
                disabled={!!o.locked}
                onClick={() => {
                  synth.init();
                  synth.click();
                  setHeld(i);
                  setSelected(null);
                }}
              >
                <span className="offer-icon">{ICON[o.family]}</span>
                <span className="offer-name">{FAMILIES[o.family].name}</span>
                <span className="offer-blurb">{FAMILIES[o.family].blurb}</span>
                <span className="offer-cost">{o.locked ? '배치됨' : `${o.cost}G`}</span>
              </button>
            ))}
          </div>
          <button className="btn primary" onClick={startBattle} disabled={boardCount === 0}>
            전투 시작 ▶
          </button>
        </footer>
      )}

      {started && state.phase === 'battle' && (
        <footer className="dock battle">
          <div className="battle-status">
            <span className="dot" />
            전투 중
            <b>남은 적 {state.enemies.length + state.spawnQueue.length}</b>
          </div>
          <div className="battle-wave">웨이브 {state.wave} · 적 HP 기준 {fmt(state.waveHp)}</div>
        </footer>
      )}

      {/* ── 선택 유닛 정보 ── */}
      {started && selected !== null && state.board[selected] && state.phase === 'prep' && (
        <div className="unit-card" style={{ ['--fam' as string]: FAMILIES[state.board[selected]!.family].cssColor }}>
          <div className="unit-card-head">
            <span>{ICON[state.board[selected]!.family]}</span>
            <b>{FAMILIES[state.board[selected]!.family].name}</b>
            <em>{TIER_NAMES[state.board[selected]!.tier]}</em>
          </div>
          <div className="unit-card-body">
            <span>타격당</span>
            <b>{fmt(effectiveDamage(state, selected))}</b>
            <span>DPS</span>
            <b>{fmt(effectiveDamage(state, selected) / FAMILIES[state.board[selected]!.family].interval)}</b>
          </div>
          <div className="unit-card-actions">
            <button
              className="mini-btn"
              onClick={() => {
                synth.init();
                synth.click();
                store.sell(selected);
                setSelected(null);
              }}
            >
              판매 +{Math.max(1, Math.floor(TIER_VALUE[state.board[selected]!.tier] / 3) + state.board[selected]!.tier - 1)}G
            </button>
            <span className="mini-hint">자리 확보</span>
          </div>
          {state.board[selected]!.tier >= 5 && <div className="unit-card-foot">Ⅴ+Ⅴ 병합 → 초월(보드 배율 +35%)</div>}
        </div>
      )}

      {/* ── 유물 선택 ── */}
      {state.phase === 'relic' && (
        <div className="overlay">
          <div className="modal">
            <h2>유물 선택</h2>
            <p className="modal-sub">웨이브 {state.lastWaveCleared} 클리어 — 하나를 고르세요 (건너뛰면 +3G)</p>
            <div className="relic-grid">
              {state.relicChoices.map((id, i) => {
                const r = RELIC_MAP[id];
                if (!r) return null;
                const meta = RARITY_META[r.rarity];
                return (
                  <button
                    key={id}
                    className="relic-card"
                    style={{ ['--rar' as string]: meta.css, ['--glow' as string]: meta.glow }}
                    onClick={() => {
                      synth.init();
                      synth.merge(4);
                      store.pickRelic(i);
                    }}
                  >
                    <span className="relic-rarity">{meta.name}</span>
                    <span className="relic-icon">{r.icon}</span>
                    <b>{r.name}</b>
                    <p>{r.desc}</p>
                    <code>{r.stat}</code>
                  </button>
                );
              })}
            </div>
            <button className="btn ghost skip" onClick={() => store.skipRelic()}>
              건너뛰기 (+3G)
            </button>
          </div>
        </div>
      )}

      {/* ── 시작 화면 ── */}
      {!started && (
        <div className="overlay start">
          <div className="title-block">
            <span className="kicker">A안 프로토타입 · THREE.JS 3D DIORAMA</span>
            <h1>
              디오라마 <span>머지</span> 디펜스
            </h1>
            <p className="tagline">합성으로 티어를 올리고, 3×3 라인 빌드로 배율을 터뜨려 보스를 밀어내세요.</p>
            <ul className="rules">
              <li>
                <b>1</b> 골드로 유닛을 소환해 3×3 보드에 배치
              </li>
              <li>
                <b>2</b> 같은 계열·같은 티어 2기를 클릭하면 <em>병합</em> → 상위 티어
              </li>
              <li>
                <b>3</b> 한 줄 3칸을 같은 계열로 채우면 <em>라인 빙고 ×2.2+</em>
              </li>
              <li>
                <b>4</b> 전투는 자동. 연쇄가 쌓이면 배율이 실시간으로 폭발
              </li>
            </ul>
            <button
              className="btn primary big"
              onClick={() => {
                synth.init();
                setStarted(true);
              }}
            >
              게임 시작 ▶
            </button>
            <p className="seed">시드 {state.seed} · 15웨이브 · 매 5웨이브 보스</p>
            <p className="legal">
              <a href="/privacy.html">개인정보처리방침</a>
            </p>
            <AdSlot className="ad-slot-start" />
          </div>
        </div>
      )}

      {/* ── 종료 화면 ── */}
      {(state.phase === 'gameover' || state.phase === 'victory') && (
        <div className="overlay">
          <div className={`modal end ${state.phase}`}>
            <h2>{state.phase === 'victory' ? 'ACT 1 클리어' : '코어 붕괴'}</h2>
            <p className="modal-sub">
              웨이브 {state.wave} · 처치 {state.kills} · 최고 한방 {fmt(state.bestHit)}
            </p>
            <div className="end-stats">
              <div>
                <span>보드 배율</span>
                <b>×{state.synergy.boardMult.toFixed(2)}</b>
              </div>
              <div>
                <span>총 피해</span>
                <b>{fmt(state.totalDamage)}</b>
              </div>
              <div>
                <span>유물</span>
                <b>{state.relics.length}</b>
              </div>
            </div>
            <button className="btn primary" onClick={restart}>
              다시 도전
            </button>
            <AdSlot className="ad-slot-end" />
          </div>
        </div>
      )}

      {/* ── 도움말 ── */}
      {help && (
        <div className="overlay help" onClick={() => setHelp(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>규칙 & 조작</h2>
            <ul className="help-list">
              <li>
                <b>소환</b> 카드 선택 후 빈 타일 클릭 (3G)
              </li>
              <li>
                <b>병합</b> 같은 계열·같은 티어 유닛 두 개를 차례로 클릭 → 티어 +1
              </li>
              <li>
                <b>초월</b> Ⅴ+Ⅴ 병합 → 보드 배율 +35% (자리 하나 비움, 파밍용)
              </li>
              <li>
                <b>이동</b> 유닛 선택 후 빈 타일 클릭
              </li>
              <li>
                <b>판매</b> 유닛 선택 후 카드의 판매 버튼 (보드가 꽉 막혔을 때 자리 확보)
              </li>
              <li>
                <b>라인 빙고</b> 가로/세로/대각 3칸 같은 계열 ×2.2 · 같은 역할군 ×1.55 · 같은 티어 ×1.35 (중첩 곱연산)
              </li>
              <li>
                <b>연쇄</b> 1.5초 안에 다음 타격이 들어가면 게이지가 쌓여 최대 ×4.6
              </li>
              <li>
                <b>코어</b> 적이 코어에 닿으면 피해. 수호기사가 피해를 6%씩 감소
              </li>
            </ul>
            <button className="btn ghost" onClick={() => setHelp(false)}>
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
