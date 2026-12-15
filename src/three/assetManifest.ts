// ─────────────────────────────────────────────────────────────
// 3D 자산 매니페스트 — 절차적 메시 ↔ 나노바나나 이미지 ↔ GLB 1:1 대응표
//
// 1) 나노바나나로 `unit_blade_t1.png`(정면/아이소 턴어라운드, 단색 배경) 생성
// 2) Tripo3D / Meshy / Hunyuan3D 로 이미지→GLB 변환 (파일명 유지)
// 3) 파일을 `public/assets/models/`에 넣고 아래 glb 경로만 채우면
//    프로토타입이 즉시 해당 GLB로 교체한다 (없으면 절차적 메시로 폴백).
// ─────────────────────────────────────────────────────────────
import type { Family, Rarity } from '../game/types';
import { FAMILY_ORDER } from '../game/data';

export interface UnitAsset {
  key: string;
  family: Family;
  tier: number;
  /** 나노바나나 산출 이미지(레퍼런스 시트) 경로 */
  image: string;
  /** 변환된 GLB 경로. null이면 절차적 메시 사용 */
  glb: string | null;
  /** 폴리곤 예산 (모바일 60fps 기준) */
  triBudget: number;
}

export interface RelicAsset {
  id: string;
  rarity: Rarity;
  image: string;
  glb: string | null;
}

export const UNIT_ASSETS: UnitAsset[] = FAMILY_ORDER.flatMap((family) =>
  [1, 2, 3, 4, 5].map((tier) => ({
    key: `unit_${family}_t${tier}`,
    family,
    tier,
    image: `assets/generated/unit_${family}_t${tier}.png`,
    glb: null as string | null,
    triBudget: tier >= 4 ? 6000 : 3000,
  })),
);

export const RELIC_ASSETS: RelicAsset[] = [
  'berserk_sigil',
  'fox_dice',
  'ember_relic',
  'crown_shard',
  'heavy_hammer',
  'silver_quiver',
  'rune_etch',
  'wall_oath',
  'greed_coin',
  'sand_hourglass',
  'twin_mirror',
  'dragon_heart',
].map((id) => ({
  id,
  rarity: 'common' as Rarity,
  image: `assets/generated/relic_${id}.png`,
  glb: null as string | null,
}));

export const ENVIRONMENT_ASSETS = {
  boardTile: { image: 'assets/generated/env_board_tile.png', glb: null as string | null },
  island: { image: 'assets/generated/env_island.png', glb: null as string | null },
  boss: { image: 'assets/generated/enemy_boss.png', glb: null as string | null },
  grunt: { image: 'assets/generated/enemy_grunt.png', glb: null as string | null },
};

export function unitAsset(key: string): UnitAsset | undefined {
  return UNIT_ASSETS.find((a) => a.key === key);
}
