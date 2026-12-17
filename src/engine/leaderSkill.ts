/**
 * Leader Skill (hero power) usage rules — the single source of truth for "can this player
 * cast their skill right now?", shared by the reducer, `legalActions`, the AI and the UI.
 *
 * The 13 standard leaders have NO skill button any more: the bank is their skill (see
 * bank.ts). A skill survives for Adventure's house leader and for custom leaders.
 *
 * Two kinds of skill, decided purely by the shape of the cost:
 *  - PIP skill: REPEATABLE. Cast it as many times per turn as the BANK pays for its pips —
 *    unlike a card's pips, a skill's shortfall does NOT fall back to Manna. That gate is
 *    what bounds repetition: the bank fills only from stored Manna, up to capacity.
 *  - REGULAR (no pips): ONCE PER TURN.
 */
import type { HeroPower } from '@cards/schema';
import type { AffordResult } from '@engine/energy';
import type { PlayerState } from '@engine/types';


/** Pip skills repeat; no-pip skills are once per turn. */
export const isRepeatableSkill = (hp: HeroPower): boolean => (hp.cost.pips ?? 0) > 0;

/** The skill's pips (paid from the bank only). */
export const skillPips = (hp: HeroPower): number => hp.cost.pips ?? 0;

/** Whether the active player may cast `hp` right now (once-per-turn, bank gate, Manna, HP). */
export const canUseSkill = (player: PlayerState, hp: HeroPower): AffordResult => {
  if (!isRepeatableSkill(hp) && player.heroPowerUsed) return { ok: false, reason: 'Leader Skill already used this turn' };
  const pips = skillPips(hp);
  if (player.bank < pips) return { ok: false, reason: `Need ${pips} banked Manna (have ${player.bank})` };
  if (player.energy < hp.cost.energy) return { ok: false, reason: `Need ${hp.cost.energy} Manna, have ${player.energy}` };
  // The HP cost cannot be self-lethal: the leader must have strictly more HP than it.
  const hpCost = hp.hpCost ?? 0;
  if (hpCost > 0 && player.leaderHp <= hpCost) return { ok: false, reason: 'Not enough HP to pay the Leader Skill' };
  return { ok: true };
};

/**
 * How many more times this turn the player could cast `hp` on resources alone (ignoring
 * targets). 0 or 1 for a regular skill; bounded by bank, Manna and HP for a pip skill.
 */
export const skillCastsAvailable = (player: PlayerState, hp: HeroPower | undefined): number => {
  if (!hp || !canUseSkill(player, hp).ok) return 0;
  if (!isRepeatableSkill(hp)) return 1;
  let n = Math.floor(player.bank / skillPips(hp));
  if (hp.cost.energy > 0) n = Math.min(n, Math.floor(player.energy / hp.cost.energy));
  if (hp.hpCost) n = Math.min(n, Math.floor((player.leaderHp - 1) / hp.hpCost));
  return Math.max(0, n);
};
