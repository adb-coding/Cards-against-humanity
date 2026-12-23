import {
  EXECUTIVE_ACTIONS,
  FASCIST_POLICIES_FOR_HITLER_WIN,
  FASCIST_POLICIES_TO_WIN,
  LIBERAL_POLICIES_TO_WIN,
  getExecutiveActionTier,
  type ExecutiveAction,
  type Team,
} from 'shared';
import { FASCIST_ICON, LIBERAL_ICON, policyCardImg } from '../../lib/assets.js';
import { PowerIcon } from './icons.js';
import styles from '../../styles/Table.module.css';

const POWER_LABELS: Record<ExecutiveAction, string> = {
  none: '',
  'investigate-loyalty': 'Investi\u00adgate',
  'special-election': 'Special election',
  'policy-peek': 'Peek',
  execution: 'Execute',
};

interface Props {
  team: Team;
  enacted: number;
  playerCount: number;
}

/** The board of one party: a slot per policy, each showing what enacting it unlocks. */
export function PolicyTrack({ team, enacted, playerCount }: Props) {
  const total = team === 'liberal' ? LIBERAL_POLICIES_TO_WIN : FASCIST_POLICIES_TO_WIN;
  const powers = team === 'fascist' ? EXECUTIVE_ACTIONS[getExecutiveActionTier(playerCount)] : [];

  const hitlerCanWin = team === 'fascist' && enacted >= FASCIST_POLICIES_FOR_HITLER_WIN;

  return (
    <section
      className={`${styles.track} ${styles[team]}`}
      aria-label={`${team === 'liberal' ? 'Liberal' : 'Fascist'} policies: ${enacted} of ${total}`}
    >
      <header>
        <h2>{team === 'liberal' ? 'Liberal' : 'Fascist'}</h2>
        <span>{hitlerCanWin ? 'Hitler as Chancellor wins' : `${total - enacted} to go`}</span>
      </header>
      <ol>
        {Array.from({ length: total }, (_, i) => {
          const power = powers[i] ?? 'none';
          const last = i === total - 1;
          const danger = team === 'fascist' && i >= FASCIST_POLICIES_FOR_HITLER_WIN;
          return (
            <li key={i} className={danger ? styles.danger : undefined}>
              {i < enacted ? (
                <img src={policyCardImg(team)} alt="Enacted" className={styles.policy} />
              ) : last ? (
                <img src={team === 'liberal' ? LIBERAL_ICON : FASCIST_ICON} alt="Victory" className={styles.emblem} />
              ) : power !== 'none' ? (
                <>
                  <PowerIcon action={power} />
                  <span>{POWER_LABELS[power]}</span>
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
