import type { ExecutiveAction } from 'shared';

const PATHS: Partial<Record<ExecutiveAction, React.ReactNode>> = {
  'investigate-loyalty': (
    <>
      <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="m15 15 6 6" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  'special-election': (
    <path d="M2 9c3-5 17-5 20 0l-2.5 5h-15ZM4 15.5h16c1 2-2 4-8 4s-9-2-8-4Z" fill="currentColor" />
  ),
  'policy-peek': (
    <>
      <path d="M1 12c5-9 17-9 22 0-5 9-17 9-22 0Z" fill="currentColor" />
      <circle cx="12" cy="12" r="4" fill="var(--slot)" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </>
  ),
  execution: (
    <g fill="currentColor" transform="rotate(45 12 12)">
      <path d="M12 0c3 2.5 4.2 5.5 4.2 9.5H7.8C7.8 5.5 9 2.5 12 0Z" />
      <path d="M7.8 10.7h8.4V20H7.8ZM7 21.2h10V24H7Z" />
    </g>
  ),
};

export function PowerIcon({ action }: { action: ExecutiveAction }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      {PATHS[action]}
    </svg>
  );
}
