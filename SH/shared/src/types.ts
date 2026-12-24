export type Team = 'liberal' | 'fascist';

export type Role = 'liberal' | 'fascist' | 'hitler';

export type PolicyType = 'liberal' | 'fascist';

export type GamePhase =
  | 'chancellor-nomination'
  | 'election'
  | 'legislative-president'
  | 'legislative-chancellor'
  | 'veto-requested'
  | 'policy-enacted'
  | 'executive-action'
  | 'game-over';

export type ExecutiveAction =
  | 'none'
  | 'investigate-loyalty'
  | 'special-election'
  | 'policy-peek'
  | 'execution';

export type Vote = 'ja' | 'nein';

export type WinCondition =
  | 'liberal-policies'
  | 'fascist-policies'
  | 'hitler-assassinated'
  | 'hitler-chancellor';

export type VetoResponse = 'accept' | 'reject';

export interface LobbyPlayer {
  id: string;
  name: string;
  isHost: boolean;
  /** False while the player's phone is locked, reloading or out of coverage: the seat is kept. */
  connected: boolean;
}

export interface RoomSettings {
  /** How long a disconnected player keeps their seat, in minutes (see SEAT_TIMEOUT_OPTIONS). */
  seatTimeoutMinutes: number;
}

export interface PlayerState {
  id: string;
  name: string;
  role: Role;
  team: Team;
}

export interface DossierRevealPayload {
  you: {
    name: string;
    role: Role;
    team: Team;
  };
  knownFascists: string[];
  knownHitler: string | null;
}

export interface BoardPlayer {
  id: string;
  name: string;
  isAlive: boolean;
  isPresident: boolean;
  isChancellor: boolean;
  isPreviousPresident: boolean;
  isPreviousChancellor: boolean;
  isTermLimited: boolean;
  hasBeenInvestigated: boolean;
}

export interface GameBoardState {
  phase: GamePhase;
  players: BoardPlayer[];
  playerCount: number;
  liberalPolicies: number;
  fascistPolicies: number;
  electionTracker: number;
  drawPileCount: number;
  discardPileCount: number;
  presidentId: string;
  chancellorCandidateId: string | null;
  chancellorId: string | null;
  vetoUnlocked: boolean;
  executiveAction: ExecutiveAction | null;
  /** Ids of players who have already voted in the current election (votes stay secret). */
  votedPlayerIds: string[];
  /** Votes of the most recent election, public until the next chancellor nomination. */
  lastVotes: Record<string, Vote> | null;
}

export interface ElectionResult {
  votes: Record<string, Vote>;
  passed: boolean;
  chancellorId: string;
}

export interface InvestigationPayload {
  targetId: string;
  targetName: string;
  team: Team;
}

export interface GameOverPayload {
  winningTeam: Team;
  winCondition: WinCondition;
  players: Array<{ id: string; name: string; role: Role; team: Team; isAlive: boolean }>;
}

/** Which screen the room is on. */
export type RoomStage = 'lobby' | 'dossier' | 'board';

/**
 * Everything one player is allowed to know, rebuilt from scratch after every change. A phone that
 * was locked or reloaded gets this once and is fully up to date.
 */
export interface SessionView {
  roomCode: string;
  youId: string;
  stage: RoomStage;
  players: LobbyPlayer[];
  settings: RoomSettings;
  /** Your secret role; null in the lobby. */
  dossier: DossierRevealPayload | null;
  /** Dossier stage: ids of the players who still have to read their dossier. */
  unreadIds: string[];
  board: GameBoardState | null;
  /** Policies you must act on right now: 3 as President, 2 as Chancellor. */
  hand: PolicyType[] | null;
  canVeto: boolean;
  /** Policy Peek: the top 3 policies, until you confirm. */
  peek: PolicyType[] | null;
  /** Party memberships you have investigated in this game. */
  investigations: InvestigationPayload[];
  gameOver: GameOverPayload | null;
}

export interface SessionInfo {
  roomCode: string;
  /** Secret that gives a browser its seat back. */
  token: string;
}
