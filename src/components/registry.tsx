// Renderer registry — maps spec `type` strings to React components.
// Registry-first: new component types are added here (or merged in) without
// touching the rendering engine or App.

import type { ComponentType } from 'react';
import { Chart } from './Chart';
import { Code } from './Code';
import { Svg } from './Svg';
import { Html } from './Html';
import { Flow } from './Flow';
import { Gauge } from './Gauge';
import { Media } from './Media';
import { Notification } from './Notification';
import { Progress } from './Progress';
import { Question } from './Question';
import { Status } from './Status';
import { StatsCards } from './StatsCards';
import { Timeline } from './Timeline';
import { Gallery } from './Gallery';

/** Props every renderer may receive (the spec object minus its `type`).
 *  Each concrete component defines its own narrow props interface; the
 *  registry accepts `any` so specs are validated inside the components. */
export type SpecProps = Record<string, unknown>;

export const registry: Record<string, ComponentType<any>> = {
  chart: Chart,
  code: Code,
  svg: Svg,
  html: Html,
  flow: Flow,
  gauge: Gauge,
  media: Media,
  notification: Notification,
  progress: Progress,
  question: Question,
  status: Status,
  stats: StatsCards,
  timeline: Timeline,
  gallery: Gallery,
};

export function resolveRenderer(type: unknown): ComponentType<any> | null {
  if (typeof type !== 'string') return null;
  return registry[type] ?? null;
}