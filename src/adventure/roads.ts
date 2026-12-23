/**
 * Roads to a god run: levels, road pieces and capstones.
 *
 *  - roadLevels: how far the run is down each road, from what it holds.
 *  - roadDeckBuffs: road pieces and capstones that change the player's cards for a fight
 *    (applied as transient enhancements, like element relic buffs).
 *  - applyRoadsToState: the rest, on the opening GameState (capstone flags, start bank,
 *    bank size, opening hand).
 *  - capstoneOffer: the one capstone an act, offered by elites and bosses.
 */
import type { Registry } from '@cards/registry';
import type { Element } from '@cards/schema';
import type { GameState } from '@engine/types';
import type { OwnedCard, RunState, MapNode } from '@adventure/schema';
import { drawCard } from '@engine/draw';
import { CAPSTONES, MAX_ENHANCEMENTS, ROADS, capstoneById, roadOfCard, roadOfRelic, type RoadId } from '@adventure/data/roads';
import { relicById } from '@adventure/data/relics';
import { makeRoller, subSeed } from '@adventure/seed';

export type RoadLevels = Record<RoadId, number>;

/** Cards of one element the Home set capstone needs (starters hold about 16 of 18). */
export const SET_DEPTH_AT = 24;
/** Set depth shows on the run bar from this many cards of one element. */
const SET_SHOWN_AT = 20;

/** The leader whose bank ability a power borrows, for Duo powers. */
const powerLeader = (registry: Registry, powerId: string): string | undefined =>
  [...registry.leaders.values()].find((l) => l.bank?.ability === powerId)?.id;

/** Distinct leaders the run's powers come from. */
export const powerLeaders = (registry: Registry, run: RunState): number =>
  new Set(run.powers.map((id) => powerLeader(registry, id) ?? id)).size;

/** Cards of the deck's main element: [element, count]. */
export const mainElement = (registry: Registry, deck: readonly OwnedCard[]): [Element | undefined, number] => {
  const counts = new Map<Element, number>();
  for (const c of deck) {
    const el = registry.cards.get(c.cardId)?.element as Element | undefined;
    if (el) counts.set(el, (counts.get(el) ?? 0) + 1);
  }
  let best: [Element | undefined, number] = [undefined, 0];
  for (const [el, n] of counts) if (n > best[1]) best = [el, n];
  return best;
};

const countRoad = (registry: Registry, deck: readonly OwnedCard[], road: RoadId): number =>
  deck.filter((c) => {
    const card = registry.cards.get(c.cardId);
    return card ? roadOfCard(card) === road : false;
  }).length;

const relicsOn = (run: RunState, road: RoadId): number =>
  run.relics.filter((id) => {
    const r = relicById(id);
    return r ? roadOfRelic(r) === road : false;
  }).length;

/** Most enhancements on a single card. */
export const mostEnhanced = (deck: readonly OwnedCard[]): OwnedCard | undefined =>
  deck.reduce<OwnedCard | undefined>((best, c) => (c.enhancements.length > (best?.enhancements.length ?? 0) ? c : best), undefined);

export const roadLevels = (registry: Registry, run: RunState): RoadLevels => {
  const deepen = run.heroUpgrades.filter((u) => u.kind === 'attune').length;
  const held = (road: RoadId) => run.capstones.filter((id) => capstoneById(id)?.road === road).length;
  return {
    bank: run.powers.length + deepen + relicsOn(run, 'bank'),
    duo: run.powers.length >= 2 ? powerLeaders(registry, run) : 0,
    set: mainElement(registry, run.deck)[1],
    growth: countRoad(registry, run.deck, 'growth') + relicsOn(run, 'growth'),
    shaping: run.cardsCut + relicsOn(run, 'shaping'),
    retrigger: countRoad(registry, run.deck, 'retrigger') + relicsOn(run, 'retrigger'),
    rulebreaker: held('rulebreaker'),
    ichor: run.drunk + relicsOn(run, 'ichor'),
    onecard: (mostEnhanced(run.deck)?.enhancements.length ?? 0) + relicsOn(run, 'onecard'),
  };
};

/** The roads the run is on, highest first, as the run bar shows them. */
export const roadsTaken = (registry: Registry, run: RunState): { road: RoadId; level: number }[] => {
  const levels = roadLevels(registry, run);
  return ROADS.map((r) => ({ road: r.id, level: levels[r.id] }))
    .filter((r) => r.level > 0 && r.road !== 'set')
    .concat(levels.set >= SET_SHOWN_AT ? [{ road: 'set' as RoadId, level: levels.set }] : [])
    .sort((a, b) => b.level - a.level);
};

/** Can this card take one more enhancement? */
export const canEnhanceMore = (run: RunState, owned: OwnedCard): boolean =>
  owned.enhancements.length < MAX_ENHANCEMENTS ||
  (run.capstones.includes('boundless') && mostEnhanced(run.deck)?.uid === owned.uid);

const hasRelic = (run: RunState, id: string): boolean => run.relics.includes(id);

/**
 * Road pieces and capstones that change the player's cards for a fight, as transient stat
 * enhancements on top of the run deck (never saved to it).
 */
export const roadDeckBuffs = (registry: Registry, run: RunState, deck: OwnedCard[]): OwnedCard[] => {
  const [el, elCount] = mainElement(registry, run.deck);
  const homeGround = hasRelic(run, 'home-ground') && el ? Math.floor(elCount / 6) : 0;
  const homeSet = run.capstones.includes('setDepth') && el && elCount >= SET_DEPTH_AT ? 1 : 0;
  const growthCards = countRoad(registry, run.deck, 'growth');
  const forge = hasRelic(run, 'forge-coal') ? Math.floor(growthCards / 3) : 0;
  const focus = hasRelic(run, 'focus-stone') ? mostEnhanced(run.deck) : undefined;
  if (!homeGround && !homeSet && !forge && !focus) return deck;
  return deck.map((owned) => {
    const def = registry.cards.get(owned.cardId);
    if (!def || (def.type !== 'unit' && def.type !== 'foundation')) return owned;
    let attack = 0;
    let hp = 0;
    if (def.element === el) { attack += homeGround + homeSet; hp += homeSet; }
    if (forge && roadOfCard(def) === 'growth') { attack += forge; hp += forge; }
    if (focus && focus.uid === owned.uid) { attack += focus.enhancements.length; hp += focus.enhancements.length; }
    if (!attack && !hp) return owned;
    return { ...owned, enhancements: [...owned.enhancements, { kind: 'stat', attack, hp }] };
  });
};

/** Capstone ids the engine reads as PlayerState flags. */
const ENGINE_FLAGS = new Set(['overflow', 'duo', 'growthDouble', 'retrigger', 'manaTide', 'halfBurst']);

/** Apply the rest of the roads to the player's seat at fight start (seat 0). */
export const applyRoadsToState = (registry: Registry, run: RunState, state: GameState): void => {
  const me = state.players[0];
  const flags = run.capstones.filter((id) => ENGINE_FLAGS.has(id));
  if (hasRelic(run, 'echo-coil')) flags.push('echo');
  if (flags.length) me.capstones = flags;
  // Two Bites: a smaller bank while the powers come from two different leaders.
  if (hasRelic(run, 'two-bites') && run.powers.length >= 2 && powerLeaders(registry, run) >= 2) me.bankCap = Math.max(1, me.bankCap - 1);
  // Seed Purse: 1 Manna stored for each power held.
  if (hasRelic(run, 'seed-purse') && run.powers.length) me.bank = Math.min(me.bankCap, me.bank + run.powers.length);
  // Lean Pack: one more card for every 4 cut, at most 2.
  if (hasRelic(run, 'lean-pack')) {
    const extra = Math.min(2, Math.floor(run.cardsCut / 4));
    for (let i = 0; i < extra; i++) drawCard(state, 0, []);
  }
};

/** Coins Ichor Thirst adds to an infected win. */
export const ichorThirstCoins = (run: RunState, node: MapNode): number =>
  hasRelic(run, 'ichor-thirst') && node.infection?.length ? 10 * run.powers.length : 0;

/**
 * The capstone this reward offers, if any: at most one an act, from elites and bosses.
 * It is the capstone of the road the run has gone furthest down past that road's mark;
 * a boss from act 3 offers a rule-breaker to a run that holds none.
 */
export const capstoneOffer = (registry: Registry, run: RunState, node: MapNode): string | undefined => {
  if (node.kind !== 'elite' && node.kind !== 'boss') return undefined;
  if (run.capstoneAct === run.act) return undefined;
  const levels = roadLevels(registry, run);
  const ready = ROADS.filter((r) => r.capstoneAt > 0 && levels[r.id] >= r.capstoneAt)
    .map((r) => ({ r, cap: CAPSTONES.find((c) => c.road === r.id && !run.capstones.includes(c.id)) }))
    .filter((x) => x.cap)
    .sort((a, b) => levels[b.r.id] / b.r.capstoneAt - levels[a.r.id] / a.r.capstoneAt);
  if (ready[0]) return ready[0].cap!.id;
  const breakers = CAPSTONES.filter((c) => c.road === 'rulebreaker');
  if (node.kind === 'boss' && run.act >= 3 && !run.capstones.some((id) => breakers.some((b) => b.id === id))) {
    return breakers[makeRoller(subSeed(run.seed, run.act, 'breaker')).int(breakers.length)]!.id;
  }
  return undefined;
};
