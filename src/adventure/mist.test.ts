import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import { startRun, activeMist, mist, lockedOf, storeStock, pickNode } from '@adventure/run';
import { MIST_RULES, mistCount, mistOrder, mistRules, nextMistRule } from '@adventure/data/mist';
import { copyCards, copyById } from '@adventure/data/copies';
import { buildFight } from '@adventure/encounters';
import { ECON } from '@adventure/economy';
import type { RunState } from '@adventure/schema';
import { emptyProfile, lockedContent, recordRun, leaderRecord, MILESTONES } from '@adventure/profile';

const registry = buildRegistry(starterCards, starterLeaders);

describe('the Deep Mist', () => {
  it('adds one rule an act from act 4, in an order fixed by the seed, repeating after eight', () => {
    expect(mistCount(3, 0)).toBe(0);
    expect(mistCount(4, 0)).toBe(1);
    expect(mistCount(6, 0)).toBe(3);
    expect(mistCount(1, 2)).toBe(2);
    expect(mistOrder(7)).toEqual(mistOrder(7));
    expect(new Set(mistOrder(7)).size).toBe(MIST_RULES.length);
    const eleven = mistRules(7, 12, 0);
    expect(eleven).toHaveLength(9);
    expect(eleven[8]).toBe(eleven[0]);
  });

  it('shows the next act’s rule ahead of time', () => {
    expect(nextMistRule(7, 2, 0)).toBeUndefined();
    expect(nextMistRule(7, 3, 0)).toBe(mistOrder(7)[0]);
    expect(nextMistRule(7, 4, 0)).toBe(mistOrder(7)[1]);
  });

  it('a Deep Mist level turns rules on from act 1', () => {
    const run = startRun('orsyric', 42, registry, { mistLevel: 3 });
    expect(run.mistLevel).toBe(3);
    expect(activeMist(run)).toEqual(mistOrder(run.seed).slice(0, 3));
    expect(activeMist(startRun('orsyric', 42, registry))).toEqual([]);
  });

  const withRule = (id: string, level = 8): RunState => {
    // Level 8 turns every rule on once, so each effect can be checked.
    const run = startRun('orsyric', 42, registry, { mistLevel: level });
    expect(activeMist(run)).toContain(id);
    return run;
  };

  it("Wolves' hour, Thick fog and Black tide change the map", () => {
    const plain = startRun('orsyric', 42, registry);
    const misty = withRule('wolvesHour');
    const count = (r: RunState, f: (n: RunState['map']['nodes'][string]) => boolean) => Object.values(r.map.nodes).filter(f).length;
    expect(count(misty, (n) => n.kind === 'elite')).toBe(count(plain, (n) => n.kind === 'elite') + 1);
    expect(count(misty, (n) => !!n.infection?.length)).toBeGreaterThan(count(plain, (n) => !!n.infection?.length));
    // Black tide: a plain infected fight carries two powers, not one.
    for (const n of Object.values(misty.map.nodes)) if (n.kind === 'combat' && n.infection) expect(n.infection.length).toBe(2);
  });

  it('Lean stores drop a slot and Heavy air adds 4 enemy health', () => {
    const misty = withRule('leanStores');
    const plain = startRun('orsyric', 42, registry);
    const visit = (r: RunState): RunState => {
      const next = structuredClone(r);
      next.map.nodes['inj'] = { id: 'inj', kind: 'store', layer: 0, col: 99, next: [], seed: 11, visited: false };
      next.map.layers[0] = [...next.map.layers[0]!, 'inj'];
      return pickNode(next, 'inj');
    };
    expect(storeStock(visit(misty), registry, 'inj')).toHaveLength(ECON.STORE_SLOTS - 1);
    expect(storeStock(visit(plain), registry, 'inj')).toHaveLength(ECON.STORE_SLOTS);
    const first = plain.map.layers[0]![0]!;
    const a = buildFight(registry, plain, first, 1).enc.enemyHp;
    const b = buildFight(registry, { ...misty, map: plain.map }, first, 1).enc.enemyHp;
    expect(b - a).toBe(4 * mist(misty, 'heavyAir'));
  });

  it('Copied twice doubles a copy’s numbers, and gives +1/+1 where there is no number', () => {
    const spikes = copyById('bramble-sentinels')!;
    const once = copyCards(registry, spikes, 1).find((c, i) => c.type === 'unit' && (registry.cards.get(spikes.cards[i]!) as unknown as { keywords: { spike?: number } }).keywords.spike === undefined)!;
    const twice = copyCards(registry, spikes, 2).find((c) => c.id === once.id)!;
    const kw = (c: unknown) => (c as { keywords: { spike?: number } }).keywords.spike!;
    expect(kw(twice)).toBe(2 * kw(once));
    const snipers = copyById('evernight-street')!;
    const s1 = copyCards(registry, snipers, 1).find((c) => c.type === 'unit')!;
    const s2 = copyCards(registry, snipers, 2).find((c) => c.id === s1.id)!;
    if (s1.type === 'unit' && s2.type === 'unit') expect(s2.attack).toBe(s1.attack + 1);
  });
});

describe('between runs', () => {
  it('records a run, keeps each leader’s best, and opens the next Deep Mist level on a win', () => {
    const run = { ...startRun('orsyric', 42, registry), act: 4, copperBest: 120 };
    const fell = recordRun(emptyProfile(), { ...run, phase: { t: 'dead', act: 4, nodeId: 'x' } }, 'fell', '2026-12-22T00:00:00Z').profile;
    expect(fell.history).toHaveLength(1);
    expect(leaderRecord(fell, 'orsyric')).toMatchObject({ deepestAct: 4, copperBest: 120, mistOpen: 0 });
    const won = recordRun(fell, { ...run, act: 2, copperBest: 413, adventureWon: true }, 'won', '2026-12-22T01:00:00Z').profile;
    expect(leaderRecord(won, 'orsyric')).toMatchObject({ deepestAct: 4, copperBest: 413, mistOpen: 1, wins: 1 });
    expect(leaderRecord(won, 'naife').mistOpen).toBe(0);
  });

  it('locks some events and copies until a milestone is met', () => {
    const fresh = emptyProfile();
    const locked = lockedContent(fresh);
    expect(locked.filter((id) => id.startsWith('event:'))).toHaveLength(8);
    expect(locked.filter((id) => id.startsWith('copy:'))).toHaveLength(4);
    const run = startRun('orsyric', 42, registry, { locked });
    expect(lockedOf(run, 'copy')).toContain('bramble-sentinels');
    const out = recordRun(fresh, { ...run, act: 3 }, 'fell', '2026-12-22T00:00:00Z');
    expect(out.newMilestones.map((m) => m.id)).toEqual(['deeper']);
    expect(lockedContent(out.profile)).not.toContain('copy:bramble-sentinels');
    expect(MILESTONES.length).toBe(3);
  });
});
