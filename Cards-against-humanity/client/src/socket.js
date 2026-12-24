import { io } from 'socket.io-client';

// In production set VITE_SERVER_URL; in dev, the Vite proxy handles /cah/socket.io
const URL = import.meta.env.VITE_SERVER_URL || undefined;

const socket = io(URL, {
  path: '/cah/socket.io',
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 20000,
});

const SESSION_KEY = 'table-night-cah-session';

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function saveSession({ roomCode, playerId, playerName, reconnectToken }) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, playerId, playerName, reconnectToken }));
  } catch {
    // Storage unavailable: the game still works, but a refresh will lose the seat.
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Gives the seat up on purpose, then goes to `url`. Just closing the page would keep the seat. */
export function leaveRoom(url) {
  clearSession();
  const go = () => window.location.assign(url);
  if (!socket.connected) return go();
  socket.once('room:left', go);
  setTimeout(go, 800);
  socket.emit('room:leave');
}

export default socket;
