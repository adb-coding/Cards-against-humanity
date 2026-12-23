import assert from 'node:assert/strict';
import type { PolicyType, Role } from 'shared';
import { GameEngine } from '../src/game/GameEngine.js';
import { DEFAULT_TIMING, GameRoom, type Seat, type Timing } from '../src/game/GameRoom.js';

/** The engine with its secrets visible, to set up precise situations. */
export type OpenEngine = {
  drawPile: PolicyType[];
  discardPile: PolicyType[];
  liberalPolicies: number;
  fascistPolicies: number;
  electionTracker: number;
};
export const open = (engine: GameEngine) => engine as unknown as OpenEngine;

/** P0 is Hitler, then the fascists, then the liberals. */
export function newEngine(count: number): GameEngine {
  const fascists = Math.floor((count - 3) / 2);
  return new GameEngine(
    Array.from({ length: count }, (_, i) => {
      const role: Role = i === 0 ? 'hitler' : i <= fascists ? 'fascist' : 'liberal';
      return { id: `P${i}`, name: `P${i}`, role, team: role === 'liberal' ? ('liberal' as const) : ('fascist' as const) };
    }),
  );
}

export function vote(engine: GameEngine, ballot: 'ja' | 'nein') {
  for (const p of engine.getAlivePlayers()) engine.castVote(p.id, ballot);
  return engine.resolveElection();
}

/** Nominates the first eligible player who is not Hitler. */
export function nominate(engine: GameEngine, target?: string): string {
  const id = target ?? engine.getEligibleChancellorCandidates().find((c) => c !== 'P0')!;
  assert.equal(engine.nominateChancellor(engine.getPresidentId(), id), true);
  return id;
}

/** Elects a government that enacts `policy`. The round is left where the enactment puts it. */
export function enact(engine: GameEngine, policy: PolicyType, chancellor?: string) {
  nominate(engine, chancellor);
  assert.equal(vote(engine, 'ja').passed, true);
  open(engine).drawPile.push(policy, policy, policy);
  engine.presidentDrawPolicies();
  assert.ok(engine.presidentDiscard(0));
  const result = engine.chancellorEnact(0);
  assert.ok(result);
  return result;
}

export function newRoom(count: number, timing: Partial<Timing> = {}) {
  const notices: string[] = [];
  const removed: string[] = [];
  const room = new GameRoom('TEST', { ...DEFAULT_TIMING, ...timing }, {
    onNotice: (m) => notices.push(m),
    onRemoved: (id) => removed.push(id),
  });
  const seats: Seat[] = [];
  for (let i = 0; i < count; i++) {
    const result = room.join(`Player ${i}`);
    assert.ok('seat' in result);
    room.attach(result.seat, `socket-${i}`);
    seats.push(result.seat);
  }
  return { room, seats, notices, removed };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(condition: () => boolean, label: string, timeout = 3000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) assert.fail(`timed out waiting for: ${label}`);
    await sleep(2);
  }
}
