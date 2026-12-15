// ─────────────────────────────────────────────────────────────
// A안: 덱빌딩 × 운빨 머지 3D 디오라마 — 타입 정의
// ─────────────────────────────────────────────────────────────

export type Family = 'blade' | 'arrow' | 'arcane' | 'aegis' | 'dagger' | 'spirit';
export type RoleGroup = 'melee' | 'ranged';
export type Rarity = 'common' | 'rare' | 'heroic' | 'mythic';
export type Phase = 'title' | 'prep' | 'battle' | 'relic' | 'gameover' | 'victory';

export interface FamilyDef {
  id: Family;
  name: string;
  role: RoleGroup;
  color: number; // 0xRRGGBB
  cssColor: string;
  accent: number;
  /** 기본 공격력 */
  dmg: number;
  /** 공격 간격(초) */
  interval: number;
  /** 투사체 이동 시간(초, 연출용) */
  travel: number;
  critChance?: number;
  critMult?: number;
  splash?: number;
  blurb: string;
}

export interface UnitSpec {
  family: Family;
  tier: number; // 1..5
}

export interface BoardUnit extends UnitSpec {
  id: number;
  slot: number; // 0..8 (row-major, row0 = far)
  /** 누적 피해(연출·통계용) */
  dealt: number;
  /** 남은 공격 쿨다운(초) */
  cd: number;
}

export type EnemyKind = 'grunt' | 'fast' | 'tank' | 'boss';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  speed: number;
  dmg: number;
  /** 보스는 코어 앞에서 멈춰 주기적으로 타격 */
  ranged: boolean;
  attackCd: number;
  gold: number;
  hitFlash: number;
}

export interface Projectile {
  id: number;
  fromX: number;
  fromZ: number;
  toEnemyId: number;
  tx: number;
  tz: number;
  t: number;
  travel: number;
  damage: number;
  family: Family;
  crit: boolean;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: Rarity;
  icon: string;
  desc: string;
  /** 문서용 수치 요약 */
  stat: string;
}

export interface WavePlan {
  wave: number;
  isBoss: boolean;
  count: number;
  hp: number; // grunt 기준 HP
  speed: number;
  interval: number;
}

/** 연출/사운드가 구독하는 전투 이벤트 */
export type GameEvent =
  | { type: 'hit'; x: number; z: number; amount: number; family: Family; crit: boolean; tier: number }
  | { type: 'kill'; x: number; z: number; gold: number; kind: EnemyKind }
  | { type: 'coreHit'; amount: number }
  | { type: 'coreHealed'; amount: number }
  | { type: 'merge'; slot: number; tier: number; family: Family }
  | { type: 'summon'; slot: number; family: Family }
  | { type: 'reroll' }
  | { type: 'combo'; chain: number }
  | { type: 'waveStart'; wave: number; isBoss: boolean }
  | { type: 'waveClear'; wave: number }
  | { type: 'overdrive'; slot: number }
  | { type: 'coreDead' }
  | { type: 'victory' };

export interface Offer {
  family: Family;
  cost: number;
  locked?: boolean;
}

export interface SynergyReport {
  familyCounts: Record<Family, number>;
  familyMult: Record<Family, number>;
  lines: LineResult[];
  lineMult: number;
  relicMult: number;
  overdrive: number;
  /** 보드 전체 배율 (라인 × 유물 × 초월) */
  boardMult: number;
  roles: Record<RoleGroup, number>;
}

export interface LineResult {
  index: number;
  cells: number[];
  kind: 'family' | 'role' | 'tier' | 'none';
  factor: number;
  label: string;
}

export interface GameState {
  phase: Phase;
  wave: number;
  gold: number;
  coreHp: number;
  coreMaxHp: number;
  board: (BoardUnit | null)[];
  offers: Offer[];
  rerolls: number;
  relics: string[];
  enemies: Enemy[];
  projectiles: Projectile[];
  events: GameEvent[];
  seed: number;
  rngState: number;
  offerSeed: number;
  battleTime: number;
  combo: number;
  comboTimer: number;
  comboMult: number;
  chain: number;
  kills: number;
  spawnQueue: EnemyKind[];
  spawnTimer: number;
  spawnInterval: number;
  waveHp: number;
  bossPending: boolean;
  synergy: SynergyReport;
  heldOffer: number | null;
  selectedSlot: number | null;
  lastWaveCleared: number;
  totalDamage: number;
  bestHit: number;
  /** 유물 선택 후 대기 중인 픽 */
  relicChoices: string[];
  /** 시간의 모래 유물: 전장 시작 후 남은 슬로우 시간 */
  slowTimer: number;
  /** 쌍둥이 거울: 이번 판 병합 +2 티어 */
  mirrorUsed: number;
  /** Ⅴ+Ⅴ 병합으로 얻은 초월 스택 (배율 +35%/스택) */
  overdrive: number;
  message: string;
}
