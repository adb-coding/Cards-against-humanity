import {
  ELECTION_TRACKER_THRESHOLD,
  EXECUTIVE_ACTIONS,
  FASCIST_POLICIES_FOR_HITLER_WIN,
  FASCIST_POLICIES_TO_WIN,
  LIBERAL_POLICIES_TO_WIN,
  VETO_UNLOCK_FASCIST_POLICIES,
  getExecutiveActionTier,
  type ExecutiveAction,
  type GameBoardState,
  type PolicyType,
} from 'shared';
import { asset, policyCardImg } from '../../lib/assets.js';
import styles from '../../styles/Boards.module.css';

// Centres measured on the printed boards (1683x650), as % of the image.
const SLOTS: Record<PolicyType, { x: number[]; y: number }> = {
  liberal: { x: [23.2, 36.65, 50.2, 63.7, 77.3], y: 48.6 },
  fascist: { x: [16.2, 29.65, 43.2, 56.8, 70.45, 84.1], y: 48.9 },
};
// Election tracker: start, then one circle per failed election.
const TRACKER = { x: [35.65, 44.85, 54.05, 63.3], y: 79.85 };

const at = (x: number, y: number) => ({ left: `${x}%`, top: `${y}%` });

const POWERS: Record<ExecutiveAction, string> = {
  none: 'no power',
  'investigate-loyalty': 'investigate a player',
  'special-election': 'pick the next President',
  'policy-peek': 'peek at the deck',
  execution: 'execute a player',
};

/** What the next Fascist policy brings, because the print on the board is too small for a phone. */
function nextPower(enacted: number, playerCount: number): string {
  if (enacted >= FASCIST_POLICIES_TO_WIN - 1) return 'Fascist victory';
  const power = POWERS[EXECUTIVE_ACTIONS[getExecutiveActionTier(playerCount)][enacted]];
  return enacted + 1 === VETO_UNLOCK_FASCIST_POLICIES ? `${power}, veto unlocked` : power;
}

const boardImage = (team: PolicyType, playerCount: number) =>
  asset(team === 'liberal' ? 'board-liberal.png' : `board-fascist-${getExecutiveActionTier(playerCount)}.png`);

/** Fetches the large images while players read their role, so that the table never opens half empty. */
export function preloadBoards(playerCount: number): void {
  for (const team of ['liberal', 'fascist'] as const) {
    new Image().src = boardImage(team, playerCount);
    new Image().src = policyCardImg(team);
  }
}

function Board({ team, image, enacted, tracker }: { team: PolicyType; image: string; enacted: number; tracker?: number }) {
  const { x, y } = SLOTS[team];
  const name = team === 'liberal' ? 'Liberal' : 'Fascist';
  return (
    <div className={styles.board} role="img" aria-label={`${name} board: ${enacted} of ${x.length} policies`}>
      <div className={styles.print}>
        <img src={image} alt="" />
        {x.slice(0, enacted).map((left) => (
          <img key={left} src={policyCardImg(team)} alt="" className={styles.policy} style={at(left, y)} />
        ))}
        {tracker !== undefined && (
          <img
            src={asset('board-tracker.png')}
            alt=""
            className={styles.token}
            style={at(TRACKER.x[Math.min(tracker, ELECTION_TRACKER_THRESHOLD)], TRACKER.y)}
          />
        )}
      </div>
    </div>
  );
}

/** The two printed boards, and in readable type what matters on them right now. */
export function Boards({ board }: { board: GameBoardState }) {
  const { liberalPolicies, fascistPolicies, electionTracker, playerCount } = board;
  return (
    <section className={styles.boards} aria-label="Policies">
      <Board team="liberal" image={boardImage('liberal', playerCount)} enacted={liberalPolicies} tracker={electionTracker} />
      <Board team="fascist" image={boardImage('fascist', playerCount)} enacted={fascistPolicies} />
      <div className={styles.info}>
        {fascistPolicies < FASCIST_POLICIES_TO_WIN && liberalPolicies < LIBERAL_POLICIES_TO_WIN && (
          <p>
            Next Fascist policy: <b>{nextPower(fascistPolicies, playerCount)}</b>.
          </p>
        )}
        {fascistPolicies >= FASCIST_POLICIES_FOR_HITLER_WIN && (
          <p className={styles.warning}>If Hitler is elected Chancellor, the Fascists win.</p>
        )}
        <ul>
          <li>
            Failed elections <b>{electionTracker} of {ELECTION_TRACKER_THRESHOLD}</b>
          </li>
          <li>
            Deck <b>{board.drawPileCount}</b>
          </li>
          <li>
            Discard <b>{board.discardPileCount}</b>
          </li>
        </ul>
      </div>
    </section>
  );
}
