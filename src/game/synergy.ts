import type { Family, GameState, LineResult, RoleGroup, SynergyReport } from './types';
import { BOARD_SIZE, FAMILIES, FAMILY_ORDER, FAMILY_SYNERGY, LINE_FAMILY_FACTOR, LINE_ROLE_FACTOR, LINE_TIER_FACTOR } from './data';

export const LINES: { cells: number[]; name: string }[] = [
  { cells: [0, 1, 2], name: '윗줄' },
  { cells: [3, 4, 5], name: '가운데줄' },
  { cells: [6, 7, 8], name: '아랫줄' },
  { cells: [0, 3, 6], name: '왼쪽열' },
  { cells: [1, 4, 7], name: '중앙열' },
  { cells: [2, 5, 8], name: '오른쪽열' },
  { cells: [0, 4, 8], name: '대각선 ↘' },
  { cells: [2, 4, 6], name: '대각선 ↙' },
];

function familyMultFor(count: number): number {
  let mult = FAMILY_SYNERGY[0].mult;
  for (const s of FAMILY_SYNERGY) if (count >= s.need) mult = s.mult;
  return mult;
}

export function hasRelic(state: Pick<GameState, 'relics'>, id: string): boolean {
  return state.relics.includes(id);
}

/** 보드 전체 시너지·배율 계산 (매 프레임 아님, 보드 변경 시에만) */
export function computeSynergy(state: Pick<GameState, 'relics' | 'board' | 'overdrive'>): SynergyReport {
  const familyCounts = Object.fromEntries(FAMILY_ORDER.map((f) => [f, 0])) as Record<Family, number>;
  for (const unit of state.board) if (unit) familyCounts[unit.family] += 1;

  const spiritCount = familyCounts.spirit;
  const spiritBoost = 1 + 0.08 * spiritCount;
  const familyMult = Object.fromEntries(
    FAMILY_ORDER.map((f) => [f, familyMultFor(familyCounts[f]) * (f === 'spirit' ? 1 : spiritBoost)]),
  ) as Record<Family, number>;

  const familyFactor = LINE_FAMILY_FACTOR + (hasRelic(state, 'crown_shard') ? 0.45 : 0);
  const lines: LineResult[] = [];
  let lineMult = 1;

  LINES.forEach((line, index) => {
    const units = line.cells.map((c) => state.board[c]);
    if (units.some((u) => !u)) return;
    const solid = units as NonNullable<(typeof units)[number]>[];
    const sameFamily = solid.every((u) => u.family === solid[0].family);
    const sameRole = solid.every((u) => FAMILIES[u.family].role === FAMILIES[solid[0].family].role);
    const sameTier = solid.every((u) => u.tier === solid[0].tier);

    let factor = 1;
    const tags: string[] = [];
    if (sameFamily) {
      factor *= familyFactor;
      tags.push(`계열 ${FAMILIES[solid[0].family].name}`);
    } else if (sameRole) {
      factor *= LINE_ROLE_FACTOR;
      tags.push(`역할 ${FAMILIES[solid[0].family].role === 'melee' ? '근접' : '원거리'}`);
    }
    if (sameTier) {
      factor *= LINE_TIER_FACTOR;
      tags.push(`티어 ${solid[0].tier}`);
    }
    if (factor <= 1.0001) return;

    lineMult *= factor;
    lines.push({
      index,
      cells: line.cells,
      kind: sameFamily ? 'family' : sameRole ? 'role' : 'tier',
      factor,
      label: `${line.name} ${tags.join('+')} ×${factor.toFixed(2)}`,
    });
  });

  let relicMult = 1;
  if (hasRelic(state, 'berserk_sigil')) relicMult *= 1.18;
  if (hasRelic(state, 'dragon_heart')) relicMult *= 1.6;

  const overdrive = 1 + 0.35 * state.overdrive;
  const roles = { melee: 0, ranged: 0 } as Record<RoleGroup, number>;
  for (const f of FAMILY_ORDER) roles[FAMILIES[f].role] += familyCounts[f];

  return {
    familyCounts,
    familyMult,
    lines,
    lineMult,
    relicMult,
    overdrive,
    boardMult: lineMult * relicMult * overdrive,
    roles,
  };
}

/** 유효 골드 (리롤/소환 비용 계산에 쓰는 정수 반영) */
export function summonCost(state: GameState): number {
  return hasRelic(state, 'fox_dice') ? 2 : 3;
}
export function rerollCost(state: GameState): number {
  return hasRelic(state, 'fox_dice') ? 0 : 1;
}

export function emptySlots(state: GameState): number[] {
  const out: number[] = [];
  for (let i = 0; i < BOARD_SIZE; i += 1) if (!state.board[i]) out.push(i);
  return out;
}

export function boardPower(state: GameState): number {
  let sum = 0;
  for (const u of state.board) if (u) sum += u.tier * 10;
  return sum;
}
