import { useEffect, useState } from 'react';
import { useRoom } from '../context/GameContext.js';
import { PrivacyGate } from './PrivacyGate.js';
import { RoleDetails } from './RoleDetails.js';
import { Button, Sheet } from './ui.js';
import styles from '../styles/Role.module.css';

/** Seconds the role stays on screen before hiding itself, in case the phone is put down. */
const AUTO_HIDE_SECONDS = 20;

export function MyRole({ onClose }: { onClose: () => void }) {
  const { dossier, investigations } = useRoom();
  const [shown, setShown] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_HIDE_SECONDS);

  useEffect(() => {
    if (!shown) return;
    if (secondsLeft <= 0) return onClose();
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [shown, secondsLeft, onClose]);

  if (!dossier) return null;
  return (
    <Sheet title="Your secret role" onClose={onClose}>
      {shown ? (
        <div className={styles.shown}>
          <RoleDetails dossier={dossier} investigations={investigations} />
          <Button onClick={onClose}>Hide now ({secondsLeft})</Button>
        </div>
      ) : (
        <PrivacyGate confirmLabel="Show my role" onConfirm={() => setShown(true)} />
      )}
    </Sheet>
  );
}
