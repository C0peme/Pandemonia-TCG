/**
 * The Deep Mist: rules that make the forest worse as a run goes deeper.
 *
 * From act 4 each act adds one rule, and the rules stack. The order comes from the run's
 * seed, so the same seed meets the same rules; after all eight the list starts again and
 * each rule stacks a second time. A Deep Mist level (difficulty) turns that many rules on
 * from act 1, and the rest still arrive one an act from act 4.
 */
import { makeRoller, subSeed } from '@adventure/seed';

export type MistRuleId =
  | 'thickFog'
  | 'blackTide'
  | 'hungryRoots'
  | 'leanStores'
  | 'wolvesHour'
  | 'heavyAir'
  | 'copiedTwice'
  | 'copperReach';

export interface MistRule {
  id: MistRuleId;
  name: string;
  text: string;
}

export const MIST_RULES: readonly MistRule[] = [
  { id: 'thickFog', name: 'Thick fog', text: 'One more infected fight each act.' },
  { id: 'blackTide', name: 'Black tide', text: 'Infected enemies carry one more power.' },
  { id: 'hungryRoots', name: 'Hungry roots', text: 'Rests heal a tenth less.' },
  { id: 'leanStores', name: 'Lean stores', text: 'Stores have one slot fewer.' },
  { id: 'wolvesHour', name: "Wolves' hour", text: 'One more elite each act.' },
  { id: 'heavyAir', name: 'Heavy air', text: 'Enemy leaders start with 4 more health.' },
  { id: 'copiedTwice', name: 'Copied twice', text: "Each forest copy's rule fires twice." },
  { id: 'copperReach', name: "Copper Mech's reach", text: 'He gains one more power each act.' },
];

/** The highest Deep Mist level a run can start at. */
export const MAX_MIST_LEVEL = 10;
/** The first act that adds a rule by itself. */
export const MIST_FROM_ACT = 4;

export const mistRuleById = (id: string): MistRule | undefined => MIST_RULES.find((r) => r.id === id);

/** This run's order of rules, fixed by its seed. */
export const mistOrder = (seed: number): MistRuleId[] =>
  makeRoller(subSeed(seed, 'mist')).shuffle(MIST_RULES.map((r) => r.id));

/** How many rules are in force in `act` at Deep Mist `level`. */
export const mistCount = (act: number, level: number): number =>
  Math.max(0, level) + Math.max(0, act - MIST_FROM_ACT + 1);

/** The rules in force in `act`, in the order they arrived (a rule can appear twice). */
export const mistRules = (seed: number, act: number, level = 0): MistRuleId[] => {
  const order = mistOrder(seed);
  return Array.from({ length: mistCount(act, level) }, (_, i) => order[i % order.length]!);
};

/** How many times `id` is stacked in `act`. */
export const mistStacks = (seed: number, act: number, level: number, id: MistRuleId): number =>
  mistRules(seed, act, level).filter((r) => r === id).length;

/** The rule the next act will add, if it adds one (shown on the boss reward). */
export const nextMistRule = (seed: number, act: number, level = 0): MistRuleId | undefined => {
  const now = mistCount(act, level);
  const then = mistCount(act + 1, level);
  return then > now ? mistOrder(seed)[now % MIST_RULES.length] : undefined;
};

/** How many times a rule is stacked in a run's current act. */
export const mist = (run: { seed: number; act: number; mistLevel: number }, id: MistRuleId): number =>
  mistStacks(run.seed, run.act, run.mistLevel, id);
