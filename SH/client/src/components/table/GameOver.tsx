import type { GameOverPayload, WinCondition } from 'shared';
import { useGame, useRoom } from '../../context/GameContext.js';
import { asset, roleCardImg, ROLE_LABELS } from '../../lib/assets.js';
import { Button, ConfirmButton, YouTag } from '../ui.js';
import styles from '../../styles/Announcements.module.css';

const REASONS: Record<WinCondition, string> = {
  'liberal-policies': 'Five Liberal policies were enacted.',
  'fascist-policies': 'Six Fascist policies were enacted.',
  'hitler-assassinated': 'Hitler was executed.',
  'hitler-chancellor': 'Hitler was elected Chancellor.',
};

export function GameOver({ data }: { data: GameOverPayload }) {
  const { playAgain, endGame, leaveRoom, online } = useGame();
  const { youId, players } = useRoom();
  const me = data.players.find((p) => p.id === youId);
  const host = players.find((p) => p.isHost);
  // Hitler and the Fascists first: that is what everybody wants to know.
  const order = { hitler: 0, fascist: 1, liberal: 2 };
  const revealed = [...data.players].sort((a, b) => order[a.role] - order[b.role]);

  return (
    <div className={`${styles.over} ${styles[data.winningTeam]}`} role="dialog" aria-modal="true" aria-label="Game over">
      <div className={styles.overBody}>
        <img
          src={asset(`victory-${data.winningTeam}-header.png`)}
          alt={`${ROLE_LABELS[data.winningTeam]} victory`}
          className={styles.banner}
        />
        <p className={styles.reason}>
          {REASONS[data.winCondition]} {me && (me.team === data.winningTeam ? 'You won.' : 'You lost.')}
        </p>
        <ul className={styles.roles}>
          {revealed.map((p) => (
            <li key={p.id} className={p.isAlive ? undefined : styles.executed}>
              <img src={roleCardImg(p.role, p.name)} alt={ROLE_LABELS[p.role]} />
              <span>
                <b>{p.name}</b> {p.id === youId && <YouTag />}
              </span>
              {!p.isAlive && <span>Executed</span>}
            </li>
          ))}
        </ul>
        <div className={styles.overActions}>
          {host?.id === youId ? (
            <>
              <Button onClick={playAgain} disabled={!online}>
                Play again
              </Button>
              <Button variant="outline" onClick={endGame} disabled={!online}>
                Back to the lobby
              </Button>
            </>
          ) : (
            <p>{host?.name} can start another game.</p>
          )}
          <ConfirmButton variant="plain" confirmLabel="Tap again to leave" onConfirm={leaveRoom}>
            Leave the room
          </ConfirmButton>
        </div>
      </div>
    </div>
  );
}
