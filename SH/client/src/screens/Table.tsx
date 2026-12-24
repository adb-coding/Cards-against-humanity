import { useEffect, useState } from 'react';
import { useGame, useRoom } from '../context/GameContext.js';
import { MyRole } from '../components/MyRole.js';
import { Announcements } from '../components/table/Announcements.js';
import { Boards } from '../components/table/Boards.js';
import { Dock, useChoice } from '../components/table/Dock.js';
import { GameOver } from '../components/table/GameOver.js';
import { Players } from '../components/table/Players.js';
import { TableMenu } from '../components/table/TableMenu.js';
import styles from '../styles/Table.module.css';

export function Table() {
  const { announcement } = useGame();
  const view = useRoom();
  const board = view.board!;
  const choice = useChoice(view);
  const [selected, setSelected] = useState<string | null>(null);
  const [showRole, setShowRole] = useState(false);

  // Whatever was picked belongs to one move only.
  const move = `${board.phase}/${board.presidentId}/${board.chancellorId}/${board.liberalPolicies + board.fascistPolicies}`;
  useEffect(() => setSelected(null), [move]);

  const nameOf = (id: string | null) => board.players.find((p) => p.id === id)?.name;
  const chancellorId = board.chancellorId ?? board.chancellorCandidateId;

  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <button type="button" className={styles.me} onClick={() => setShowRole(true)}>
          <b>{nameOf(view.youId)}</b>
          <span>Check my role</span>
        </button>
        <span className={styles.room} aria-label={`Room code ${view.roomCode}`}>
          {view.roomCode}
        </span>
        <TableMenu />
      </header>

      <main className={styles.table}>
        <Boards board={board} />

        <div className={styles.people}>
          <div className={styles.government}>
            <div className={styles.president}>
              <span>President</span>
              <b>{nameOf(board.presidentId)}</b>
            </div>
            <div className={styles.chancellor}>
              <span>{board.chancellorId || !chancellorId ? 'Chancellor' : 'Chancellor nominee'}</span>
              <b>{nameOf(chancellorId) ?? 'Nobody yet'}</b>
            </div>
          </div>
          {board.vetoUnlocked && <p className={styles.veto}>Veto unlocked: a government can agree to discard both policies.</p>}
          <Players board={board} targets={choice?.targets ?? null} selected={selected} onSelect={setSelected} />
        </div>
      </main>

      {!view.gameOver && <Dock key={move} choice={choice} selected={selected} />}
      {view.gameOver && !announcement && <GameOver data={view.gameOver} />}
      <Announcements players={board.players} />
      {showRole && <MyRole onClose={() => setShowRole(false)} />}
    </div>
  );
}
