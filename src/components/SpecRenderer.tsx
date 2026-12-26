// SpecRenderer — looks up a spec's `type` in the registry and renders the
// matching component with the spec's remaining fields as props.
// Unknown/invalid types render a fallback card (general rule from
// milestone 2: unknown spec types show a fallback card).

import { memo } from 'react';
import { resolveRenderer } from './registry';
import type { ImageRegion, RegionStore } from './regionGeometry';

export interface SpecRendererProps {
  spec: unknown;
  /** Shared drawing state for media specs (App's regionsRef entry). */
  store?: RegionStore;
  /** Forwarded to media renderers so drawn regions reach App's store. */
  onRegionChange?: (region: ImageRegion | null) => void;
  /** Tap-to-expand handler for media specs (parent view only). */
  onOpenFullscreen?: () => void;
  /** Fullscreen editor rendering (media only). */
  fullscreen?: boolean;
  onClose?: () => void;
}

export const SpecRenderer = memo(function SpecRenderer({ spec, store, onRegionChange, onOpenFullscreen, fullscreen, onClose }: SpecRendererProps) {
  // Non-object specs (null, arrays, primitives, parse errors) → fallback.
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    return <FallbackCard spec={spec} reason="Spec is not a JSON object." />;
  }

  const record = spec as Record<string, unknown>;
  const { type, ...props } = record;
  const Renderer = resolveRenderer(type);

  if (!Renderer) {
    return (
      <FallbackCard
        spec={spec}
        reason={
          typeof type === 'string'
            ? `No renderer registered for type "${type}".`
            : 'Spec is missing a string "type" field.'
        }
      />
    );
  }

  // Keep local state scoped to one spec: a new question must not inherit
  // the previous question's answer, pending request, or error.
  return <Renderer key={typeof record.id === 'string' ? record.id : undefined} {...props} specId={typeof record.id === 'string' ? record.id : undefined} store={store} onRegionChange={onRegionChange} onOpenFullscreen={onOpenFullscreen} fullscreen={fullscreen} onClose={onClose} />;
});

interface FallbackCardProps {
  spec: unknown;
  reason: string;
}

export function FallbackCard({ spec, reason }: FallbackCardProps) {
  return (
    <section className="fallback-card">
      <h3 className="fallback-title">Unknown spec</h3>
      <p className="fallback-reason">{reason}</p>
      <pre className="fallback-raw">{JSON.stringify(spec, null, 2)}</pre>
    </section>
  );
}