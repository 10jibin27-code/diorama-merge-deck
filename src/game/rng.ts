// 결정론적 RNG (mulberry32) — 시드만 같으면 전투·소환·유물이 완전히 재현된다.
// 일일 챌린지(같은 시드 = 같은 덱/적 배치)와 서버 리플레이 검증에 그대로 쓰인다.

export function createRng(seed: number) {
  let s = seed >>> 0;
  return {
    get state(): number {
      return s;
    },
    set state(v: number) {
      s = v >>> 0;
    },
    next(): number {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(maxExclusive: number): number {
      return Math.floor(this.next() * maxExclusive);
    },
    pick<T>(arr: readonly T[]): T {
      return arr[this.int(arr.length)];
    },
    weighted<T>(items: readonly T[], weight: (item: T) => number): T {
      const total = items.reduce((acc, it) => acc + weight(it), 0);
      let roll = this.next() * total;
      for (const it of items) {
        roll -= weight(it);
        if (roll <= 0) return it;
      }
      return items[items.length - 1];
    },
  };
}

export type Rng = ReturnType<typeof createRng>;

/** 오늘 날짜 기반 일일 챌린지 시드 (KST) */
export function dailySeed(date = new Date()): number {
  const kst = new Date(date.getTime() + 9 * 3600 * 1000);
  return Number(
    `${kst.getUTCFullYear()}${String(kst.getUTCMonth() + 1).padStart(2, '0')}${String(kst.getUTCDate()).padStart(2, '0')}`,
  );
}
