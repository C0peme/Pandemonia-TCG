/**
 * Engine state model.
 *
 * Design rules:
 * - State is plain data (serializable: no class instances, no functions, no Maps).
 * - Card *definitions* live in the registry (static content) and are passed to the
 *   engine alongside the state — they are NOT stored here. State holds only instances.
 * - The active player attacks at the end of their own turn ("Declare Attack ends the turn").
 */
import type { LaneId } from '@engine/constants';
import type { Effect, Keywords, OnHit, TargetScope } from '@cards/schema';
import type { Rng } from '@engine/rng';

export type PlayerId = 0 | 1;
export const opponentOf = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);

/** A card sitting in a hand, deck, or discard pile. */
export interface CardInstance {
  iid: string;
  cardId: string;
}

/** Status effects currently on a unit. */
export interface StatusState {
  /** Burn damage applied at end of each turn. */
  burn?: number;
  /** Constant damage dealt at the end of each of the owner's turns; persists until removed. */
  poisoned?: number;
  /** Turns of Sleep remaining. */
  sleep?: number;
  /** HP healed each turn while asleep. */
  sleepHeal?: number;
  /** Turns of Freeze remaining. */
  freeze?: number;
  /** A unit placed in Water without water-compatibility: 0 attack, body only. */
  drowning?: boolean;
}

/** A Foundation card stacked beneath a unit. */
export interface FoundationInstance {
  iid: string;
  cardId: string;
  hp: number;
  /** Stat bonus this Foundation granted to the host (for reversion if destroyed). */
  appliedStat: { attack?: number; hp?: number };
  /** Keyword keys this Foundation added to the host (so they can be removed). */
  appliedKeywordKeys: string[];
  /** Shield count this Foundation granted (subtracted, not zeroed, on reversion). */
  appliedShield?: number;
  /** True if this Foundation set the host's onHit (cleared on reversion). */
  appliedOnHit?: boolean;
  /** Counts of triggered effects this Foundation appended to the host (spliced off on revert). */
  appliedTriggers?: { onAttack: number; endOfTurn: number; startOfTurn: number };
}

/** A unit in play. Current stats are denormalized here; recompute on changes. */
export interface UnitInstance {
  iid: string;
  cardId: string;
  owner: PlayerId;
  attack: number;
  hp: number;
  maxHp: number;
  /** Effective keywords (base ∪ foundation grants ∪ buffs). */
  keywords: Keywords;
  /** Status effects applied to whatever this unit hits. */
  onHit?: OnHit;
  /** Card-authored effects that fire just before this unit attacks ("Before attacking"). */
  onAttack?: Effect[];
  /** Card-authored effects that fire at the end of this unit's owner's turn. */
  endOfTurn?: Effect[];
  /** Card-authored effects that fire at the start of this unit's owner's turn. */
  startOfTurn?: Effect[];
  status: StatusState;
  foundation?: FoundationInstance;
  /** Remaining Shield instances (from the `shield` keyword). */
  shield?: number;
  /** Shield count granted by the lane's Environment (subtracted, not zeroed, on revert). */
  envShield?: number;
  /** Attack to restore if a drowning unit ever leaves Water (Water zeroes its attack). */
  predrownAttack?: number;
  /** Turns this unit has spent in play (drives Metamorphosis). */
  turnsInPlay: number;
  /** True on the turn a unit is placed — it cannot attack until next turn. */
  justPlaced: boolean;
  /** Keyword keys granted by the lane's Environment (so they can be cleanly reverted). */
  envKeywordKeys?: string[];
  /** Riku: this unit IS the leader. Its HP mirrors leaderHp; its death loses the game. */
  isLeaderUnit?: boolean;
  /** True while this unit is a standalone Foundation (a base layer awaiting a unit to bond).
   *  It lives in `Lane.standaloneFoundation` and fights as a full unit until a unit is placed
   *  on top, at which point it folds into that unit's `foundation` (see engine `playUnit`). */
  isFoundation?: boolean;
  /** Transient guard: set while its death trigger (Kamikaze) is resolving so a nested
   *  processDeaths (e.g. via Polish reacting to Kamikaze damage) can't re-fire it. The unit is
   *  removed from the board immediately after, so this never persists into stored state. */
  dying?: boolean;
  /** Destroyed as a Sacrifice payment (Clefius and Cardenas's Stress reads it). */
  sacrificed?: boolean;
  /**
   * Stats this unit currently gets from its leader's HELD bank level (Ring Leader's House
   * Edge attack, Cleath's Grindstone health). Recomputed by `refreshBankAuras` (bank.ts)
   * whenever the bank or the board changes, and removed the moment the level is lost.
   */
  bankAura?: { attack?: number; hp?: number };
  /** Noctua's Artificer's Echo is live for this unit (bank at 3+): gains give +1 more health. */
  bankEcho?: boolean;
}

export interface EnvironmentInstance {
  iid: string;
  cardId: string;
  owner: PlayerId;
}

/** A single lane. `front` is nearest the front; `back` exists only via Double Team. */
export interface Lane {
  front?: UnitInstance;
  back?: UnitInstance;
  /**
   * A Foundation placed in an empty lane before any unit arrives. It is a full `UnitInstance`
   * (flagged `isFoundation`) so it fights, takes damage/status, and is targeted through the
   * shared unit machinery. When a unit is placed on top it auto-bonds — the Foundation folds
   * into that unit's `foundation` (see engine `playUnit`) and this slot clears.
   */
  standaloneFoundation?: UnitInstance;
}

export type Lanes = Record<LaneId, Lane>;

export interface PlayerState {
  id: PlayerId;
  leaderId: string;
  leaderHp: number;
  /** This leader's maximum HP (the heal cap for a non-leader-unit leader). */
  leaderMaxHp?: number;
  /** True once the leader has dropped to the Signature HP threshold. */
  signatureUnlocked: boolean;
  /** The card to deliver to hand when the Signature unlocks. */
  signatureCardId: string;
  /** Unlocked but not yet delivered (e.g. the hand was full). */
  signaturePending: boolean;
  /** The Signature card has been delivered to hand (delivered at most once). */
  signatureGranted: boolean;
  /** Universal energy available this turn. */
  energy: number;
  /**
   * Banked Manna (the leader's constitution). Leftover Manna flows in at the end of the
   * leader's turn, up to `bankCap`; it pays ability pips. See engine/bank.ts.
   */
  bank: number;
  /** Bank capacity, copied from the leader at setup (Adventure relics may raise it). */
  bankCap: number;
  /** The leader's bank rules (engine/bank.ts), copied from the leader at setup. */
  bankAbility?: string;
  /**
   * Extra "when stored" rules borrowed from other leaders' banks (Adventure: powers bought
   * from Copper Mech, rogue Black Ichor on an enemy). Each is a BANK_ABILITIES id; only its
   * stored rule applies, never its burst or held level.
   */
  bankPowers?: string[];
  /**
   * Adventure capstones this player holds (rare run-long rule changes, see
   * adventure/data/roads.ts): 'overflow', 'duo', 'growthDouble', 'retrigger',
   * 'manaTide', 'halfBurst', 'echo'. Absent outside Adventure.
   */
  capstones?: string[];
  /** The turn the 'echo' road piece last fired (first on-play effect each turn twice). */
  echoTurn?: number;
  /**
   * Save the bank: pay pips from this turn's Manna first and dip into the bank only for
   * the shortfall. Off = pips draw from the bank first (the default rule). Held-level
   * leaders start with it on, so spending never drops them below their level by accident.
   */
  bankSave?: boolean;
  /** `state.turn` on which this leader's once-a-turn burst last fired (Orsyric's Overload). */
  bankBurstTurn?: number;
  /** Manna stored toward the next Shell Step or Hydra forget (every 2 stored). */
  bankTally?: number;
  /** `state.turn` on which Naife's once-a-turn Shell Step last moved a unit. */
  bankStepTurn?: number;
  /** Aleph's Perfectionist: the next unit or Foundation this player plays has double stats. */
  doubleNext?: boolean;
  hand: CardInstance[];
  deck: CardInstance[];
  discard: CardInstance[];
  lanes: Lanes;
  /** Leader Skill cast at least once this turn. Only GATES a regular (no-pip) skill;
   *  a pip skill repeats while the bank pays for it (see leaderSkill.ts). */
  heroPowerUsed: boolean;
  /**
   * Energy QUEUED for this player's next turn, added on top of the round number in
   * `beginTurn` and cleared as it is consumed — a one-turn carry, never permanent.
   *
   * This exists because `beginTurn` OVERWRITES `energy` with the round number, so anything
   * added to `energy` outside your own turn is silently discarded. Producers fire at
   * end-of-turn and so must queue here to pay out at all; Corpselock's Cancerous Growth
   * uses it to trade surplus energy now for one extra energy next round.
   *
   * Optional: absent = 0, so older states need no migration. Distinct from `energy` (this
   * turn's pool) and `bank` (persists indefinitely).
   */
  energyNext?: number;
  /**
   * TEMPORARY additive modifiers to this player's card energy costs, by type. Positive
   * = more expensive, negative = discount. Cleared at the end of this player's own turn
   * (e.g. Anti Magic Field). For run-long discounts, use `costBase` instead.
   */
  costMods: { unit: number; spell: number; foundation: number; environment: number };
  /**
   * PERSISTENT additive cost modifiers, same shape as `costMods` but NEVER auto-cleared.
   * Set once at encounter build (Adventure leader uniques like Naife's Environment
   * discount, and cost-reduction relics) and read alongside `costMods` everywhere a
   * card's effective cost is computed. Optional for back-compat with states built before
   * it existed; absent is treated as all-zero.
   */
  costBase?: { unit: number; spell: number; foundation: number; environment: number };
  /**
   * Boss-curse per-turn card modifiers (Adventure only — set once at encounter build
   * time, never by ordinary gameplay). Applied in `beginTurn` after the normal draw.
   */
  turnCardMod?: { extraDraws?: number; millSelf?: number };
  /**
   * Per-turn DECK RAID (Adventure endgame only — set once at encounter build time).
   * Each of this player's turns, one pool is chosen at random and raided: `count` cards
   * are pulled from it into hand, and its signature (if any) REPLACES this player's
   * current signature and is re-delivered, so a fresh one arrives every round.
   *
   * Deliberately generic and fully data-driven: the engine never learns what a "leader
   * archetype" is, it just raids id lists. The Adventure layer builds the pools.
   */
  turnDeckRaid?: { pools: DeckRaidPool[]; count: number };
}

/** One raidable pool for `turnDeckRaid` — typically one leader's deck + their signature. */
export interface DeckRaidPool {
  /** Display label for the event log (e.g. the leader whose deck is being raided). */
  name: string;
  /** Card ids the raid may pull from. Sampled WITH replacement. */
  cardIds: string[];
  /** Handed over alongside the raid, replacing the raider's current signature. */
  signatureCardId?: string;
}

/**
 * A triggered effect awaiting a player's target choice (interactive resolution — "per
 * target per activation"). Queued FIFO; drained by `resolvePending`.
 *
 * `move`/`expel`/`forget` pick a unit. `status` puts `status` on a picked unit (Phantom's
 * Mask Flip). `laneDamage` picks a LANE (`toLane`) and deals `amount` to every enemy unit
 * in it (Naife's Every Engraving).
 */
export interface PendingChoice {
  /** The player who chooses (and the reference side for ally/enemy scope). */
  player: PlayerId;
  /** The unit whose effect this is (for UI labelling and `self` scope). A bank rule
   *  uses `bank:<player>` — no unit is its source. */
  sourceIid: string;
  kind: 'move' | 'expel' | 'forget' | 'status' | 'laneDamage';
  scope: TargetScope;
  /** For `status`. */
  status?: 'sleep' | 'freeze';
  /** For `laneDamage`. */
  amount?: number;
  /** A unit this choice may not pick (Mask Flip's Freeze goes on ANOTHER enemy). */
  excludeIid?: string;
  /** The status doesn't feed Phantom's bank (her own Mask Flip). */
  noBankStore?: boolean;
  /** Label for the UI (the bank rule's name). */
  label?: string;
}

export interface GameState {
  rng: Rng;
  round: number;
  /** Total turns taken (0-based count). */
  turn: number;
  active: PlayerId;
  first: PlayerId;
  players: Record<PlayerId, PlayerState>;
  phase: 'main' | 'ended';
  winner: PlayerId | null;
  /**
   * Lane Environments are shared, one per lane column (not per player). The Environment
   * sits "in the middle" between the two players and its effect applies to BOTH players'
   * units in that lane. Placing a new Environment in a lane replaces any existing one.
   */
  environments: Partial<Record<LaneId, EnvironmentInstance>>;
  /** Monotonic counter for minting instance ids. */
  iidSeq: number;
  /** Interactive move/expel choices awaiting player input (drained before play continues). */
  pending?: PendingChoice[];
  /**
   * Bank choices owed to a player whose bank fired OUTSIDE their own turn (e.g. their bank
   * filled during the opponent's attack). They become `pending` at the start of that
   * player's next turn, so the choosing player is always the active one.
   */
  deferred?: PendingChoice[];
  /**
   * True while the active player's `endTurn` is paused on a bank choice that fired at the
   * end of their turn (a burst on leftover Manna). Resolving the last pending choice
   * finishes the turn handoff.
   */
  endingTurn?: boolean;
  /**
   * Units owed a bonus attack (from an `extraAction` effect). Drained by the engine after
   * the triggering action resolves; each bonus attack incurs no retaliation.
   */
  extraActions?: string[];
  /**
   * Boss curse (Adventure only): fixes both players' turn energy to this value instead
   * of the round number. Set once at encounter build time.
   */
  energyOverride?: number;
}


