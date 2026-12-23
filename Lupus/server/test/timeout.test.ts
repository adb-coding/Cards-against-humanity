import assert from 'node:assert/strict';
import test from 'node:test';
import { newRoom, setup } from './helpers.js';

const MINUTE = 60_000;

test('the host chooses the room timeout, which applies in the lobby', () => {
  const { room, add } = newRoom();
  const [host, bruno] = ['Anna', 'Bruno', 'Carla'].map(add);
  assert.ok(room.updateSettings(bruno.id, { seatTimeoutMinutes: 5 }));
  room.updateSettings(host.id, { seatTimeoutMinutes: 7 });
  assert.equal(room.settings.seatTimeoutMinutes, 30, 'only the listed values');
  room.updateSettings(host.id, { seatTimeoutMinutes: 5 });
  room.detach('socket-Bruno');
  room.sweep(Date.now() + 4 * MINUTE);
  assert.equal(room.players.length, 3);
  room.sweep(Date.now() + 6 * MINUTE);
  assert.equal(room.players.length, 2);
});

test('during a game only the living lose their seat, and only after the timeout', () => {
  const g = setup(['lupo', 'veggente', 'villico', 'villico', 'villico', 'villico']);
  g.seats[2].alive = false;
  g.room.detach('socket-P2');
  g.room.detach('socket-P3');
  g.room.sweep(Date.now() + 29 * MINUTE);
  assert.equal(g.seats[3].left, false);
  g.room.sweep(Date.now() + 31 * MINUTE);
  assert.equal(g.seats[3].left, true, 'the absent player leaves the village');
  assert.equal(g.seats[2].left, false, 'a dead player keeps the seat for the next game');
});

test('the human narrator is never removed by the timeout during a game', () => {
  const g = setup(['lupo', 'veggente', 'villico', 'villico']);
  g.room.detach('socket-Narratore');
  g.room.sweep(Date.now() + 90 * MINUTE);
  assert.equal(g.room.phase, 'setup');
  assert.equal(g.host.left, false);
});

test('with the whole village away the room waits for the timeout, then the first one back saves the rest', () => {
  const { room, add } = newRoom();
  const players = ['Anna', 'Bruno', 'Carla'].map(add);
  for (const p of players) room.detach(p.socketId!);
  assert.equal(room.sweep(Date.now() + 29 * MINUTE), false);
  assert.equal(room.players.length, 3);
  assert.equal(room.sweep(Date.now() + 31 * MINUTE), true);
  for (const p of players) p.offlineSince = Date.now() - 29 * MINUTE;
  room.attach(players[1], 'back');
  assert.equal(room.sweep(Date.now() + 2 * MINUTE), false);
  assert.equal(room.players.length, 3);
});

test('"never" keeps an absent player for as long as somebody else is there', () => {
  const { room, add } = newRoom();
  const host = add('Anna');
  add('Bruno');
  room.updateSettings(host.id, { seatTimeoutMinutes: 0 });
  room.detach('socket-Bruno');
  room.sweep(Date.now() + 1000 * MINUTE);
  assert.equal(room.players.length, 2);
});
