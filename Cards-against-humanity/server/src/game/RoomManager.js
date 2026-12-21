import { Room } from './Room.js';

const rooms = new Map();

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

export const RoomManager = {
  createRoom(hostId, hostName, options, reconnectToken, socketId) {
    const code = generateCode();
    const room = new Room(code, hostId, hostName, options, reconnectToken, socketId);
    rooms.set(code, room);
    return room;
  },

  getRoom(code) { return rooms.get((code || '').toUpperCase()) || null; },
  deleteRoom(code) { rooms.delete(code.toUpperCase()); },

  findRoomByPlayer(playerId) {
    for (const room of rooms.values()) if (room.players.has(playerId)) return room;
    return null;
  },

  findPlayerBySocketId(socketId) {
    for (const room of rooms.values()) {
      for (const player of room.players.values()) {
        if (player.socketId === socketId) return { room, player };
      }
    }
    return null;
  },
};
