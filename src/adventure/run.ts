/**
 * Pure Adventure-run reducer.
 *
 * Every transition takes the current RunState and returns a new one (the input is
 * never mutated); an illegal transition returns the input unchanged. Persistence
 * and React wiring live in store.ts — this module is headless and fully testable.
 */
import type { Registry } from '@cards/registry';
import type { MapNode, OwnedCard, RunState } from '@adventure/schema';
import type { Element } from '@cards/schema';
import { generateMap } from '@adventure/mapgen';
import { ADVENTURE_STARTERS } from '@adventure/data/starters';
import { storeInterest, powerPrice, skipCoins, headPrice, rerollPrice, buyPrice, sellPrice, rollStoreOffer, rollRewardCard, rollRewardChoices, combatReward, attuneCost, restHealAmount, kindleHealAmount, ECON } from '@adventure/economy';
import { RULES } from '@engine/constants';
import { rollEnhanceOffer, rollEnhanceOffers, canApply, applyEnhance, type EnhanceOffer } from '@adventure/enhance';
import { aggregateMods, rollRelicChoices } from '@adventure/relics';
import { MAX_POWERS, rollPowers } from '@adventure/data/powers';
import { copyForNode } from '@adventure/data/copies';
import { canEnhanceMore, capstoneOffer, ichorThirstCoins } from '@adventure/roads';
import { MAX_MIST_LEVEL, mist, mistRules, type MistRuleId } from '@adventure/data/mist';
import { LEADER_UPGRADES, MAX_DEEPEN, SIGNATURE_UPGRADES, hasUnique, uniqueOffered } from '@adventure/hero';
import { relicById } from '@adventure/data/relics';
import { eventById, eventForNode, eventStep, type EventChoice, type EventEffect } from '@adventure/data/events';
import { COPPER_MECH_HP } from '@adventure/data/copperMech';
import { makeRoller, subSeed } from '@adventure/seed';

export interface StartOpts {
  /** Deep Mist level (difficulty), 0 to MAX_MIST_LEVEL. */
  mistLevel?: number;
  /** Event and copy ids kept out of this run's pool (the profile's locked content). */
  locked?: string[];
}

export const startRun = (leaderId: string, seed: number, registry?: Registry, opts: StartOpts = {}): RunState => {
  const starter = ADVENTURE_STARTERS[leaderId];
  if (!starter) throw new Error(`No adventure starter deck for leader: ${leaderId}`);
  const deck: OwnedCard[] = starter.map((cardId, i) => ({ uid: `u${i}`, cardId, enhancements: [] }));
  // Run HP starts at the leader's own max. Registry is optional so existing callers
  // (and tests) that don't have one still get the standard baseline.
  const maxHp = registry?.leaders.get(leaderId)?.hp ?? RULES.LEADER_HP;
  const mistLevel = Math.max(0, Math.min(MAX_MIST_LEVEL, opts.mistLevel ?? 0));
  const run: RunState = {
    version: 1,
    seed: seed >>> 0,
    act: 1,
    leaderId,
    hp: maxHp,
    maxHp,
    coins: ECON.STARTING_COINS,
    signatureBuff: false,
    deck,
    relics: [],
    heroUpgrades: [],
    copperBest: 0,
    copperAttempts: 0,
    adventureWon: false,
    powers: [],
    copperPowers: [],
    eventsSeen: [],
    flags: [],
    headEaten: 0,
    capstones: [],
    capstoneAct: 0,
    cardsCut: 0,
    drunk: 0,
    mistLevel,
    bossesBeaten: 0,
    infectedWins: 0,
    locked: [...(opts.locked ?? [])],
    nextUid: deck.length,
    map: generateMap(seed >>> 0, 1, (opts.locked ?? []).filter((id) => id.startsWith('power:')).map((id) => id.slice(6))),
    currentNodeId: null,
    phase: { t: 'map' },
  };
  return { ...run, map: drawEvents(run, mistMap(run)) };
};

/**
 * Draw every event place's event when the act begins, none met before this run and none
 * twice, so each place card can name its event from the start.
 */
const drawEvents = (run: RunState, map: RunState['map']): RunState['map'] => {
  const out = structuredClone(map);
  const taken = [...run.eventsSeen, ...lockedOf(run, 'event')];
  const places = Object.values(out.nodes).filter((n) => n.kind === 'event').sort((a, b) => a.layer - b.layer || a.col - b.col);
  for (const n of places) {
    const ev = eventForNode(n.seed, taken);
    n.eventId = ev.id;
    taken.push(ev.id);
  }
  return out;
};

export { mist };

/** The run's locked ids of one kind (`event:`, `copy:` or `power:`), without the prefix. */
export const lockedOf = (run: Pick<RunState, 'locked'>, kind: 'event' | 'copy' | 'power'): string[] =>
  run.locked.filter((id) => id.startsWith(`${kind}:`)).map((id) => id.slice(kind.length + 1));

/** The Deep Mist rules in force this act, in the order they arrived. */
export const activeMist = (run: Pick<RunState, 'seed' | 'act' | 'mistLevel'>): MistRuleId[] =>
  mistRules(run.seed, run.act, run.mistLevel);

/**
 * The Deep Mist's changes to a fresh act map: Wolves' hour turns plain fights into
 * elites, Thick fog infects more fights, and Black tide adds a power to every infected
 * enemy. All rolled from the act's own seed, so the same seed builds the same map.
 */
const mistMap = (run: RunState): RunState['map'] => {
  const map = structuredClone(run.map);
  const roll = makeRoller(subSeed(run.seed, run.act, 'mistmap'));
  const plain = (minLayer: number) =>
    roll.shuffle(Object.values(map.nodes).filter((n) => n.kind === 'combat' && n.layer >= minLayer && n.layer < map.layers.length - 2));
  for (const n of plain(2).slice(0, mist(run, 'wolvesHour'))) {
    n.kind = 'elite';
    n.infection = rollPowers(subSeed(run.seed, run.act, 'wolfpower', n.id), 2, [...(n.infection ?? []), ...lockedOf(run, 'power')]);
  }
  for (const n of plain(1).filter((x) => !x.infection?.length).slice(0, mist(run, 'thickFog'))) {
    n.infection = rollPowers(subSeed(run.seed, run.act, 'fogpower', n.id), 1, lockedOf(run, 'power'));
  }
  const tide = mist(run, 'blackTide');
  if (tide) {
    for (const n of Object.values(map.nodes)) {
      if (!n.infection?.length) continue;
      n.infection = [...n.infection, ...rollPowers(subSeed(run.seed, run.act, 'tidepower', n.id), tide, [...n.infection, ...lockedOf(run, 'power')])];
    }
  }
  return map;
};

/** A rest's heal after Hungry roots: a tenth less for each stack. */
const mistHeal = (run: RunState, amount: number): number =>
  Math.max(1, Math.round(amount * Math.max(0, 1 - 0.1 * mist(run, 'hungryRoots'))));

const node = (run: RunState, id: string): MapNode | undefined => run.map.nodes[id];

/** Reward category for a fought node. */
const rewardKind = (kind: MapNode['kind'], eventFight?: MapNode['eventFight']): 'combat' | 'trial' | 'elite' | 'boss' =>
  eventFight === 'trial' ? 'trial' : kind === 'boss' || kind === 'trial' || kind === 'elite' ? kind : 'combat';

/** Card-reward pick counts: Elites offer a wider choice than everything else. */
/** Extra coins the next elite pays once Noctua's raven has been chased off. */
const RAVEN_BONUS = 30;

const DEFAULT_CARD_CHOICES = 3;
const ELITE_CARD_CHOICES = 5;

/** Nodes the player may travel to right now. */
export const reachableNodeIds = (run: RunState): string[] => {
  if (run.phase.t !== 'map') return [];
  if (run.currentNodeId === null) return run.map.layers[0] ?? [];
  const here = node(run, run.currentNodeId);
  // Cut through (the rotting grove): one move may reach any place in the next row.
  if (here && run.flags.includes('cut-through')) return run.map.layers[here.layer + 1] ?? here.next;
  return here?.next ?? [];
};

/** Places an overgrown path reaches from here (they cost health or coins to cut through). */
export const overgrownNodeIds = (run: RunState): string[] => {
  if (run.phase.t !== 'map' || run.currentNodeId === null) return [];
  const reach = new Set(reachableNodeIds(run));
  return (node(run, run.currentNodeId)?.overgrown ?? []).filter((id) => !reach.has(id));
};

/**
 * Move to a place. An ordinary path is free; an overgrown one needs `pay`: 'hp' (lose
 * OVERGROWN_HP, never to 0) or 'coins' (OVERGROWN_COINS).
 */
export const pickNode = (run: RunState, id: string, pay?: 'hp' | 'coins'): RunState => {
  const overgrown = overgrownNodeIds(run).includes(id);
  if (!overgrown && !reachableNodeIds(run).includes(id)) return run;
  if (overgrown && pay === 'hp' && run.hp <= ECON.OVERGROWN_HP) return run;
  if (overgrown && pay === 'coins' && run.coins < ECON.OVERGROWN_COINS) return run;
  if (overgrown && !pay) return run;
  const target = node(run, id);
  if (!target) return run;
  const next = structuredClone(run);
  if (overgrown && pay === 'hp') next.hp -= ECON.OVERGROWN_HP;
  if (overgrown && pay === 'coins') next.coins -= ECON.OVERGROWN_COINS;
  next.currentNodeId = id;
  next.flags = next.flags.filter((f) => f !== 'cut-through');
  switch (target.kind) {
    case 'combat':
    case 'trial':
    case 'elite':
    case 'boss':
      next.phase = { t: 'combat', nodeId: id, fightSeed: subSeed(run.seed, run.act, 'fight', id) };
      break;
    case 'store': {
      // Coins that compound: coins carried into a store earn a little interest.
      const interest = storeInterest(run.coins);
      next.coins += interest;
      if (interest) next.map.nodes[id]!.interest = interest;
      next.phase = { t: 'store', nodeId: id };
      break;
    }
    case 'enhance':
      next.phase = { t: 'enhance', nodeId: id };
      break;
    case 'rest':
      next.phase = { t: 'rest', nodeId: id };
      break;
    case 'event': {
      // The event was drawn when the act began (so its place card can name it); an
      // injected node without one draws now, from those not yet met this run.
      const ev = (target.eventId ? eventById(target.eventId) : undefined) ?? eventForNode(target.seed, [...run.eventsSeen, ...lockedOf(run, 'event')]);
      next.map.nodes[id]!.eventId = ev.id;
      if (!next.eventsSeen.includes(ev.id)) next.eventsSeen.push(ev.id);
      next.phase = { t: 'event', nodeId: id };
      break;
    }
  }
  return next;
};

/** Add a relic to the run and apply any one-shot acquisition mods (mutates `next`). */
const grantRelic = (next: RunState, relicId: string): void => {
  if (next.relics.includes(relicId)) return;
  next.relics.push(relicId);
  const relic = relicById(relicId);
  if (relic?.mods.startCoinsDelta) next.coins = Math.max(0, next.coins + relic.mods.startCoinsDelta);
  // Max-HP relics raise the ceiling AND heal by the same amount, so claiming one is a
  // real cushion mid-run rather than just a higher cap the player has to climb to.
  if (relic?.mods.maxHpDelta) {
    next.maxHp += relic.mods.maxHpDelta;
    next.hp = Math.min(next.maxHp, next.hp + relic.mods.maxHpDelta);
  }
};

/**
 * Settle a fight. `playerHp` is the leader HP left standing at the final board state
 * — it carries forward to the next encounter, so winning bloodied is a real cost.
 * Omitted (or non-finite) means "unchanged", keeping older call sites working.
 */
export const resolveCombat = (run: RunState, registry: Registry, won: boolean, playerHp?: number): RunState => {
  if (run.phase.t !== 'combat') return run;
  const { nodeId } = run.phase;
  const at = node(run, nodeId);
  const leader = registry.leaders.get(run.leaderId);
  if (!at || !leader) return run;
  if (!won) {
    // Bound in death: holding a power, the loss costs the newest power instead of the run.
    // Copper Mech takes it as his own, and the run goes on from the map at the health it
    // had going in. With no power, the run ends as before.
    if (run.powers.length > 0) {
      const next = structuredClone(run);
      const powerId = next.powers.pop()!;
      if (!next.copperPowers.includes(powerId)) next.copperPowers.push(powerId);
      // A boss still stands, so it is not passed: leaving the bound screen fights it again.
      if (at.kind !== 'boss') next.map.nodes[nodeId]!.visited = true;
      next.phase = { t: 'bound', nodeId, powerId };
      return next;
    }
    return { ...structuredClone(run), phase: { t: 'dead', act: run.act, nodeId } };
  }
  const next = structuredClone(run);
  // A win means the leader survived, so clamp to at least 1 — a 0-HP "win" would
  // otherwise strand the run in an unwinnable state on the very next fight.
  if (playerHp !== undefined && Number.isFinite(playerHp)) {
    next.hp = Math.max(1, Math.min(next.maxHp, Math.floor(playerHp)));
  }
  let coins = combatReward(rewardKind(at.kind, at.eventFight), at.layer, run.act) * (copyForNode(at, run.act, lockedOf(run, 'copy'))?.coinMultiplier ?? 1);
  // Noctua's raven was chased off: the next elite pays 30 more.
  if (at.kind === 'elite' && next.flags.includes('raven-chased')) {
    coins += RAVEN_BONUS;
    next.flags = next.flags.filter((f) => f !== 'raven-chased');
  }
  // The steam works' warmth lasts one fight.
  next.flags = next.flags.filter((f) => f !== 'steam-warmed');
  // Counts for the run history and the pool's milestones.
  if (at.kind === 'boss') next.bossesBeaten += 1;
  if (at.infection?.length) next.infectedWins += 1;
  // Card pick: Elites offer a wider 5-card choice; Trials offer NONE (their reward is
  // the 2x coins + a relic); everything else the usual 3.
  const cardCount = at.kind === 'elite' ? ELITE_CARD_CHOICES : DEFAULT_CARD_CHOICES;
  const asTrial = at.kind === 'trial' || at.eventFight === 'trial';
  const cardChoices = asTrial ? [] : rollRewardChoices(registry, at.seed, leader.element, cardCount);
  next.map.nodes[nodeId]!.visited = true;
  next.coins += coins + ichorThirstCoins(run, at);
  // Trial and boss wins offer a relic choice, gating Continue until picked. Elites do
  // NOT — their reward is the coin bump + the wider 5-card pick + the bigger fight. Act
  // 3+ bosses roll from the SAME 'rare'/'boss' bands the act 1/2 boss reward draws from.
  const relicChoices =
    asTrial
      ? rollRelicChoices(subSeed(run.seed, run.act, 'relic', nodeId), ['common', 'rare'], next.relics)
      : at.kind === 'boss'
        ? rollRelicChoices(subSeed(run.seed, run.act, 'relic', nodeId), ['rare', 'boss'], next.relics)
        : undefined;
  // Boss progression rewards: the act 1 boss awards the leader's unique upgrade and
  // the act 2 boss the signature buff. Each is skipped if somehow already held, so it
  // can never gate Continue forever.
  const unlock = bossUnlock(next, at.kind);
  // A boss with no unlock left to award grants a SECOND relic pick instead (see
  // `bonusRelic` on the schema) — the significant reward late acts were otherwise
  // missing. This covers act 3+, a repeat kill of an already-claimed unlock, and any
  // act whose unlock has no authored content for this leader, so a boss is never
  // reduced to just coins.
  const bonusRelic = at.kind === 'boss' && !unlock;
  // Drink the Ichor: an infected elite's powers, offered while there is room for one.
  const ichorChoices =
    at.kind === 'elite' && at.infection?.length && run.powers.length < MAX_POWERS
      ? at.infection.filter((id) => !run.powers.includes(id))
      : [];
  // One rare capstone an act, from elites and bosses.
  const capstoneChoice = capstoneOffer(registry, next, at);
  if (capstoneChoice) next.capstoneAct = run.act;
  next.phase = {
    t: 'reward',
    nodeId,
    coins,
    ...(capstoneChoice ? { capstoneChoice } : {}),
    ...(cardChoices.length ? { cardChoices } : {}),
    ...(relicChoices ? { relicChoices } : {}),
    ...(unlock ? { unlock } : {}),
    ...(bonusRelic ? { bonusRelic } : {}),
    ...(ichorChoices.length ? { ichorChoices } : {}),
  };
  return next;
};

/**
 * Which progression unlock (if any) this boss kill awards.
 *
 * BOTH unlocks are gated on an upgrade actually being AUTHORED for the run's leader.
 * All 13 shipped leaders now have both, but the gate stays for anything that doesn't —
 * a custom leader, or a future one added ahead of its content. Offering `signature`
 * regardless meant the act 2 boss handed out a reward screen promising a permanently
 * empowered Signature that changed nothing — and, because an unlock suppresses
 * `bonusRelic`, it also cost the player the relic they would otherwise have received.
 * Gating here is self-healing: authoring an entry in SIGNATURE_UPGRADES turns the
 * unlock on for that leader with no change here.
 */
const bossUnlock = (run: RunState, kind: MapNode['kind']): 'unique' | 'signature' | undefined => {
  if (kind !== 'boss') return undefined;
  if (run.act === 1 && uniqueOffered(run.leaderId) && LEADER_UPGRADES[run.leaderId] && !hasUnique(run.heroUpgrades)) return 'unique';
  if (run.act === 2 && SIGNATURE_UPGRADES[run.leaderId] && !run.signatureBuff) return 'signature';
  return undefined;
};

/** Claim the boss progression reward; clears the unlock gate. */
export const claimUnlock = (run: RunState): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.unlock) return run;
  const next = structuredClone(run);
  if (next.phase.t !== 'reward' || !next.phase.unlock) return run;
  if (next.phase.unlock === 'unique') next.heroUpgrades.push({ kind: 'unique' });
  else next.signatureBuff = true;
  delete next.phase.unlock;
  return next;
};

/**
 * Pick one of the offered relics at a reward screen; clears the choice gate. If the
 * screen carries `bonusRelic` (act 3+ boss), this immediately rolls a SECOND set into
 * `relicChoices` instead of clearing it, and consumes the flag so it fires only once.
 */
export const pickRelic = (run: RunState, relicId: string): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.relicChoices?.includes(relicId)) return run;
  const next = structuredClone(run);
  grantRelic(next, relicId);
  if (next.phase.t !== 'reward') return next;
  if (next.phase.bonusRelic) {
    delete next.phase.bonusRelic;
    next.phase.relicChoices = rollRelicChoices(
      subSeed(run.seed, run.act, 'bonusrelic', next.phase.nodeId),
      ['rare', 'boss'],
      next.relics,
    );
  } else {
    delete next.phase.relicChoices;
  }
  return next;
};

/** Take one of the 3 offered reward cards into the deck; clears the card gate. */
export const pickRewardCard = (run: RunState, cardId: string): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.cardChoices?.includes(cardId)) return run;
  const next = structuredClone(run);
  next.deck.push({ uid: `u${next.nextUid++}`, cardId, enhancements: [] });
  if (next.phase.t === 'reward') delete next.phase.cardChoices;
  return next;
};

/** Decline the reward card (keep the deck lean); pays skipCoins and clears the card gate. */
export const skipRewardCard = (run: RunState): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.cardChoices) return run;
  const next = structuredClone(run);
  next.coins += skipCoins(run.act);
  if (next.phase.t === 'reward') delete next.phase.cardChoices;
  return next;
};

const nextAct = (run: RunState): RunState => {
  const next = structuredClone(run);
  next.act += 1;
  // Copper Mech grows each act: he gains one power from the shop's list.
  // Copper Mech's reach (Deep Mist): he gains one more power for each stack.
  next.copperPowers.push(...rollPowers(subSeed(run.seed, 'copperact', next.act), 1 + mist(next, 'copperReach'), [...next.copperPowers, ...lockedOf(run, 'power')]));
  next.map = generateMap(next.seed, next.act, lockedOf(next, 'power'));
  next.map = drawEvents(next, mistMap(next));
  next.currentNodeId = null;
  next.phase = { t: 'map' };
  return next;
};

/** Leave a node view (store / enhance / rest / event / reward) back to the map. */
export const leaveNode = (run: RunState): RunState => {
  const p = run.phase;
  if (p.t !== 'store' && p.t !== 'enhance' && p.t !== 'rest' && p.t !== 'event' && p.t !== 'reward' && p.t !== 'bound') return run;
  // Pending card/relic/unlock choices must be resolved before leaving a reward.
  if (p.t === 'reward' && (p.cardChoices || p.relicChoices || p.unlock || p.ichorChoices || p.capstoneChoice)) return run;
  const at = node(run, p.nodeId);
  if (p.t === 'reward' && at?.kind === 'boss') return nextAct(run);
  // Bound at a boss: the boss still bars the way, so the fight starts again.
  if (p.t === 'bound' && at?.kind === 'boss') {
    return { ...structuredClone(run), phase: { t: 'combat', nodeId: at.id, fightSeed: subSeed(run.seed, run.act, 'fight', at.id, 'bound', run.copperPowers.length) } };
  }
  const next = structuredClone(run);
  next.map.nodes[p.nodeId]!.visited = true;
  next.phase = { t: 'map' };
  return next;
};

/** Aggregated economy mods for the current run. */
const econMods = (run: RunState) => aggregateMods(run.relics);

/** One store slot as it stands: the card, its price, and the sale or enhancement it carries. */
export type StoreSlot = { cardId: string; price: number; sale?: boolean; enhancement?: EnhanceOffer };

/**
 * The store's stock right now. Each reroll draws a new stock from the place's seed, so
 * reloading can't change it. One slot is on sale at half price, and another comes with
 * an enhancement on it, priced at the card plus half the enhancement.
 */
export const storeStock = (run: RunState, registry: Registry, nodeId: string): StoreSlot[] => {
  const at = node(run, nodeId);
  const leader = registry.leaders.get(run.leaderId);
  if (!at || !leader) return [];
  const mods = econMods(run);
  const seed = at.rerolls ? subSeed(at.seed, 'reroll', at.rerolls) : at.seed;
  // Lean stores (Deep Mist): one slot fewer for each stack, never fewer than three.
  const lean = Math.min(mist(run, 'leanStores'), ECON.STORE_SLOTS + mods.extraStoreSlots - 3);
  const ids = rollStoreOffer(registry, seed, leader.element, mods.extraStoreSlots - lean);
  const roll = makeRoller(subSeed(seed, 'deals'));
  const saleIdx = ids.length ? roll.int(ids.length) : -1;
  const slots: StoreSlot[] = ids.map((cardId, i) => {
    const card = registry.cards.get(cardId)!;
    const price = buyPrice(card, leader.element, mods);
    return i === saleIdx ? { cardId, price: Math.max(ECON.PRICE_MIN, round5(price * ECON.SALE_MULT)), sale: true } : { cardId, price };
  });
  // The enhanced slot: the first other slot (from a seeded start) whose card can take the offer.
  const offer = rollEnhanceOffer(subSeed(seed, 'pre'), run.act);
  const start = ids.length ? roll.int(ids.length) : 0;
  for (let k = 0; k < ids.length; k++) {
    const i = (start + k) % ids.length;
    const card = registry.cards.get(ids[i]!);
    if (i === saleIdx || !card || !canApply(offer, card)) continue;
    slots[i] = { ...slots[i]!, price: slots[i]!.price + round5(offer.price * econMods(run).enhanceDiscount / 2), enhancement: offer };
    break;
  }
  return slots;
};

const round5 = (n: number): number => Math.round(n / 5) * 5;

export const buyCard = (run: RunState, registry: Registry, offerIdx: number): RunState => {
  if (run.phase.t !== 'store') return run;
  const at = node(run, run.phase.nodeId);
  if (!at) return run;
  if ((at.bought ?? []).includes(offerIdx)) return run;
  const slot = storeStock(run, registry, at.id)[offerIdx];
  if (!slot || run.coins < slot.price) return run;
  const next = structuredClone(run);
  next.coins -= slot.price;
  const owned: OwnedCard = { uid: `u${next.nextUid++}`, cardId: slot.cardId, enhancements: [] };
  next.deck.push(slot.enhancement ? applyEnhance(owned, slot.enhancement) : owned);
  const bought = next.map.nodes[at.id]!;
  bought.bought = [...(bought.bought ?? []), offerIdx];
  return next;
};

/** Reroll the store's six slots for rerollPrice; slots bought from the old stock open again. */
export const rerollStore = (run: RunState): RunState => {
  if (run.phase.t !== 'store') return run;
  const at = node(run, run.phase.nodeId);
  if (!at) return run;
  const price = rerollPrice(at.rerolls ?? 0);
  if (run.coins < price) return run;
  const next = structuredClone(run);
  next.coins -= price;
  const n = next.map.nodes[at.id]!;
  n.rerolls = (n.rerolls ?? 0) + 1;
  delete n.bought;
  return next;
};

/** Feed the Head: the Dragon Head eats one card, once a visit, never below DECK_FLOOR. */
export const feedHead = (run: RunState, uid: string): RunState => {
  if (run.phase.t !== 'store') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || at.headFed || run.deck.length <= ECON.DECK_FLOOR) return run;
  if (!run.deck.some((c) => c.uid === uid)) return run;
  const price = headPrice(run.headEaten);
  if (run.coins < price) return run;
  const next = structuredClone(run);
  next.coins -= price;
  next.deck = next.deck.filter((c) => c.uid !== uid);
  next.headEaten += 1;
  next.cardsCut += 1;
  next.map.nodes[at.id]!.headFed = true;
  return next;
};

export const sellCard = (run: RunState, registry: Registry, uid: string): RunState => {
  if (run.phase.t !== 'store') return run;
  const at = node(run, run.phase.nodeId);
  const leader = registry.leaders.get(run.leaderId);
  if (!at || !leader || at.soldThisVisit) return run;
  if (run.deck.length <= ECON.DECK_FLOOR) return run; // never sell below the starter's size
  const owned = run.deck.find((c) => c.uid === uid);
  const card = owned ? registry.cards.get(owned.cardId) : undefined;
  if (!owned || !card) return run;
  const next = structuredClone(run);
  next.coins += sellPrice(card, owned, leader.element, econMods(run));
  next.deck = next.deck.filter((c) => c.uid !== uid);
  next.cardsCut += 1;
  next.map.nodes[at.id]!.soldThisVisit = true;
  return next;
};

/** Enhance node, option A: buff one owned card with the node's rolled offer. */
/** The enhance place's three choices, fixed by its seed. */
export const enhanceOffers = (run: RunState, nodeId: string): EnhanceOffer[] => {
  const at = node(run, nodeId);
  return at ? rollEnhanceOffers(at.seed, run.act, ECON.ENHANCE_CHOICES) : [];
};

export const applyEnhancement = (run: RunState, registry: Registry, uid: string, choice = 0): RunState => {
  if (run.phase.t !== 'enhance') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || at.enhanceUsed) return run;
  const owned = run.deck.find((c) => c.uid === uid);
  const card = owned ? registry.cards.get(owned.cardId) : undefined;
  if (!owned || !card) return run;
  const offer = rollEnhanceOffers(at.seed, run.act, ECON.ENHANCE_CHOICES)[choice];
  if (!offer) return run;
  const price = Math.round(offer.price * econMods(run).enhanceDiscount);
  if (!canApply(offer, card) || run.coins < price || !canEnhanceMore(run, owned)) return run;
  const next = structuredClone(run);
  next.coins -= price;
  next.deck = next.deck.map((c) => (c.uid === uid ? applyEnhance(c, offer) : c));
  next.map.nodes[at.id]!.enhanceUsed = true;
  return next;
};

/**
 * Enhance node, option B: attune (+1 element cap) instead of buffing a card. Same
 * one-purchase-per-visit gate as `applyEnhancement`, priced on the same curve as
 * Rest Site attunement (shared `attuneCost`, counting attunes bought anywhere).
 */
export const enhanceAttune = (run: RunState, element: Element): RunState => {
  if (run.phase.t !== 'enhance') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || at.enhanceUsed) return run;
  const owned = run.heroUpgrades.filter((u) => u.kind === 'attune').length;
  if (owned >= MAX_DEEPEN) return run; // Deepen: +1 bank capacity, at most twice a run
  const cost = Math.round(attuneCost(owned) * econMods(run).enhanceDiscount);
  if (run.coins < cost) return run;
  const next = structuredClone(run);
  next.coins -= cost;
  next.heroUpgrades.push({ kind: 'attune', element });
  next.map.nodes[at.id]!.enhanceUsed = true;
  return next;
};

// --- Copper Mech's powers ---------------------------------------------------------

/**
 * The two powers Copper Mech offers at this store, fixed by the node's seed (so buying one
 * doesn't reshuffle the other). The leader's own bank ability is left out.
 */
export const storePowers = (run: RunState, registry: Registry, nodeId: string): string[] => {
  const at = node(run, nodeId);
  if (!at) return [];
  const own = registry.leaders.get(run.leaderId)?.bank.ability;
  return rollPowers(subSeed(at.seed, 'powers'), 2, [...(own ? [own] : []), ...lockedOf(run, 'power')]);
};

/** Buy one of the store's powers: a deal that binds the leader to Copper Mech. */
export const buyPower = (run: RunState, registry: Registry, powerId: string): RunState => {
  if (run.phase.t !== 'store') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || (at.powersBought ?? []).includes(powerId) || run.powers.includes(powerId)) return run;
  if (!storePowers(run, registry, at.id).includes(powerId)) return run;
  if (run.powers.length >= MAX_POWERS) return run;
  const price = powerPrice(run.act);
  if (run.coins < price) return run;
  const next = structuredClone(run);
  next.coins -= price;
  next.powers.push(powerId);
  next.map.nodes[at.id]!.powersBought = [...(at.powersBought ?? []), powerId];
  return next;
};

/** Drink the Ichor: keep one of the infected elite's powers (bound like any other). */
export const pickIchor = (run: RunState, powerId: string): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.ichorChoices?.includes(powerId)) return run;
  if (run.powers.length >= MAX_POWERS) return run;
  const next = structuredClone(run);
  next.powers.push(powerId);
  next.drunk += 1;
  if (next.phase.t === 'reward') delete next.phase.ichorChoices;
  return next;
};

/** Take the capstone this reward offers; clears the gate. */
export const takeCapstone = (run: RunState): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.capstoneChoice) return run;
  const next = structuredClone(run);
  if (next.phase.t !== 'reward') return run;
  next.capstones.push(next.phase.capstoneChoice!);
  delete next.phase.capstoneChoice;
  return next;
};

/** Leave the capstone; clears the gate (the act's one offer is spent). */
export const skipCapstone = (run: RunState): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.capstoneChoice) return run;
  const next = structuredClone(run);
  if (next.phase.t === 'reward') delete next.phase.capstoneChoice;
  return next;
};

/** Leave the Ichor alone; clears the gate. */
export const skipIchor = (run: RunState): RunState => {
  if (run.phase.t !== 'reward' || !run.phase.ichorChoices) return run;
  const next = structuredClone(run);
  if (next.phase.t === 'reward') delete next.phase.ichorChoices;
  return next;
};

// --- Rest Site ------------------------------------------------------------------
// One service per visit: recover HP, take a card, or attune (+1 element cap). The
// leader's unique upgrade is NOT sold here — it is the act 1 boss reward (see
// `bossUnlock`), so camps stay low-stakes and the run-defining pick stays earned.

/** HP recovery. Free, but consumes the visit — that trade is the routing decision. */
export const restHeal = (run: RunState): RunState => {
  if (run.phase.t !== 'rest') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || at.restUsed || run.hp >= run.maxHp) return run;
  const next = structuredClone(run);
  // The lantern-bearer you helped lights this rest: it heals you fully, once.
  const full = next.flags.includes('lantern-bearer');
  next.hp = full ? next.maxHp : Math.min(next.maxHp, next.hp + mistHeal(next, restHealAmount(next.maxHp)));
  if (full) next.flags = next.flags.filter((f) => f !== 'lantern-bearer');
  next.map.nodes[at.id]!.restUsed = true;
  return next;
};

/** The three cards a camp offers, fixed by node seed so reloading cannot reroll them. */
export const restCardOffer = (registry: Registry, run: RunState, nodeId: string): string[] => {
  const at = node(run, nodeId);
  const leader = registry.leaders.get(run.leaderId);
  if (!at || !leader) return [];
  return rollRewardChoices(registry, subSeed(at.seed, 'restcard'), leader.element);
};

/** Take one of the offered cards for free. */
export const restTakeCard = (run: RunState, registry: Registry, cardId: string): RunState => {
  if (run.phase.t !== 'rest') return run;
  const at = node(run, run.phase.nodeId);
  if (!at || at.restUsed) return run;
  if (!restCardOffer(registry, run, at.id).includes(cardId)) return run;
  const next = structuredClone(run);
  next.deck.push({ uid: `u${next.nextUid++}`, cardId, enhancements: [] });
  next.map.nodes[at.id]!.restUsed = true;
  return next;
};

/**
 * Copy a card (Deck shaping): one rest service adds a copy of a card you own. The copy is
 * the plain card; with the True copy capstone it keeps every enhancement.
 */
export const restCopy = (run: RunState, uid: string): RunState => {
  if (run.phase.t !== 'rest') return run;
  const at = node(run, run.phase.nodeId);
  const owned = run.deck.find((c) => c.uid === uid);
  if (!at || at.restUsed || !owned) return run;
  const next = structuredClone(run);
  const keep = next.capstones.includes('trueCopy');
  next.deck.push({ uid: `u${next.nextUid++}`, cardId: owned.cardId, enhancements: keep ? structuredClone(owned.enhancements) : [] });
  next.map.nodes[at.id]!.restUsed = true;
  return next;
};

/**
 * Kindle: burn 2 owned cards for a bigger heal than plain Rest — paid in cards, not
 * coins, so it's a real deckbuilding trade rather than just a stronger heal. Requires
 * at least 3 cards owned so the deck can never be burned down to empty.
 */
export const restKindle = (run: RunState, uid1: string, uid2: string): RunState => {
  if (run.phase.t !== 'rest') return run;
  const at = node(run, run.phase.nodeId);
  // Full HP would waste the two cards for zero benefit — reject, same as restHeal.
  if (!at || at.restUsed || run.hp >= run.maxHp) return run;
  if (uid1 === uid2) return run;
  if (run.deck.length - ECON.KINDLE_BURN_COUNT < ECON.DECK_FLOOR) return run;
  if (!run.deck.some((c) => c.uid === uid1) || !run.deck.some((c) => c.uid === uid2)) return run;
  const next = structuredClone(run);
  next.deck = next.deck.filter((c) => c.uid !== uid1 && c.uid !== uid2);
  next.cardsCut += ECON.KINDLE_BURN_COUNT;
  next.hp = Math.min(next.maxHp, next.hp + mistHeal(next, kindleHealAmount(next.maxHp)));
  next.map.nodes[at.id]!.restUsed = true;
  return next;
};

// --- Copper Mech: the endgame challenge ----------------------------------------
// A persistent, repeatable damage race, enterable from the map at any time and the
// Adventure's win condition. Losing costs NOTHING but the attempt: the run returns to
// the map with its score updated and the map, deck, coins and HP all untouched. That is
// what makes "fightable at any time" real — you can probe it early to measure yourself,
// then come back once the deck is stronger.

/** Enter the Copper Mech fight. Only from the map, and never after the run is dead. */
export const startCopperMech = (run: RunState): RunState => {
  if (run.phase.t !== 'map') return run;
  const next = structuredClone(run);
  // The attempt counter varies the shuffle, so a retry is a fresh fight rather than a
  // replay of the same draw — while still being fully deterministic per attempt.
  next.copperAttempts += 1;
  next.phase = { t: 'copper', fightSeed: subSeed(run.seed, 'copper', next.copperAttempts) };
  return next;
};

/**
 * Settle a Copper Mech attempt. `damage` is how much was ground off its 413 HP; `killed`
 * means it fell, which wins the Adventure permanently.
 *
 * Clamped to `[0, COPPER_MECH_HP]` because the caller derives it from a live board and
 * overkill on the final blow shouldn't inflate the scoreboard past the maximum.
 */
export const resolveCopperMech = (run: RunState, damage: number, killed: boolean): RunState => {
  if (run.phase.t !== 'copper') return run;
  const next = structuredClone(run);
  const dealt = Number.isFinite(damage) ? Math.max(0, Math.min(COPPER_MECH_HP, Math.floor(damage))) : 0;
  const record = dealt > next.copperBest;
  if (record) next.copperBest = dealt;
  if (killed) next.adventureWon = true;
  // Each death at his table makes him stronger: he gains one more power.
  else next.copperPowers.push(...rollPowers(subSeed(run.seed, 'copperdeath', next.copperAttempts), 1, [...next.copperPowers, ...lockedOf(run, 'power')]));
  next.phase = { t: 'copperResult', damage: dealt, killed, record };
  return next;
};

/** Dismiss the Copper Mech scoreboard and return to the map. */
export const leaveCopperMech = (run: RunState): RunState => {
  if (run.phase.t !== 'copperResult') return run;
  return { ...structuredClone(run), phase: { t: 'map' } };
};

// --- Events --------------------------------------------------------------------

/** The event drawn at an event node (kept on the node; the seed pick is a fallback). */
export const eventAt = (run: RunState, nodeId: string) => {
  const at = node(run, nodeId);
  if (!at) return undefined;
  return (at.eventId ? eventById(at.eventId) : undefined) ?? eventForNode(at.seed, [...run.eventsSeen, ...lockedOf(run, 'event')]);
};

/** Is this choice open right now (coins, deck size, an enhanced card)? */
export const eventChoiceOpen = (run: RunState, choice: EventChoice): boolean => {
  if (choice.cost !== undefined && run.coins < choice.cost) return false;
  if (choice.requiresDeck !== undefined && run.deck.length < choice.requiresDeck) return false;
  if (choice.requiresEnhanced && !run.deck.some((c) => c.enhancements.length > 0)) return false;
  return true;
};

/**
 * Take choice `idx` on the event's current step. A choice with a second step opens it; any
 * other resolves: its effects (or its chance, rolled from the run seed) are applied, and the
 * result line is kept on the node until the player leaves. A fight or a shop moves the run
 * there instead.
 */
export const chooseEventOption = (run: RunState, registry: Registry, idx: number): RunState => {
  if (run.phase.t !== 'event') return run;
  const at = node(run, run.phase.nodeId);
  const event = eventAt(run, run.phase.nodeId);
  if (!at || !event || at.eventResult !== undefined) return run;
  const path = at.eventPath ?? [];
  const choice = eventStep(event, path).choices[idx];
  if (!choice || !eventChoiceOpen(run, choice)) return run;

  const next = structuredClone(run);
  const here = next.map.nodes[at.id]!;
  if (choice.cost) next.coins = Math.max(0, next.coins - choice.cost);
  here.eventPath = [...path, idx];
  if (choice.then) return next; // the second step

  let effects: EventEffect[] = choice.effects ?? [];
  let result = choice.result ?? '';
  if (choice.chance) {
    const c = choice.chance;
    const won = makeRoller(subSeed(run.seed, run.act, 'eventchance', at.id, here.eventPath.join('.'))).int(c.of) < c.win;
    effects = won ? c.onWin : c.onLose;
    result = won ? c.winText : c.loseText;
  }
  const roll = makeRoller(subSeed(run.seed, run.act, 'event', at.id));
  const leaderElement = registry.leaders.get(run.leaderId)?.element ?? 'fire';
  here.eventChoice = idx;
  for (const e of effects) {
    const moved = applyEventEffect(next, registry, at, e, roll, leaderElement);
    if (moved) return next; // a fight or a shop took over
  }
  here.eventResult = result;
  return next;
};

/** Units and Foundations in the deck (the cards a stat buff can land on). */
const buffable = (run: RunState, registry: Registry): OwnedCard[] =>
  run.deck.filter((c) => {
    const t = registry.cards.get(c.cardId)?.type;
    return t === 'unit' || t === 'foundation';
  });

/** Apply one event effect. Returns true when it moved the run to a fight or a shop. */
const applyEventEffect = (
  next: RunState,
  registry: Registry,
  at: MapNode,
  e: EventEffect,
  roll: ReturnType<typeof makeRoller>,
  leaderElement: Element,
): boolean => {
  const addCard = (cardId: string): void => {
    if (registry.cards.has(cardId)) next.deck.push({ uid: `u${next.nextUid++}`, cardId, enhancements: [] });
  };
  switch (e.kind) {
    case 'coins':
      next.coins = Math.max(0, next.coins + e.amount);
      return false;
    case 'hp':
      next.hp = Math.max(1, Math.min(next.maxHp, next.hp + e.amount));
      return false;
    case 'maxHp':
      next.maxHp = Math.max(1, next.maxHp + e.amount);
      next.hp = Math.max(1, Math.min(next.maxHp, next.hp + Math.max(0, e.amount)));
      return false;
    case 'relic': {
      const [relicId] = rollRelicChoices(subSeed(next.seed, next.act, 'eventrelic', at.id), e.bands, next.relics, 1);
      if (relicId) grantRelic(next, relicId);
      return false;
    }
    case 'card':
      addCard(rollRewardCard(registry, subSeed(at.seed, next.deck.length), leaderElement));
      return false;
    case 'deadWeight':
      for (let i = 0; i < e.count; i++) addCard('dead-weight');
      return false;
    case 'burnForBuff': {
      if (next.deck.length < e.burn + 1) return false;
      const order = roll.shuffle(next.deck.map((c) => c.uid));
      const burned = new Set(order.slice(0, e.burn));
      next.deck = next.deck.filter((c) => !burned.has(c.uid));
      const target = roll.shuffle(buffable(next, registry))[0];
      if (target) {
        next.deck = next.deck.map((c) => (c.uid === target.uid ? applyEnhance(c, { enhancement: { kind: 'stat', attack: e.attack, hp: e.hp }, price: 0, label: `+${e.attack}/+${e.hp}` }) : c));
      }
      return false;
    }
    case 'enhanceRandom': {
      const target = roll.shuffle(buffable(next, registry))[0];
      if (target) next.deck = next.deck.map((c) => (c.uid === target.uid ? applyEnhance(c, { enhancement: { kind: 'stat', attack: e.attack, hp: e.hp }, price: 0, label: `+${e.attack}/+${e.hp}` }) : c));
      return false;
    }
    case 'toughRandom': {
      const target = roll.shuffle(buffable(next, registry))[0];
      if (target) next.deck = next.deck.map((c) => (c.uid === target.uid ? applyEnhance(c, { enhancement: { kind: 'keyword', keywords: { tough: 1 } }, price: 0, label: 'Tough 1' }) : c));
      return false;
    }
    case 'duplicateRandom': {
      const card = roll.shuffle(next.deck)[0];
      if (card) next.deck.push({ ...structuredClone(card), uid: `u${next.nextUid++}` });
      return false;
    }
    case 'tradeForCards': {
      if (next.deck.length < 2) return false;
      const gone = roll.shuffle(next.deck)[0]!;
      next.deck = next.deck.filter((c) => c.uid !== gone.uid);
      for (let i = 0; i < e.count; i++) addCard(e.cardId);
      return false;
    }
    case 'copyExtremes': {
      const cost = (c: OwnedCard): number => {
        const def = registry.cards.get(c.cardId);
        return def ? def.cost.energy + (def.cost.pips ?? 0) : 0;
      };
      const units = next.deck.filter((c) => registry.cards.get(c.cardId)?.type === 'unit');
      const best = [...units].sort((a, b) => cost(b) - cost(a))[0];
      const worst = [...next.deck].sort((a, b) => cost(a) - cost(b))[0];
      if (best) next.deck.push({ ...structuredClone(best), uid: `u${next.nextUid++}` });
      if (worst) next.deck.push({ ...structuredClone(worst), uid: `u${next.nextUid++}` });
      return false;
    }
    case 'sellMostEnhanced': {
      const most = [...next.deck].sort((a, b) => b.enhancements.length - a.enhancements.length)[0];
      if (most && most.enhancements.length > 0) next.deck = next.deck.filter((c) => c.uid !== most.uid);
      return false;
    }
    case 'power': {
      if (next.powers.length >= MAX_POWERS) return false;
      const own = registry.leaders.get(next.leaderId)?.bank.ability;
      next.powers.push(...rollPowers(subSeed(next.seed, next.act, 'eventpower', at.id), 1, [...(own ? [own] : []), ...next.powers, ...lockedOf(next, 'power')]));
      return false;
    }
    case 'infectOne': {
      const open = Object.values(next.map.nodes).filter((n) => n.kind === 'combat' && !n.visited && !n.infection);
      const target = roll.shuffle(open)[0];
      if (target) next.map.nodes[target.id]!.infection = rollPowers(subSeed(next.seed, next.act, 'eventichor', target.id), 1, lockedOf(next, 'power'));
      return false;
    }
    case 'flag':
      if (!next.flags.includes(e.flag)) next.flags.push(e.flag);
      return false;
    case 'combat': {
      const here = next.map.nodes[at.id]!;
      if (e.twistId) here.twistId = e.twistId;
      if (e.copyId) here.copyId = e.copyId;
      if (e.asTrial) here.eventFight = 'trial';
      next.phase = { t: 'combat', nodeId: at.id, fightSeed: subSeed(next.seed, next.act, 'fight', at.id) };
      return true;
    }
    case 'shop':
      next.phase = { t: 'store', nodeId: at.id };
      return true;
  }
};
