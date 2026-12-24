import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents, SessionInfo, SessionView } from 'shared';
import { DEFAULT_TIMING } from '../src/game/GameRoom.js';
import { registerSocketHandlers } from '../src/socket/handler.js';
import { waitFor } from './helpers.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents> & { view?: SessionView; ended?: string; frozen?: boolean };
type Entered = { ok: boolean; session?: SessionInfo; error?: string };

test('a locked phone, a refresh or a new tab always gets the same seat back', async (t) => {
  const http = createServer();
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, { path: '/sh/socket.io' });
  registerSocketHandlers(io, { ...DEFAULT_TIMING, probeTimeout: 100 });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const url = `http://localhost:${(http.address() as AddressInfo).port}`;
  const clients: Client[] = [];
  t.after(() => {
    for (const c of clients) c.disconnect();
    io.close();
    http.close();
  });

  const open = async (): Promise<Client> => {
    const socket: Client = connect(url, { path: '/sh/socket.io', transports: ['websocket'], forceNew: true });
    socket.on('state', (view) => (socket.view = view));
    socket.on('session:ended', (data) => (socket.ended = data.reason));
    socket.on('session:probe', (ack) => !socket.frozen && ack(true));
    clients.push(socket);
    await waitFor(() => socket.connected, 'socket connected');
    return socket;
  };
  const ask = <T>(emit: (ack: (res: T) => void) => void) => new Promise<T>((resolve) => emit(resolve));
  const resume = (socket: Client, session: SessionInfo, fromBackup = false) =>
    ask<Entered>((ack) => socket.emit('room:resume', { ...session, fromBackup }, ack as never));

  const sockets: Client[] = [];
  const sessions: SessionInfo[] = [];
  for (const playerName of ['Anna', 'Bruno', 'Carla', 'Dario', 'Elena']) {
    const socket = await open();
    const res = await ask<Entered>((ack) =>
      sessions.length === 0
        ? socket.emit('room:create', { playerName }, ack as never)
        : socket.emit('room:join', { playerName, roomCode: sessions[0].roomCode.toLowerCase() }, ack as never),
    );
    assert.ok(res.ok && res.session);
    sockets.push(socket);
    sessions.push(res.session);
  }
  const [host] = sockets;
  await waitFor(() => host.view?.players.length === 5, 'lobby full');

  // Malformed messages must not take the server down.
  for (const event of ['room:join', 'game:cast-vote', 'host:kick', 'host:settings', 'game:president-discard']) {
    host.emit(event as never, null as never);
  }

  host.emit('host:start-game');
  await waitFor(() => sockets.every((s) => s.view?.stage === 'dossier'), 'dossiers dealt');

  // Phone locked while reading the dossier: same role, and the game waits for it.
  const role = sockets[2].view!.dossier!.you.role;
  sockets[2].disconnect();
  await waitFor(() => host.view!.players[2].connected === false, 'Carla shown offline');
  sockets[2] = await open();
  assert.ok((await resume(sockets[2], sessions[2])).ok);
  await waitFor(() => sockets[2].view?.dossier?.you.role === role, 'Carla has her dossier again');
  for (const s of sockets) s.emit('game:dossier-ready');
  await waitFor(() => sockets.every((s) => s.view?.stage === 'board'), 'board open');

  // The President locks the phone during the legislative session and gets the same hand back.
  const byId = (id: string | null | undefined) => sockets.findIndex((s) => s.view!.youId === id);
  let p = byId(host.view!.board!.presidentId);
  const candidate = host.view!.board!.players.find((x) => !x.isPresident && !x.isTermLimited)!;
  sockets[p].emit('game:nominate-chancellor', { targetId: candidate.id });
  await waitFor(() => host.view!.board!.phase === 'election', 'election');
  for (const s of sockets) s.emit('game:cast-vote', { vote: 'ja' });
  await waitFor(() => sockets[p].view!.hand?.length === 3, 'President has three policies');
  const hand = sockets[p].view!.hand;
  sockets[p].disconnect();
  sockets[p] = await open();
  assert.ok((await resume(sockets[p], sessions[p])).ok);
  await waitFor(() => sockets[p].view !== undefined, 'state after resume');
  assert.deepEqual(sockets[p].view!.hand, hand);

  // A second tab must not steal a seat in use, but takes over from a phone that died silently.
  const tab = await open();
  assert.deepEqual(await resume(tab, sessions[p], true), { ok: false, error: 'in-use' });
  sockets[p].frozen = true;
  assert.ok((await resume(tab, sessions[p], true)).ok);
  await waitFor(() => sockets[p].ended === 'replaced', 'old tab told');
  sockets[p] = tab;
  await waitFor(() => tab.view?.hand?.length === 3, 'hand in the new tab');
  tab.emit('game:president-discard', { discardIndex: 0 });
  // From here on the host may be in a new tab too, so always look through the current one.
  await waitFor(() => tab.view!.board!.phase === 'legislative-chancellor', 'the game goes on');

  assert.equal((await resume(await open(), { ...sessions[0], token: 'nope' })).ok, false);

  // Lost browser data: an offline seat can be claimed again by name, a connected one cannot.
  p = p === 4 ? 3 : 4;
  const name = tab.view!.players[p].name.toLowerCase();
  const again = await open();
  const byName = () =>
    ask<Entered>((ack) => again.emit('room:join', { playerName: name, roomCode: sessions[0].roomCode }, ack as never));
  assert.equal((await byName()).ok, false);
  sockets[p].disconnect();
  await waitFor(() => tab.view!.players[p].connected === false, 'shown offline');
  assert.ok((await byName()).ok);
});
