// ─────────────────────────────────────────────────────────────
// 헤드리스 밸런스 시뮬레이터
//   npm run sim
// 브라우저 없이 엔진만 돌려 (1) 코어 루프가 교착 없이 15웨이브를 진행하는지,
// (2) 골드/티어/배율 곡선이 의도대로 성장하는지, (3) 승률이 20~80% 밴드에 있는지 확인한다.
// ─────────────────────────────────────────────────────────────
import type { BoardUnit, Family, GameState } from '../src/game/types';
import * as engine from '../src/game/engine';
import { FAMILIES, TIER_DMG } from '../src/game/data';
import { computeSynergy } from '../src/game/synergy';
import { createRng, type Rng } from '../src/game/rng';

let botRng: Rng = createRng(1);

interface RunResult {
  seed: number;
  wave: number;
  won: boolean;
  maxTier: number;
  boardCount: number;
  boardMult: number;
  lineCount: number;
  bestHit: number;
  totalDamage: number;
  gold: number;
  relics: number;
  phase: string;
  coreLost: number;
  dpsTrace: number[];
}

function counts(state: GameState): Record<Family, number> {
  const c: Record<Family, number> = { blade: 0, arrow: 0, arcane: 0, aegis: 0, dagger: 0, spirit: 0 };
  for (const u of state.board) if (u) c[u.family] += 1;
  return c;
}

function firstEmpty(state: GameState): number {
  for (let i = 0; i < 9; i += 1) if (!state.board[i]) return i;
  return -1;
}

function pickVictim(state: GameState): number {
  const c = counts(state);
  const order = Object.entries(c)
    .filter(([, n]) => n > 0)
    .sort((a, b) => a[1] - b[1]);
  const weakest = order[0]?.[0] as Family | undefined;
  for (let i = 0; i < 9; i += 1) {
    const u = state.board[i];
    if (u && u.family === weakest && u.tier <= 2) return i;
  }
  for (let i = 0; i < 9; i += 1) {
    const u = state.board[i];
    if (u && u.tier <= 2) return i;
  }
  return -1;
}

function mergeAll(state: GameState) {
  let merged = true;
  let guard = 0;
  while (merged && guard < 60) {
    guard += 1;
    merged = false;
    for (let i = 0; i < 9 && !merged; i += 1) {
      const a = state.board[i];
      if (!a) continue;
      for (let j = i + 1; j < 9; j += 1) {
        const b = state.board[j];
        if (!b) continue;
        if (a.family === b.family && a.tier === b.tier) {
          engine.merge(state, j, i);
          merged = true;
          break;
        }
      }
    }
  }
}

/** 3개 계열을 각각 한 줄(row)에 배치 — 라인 빙고를 노리는 배치 전략 */
function arrange(state: GameState, priority: Family[]) {
  const units = state.board.filter((u): u is NonNullable<typeof u> => !!u);
  const sorted = [...units].sort((a, b) => {
    const ra = priority.indexOf(a.family);
    const rb = priority.indexOf(b.family);
    if (ra !== rb) return ra - rb;
    return b.tier - a.tier;
  });
  const next: (BoardUnit | null)[] = new Array(9).fill(null);
  sorted.forEach((u, i) => {
    next[i] = u;
  });
  next.forEach((u, i) => {
    state.board[i] = u;
    if (u) u.slot = i;
  });
  const { computeSynergy: cs } = { computeSynergy };
  state.synergy = cs(state);
}

function priorities(state: GameState): Family[] {
  const c = counts(state);
  return (Object.entries(c) as [Family, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([f]) => f);
}

function prep(state: GameState) {
  const prio = priorities(state);
  let rerollStreak = 0;
  for (let step = 0; step < 120; step += 1) {
    mergeAll(state);
    arrange(state, priorities(state));
    let empty = firstEmpty(state);
    if (empty < 0) {
      const victim = pickVictim(state);
      if (victim < 0) break;
      engine.sell(state, victim);
      arrange(state, priorities(state));
      rerollStreak = 0;
      continue;
    }
    const p = priorities(state);
    const target = p.length < 3 ? null : p.slice(0, 3);
    let idx = -1;
    let bestScore = -Infinity;
    state.offers.forEach((o, i) => {
      if (o.locked) return;
      let score = counts(state)[o.family] * 3;
      if (target && !target.includes(o.family)) score -= 8;
      if (!target && p.length >= 3 && !p.includes(o.family)) score -= 4;
      score += botRng.next() * 0.5;
      if (score > bestScore) {
        bestScore = score;
        idx = i;
      }
    });
    if (idx >= 0 && state.gold >= state.offers[idx].cost) {
      engine.summon(state, idx, firstEmpty(state));
      arrange(state, priorities(state));
      rerollStreak = 0;
      continue;
    }
    if (state.gold >= 6 && rerollStreak < 10) {
      engine.rollOffers(state);
      rerollStreak += 1;
      continue;
    }
    break;
  }
  void prio;
}

function dpsOf(state: GameState): number {
  let dps = 0;
  for (const u of state.board) {
    if (!u) continue;
    const fam = FAMILIES[u.family];
    const dmg = TIER_DMG[u.tier] * fam.dmg * (1 + 0.2 * (u.tier - 1)) * state.synergy.familyMult[u.family] * state.synergy.boardMult;
    dps += dmg / fam.interval;
  }
  return dps;
}

function runOne(seed: number, verbose = false): RunResult {
  engine.resetIds();
  botRng = createRng((seed * 2654435761) >>> 0);
  const state = engine.newGame(seed);
  const dpsTrace: number[] = [];
  let steps = 0;

  while (state.phase !== 'gameover' && state.phase !== 'victory' && steps < 15 * 6) {
    steps += 1;
    if (state.phase === 'prep') {
      prep(state);
      dpsTrace.push(dpsOf(state));
      if (verbose) {
        const tiers = state.board.filter(Boolean).map((u) => u!.tier);
        console.log(
          `  W${String(state.wave).padStart(2)} gold=${Math.floor(state.gold).toString().padStart(3)} board=${tiers.length} tiers=[${tiers.join(',')}] dps=${dpsOf(state).toFixed(0)} boardMult=×${state.synergy.boardMult.toFixed(2)} lines=${state.synergy.lines.length} relics=${state.relics.length}`,
        );
      }
      engine.startWave(state);
      continue;
    }
    if (state.phase === 'battle') {
      let guard = 0;
      while (state.phase === 'battle' && guard < 60 * 180) {
        engine.tick(state, 1 / 60);
        guard += 1;
      }
      if (guard >= 60 * 180) throw new Error(`wave ${state.wave} stalled (seed ${seed})`);
      if (verbose) console.log(`      → battle end phase=${state.phase} core=${state.coreHp.toFixed(1)} t=${(guard / 60).toFixed(1)}s kills=${state.kills}`);
      continue;
    }
    if (state.phase === 'relic') {
      engine.pickRelic(state, 0);
    }
  }

  if (verbose) console.log(`  [loop exit] phase=${state.phase} wave=${state.wave} steps=${steps} core=${state.coreHp.toFixed(1)}`);
  const tiers = state.board.filter(Boolean).map((u) => u!.tier);
  return {
    seed,
    wave: state.wave,
    won: state.phase === 'victory',
    phase: state.phase,
    maxTier: tiers.length ? Math.max(...tiers) : 0,
    boardCount: tiers.length,
    boardMult: state.synergy.boardMult,
    lineCount: state.synergy.lines.length,
    bestHit: state.bestHit,
    totalDamage: state.totalDamage,
    gold: state.gold,
    relics: state.relics.length,
    coreLost: Math.round(state.coreMaxHp - state.coreHp),
    dpsTrace,
  };
}

const seeds = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010, 1111, 1212];
const results: RunResult[] = [];
console.log('=== 디오라마 머지 디펜스 — 헤드리스 밸런스 시뮬 ===');
console.log(`시드 ${seeds.length}개, 정책: 계열 집중 소환 → 즉시 병합 → 유물 1번 픽\n`);

console.log('[상세 추적 seed=101]');
runOne(101, true);
console.log('');

for (const s of seeds) {
  try {
    results.push(runOne(s));
  } catch (err) {
    console.error(`seed ${s}: ${(err as Error).message}`);
  }
}

const wins = results.filter((r) => r.won).length;
const avg = (fn: (r: RunResult) => number) => results.reduce((a, r) => a + fn(r), 0) / Math.max(1, results.length);
const waves = results.map((r) => r.wave);

console.log('[요약]');
console.table(
  results.map((r) => ({
    seed: r.seed,
    도달웨이브: r.wave,
    종료: r.phase,
    승리: r.won ? '✔' : '',
    최고티어: r.maxTier,
    보드: r.boardCount,
    라인: r.lineCount,
    보드배율: `×${r.boardMult.toFixed(2)}`,
    최고한방: Math.round(r.bestHit),
    총피해: Math.round(r.totalDamage),
    코어피해: r.coreLost,
  })),
);
console.log(`승률 ${wins}/${results.length} (${((wins / results.length) * 100).toFixed(0)}%)`);
console.log(`평균 도달 웨이브 ${avg((r) => r.wave).toFixed(1)} / 15 (최소 ${Math.min(...waves)}, 최대 ${Math.max(...waves)})`);
console.log(`평균 최고 티어 ${avg((r) => r.maxTier).toFixed(2)}, 평균 보드 배율 ×${avg((r) => r.boardMult).toFixed(2)}`);

// ── 불변식 검증 ───────────────────────────────────────────────
const st = engine.newGame(777);
let invariantOk = true;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    invariantOk = false;
    console.error(`  ✗ ${msg}`);
  }
};

for (let w = 0; w < 3; w += 1) {
  prep(st);
  check(st.gold >= 0, '골드 음수');
  check(st.coreHp > 0 && st.coreHp <= st.coreMaxHp, '코어 HP 범위 이탈');
  engine.startWave(st);
  let guard = 0;
  while (st.phase === 'battle' && guard < 60 * 200) {
    engine.tick(st, 1 / 60);
    guard += 1;
  }
  check(st.phase === 'relic' || st.phase === 'victory', `웨이브 ${st.wave} 종료 실패 (phase=${st.phase})`);
  if (st.phase === 'relic') engine.pickRelic(st, 0);
}

// 병합 규칙 검증
const t = engine.newGame(999);
t.gold = 99;
engine.summon(t, 0, 0);
engine.summon(t, 1, 1);
// 같은 계열이 나올 때까지 리롤해 병합 검증
let merged = false;
for (let attempt = 0; attempt < 40 && !merged; attempt += 1) {
  engine.rollOffers(t);
  const fam = t.offers[0].family;
  const b0 = t.board[0];
  if (!b0) break;
  const slot = t.board.findIndex((u) => !u);
  if (slot < 0) break;
  engine.summon(t, 0, slot);
  const u = t.board[slot];
  if (u && u.family === b0.family && u.tier === b0.tier) {
    engine.merge(t, slot, 0);
    merged = t.board[0]?.tier === 2;
  } else if (u) {
    // 다른 계열이면 치워서 재시도
    t.board[slot] = null;
  }
  void fam;
}
check(merged, '동일 계열·티어 병합이 티어를 올리지 못함');

// 라인 빙고 검증: 3×3 첫 줄을 같은 계열로
const lb = engine.newGame(1234);
for (let i = 0; i < 3; i += 1) {
  lb.board[i] = { id: 900 + i, family: 'blade', tier: 2, slot: i, dealt: 0, cd: 0 };
}
const rep = computeSynergy(lb);
check(rep.lines.length >= 1, '동일 계열 3칸 라인이 빙고로 잡히지 않음');
check(rep.lineMult >= 2.19, `라인 배율 계산 오류 (${rep.lineMult})`);

console.log(`\n불변식 검증: ${invariantOk ? '통과 ✔' : '실패 ✗'}`);
if (!invariantOk) throw new Error('불변식 검증 실패');