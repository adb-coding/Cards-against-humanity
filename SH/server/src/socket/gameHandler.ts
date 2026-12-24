import type { GameEngine } from '../game/GameEngine.js';
import type { GameRoom } from '../game/GameRoom.js';
import type { GameSocket, IO, WithSeat } from './handler.js';

/**
 * Game-phase actions. Every rule is enforced by the engine, which refuses anything that is out of
 * turn or out of phase; here we only announce what happened. `withSeat` then sends the new state.
 */
export function registerGameHandlers(
  io: IO,
  socket: GameSocket,
  withSeat: WithSeat,
  channel: (code: string) => string,
): void {
  const withGame = (fn: (engine: GameEngine, playerId: string, room: GameRoom) => void) =>
    withSeat((room, playerId) => {
      const engine = room.getEngine();
      if (engine && !engine.isGameOver()) fn(engine, playerId, room);
    });
  const everyone = (room: GameRoom) => io.to(channel(room.code));

  socket.on('game:nominate-chancellor', (data) =>
    withGame((engine, id) => {
      engine.nominateChancellor(id, String(data?.targetId));
    }),
  );

  socket.on('game:cast-vote', (data) =>
    withGame((engine, id, room) => {
      const { accepted, allVoted } = engine.castVote(id, data?.vote);
      if (!accepted || !allVoted) return; // the vote itself stays hidden until everyone has voted

      const { hitlerChancellor, ...result } = engine.resolveElection();
      everyone(room).emit('game:election-result', result);
      if (hitlerChancellor) return;
      if (result.passed) {
        engine.presidentDrawPolicies();
        return;
      }
      const chaos = engine.checkChaos();
      if (chaos.chaos) {
        everyone(room).emit('game:chaos', { enactedPolicy: chaos.policy!, slot: chaos.slot! });
        if (engine.isGameOver()) return;
      }
      engine.advanceToNextRound();
    }),
  );

  socket.on('game:president-discard', (data) =>
    withGame((engine, id) => {
      if (id === engine.getPresidentId()) engine.presidentDiscard(data?.discardIndex);
    }),
  );

  socket.on('game:chancellor-enact', (data) =>
    withGame((engine, id, room) => {
      if (id !== engine.getChancellorId()) return;
      const result = engine.chancellorEnact(data?.enactIndex);
      if (!result) return;

      everyone(room).emit('game:policy-enacted', { policy: result.enacted, slot: result.slot });
      if (engine.isGameOver()) return;
      if (result.executiveAction === 'none') {
        engine.advanceToNextRound();
        return;
      }
      everyone(room).emit('game:executive-action-notification', {
        action: result.executiveAction,
        presidentName: engine.getPlayerName(engine.getPresidentId()),
      });
    }),
  );

  socket.on('game:request-veto', () =>
    withGame((engine, id) => {
      if (id === engine.getChancellorId()) engine.chancellorRequestVeto();
    }),
  );

  socket.on('game:veto-response', (data) =>
    withGame((engine, id, room) => {
      if (id !== engine.getPresidentId()) return;
      const result = engine.presidentRespondToVeto(data?.response);
      if (!result?.accepted) return; // refused: the Chancellor has to enact one of the two
      if (result.chaos) {
        everyone(room).emit('game:chaos', { enactedPolicy: result.chaosPolicy!, slot: result.chaosSlot! });
        if (engine.isGameOver()) return;
      }
      engine.advanceToNextRound();
    }),
  );

  socket.on('game:investigate-player', (data) =>
    withGame((engine, id, room) => {
      const targetId = String(data?.targetId);
      const result = engine.investigatePlayer(id, targetId);
      if (!result) return;
      const report = { targetId, targetName: result.targetName, team: result.team };
      room.get(id)?.investigations.push(report);
      socket.emit('game:investigation-result', report);
      everyone(room).emit('game:executive-action-notification', {
        action: 'investigate-loyalty',
        presidentName: engine.getPlayerName(id),
        targetName: result.targetName,
      });
      engine.advanceToNextRound();
    }),
  );

  socket.on('game:special-election', (data) =>
    withGame((engine, id, room) => {
      const targetId = String(data?.targetId);
      if (!engine.callSpecialElection(id, targetId)) return;
      everyone(room).emit('game:executive-action-notification', {
        action: 'special-election',
        presidentName: engine.getPlayerName(id),
        targetName: engine.getPlayerName(targetId),
      });
    }),
  );

  socket.on('game:execute-player', (data) =>
    withGame((engine, id, room) => {
      const result = engine.executePlayer(id, String(data?.targetId));
      if (!result) return;
      everyone(room).emit('game:executive-action-notification', {
        action: 'execution',
        presidentName: engine.getPlayerName(id),
        targetName: result.targetName,
      });
      if (!result.hitlerKilled) engine.advanceToNextRound();
    }),
  );

  socket.on('game:policy-peek-acknowledge', () =>
    withGame((engine, id) => {
      if (engine.acknowledgePolicyPeek(id)) engine.advanceToNextRound();
    }),
  );
}
