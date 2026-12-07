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
        <button className="skip-btn" type="button" aria-label="First slide">
          <svg viewBox="0 0 24 24"><path d="M11 18l-6-6 6-6"/><path d="M18 18l-6-6 6-6"/></svg>
        </button>
        <button className="step-btn prev" type="button" aria-label="Previous">
          <svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <button className="nav-fab" type="button" aria-label="Squid companion">
          <img src="/assets/squid-mark.png" alt="squid" />
        </button>
        <button className="step-btn next" type="button" aria-label="Next">
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
        <button className="skip-btn" type="button" aria-label="Last slide">
          <svg viewBox="0 0 24 24"><path d="M13 18l6-6-6-6"/><path d="M6 18l6-6-6-6"/></svg>
        </button>
      </footer>
    </div>
  );
}

export default App;