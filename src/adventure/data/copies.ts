/**
 * Forest copies: the enemies of a normal Adventure fight.
 *
 * The Wandering Forest swallows places and people and copies them, always a little wrong.
 * A normal fight is one of those copies instead of a trimmed leader deck: a deck built from
 * one home set's cards, and one rule written on its place card and fight banner. Leader
 * copies stay for elites, trials and bosses.
 *
 * The rule is enemy-only and fully stated. It is applied by rewriting the copy's own card
 * defs (`copyCards`), so it can't leak to the player even when both decks share a card.
 * Deck size and health follow today's rules for normal fights (encounters.ts).
 */
import type { Card, Deck, Effect, EffectGrantKeywords, Leader } from '@cards/schema';
import type { Registry } from '@cards/registry';
import type { MapNode } from '@adventure/schema';
import { makeRoller, subSeed } from '@adventure/seed';

export type CopyRule =
  /** Grant keywords to every unit (never overwriting one the card already has). */
  | { kind: 'keywords'; keywords: EffectGrantKeywords }
  /** Give every unit without a Kamikaze this one. */
  | { kind: 'kamikaze'; effect: Effect }
  /** Append an effect to every unit's onPlay. */
  | { kind: 'onPlay'; effect: Effect }
  /** Units cost this much less (never below 0). */
  | { kind: 'cheaper'; energy: number };

export interface ForestCopy {
  id: string;
  name: string;
  /** The act from which it can appear (acts after it keep it in the pool). */
  act: 1 | 2 | 3;
  /** The home set it was copied from (flavour and the direction page's table). */
  homeSet: string;
  /** What it is, in a line. */
  blurb: string;
  /** Its rule, in a line, as the place card shows it. */
  ruleText: string;
  rule: CopyRule;
  /** Ten card ids, three copies each (30 cards), trimmed like any normal fight. */
  cards: string[];
  /** The card it gets at half health (an existing signature, as a copy of its owner's). */
  signatureCardId: string;
  /** Pays this many times the usual coins (Mimic Chests). */
  coinMultiplier?: number;
}

export const FOREST_COPIES: ForestCopy[] = [
  {
    id: 'copied-miners', name: 'Copied Miners', act: 1, homeSet: 'Shunstone',
    blurb: "The forest copied Shunstone's miners, lit charges and all.",
    ruleText: 'Each of its units that dies hits your leader for 1.',
    rule: { kind: 'kamikaze', effect: { kind: 'damage', amount: 1, target: 'leader' } },
    cards: ['magma-brute', 'ashen-bomber', 'quarry-hand', 'coal-runner', 'hard-worker', 'gravel-hound', 'powder-monkey', 'pebble-pup', 'tremor', 'granite-ox'],
    signatureCardId: 'sig-last-shift',
  },
  {
    id: 'mossmouse-swarm', name: 'Mossmouse Swarm', act: 1, homeSet: 'The Wandering Forest',
    blurb: 'Mice of the forest floor, more of them every time you look.',
    ruleText: 'Its units cost 1 less, so it plays more of them.',
    rule: { kind: 'cheaper', energy: 1 },
    cards: ['field-mouse', 'stray-cur', 'briar-colt', 'pebble-pup', 'spore-bat', 'hive-spawn', 'river-minnow', 'ember-pup', 'mush-room', 'oak-sentry'],
    signatureCardId: 'sig-swarm-call',
  },
  {
    id: 'copied-wolves', name: 'Copied Wolves', act: 1, homeSet: 'The Wandering Forest',
    blurb: 'Fast and fragile, and they never wait.',
    ruleText: 'Its units have Battle Ready and Brittle: each strikes at once, then is spent.',
    rule: { kind: 'keywords', keywords: { battleReady: true, brittle: true } },
    cards: ['blaze-hound', 'coal-runner', 'reef-raptor', 'stray-cur', 'swift-falcon', 'mercenary', 'briar-colt', 'gravel-hound', 'flicker-moth', 'current-rider'],
    signatureCardId: 'sig-final-charge',
  },
  {
    id: 'bramble-sentinels', name: 'Bramble Sentinels', act: 1, homeSet: 'Clintonia',
    blurb: 'Slow, tough walls of thorn and stone.',
    ruleText: 'Its units have Taunt and Spike 1.',
    rule: { kind: 'keywords', keywords: { taunt: true, spike: 1 } },
    cards: ['mud-crab', 'barbed-sentinel', 'spike-wall', 'trench-turtle', 'thornmail-beetle', 'gravel-hound', 'quarry-hand', 'granite-ox', 'pebble-pup', 'salt-golem'],
    signatureCardId: 'sig-living-mountain',
  },
  {
    id: 'lantern-moths', name: 'Lantern Moths', act: 2, homeSet: 'The Wandering Forest',
    blurb: 'Drawn to the light that keeps the ground from being copied.',
    ruleText: 'Its units are Airborne and come back once at 1 health.',
    rule: { kind: 'keywords', keywords: { airborne: true, zombified: true } },
    cards: ['flicker-moth', 'fearie', 'spore-bat', 'swift-falcon', 'craftbee', 'crag-hawk', 'comet-rider', 'reef-darter', 'briar-colt', 'current-rider'],
    signatureCardId: 'sig-ascension',
  },
  {
    id: 'evernight-street', name: 'A street from Evernight', act: 2, homeSet: 'Evernight',
    blurb: 'A cluster of lamps where it should be day, and knives in every doorway.',
    ruleText: 'Its units have Sniper: they strike from any lane.',
    rule: { kind: 'keywords', keywords: { sniper: true } },
    cards: ['plague-rat', 'ember-tick', 'venom-sniper', 'dream-eater', 'reef-darter', 'current-rider', 'tide-stalker', 'mercenary', 'strangleroot', 'stray-cur'],
    signatureCardId: 'sig-thornburst',
  },
  {
    id: 'cold-steam-works', name: 'A cold steam works', act: 2, homeSet: 'Ruinearia',
    blurb: "A plume of cold steam, and a furnace that still burns.",
    ruleText: 'Each unit it plays burns your units in its lane for 1.',
    rule: { kind: 'onPlay', effect: { kind: 'applyStatus', status: 'burn', amount: 1, target: 'lane-enemy' } },
    cards: ['ash-cloud', 'ember-tick', 'cinder-witch', 'pumpkindle', 'firebolt', 'ember-pup', 'blaze-hound', 'coal-runner', 'pyroclasm', 'inferno-ox'],
    signatureCardId: 'sig-pyre-bloom',
  },
  {
    id: 'down-under-dream', name: 'A dream from the Down Under', act: 2, homeSet: 'The Down Under',
    blurb: 'A copied dream that tries to pull you into it.',
    ruleText: 'Each unit it plays puts your units in its lane to Sleep.',
    rule: { kind: 'onPlay', effect: { kind: 'applyStatus', status: 'sleep', amount: 1, target: 'lane-enemy' } },
    cards: ['sleep-walker', 'hypnotic-patterns', 'lull', 'dream-eater', 'mind-leech', 'lullaby-spirit', 'river-minnow', 'reef-darter', 'current-rider', 'frost-imp'],
    signatureCardId: 'sig-deep-freeze',
  },
  {
    id: 'mimic-chests', name: 'Mimic Chests', act: 3, homeSet: 'The Wandering Forest',
    blurb: 'Any chest might be one.',
    ruleText: 'Its units have Lethal. Pays double coins.',
    rule: { kind: 'keywords', keywords: { lethal: true } },
    cards: ['reef-darter', 'current-rider', 'oak-sentry', 'razor-charger', 'split-arrow', 'twin-blade', 'mercenary', 'granite-ox', 'mandrake', 'gravel-hound'],
    signatureCardId: 'sig-equalize',
    coinMultiplier: 2,
  },
  {
    id: 'copied-grove', name: 'The Copied Grove', act: 3, homeSet: 'Heartrot',
    blurb: 'A whole clearing, copied and walking.',
    ruleText: 'Its units have Growth +1/+0.',
    rule: { kind: 'keywords', keywords: { growth: { attack: 1, hp: 0 } } },
    cards: ['bloom-elk', 'chrysalis-grub', 'briar-colt', 'oak-sentry', 'surge-sprite', 'strangleroot', 'war-beast', 'emerald-drake', 'mush-room', 'field-mouse'],
    signatureCardId: 'sig-overflow',
  },
  {
    id: 'clank-factory', name: 'A clank factory', act: 3, homeSet: 'Reshetec',
    blurb: 'The bang of a press, and machines that break into more machines.',
    ruleText: 'Every unit of its that breaks leaves a Mechanical Failure.',
    rule: { kind: 'kamikaze', effect: { kind: 'summon', cardId: 'critter-token' } },
    cards: ['iron-mantis', 'hive-spawn', 'craftbee', 'mandrake', 'gravel-hound', 'granite-ox', 'mercenary', 'reef-darter', 'brood-warlord', 'oak-sentry'],
    signatureCardId: 'sig-swarm-call',
  },
  {
    id: 'salt-church', name: 'A church of salt', act: 3, homeSet: 'Clintonia',
    blurb: 'Something white as salt, and faithful who never break ranks.',
    ruleText: 'Its units have Tough 1.',
    rule: { kind: 'keywords', keywords: { tough: 1 } },
    cards: ['salt-golem', 'aegis-ancient', 'galatian-spirit', 'runestone-keeper', 'salt-pillar', 'call-the-faithful', 'barbed-sentinel', 'granite-ox', 'quarry-hand', 'mud-crab'],
    signatureCardId: 'sig-muster',
  },
];

const byId = new Map(FOREST_COPIES.map((c) => [c.id, c]));
export const copyById = (id: string): ForestCopy | undefined => byId.get(id);

/** The copies that can appear in `act` (each act keeps the ones before it). */
export const copiesForAct = (act: number): ForestCopy[] => FOREST_COPIES.filter((c) => c.act <= Math.min(act, 3));

/** Synthetic leader id a copy fights as (cloned to the enemy seat by buildRunRegistry). */
export const copyLeaderId = (copy: ForestCopy): string => `adv:copy:${copy.id}`;

/** Its derived card id: the copy's own version of a base card, carrying its rule. */
export const copyCardId = (copy: ForestCopy, cardId: string): string => `copy:${copy.id}:${cardId}`;

/** The copy's 30-card list as a Deck, on BASE ids (trim first, then `copyDeckIds`). */
export const copyDeck = (copy: ForestCopy): Deck => ({
  name: copy.name,
  leaderId: copyLeaderId(copy),
  cards: copy.cards.map((cardId) => ({ cardId, count: 3 })),
});

/** Re-key a (trimmed) deck onto the copy's derived ids. */
export const copyDeckIds = (copy: ForestCopy, deck: Deck): Deck => ({
  ...deck,
  cards: deck.cards.map((c) => ({ ...c, cardId: copyCardId(copy, c.cardId) })),
});

/** The copy's leader: no bank ability, the usual capacity, a borrowed signature. */
export const copyLeader = (copy: ForestCopy): Leader => ({
  id: copyLeaderId(copy),
  name: copy.name,
  element: 'nature',
  hp: 30,
  bank: { capacity: 5 },
  signatureCardId: copy.signatureCardId,
});

/** +n/+n on a unit. */
const bump = (card: Card, n: number): Card => (card.type === 'unit' ? { ...card, attack: card.attack + n, hp: card.hp + n } : card);

/**
 * The rule as it fires `times` times (Copied twice, from the Deep Mist). Numbers multiply:
 * Spike 2, Tough 2, Growth +2/+2, cost 2 less, a Kamikaze or on-play effect twice. A rule
 * with no number to double, such as Sniper, gives the copy's units +1/+1 for each extra time.
 */
const repeatRule = (card: Card, rule: CopyRule, times: number): Card => {
  if (times <= 1 || card.type !== 'unit') return applyRule(card, rule);
  const extra = times - 1;
  switch (rule.kind) {
    case 'keywords': {
      let doubled = false;
      const kw: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rule.keywords)) {
        if (typeof v === 'number') { kw[k] = v * times; doubled = true; }
        else if (v && typeof v === 'object' && 'attack' in v) { const g = v as { attack: number; hp: number }; kw[k] = { attack: g.attack * times, hp: g.hp * times }; doubled = true; }
        else kw[k] = v;
      }
      const out = applyRule(card, { kind: 'keywords', keywords: kw as typeof rule.keywords });
      return doubled ? out : bump(out, extra);
    }
    case 'cheaper':
      return applyRule(card, { kind: 'cheaper', energy: rule.energy * times });
    case 'onPlay':
      return { ...card, onPlay: [...(card.onPlay ?? []), ...Array.from({ length: times }, () => rule.effect)] };
    case 'kamikaze': {
      const e = rule.effect as { amount?: number };
      if (typeof e.amount === 'number') return applyRule(card, { kind: 'kamikaze', effect: { ...rule.effect, amount: e.amount * times } as typeof rule.effect });
      return bump(applyRule(card, rule), extra);
    }
  }
};

/** Apply the copy's rule to one card (units only; spells keep their own text). */
const applyRule = (card: Card, rule: CopyRule): Card => {
  if (card.type !== 'unit') return card;
  switch (rule.kind) {
    case 'keywords': {
      const kw = { ...card.keywords } as Record<string, unknown>;
      for (const [k, v] of Object.entries(rule.keywords)) if (kw[k] === undefined) kw[k] = v;
      return { ...card, keywords: kw as typeof card.keywords };
    }
    case 'kamikaze':
      return card.keywords.kamikaze ? card : { ...card, keywords: { ...card.keywords, kamikaze: rule.effect } };
    case 'onPlay':
      return { ...card, onPlay: [...(card.onPlay ?? []), rule.effect] };
    case 'cheaper':
      return { ...card, cost: { ...card.cost, energy: Math.max(0, card.cost.energy - rule.energy) } };
  }
};

/** The copy's derived card defs, one per base card in its list. */
export const copyCards = (base: Registry, copy: ForestCopy, times = 1): Card[] =>
  copy.cards
    .map((cardId) => base.cards.get(cardId))
    .filter((c): c is Card => c !== undefined)
    .map((c) => ({ ...repeatRule(structuredClone(c), copy.rule, times), id: copyCardId(copy, c.id) }));

/** The copy a normal fight at `node` faces (plain combat nodes only), fixed by its seed. */
export const copyForNode = (
  node: Pick<MapNode, 'kind' | 'seed' | 'copyId'>,
  act: number,
  locked: readonly string[] = [],
): ForestCopy | undefined => {
  // An event can name the copy it sends you to fight (the big top's Mimic, the factory).
  if (node.copyId) return copyById(node.copyId);
  if (node.kind !== 'combat') return undefined;
  // Copies not yet in the pool stay out, unless that would leave none.
  const open = copiesForAct(act).filter((c) => !locked.includes(c.id));
  const pool = open.length ? open : copiesForAct(act);
  return pool[makeRoller(subSeed(node.seed, 'copy')).int(pool.length)];
};

/** The copy whose synthetic leader id this is, if any. */
export const copyForLeaderId = (leaderId: string): ForestCopy | undefined =>
  leaderId.startsWith('adv:copy:') ? copyById(leaderId.slice('adv:copy:'.length)) : undefined;
