import { CardDeck } from './CardDeck.js';
import { getDeck } from '../data/index.js';

export const HAND_SIZE = 7;
export const WIN_SCORE = 8;

export class Room {
  constructor(code, hostId, hostName, options = { lang: 'en', expansions: ['base'] }, reconnectToken = null, hostSocketId = null) {
    this.code = code;
    this.maxRedraws = options.maxRedraws ?? 1;
    this.phase = 'lobby'; // lobby | playing | judging | scoring | ended
    this.hostId = hostId;
    this.round = 0;
    this.czarIndex = 0;
    this.currentBlackCard = null;
    this.submissions = new Map(); // stable playerId -> WhiteCard[]
    this.submissionOrder = []; // shuffled playerIds for anonymous reveal
    this.roundWinner = null;

    const { black, white } = getDeck(options.lang, options.expansions);
    this.blackDeck = new CardDeck(black);
    this.whiteDeck = new CardDeck(white);

    this.players = new Map();
    this.addPlayer(hostId, hostName, reconnectToken, hostSocketId);
  }

  addPlayer(id, name, reconnectToken = null, socketId = null) {
    this.players.set(id, {
      id,
      name,
      hand: [],
      score: 0,
      redraws: 0,
      isConnected: true,
      socketId,
      reconnectToken,
      disconnectTimer: null,
    });
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (player?.disconnectTimer) clearTimeout(player.disconnectTimer);
    this.players.delete(id);
  }

  getPlayer(id) {
    return this.players.get(id);
  }

  getPlayerList() {
    return Array.from(this.players.values()).map(({ id, name, score, isConnected }) => ({
      id,
      name,
      score,
      isConnected,
    }));
  }

  getOrderedPlayers() {
    return Array.from(this.players.keys());
  }

  getCzarId() {
    const playerIds = this.getOrderedPlayers();
    return playerIds.length ? playerIds[this.czarIndex % playerIds.length] : null;
  }

  advanceCzar() {
    if (this.players.size > 0) this.czarIndex = (this.czarIndex + 1) % this.players.size;
  }

  dealInitialHands() {
    for (const player of this.players.values()) {
      player.hand = this.whiteDeck.drawMany(HAND_SIZE);
    }
  }

  replenishHands() {
    for (const player of this.players.values()) {
      const needed = HAND_SIZE - player.hand.length;
      if (needed > 0) {
        player.hand.push(...this.whiteDeck.drawMany(needed));
      }
    }
  }

  getScores() {
    const scores = {};
    for (const [id, player] of this.players) {
      scores[id] = player.score;
    }
    return scores;
  }
}
