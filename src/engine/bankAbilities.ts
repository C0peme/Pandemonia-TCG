/**
 * The leaders' bank rules, as DATA for the UI and the engine's predicates.
 *
 * Every leader banks into one pool (see energy.ts and bank.ts). A leader's bank has a
 * capacity (on the leader) and one or two of three features, never all three:
 *  - stored: an effect that fires as Manna goes in, or a way the board adds Manna for free;
 *  - held:   an effect that works while the bank stays at or above a level below capacity;
 *  - full:   a lasting effect while the bank stays full, OR a burst: the bank spends part of
 *            itself on its own and fires an effect.
 *
 * The behaviour itself is hand-coded in bank.ts, keyed by these ids. This module has no
 * engine imports, so energy.ts can read `bankPaysAll` without an import cycle.
 */
import type { PlayerState } from '@engine/types';

export interface BankRule {
  name: string;
  text: string;
}

export interface BankBurst extends BankRule {
  /** Manna the burst spends; 'all' empties the bank. */
  spend: number | 'all';
  /** At most once a turn (Orsyric's Overload). */
  oncePerTurn?: boolean;
}

export interface BankAbility {
  id: string;
  stored?: BankRule;
  held?: BankRule & { levels?: number[] };
  /** A lasting rule while the bank is full (never alongside a burst). */
  full?: BankRule;
  burst?: BankBurst;
  /** The bank pays full costs, not just pips (Corpselock). */
  paysAll?: boolean;
  /** Start with Save the bank on (held-level leaders). */
  saveByDefault?: boolean;
}

export const BANK_ABILITIES: Readonly<Record<string, BankAbility>> = {
  psychicWhip: {
    id: 'psychicWhip',
    stored: { name: 'Psychic Whip', text: "Each time one of Orsyric's units deals damage to the enemy leader, store 1." },
    burst: {
      name: 'Overload',
      spend: 2,
      oncePerTurn: true,
      text: 'When full: spends 2. Orsyric takes 2 damage and deals 1 damage to every enemy unit and the enemy leader. At most once a turn.',
    },
  },
  bankedHeat: {
    id: 'bankedHeat',
    stored: { name: 'Banked Heat', text: 'At the end of your turn, store 1 for each enemy unit with Burn or Poison.' },
    burst: { name: 'Flame Seed', spend: 4, text: 'When full: spends 4. Burn 3 on every enemy unit.' },
  },
  adoration: {
    id: 'adoration',
    stored: { name: 'Adoration', text: 'Store 1 each time an enemy unit falls Asleep or is Frozen.' },
    burst: {
      name: 'Mask Flip',
      spend: 'all',
      text: "When full: spends all 4. An enemy unit you choose falls Asleep. This Sleep doesn't store Manna.",
    },
  },
  perfectionist: {
    id: 'perfectionist',
    burst: { name: 'Perfectionist', spend: 'all', text: 'When full: spends all 3. The next unit or Foundation Aleph plays has its stats doubled.' },
  },
  watchfulEye: {
    id: 'watchfulEye',
    stored: { name: 'Watchful Eye', text: 'At the start of your turn, store 1 for each Foundation you have in play.' },
    burst: { name: 'Price of Sight', spend: 3, text: 'When full: spends 3. Draw 2.' },
  },
  houseEdge: {
    id: 'houseEdge',
    saveByDefault: true,
    held: {
      name: 'House Edge',
      text: 'The leader-unit has +1 attack for every 2 in the bank. With no leader-unit, your strongest unit has +1 attack for every 3 instead.',
    },
    burst: {
      name: 'Sleight of Hand',
      spend: 'all',
      text: 'When full: spends all 5. The leader-unit (or that strongest unit) keeps its current stats for good and moves to another lane.',
    },
  },
  spreadingCancer: {
    id: 'spreadingCancer',
    paysAll: true,
    stored: { name: 'Spreading Cancer', text: 'At the start of your turn, the bank gains 1 for every 2 already stored. This bank pays full costs, not just pips, and stores all leftover Manna (other banks store at most 2 a turn).' },
  },
  hydraFeeds: {
    id: 'hydraFeeds',
    stored: { name: 'The Hydra feeds', text: 'Every 3 Manna stored makes the opponent forget 1 card.' },
    burst: {
      name: 'Ritual Day',
      spend: 'all',
      text: 'When full: spends all 6. An enemy unit you choose goes back to their hand (Expel), where a full hand forgets it.',
    },
  },
  grindstone: {
    id: 'grindstone',
    saveByDefault: true,
    held: {
      name: 'Grindstone',
      levels: [3, 5],
      text: "At 3, Cleath's units have +1 health, and 1 more at 5. Units with Taunt or Tough get 2 at each step instead.",
    },
    full: { name: 'Repair and Sharpen', text: "While the bank is full, at the end of your turn Cleath's most damaged unit gets Shield 1 and +1 attack." },
  },
  techtacles: {
    id: 'techtacles',
    stored: { name: 'Spare Parts', text: "Each time one of Autopus's units dies, store 1." },
    burst: { name: 'Techtacles', spend: 'all', text: 'When full: spends all 6. Summon two Techtacles.' },
  },
  bounty: {
    id: 'bounty',
    stored: { name: 'Bounty', text: 'Store 1 each time Spike damages an enemy unit or a Poisoned enemy unit dies.' },
    burst: { name: 'Exploit', spend: 3, text: 'When full: spends 3. Every enemy unit gets -1/-1.' },
  },
  gather: {
    id: 'gather',
    saveByDefault: true,
    stored: { name: 'Gather', text: "Each time one of Noctua's units kills an enemy unit, store 1." },
    held: {
      name: "Artificer's Echo",
      levels: [1],
      text: "At 1 or more: each time one of Noctua's units gains attack or health, it gains +1/+1 more (this extra doesn't trigger the Echo again).",
    },
  },
  shellStep: {
    id: 'shellStep',
    stored: { name: 'Shell Step', text: 'For every 6 stored, move an enemy unit you choose to another lane, Water included, at most once a turn.' },
    burst: { name: 'Every Engraving', spend: 'all', text: 'When full: spends all 5. Every drowning enemy unit takes 2 damage.' },
  },
  faithful: {
    id: 'faithful',
    stored: {
      name: 'The faithful gather',
      text: 'At the start of her turn, store 1 for every 2 of her units in play. A Foundation standing alone counts.',
    },
    burst: {
      name: 'Judgement of Salt',
      spend: 'all',
      text: 'When full: spends all 6. Every enemy unit and the enemy leader take 1 damage for each of her units in play, at most 3.',
    },
  },
  stress: {
    id: 'stress',
    stored: {
      name: 'Stress',
      text: 'Each time one of their units with Brittle or Kamikaze dies, or one of their units is Sacrificed, store 1.',
    },
    burst: { name: 'Desperate Melody', spend: 4, text: 'When full: spends 4. Each of their units gets +1/+1, then a Hard Worker joins them.' },
  },
  /** Copper Mech, Adventure's house leader. */
  copperHoard: {
    id: 'copperHoard',
    stored: { name: 'House Take', text: 'Store 1 each time any unit dies, his own included.' },
  },
};

export const bankAbilityOf = (p: Pick<PlayerState, 'bankAbility'>): BankAbility | undefined =>
  p.bankAbility ? BANK_ABILITIES[p.bankAbility] : undefined;

/** "Bank 5 · Banked Heat / Flame Seed": a one-line summary of a leader's bank for pickers. */
export const bankSummary = (bank: { capacity: number; ability?: string }): string => {
  const ab = bank.ability ? BANK_ABILITIES[bank.ability] : undefined;
  const names = ab ? [ab.stored, ab.held, ab.full, ab.burst].filter(Boolean).map((r) => r!.name) : [];
  return `Bank ${bank.capacity}${names.length ? ` · ${names.join(' / ')}` : ''}`;
};

/** The full rules text of a leader's bank, one rule per entry. */
export const bankRuleLines = (bank: { ability?: string }): string[] => {
  const ab = bank.ability ? BANK_ABILITIES[bank.ability] : undefined;
  return ab ? [ab.stored, ab.held, ab.full, ab.burst].filter(Boolean).map((r) => `${r!.name}: ${r!.text}`) : [];
};

/** Corpselock: the bank pays full costs, not just pips. */
export const bankPaysAll = (p: Pick<PlayerState, 'bankAbility'>): boolean => Boolean(bankAbilityOf(p)?.paysAll);

/** Manna a burst spends from a full bank of `cap`. */
export const burstSpend = (burst: BankBurst, cap: number): number => (burst.spend === 'all' ? cap : burst.spend);
