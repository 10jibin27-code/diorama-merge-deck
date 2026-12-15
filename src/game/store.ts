import type { GameEvent, GameState } from './types';
import * as engine from './engine';
import { dailySeed } from './rng';

type Listener = () => void;

export class GameStore {
  state: GameState;
  version = 0;
  hitstop = 0;
  seed: number;
  private listeners = new Set<Listener>();
  private lastNotify = 0;

  constructor(seed = dailySeed()) {
    this.seed = seed;
    this.state = engine.newGame(seed);
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getVersion = () => this.version;

  emit() {
    this.version += 1;
    for (const l of this.listeners) l();
  }

  /** 전투 중 HUD 갱신을 12Hz로 제한 */
  touch(now = performance.now()) {
    if (now - this.lastNotify > 85) {
      this.lastNotify = now;
      this.emit();
    }
  }

  drain(): GameEvent[] {
    if (this.state.events.length === 0) return [];
    const evs = this.state.events;
    this.state.events = [];
    return evs;
  }

  restart(seed = dailySeed()) {
    this.seed = seed;
    engine.resetIds();
    this.state = engine.newGame(seed);
    this.emit();
  }

  startWave() {
    engine.startWave(this.state);
    this.emit();
  }

  reroll() {
    engine.rollOffers(this.state);
    this.emit();
  }

  summon(offer: number, slot: number): boolean {
    const ok = engine.summon(this.state, offer, slot);
    this.emit();
    return ok;
  }

  merge(from: number, to: number): boolean {
    const ok = engine.merge(this.state, from, to);
    this.emit();
    return ok;
  }

  sell(slot: number): boolean {
    const ok = engine.sell(this.state, slot);
    this.emit();
    return ok;
  }

  move(from: number, to: number): boolean {
    const ok = engine.moveUnit(this.state, from, to);
    this.emit();
    return ok;
  }

  pickRelic(index: number) {
    engine.pickRelic(this.state, index);
    this.emit();
  }

  skipRelic() {
    engine.skipRelic(this.state);
    this.emit();
  }
}
