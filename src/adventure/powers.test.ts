/**
 * Copper Mech's powers, the binding (lose a fight holding one: he takes it back in place
 * of the run), his growth each act and each death to him, and rogue Black Ichor.
 */
import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import {
  startRun, buyPower, storePowers, resolveCombat, leaveNode, startCopperMech, resolveCopperMech, pickIchor,
} from '@adventure/run';
import { generateMap } from '@adventure/mapgen';
import { buildFight } from '@adventure/encounters';
import { MAX_POWERS, POWERS } from '@adventure/data/powers';
import { powerPrice } from '@adventure/economy';
import type { RunState } from '@adventure/schema';

const registry = buildRegistry(starterCards, starterLeaders);

/** A run standing in a store with plenty of coins. */
const atStore = (): RunState => {
  const run = startRun('kedou', 3);
  const storeId = Object.values(run.map.nodes).find((n) => n.kind === 'store')!.id;
  return { ...run, coins: 1000, phase: { t: 'store', nodeId: storeId } };
};

/** A run in a fight at a non-boss node. */
const inFight = (run: RunState): RunState => {
  const id = run.map.layers[0]![0]!;
  return { ...run, currentNodeId: id, phase: { t: 'combat', nodeId: id, fightSeed: 1 } };
};

describe('POWERS', () => {
  it('each borrows a real stored rule', () => {
    for (const p of POWERS) expect(p.name, p.id).not.toBe(p.id);
  });
});

describe('Copper Mech sells powers', () => {
  it('offers two, never the leader\'s own bank ability', () => {
    const run = atStore();
    const offer = storePowers(run, registry, (run.phase as { nodeId: string }).nodeId);
    expect(offer).toHaveLength(2);
    expect(offer).not.toContain('bankedHeat'); // Kedou's own
  });

  it('buys a power for coins, at most MAX_POWERS', () => {
    let run = atStore();
    const nodeId = (run.phase as { nodeId: string }).nodeId;
    const [a, b] = storePowers(run, registry, nodeId);
    run = buyPower(run, registry, a!);
    expect(run.powers).toEqual([a]);
    expect(run.coins).toBe(1000 - powerPrice(1));
    expect(buyPower(run, registry, a!)).toBe(run); // already bought here
    run = buyPower(run, registry, b!);
    expect(run.powers).toHaveLength(MAX_POWERS);
  });
});

describe('bound in death', () => {
  it('a loss while holding a power costs the newest power, not the run', () => {
    let run = inFight({ ...startRun('kedou', 3), powers: ['gather', 'stress'], hp: 17 });
    run = resolveCombat(run, registry, false, 0);
    expect(run.phase).toMatchObject({ t: 'bound', powerId: 'stress' });
    expect(run.powers).toEqual(['gather']);
    expect(run.copperPowers).toContain('stress');
    expect(run.hp).toBe(17);
    expect(leaveNode(run).phase.t).toBe('map');
  });

  it('with no power, the run ends as before', () => {
    const run = resolveCombat(inFight(startRun('kedou', 3)), registry, false, 0);
    expect(run.phase.t).toBe('dead');
  });

  it('bound at a boss fights the boss again', () => {
    const base = startRun('kedou', 3);
    const boss = Object.values(base.map.nodes).find((n) => n.kind === 'boss')!;
    let run: RunState = { ...base, powers: ['gather'], currentNodeId: boss.id, phase: { t: 'combat', nodeId: boss.id, fightSeed: 1 } };
    run = resolveCombat(run, registry, false, 0);
    expect(leaveNode(run).phase).toMatchObject({ t: 'combat', nodeId: boss.id });
  });
});

describe('Copper Mech grows', () => {
  it('gains a power each time you die at his table', () => {
    let run = startCopperMech(startRun('kedou', 3));
    run = resolveCopperMech(run, 40, false);
    expect(run.copperPowers).toHaveLength(1);
  });

  it('his powers and yours ride into his fight and normal fights', () => {
    const run = { ...startRun('kedou', 3), powers: ['gather'] };
    const id = run.map.layers[0]![0]!;
    const { initial } = buildFight(registry, run, id, 1);
    expect(initial.players[0].bankPowers).toEqual(['gather']);
  });
});

describe('rogue Black Ichor', () => {
  it('every elite carries two powers, and some plain fights carry one', () => {
    let plain = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const map = generateMap(seed, 1);
      for (const n of Object.values(map.nodes)) {
        if (n.kind === 'elite') expect(n.infection).toHaveLength(2);
        if (n.kind === 'combat' && n.infection) plain++;
        if (n.kind !== 'elite' && n.kind !== 'combat') expect(n.infection).toBeUndefined();
      }
    }
    expect(plain).toBeGreaterThan(0);
  });

  it('an infected enemy carries its powers into the fight', () => {
    let seed = 1;
    let run = startRun('kedou', seed);
    let node = Object.values(run.map.nodes).find((n) => n.infection && n.kind === 'combat');
    while (!node) { run = startRun('kedou', ++seed); node = Object.values(run.map.nodes).find((n) => n.infection && n.kind === 'combat'); }
    const { initial } = buildFight(registry, run, node.id, 1);
    expect(initial.players[1].bankPowers).toEqual(node.infection);
  });

  it('beating an infected elite offers to Drink the Ichor', () => {
    let seed = 1;
    let base = startRun('kedou', seed);
    let elite = Object.values(base.map.nodes).find((n) => n.kind === 'elite');
    while (!elite) { base = startRun('kedou', ++seed); elite = Object.values(base.map.nodes).find((n) => n.kind === 'elite'); }
    let run: RunState = { ...base, currentNodeId: elite.id, phase: { t: 'combat', nodeId: elite.id, fightSeed: 1 } };
    run = resolveCombat(run, registry, true, 20);
    expect(run.phase.t === 'reward' && run.phase.ichorChoices).toEqual(elite.infection);
    run = pickIchor(run, elite.infection![0]!);
    expect(run.powers).toEqual([elite.infection![0]]);
  });
});
