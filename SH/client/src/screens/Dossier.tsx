import { useEffect, useState } from 'react';
import { useGame, useRoom } from '../context/GameContext.js';
import { MyRole } from '../components/MyRole.js';
import { PrivacyGate } from '../components/PrivacyGate.js';
import { RoleDetails } from '../components/RoleDetails.js';
import { Button } from '../components/ui.js';
import { preloadBoards } from '../components/table/Boards.js';
import { TableMenu } from '../components/table/TableMenu.js';
import styles from '../styles/Entry.module.css';

/** Everyone reads their secret role before the board opens. */
export function Dossier() {
  const { dossierReady, online } = useGame();
  const { dossier, unreadIds, youId, players } = useRoom();
  const [shown, setShown] = useState(false);
  const [again, setAgain] = useState(false);
  useEffect(() => preloadBoards(players.length), [players.length]);
  if (!dossier) return null;

  const unread = players.filter((p) => unreadIds.includes(p.id));
  return (
    <div className={styles.dossier}>
      <div className={styles.dossierMenu}>
        <TableMenu />
      </div>
      {!unreadIds.includes(youId) ? (
        <div className={styles.dossierWait}>
          <h1>Waiting for the others</h1>
          <p>Still reading their role:</p>
          <ul>
            {unread.map((p) => (
              <li key={p.id}>
                {p.name}
                {!p.connected && <span> (offline)</span>}
              </li>
            ))}
          </ul>
          <Button variant="outline" onClick={() => setAgain(true)}>
            See my role again
          </Button>
        </div>
      ) : shown ? (
        <div className={styles.dossierRole}>
          <RoleDetails dossier={dossier} />
          <Button onClick={dossierReady} disabled={!online}>
            I’ve read it, hide it
          </Button>
        </div>
      ) : (
        <>
          <h1>Your secret role</h1>
          <PrivacyGate confirmLabel="Show my role" onConfirm={() => setShown(true)} />
        </>
      )}
      {again && <MyRole onClose={() => setAgain(false)} />}
    </div>
  );
}
