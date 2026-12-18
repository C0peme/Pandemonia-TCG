/**
 * Manna & the bank — the cost model.
 *
 * - The turn's Manna (`player.energy`, which still equals the round number) pays a card's
 *   plain `cost.energy`.
 * - A card's ability `pips` are paid from the leader's BANK first, and any shortfall falls
 *   back to the turn's Manna at 1:1. So pips are a DISCOUNT for a stocked bank, never a gate:
 *   nothing in a hand is ever uncastable for want of banked Manna.
 * - `bankSave` flips the order for pips: Manna first, bank only for the shortfall. Held-level
 *   leaders use it to keep their level while they spend.
 * - Corpselock's bank pays FULL costs (`bankPaysAll` in bank.ts): plain cost too, after Manna.
 *
 * Unspent Manna flows into the bank at the end of the leader's turn, up to `bankCap`
 * (see `storeBank` in bank.ts); whatever doesn't fit is lost.
 */
import type { Cost } from '@cards/schema';
import { bankPaysAll } from '@engine/bankAbilities';
import type { PlayerState } from '@engine/types';

export interface AffordResult {
  ok: boolean;
  reason?: string;
}

/**
 * How a cost actually gets paid. Shared by `canAfford` and `payCost` so the check and the
 * charge can never disagree. `energy` may come back negative: that means "can't afford".
 */
export const settleCost = (player: PlayerState, cost: Cost): { energy: number; bank: number } => {
  let bank = player.bank;
  let energy = player.energy;
  const pips = cost.pips ?? 0;
  if (bankPaysAll(player)) {
    // Corpselock: Manna first, then the bank covers whatever is left, plain cost included.
    const total = cost.energy + pips;
    const fromEnergy = Math.min(Math.max(0, energy), total);
    energy -= fromEnergy;
    const fromBank = Math.min(bank, total - fromEnergy);
    bank -= fromBank;
    energy -= total - fromEnergy - fromBank; // negative = unaffordable
    return { energy, bank };
  }
  energy -= cost.energy;
  if (player.bankSave) {
    const fromEnergy = Math.min(Math.max(0, energy), pips);
    energy -= fromEnergy;
    const fromBank = Math.min(bank, pips - fromEnergy);
    bank -= fromBank;
    energy -= pips - fromEnergy - fromBank;
  } else {
    const fromBank = Math.min(bank, pips);
    bank -= fromBank;
    energy -= pips - fromBank; // shortfall paid in Manna
  }
  return { energy, bank };
};

/** Total Manna a cost needs beyond what the bank can cover. */
const mannaNeeded = (player: PlayerState, cost: Cost): number => {
  const pips = cost.pips ?? 0;
  if (bankPaysAll(player)) return Math.max(0, cost.energy + pips - player.bank);
  return cost.energy + Math.max(0, pips - player.bank);
};

export const canAfford = (player: PlayerState, cost: Cost): AffordResult => {
  const { energy } = settleCost(player, cost);
  if (energy < 0) return { ok: false, reason: `Need ${mannaNeeded(player, cost)} Manna, have ${player.energy}` };
  return { ok: true };
};

/** Returns a new PlayerState with the cost deducted. Caller must check canAfford first. */
export const payCost = (player: PlayerState, cost: Cost): PlayerState => {
  const { energy, bank } = settleCost(player, cost);
  return { ...player, energy, bank };
};
