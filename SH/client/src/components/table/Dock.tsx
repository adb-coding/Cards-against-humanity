import { useState, type ReactNode } from 'react';
import type { PolicyType, SessionView, Vote } from 'shared';
import { useGame, useRoom } from '../../context/GameContext.js';
import { asset, policyCardImg } from '../../lib/assets.js';
import { Button } from '../ui.js';
import styles from '../../styles/Dock.module.css';

/** What tapping a player on the table is for, right now. */
export interface Choice {
  title: string;
  help: string;
  verb: string;
  danger?: boolean;
  targets: string[];
  confirm: (id: string) => void;
}

/** The player choice the current phase asks of `view`'s owner, if any. */
export function useChoice(view: SessionView): Choice | null {
  const { nominateChancellor, investigatePlayer, specialElection, executePlayer } = useGame();
  const { board, youId } = view;
  if (!board || board.presidentId !== youId) return null;
  const others = board.players.filter((p) => p.isAlive && p.id !== youId);

  if (board.phase === 'chancellor-nomination') {
    return {
      title: 'Nominate a Chancellor',
      help: 'Tap a player on the table. Then everyone votes on the two of you.',
      verb: 'Nominate',
      targets: others.filter((p) => !p.isTermLimited).map((p) => p.id),
      confirm: nominateChancellor,
    };
  }
  switch (board.executiveAction) {
    case 'investigate-loyalty':
      return {
        title: 'Investigate a player',
        help: 'You alone will see their party membership.',
        verb: 'Investigate',
        targets: others.filter((p) => !p.hasBeenInvestigated).map((p) => p.id),
        confirm: investigatePlayer,
      };
    case 'special-election':
      return {
        title: 'Pick the next President',
        help: 'Anyone else can be chosen. After their turn the normal order resumes.',
        verb: 'Choose',
        targets: others.map((p) => p.id),
        confirm: specialElection,
      };
    case 'execution':
      return {
        title: 'Execute a player',
        help: 'If they are Hitler, the Liberals win. Otherwise their role stays secret.',
        verb: 'Execute',
        danger: true,
        targets: others.map((p) => p.id),
        confirm: executePlayer,
      };
    default:
      return null;
  }
}

/** Policies stay face down until the player asks to see them, as the phone may lie on the table. */
function SecretPolicies({
  title,
  help,
  policies,
  look,
  children,
}: {
  title: string;
  help: string;
  policies: PolicyType[];
  look: string;
  children: (hide: () => void) => { card: (policy: PolicyType, i: number) => ReactNode; actions: ReactNode };
}) {
  const [shown, setShown] = useState(false);
  const { card, actions } = children(() => setShown(false));
  return (
    <>
      <h2>{title}</h2>
      <p>{help}</p>
      <div className={styles.hand}>
        {policies.map((policy, i) =>
          shown ? card(policy, i) : <img key={i} src={asset('board-policy.png')} alt="Face-down policy" className={styles.card} />,
        )}
      </div>
      {shown ? actions : <Button onClick={() => setShown(true)}>{look}</Button>}
    </>
  );
}

function PolicyHand({ hand, president }: { hand: PolicyType[]; president: boolean }) {
  const { presidentDiscard, chancellorEnact, requestVeto, online } = useGame();
  const { canVeto } = useRoom();
  const [selected, setSelected] = useState<number | null>(null);
  const verb = president ? 'Discard' : 'Enact';

  return (
    <SecretPolicies
      title={president ? 'Discard one policy' : 'Enact one policy'}
      help={president ? 'The other two go to your Chancellor. Say nothing yet.' : 'The other one is discarded in secret.'}
      policies={hand}
      look={president ? 'Look at the 3 policies' : 'Look at the 2 policies'}
    >
      {() => ({
        card: (policy, i) => (
          <button
            key={i}
            type="button"
            className={`${styles.pick} ${selected === i ? styles.picked : ''}`}
            aria-pressed={selected === i}
            aria-label={`${policy === 'liberal' ? 'Liberal' : 'Fascist'} policy`}
            onClick={() => setSelected(i)}
          >
            <img src={policyCardImg(policy)} alt="" className={styles.card} />
          </button>
        ),
        actions: (
          <div className={styles.actions}>
            <Button
              disabled={selected === null || !online}
              onClick={() => selected !== null && (president ? presidentDiscard : chancellorEnact)(selected)}
            >
              {selected === null ? 'Tap a policy' : `${verb} the ${hand[selected] === 'liberal' ? 'Liberal' : 'Fascist'} one`}
            </Button>
            {canVeto && (
              <Button variant="outline" onClick={requestVeto} disabled={!online}>
                Propose a veto
              </Button>
            )}
          </div>
        ),
      })}
    </SecretPolicies>
  );
}

function Ballot({ president, chancellor }: { president: string; chancellor: string }) {
  const { castVote, online } = useGame();
  const [vote, setVote] = useState<Vote | null>(null);
  return (
    <>
      <h2>Vote on the government</h2>
      <p>
        <b>{president}</b> as President, <b>{chancellor}</b> as Chancellor. Votes are revealed together.
      </p>
      <div className={styles.ballots} role="radiogroup" aria-label="Your vote">
        {(['ja', 'nein'] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={vote === v}
            className={`${styles.pick} ${vote === v ? styles.picked : ''}`}
            onClick={() => setVote(v)}
          >
            <img src={asset(v === 'ja' ? 'vote-yes.png' : 'vote-no.png')} alt={v === 'ja' ? 'Ja, yes' : 'Nein, no'} />
          </button>
        ))}
      </div>
      <Button disabled={!vote || !online} onClick={() => vote && castVote(vote)}>
        {vote ? `Vote ${vote}` : 'Choose a ballot'}
      </Button>
    </>
  );
}

/** Whose move it is, for everyone who is only waiting. */
function waitingText(view: SessionView): string {
  const board = view.board!;
  const name = (id: string | null) => board.players.find((p) => p.id === id)?.name ?? 'Somebody';
  const president = name(board.presidentId);
  switch (board.phase) {
    case 'chancellor-nomination':
      return `President ${president} is choosing a Chancellor.`;
    case 'election': {
      const left = board.players.filter((p) => p.isAlive && !board.votedPlayerIds.includes(p.id));
      return left.length <= 2
        ? `Waiting for ${left.map((p) => p.name).join(' and ')} to vote.`
        : `Waiting for ${left.length} votes.`;
    }
    case 'legislative-president':
      return `President ${president} is discarding a policy. No talking about the cards.`;
    case 'legislative-chancellor':
      return `Chancellor ${name(board.chancellorId)} is enacting a policy. No talking about the cards.`;
    case 'veto-requested':
      return `Chancellor ${name(board.chancellorId)} asked for a veto. President ${president} decides.`;
    case 'executive-action':
      switch (board.executiveAction) {
        case 'policy-peek':
          return `President ${president} is looking at the next 3 policies.`;
        case 'investigate-loyalty':
          return `President ${president} is choosing a player to investigate.`;
        case 'special-election':
          return `President ${president} is picking the next President.`;
        default:
          return `President ${president} must execute a player.`;
      }
    default:
      return '';
  }
}

/** Ids of the players the game is waiting for. */
function pendingIds(view: SessionView): string[] {
  const board = view.board!;
  if (board.phase === 'election') {
    return board.players.filter((p) => p.isAlive && !board.votedPlayerIds.includes(p.id)).map((p) => p.id);
  }
  return [board.phase === 'legislative-chancellor' ? board.chancellorId! : board.presidentId];
}

interface Props {
  choice: Choice | null;
  selected: string | null;
}

/** The player's own side of the table: it turns to paper when there is something to do. */
export function Dock({ choice, selected }: Props) {
  const { vetoResponse, policyPeekAcknowledge, online } = useGame();
  const view = useRoom();
  const board = view.board!;
  const nameOf = (id: string | null) => board.players.find((p) => p.id === id)?.name ?? '';
  const me = board.players.find((p) => p.id === view.youId);
  const isPresident = board.presidentId === view.youId;

  let action: ReactNode = null;
  if (choice) {
    action = (
      <>
        <h2>{choice.title}</h2>
        <p>{choice.help}</p>
        <Button
          variant={choice.danger ? 'danger' : 'solid'}
          disabled={!selected || !online}
          onClick={() => selected && choice.confirm(selected)}
        >
          {selected ? `${choice.verb} ${nameOf(selected)}` : 'Tap a player'}
        </Button>
      </>
    );
  } else if (view.hand) {
    action = <PolicyHand hand={view.hand} president={board.phase === 'legislative-president'} />;
  } else if (view.peek) {
    action = (
      <SecretPolicies
        title="Peek at the deck"
        help="The next 3 policies, top card on the left. Nobody else sees them."
        policies={view.peek}
        look="Look at the 3 policies"
      >
        {() => ({
          card: (policy, i) => (
            <img key={i} src={policyCardImg(policy)} alt={`${policy} policy`} className={styles.card} />
          ),
          actions: (
            <Button onClick={policyPeekAcknowledge} disabled={!online}>
              Put them back
            </Button>
          ),
        })}
      </SecretPolicies>
    );
  } else if (board.phase === 'election' && me?.isAlive && !board.votedPlayerIds.includes(view.youId)) {
    action = <Ballot president={nameOf(board.presidentId)} chancellor={nameOf(board.chancellorCandidateId)} />;
  } else if (board.phase === 'veto-requested' && isPresident) {
    action = (
      <>
        <h2>Agree to a veto?</h2>
        <p>
          {nameOf(board.chancellorId)} wants to discard both policies. That counts as a failed election (
          {board.electionTracker + 1} of 3).
        </p>
        <div className={styles.actions}>
          <Button onClick={() => vetoResponse('accept')} disabled={!online}>
            Agree, discard both
          </Button>
          <Button variant="outline" onClick={() => vetoResponse('reject')} disabled={!online}>
            Refuse
          </Button>
        </div>
      </>
    );
  }

  const away = view.players.filter((p) => !p.connected && pendingIds(view).includes(p.id)).map((p) => p.name);
  return (
    <section className={`${styles.dock} ${action ? styles.active : ''}`} aria-live="polite" aria-label="Your move">
      <div className={styles.inner}>
        {action ?? (
          <>
            {me && !me.isAlive && <h2>You have been executed</h2>}
            <p>{waitingText(view)}</p>
            {away.length > 0 && (
              <p className={styles.away}>
                {away.join(' and ')} {away.length === 1 ? 'is' : 'are'} offline. The game continues as soon as they are back.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
