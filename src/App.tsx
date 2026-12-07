import { useSpecSocket } from './useSpecSocket';

function App() {
  const { connected, specs } = useSpecSocket();
  const latest = specs[0];

  return (
    <div className="pane">
      <header className="brand">
        <img src="/assets/squid-os.png" alt="Squid-OS" />
        <span className="brand-name">Squid-OS</span>
        <span className={`ws-status ${connected ? 'ws-online' : 'ws-offline'}`}>
          {connected ? '● ws' : '○ ws'}
        </span>
      </header>
      <main className="visual-zone">
        {/* Full component renders arrive in milestone 2. For now show the
            latest spec received over the WebSocket as a JSON preview. */}
        {latest ? (
          <section className="spec-preview">
            <h2>Latest spec</h2>
            <pre>{JSON.stringify(latest.spec, null, 2)}</pre>
          </section>
        ) : (
          <p className="spec-empty">No specs yet — waiting for agent…</p>
        )}
      </main>
      <footer className="nav-space">
        {/* Future navigation buttons */}
      </footer>
    </div>
  );
}

export default App;