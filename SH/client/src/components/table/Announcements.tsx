import { useEffect, useState } from 'react';
import { FASCIST_POLICIES_TO_WIN, LIBERAL_POLICIES_TO_WIN, type BoardPlayer, type PolicyType, type Vote } from 'shared';
import { useGame, type Announcement } from '../../context/GameContext.js';
import { asset, partyCardImg, policyCardImg, voteBubbleImg } from '../../lib/assets.js';
import { Button } from '../ui.js';
import styles from '../../styles/Announcements.module.css';

const DURATION: Partial<Record<Announcement['kind'], number>> = {
  election: 5000,
  policy: 3500,
  chaos: 5000,
  execution: 4500,
};

const teamName = (team: PolicyType) => (team === 'liberal' ? 'Liberal' : 'Fascist');

function Election({ item, players }: { item: Extract<Announcement, { kind: 'election' }>; players: BoardPlayer[] }) {
  const { votes, passed, chancellorId } = item.result;
  const chancellor = players.find((p) => p.id === chancellorId)?.name;
  const side = (vote: Vote) => players.filter((p) => votes[p.id] === vote);
  return (
    <>
      <h2>{passed ? `${chancellor} is Chancellor` : 'Government rejected'}</h2>
      <div className={styles.votes}>
        {(['ja', 'nein'] as const).map((vote) => (
          <section key={vote}>
            <img src={voteBubbleImg(vote)} alt={vote} />
            <strong>{side(vote).length}</strong>
            <ul>
              {side(vote).map((p) => (
                <li key={p.id}>{p.name}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function Policy({ policy, slot, chaos }: { policy: PolicyType; slot: number; chaos?: boolean }) {
  const total = policy === 'liberal' ? LIBERAL_POLICIES_TO_WIN : FASCIST_POLICIES_TO_WIN;
  return (
    <>
      {chaos && <h2>The country is in chaos</h2>}
      <img src={policyCardImg(policy)} alt="" className={styles.policy} />
      {!chaos && <h2>{teamName(policy)} policy enacted</h2>}
      <p>
        {chaos &&
          `Three governments failed, so the top policy was enacted: it is ${teamName(policy)}. Its power is ignored and nobody is term-limited. `}
        {slot} of {total} on the board.
      </p>
    </>
  );
}

function Investigation({ item, onDone }: { item: Extract<Announcement, { kind: 'investigation' }>; onDone: () => void }) {
  const [shown, setShown] = useState(false);
  const { targetName, team } = item.report;
  return (
    <>
      <h2>{shown ? `${targetName} is in the ${teamName(team)} party` : `${targetName}’s party membership`}</h2>
      <div className={`${styles.flip} ${shown ? styles.flipped : ''}`}>
        <img src={asset('party-membership.png')} alt="" />
        <img src={partyCardImg(team)} alt="" />
      </div>
      <p>
        {shown
          ? 'Only you know this. You will find it again next to your role.'
          : 'Make sure nobody else can see your screen.'}
      </p>
      <Button onClick={() => (shown ? onDone() : setShown(true))}>{shown ? 'Done' : 'Turn the card over'}</Button>
    </>
  );
}

/** What just happened, one thing at a time, filling the screen with the colour of who gains from it. */
export function Announcements({ players }: { players: BoardPlayer[] }) {
  const { announcement: item, dismissAnnouncement } = useGame();
  const id = item?.id;
  const duration = item && DURATION[item.kind];

  useEffect(() => {
    if (id === undefined || !duration) return;
    const timer = setTimeout(dismissAnnouncement, duration);
    return () => clearTimeout(timer);
  }, [id, duration, dismissAnnouncement]);

  if (!item) return null;
  const tone =
    item.kind === 'policy' || item.kind === 'chaos'
      ? styles[item.policy]
      : item.kind === 'investigation'
        ? styles.ink
        : item.kind === 'election' && item.result.passed
          ? styles.paper
          : styles.ink;

  return (
    <div
      key={item.id}
      className={`${styles.screen} ${tone}`}
      role="dialog"
      aria-modal="true"
      onClick={duration ? dismissAnnouncement : undefined}
    >
      <div className={styles.body} aria-live="assertive">
        {item.kind === 'election' && <Election item={item} players={players} />}
        {item.kind === 'policy' && <Policy policy={item.policy} slot={item.slot} />}
        {item.kind === 'chaos' && <Policy policy={item.policy} slot={item.slot} chaos />}
        {item.kind === 'execution' && (
          <>
            <h2>{item.targetName} has been executed</h2>
            <p>By order of President {item.presidentName}. {item.targetName} no longer speaks or votes.</p>
          </>
        )}
        {item.kind === 'investigation' && <Investigation item={item} onDone={dismissAnnouncement} />}
        {duration && (
          <button type="button" className={styles.continue} onClick={dismissAnnouncement}>
            Continue
          </button>
        )}
      </div>
    </div>
  );
}
