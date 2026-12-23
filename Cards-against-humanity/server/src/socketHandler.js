import { randomBytes, randomUUID } from 'node:crypto';
import { RoomManager } from './game/RoomManager.js';
import { GameEngine } from './game/GameEngine.js';
import { availableOptions } from './data/index.js';

/** Durations in milliseconds (shortened in tests). */
export const TIMING = {
  minute: 60_000,
  /** An unlimited seat timeout is checked again this often, in case the room has emptied. */
  unlimitedRecheck: 3 * 60 * 60_000,
  /** An offline host is replaced by a connected player after this long, so the game can go on. */
  hostHandover: 60_000,
};

function issueReconnectToken() {
  return randomBytes(32).toString('hex');
}

function getPlayerContext(socket) {
  return RoomManager.findPlayerBySocketId(socket.id);
}

function sendHand(io, room, playerId) {
  const player = room.getPlayer(playerId);
  if (!player?.socketId) return;
  io.to(player.socketId).emit('game:dealtHand', {
    hand: player.hand,
    redrawsLeft: room.redrawsLeft(playerId),
  });
}

function buildRecoveryState(room, player) {
  const playerIds = [...room.players.keys()];
  const czarId = room.getCzarId();
  const nonCzarIds = playerIds.filter((id) => id !== czarId);
  const state = {
    roomCode: room.code,
    playerId: player.id,
    playerName: player.name,
    hostId: room.hostId,
    players: room.getPlayerList(),
    settings: room.settings,
    phase: room.phase,
    roundNumber: room.round,
    czarId,
    currentBlackCard: room.currentBlackCard,
    myHand: player.hand,
    redrawsLeft: room.redrawsLeft(player.id),
    scores: room.getScores(),
    submittedIds: [...room.submissions.keys()],
    totalNeeded: nonCzarIds.length,
    mySubmission: room.submissions.get(player.id) || null,
    submissions: [],
    submissionCount: room.submissionOrder.length,
    revealed: [...room.revealed],
    winningSubmissionId: null,
    authors: [],
    roundWinner: null,
    gameWinner: null,
    skipReason: null,
  };

  // Keep the Czar's private reading phase private after a reconnect.
  if (room.phase === 'reading' && player.id === czarId) {
    state.submissions = GameEngine.getAnonymousSubmissions(room);
  } else if (room.phase === 'judging' || room.phase === 'scoring' || room.phase === 'ended') {
    state.submissions = GameEngine.getAnonymousSubmissions(room);
  }

  if (room.phase === 'scoring' || room.phase === 'ended') {
    state.authors = room.submissionOrder.map((pid, submissionId) => ({
      submissionId,
      playerId: pid,
      name: room.getPlayer(pid)?.name ?? 'Someone who left',
    }));
    if (room.roundWinner) {
      state.winningSubmissionId = room.submissionOrder.indexOf(room.roundWinner);
      const winner = room.getPlayer(room.roundWinner);
      state.roundWinner = {
        id: room.roundWinner,
        name: winner?.name || 'Unknown',
        cards: room.submissions.get(room.roundWinner) || [],
      };
    }
  }

  if (room.phase === 'ended') {
    const winner = [...room.players.values()].find((candidate) => candidate.score >= 8);
    state.gameWinner = winner ? { id: winner.id, name: winner.name } : null;
  }

  return state;
}

/** Keeps a disconnected player's seat for as long as the room timeout says. */
function scheduleRemoval(io, room, player) {
  clearTimeout(player.disconnectTimer);
  const minutes = room.settings.seatTimeout;
  const deadline = minutes > 0 ? player.disconnectedAt + minutes * TIMING.minute : Date.now() + TIMING.unlimitedRecheck;
  player.disconnectTimer = setTimeout(() => {
    const someoneHere = [...room.players.values()].some((p) => p.isConnected);
    if (minutes === 0 && someoneHere) scheduleRemoval(io, room, player);
    else permanentlyRemovePlayer(io, room, player.id);
  }, Math.max(0, deadline - Date.now()));
  player.disconnectTimer.unref();
}

/** Hands the room over when its host stays offline, since only the host can start the next round. */
function scheduleHostHandover(io, room) {
  clearTimeout(room.hostTimer);
  room.hostTimer = setTimeout(() => {
    const host = room.getPlayer(room.hostId);
    if (host?.isConnected) return;
    const next = [...room.players.values()].find((p) => p.isConnected);
    if (!next) return; // whoever comes back first will take care of it
    room.hostId = next.id;
    io.to(room.code).emit('room:hostChanged', { newHostId: next.id });
  }, TIMING.hostHandover);
  room.hostTimer.unref();
}

function permanentlyRemovePlayer(io, room, playerId) {
  const player = room.getPlayer(playerId);
  if (!player) return;

  const wasCzar = room.getCzarId() === playerId;
  const seatIndex = room.getOrderedPlayers().indexOf(playerId);
  const playerName = player.name;
  room.removePlayer(playerId);

  if (room.players.size === 0) {
    clearTimeout(room.hostTimer);
    RoomManager.deleteRoom(room.code);
    console.log(`[disconnect] Room ${room.code} deleted (empty)`);
    return;
  }

  if (room.hostId === playerId) {
    const next = [...room.players.values()].find((p) => p.isConnected) ?? room.players.values().next().value;
    room.hostId = next.id;
    io.to(room.code).emit('room:hostChanged', { newHostId: room.hostId });
  }

  io.to(room.code).emit('room:playerLeft', {
    playerId,
    playerName,
    players: room.getPlayerList(),
  });

  // Keep the Czar's crown on the same player, or pass it to the next one if it was the Czar who
  // left: the next round moves it forward by one, so point at the seat just before.
  if (room.phase !== 'lobby') {
    if (wasCzar) room.czarIndex = (seatIndex - 1 + room.players.size) % room.players.size;
    else if (seatIndex < room.czarIndex) room.czarIndex -= 1;
  }

  if (room.phase !== 'lobby' && room.players.size < 2) {
    room.resetToLobby();
    io.to(room.code).emit('room:backToLobby', {
      players: room.getPlayerList(), hostId: room.hostId, settings: room.settings,
    });
    return;
  }

  // The round cannot be completed fairly without them: skip it.
  if (ROUND_PHASES.includes(room.phase)) {
    for (const [pid, cards] of room.submissions) {
      const owner = room.getPlayer(pid);
      if (owner) owner.hand.push(...cards);
    }
    room.submissions.clear();
    room.submissionOrder = [];
    room.revealed.clear();
    room.phase = 'scoring';
    room.roundWinner = null;
    io.to(room.code).emit('game:roundSkipped', {
      reason: `${playerName} left the game.`,
      phase: 'scoring',
      scores: room.getScores(),
    });
  }

  console.log(`[disconnect] ${playerName} permanently removed from room ${room.code}`);
}

const ROUND_PHASES = ['playing', 'reading', 'judging'];

export function registerSocketHandlers(io, socket) {
  console.log(`[connect] ${socket.id}`);
  socket.emit('room:options', availableOptions);

  socket.on('room:create', ({ playerName, options } = {}) => {
    if (!playerName?.trim()) return socket.emit('room:error', { message: 'Player name is required.' });
    const playerId = randomUUID();
    const reconnectToken = issueReconnectToken();
    const room = RoomManager.createRoom(playerId, playerName.trim(), options, reconnectToken, socket.id);
    socket.join(room.code);
    socket.emit('room:created', {
      roomCode: room.code, playerId, playerName: playerName.trim(),
      reconnectToken, players: room.getPlayerList(), settings: room.settings,
    });
    console.log(`[room:create] ${playerName} created room ${room.code} with settings: ${JSON.stringify(room.settings)}`);
  });

  socket.on('room:join', ({ roomCode, playerName } = {}) => {
    if (!playerName?.trim()) return socket.emit('room:error', { message: 'Player name is required.' });
    const room = RoomManager.getRoom(roomCode || '');
    if (!room) return socket.emit('room:error', { message: 'Room not found.' });
    if (room.phase !== 'lobby') return socket.emit('room:error', { message: 'Game already in progress.' });
    if (room.players.size >= 10) return socket.emit('room:error', { message: 'Room is full.' });
    if (room.hasName(playerName.trim())) return socket.emit('room:error', { message: 'That name is already taken in this room.' });

    const playerId = randomUUID();
    const reconnectToken = issueReconnectToken();
    room.addPlayer(playerId, playerName.trim(), reconnectToken, socket.id);
    socket.join(room.code);
    socket.emit('room:joined', {
      roomCode: room.code, playerId, playerName: playerName.trim(),
      reconnectToken, players: room.getPlayerList(), hostId: room.hostId, settings: room.settings,
    });
    socket.to(room.code).emit('room:playerJoined', {
      player: { id: playerId, name: playerName.trim() },
      players: room.getPlayerList(),
    });
    console.log(`[room:join] ${playerName} joined room ${room.code}`);
  });

  // Lets a phone that has just been unlocked check that its connection is still alive.
  socket.on('player:ping', (ack) => typeof ack === 'function' && ack());

  socket.on('player:reconnect', ({ roomCode, playerId, reconnectToken } = {}) => {
    const room = RoomManager.getRoom(roomCode);
    const player = room?.getPlayer(playerId);
    if (!room || !player || typeof reconnectToken !== 'string' || player.reconnectToken !== reconnectToken) {
      socket.emit('player:reconnectFailed', { message: 'Your previous game session is no longer available. Please join a room again.' });
      return;
    }

    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
    player.disconnectedAt = null;
    // The first one back after everybody left finds the others with their full time again.
    if (![...room.players.values()].some((p) => p.isConnected)) {
      for (const other of room.players.values()) {
        if (other === player) continue;
        other.disconnectedAt = Date.now();
        scheduleRemoval(io, room, other);
      }
    }
    player.socketId = socket.id;
    player.isConnected = true;
    if (!room.getPlayer(room.hostId)?.isConnected) scheduleHostHandover(io, room);
    socket.join(room.code);
    socket.emit('player:reconnected', buildRecoveryState(room, player));
    io.to(room.code).emit('room:playerConnectionChanged', {
      playerId: player.id, isConnected: true, players: room.getPlayerList(),
    });
    console.log(`[reconnect] ${player.name} reconnected to room ${room.code}`);
  });

  socket.on('room:updateSettings', (settings = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('room:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('room:error', { message: 'Only the host can change the settings.' });
    if (room.phase !== 'lobby') return socket.emit('room:error', { message: 'Settings can only change in the lobby.' });
    room.applySettings(settings);
    for (const p of room.players.values()) if (!p.isConnected) scheduleRemoval(io, room, p);
    io.to(room.code).emit('room:settings', { settings: room.settings });
  });

  /** Seats a player gives up on purpose are freed at once, unlike a dropped connection. */
  const vacate = (room, player, message) => {
    const old = player.socketId ? io.sockets.sockets.get(player.socketId) : null;
    if (old) {
      old.leave(room.code);
      old.emit('room:left', { message });
    }
    player.socketId = null;
    player.isConnected = false;
    permanentlyRemovePlayer(io, room, player.id);
  };

  socket.on('room:leave', () => {
    const context = getPlayerContext(socket);
    if (context) vacate(context.room, context.player, null);
  });

  socket.on('room:kick', ({ playerId } = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('room:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('room:error', { message: 'Only the host can remove a player.' });
    const target = room.getPlayer(playerId);
    if (target && target !== player) vacate(room, target, 'The host removed you from the room.');
  });

  socket.on('game:start', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('game:error', { message: 'Only the host can start the game.' });
    const result = GameEngine.startGame(room);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:started', result);
    for (const playerId of room.players.keys()) sendHand(io, room, playerId);
    console.log(`[game:start] Room ${room.code} started`);
  });

  socket.on('game:redrawHand', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.redrawHand(room, player.id);
    if (result.error) return socket.emit('game:error', { message: result.error });
    socket.emit('game:dealtHand', { hand: result.hand, redrawsLeft: result.redrawsLeft, redrawn: true });
  });

  socket.on('game:submitCards', ({ cardIds } = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.submitCards(room, player.id, cardIds || []);
    if (result.error) return socket.emit('game:error', { message: result.error });
    sendHand(io, room, player.id);
    io.to(room.code).emit('game:playerSubmitted', {
      playerId: player.id, submittedIds: result.submittedIds,
      submittedCount: result.submittedCount, totalNeeded: result.totalNeeded,
    });
    if (result.allSubmitted) {
      const reading = GameEngine.buildReadingState(room);
      io.to(room.code).emit('game:allSubmitted', { phase: reading.phase, count: reading.submissions.length });
      const czar = room.getPlayer(room.getCzarId());
      if (czar?.socketId) io.to(czar.socketId).emit('game:submissionsRevealed', { submissions: reading.submissions });
    }
  });

  socket.on('game:czarReveal', ({ submissionId } = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.revealSubmission(room, player.id, submissionId);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:readingProgress', { revealed: result.revealed });
  });

  socket.on('game:czarContinue', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.startJudging(room, player.id);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:judgingStarted', result);
  });

  socket.on('game:judgeWinner', ({ submissionId } = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.judgeWinner(room, player.id, submissionId);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:roundWon', result);
    if (result.gameOver) {
      room.phase = 'ended';
      io.to(room.code).emit('game:ended', {
        scores: result.scores,
        winner: { id: result.winnerId, name: result.winnerName },
      });
    }
  });

  socket.on('game:nextRound', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('game:error', { message: 'Only the host can advance rounds.' });
    const result = GameEngine.nextRound(room);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:nextRound', result);
    for (const playerId of room.players.keys()) sendHand(io, room, playerId);
  });

  socket.on('game:playAgain', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('game:error', { message: 'Only the host can restart.' });
    if (room.phase !== 'ended') return socket.emit('game:error', { message: 'The game is not over yet.' });
    room.resetToLobby();
    io.to(room.code).emit('room:backToLobby', {
      players: room.getPlayerList(), hostId: room.hostId, settings: room.settings,
    });
  });

  socket.on('disconnect', () => {
    const context = getPlayerContext(socket);
    if (!context) return;
    const { room, player } = context;
    // Ignore a stale disconnect event from an older socket after a successful reconnect.
    if (player.socketId !== socket.id) return;

    player.isConnected = false;
    player.socketId = null;
    player.disconnectedAt = Date.now();
    scheduleRemoval(io, room, player);
    if (room.hostId === player.id) scheduleHostHandover(io, room);
    io.to(room.code).emit('room:playerConnectionChanged', {
      playerId: player.id, isConnected: false, players: room.getPlayerList(),
    });
    console.log(`[disconnect] ${player.name} disconnected; seat kept`);
  });
}
