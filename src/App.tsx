import { useState } from 'react';
import { useSpecSocket } from './useSpecSocket';
import { SpecRenderer } from './components/SpecRenderer';

function App() {
  const { connected, specs } = useSpecSocket();
  const [viewIndex, setViewIndex] = useState(0);

  // specs[0] is newest. viewIndex 0 = newest, viewIndex N = Nth older.
  const current = specs[viewIndex];
  const total = specs.length;
  const canPrev = viewIndex > 0;
  const canNext = viewIndex < total - 1;

  return (
    <div className="pane">
      <header className="brand">
        <img src="/assets/squid-logo.png" alt="Squid OS" className="brand-logo" />
        <span className={`ws-status ${connected ? 'ws-online' : 'ws-offline'}`}>
          {connected ? '● ws' : '○ ws'}
        </span>
      </header>
      <main className="visual-zone">
        {total > 1 && (
          <div className="spec-counter">
            {viewIndex + 1}/{total}
            {(current?.spec as any)?.label && <span className="spec-label"> — {(current.spec as any).label}</span>}
          </div>
        )}
        {current ? (
          <SpecRenderer spec={current.spec} />
        ) : (
          <p className="spec-empty">No specs yet — waiting for agent…</p>
        )}
      </main>
      <footer className="nav-space">
        <button
          className="step-btn prev"
          type="button"
          aria-label="Previous spec"
          disabled={!canPrev}
          onClick={() => setViewIndex(i => Math.min(i + 1, total - 1))}
        >
          <svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <button className="nav-fab" type="button" aria-label="Squid companion">
          <img src="/assets/squid-mark.png" alt="squid" />
        </button>
        <button
          className="step-btn next"
          type="button"
          aria-label="Next spec"
          disabled={!canNext}
          onClick={() => setViewIndex(i => Math.max(i - 1, 0))}
        >
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </footer>
    </div>
  );
}

export default App;