// ─────────────────────────────────────────────────────────────
// 게임 엔진 (헤드리스 가능) — React/Three 없이도 그대로 시뮬레이션된다.
// 모든 판정·피해·경제는 여기서만 일어나고, 3D 레이어는 state를 읽어 연출만 한다.
// ─────────────────────────────────────────────────────────────
import type {
  BoardUnit,
  Enemy,
  EnemyKind,
  Family,
  GameEvent,
  GameState,
  Offer,
  RelicDef,
} from './types';
import {
  ACT_WAVES,
  BOARD_SIZE,
  ENEMY_MULT,
  FAMILIES,
  FAMILY_ORDER,
  MAX_TIER,
  RARITY_META,
  RARITY_TABLE,
  RELIC_MAP,
  RELICS,
  START_CORE_HP,
  START_GOLD,
  TIER_DMG,
  TIER_VALUE,
  wavePlan,
} from './data';
import { computeSynergy, hasRelic, rerollCost, summonCost } from './synergy';
import { createRng, type Rng } from './rng';

export const ENEMY_STOP_Z = 3.5;
export const ENEMY_SPAWN_Z = -9.0;
/** 유닛 사거리 — 이 거리 밖의 적은 아직 쏘지 않는다(적이 걸어 들어오는 연출 확보) */
export const UNIT_RANGE = 5.2;
export const COMBO_WINDOW = 1.5;

let unitId = 1;
let enemyId = 1;
let projId = 1;

/** slot → 월드 좌표 (3D 레이어와 동일 규칙) */
export function slotPosition(slot: number): { x: number; z: number } {
  const col = slot % 3;
  const row = Math.floor(slot / 3);
  return { x: (col - 1) * 2.15, z: (row - 1) * 2.15 };
}

interface RngHolder {
  rngState: number;
}

function withRng<T>(state: RngHolder, fn: (rng: Rng) => T): T {
  const rng = createRng(state.rngState);
  const out = fn(rng);
  state.rngState = rng.state;
  return out;
}

export function newGame(seed: number): GameState {
  const state: GameState = {
    phase: 'prep',
    wave: 1,
    gold: START_GOLD,
    coreHp: START_CORE_HP,
    coreMaxHp: START_CORE_HP,
    board: new Array<BoardUnit | null>(BOARD_SIZE).fill(null),
    offers: [],
    rerolls: 0,
    relics: [],
    enemies: [],
    projectiles: [],
    events: [],
    seed,
    rngState: seed >>> 0,
    offerSeed: (seed * 2654435761) >>> 0,
    battleTime: 0,
    combo: 0,
    comboTimer: 0,
    comboMult: 1,
    chain: 0,
    kills: 0,
    spawnQueue: [],
    spawnTimer: 0,
    spawnInterval: 1,
    waveHp: 0,
    bossPending: false,
    synergy: computeSynergy({ relics: [], board: [], overdrive: 0 }),
    heldOffer: null,
    selectedSlot: null,
    lastWaveCleared: 0,
    totalDamage: 0,
    bestHit: 0,
    relicChoices: [],
    slowTimer: 0,
    mirrorUsed: 0,
    overdrive: 0,
    message: 'Ⅰ·Ⅱ 티어를 모아 Ⅲ 티어를 만들고, 3×3 라인을 같은 계열로 채워 배율을 터뜨리세요.',
  };
  rollOffers(state, true);
  state.synergy = computeSynergy(state);
  return state;
}

export function resetIds() {
  unitId = 1;
  enemyId = 1;
  projId = 1;
}

function push(state: GameState, ev: GameEvent) {
  if (state.events.length < 300) state.events.push(ev);
}

// ── 상점 / 소환 ────────────────────────────────────────────────
export function rollOffers(state: GameState, free = false) {
  if (!free && state.gold < rerollCost(state)) {
    state.message = '골드가 부족합니다.';
    return;
  }
  if (!free) {
    state.gold -= rerollCost(state);
    state.rerolls += 1;
    push(state, { type: 'reroll' });
  }
  const cost = summonCost(state);
  const next: Offer[] = [];
  // 상점 바이어스: 보드에 이미 있는 계열이 55% 확률로 등장 → 빌드가 수렴해 병합이 막히지 않는다.
  const owned = FAMILY_ORDER.filter((f) => state.board.some((u) => u && u.family === f));
  withRng(state, (rng) => {
    for (let i = 0; i < 3; i += 1) {
      const useOwned = owned.length > 0 && rng.next() < 0.55;
      const family = useOwned ? (rng.pick(owned) as Family) : (rng.pick(FAMILY_ORDER) as Family);
      next.push({ family, cost });
    }
  });
  state.offers = next;
}

export function summon(state: GameState, offerIndex: number, slot: number): boolean {
  const offer = state.offers[offerIndex];
  if (!offer || offer.locked) return false;
  if (state.board[slot]) return false;
  if (state.gold < offer.cost) {
    state.message = '골드가 부족합니다. (적을 처치해 벌어오세요)';
    return false;
  }
  state.gold -= offer.cost;
  const unit: BoardUnit = { id: unitId++, family: offer.family, tier: 1, slot, dealt: 0, cd: 0 };
  state.board[slot] = unit;
  offer.locked = true;
  state.selectedSlot = slot;
  state.heldOffer = null;
  push(state, { type: 'summon', slot, family: unit.family });
  state.synergy = computeSynergy(state);
  state.message = `${FAMILIES[unit.family].name} Ⅰ 소환 완료`;
  return true;
}

/** 같은 계열·같은 티어 2기 병합 (from → to 로 흡수) */
export function merge(state: GameState, fromSlot: number, toSlot: number): boolean {
  const a = state.board[fromSlot];
  const b = state.board[toSlot];
  if (!a || !b || fromSlot === toSlot) return false;
  if (a.family !== b.family || a.tier !== b.tier) {
    state.message = '같은 계열·같은 티어만 병합됩니다.';
    return false;
  }
  if (b.tier >= MAX_TIER) {
    // Ⅴ+Ⅴ = 초월(OVERDRIVE): 보드 배율 영구 +35%, 자리 하나가 빈다
    state.overdrive += 1;
    state.board[fromSlot] = null;
    push(state, { type: 'overdrive', slot: toSlot });
    state.selectedSlot = toSlot;
    state.message = `초월! 보드 배율 +35% (스택 ${state.overdrive})`;
  } else {
    let gain = 1;
    if (hasRelic(state, 'twin_mirror') && state.mirrorUsed < 1) {
      gain = 2;
      state.mirrorUsed += 1;
    }
    b.tier = Math.min(MAX_TIER, b.tier + gain);
    b.dealt = 0;
    state.board[fromSlot] = null;
    push(state, { type: 'merge', slot: toSlot, tier: b.tier, family: b.family });
    state.selectedSlot = toSlot;
    state.message = `${FAMILIES[b.family].name} ${b.tier === MAX_TIER ? 'Ⅴ' : b.tier} 승급`;
  }
  state.synergy = computeSynergy(state);
  return true;
}

/** 판매: 자리 확보 + 골드 환급 (머지 락 해소용) */
export function sell(state: GameState, slot: number): boolean {
  const u = state.board[slot];
  if (!u) return false;
  const refund = Math.max(1, Math.floor(TIER_VALUE[u.tier] / 3) + (u.tier - 1));
  state.gold += refund;
  state.board[slot] = null;
  state.synergy = computeSynergy(state);
  state.message = `${FAMILIES[u.family].name} 판매 +${refund}G`;
  push(state, { type: 'summon', slot, family: u.family });
  return true;
}

export function moveUnit(state: GameState, fromSlot: number, toSlot: number): boolean {
  if (fromSlot === toSlot) return false;
  const a = state.board[fromSlot];
  if (!a) return false;
  const b = state.board[toSlot];
  state.board[toSlot] = a;
  state.board[fromSlot] = b ?? null;
  if (b) b.slot = fromSlot;
  a.slot = toSlot;
  state.synergy = computeSynergy(state);
  state.selectedSlot = toSlot;
  push(state, { type: 'merge', slot: toSlot, tier: a.tier, family: a.family });
  return true;
}

// ── 전투 ──────────────────────────────────────────────────────
function spawnEnemy(state: GameState, kind: EnemyKind, plan: ReturnType<typeof wavePlan>) {
  const meta = ENEMY_MULT[kind];
  const rng = createRng(state.rngState ^ (enemyId * 7919 + state.wave * 31));
  const x = (rng.next() - 0.5) * 9.5;
  const hp = plan.hp * meta.hp * (kind === 'boss' ? 1 + state.wave * 0.08 : 1);
  state.enemies.push({
    id: enemyId++,
    kind,
    hp,
    maxHp: hp,
    x,
    z: ENEMY_SPAWN_Z,
    speed: plan.speed * meta.speed,
    dmg: meta.dmg * (1 + state.wave * 0.06),
    ranged: kind === 'boss',
    attackCd: 0,
    gold: meta.gold,
    hitFlash: 0,
  });
  state.rngState = rng.state;
}

export function startWave(state: GameState) {
  if (state.phase !== 'prep') return;
  const plan = wavePlan(state.wave);
  state.phase = 'battle';
  state.battleTime = 0;
  state.waveHp = plan.hp;
  state.spawnInterval = plan.interval;
  state.spawnTimer = 0.35;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMult = 1;
  state.chain = 0;
  state.slowTimer = hasRelic(state, 'sand_hourglass') ? 4 : 0;
  state.enemies = [];
  state.projectiles = [];
  state.mirrorUsed = 0;

  const queue: EnemyKind[] = [];
  const grunts = plan.count;
  for (let i = 0; i < grunts; i += 1) {
    const roll = (state.wave * 13 + i * 7) % 10;
    if (plan.isBoss && i === grunts - 1) queue.push('boss');
    else if (state.wave >= 3 && roll === 0) queue.push('tank');
    else if (state.wave >= 2 && roll <= 3) queue.push('fast');
    else queue.push('grunt');
  }
  if (plan.isBoss && !queue.includes('boss')) queue.push('boss');
  state.spawnQueue = queue;
  state.synergy = computeSynergy(state);
  push(state, { type: 'waveStart', wave: state.wave, isBoss: plan.isBoss });
  state.message = plan.isBoss ? `웨이브 ${state.wave} — 보스 출현!` : `웨이브 ${state.wave} 시작`;
}

function unitDamage(state: GameState, unit: BoardUnit, target: Enemy): { damage: number; crit: boolean } {
  const fam = FAMILIES[unit.family];
  const base = TIER_DMG[unit.tier] * fam.dmg * (1 + 0.2 * (unit.tier - 1));
  const famMult = state.synergy.familyMult[unit.family];
  const relicMult =
    (hasRelic(state, 'berserk_sigil') ? 1.18 : 1) *
    (hasRelic(state, 'dragon_heart') ? 1.6 : 1) *
    (hasRelic(state, 'rune_etch') && unit.family === 'arcane' ? 1.45 : 1) *
    (hasRelic(state, 'heavy_hammer') && unit.tier <= 2 ? 1.35 : 1);

  let crit = false;
  let critMult = 1;
  if (fam.critChance) {
    // 결정론 유지: 적 id·전투 시간 기반 해시로 치명타 판정
    const h = Math.abs(Math.sin(target.id * 12.9898 + state.battleTime * 78.233) * 43758.5453) % 1;
    if (h < fam.critChance) {
      crit = true;
      critMult = fam.critMult ?? 2;
    }
  }
  const damage = base * famMult * state.synergy.boardMult * relicMult * state.comboMult * critMult;
  return { damage, crit };
}

function applyDamage(state: GameState, enemy: Enemy, damage: number, family: Family, crit: boolean, tier: number) {
  enemy.hp -= damage;
  enemy.hitFlash = 1;
  state.totalDamage += damage;
  if (damage > state.bestHit) state.bestHit = damage;
  push(state, { type: 'hit', x: enemy.x, z: enemy.z, amount: damage, family, crit, tier });
  if (enemy.hp <= 0) {
    const idx = state.enemies.indexOf(enemy);
    if (idx >= 0) state.enemies.splice(idx, 1);
    const gold = enemy.gold + (hasRelic(state, 'greed_coin') ? 1 : 0);
    state.gold += gold;
    state.kills += 1;
    push(state, { type: 'kill', x: enemy.x, z: enemy.z, gold, kind: enemy.kind });
  }
}

function fireUnit(state: GameState, unit: BoardUnit): boolean {
  if (state.enemies.length === 0) return false;
  const fam = FAMILIES[unit.family];
  const from = slotPosition(unit.slot);
  let target: Enemy | null = null;
  let bestZ = -Infinity;
  for (const e of state.enemies) {
    if (Math.hypot(e.x - from.x, e.z - from.z) > UNIT_RANGE) continue;
    if (e.z > bestZ) {
      bestZ = e.z;
      target = e;
    }
  }
  if (!target) return false;
  const { damage, crit } = unitDamage(state, unit, target);
  state.projectiles.push({
    id: projId++,
    fromX: from.x,
    fromZ: from.z,
    toEnemyId: target.id,
    tx: target.x,
    tz: target.z,
    t: 0,
    travel: fam.travel,
    damage,
    family: unit.family,
    crit,
  });
  unit.dealt += damage;
  state.combo += hasRelic(state, 'ember_relic') ? 1.5 : 1;
  state.comboTimer = COMBO_WINDOW;
  state.comboMult = 1 + Math.min(state.combo, 90) * 0.04;
  const chain = Math.floor(state.combo / 10);
  if (chain > state.chain) {
    state.chain = chain;
    push(state, { type: 'combo', chain });
  }
  return true;
}

export function tick(state: GameState, dtRaw: number) {
  const dt = Math.min(Math.max(dtRaw, 0), 0.05);
  if (state.phase !== 'battle') {
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) {
        state.combo = 0;
        state.comboMult = 1;
        state.chain = 0;
      }
    }
    return;
  }
  state.battleTime += dt;
  if (state.slowTimer > 0) state.slowTimer -= dt;
  const slowFactor = state.slowTimer > 0 ? 0.55 : 1;

  if (state.spawnQueue.length > 0) {
    state.spawnTimer -= dt;
    while (state.spawnQueue.length > 0 && state.spawnTimer <= 0) {
      const kind = state.spawnQueue.shift() as EnemyKind;
      spawnEnemy(state, kind, wavePlan(state.wave));
      state.spawnTimer += state.spawnInterval;
    }
  }

  const aegisCount = state.board.filter((u) => u && u.family === 'aegis').length;
  const coreMitigation = Math.max(0.42, 1 - 0.06 * aegisCount);
  for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
    const e = state.enemies[i];
    e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
    if (e.z < ENEMY_STOP_Z) {
      e.z += e.speed * slowFactor * dt;
    } else if (e.ranged) {
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd = 1.35;
        state.coreHp -= e.dmg * coreMitigation;
        push(state, { type: 'coreHit', amount: e.dmg * coreMitigation });
        if (state.coreHp <= 0) {
          state.coreHp = 0;
          state.phase = 'gameover';
          push(state, { type: 'coreDead' });
          state.message = `코어가 무너졌습니다. 웨이브 ${state.wave}에서 패배.`;
          return;
        }
      }
    } else {
      state.coreHp -= e.dmg * coreMitigation;
      push(state, { type: 'coreHit', amount: e.dmg * coreMitigation });
      state.enemies.splice(i, 1);
      if (state.coreHp <= 0) {
        state.coreHp = 0;
        state.phase = 'gameover';
        push(state, { type: 'coreDead' });
        state.message = `코어가 무너졌습니다. 웨이브 ${state.wave}에서 패배.`;
        return;
      }
    }
  }

  for (const unit of state.board) {
    if (!unit) continue;
    const fam = FAMILIES[unit.family];
    const interval = fam.interval * (hasRelic(state, 'silver_quiver') && unit.family === 'arrow' ? 0.77 : 1);
    unit.cd -= dt;
    if (unit.cd <= 0 && state.enemies.length > 0) {
      const fired = fireUnit(state, unit);
      unit.cd = fired ? interval : 0.1;
    }
  }

  for (let i = state.projectiles.length - 1; i >= 0; i -= 1) {
    const p = state.projectiles[i];
    p.t += dt;
    const target = state.enemies.find((e) => e.id === p.toEnemyId);
    if (target) {
      p.tx = target.x;
      p.tz = target.z;
    }
    if (p.t >= p.travel) {
      state.projectiles.splice(i, 1);
      if (!target) continue;
      applyDamage(state, target, p.damage, p.family, p.crit, 1);
      if (FAMILIES[p.family].splash) {
        for (const other of [...state.enemies]) {
          if (other.id === target.id) continue;
          const d = Math.hypot(other.x - target.x, other.z - target.z);
          if (d <= 2.4) applyDamage(state, other, p.damage * 0.495, p.family, false, 1);
        }
      }
    }
  }

  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboMult = 1;
      state.chain = 0;
    }
  }

  if (state.spawnQueue.length === 0 && state.enemies.length === 0 && state.phase === 'battle') {
    endWave(state);
  }
}

function endWave(state: GameState) {
  const reward = 4 + state.wave;
  state.gold += reward;
  state.lastWaveCleared = state.wave;
  push(state, { type: 'waveClear', wave: state.wave });
  if (state.wave >= ACT_WAVES) {
    state.phase = 'victory';
    state.message = 'ACT 1 클리어! 보스 웨이브까지 방어했습니다.';
    push(state, { type: 'victory' });
    return;
  }
  const choices = rollRelics(state);
  if (choices.length === 0) {
    // 모든 유물을 보유한 경우: 선택지가 없으므로 즉시 다음 웨이브로 (교착 방지)
    state.gold += 5;
    state.wave += 1;
    state.phase = 'prep';
    state.mirrorUsed = 0;
    rollOffers(state, true);
    state.message = `웨이브 ${state.lastWaveCleared} 클리어! 보유 유물 완비 — +${reward + 5}G`;
    return;
  }
  state.phase = 'relic';
  state.message = `웨이브 ${state.wave} 클리어! +${reward}G — 유물을 선택하세요`;
  state.relicChoices = choices;
}

function rarityRoll(rng: Rng, wave: number) {
  const band = RARITY_TABLE.find((b) => wave <= b.upto) ?? RARITY_TABLE[RARITY_TABLE.length - 1];
  const entries = Object.entries(band.w) as [keyof typeof RARITY_META, number][];
  return rng.weighted(entries, (e) => e[1])[0];
}

export function rollRelics(state: GameState): string[] {
  return withRng(state, (rng) => {
    const picked: string[] = [];
    const pool = RELICS.filter((r) => !state.relics.includes(r.id));
    let guard = 0;
    while (picked.length < 3 && pool.length > 0 && guard < 60) {
      guard += 1;
      const rarity = rarityRoll(rng, state.wave);
      const candidates = pool.filter((r) => r.rarity === rarity);
      const chosen = candidates.length > 0 ? rng.pick(candidates) : rng.pick(pool);
      if (!picked.includes(chosen.id)) picked.push(chosen.id);
    }
    return picked;
  });
}

export function applyRelic(state: GameState, relic: RelicDef) {
  state.relics.push(relic.id);
  if (relic.id === 'wall_oath') {
    state.coreMaxHp += 8;
    state.coreHp = Math.min(state.coreMaxHp, state.coreHp + 8);
  }
  if (relic.id === 'dragon_heart') {
    state.coreMaxHp = Math.max(6, state.coreMaxHp - 4);
    state.coreHp = Math.min(state.coreHp, state.coreMaxHp);
  }
  state.synergy = computeSynergy(state);
}

export function pickRelic(state: GameState, index: number) {
  if (state.phase !== 'relic') return;
  const id = state.relicChoices[index];
  if (!id) return;
  const relic = RELIC_MAP[id];
  if (!relic) return;
  applyRelic(state, relic);
  state.relicChoices = [];
  state.wave += 1;
  state.phase = 'prep';
  state.mirrorUsed = 0;
  state.combo = 0;
  state.comboMult = 1;
  rollOffers(state, true);
  state.message = `${relic.name} 획득 — 웨이브 ${state.wave} 준비`;
}

export function skipRelic(state: GameState) {
  if (state.phase !== 'relic') return;
  state.gold += 3;
  state.relicChoices = [];
  state.wave += 1;
  state.phase = 'prep';
  state.mirrorUsed = 0;
  rollOffers(state, true);
  state.message = '유물을 건너뛰고 +3G';
}
