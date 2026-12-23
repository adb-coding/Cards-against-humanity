import { useState, type FormEvent } from 'react';
import { useGame } from '../context/GameContext.js';
import { Button } from '../components/ui.js';
import { Rules } from '../components/Rules.js';
import { asset } from '../lib/assets.js';
import { INITIAL_PLAYER_NAME, MENU_URL } from '../tableNight.js';
import styles from '../styles/Entry.module.css';

export function Menu() {
  const { createGame, joinGame, error, busy, online } = useGame();
  const [name, setName] = useState(INITIAL_PLAYER_NAME);
  const [roomCode, setRoomCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [rules, setRules] = useState(false);
  const ready = name.trim() !== '' && !busy && online;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    if (!joining) createGame(name.trim());
    else if (roomCode.length === 4) joinGame(name.trim(), roomCode);
  };

  return (
    <div className={styles.menu}>
      <nav className={styles.menuBar}>
        <a href={MENU_URL}>All games</a>
        <button type="button" onClick={() => setRules(true)}>
          Rules
        </button>
      </nav>

      <header className={styles.hero}>
        <div className={styles.fan} aria-hidden="true">
          <img src={asset('role-liberal-1.png')} alt="" />
          <img src={asset('role-hitler.png')} alt="" />
          <img src={asset('role-fascist-1.png')} alt="" />
        </div>
        <h1>Secret Hitler</h1>
        <p>5 to 10 players, one phone each. Find the Fascists before they find power.</p>
      </header>

      <form className={styles.form} onSubmit={submit}>
        <label>
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            autoComplete="nickname"
            autoFocus={!name}
          />
        </label>
        {joining && (
          <label>
            Room code
            <input
              className={styles.codeInput}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              maxLength={4}
              autoCapitalize="characters"
              autoComplete="off"
              autoFocus={!!name}
            />
          </label>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {joining ? (
          <>
            <Button type="submit" disabled={!ready || roomCode.length !== 4}>
              Join the room
            </Button>
            <Button variant="plain" onClick={() => setJoining(false)}>
              Back
            </Button>
          </>
        ) : (
          <>
            <Button type="submit" disabled={!ready}>
              Create a room
            </Button>
            <Button variant="outline" onClick={() => setJoining(true)}>
              Join with a code
            </Button>
          </>
        )}
      </form>
      {rules && <Rules onClose={() => setRules(false)} />}
    </div>
  );
}
