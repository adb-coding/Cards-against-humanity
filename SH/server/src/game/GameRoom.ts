import { randomUUID } from 'node:crypto';
import type {
  DossierRevealPayload,
  InvestigationPayload,
  LobbyPlayer,
  PlayerState,
  Role,
  RoomSettings,
  RoomStage,
  SessionView,
  Team,
} from 'shared';
import {
  DEFAULT_SETTINGS,
  HITLER_KNOWS_FASCISTS_MAX_PLAYERS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  SEAT_TIMEOUT_OPTIONS,
} from 'shared';
import { assignRoles } from './RoleAssigner.js';
import { GameEngine } from './GameEngine.js';

/** Durations in milliseconds (overridable in tests). */
export interface Timing {
  /** With an unlimited seat timeout, a room nobody is connected to is still deleted after this long. */
  idleRoomTtl: number;
  /** An offline host is replaced by a connected player after this long. */
  hostHandoverAfter: number;
  /** How often rooms are checked for expired seats. */
  sweepInterval: number;
  /** How long a tab has to prove it is alive before another one may take its seat. */
  probeTimeout: number;
}

export const DEFAULT_TIMING: Timing = {
  idleRoomTtl: 3 * 60 * 60_000,
  hostHandoverAfter: 60_000,
  sweepInterval: 10_000,
  probeTimeout: 2_000,
};

/**
 * A place at the table. It belongs to a secret token kept by the player's browser, not to a
 * socket: locking the phone, reloading or losing coverage never costs a player their seat.
 */
export interface Seat {
  id: string;
  token: string;
  name: string;
  socketId: string | null;
  offlineSince: number | null;
  isHost: boolean;
  investigations: InvestigationPayload[];
}

export interface RoomHooks {
  /** One-off message for everybody in the room. */
  onNotice: (message: string) => void;
  /** A seat was removed: tell that socket its session is over. */
  onRemoved: (socketId: string, message: string) => void;
}

function teamForRole(role: Role): Team {
  return role === 'liberal' ? 'liberal' : 'fascist';
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export class GameRoom {
  readonly code: string;
  readonly settings: RoomSettings = { ...DEFAULT_SETTINGS };
  private seats: Seat[] = [];
  private stage: RoomStage = 'lobby';
  private roles: PlayerState[] = [];
  private engine: GameEngine | null = null;
  private dossierRead = new Set<string>();

  constructor(
    code: string,
    private readonly timing: Timing,
    private readonly hooks: RoomHooks,
  ) {
    this.code = code;
  }

  // ── Seats ──────────────────────────────────────────────

  get(playerId: string): Seat | undefined {
    return this.seats.find((s) => s.id === playerId);
  }

  findByToken(token: string): Seat | undefined {
    return token ? this.seats.find((s) => s.token === token) : undefined;
  }

  get allSeats(): readonly Seat[] {
    return this.seats;
  }

  get isEmpty(): boolean {
    return this.seats.length === 0;
  }

  get playerCount(): number {
    return this.seats.length;
  }

  isHost(playerId: string): boolean {
    return this.get(playerId)?.isHost ?? false;
  }

  getEngine(): GameEngine | null {
    return this.engine;
  }

  /** A game is being played and has no winner yet. */
  private get inProgress(): boolean {
    return this.stage === 'dossier' || (this.stage === 'board' && !this.engine?.isGameOver());
  }

  /** Adds a player to the lobby, or hands a disconnected seat back to someone rejoining by name mid-game. */
  join(rawName: string): { seat: Seat } | { error: string } {
    const name = rawName.trim().slice(0, 20);
    if (!name) return { error: 'Name is required.' };

    if (this.stage !== 'lobby') {
      const seat = this.seats.find((s) => !s.socketId && sameName(s.name, name));
      if (!seat) return { error: 'Game already in progress.' };
      seat.token = randomUUID();
      return { seat };
    }
    if (this.seats.length >= MAX_PLAYERS) return { error: 'Room is full.' };
    if (this.seats.some((s) => sameName(s.name, name))) return { error: 'Name already taken in this room.' };

    const seat: Seat = {
      id: randomUUID().slice(0, 8),
      token: randomUUID(),
      name,
      socketId: null,
      offlineSince: Date.now(),
      isHost: this.seats.length === 0,
      investigations: [],
    };
    this.seats.push(seat);
    return { seat };
  }

  /** Binds a socket to a seat. Returns the socket that previously held it, if any. */
  attach(seat: Seat, socketId: string): string | null {
    const previous = seat.socketId && seat.socketId !== socketId ? seat.socketId : null;
    if (!this.seats.some((s) => s.socketId)) this.restartOfflineClocks();
    seat.socketId = socketId;
    seat.offlineSince = null;
    return previous;
  }

  detach(socketId: string): void {
    const seat = this.seats.find((s) => s.socketId === socketId);
    if (!seat) return;
    seat.socketId = null;
    seat.offlineSince = Date.now();
  }

  /** The player gives up their seat for good (or is removed by the host or by the room timeout). */
  removePlayer(playerId: string, message = 'You left the room.'): void {
    const seat = this.get(playerId);
    if (!seat) return;
    const socketId = seat.socketId;
    // The secret roles only add up with everyone still in play, so losing a living player ends the game.
    const breaksGame = this.inProgress && (this.stage === 'dossier' || this.engine!.isPlayerAlive(playerId));

    this.seats = this.seats.filter((s) => s !== seat);
    this.ensureHost();
    if (socketId) this.hooks.onRemoved(socketId, message);
    if (breaksGame && !this.isEmpty) {
      this.backToLobby();
      this.hooks.onNotice(`${seat.name} left, so the game was stopped.`);
    }
  }

  kick(byId: string, targetId: string): string | null {
    if (!this.isHost(byId)) return 'Only the host can remove a player.';
    if (byId !== targetId) this.removePlayer(targetId, 'The host removed you from the room.');
    return null;
  }

  private ensureHost(): void {
    if (this.seats.length === 0 || this.seats.some((s) => s.isHost)) return;
    (this.seats.find((s) => s.socketId) ?? this.seats[0]).isHost = true;
  }

  private restartOfflineClocks(): void {
    const now = Date.now();
    for (const s of this.seats) if (!s.socketId) s.offlineSince = now;
  }

  /**
   * Periodic cleanup: applies the room timeout and replaces a missing host.
   * `closed` means the room should be deleted.
   */
  sweep(now: number): { changed: boolean; closed: boolean } {
    const timeout = this.settings.seatTimeoutMinutes > 0 ? this.settings.seatTimeoutMinutes * 60_000 : Infinity;
    const awayFor = (s: Seat) => (s.socketId || s.offlineSince === null ? 0 : now - s.offlineSince);

    if (!this.seats.some((s) => s.socketId)) {
      // Everybody is away: nobody is being held up, so seats expire together with the room.
      const idle = Math.min(...this.seats.map(awayFor));
      return { changed: false, closed: idle > Math.min(timeout, this.timing.idleRoomTtl) };
    }

    let changed = false;
    // Executed players, and everyone once the game is over, hold nobody up.
    const stage = this.stage;
    const holdsUpOthers = (s: Seat) =>
      this.stage !== 'board' || (this.inProgress && this.engine!.isPlayerAlive(s.id));
    for (const seat of this.seats.filter((s) => awayFor(s) > timeout)) {
      if (!holdsUpOthers(seat)) continue;
      this.removePlayer(seat.id);
      changed = true;
      if (this.stage !== stage) break; // back in the lobby, where everyone's clock starts again
    }

    const host = this.seats.find((s) => s.isHost);
    if (host && awayFor(host) > this.timing.hostHandoverAfter) {
      const next = this.seats.find((s) => s.socketId);
      if (next) {
        host.isHost = false;
        next.isHost = true;
        this.hooks.onNotice(`${host.name} is offline: ${next.name} is the new host.`);
        changed = true;
      }
    }
    return { changed, closed: false };
  }

  // ── Lobby ──────────────────────────────────────────────

  updateSettings(playerId: string, patch: Partial<RoomSettings>): string | null {
    if (!this.isHost(playerId)) return 'Only the host can change the settings.';
    if (this.stage !== 'lobby') return 'Settings can only change in the lobby.';
    if (SEAT_TIMEOUT_OPTIONS.includes(patch.seatTimeoutMinutes as number)) {
      this.settings.seatTimeoutMinutes = patch.seatTimeoutMinutes as number;
    }
    return null;
  }

  startGame(playerId: string): string | null {
    if (!this.isHost(playerId)) return 'Only the host can start the game.';
    if (this.stage !== 'lobby') return null;
    const problem = this.cannotStart();
    if (problem) return problem;
    this.deal();
    return null;
  }

  /** New game with the same players; falls back to the lobby when somebody is missing. */
  playAgain(playerId: string): string | null {
    if (!this.isHost(playerId)) return 'Only the host can restart the game.';
    if (this.stage !== 'board' || !this.engine?.isGameOver()) return null;
    const problem = this.cannotStart();
    if (problem) {
      this.backToLobby();
      return problem;
    }
    this.deal();
    return null;
  }

  endGame(playerId: string): string | null {
    if (!this.isHost(playerId)) return 'Only the host can end the game.';
    if (this.stage === 'lobby') return null;
    const wasInProgress = this.inProgress;
    this.backToLobby();
    if (wasInProgress) this.hooks.onNotice('The host ended the game.');
    return null;
  }

  private cannotStart(): string | null {
    if (this.seats.length < MIN_PLAYERS) return `Need at least ${MIN_PLAYERS} players.`;
    const offline = this.seats.filter((s) => !s.socketId).map((s) => s.name);
    if (offline.length > 0) return `Wait for ${offline.join(', ')} to reconnect, or remove them.`;
    return null;
  }

  private backToLobby(): void {
    this.stage = 'lobby';
    this.engine = null;
    this.roles = [];
    this.dossierRead.clear();
    for (const s of this.seats) s.investigations = [];
    this.restartOfflineClocks();
  }

  private deal(): void {
    const roles = assignRoles(this.seats.length);
    this.roles = this.seats.map((s, i) => ({
      id: s.id,
      name: s.name,
      role: roles[i],
      team: teamForRole(roles[i]),
    }));
    this.engine = null;
    this.dossierRead.clear();
    for (const s of this.seats) s.investigations = [];
    this.stage = 'dossier';
  }

  /** Once everyone has read their dossier the board opens. */
  markDossierRead(playerId: string): void {
    if (this.stage !== 'dossier' || !this.get(playerId)) return;
    this.dossierRead.add(playerId);
    if (this.seats.every((s) => this.dossierRead.has(s.id))) {
      this.engine = new GameEngine(this.roles);
      this.stage = 'board';
    }
  }

  // ── Views ──────────────────────────────────────────────

  private lobbyPlayers(): LobbyPlayer[] {
    return this.seats.map((s) => ({
      id: s.id,
      name: s.name,
      isHost: s.isHost,
      connected: s.socketId !== null,
    }));
  }

  dossierFor(playerId: string): DossierRevealPayload | null {
    const me = this.roles.find((p) => p.id === playerId);
    if (!me) return null;

    const fascists = this.roles.filter((p) => p.role === 'fascist');
    const hitler = this.roles.find((p) => p.role === 'hitler');
    const payload: DossierRevealPayload = {
      you: { name: me.name, role: me.role, team: me.team },
      knownFascists: [],
      knownHitler: null,
    };
    if (me.role === 'fascist') {
      payload.knownFascists = fascists.filter((p) => p.id !== playerId).map((p) => p.name);
      payload.knownHitler = hitler?.name ?? null;
    } else if (me.role === 'hitler' && this.roles.length <= HITLER_KNOWS_FASCISTS_MAX_PLAYERS) {
      payload.knownFascists = fascists.map((p) => p.name);
    }
    return payload;
  }

  viewFor(seat: Seat): SessionView {
    const engine = this.engine;
    return {
      roomCode: this.code,
      youId: seat.id,
      stage: this.stage,
      players: this.lobbyPlayers(),
      settings: this.settings,
      dossier: this.dossierFor(seat.id),
      unreadIds: this.stage === 'dossier' ? this.seats.filter((s) => !this.dossierRead.has(s.id)).map((s) => s.id) : [],
      board: engine?.getPublicState() ?? null,
      hand: engine?.getHandFor(seat.id) ?? null,
      canVeto: engine !== null && engine.canVeto && engine.getChancellorId() === seat.id,
      peek: engine?.getPeekFor(seat.id) ?? null,
      investigations: seat.investigations,
      gameOver: engine?.getGameOverPayload() ?? null,
    };
  }
}
