import { asset } from '../lib/assets.js';
import { Button } from './ui.js';
import styles from '../styles/Role.module.css';

/** Shown before anything secret: makes sure the player is the only one looking. */
export function PrivacyGate({ confirmLabel, onConfirm }: { confirmLabel: string; onConfirm: () => void }) {
  return (
    <div className={styles.gate}>
      <img src={asset('party-membership.png')} alt="" className={styles.gateCard} />
      <p>Pick up your phone and make sure nobody else can see the screen.</p>
      <Button onClick={onConfirm}>{confirmLabel}</Button>
    </div>
  );
}
