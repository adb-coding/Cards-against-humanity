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

export default socket;
