import type { DossierRevealPayload, InvestigationPayload } from 'shared';
import { partyCardImg, roleCardImg, ROLE_LABELS } from '../lib/assets.js';
import styles from '../styles/Role.module.css';

interface Props {
  dossier: DossierRevealPayload;
  investigations?: InvestigationPayload[];
}

/** Secret role card, party membership and everything the player is allowed to know. */
export function RoleDetails({ dossier, investigations = [] }: Props) {
  const { you, knownFascists, knownHitler } = dossier;

  return (
    <div className={styles.details}>
      <div className={styles.cards}>
        <img src={roleCardImg(you.role, you.name)} alt="" className={styles.roleCard} />
        <img src={partyCardImg(you.team)} alt="" className={styles.partyCard} />
      </div>
      <h3 className={styles.role}>
        You are {you.role === 'hitler' ? 'Hitler' : `a ${ROLE_LABELS[you.role]}`}
      </h3>
      <p>
        {you.role === 'liberal'
          ? 'Find the Fascists and stop them. You know nobody’s role but your own.'
          : you.role === 'fascist'
            ? 'Get Fascist policies enacted and protect Hitler. Your party card says Fascist.'
            : knownFascists.length > 0
              ? 'Look trustworthy. Your party card says Fascist.'
              : 'Look trustworthy. The Fascists know who you are, but you do not know them.'}
      </p>
      {(knownHitler || knownFascists.length > 0) && (
        <dl className={styles.intel}>
          {knownHitler && (
            <div>
              <dt>Hitler is</dt>
              <dd>{knownHitler}</dd>
            </div>
          )}
          {knownFascists.length > 0 && (
            <div>
              <dt>{you.role === 'hitler' ? 'Your Fascist is' : 'Fascists with you'}</dt>
              <dd>{knownFascists.join(', ')}</dd>
            </div>
          )}
        </dl>
      )}
      {investigations.length > 0 && (
        <dl className={styles.intel}>
          {investigations.map((i) => (
            <div key={i.targetId}>
              <dt>You investigated {i.targetName}</dt>
              <dd>{i.team === 'liberal' ? 'Liberal' : 'Fascist'} party</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
