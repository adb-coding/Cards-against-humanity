import type { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from 'shared';
import { roomManager } from '../game/RoomManager.js';
import { registerLobbyHandlers } from './lobbyHandler.js';
import { registerGameHandlers } from './gameHandler.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

// Socket.IO recovery reuses the original socket id and restores room membership.
// Keep the server-side seat alive for the same two-minute recovery window.
const DISCONNECT_GRACE_MS = 120_000;
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

type IOWithRecoverySocket = Parameters<Parameters<IO['on']>[1]>[0];

export function registerSocketHandlers(io: IO): void {
  io.on('connection', (socket) => {
    const pending = disconnectTimers.get(socket.id);
    if (pending) {
      clearTimeout(pending);
      disconnectTimers.delete(socket.id);
    }

    console.log(`[socket] Connected: ${socket.id}${socket.recovered ? ' (recovered)' : ''}`);
    registerLobbyHandlers(io, socket);
    registerGameHandlers(io, socket);

    socket.on('disconnect', (reason) => {
      const room = roomManager.findRoomByPlayer(socket.id);
      if (!room) return;

      const timer = setTimeout(() => {
        disconnectTimers.delete(socket.id);
        // A recovered connection may already have reclaimed this exact socket id.
        const currentRoom = roomManager.findRoomByPlayer(socket.id);
        if (!currentRoom || currentRoom !== room) return;
        room.removePlayer(socket.id);
        if (room.isEmpty) {
          roomManager.removeRoom(room.code);
          console.log(`[lobby] Room ${room.code} removed (empty)`);
        } else {
          io.to(room.code).emit('lobby:player-left', { players: room.getLobbyPlayers() });
        }
        console.log(`[socket] Expired disconnected player ${socket.id}`);
      }, DISCONNECT_GRACE_MS);
      disconnectTimers.set(socket.id, timer);
      if (typeof timer === 'object' && 'unref' in timer) timer.unref();
      console.log(`[socket] Disconnected: ${socket.id} (${reason}); grace period started`);
    });
  });
}
