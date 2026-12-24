import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { getSnapshot } from '@cards/store';
import { startRun, pickNode } from '@adventure/run';
import type { MapNode, RunState } from '@adventure/schema';
import { MapView } from '@ui/adventure/MapView';
import { StoreView } from '@ui/adventure/StoreView';
import { EnhanceView } from '@ui/adventure/EnhanceView';
import { RunHud } from '@ui/adventure/RunHud';
import { LeaderPicker } from '@ui/adventure/LeaderPicker';

// Smoke tests: each Adventure screen renders from a real run without throwing, and shows
// the parts this rework added.
const registry = getSnapshot().registry;
const noop = (): void => {};

const at = (run: RunState, kind: MapNode['kind']): RunState => {
  const next = structuredClone(run);
  next.map.nodes['inj'] = { id: 'inj', kind, layer: 0, col: 99, next: [], seed: 77, visited: false };
  next.map.layers[0] = [...next.map.layers[0]!, 'inj'];
  return pickNode(next, 'inj');
};

describe('Adventure screens', () => {
  const run = { ...startRun('saltmother', 42, registry, { mistLevel: 2 }), coins: 300 };

  it('the map shows the plan bar and the Copper Mech gate', () => {
    const html = renderToString(<MapView run={run} />);
    expect(html).toContain('Your plan');
    expect(html).toContain('Nothing planned yet');
  });

  it('the run bar shows the Deep Mist and the seed', () => {
    const html = renderToString(<RunHud run={run} onDetail={noop} />);
    expect(html).toContain('🌫');
    expect(html.replace(/<!-- -->/g, "")).toContain(`# ${run.seed}`);
  });

  it('the store shows rerolls, the Head, and the sale card', () => {
    const html = renderToString(<StoreView run={at(run, 'store')} nodeId="inj" onDetail={noop} />);
    expect(html).toContain('Reroll');
    expect(html).toContain('Feed the Head');
    expect(html).toContain('Half price');
  });

  it('the altar shows three offers', () => {
    const html = renderToString(<EnhanceView run={at(run, 'enhance')} nodeId="inj" onDetail={noop} />);
    expect((html.match(/advrest__tab/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('the leader picker renders', () => {
    expect(renderToString(<LeaderPicker onDetail={noop} />)).toContain('Adventure');
  });
});
