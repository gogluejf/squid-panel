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
        {/* Companion avatar with orange ring (presentation-site .avatar pattern) */}
        <img src="/assets/avatar.png" alt="Squid-OS companion" className="companion-avatar" />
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
        {/* Future navigation buttons */}
      </footer>
    </div>
  );
}

export default App;