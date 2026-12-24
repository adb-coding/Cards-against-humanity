import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from 'shared';
import { DEFAULT_TIMING, GameRoom, type Seat, type Timing } from '../game/GameRoom.js';
import { generateRoomCode } from '../utils/roomCode.js';
import { registerGameHandlers } from './gameHandler.js';

export type IO = Server<ClientToServerEvents, ServerToClientEvents>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/** Runs `fn` for the room and player a socket is seated at, then sends everyone their new state. */
export type WithSeat = (fn: (room: GameRoom, playerId: string) => string | null | void) => void;

/**
 * Secret Hitler backend. Each browser keeps a secret token and uses it to get its seat back, so a
 * locked phone, a refresh or a dropped connection never removes a player from the game. Seats are
 * only given up when a player leaves, is removed by the host, or exceeds the room timeout.
 */
export function registerSocketHandlers(io: IO, timing: Timing = DEFAULT_TIMING): void {
  const rooms = new Map<string, GameRoom>();
  const channel = (code: string) => `sh:${code}`;

  function broadcast(room: GameRoom): void {
    for (const seat of room.allSeats) {
      if (seat.socketId) io.to(seat.socketId).emit('state', room.viewFor(seat));
    }
  }

  function release(socket: GameSocket): void {
    if (socket.data.roomCode) socket.leave(channel(socket.data.roomCode));
    socket.data.roomCode = undefined;
    socket.data.playerId = undefined;
  }

  function createRoom(): GameRoom {
    const code = generateRoomCode(new Set(rooms.keys()));
    const room = new GameRoom(code, timing, {
      onNotice: (message) => io.to(channel(code)).emit('notice', { message }),
      onRemoved: (socketId, message) => {
        const socket = io.sockets.sockets.get(socketId);
        if (!socket) return;
        socket.emit('session:ended', { reason: 'removed', message });
        release(socket);
      },
    });
    rooms.set(code, room);
    return room;
  }

  /** Sends the new state around, or forgets the room when its last player is gone. */
  function settle(room: GameRoom): void {
    if (room.isEmpty) rooms.delete(room.code);
    else broadcast(room);
  }

  /** Gives `socket` the seat, closing whichever connection held it before. */
  function sit(socket: GameSocket, room: GameRoom, seat: Seat): void {
    if (socket.data.playerId && socket.data.playerId !== seat.id) {
      const old = rooms.get(socket.data.roomCode);
      old?.removePlayer(socket.data.playerId);
      if (old) settle(old);
      release(socket);
    }
    socket.data.roomCode = room.code;
    socket.data.playerId = seat.id;
    socket.join(channel(room.code));
    const previous = room.attach(seat, socket.id);
    const old = previous ? io.sockets.sockets.get(previous) : undefined;
    if (old) {
      old.emit('session:ended', { reason: 'replaced', message: 'This game was opened in another tab or on another device.' });
      release(old);
    }
    broadcast(room);
  }

  /** Whether the connection holding a seat still answers. A phone that died silently does not. */
  async function isAlive(socketId: string): Promise<boolean> {
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) return false;
    try {
      await socket.timeout(timing.probeTimeout).emitWithAck('session:probe');
      return true;
    } catch {
      return false;
    }
  }

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      const { changed, closed } = room.sweep(now);
      if (closed) rooms.delete(room.code);
      else if (changed) settle(room);
    }
  }, timing.sweepInterval);
  sweeper.unref();

  io.on('connection', (socket: GameSocket) => {
    const withSeat: WithSeat = (fn) => {
      const room = socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined;
      const playerId: string | undefined = socket.data.playerId;
      if (!room || !playerId) return;
      const error = fn(room, playerId);
      if (error) socket.emit('notice', { message: error });
      settle(room);
    };

    socket.on('room:create', (data, ack) => {
      if (typeof ack !== 'function') return;
      const room = createRoom();
      const result = room.join(String(data?.playerName ?? ''));
      if ('error' in result) {
        rooms.delete(room.code);
        return ack({ ok: false, error: result.error });
      }
      ack({ ok: true, session: { roomCode: room.code, token: result.seat.token } });
      sit(socket, room, result.seat);
    });

    socket.on('room:join', (data, ack) => {
      if (typeof ack !== 'function') return;
      const room = rooms.get(String(data?.roomCode ?? '').trim().toUpperCase());
      if (!room) return ack({ ok: false, error: 'Room not found.' });
      const result = room.join(String(data?.playerName ?? ''));
      if ('error' in result) return ack({ ok: false, error: result.error });
      ack({ ok: true, session: { roomCode: room.code, token: result.seat.token } });
      sit(socket, room, result.seat);
    });

    socket.on('room:resume', async (data, ack) => {
      if (typeof ack !== 'function') return;
      const token = String(data?.token ?? '');
      const room = rooms.get(String(data?.roomCode ?? '').toUpperCase());
      const holder = room?.findByToken(token)?.socketId;
      if (data?.fromBackup && holder && holder !== socket.id && (await isAlive(holder))) {
        return ack({ ok: false, error: 'in-use' });
      }
      // Looked up again: the seat may have gone while we were waiting for the other tab.
      const seat = room?.findByToken(token);
      if (!room || !seat || !socket.connected) return ack({ ok: false, error: 'gone' });
      sit(socket, room, seat);
      ack({ ok: true });
    });

    socket.on('room:leave', () => withSeat((room, id) => room.removePlayer(id)));
    socket.on('host:settings', (data) => withSeat((room, id) => room.updateSettings(id, data ?? {})));
    socket.on('host:kick', (data) => withSeat((room, id) => room.kick(id, String(data?.playerId ?? ''))));
    socket.on('host:start-game', () => withSeat((room, id) => room.startGame(id)));
    socket.on('host:end-game', () => withSeat((room, id) => room.endGame(id)));
    socket.on('host:play-again', () => withSeat((room, id) => room.playAgain(id)));
    socket.on('game:dossier-ready', () => withSeat((room, id) => room.markDossierRead(id)));

    registerGameHandlers(io, socket, withSeat, channel);

    socket.on('disconnect', () => {
      // The seat is kept: the player comes back with `room:resume`.
      const room = socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined;
      if (!room) return;
      room.detach(socket.id);
      broadcast(room);
    });
  });
}
