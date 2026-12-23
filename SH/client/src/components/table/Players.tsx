import type { BoardPlayer, GameBoardState, Role } from 'shared';
import { useRoom } from '../../context/GameContext.js';
import { asset, playerRoleIcon, voteBubbleImg, ROLE_LABELS } from '../../lib/assets.js';
import { YouTag } from '../ui.js';
import styles from '../../styles/Table.module.css';

interface Props {
  board: GameBoardState;
  /** When set, these players can be tapped to choose one of them. */
  targets: string[] | null;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Public only once the game is over. */
  roles?: Record<string, Role>;
}

function Bubble({ player, board }: { player: BoardPlayer; board: GameBoardState }) {
  if (!player.isAlive) return null;
  if (board.phase === 'election') {
    return board.votedPlayerIds.includes(player.id) ? (
      <span className={styles.voted}>Voted</span>
    ) : (
      <img src={asset('player-icon-busy.png')} alt="Still deciding" className={styles.bubble} />
    );
  }
  const vote = board.lastVotes?.[player.id];
  return vote ? <img src={voteBubbleImg(vote)} alt={vote === 'ja' ? 'Voted ja' : 'Voted nein'} className={styles.bubble} /> : null;
}

/** Everyone at the table, in the order the presidency passes. */
export function Players({ board, targets, selected, onSelect, roles = {} }: Props) {
  const { youId, players: seats } = useRoom();

  return (
    <ul className={styles.players} aria-label="Players, in order of presidency">
      {board.players.map((p) => {
        const online = seats.find((s) => s.id === p.id)?.connected ?? false;
        const status = !p.isAlive
          ? 'Executed'
          : p.isPresident
            ? 'President'
            : p.isChancellor
              ? 'Chancellor'
              : p.id === board.chancellorCandidateId
                ? 'Nominated'
                : p.isTermLimited
                  ? 'Term-limited'
                  : '';
        const eligible = targets?.includes(p.id) ?? false;
        const className = [
          styles.player,
          !p.isAlive && styles.dead,
          targets && (eligible ? styles.eligible : styles.ineligible),
          selected === p.id && styles.selected,
        ]
          .filter(Boolean)
          .join(' ');
        const role = roles[p.id];
        const content = (
          <>
            {role && <img src={playerRoleIcon(role)} alt={ROLE_LABELS[role]} className={styles.roleIcon} />}
            <span className={styles.who}>
              <span className={styles.name}>
                <b>{p.name}</b>
                {p.id === youId && <YouTag />}
              </span>
              <span className={styles.status}>
                {[status, !online && 'Offline'].filter(Boolean).join(', ')}
              </span>
            </span>
            <Bubble player={p} board={board} />
          </>
        );
        return (
          <li key={p.id}>
            {eligible ? (
              <button type="button" className={className} aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
                {content}
              </button>
            ) : (
              <div className={className}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
