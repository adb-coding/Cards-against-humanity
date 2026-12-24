import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { TIMING, registerSocketHandlers } from '../src/socketHandler.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One "minute" lasts 20 ms: the 15-minute timeout below is 300 ms.
TIMING.minute = 20;
TIMING.hostHandover = 40;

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
    const start = Date.now();
    while (!condition()) {
      if (Date.now() - start > 3000) assert.fail(`timed out waiting for: ${label}`);
      await sleep(2);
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

  const offline = (id) => anna.players.find((p) => p.id === id)?.isConnected === false;
  const session = bruno.last['room:joined'];
  bruno.disconnect();
  await waitFor(() => offline(session.playerId), 'Bruno offline');
  await sleep(5 * TIMING.minute);
  assert.equal(anna.players.length, 4, 'still seated after 5 minutes');

  const back = await open();
  back.emit('player:reconnect', session);
  await waitFor(() => back.last['player:reconnected'], 'Bruno is back');
  assert.equal(back.last['player:reconnected'].myHand.length, 7);

  // Leaving on purpose frees the seat at once.
  carla.emit('room:leave');
  await waitFor(() => anna.players.length === 3, 'Carla left');

  anna.emit('room:kick', { playerId: dario.last['room:joined'].playerId });
  await waitFor(() => dario.last['room:left']?.message, 'Dario is told about it');
  await waitFor(() => anna.players.length === 2, 'Dario is gone');

  // The host disappears: somebody else can move the game on.
  anna.disconnect();
  await waitFor(() => back.players.some((p) => p.isConnected === false), 'Anna offline');
  await waitFor(() => back.hostId === session.playerId, 'Bruno is the new host');
  assert.equal(back.players.length, 2, 'Anna still has her seat');
  await waitFor(() => back.players.length === 1, 'Anna loses her seat after the timeout');
  await waitFor(() => back.last['room:backToLobby'], 'nobody left to play against: back to the lobby');
});
