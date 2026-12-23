import type {
  ElectionResult,
  ExecutiveAction,
  InvestigationPayload,
  PolicyType,
  RoomSettings,
  SessionInfo,
  SessionView,
  VetoResponse,
  Vote,
} from './types.js';

export type Ack<T = object> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface ClientToServerEvents {
  'room:create': (data: { playerName: string }, ack: Ack<{ session: SessionInfo }>) => void;
  'room:join': (data: { playerName: string; roomCode: string }, ack: Ack<{ session: SessionInfo }>) => void;
  /** `fromBackup`: the session came from long-term storage, so it must not steal a seat that is in use. */
  'room:resume': (data: SessionInfo & { fromBackup: boolean }, ack: Ack) => void;
  'room:leave': () => void;
  'host:settings': (data: Partial<RoomSettings>) => void;
  'host:kick': (data: { playerId: string }) => void;
  'host:start-game': () => void;
  /** Stops the current game and takes everyone back to the lobby. */
  'host:end-game': () => void;
  'host:play-again': () => void;
  'game:dossier-ready': () => void;
  'game:nominate-chancellor': (data: { targetId: string }) => void;
  'game:cast-vote': (data: { vote: Vote }) => void;
  'game:president-discard': (data: { discardIndex: number }) => void;
  'game:chancellor-enact': (data: { enactIndex: number }) => void;
  'game:request-veto': () => void;
  'game:veto-response': (data: { response: VetoResponse }) => void;
  'game:investigate-player': (data: { targetId: string }) => void;
  'game:special-election': (data: { targetId: string }) => void;
  'game:execute-player': (data: { targetId: string }) => void;
  'game:policy-peek-acknowledge': () => void;
}

export interface ServerToClientEvents {
  /** The whole state, as this player may see it. */
  state: (view: SessionView) => void;
  notice: (data: { message: string }) => void;
  /** The seat was removed, or taken over from another tab or device. */
  'session:ended': (data: { reason: 'replaced' | 'removed' | 'closed'; message: string }) => void;
  /** "Are you still there?": lets the server tell a live tab from a phone that died silently. */
  'session:probe': (ack: (alive: true) => void) => void;

  // One-off announcements. Missing one is harmless: `state` always has the outcome.
  'game:election-result': (data: ElectionResult) => void;
  'game:policy-enacted': (data: { policy: PolicyType; slot: number }) => void;
  'game:chaos': (data: { enactedPolicy: PolicyType; slot: number }) => void;
  'game:investigation-result': (data: InvestigationPayload) => void;
  'game:executive-action-notification': (data: {
    action: ExecutiveAction;
    presidentName: string;
    targetName?: string;
  }) => void;
}
