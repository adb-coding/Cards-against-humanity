import { useState } from 'react';
import { useGame, useRoom } from '../../context/GameContext.js';
import { Rules } from '../Rules.js';
import { Button, ConfirmButton, Sheet } from '../ui.js';
import styles from '../../styles/Table.module.css';

/** Everything that is about the room and not about the current move. */
export function TableMenu() {
  const { endGame, leaveRoom } = useGame();
  const { roomCode, players, youId, board, gameOver, settings } = useRoom();
  const [open, setOpen] = useState<'menu' | 'rules' | null>(null);

  const isHost = players.some((p) => p.id === youId && p.isHost);
  const alive = board?.players.find((p) => p.id === youId)?.isAlive ?? true;
  const offline = players.filter((p) => !p.connected).map((p) => p.name);
  const timeout = settings.seatTimeoutMinutes;

  return (
    <>
      <button type="button" className={styles.menuBtn} onClick={() => setOpen('menu')} aria-label="Menu">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2.5" />
        </svg>
      </button>
      {open === 'menu' && (
        <Sheet title={`Room ${roomCode}`} onClose={() => setOpen(null)}>
          <div className={styles.menuSheet}>
            {offline.length > 0 && (
              <p>
                Offline: <b>{offline.join(', ')}</b>.{' '}
                {timeout === 0
                  ? 'Their seat is kept until they come back.'
                  : `A seat is kept for ${timeout === 60 ? 'an hour' : `${timeout} minutes`}.`}
              </p>
            )}
            <Button variant="outline" onClick={() => setOpen('rules')}>
              Read the rules
            </Button>
            {isHost && !gameOver && (
              <ConfirmButton
                variant="outline"
                confirmLabel="Tap again to end it for everyone"
                onConfirm={() => {
                  setOpen(null);
                  endGame();
                }}
              >
                End the game, back to the lobby
              </ConfirmButton>
            )}
            <ConfirmButton
              variant="danger"
              confirmLabel={alive && !gameOver ? 'Tap again: this stops the game' : 'Tap again to leave'}
              onConfirm={leaveRoom}
            >
              Leave the room
            </ConfirmButton>
            {alive && !gameOver && (
              <p>Just stepping away? Lock your phone or close the page: your seat waits for you.</p>
            )}
          </div>
        </Sheet>
      )}
      {open === 'rules' && <Rules playerCount={players.length} onClose={() => setOpen(null)} />}
    </>
  );
}
