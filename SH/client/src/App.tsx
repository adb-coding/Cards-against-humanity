import { useGame } from './context/GameContext.js';
import { Menu } from './screens/Menu.js';
import { Lobby } from './screens/Lobby.js';
import { Dossier } from './screens/Dossier.js';
import { Table } from './screens/Table.js';
import { Notice } from './components/ui.js';
import styles from './styles/App.module.css';

function Screen() {
  const { status, view } = useGame();
  if (status === 'connecting') return <p className={styles.connecting}>Connecting to the table…</p>;
  if (status === 'menu' || !view) return <Menu />;
  switch (view.stage) {
    case 'lobby':
      return <Lobby />;
    case 'dossier':
      return <Dossier />;
    case 'board':
      return <Table />;
  }
}

export function App() {
  const { status, online, view, announcement, notice, dismissNotice } = useGame();
  return (
    <>
      <Screen />
      {status !== 'connecting' && !online && (
        <div className={styles.offline} role="status">
          Connection lost. Getting you back to your seat…
        </div>
      )}
      {notice && !announcement && !view?.gameOver && <Notice key={notice.id} message={notice.message} onDismiss={dismissNotice} />}
    </>
  );
}
