import { randomBytes, randomUUID } from 'node:crypto';
import { RoomManager } from './game/RoomManager.js';
import { GameEngine } from './game/GameEngine.js';
import { availableOptions } from './data/index.js';

const DISCONNECT_GRACE_PERIOD_MS = 2 * 60 * 1000;

function issueReconnectToken() {
  return randomBytes(32).toString('hex');
}

function getPlayerContext(socket) {
  return RoomManager.findPlayerBySocketId(socket.id);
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
    phase: room.phase,
    roundNumber: room.round,
    czarId,
    currentBlackCard: room.currentBlackCard,
    myHand: player.hand,
    submissions: [],
    scores: room.getScores(),
    roundWinner: null,
    gameWinner: null,
    submittedCount: room.submissions.size,
    totalNeeded: nonCzarIds.length,
    hasSubmitted: room.submissions.has(player.id),
    maxRedraws: room.maxRedraws,
    myRedraws: player.redraws ?? 0,
  };

  if (room.phase === 'judging') {
    state.submissions = room.submissionOrder.map((playerId, index) => ({
      submissionId: index,
      cards: room.submissions.get(playerId),
    }));
  }

  if ((room.phase === 'scoring' || room.phase === 'ended') && room.roundWinner) {
    const winner = room.getPlayer(room.roundWinner);
    state.roundWinner = {
      id: room.roundWinner,
      name: winner?.name || 'Unknown',
      cards: room.submissions.get(room.roundWinner) || [],
    };
  }

  if (room.phase === 'ended') {
    const winner = [...room.players.values()].find((candidate) => candidate.score >= 8);
    state.gameWinner = winner ? { id: winner.id, name: winner.name } : null;
  }

  return state;
}

function permanentlyRemovePlayer(io, room, playerId) {
  const player = room.getPlayer(playerId);
  if (!player || player.isConnected) return;

  const playerName = player.name;
  room.removePlayer(playerId);

  if (room.players.size === 0) {
    RoomManager.deleteRoom(room.code);
    console.log(`[disconnect] Room ${room.code} deleted (empty)`);
    return;
  }

  if (room.hostId === playerId) {
    room.hostId = room.getOrderedPlayers()[0];
    io.to(room.code).emit('room:hostChanged', { newHostId: room.hostId });
  }

  io.to(room.code).emit('room:playerLeft', {
    playerId,
    playerName,
    players: room.getPlayerList(),
  });

  // Only skip a round after the reconnect grace period has expired.
  if (room.phase === 'playing' || room.phase === 'judging') {
    if (room.czarIndex >= room.players.size) room.czarIndex = 0;
    if (room.players.size >= 2) {
      room.phase = 'scoring';
      room.roundWinner = null;
      io.to(room.code).emit('game:roundSkipped', {
        reason: 'A player disconnected.',
        phase: 'scoring',
        scores: room.getScores(),
      });
    }
  }

  console.log(`[disconnect] ${playerName} permanently removed from room ${room.code}`);
}

export function registerSocketHandlers(io, socket) {
  console.log(`[connect] ${socket.id}`);

  socket.emit('room:options', availableOptions);

  socket.on('room:create', ({ playerName, options } = {}) => {
    if (!playerName?.trim()) {
      return socket.emit('room:error', { message: 'Player name is required.' });
    }

    const playerId = randomUUID();
    const reconnectToken = issueReconnectToken();
    const room = RoomManager.createRoom(playerId, playerName.trim(), options, reconnectToken, socket.id);
    socket.join(room.code);
    socket.emit('room:created', {
      roomCode: room.code,
      playerId,
      playerName: playerName.trim(),
      reconnectToken,
      players: room.getPlayerList(),
    });
    console.log(`[room:create] ${playerName} created room ${room.code} with options: ${JSON.stringify(options)}`);
  });

  socket.on('room:join', ({ roomCode, playerName } = {}) => {
    if (!playerName?.trim()) {
      return socket.emit('room:error', { message: 'Player name is required.' });
    }
    const room = RoomManager.getRoom(roomCode);
    if (!room) return socket.emit('room:error', { message: 'Room not found.' });
    if (room.phase !== 'lobby') return socket.emit('room:error', { message: 'Game already in progress.' });
    if (room.players.size >= 10) return socket.emit('room:error', { message: 'Room is full.' });

    const playerId = randomUUID();
    const reconnectToken = issueReconnectToken();
    room.addPlayer(playerId, playerName.trim(), reconnectToken, socket.id);
    socket.join(room.code);

    socket.emit('room:joined', {
      roomCode: room.code,
      playerId,
      playerName: playerName.trim(),
      reconnectToken,
      players: room.getPlayerList(),
      hostId: room.hostId,
    });

    socket.to(room.code).emit('room:playerJoined', {
      player: { id: playerId, name: playerName.trim() },
      players: room.getPlayerList(),
    });
    console.log(`[room:join] ${playerName} joined room ${room.code}`);
  });

  socket.on('room:leave', () => {
    const context = getPlayerContext(socket);
    if (!context) return;
    const { room, player } = context;
    room.removePlayer(player.id);
    socket.leave(room.code);
    if (room.players.size === 0) {
      RoomManager.deleteRoom(room.code);
      return;
    }
    if (room.hostId === player.id) {
      room.hostId = room.getOrderedPlayers()[0];
      io.to(room.code).emit('room:hostChanged', { newHostId: room.hostId });
    }
    io.to(room.code).emit('room:playerLeft', {
      playerId: player.id, playerName: player.name, players: room.getPlayerList(),
    });
  });

  socket.on('player:reconnect', ({ roomCode, playerId, reconnectToken } = {}) => {
    const room = roomCode ? RoomManager.getRoom(roomCode) : null;
    const player = room?.getPlayer(playerId);

    if (!room || !player || !reconnectToken || player.reconnectToken !== reconnectToken) {
      socket.emit('player:reconnectFailed', { message: 'Your previous game session is no longer available. Please join a room again.' });
      return;
    }

    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
    player.socketId = socket.id;
    player.isConnected = true;
    socket.join(room.code);

    socket.emit('player:reconnected', buildRecoveryState(room, player));
    io.to(room.code).emit('room:playerConnectionChanged', {
      playerId: player.id,
      isConnected: true,
      players: room.getPlayerList(),
    });
    console.log(`[reconnect] ${player.name} reconnected to room ${room.code}`);
  });

  socket.on('game:start', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    if (room.hostId !== player.id) return socket.emit('game:error', { message: 'Only the host can start the game.' });

    const result = GameEngine.startGame(room);
    if (result.error) return socket.emit('game:error', { message: result.error });
    io.to(room.code).emit('game:started', result);

    for (const currentPlayer of room.players.values()) {
      if (currentPlayer.socketId) io.to(currentPlayer.socketId).emit('game:dealtHand', { hand: currentPlayer.hand });
    }
    console.log(`[game:start] Room ${room.code} started`);
  });

  socket.on('game:submitCards', ({ cardIds } = {}) => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.submitCards(room, player.id, cardIds || []);
    if (result.error) return socket.emit('game:error', { message: result.error });

    io.to(room.code).emit('game:playerSubmitted', {
      playerId: player.id,
      submittedCount: result.submittedCount,
      totalNeeded: result.totalNeeded,
    });

    if (result.allSubmitted) {
      const judgingState = GameEngine.buildJudgingState(room);
      io.to(room.code).emit('game:allSubmitted', { phase: judgingState.phase });
      io.to(room.code).emit('game:submissionsRevealed', { submissions: judgingState.submissions });
    }
  });

  socket.on('game:redrawHand', () => {
    const context = getPlayerContext(socket);
    if (!context) return socket.emit('game:error', { message: 'Room not found.' });
    const { room, player } = context;
    const result = GameEngine.redrawHand(room, player.id);
    if (result.error) return socket.emit('game:error', { message: result.error });
    socket.emit('game:handRedrawn', result);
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

    for (const currentPlayer of room.players.values()) {
      if (currentPlayer.socketId) io.to(currentPlayer.socketId).emit('game:dealtHand', { hand: currentPlayer.hand });
    }
  });

  socket.on('disconnect', () => {
    const context = getPlayerContext(socket);
    if (!context) return;

    const { room, player } = context;
    player.isConnected = false;
    player.socketId = null;
    player.disconnectTimer = setTimeout(() => {
      permanentlyRemovePlayer(io, room, player.id);
    }, DISCONNECT_GRACE_PERIOD_MS);

    io.to(room.code).emit('room:playerConnectionChanged', {
      playerId: player.id,
      isConnected: false,
      players: room.getPlayerList(),
    });
    console.log(`[disconnect] ${player.name} temporarily disconnected; grace period started`);
  });
}
