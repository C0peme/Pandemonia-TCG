import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import { EVENTS, type EventChoice, type EventEffect } from '@adventure/data/events';
import { copyById } from '@adventure/data/copies';
import { trialById } from '@adventure/trials';
import { reachableNodeIds, restHeal, startRun } from '@adventure/run';
import type { RunState } from '@adventure/schema';

const registry = buildRegistry(starterCards, starterLeaders);

const allChoices = (choices: EventChoice[]): EventChoice[] =>
  choices.flatMap((c) => [c, ...(c.then ? allChoices(c.then.choices) : [])]);
const allEffects = (c: EventChoice): EventEffect[] => [...(c.effects ?? []), ...(c.chance?.onWin ?? []), ...(c.chance?.onLose ?? [])];

describe('the twenty events', () => {
  it('has twenty with unique ids, each choice resolving one way only', () => {
    expect(EVENTS).toHaveLength(20);
    expect(new Set(EVENTS.map((e) => e.id)).size).toBe(20);
    for (const ev of EVENTS) {
      for (const c of allChoices(ev.choices)) {
        const ways = [c.effects !== undefined, c.chance !== undefined, c.then !== undefined].filter(Boolean).length;
        expect(ways, `${ev.id}: ${c.label}`).toBe(1);
        if (c.chance) expect(c.chance.win).toBeLessThan(c.chance.of);
      }
    }
  });

  it('points only at cards, copies and twists that exist', () => {
    for (const ev of EVENTS) {
      for (const c of allChoices(ev.choices)) {
        for (const e of allEffects(c)) {
          if (e.kind === 'tradeForCards') expect(registry.cards.has(e.cardId), ev.id).toBe(true);
          if (e.kind === 'combat' && e.copyId) expect(copyById(e.copyId), ev.id).toBeTruthy();
          if (e.kind === 'combat' && e.twistId) expect(trialById(e.twistId), ev.id).toBeTruthy();
        }
      }
    }
    expect(registry.cards.has('dead-weight')).toBe(true);
  });

  it('most events have a second step or a chance to weigh', () => {
    const deep = EVENTS.filter((e) => allChoices(e.choices).some((c) => c.then || c.chance));
    expect(deep.length).toBeGreaterThanOrEqual(8);
  });
});

describe('marks events leave', () => {
  it('the lantern-bearer makes the next rest heal fully, once', () => {
    const base = startRun('kedou', 3);
    const restId = Object.values(base.map.nodes).find((n) => n.kind === 'rest')?.id ?? base.map.layers[1]![0]!;
    const run: RunState = { ...base, hp: 5, flags: ['lantern-bearer'], phase: { t: 'rest', nodeId: restId } };
    const healed = restHeal(run);
    expect(healed.hp).toBe(healed.maxHp);
    expect(healed.flags).not.toContain('lantern-bearer');
  });

  it('cutting through the grove reaches any place in the next row', () => {
    const base = startRun('kedou', 3);
    const here = base.map.layers[1]![0]!;
    const run: RunState = { ...base, currentNodeId: here, flags: ['cut-through'] };
    expect(reachableNodeIds(run).sort()).toEqual([...base.map.layers[2]!].sort());
  });
});

describe('overgrown paths', () => {
  it('a few per act, each to a place the ordinary paths do not reach', async () => {
    const { generateMap } = await import('@adventure/mapgen');
    for (let seed = 1; seed <= 10; seed++) {
      const map = generateMap(seed, 1);
      const og = Object.values(map.nodes).filter((n) => n.overgrown?.length);
      expect(og.length).toBeGreaterThan(0);
      for (const n of og) for (const t of n.overgrown!) expect(n.next.includes(t)).toBe(false);
    }
  });

  it('cutting through costs health or coins, and needs a payment', async () => {
    const { pickNode, overgrownNodeIds } = await import('@adventure/run');
    let seed = 1;
    let run = startRun('kedou', seed);
    let from = Object.values(run.map.nodes).find((n) => n.overgrown?.length);
    while (!from) { run = startRun('kedou', ++seed); from = Object.values(run.map.nodes).find((n) => n.overgrown?.length); }
    run = { ...run, currentNodeId: from.id, hp: 20, coins: 50 };
    const target = overgrownNodeIds(run)[0]!;
    expect(pickNode(run, target)).toBe(run);
    expect(pickNode(run, target, 'hp').hp).toBe(17);
    expect(pickNode(run, target, 'coins').coins).toBe(30);
  });
});
