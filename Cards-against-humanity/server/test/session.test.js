import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { registerSocketHandlers } from '../src/socketHandler.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('a disconnected player keeps the seat until the timeout chosen by the host', async (t) => {
  const http = createServer();
  const io = new Server(http, { path: '/cah/socket.io' });
  io.on('connection', (socket) => registerSocketHandlers(io, socket));
  await new Promise((resolve) => http.listen(0, resolve));
  const url = `http://localhost:${http.address().port}`;
  const clients = [];
  t.after(() => {
    clients.forEach((c) => c.disconnect());
    io.close();
    http.close();
  });

  const waitFor = async (condition, label) => {
    // Real clock through hrtime, because Date and setTimeout are mocked below.
    const start = process.hrtime.bigint();
    while (!condition()) {
      if (process.hrtime.bigint() - start > 3_000_000_000n) assert.fail(`timed out waiting for: ${label}`);
      await tick();
    }
  };
  const open = async () => {
    const s = connect(url, { path: '/cah/socket.io', transports: ['websocket'], forceNew: true });
    s.onAny((event, data) => {
      if (data?.players) s.players = data.players;
      if (event === 'room:hostChanged') s.hostId = data.newHostId;
      if (event === 'room:settings') s.settings = data.settings;
      s.last = { ...s.last, [event]: data };
    });
    clients.push(s);
    await waitFor(() => s.connected, 'connected');
    return s;
  };

  const anna = await open();
  anna.emit('room:create', { playerName: 'Anna' });
  await waitFor(() => anna.last['room:created'], 'created');
  const { roomCode } = anna.last['room:created'];
  const others = [];
  for (const playerName of ['Bruno', 'Carla', 'Dario']) {
    const s = await open();
    s.emit('room:join', { playerName, roomCode });
    await waitFor(() => s.last['room:joined'], 'joined');
    others.push(s);
  }
  const [bruno, carla, dario] = others;
  anna.emit('room:updateSettings', { seatTimeout: 15 });
  await waitFor(() => dario.settings?.seatTimeout === 15, 'timeout set');
  anna.emit('game:start');
  await waitFor(() => dario.last['game:started'], 'started');

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const offline = (id) => anna.players.find((p) => p.id === id)?.isConnected === false;
  const session = bruno.last['room:joined'];
  bruno.disconnect();
  await waitFor(() => offline(session.playerId), 'Bruno offline');
  t.mock.timers.tick(14 * 60_000);
  await tick();
  assert.equal(anna.players.length, 4, 'still seated after 14 minutes');
  t.mock.timers.reset();

  const back = await open();
  back.emit('player:reconnect', session);
  await waitFor(() => back.last['player:reconnected'], 'Bruno is back');
  assert.equal(back.last['player:reconnected'].myHand.length, 7);

  // Leaving on purpose frees the seat at once.
  carla.emit('room:leave');
  await waitFor(() => anna.players.length === 3, 'Carla left');

  // The host disappears: somebody else can move the game on.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  anna.disconnect();
  await waitFor(() => back.players.some((p) => p.isConnected === false), 'Anna offline');
  t.mock.timers.tick(61_000);
  await waitFor(() => back.hostId === session.playerId, 'Bruno is the new host');
  t.mock.timers.tick(15 * 60_000);
  await waitFor(() => back.players.length === 2, 'Anna loses her seat after the timeout');
});
