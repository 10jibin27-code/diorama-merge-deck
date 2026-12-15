// ─────────────────────────────────────────────────────────────
// 밸런스 데이터 — 설계서 `documents/3D_머지_덱빌딩_게임_설계서.md`의 표와 1:1 대응
// 수치를 바꾸면 설계서 §4~§6 표도 같이 갱신한다.
// ─────────────────────────────────────────────────────────────
import type { Family, FamilyDef, RelicDef, Rarity, WavePlan, EnemyKind } from './types';

export const BOARD_COLS = 3;
export const BOARD_ROWS = 3;
export const BOARD_SIZE = BOARD_COLS * BOARD_ROWS;
export const MAX_TIER = 5;
export const START_GOLD = 10;
export const START_CORE_HP = 20;
export const ACT_WAVES = 15;
export const SUMMON_COST = 3;
export const REROLL_COST = 1;

/** 유닛 1기의 기본 공격력 (티어별) */
export const TIER_DMG = [0, 10, 22, 48, 105, 230];
/** 티어별 투자 누적 가치(합성 골드 환산) — 경제 검증용 */
export const TIER_VALUE = [0, 3, 7, 15, 31, 63];

export const FAMILIES: Record<Family, FamilyDef> = {
  blade: {
    id: 'blade',
    name: '검귀',
    role: 'melee',
    color: 0xff5a4a,
    cssColor: '#ff6b5a',
    accent: 0xffd0aa,
    dmg: 1.0,
    interval: 0.75,
    travel: 0.09,
    blurb: '단일 대상 고화력 근접',
  },
  arrow: {
    id: 'arrow',
    name: '사수',
    role: 'ranged',
    color: 0x6ce07a,
    cssColor: '#7ef08c',
    accent: 0xd8ffd0,
    dmg: 0.72,
    interval: 0.42,
    travel: 0.16,
    blurb: '빠른 연사 원거리',
  },
  arcane: {
    id: 'arcane',
    name: '비전술사',
    role: 'ranged',
    color: 0xa77bff,
    cssColor: '#b58cff',
    accent: 0xe9ddff,
    dmg: 1.65,
    interval: 1.15,
    travel: 0.26,
    splash: 1.1,
    blurb: '광역 관통 마법',
  },
  aegis: {
    id: 'aegis',
    name: '수호기사',
    role: 'melee',
    color: 0x54a8ff,
    cssColor: '#6fbaff',
    accent: 0xcfe9ff,
    dmg: 0.62,
    interval: 0.95,
    travel: 0.1,
    blurb: '코어 피해 감소·안정 딜',
  },
  dagger: {
    id: 'dagger',
    name: '그림자',
    role: 'melee',
    color: 0xffc94d,
    cssColor: '#ffd76a',
    accent: 0xfff3c4,
    dmg: 0.82,
    interval: 0.5,
    travel: 0.12,
    critChance: 0.28,
    critMult: 2.3,
    blurb: '치명타 폭딜',
  },
  spirit: {
    id: 'spirit',
    name: '정령',
    role: 'ranged',
    color: 0x54e0d6,
    cssColor: '#6ff0e6',
    accent: 0xd6fffb,
    dmg: 0.78,
    interval: 0.62,
    travel: 0.2,
    blurb: '아군 배율 증폭',
  },
};

export const FAMILY_ORDER: Family[] = ['blade', 'arrow', 'arcane', 'aegis', 'dagger', 'spirit'];

/** 티어 이름 — 머지 연출/카드에 표기 */
export const TIER_NAMES = ['', 'Ⅰ · 견습', 'Ⅱ · 정예', 'Ⅲ · 대장', 'Ⅳ · 영웅', 'Ⅴ · 신화'];

/** 계열 시너지: 보드에 같은 계열 N기일 때 그 계열 공격력 배율 */
export const FAMILY_SYNERGY = [
  { need: 1, mult: 1.0 },
  { need: 2, mult: 1.25 },
  { need: 3, mult: 1.6 },
  { need: 4, mult: 2.0 },
  { need: 5, mult: 2.6 },
  { need: 6, mult: 3.4 },
];

/** 라인 빙고 배율 (라인 1개당 인수, 곱연산으로 폭발) */
export const LINE_FAMILY_FACTOR = 2.2;
export const LINE_ROLE_FACTOR = 1.55;
export const LINE_TIER_FACTOR = 1.35;

/** 등급별 유물 확률 (웨이브 구간) */
export const RARITY_TABLE: { upto: number; w: Record<Rarity, number> }[] = [
  { upto: 4, w: { common: 74, rare: 22, heroic: 4, mythic: 0.6 } },
  { upto: 9, w: { common: 52, rare: 32, heroic: 13, mythic: 3 } },
  { upto: 99, w: { common: 34, rare: 36, heroic: 22, mythic: 8 } },
];

export const RARITY_META: Record<Rarity, { name: string; css: string; glow: string }> = {
  common: { name: '일반', css: '#cfe1ff', glow: 'rgba(160,190,255,.55)' },
  rare: { name: '희귀', css: '#6ff0e6', glow: 'rgba(80,240,220,.55)' },
  heroic: { name: '영웅', css: '#ffd76a', glow: 'rgba(255,210,90,.6)' },
  mythic: { name: '신화', css: '#ff7be5', glow: 'rgba(255,110,230,.65)' },
};

export const RELICS: RelicDef[] = [
  {
    id: 'berserk_sigil',
    name: '광전사의 문장',
    rarity: 'rare',
    icon: '⚔️',
    desc: '모든 유닛의 공격력 +18%',
    stat: 'globalDamage ×1.18',
  },
  {
    id: 'fox_dice',
    name: '여우의 주사위',
    rarity: 'common',
    icon: '🎲',
    desc: '소환 비용 -1 (리롤 비용 -50%)',
    stat: 'summon 2G · reroll 0.5G',
  },
  {
    id: 'ember_relic',
    name: '불씨의 성물',
    rarity: 'rare',
    icon: '🔥',
    desc: '연쇄 게이지가 50% 빠르게 쌓인다',
    stat: 'comboGain ×1.5',
  },
  {
    id: 'crown_shard',
    name: '왕관 조각',
    rarity: 'heroic',
    icon: '👑',
    desc: '라인 빙고 배율 +0.45',
    stat: 'lineFactor +0.45',
  },
  {
    id: 'heavy_hammer',
    name: '묵직한 망치',
    rarity: 'common',
    icon: '🔨',
    desc: 'Ⅰ·Ⅱ 티어 유닛 공격력 +35%',
    stat: 'tier≤2 damage ×1.35',
  },
  {
    id: 'silver_quiver',
    name: '은빛 화살통',
    rarity: 'common',
    icon: '🏹',
    desc: '사수 공격 속도 +30%',
    stat: 'arrow interval ×0.77',
  },
  {
    id: 'rune_etch',
    name: '룬 각인',
    rarity: 'rare',
    icon: '🔮',
    desc: '비전술사 공격력 +45%',
    stat: 'arcane damage ×1.45',
  },
  {
    id: 'wall_oath',
    name: '성벽의 서약',
    rarity: 'rare',
    icon: '🛡️',
    desc: '코어 최대 체력 +8, 즉시 회복',
    stat: 'coreMax +8',
  },
  {
    id: 'greed_coin',
    name: '탐욕의 동전',
    rarity: 'common',
    icon: '🪙',
    desc: '적 처치 골드 +1',
    stat: 'killGold +1',
  },
  {
    id: 'sand_hourglass',
    name: '시간의 모래',
    rarity: 'heroic',
    icon: '⏳',
    desc: '웨이브 시작 4초 동안 적 이동 -45%',
    stat: 'slow 4s ×0.55',
  },
  {
    id: 'twin_mirror',
    name: '쌍둥이 거울',
    rarity: 'mythic',
    icon: '🪞',
    desc: '모든 병합이 2단계 승급 (라운드당 1회)',
    stat: 'merge +2 tier / round',
  },
  {
    id: 'dragon_heart',
    name: '용의 심장',
    rarity: 'mythic',
    icon: '🐲',
    desc: '보드 배율 ×1.6, 코어 최대 체력 -4',
    stat: 'boardMult ×1.6 · coreMax -4',
  },
];

export const RELIC_MAP: Record<string, RelicDef> = Object.fromEntries(RELICS.map((r) => [r.id, r]));

/** 웨이브별 적 편성 — HP는 grunt 기준, 종류별 배율은 ENEMY_MULT */
export function wavePlan(wave: number): WavePlan {
  const isBoss = wave % 5 === 0;
  const count = isBoss ? 7 + Math.floor(wave / 3) : 5 + Math.floor(wave * 0.95);
  return {
    wave,
    isBoss,
    count,
    hp: 34 * Math.pow(1.66, wave - 1),
    speed: 0.9 + wave * 0.035,
    interval: Math.max(0.45, 1.05 - wave * 0.03),
  };
}

export const ENEMY_MULT: Record<EnemyKind, { hp: number; speed: number; dmg: number; gold: number; name: string }> = {
  grunt: { hp: 1, speed: 1, dmg: 1, gold: 1, name: '잡몹' },
  fast: { hp: 0.7, speed: 1.75, dmg: 1, gold: 1, name: '질주병' },
  tank: { hp: 2.8, speed: 0.62, dmg: 2, gold: 2, name: '철갑병' },
  boss: { hp: 10, speed: 0.5, dmg: 4, gold: 6, name: '보스' },
};
