import { useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, SEAT_TIMEOUT_OPTIONS } from 'shared';
import { useGame, useRoom } from '../context/GameContext.js';
import { Rules } from '../components/Rules.js';
import { Button, ConfirmButton, YouTag } from '../components/ui.js';
import styles from '../styles/Entry.module.css';

const timeoutLabel = (minutes: number) =>
  minutes === 0 ? 'Never' : minutes === 60 ? '1 hour' : `${minutes} min`;

export function Lobby() {
  const { startGame, leaveRoom, kick, updateSettings, online } = useGame();
  const { roomCode, youId, players, settings } = useRoom();
  const [copied, setCopied] = useState(false);
  const [rules, setRules] = useState(false);

  const isHost = players.some((p) => p.id === youId && p.isHost);
  const missing = MIN_PLAYERS - players.length;
  const offline = players.filter((p) => !p.connected);
  const timeout = settings.seatTimeoutMinutes;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable: the code is on screen anyway.
    }
  };

  let status: string | null = null;
  if (missing > 0) status = `${missing} more player${missing === 1 ? '' : 's'} needed to start.`;
  else if (offline.length > 0) status = `Waiting for ${offline.map((p) => p.name).join(', ')} to come back.`;
  else if (!isHost) status = `Everyone is here. ${players.find((p) => p.isHost)?.name} can start the game.`;

  return (
    <div className={styles.lobby}>
      <nav className={styles.menuBar}>
        <ConfirmButton variant="plain" confirmLabel="Tap again to leave" onConfirm={leaveRoom}>
          Leave
        </ConfirmButton>
        <button type="button" onClick={() => setRules(true)}>
          Rules
        </button>
      </nav>

      <button type="button" className={styles.code} onClick={copyCode} aria-label={`Room code ${roomCode}. Copy it`}>
        <span>{copied ? 'Copied' : 'Room code, tap to copy'}</span>
        <strong>{roomCode}</strong>
      </button>

      <section className={styles.section}>
        <h2>
          Players{' '}
          <span className={styles.count}>
            {players.length} of {MAX_PLAYERS}
          </span>
        </h2>
        <ol className={styles.players}>
          {players.map((p) => (
            <li key={p.id} className={p.connected ? undefined : styles.away}>
              <span className={styles.playerName}>{p.name}</span>
              {p.id === youId && <YouTag />}
              <span className={styles.playerInfo}>{!p.connected ? 'Offline' : p.isHost ? 'Host' : ''}</span>
              {isHost && p.id !== youId && (
                <ConfirmButton
                  variant="plain"
                  className={styles.remove}
                  confirmLabel="Remove?"
                  onConfirm={() => kick(p.id)}
                  aria-label={`Remove ${p.name}`}
                >
                  ✕
                </ConfirmButton>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.section}>
        <h2>Room timeout</h2>
        <p className={styles.help}>
          {timeout === 0
            ? 'Anyone who locks their phone or loses connection keeps their seat while somebody is in the room.'
            : `Anyone who locks their phone or loses connection has ${
                timeout === 60 ? 'an hour' : `${timeout} minutes`
              } to come back before losing their seat.`}
          {!isHost && ' Only the host can change this.'}
        </p>
        <div className={styles.options} role="radiogroup" aria-label="Room timeout">
          {SEAT_TIMEOUT_OPTIONS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={timeout === minutes}
              disabled={!isHost}
              onClick={() => updateSettings({ seatTimeoutMinutes: minutes })}
            >
              {timeoutLabel(minutes)}
            </button>
          ))}
        </div>
      </section>

      <footer className={styles.lobbyFoot}>
        {status && <p>{status}</p>}
        {isHost && (
          <Button onClick={startGame} disabled={missing > 0 || offline.length > 0 || !online}>
            Deal the secret roles
          </Button>
        )}
      </footer>
      {rules && <Rules playerCount={players.length} onClose={() => setRules(false)} />}
    </div>
  );
}
