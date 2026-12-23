import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameRoom, Seat } from '../src/game/GameRoom.js';
import { newRoom, open } from './helpers.js';

const MINUTE = 60_000;

function startBoard(room: GameRoom, seats: Seat[]) {
  assert.equal(room.startGame(seats[0].id), null);
  for (const s of seats) room.markDossierRead(s.id);
  return room.getEngine()!;
}

test('only the host picks the room timeout, among the allowed values', () => {
  const { room, seats } = newRoom(5);
  assert.ok(room.updateSettings(seats[1].id, { seatTimeoutMinutes: 5 }));
  assert.equal(room.settings.seatTimeoutMinutes, 30);
  room.updateSettings(seats[0].id, { seatTimeoutMinutes: 7 });
  assert.equal(room.settings.seatTimeoutMinutes, 30);
  assert.equal(room.updateSettings(seats[0].id, { seatTimeoutMinutes: 5 }), null);
  assert.equal(room.settings.seatTimeoutMinutes, 5);
});

test('a locked phone keeps its seat until the chosen timeout, in the lobby', () => {
  const { room, seats } = newRoom(5);
  room.updateSettings(seats[0].id, { seatTimeoutMinutes: 15 });
  room.detach('socket-3');
  room.sweep(Date.now() + 14 * MINUTE);
  assert.equal(room.playerCount, 5);
  room.sweep(Date.now() + 16 * MINUTE);
  assert.equal(room.playerCount, 4);
});

test('during a game, a living player who exceeds the timeout stops it; an executed one does not', () => {
  const { room, seats, notices } = newRoom(6);
  const engine = startBoard(room, seats);
  const victim = engine.getAlivePlayers().find((p) => p.role === 'liberal' && p.id !== seats[0].id)!;
  victim.isAlive = false;
  room.detach(room.get(victim.id)!.socketId!);
  room.sweep(Date.now() + 40 * MINUTE);
  assert.equal(room.playerCount, 6, 'an executed player holds nobody up');

  const living = seats.find((s) => s.id !== victim.id && !s.isHost)!;
  room.detach(living.socketId!);
  room.sweep(Date.now() + 29 * MINUTE);
  assert.equal(room.getEngine(), engine, 'still playing');
  room.sweep(Date.now() + 31 * MINUTE);
  assert.equal(room.getEngine(), null, 'back in the lobby');
  assert.equal(room.playerCount, 5);
  assert.match(notices.at(-1)!, /left, so the game was stopped/);
});

test('"never" keeps the seat for as long as somebody else is in the room', () => {
  const { room, seats } = newRoom(5);
  room.updateSettings(seats[0].id, { seatTimeoutMinutes: 0 });
  room.detach('socket-2');
  room.sweep(Date.now() + 24 * 60 * MINUTE);
  assert.equal(room.playerCount, 5);
});

test('when the whole table is away the room closes after the timeout, and the first one back saves everyone', () => {
  const { room, seats } = newRoom(5);
  for (let i = 0; i < 5; i++) room.detach(`socket-${i}`);
  assert.equal(room.sweep(Date.now() + 29 * MINUTE).closed, false);
  assert.equal(room.sweep(Date.now() + 31 * MINUTE).closed, true);

  for (const s of seats) s.offlineSince = Date.now() - 29 * MINUTE;
  room.attach(seats[4], 'new-socket');
  room.sweep(Date.now() + 2 * MINUTE);
  assert.equal(room.playerCount, 5, 'the others get the full timeout again');
});

test('an offline host is replaced so that the room can go on', () => {
  const { room, seats } = newRoom(5);
  room.detach('socket-0');
  room.sweep(Date.now() + 0.5 * MINUTE);
  assert.equal(room.isHost(seats[0].id), true);
  room.sweep(Date.now() + 1.5 * MINUTE);
  assert.equal(room.isHost(seats[1].id), true);
  assert.equal(room.allSeats.filter((s) => s.isHost).length, 1);
});

test('confirming the dossier twice does not restart a running game', () => {
  const { room, seats } = newRoom(5);
  const engine = startBoard(room, seats);
  room.markDossierRead(seats[1].id);
  assert.equal(room.getEngine(), engine);
});

test('a player who leaves while roles are being read does not leave the others waiting forever', () => {
  const { room, seats } = newRoom(6);
  room.startGame(seats[0].id);
  for (const s of seats.slice(0, 5)) room.markDossierRead(s.id);
  room.removePlayer(seats[5].id);
  assert.equal(room.viewFor(seats[0]).stage, 'lobby');
});

test('play again with too few players goes back to the lobby instead of crashing', () => {
  const { room, seats } = newRoom(5);
  const engine = startBoard(room, seats);
  assert.equal(room.playAgain(seats[0].id), null);
  assert.equal(room.getEngine(), engine, 'only once the game is over');
  Object.assign(engine, { gameOver: true, winningTeam: 'liberal', winCondition: 'liberal-policies' });
  room.removePlayer(seats[4].id);
  assert.equal(room.getEngine(), engine, 'leaving after the end changes nothing');
  assert.match(room.playAgain(seats[0].id)!, /at least 5/);
  assert.equal(room.viewFor(seats[0]).stage, 'lobby');
});

test('a view never reveals more than its player may know', () => {
  const { room, seats } = newRoom(7);
  const engine = startBoard(room, seats);
  assert.equal(engine.nominateChancellor(engine.getPresidentId(), engine.getEligibleChancellorCandidates()[0]), true);
  for (const s of seats) engine.castVote(s.id, 'ja');
  engine.resolveElection();
  engine.presidentDrawPolicies();
  open(engine);
  for (const s of seats) {
    const { dossier, hand, ...rest } = room.viewFor(s);
    assert.equal(hand !== null, s.id === engine.getPresidentId());
    assert.doesNotMatch(JSON.stringify(rest), /"(role|team|token)"/);
    if (dossier!.you.role !== 'fascist') assert.deepEqual([dossier!.knownFascists, dossier!.knownHitler], [[], null]);
  }
});
