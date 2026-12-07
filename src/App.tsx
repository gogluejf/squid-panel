import { useSpecSocket } from './useSpecSocket';
import { SpecRenderer } from './components/SpecRenderer';

function App() {
  const { connected, specs } = useSpecSocket();
  const latest = specs[0];

  return (
    <div className="pane">
      <header className="brand">
        <img src="/assets/squid-logo.png" alt="Squid OS" className="brand-logo" />
        <span className={`ws-status ${connected ? 'ws-online' : 'ws-offline'}`}>
          {connected ? '● ws' : '○ ws'}
        </span>
      </header>
      <main className="visual-zone">
        {/* Render the latest spec through the component registry; unknown
            types get a fallback card from SpecRenderer. No key here on
            purpose: reusing the DOM lets CSS transitions animate state
            changes on re-renders. */}
        {latest ? (
          <SpecRenderer spec={latest.spec} />
        ) : (
          <p className="spec-empty">No specs yet — waiting for agent…</p>
        )}
      </main>
      <footer className="nav-space">
        <button className="nav-btn" type="button" aria-label="Previous">◀</button>
        <span className="nav-indicator">—</span>
        <button className="nav-fab" type="button" aria-label="Squid companion">
          <img src="/assets/squid-mark.png" alt="squid" />
        </button>
        <button className="nav-btn" type="button" aria-label="Next">▶</button>
      </footer>
    </div>
  );
}

export default App;