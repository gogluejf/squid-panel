// Progress — renders plan steps with done/active/pending states.
// State transitions are animated purely in CSS (see .progress .step rules
// in styles.css: background/opacity/border transitions on [data-state]).

export interface Step {
  name: string;
  state: 'done' | 'active' | 'pending';
}

export interface ProgressProps {
  title: string;
  steps: Step[];
}

const ICONS: Record<Step['state'], string> = {
  done: '✓',
  active: '→',
  pending: '○',
};

export function Progress({ title, steps }: ProgressProps) {
  return (
    <section className="progress">
      <h3 className="progress-title">{title}</h3>
      <ol className="steps">
        {steps.map((step, i) => (
          <li key={i} className="step" data-state={step.state}>
            <span className="step-icon" aria-hidden="true">
              {ICONS[step.state] ?? '○'}
            </span>
            <span className="step-name">{step.name}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}