/**
 * Copper Mech's powers: deals sold at his shop, and what rogue Black Ichor puts on enemies.
 *
 * A power is one more bank feature for the leader who holds it: another leader's "when
 * stored" rule, borrowed (`PlayerState.bankPowers`, applied in engine/bank.ts). Bursts and
 * held levels are never borrowed, so a power only changes how the bank fills.
 *
 * Every power is a deal. The leader who holds one is bound to Copper Mech: lose a fight
 * while holding a power and he takes the newest back as his own, in place of the run
 * (run.ts `resolveCombat`). He also gains one at the start of each act and each time you
 * die at his table, so every act and every loss makes the next attempt harder.
 */
import { BANK_ABILITIES } from '@engine/bankAbilities';
import { makeRoller } from '@adventure/seed';

export interface Power {
  /** The BANK_ABILITIES id whose stored rule this power borrows. */
  id: string;
  name: string;
  text: string;
  /** Where the Dragon Head bites, for the Mark it leaves (flavour). */
  bite: string;
}

/** Most powers a leader can hold at once (the one place the one-or-two-features rule bends). */
export const MAX_POWERS = 2;

const borrowed = (id: string, bite: string, text: string): Power => ({
  id,
  name: BANK_ABILITIES[id]?.stored?.name ?? id,
  text,
  bite,
});

export const POWERS: Power[] = [
  borrowed('psychicWhip', 'the wrist', 'Store 1 each time one of your units deals damage to the enemy leader.'),
  borrowed('bankedHeat', 'the throat', 'At the end of your turn, store 1 for each enemy unit with Burn or Poison.'),
  borrowed('adoration', 'the eye', 'Store 1 each time an enemy unit falls Asleep or is Frozen.'),
  borrowed('watchfulEye', 'the temple', 'At the start of your turn, store 1 for each Foundation you have in play.'),
  borrowed('techtacles', 'the hand', 'Store 1 each time one of your units dies.'),
  borrowed('bounty', 'the shoulder', 'Store 1 each time Spike damages an enemy unit or a Poisoned enemy unit dies.'),
  borrowed('gather', 'the jaw', 'Store 1 each time one of your units kills an enemy unit.'),
  borrowed('faithful', 'the spine', 'At the start of your turn, store 1 for every 2 of your units in play.'),
  borrowed('stress', 'the back', 'Store 1 each time one of your units with Brittle or Kamikaze dies, or is Sacrificed.'),
];

const byId = new Map(POWERS.map((p) => [p.id, p]));
export const powerById = (id: string): Power | undefined => byId.get(id);

/**
 * Roll `count` distinct powers from `seed`, leaving out `exclude` (powers already held, and
 * a leader's own bank ability, which it already has).
 */
export const rollPowers = (seed: number, count: number, exclude: readonly string[] = []): string[] => {
  const roll = makeRoller(seed);
  const pool = POWERS.map((p) => p.id).filter((id) => !exclude.includes(id));
  const out: string[] = [];
  while (out.length < count && pool.length) {
    const i = roll.int(pool.length);
    out.push(pool.splice(i, 1)[0]!);
  }
  return out;
};
