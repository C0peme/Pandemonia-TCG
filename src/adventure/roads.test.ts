import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import { startRun, pickNode, resolveCombat, leaveNode, takeCapstone, skipCapstone, restCopy, applyEnhancement, enhanceOffers } from '@adventure/run';
import { capstoneOffer, roadLevels, roadDeckBuffs, canEnhanceMore, applyRoadsToState, ichorThirstCoins } from '@adventure/roads';
import { CAPSTONES, ROADS, MAX_ENHANCEMENTS, roadOfCard, roadOfRelic } from '@adventure/data/roads';
import { RELICS } from '@adventure/data/relics';
import { buildFight } from '@adventure/encounters';
import { ECON, storeInterest } from '@adventure/economy';
import { lockedContent, emptyProfile } from '@adventure/profile';
import type { MapNode, OwnedCard, RunState } from '@adventure/schema';

const registry = buildRegistry(starterCards, starterLeaders);

const node = (kind: MapNode['kind'], extra: Partial<MapNode> = {}): MapNode =>
  ({ id: 'inj', kind, layer: 2, col: 99, next: [], seed: 31, visited: false, ...extra });
const at = (run: RunState, kind: MapNode['kind'], extra: Partial<MapNode> = {}): RunState => {
  const next = structuredClone(run);
  next.map.nodes['inj'] = { ...node(kind, extra), layer: 0 };
  next.map.layers[0] = [...next.map.layers[0]!, 'inj'];
  return pickNode(next, 'inj');
};

describe('roads', () => {
  it('nine roads, one or more capstones each except Black Ichor, whose capstone is Drink the Ichor', () => {
    expect(ROADS).toHaveLength(9);
    for (const r of ROADS) if (r.id !== 'ichor') expect(CAPSTONES.some((c) => c.road === r.id), r.id).toBe(true);
  });

  it('every card has a road, and every road piece relic names one', () => {
    for (const c of registry.cards.values()) expect(roadOfCard(c)).toBeDefined();
    expect(RELICS.filter((r) => r.road).length).toBe(8);
    expect(roadOfRelic(RELICS.find((r) => r.id === 'deep-cistern')!)).toBe('bank');
    expect(roadOfRelic(RELICS.find((r) => r.id === 'ember-cache')!)).toBeUndefined();
  });

  it('levels count what the run holds', () => {
    const run = { ...startRun('orsyric', 42, registry), powers: ['adoration', 'techtacles'], cardsCut: 5 };
    const lv = roadLevels(registry, run);
    expect(lv.bank).toBe(2);
    expect(lv.duo).toBe(2);
    expect(lv.shaping).toBe(5);
  });
});

describe('capstones', () => {
  const base = startRun('orsyric', 42, registry);

  it('an elite offers the capstone of a road past its mark, once an act', () => {
    const run = { ...base, cardsCut: 6 };
    expect(capstoneOffer(registry, run, node('elite'))).toBe('trueCopy');
    expect(capstoneOffer(registry, run, node('combat'))).toBeUndefined();
    expect(capstoneOffer(registry, { ...run, capstoneAct: run.act }, node('elite'))).toBeUndefined();
    expect(capstoneOffer(registry, base, node('elite'))).toBeUndefined();
  });

  it('a boss from act 3 offers a rule-breaker to a run without one', () => {
    const late = { ...base, act: 3 };
    expect(['manaTide', 'halfBurst']).toContain(capstoneOffer(registry, late, node('boss')));
    expect(capstoneOffer(registry, { ...late, capstones: ['manaTide'] }, node('boss'))).toBeUndefined();
  });

  it('the reward gates Continue until taken or left, and taking it keeps it', () => {
    let run = at({ ...base, cardsCut: 6 }, 'elite');
    run = resolveCombat(run, registry, true);
    if (run.phase.t !== 'reward') throw new Error('no reward');
    expect(run.phase.capstoneChoice).toBe('trueCopy');
    expect(run.capstoneAct).toBe(1);
    const taken = takeCapstone(run);
    expect(taken.capstones).toEqual(['trueCopy']);
    expect(skipCapstone(run).capstones).toEqual([]);
    expect(leaveNode(run)).toBe(run);
  });

  it('capstones reach the fight as engine flags', () => {
    const run = { ...base, capstones: ['overflow', 'growthDouble', 'trueCopy'] };
    const first = run.map.layers[0]![0]!;
    const f = buildFight(registry, run, first, 1);
    expect(f.initial.players[0].capstones).toEqual(['overflow', 'growthDouble']);
    expect(f.initial.players[1].capstones).toBeUndefined();
  });

  it('True copy keeps enhancements on a rest copy; a plain copy drops them', () => {
    const enhanced: OwnedCard = { uid: 'e1', cardId: base.deck[0]!.cardId, enhancements: [{ kind: 'stat', attack: 1, hp: 1 }] };
    const run = at({ ...base, deck: [...base.deck, enhanced] }, 'rest');
    expect(restCopy(run, 'e1').deck.at(-1)!.enhancements).toEqual([]);
    expect(restCopy({ ...run, capstones: ['trueCopy'] }, 'e1').deck.at(-1)!.enhancements).toHaveLength(1);
  });

  it('a card takes at most 3 enhancements, unless Boundless lifts it for the most enhanced card', () => {
    const full: OwnedCard = { uid: 'f1', cardId: base.deck[0]!.cardId, enhancements: Array.from({ length: MAX_ENHANCEMENTS }, () => ({ kind: 'stat' as const, attack: 1, hp: 0 })) };
    const run = { ...base, deck: [...base.deck, full] };
    expect(canEnhanceMore(run, full)).toBe(false);
    expect(canEnhanceMore({ ...run, capstones: ['boundless'] }, full)).toBe(true);
    const altar = at({ ...run, coins: 999 }, 'enhance');
    const i = enhanceOffers(altar, 'inj').findIndex((o) => o.enhancement.kind === 'stat');
    if (i >= 0) expect(applyEnhancement(altar, registry, 'f1', i)).toBe(altar);
  });
});

describe('road pieces', () => {
  const base = startRun('orsyric', 42, registry);

  it('Focus Stone gives the most enhanced card +1/+1 for each enhancement', () => {
    const unitId = base.deck.find((c) => registry.cards.get(c.cardId)!.type === 'unit')!.cardId;
    const card: OwnedCard = { uid: 'x', cardId: unitId, enhancements: [{ kind: 'cost', energy: 1 }, { kind: 'cost', energy: 1 }] };
    const run = { ...base, relics: ['focus-stone'], deck: [...base.deck, card] };
    const out = roadDeckBuffs(registry, run, run.deck).find((c) => c.uid === 'x')!;
    expect(out.enhancements.at(-1)).toEqual({ kind: 'stat', attack: 2, hp: 2 });
  });

  it('Seed Purse starts the bank with 1 per power, Echo Coil seats its flag', () => {
    const run = { ...base, relics: ['seed-purse', 'echo-coil'], powers: ['adoration', 'techtacles'] };
    const first = run.map.layers[0]![0]!;
    const f = buildFight(registry, run, first, 1);
    const plain = buildFight(registry, base, first, 1);
    expect(f.initial.players[0].bank).toBe(Math.min(f.initial.players[0].bankCap, plain.initial.players[0].bank + 2));
    expect(f.initial.players[0].capstones).toContain('echo');
    void applyRoadsToState;
  });

  it('Ichor Thirst pays 10 a power on an infected win', () => {
    const run = { ...base, relics: ['ichor-thirst'], powers: ['adoration'] };
    expect(ichorThirstCoins(run, node('combat', { infection: ['gather'] }))).toBe(10);
    expect(ichorThirstCoins(run, node('combat'))).toBe(0);
  });

  it('coins carried into a store earn interest, at most 10', () => {
    expect(storeInterest(60)).toBe(6);
    expect(storeInterest(400)).toBe(ECON.INTEREST_MAX);
    const run = at({ ...base, coins: 85 }, 'store');
    expect(run.coins).toBe(93);
    expect(run.map.nodes['inj']!.interest).toBe(8);
  });

  it('three of Copper Mech’s powers join the pool only at milestones', () => {
    const locked = lockedContent(emptyProfile()).filter((id) => id.startsWith('power:'));
    expect(locked.sort()).toEqual(['power:faithful', 'power:gather', 'power:stress']);
    const run = startRun('orsyric', 42, registry, { locked: lockedContent(emptyProfile()) });
    for (const n of Object.values(run.map.nodes)) for (const p of n.infection ?? []) expect(['faithful', 'gather', 'stress']).not.toContain(p);
  });
});
