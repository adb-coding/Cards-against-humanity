import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  ElectionResult,
  ExecutiveAction,
  InvestigationPayload,
  PolicyType,
  RoomSettings,
  SessionInfo,
  SessionView,
  VetoResponse,
  Vote,
} from 'shared';
import { clearSession, loadSession, saveSession } from '../session.js';
import { socket } from '../socket.js';
import { savePlayerName } from '../tableNight.js';

/** How long to wait for the server to give the seat back before reconnecting from scratch. */
const RESUME_TIMEOUT = 5000;

/** Something that just happened, shown full screen one at a time. */
export type Announcement = { id: number } & (
  | { kind: 'election'; result: ElectionResult }
  | { kind: 'policy'; policy: PolicyType; slot: number }
  | { kind: 'chaos'; policy: PolicyType; slot: number }
  | { kind: 'execution'; presidentName: string; targetName: string }
  | { kind: 'investigation'; report: InvestigationPayload }
);
type NewAnnouncement = Announcement extends infer A ? (A extends unknown ? Omit<A, 'id'> : never) : never;

interface GameContextValue {
  status: 'connecting' | 'menu' | 'room';
  /** False while the socket is reconnecting. */
  online: boolean;
  view: SessionView | null;
  announcement: Announcement | null;
  dismissAnnouncement: () => void;
  notice: { id: number; message: string } | null;
  dismissNotice: () => void;
  error: string | null;
  busy: boolean;
  createGame: (name: string) => void;
  joinGame: (name: string, roomCode: string) => void;
  leaveRoom: () => void;
  updateSettings: (patch: Partial<RoomSettings>) => void;
  kick: (playerId: string) => void;
  startGame: () => void;
  endGame: () => void;
  playAgain: () => void;
  dossierReady: () => void;
  nominateChancellor: (targetId: string) => void;
  castVote: (vote: Vote) => void;
  presidentDiscard: (index: number) => void;
  chancellorEnact: (index: number) => void;
  requestVeto: () => void;
  vetoResponse: (response: VetoResponse) => void;
  investigatePlayer: (targetId: string) => void;
  specialElection: (targetId: string) => void;
  executePlayer: (targetId: string) => void;
  policyPeekAcknowledge: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

function describeAction(action: ExecutiveAction, president: string, target?: string): string | null {
  switch (action) {
    case 'investigate-loyalty':
      return target ? `President ${president} has seen ${target}’s party membership.` : null;
    case 'special-election':
      return target ? `Special election: ${target} is the next President.` : null;
    default:
      return null; // the board already says whose move it is
  }
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GameContextValue['status']>('connecting');
  const [online, setOnline] = useState(false);
  const [view, setView] = useState<SessionView | null>(null);
  const [queue, setQueue] = useState<Announcement[]>([]);
  const [notice, setNotice] = useState<GameContextValue['notice']>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const showNotice = useCallback((message: string) => setNotice({ id: ++seq.current, message }), []);

  useEffect(() => {
    const announce = (item: NewAnnouncement) =>
      setQueue((q) => [...q, { ...item, id: ++seq.current } as Announcement]);
    const toMenu = () => {
      setView(null);
      setQueue([]);
      setStatus('menu');
    };

    const onConnect = () => {
      setOnline(true);
      // Every (re)connection gets a new socket id: ask for our seat back.
      const saved = loadSession();
      if (!saved) return toMenu();
      socket.timeout(RESUME_TIMEOUT).emit('room:resume', { ...saved.session, fromBackup: saved.fromBackup }, (err, res) => {
        if (err) {
          // No answer: the connection is dead even if it looks open. Start over, keeping the seat.
          if (socket.connected) socket.disconnect().connect();
          return;
        }
        if (res.ok) return; // the state follows
        // 'in-use': the saved seat is open in another tab, leave it alone.
        clearSession(res.error === 'in-use' ? 'tab' : 'all');
        toMenu();
      });
    };
    // Unlocking the phone: don't wait for the next retry or for the heartbeat to notice a dead connection.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!socket.connected) socket.disconnect().connect();
      else if (loadSession()) onConnect();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', () => {
      setOnline(false);
      setBusy(false);
      setQueue([]); // old news by the time we are back
    });
    socket.on('state', (next) => {
      setView((prev) => {
        if (prev && prev.stage !== next.stage && next.stage !== 'board') setQueue([]);
        return next;
      });
      setStatus('room');
    });
    socket.on('notice', (data) => showNotice(data.message));
    socket.on('session:ended', (data) => {
      clearSession(data.reason === 'replaced' ? 'tab' : 'all');
      toMenu();
      showNotice(data.message);
    });
    socket.on('session:probe', (ack) => ack(true));
    socket.on('game:election-result', (result) => announce({ kind: 'election', result }));
    socket.on('game:policy-enacted', ({ policy, slot }) => announce({ kind: 'policy', policy, slot }));
    socket.on('game:chaos', ({ enactedPolicy, slot }) => announce({ kind: 'chaos', policy: enactedPolicy, slot }));
    socket.on('game:investigation-result', (report) => announce({ kind: 'investigation', report }));
    socket.on('game:executive-action-notification', ({ action, presidentName, targetName }) => {
      if (action === 'execution' && targetName) announce({ kind: 'execution', presidentName, targetName });
      const text = describeAction(action, presidentName, targetName);
      if (text) showNotice(text);
    });
    document.addEventListener('visibilitychange', onVisible);
    socket.connect();

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      socket.off();
      socket.disconnect();
    };
  }, [showNotice]);

  const announcement = queue[0] ?? null;

  // Notices fade out on their own, but wait for full-screen announcements to be over.
  useEffect(() => {
    if (!notice || announcement) return;
    const timer = setTimeout(() => setNotice((n) => (n?.id === notice.id ? null : n)), 5000);
    return () => clearTimeout(timer);
  }, [notice, announcement]);

  const dismissAnnouncement = useCallback(() => setQueue((q) => q.slice(1)), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const actions = useMemo(() => {
    const enter = (name: string) => {
      setError(null);
      setBusy(true);
      savePlayerName(name);
      return (res: { ok: true; session: SessionInfo } | { ok: false; error: string }) => {
        setBusy(false);
        if (res.ok) saveSession(res.session);
        else setError(res.error);
      };
    };
    return {
      createGame: (playerName: string) => socket.emit('room:create', { playerName }, enter(playerName)),
      joinGame: (playerName: string, roomCode: string) =>
        socket.emit('room:join', { playerName, roomCode }, enter(playerName)),
      leaveRoom: () => {
        socket.emit('room:leave');
        // Don't wait for the server: forget the seat right away.
        clearSession('all');
        setView(null);
        setQueue([]);
        setStatus('menu');
      },
      updateSettings: (patch: Partial<RoomSettings>) => socket.emit('host:settings', patch),
      kick: (playerId: string) => socket.emit('host:kick', { playerId }),
      startGame: () => socket.emit('host:start-game'),
      endGame: () => socket.emit('host:end-game'),
      playAgain: () => socket.emit('host:play-again'),
      dossierReady: () => socket.emit('game:dossier-ready'),
      nominateChancellor: (targetId: string) => socket.emit('game:nominate-chancellor', { targetId }),
      castVote: (vote: Vote) => socket.emit('game:cast-vote', { vote }),
      presidentDiscard: (discardIndex: number) => socket.emit('game:president-discard', { discardIndex }),
      chancellorEnact: (enactIndex: number) => socket.emit('game:chancellor-enact', { enactIndex }),
      requestVeto: () => socket.emit('game:request-veto'),
      vetoResponse: (response: VetoResponse) => socket.emit('game:veto-response', { response }),
      investigatePlayer: (targetId: string) => socket.emit('game:investigate-player', { targetId }),
      specialElection: (targetId: string) => socket.emit('game:special-election', { targetId }),
      executePlayer: (targetId: string) => socket.emit('game:execute-player', { targetId }),
      policyPeekAcknowledge: () => socket.emit('game:policy-peek-acknowledge'),
    };
  }, []);

  return (
    <GameContext.Provider
      value={{
        status,
        online,
        view,
        announcement,
        dismissAnnouncement,
        notice,
        dismissNotice,
        error,
        busy,
        ...actions,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used within GameProvider');
  return ctx;
}

/** The current room. Only for screens that are shown while seated in one. */
export function useRoom(): SessionView {
  const { view } = useGame();
  if (!view) throw new Error('useRoom must be used inside a room');
  return view;
}
