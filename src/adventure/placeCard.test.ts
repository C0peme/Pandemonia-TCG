import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import { startRun, pickNode } from '@adventure/run';
import { extendPlan, placeInfo, planLine, planTotals, validPlan } from '@adventure/placeCard';
import { buildFight } from '@adventure/encounters';

const registry = buildRegistry(starterCards, starterLeaders);

describe('place cards', () => {
  const run = startRun('orsyric', 42, registry);

  it('a fight states its copy, rule, enemy and reward, matching the fight it builds', () => {
    const id = Object.values(run.map.nodes).find((n) => n.kind === 'combat' && n.layer === 0)!.id;
    const info = placeInfo(registry, run, id)!;
    expect(info.fight).toBe(true);
    expect(info.lines.some((l) => l.label === 'Rule')).toBe(true);
    const fight = buildFight(registry, run, id, 1);
    expect(info.title).toBe(fight.enc.copy!.name);
    expect(info.coins).toBe(fight.enc.coinReward);
    expect(info.lines.find((l) => l.label === 'Enemy')!.text).toContain(`${fight.enc.enemyHp} health`);
  });

  it('an infected place says so and lists its powers', () => {
    const n = Object.values(run.map.nodes).find((x) => x.infection?.length)!;
    const info = placeInfo(registry, run, n.id)!;
    expect(info.infected).toBe(true);
    expect(info.tag).toContain('Infected');
    expect(info.lines.filter((l) => l.label === 'Ichor')).toHaveLength(n.infection!.length);
  });

  it('names each event from the start, none twice, and the event entered is that one', () => {
    let named = startRun('orsyric', 9, registry);
    for (let s = 9; s < 40 && !Object.values(named.map.nodes).some((n) => n.kind === 'event'); s++) named = startRun('orsyric', s, registry);
    const events = Object.values(named.map.nodes).filter((n) => n.kind === 'event');
    expect(events.length).toBeGreaterThan(0);
    const ids = events.map((n) => n.eventId);
    expect(new Set(ids).size).toBe(ids.length);
    const info = placeInfo(registry, named, events[0]!.id)!;
    expect(info.title).not.toBe('Something copied');
  });

  it('every place on the map has a card', () => {
    for (const id of Object.keys(run.map.nodes)) expect(placeInfo(registry, run, id)).toBeDefined();
  });
});

describe('the planned route', () => {
  const run = startRun('orsyric', 42, registry);
  const a = run.map.layers[0]![0]!;
  const b = run.map.nodes[a]!.next[0]!;
  const c = run.map.nodes[b]!.next[0]!;

  it('extends along paths, restarts where it must, and drops from a tapped place', () => {
    let plan = extendPlan(run, [], a);
    plan = extendPlan(run, plan, b);
    plan = extendPlan(run, plan, c);
    expect(plan).toEqual([a, b, c]);
    expect(validPlan(run, plan)).toBe(true);
    expect(extendPlan(run, plan, b)).toEqual([a]);
    // A place that is not on the route and not a start leaves the plan as it is.
    expect(extendPlan(run, [a], c)).toEqual([a]);
  });

  it('totals the route', () => {
    const t = planTotals(registry, run, [a, b, c]);
    const fights = [a, b, c].filter((id) => ['combat', 'elite', 'trial', 'boss'].includes(run.map.nodes[id]!.kind)).length;
    expect(t.fights).toBe(fights);
    expect(planLine(t)).not.toBe('');
    expect(planLine(planTotals(registry, run, []))).toBe('Nothing planned yet');
  });

  it('a plan from a place the run left is no longer valid', () => {
    const moved = pickNode(run, run.map.layers[0]!.at(-1)!);
    if (moved.currentNodeId !== a) expect(validPlan(moved, [b])).toBe(run.map.nodes[moved.currentNodeId!]!.next.includes(b));
  });
});
