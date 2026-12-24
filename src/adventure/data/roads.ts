/**
 * Roads to a god run: the ways a run can grow far past its parts. Each road has pieces
 * that read your other pieces, and one rare capstone. Every card, power, relic and
 * enhancement shows its road, so a player can steer a run toward one.
 *
 * Data only; roads.ts holds the logic.
 */
import type { Card } from '@cards/schema';
import type { Relic } from '@adventure/data/relics';

export type RoadId = 'bank' | 'duo' | 'set' | 'growth' | 'shaping' | 'retrigger' | 'rulebreaker' | 'ichor' | 'onecard';

export interface Capstone {
  id: string;
  road: RoadId;
  name: string;
  text: string;
}

export interface Road {
  id: RoadId;
  name: string;
  icon: string;
  /** How a run starts on it, in a line. */
  start: string;
  /** The road level a run needs before its capstone is offered. */
  capstoneAt: number;
}

export const ROADS: readonly Road[] = [
  { id: 'bank', name: 'Bank engine', icon: '⛁', start: "Copper Mech's powers and bigger banks.", capstoneAt: 3 },
  { id: 'duo', name: 'Duo powers', icon: '⚭', start: 'Powers taken from two different leaders.', capstoneAt: 2 },
  { id: 'set', name: 'Set depth', icon: '❖', start: 'Many cards of one element.', capstoneAt: 24 },
  { id: 'growth', name: 'Growth', icon: '❦', start: 'Units that grow each turn.', capstoneAt: 4 },
  { id: 'shaping', name: 'Deck shaping', icon: '✂', start: 'Cutting cards and copying the best one.', capstoneAt: 4 },
  { id: 'retrigger', name: 'Retriggers', icon: '↻', start: 'Kamikaze and on-play effects.', capstoneAt: 6 },
  { id: 'rulebreaker', name: 'Rule-breakers', icon: '✷', start: 'Only as capstones, from bosses.', capstoneAt: 0 },
  { id: 'ichor', name: 'Black Ichor', icon: '⬣', start: 'Choosing infected fights on purpose.', capstoneAt: 0 },
  { id: 'onecard', name: 'One card', icon: '✧', start: 'Enhancing one card again and again.', capstoneAt: 3 },
];

export const roadById = (id: string): Road | undefined => ROADS.find((r) => r.id === id);

export const CAPSTONES: readonly Capstone[] = [
  { id: 'overflow', road: 'bank', name: 'Overflow', text: 'Manna stored past capacity stays, up to twice it, so a full bank can burst twice in one turn.' },
  { id: 'duo', road: 'duo', name: 'Duo power', text: 'Each time one of your powers stores Manna, it stores 1 more.' },
  { id: 'setDepth', road: 'set', name: 'Home set', text: 'While 24 or more of your cards share an element, your units of that element have +1/+1.' },
  { id: 'growthDouble', road: 'growth', name: 'Deep roots', text: 'Every Growth gain is doubled.' },
  { id: 'trueCopy', road: 'shaping', name: 'True copy', text: 'A card you copy at a rest keeps every enhancement of the card it copies.' },
  { id: 'retrigger', road: 'retrigger', name: 'Echoes', text: 'Every Kamikaze and on-play effect fires twice.' },
  { id: 'manaTide', road: 'rulebreaker', name: 'Mana tide', text: '+1 Manna is stored at the start of each of your turns.' },
  { id: 'halfBurst', road: 'rulebreaker', name: 'Kept half', text: 'Each burst keeps half of what it spends in the bank.' },
  { id: 'boundless', road: 'onecard', name: 'Boundless', text: 'Your most enhanced card can take enhancements past the usual limit of 3.' },
];

export const capstoneById = (id: string): Capstone | undefined => CAPSTONES.find((c) => c.id === id);

/** The usual limit of enhancements on one card (the One card capstone lifts it for one card). */
export const MAX_ENHANCEMENTS = 3;

/**
 * A card's road. Growth and effect cards lead to their roads; every other card feeds Set
 * depth through its element (cards carry no home set in the data, so the element stands
 * in for it).
 */
export const roadOfCard = (card: Card): RoadId => {
  const kw = (card as { keywords?: Record<string, unknown> }).keywords ?? {};
  if (kw.growth) return 'growth';
  if (kw.kamikaze || ((card as { onPlay?: unknown[] }).onPlay?.length ?? 0) > 0) return 'retrigger';
  return 'set';
};

/** Every one of Copper Mech's powers is a bank piece; two from different leaders also make a duo. */
export const POWER_ROAD: RoadId = 'bank';

/** Enhancements build the One card road. */
export const ENHANCEMENT_ROAD: RoadId = 'onecard';

/** A relic's road, if it is a road piece. Flat relics have none. */
export const roadOfRelic = (relic: Relic): RoadId | undefined =>
  relic.road ?? (relic.mods.elementCapDelta || relic.mods.startBank ? 'bank' : undefined);
