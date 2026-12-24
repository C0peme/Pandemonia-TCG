/**
 * The bank: each leader's Manna constitution (the rules for when Manna is stored, held
 * levels, and what happens when the bank is full). The rule TEXT lives in bankAbilities.ts;
 * this module is the behaviour.
 *
 * How the pieces run:
 *  - `storeBank` is the one way Manna goes in. It clamps to capacity (overflow is lost),
 *    fires the leader's "when stored" rule, then checks for a burst.
 *  - `runBankTriggers` reads the events an action produced (a unit hit the enemy leader, an
 *    enemy fell Asleep, a unit died, Spike landed, a kill) and stores Manna for the leaders
 *    whose rules care. Reading events keeps the hooks out of combat and status code.
 *  - `refreshBankAuras` keeps held levels true: Ring Leader's attack, Cleath's health and
 *    Noctua's Echo flag, added the moment the level is reached and removed the moment
 *    spending drops it lower.
 *  - `bankEndOfTurn` / `bankStartOfTurn` run the timed rules and store leftover Manna.
 *
 * A burst that needs a choice (Mask Flip, Ritual Day, Sleight of Hand, Every Engraving) asks
 * its owner through the pending-choice queue. If it fires outside the owner's turn the choice
 * is held in `state.deferred` and asked at the start of their next turn. A burst whose effect
 * would find nothing to act on (no enemy units, no open lane) waits, full, until it can.
 */
import { hasCapstone } from '@engine/capstones';
import { LANES, type LaneId } from '@engine/constants';
import type { Registry } from '@cards/registry';
import type { Effect } from '@cards/schema';
import { BANK_ABILITIES, bankAbilityOf, burstSpend } from '@engine/bankAbilities';
import { laneUnits, locateUnit } from '@engine/board';
import { damageLeader, findLeaderUnit } from '@engine/damage';
import { drawCard } from '@engine/draw';
import { addAttack } from '@engine/drowning';
import { applyEffects, processDeaths } from '@engine/effects';
import type { GameEvent } from '@engine/events';
import { millCards } from '@engine/hand';
import { applyStatus } from '@engine/status';
import { opponentOf, type GameState, type PendingChoice, type PlayerId, type UnitInstance } from '@engine/types';

export { BANK_ABILITIES, bankAbilityOf };

const PLAYERS: readonly PlayerId[] = [0, 1];

/** Units on a side, front/back only (standalone Foundations excluded). */
const unitsOf = (s: GameState, p: PlayerId): UnitInstance[] => LANES.flatMap((l) => laneUnits(s.players[p].lanes[l]));

/** Units AND standalone Foundations on a side — everything a damage or status effect can hit. */
const bodiesOf = (s: GameState, p: PlayerId): UnitInstance[] =>
  LANES.flatMap((l) => {
    const lane = s.players[p].lanes[l];
    return [...laneUnits(lane), ...(lane.standaloneFoundation ? [lane.standaloneFoundation] : [])];
  });

/** Does `p`'s bank use the stored rule `id`, as its own ability or as a borrowed power? */
const hasAbility = (s: GameState, p: PlayerId, id: string): boolean =>
  s.players[p].bankAbility === id || Boolean(s.players[p].bankPowers?.includes(id));

/**
 * Store for a "when stored" rule. With the Duo capstone, a rule borrowed as a power (not
 * the leader's own) stores 1 more each time.
 */
const storeFor = (s: GameState, p: PlayerId, id: string, n: number, events: GameEvent[], registry?: Registry): number => {
  const pl = s.players[p];
  const borrowed = pl.bankAbility !== id && Boolean(pl.bankPowers?.includes(id));
  return storeBank(s, p, n + (borrowed && hasCapstone(s, p, 'duo') ? 1 : 0), events, registry);
};

/**
 * Queue a bank choice for its owner: asked now if it is their turn, otherwise held until
 * the start of their next turn.
 */
const queueChoice = (s: GameState, choice: PendingChoice): void => {
  if (s.phase !== 'main') return;
  if (choice.player === s.active) (s.pending ??= []).push(choice);
  else (s.deferred ??= []).push(choice);
};

/**
 * Most unspent Manna that flows into the bank at the end of a turn (a balance dial; the
 * direction doc has no limit). Dec 17 meta: with no limit, Manna growing each round refilled
 * the small burst banks every turn, so Phantom, Naife and John Pork fired every turn and won
 * 80 to 95% of games. Stores from leader rules (Banked Heat, Psychic Whip, ...) are not limited.
 */
export const BANK_LEFTOVER_MAX = 2;

/** Most damage Judgement of Salt deals, however many of her units stand (a balance dial). */
export const JUDGEMENT_MAX = 3;

/** Store `n` Manna into `p`'s bank. Returns how much went in (the rest is lost). */
export const storeBank = (
  s: GameState,
  p: PlayerId,
  n: number,
  events: GameEvent[],
  registry?: Registry,
): number => {
  const pl = s.players[p];
  // Overflow (capstone): Manna stored past capacity stays, up to twice the capacity, so a
  // full bank can burst twice in one turn.
  const room = Math.max(0, pl.bankCap * (hasCapstone(s, p, 'overflow') ? 2 : 1) - pl.bank);
  const add = Math.max(0, Math.min(Math.floor(n), room));
  if (add <= 0) return 0;
  pl.bank += add;
  events.push({ t: 'bankStore', player: p, amount: add, total: pl.bank });

  // "When stored" rules that fire per Manna going in.
  if (pl.bankAbility === 'hydraFeeds') {
    // The Hydra feeds: every 3 Manna stored makes the opponent forget 1 card.
    // (Balance, Dec 17 meta: 1 per Manna decked every opponent by turn 22 to 33.)
    pl.bankTally = (pl.bankTally ?? 0) + add;
    const forget = Math.floor(pl.bankTally / 3);
    pl.bankTally -= forget * 3;
    if (forget > 0) millCards(s, opponentOf(p), forget, events);
  } else if (pl.bankAbility === 'shellStep') {
    // Shell Step: every 6 stored moves an enemy unit of Naife's choosing to another lane
    // (Water too: drowning them is his thing), at most once a turn. Balance, Dec 17-18 metas:
    // every 2, uncapped, won 92 to 97%; every 4 with the Water-only Engraving still 76%.
    pl.bankTally = (pl.bankTally ?? 0) + add;
    while (pl.bankTally >= 6) {
      pl.bankTally -= 6;
      if (pl.bankStepTurn === s.turn) continue;
      if (unitsOf(s, opponentOf(p)).length === 0) continue;
      pl.bankStepTurn = s.turn;
      queueChoice(s, { player: p, sourceIid: `bank:${p}`, kind: 'move', scope: 'enemy', label: 'Shell Step' });
    }
  }
  checkBurst(s, p, events, registry);
  return add;
};

/** Spend `n` from the bank (a burst paying for itself). */
const spend = (s: GameState, p: PlayerId, n: number, events: GameEvent[], name: string): void => {
  const pl = s.players[p];
  const amount = Math.min(pl.bank, n);
  // A burst that keeps half the bank (rule-breaker capstone): half of what it spends stays.
  pl.bank -= hasCapstone(s, p, 'halfBurst') ? amount - Math.floor(amount / 2) : amount;
  events.push({ t: 'bankBurst', player: p, name, spent: amount, total: pl.bank });
};

/**
 * The unit House Edge boosts: the leader-unit, else the strongest unit (highest attack,
 * then health, then board order). Undefined when the side is empty.
 */
export const houseEdgeTarget = (s: GameState, p: PlayerId): UnitInstance | undefined => {
  const lu = findLeaderUnit(s, p);
  if (lu) return lu;
  // Compare on stats WITHOUT the current aura, so the boost can't make its own holder look
  // strongest and stick there.
  const base = (u: UnitInstance): number => u.attack - (u.bankAura?.attack ?? 0);
  let best: UnitInstance | undefined;
  for (const u of unitsOf(s, p)) {
    if (!best || base(u) > base(best) || (base(u) === base(best) && u.hp > best.hp)) best = u;
  }
  return best;
};

/**
 * If `p`'s bank is full and it has a burst, fire it. Returns true if it fired. A burst
 * with nothing to act on waits, full; Orsyric's Overload waits rather than kill him.
 */
export const checkBurst = (s: GameState, p: PlayerId, events: GameEvent[], registry?: Registry): boolean => {
  if (s.phase !== 'main') return false;
  const pl = s.players[p];
  const ab = bankAbilityOf(pl);
  const burst = ab?.burst;
  if (!ab || !burst || pl.bank < pl.bankCap) return false;
  if (burst.oncePerTurn && pl.bankBurstTurn === s.turn) return false;
  const enemy = opponentOf(p);
  const enemies = bodiesOf(s, enemy);
  const cost = burstSpend(burst, pl.bankCap);

  switch (ab.id) {
    case 'psychicWhip': {
      // Overload: Orsyric takes 2, then 1 to every enemy unit and the enemy leader.
      if (pl.leaderHp <= 2) return false; // never kill himself; waits until it's safe
      spend(s, p, cost, events, burst.name);
      pl.bankBurstTurn = s.turn;
      damageLeader(s, p, 2, events, registry);
      const fx: Effect[] = [{ kind: 'damage', amount: 1, target: 'enemy' }];
      for (const u of enemies) applyEffects(s, p, fx, [{ kind: 'unit', iid: u.iid }], undefined, events, registry);
      damageLeader(s, enemy, 1, events, registry);
      processDeaths(s, events, undefined, registry);
      return true;
    }
    case 'bankedHeat': {
      if (!enemies.length) return false;
      spend(s, p, cost, events, burst.name);
      applyEffects(s, p, [{ kind: 'applyStatus', status: 'burn', amount: 3, target: 'all-enemy' }], [], undefined, events, registry);
      return true;
    }
    case 'adoration': {
      if (!enemies.length) return false;
      spend(s, p, cost, events, burst.name);
      const src = `bank:${p}`;
      queueChoice(s, { player: p, sourceIid: src, kind: 'status', status: 'sleep', scope: 'enemy', noBankStore: true, label: 'Mask Flip: Sleep' });
      // (Balance, Dec 18 meta: Sleep plus a Freeze on another unit won 76% at bank 4.)
      return true;
    }
    case 'perfectionist': {
      spend(s, p, cost, events, burst.name);
      pl.doubleNext = true;
      return true;
    }
    case 'watchfulEye': {
      spend(s, p, cost, events, burst.name);
      for (let i = 0; i < 2; i++) drawCard(s, p, events);
      return true;
    }
    case 'houseEdge': {
      const target = houseEdgeTarget(s, p);
      if (!target) return false;
      spend(s, p, cost, events, burst.name);
      // Lock in: the aura's stats become the unit's own, so emptying the bank can't take them.
      delete target.bankAura;
      queueChoice(s, { player: p, sourceIid: target.iid, kind: 'move', scope: 'self', label: 'Sleight of Hand' });
      return true;
    }
    case 'hydraFeeds': {
      if (!unitsOf(s, enemy).length) return false;
      spend(s, p, cost, events, burst.name);
      queueChoice(s, { player: p, sourceIid: `bank:${p}`, kind: 'expel', scope: 'enemy', label: 'Ritual Day' });
      return true;
    }
    case 'techtacles': {
      if (!registry) return false;
      const def = registry.cards.get('critter-elite');
      if (!def || def.type !== 'unit') return false;
      const open = (): boolean => LANES.some((l) => !s.players[p].lanes[l].front || (!s.players[p].lanes[l].back && Boolean(s.players[p].lanes[l].front?.keywords.doubleTeam)));
      if (!open()) return false;
      spend(s, p, cost, events, burst.name);
      for (let i = 0; i < 2 && open(); i++) {
        applyEffects(s, p, [{ kind: 'summon', cardId: 'critter-elite' }], [], undefined, events, registry);
      }
      return true;
    }
    case 'bounty': {
      if (!enemies.length) return false;
      spend(s, p, cost, events, burst.name);
      applyEffects(s, p, [{ kind: 'debuff', stat: { attack: 1, hp: 1 }, target: 'all-enemy' }], [], undefined, events, registry);
      return true;
    }
    case 'faithful': {
      // Judgement of Salt: 1 damage to every enemy body for every 2 of her bodies. With
      // fewer than 2 it would deal nothing, so it waits, full, for the faithful to gather.
      const amount = Math.min(JUDGEMENT_MAX, bodiesOf(s, p).length);
      if (amount <= 0) return false;
      spend(s, p, cost, events, burst.name);
      const fx: Effect[] = [{ kind: 'damage', amount, target: 'enemy' }];
      for (const u of enemies) applyEffects(s, p, fx, [{ kind: 'unit', iid: u.iid }], undefined, events, registry);
      damageLeader(s, enemy, amount, events, registry);
      processDeaths(s, events, undefined, registry);
      return true;
    }
    case 'stress': {
      // Desperate Melody: every one of their units works harder, for good, and Cardenas
      // puts one more Hard Worker on the line (when a lane has room).
      const worker = registry?.cards.get('hard-worker');
      const room = LANES.some((l) => !s.players[p].lanes[l].front);
      if (!unitsOf(s, p).length && !(worker && room)) return false;
      spend(s, p, cost, events, burst.name);
      if (unitsOf(s, p).length) applyEffects(s, p, [{ kind: 'buff', stat: { attack: 1, hp: 1 }, target: 'all-ally' }], [], undefined, events, registry);
      if (worker && room) applyEffects(s, p, [{ kind: 'summon', cardId: 'hard-worker' }], [], undefined, events, registry);
      return true;
    }
    case 'shellStep': {
      // Every Engraving: the drowning enemies take 2. (Balance, Dec 18: 2 to any lane of his
      // choosing, on top of Shell Step's pushes, won 82 to 95%.)
      if (!enemies.length) return false;
      spend(s, p, cost, events, burst.name);
      damageDrowning(s, p, 2, events, registry);
      return true;
    }
    default:
      return false;
  }
};

/** Re-check every leader's burst (a burst may have waited for a target or a new turn). */
export const recheckBursts = (s: GameState, events: GameEvent[], registry?: Registry): void => {
  for (const p of PLAYERS) checkBurst(s, p, events, registry);
};

// --- Event-driven "when stored" rules ------------------------------------------------

const seen = new WeakSet<GameEvent>();

/**
 * Store Manna for the leaders whose rules react to what just happened. Processes every
 * event not yet seen (including the ones it adds itself, so a burst's own deaths or
 * statuses can feed a bank in turn). Safe to call more than once on the same list.
 */
export const runBankTriggers = (s: GameState, events: GameEvent[], registry?: Registry): void => {
  let guard = 0;
  for (let i = 0; i < events.length && guard < 5000; i++, guard++) {
    const e = events[i]!;
    if (seen.has(e)) continue;
    seen.add(e);
    if (s.phase !== 'main') continue;
    switch (e.t) {
      case 'unitHitLeader':
        if (e.amount > 0 && hasAbility(s, e.owner, 'psychicWhip')) storeFor(s, e.owner, 'psychicWhip', 1, events, registry);
        break;
      case 'statusApplied':
        if ((e.status === 'sleep' || e.status === 'freeze') && !e.noStore && e.victim !== undefined) {
          const phantom = opponentOf(e.victim);
          if (hasAbility(s, phantom, 'adoration')) storeFor(s, phantom, 'adoration', 1, events, registry);
        }
        break;
      case 'unitDestroyed': {
        if (e.owner === undefined) break;
        if (hasAbility(s, e.owner, 'techtacles')) storeFor(s, e.owner, 'techtacles', 1, events, registry);
        if (e.spent && hasAbility(s, e.owner, 'stress')) storeFor(s, e.owner, 'stress', 1, events, registry);
        const other = opponentOf(e.owner);
        if (e.poisoned && hasAbility(s, other, 'bounty')) storeFor(s, other, 'bounty', 1, events, registry);
        for (const p of PLAYERS) if (hasAbility(s, p, 'copperHoard')) storeFor(s, p, 'copperHoard', 1, events, registry);
        break;
      }
      case 'spike':
        if (e.owner !== undefined && hasAbility(s, e.owner, 'bounty')) storeFor(s, e.owner, 'bounty', 1, events, registry);
        break;
      case 'kill':
        if (e.killerOwner !== e.victimOwner && hasAbility(s, e.killerOwner, 'gather')) storeFor(s, e.killerOwner, 'gather', 1, events, registry);
        break;
      default:
        break;
    }
  }
};

/** Mark events as already handled (used for events produced before the bank existed). */
export const markBankEventsSeen = (events: GameEvent[]): void => {
  for (const e of events) seen.add(e);
};

// --- Held levels ---------------------------------------------------------------------

/** Move a unit's aura to `want`, adjusting its live stats by the difference. */
const setAura = (u: UnitInstance, want: { attack?: number; hp?: number }): void => {
  const cur = u.bankAura ?? {};
  const dA = (want.attack ?? 0) - (cur.attack ?? 0);
  const dH = (want.hp ?? 0) - (cur.hp ?? 0);
  if (dA !== 0) addAttack(u, dA);
  if (dH !== 0) {
    u.maxHp = Math.max(1, u.maxHp + dH);
    u.hp = dH > 0 ? u.hp + dH : Math.min(u.hp, u.maxHp);
  }
  if ((want.attack ?? 0) === 0 && (want.hp ?? 0) === 0) delete u.bankAura;
  else u.bankAura = { ...(want.attack ? { attack: want.attack } : {}), ...(want.hp ? { hp: want.hp } : {}) };
};

/** Grindstone health for one unit at the current bank. */
const grindstoneHp = (u: UnitInstance, bank: number): number => {
  const steps = (bank >= 3 ? 1 : 0) + (bank >= 5 ? 1 : 0);
  const per = u.keywords.taunt || u.keywords.tough ? 2 : 1;
  return steps * per;
};

/**
 * Make every held level true for the bank as it stands: add stats when a level is reached,
 * take them away the moment spending drops the bank below it. Idempotent.
 */
export const refreshBankAuras = (s: GameState): void => {
  for (const p of PLAYERS) {
    const pl = s.players[p];
    const units = bodiesOf(s, p);
    if (pl.bankAbility === 'houseEdge') {
      const target = houseEdgeTarget(s, p);
      const per = target?.isLeaderUnit ? 2 : 3;
      for (const u of units) setAura(u, u === target ? { attack: Math.floor(pl.bank / per) } : {});
    } else if (pl.bankAbility === 'grindstone') {
      for (const u of units) setAura(u, { hp: grindstoneHp(u, pl.bank) });
    } else {
      for (const u of units) if (u.bankAura) setAura(u, {});
    }
    // Artificer's Echo is read by buffUnit through this flag.
    // (Balance, Dec 19 meta: at 2, his pip cards kept dipping the bank below the level; 40%.)
    const echo = pl.bankAbility === 'gather' && pl.bank >= 1;
    for (const u of units) {
      if (echo) u.bankEcho = true;
      else delete u.bankEcho;
    }
  }
};

// --- Timed rules ---------------------------------------------------------------------

/** End of `p`'s turn: Banked Heat, Repair and Sharpen, then leftover Manna flows in. */
export const bankEndOfTurn = (s: GameState, p: PlayerId, events: GameEvent[], registry?: Registry): void => {
  const pl = s.players[p];
  const enemy = opponentOf(p);
  if (hasAbility(s, p, 'bankedHeat')) {
    const n = bodiesOf(s, enemy).filter((u) => (u.status.burn ?? 0) > 0 || (u.status.poisoned ?? 0) > 0).length;
    if (n > 0) storeFor(s, p, 'bankedHeat', n, events, registry);
  }
  if (pl.bankAbility === 'grindstone' && pl.bank >= pl.bankCap) {
    // Repair and Sharpen: the most damaged unit gets Shield 1...
    let worst: UnitInstance | undefined;
    for (const u of bodiesOf(s, p)) {
      const dmg = u.maxHp - u.hp;
      if (dmg > 0 && (!worst || dmg > worst.maxHp - worst.hp)) worst = u;
    }
    // ...and +1 attack for good. (Balance, Dec 18 meta: health alone won 41%; +1 attack for
    // every unit at 5 stored, or while full, won 72%.)
    if (worst) {
      applyStatus(worst, 'shield', { shield: 1 }, events);
      addAttack(worst, 1);
    }
  }
  // Leftover Manna: at most BANK_LEFTOVER_MAX goes in; the rest, and whatever doesn't fit, is lost.
  // A bank that pays full costs (Corpselock's) takes all of it. (Balance, Dec 19 meta: with the
  // 2 limit, Ramp won 40%.)
  const leftoverMax = bankAbilityOf(pl)?.paysAll ? Infinity : BANK_LEFTOVER_MAX;
  if (pl.energy > 0) storeBank(s, p, Math.min(pl.energy, leftoverMax), events, registry);
  pl.energy = 0;
};

/** Start of `p`'s turn: Watchful Eye, Spreading Cancer, deferred choices, waiting bursts. */
export const bankStartOfTurn = (s: GameState, p: PlayerId, events: GameEvent[], registry?: Registry): void => {
  const pl = s.players[p];
  // +1 Manna every turn (rule-breaker capstone).
  if (hasCapstone(s, p, 'manaTide')) storeBank(s, p, 1, events, registry);
  if (hasAbility(s, p, 'watchfulEye')) {
    let n = 0;
    for (const l of LANES) {
      const lane = pl.lanes[l];
      if (lane.standaloneFoundation) n++;
      for (const u of laneUnits(lane)) if (u.foundation) n++;
    }
    if (n > 0) storeFor(s, p, 'watchfulEye', n, events, registry);
  }
  if (hasAbility(s, p, 'faithful')) {
    // The faithful gather: 1 for every 2 bodies standing around her.
    const n = Math.floor(bodiesOf(s, p).length / 2);
    if (n > 0) storeFor(s, p, 'faithful', n, events, registry);
  }
  if (pl.bankAbility === 'spreadingCancer') {
    const n = Math.floor(pl.bank / 2);
    if (n > 0) storeBank(s, p, n, events, registry);
  }
  // Choices this player's bank owed them from the opponent's turn.
  if (s.deferred?.length) {
    const mine = s.deferred.filter((c) => c.player === p);
    const rest = s.deferred.filter((c) => c.player !== p);
    if (rest.length) s.deferred = rest;
    else delete s.deferred;
    for (const c of mine) {
      // A Sleight of Hand whose unit is gone has nothing left to move.
      if (c.scope === 'self' && !locateUnit(s, c.sourceIid)) continue;
      (s.pending ??= []).push(c);
    }
  }
  recheckBursts(s, events, registry);
};

/** Fill `p`'s bank to capacity (Stage 4). */
export const fillBank = (s: GameState, p: PlayerId, events: GameEvent[], registry?: Registry): void => {
  const pl = s.players[p];
  storeBank(s, p, pl.bankCap - pl.bank, events, registry);
};

/** Damage every drowning enemy body (Every Engraving). */
const damageDrowning = (s: GameState, p: PlayerId, amount: number, events: GameEvent[], registry?: Registry): void => {
  const fx: Effect[] = [{ kind: 'damage', amount, target: 'enemy' }];
  for (const u of unitsOf(s, opponentOf(p)).filter((x) => x.status.drowning)) {
    applyEffects(s, p, fx, [{ kind: 'unit', iid: u.iid }], undefined, events, registry);
  }
  processDeaths(s, events, undefined, registry);
};

/** Damage every enemy body in `lane` (a lane-damage choice). */
export const damageEnemyLane = (
  s: GameState,
  p: PlayerId,
  lane: LaneId,
  amount: number,
  events: GameEvent[],
  registry?: Registry,
): void => {
  const enemyLane = s.players[opponentOf(p)].lanes[lane];
  const targets = [...laneUnits(enemyLane), ...(enemyLane.standaloneFoundation ? [enemyLane.standaloneFoundation] : [])];
  const fx: Effect[] = [{ kind: 'damage', amount, target: 'enemy' }];
  for (const u of targets) applyEffects(s, p, fx, [{ kind: 'unit', iid: u.iid }], undefined, events, registry);
  processDeaths(s, events, undefined, registry);
};

/** Bank setup for a fresh player: capacity, rules and the Save default. */
export const initialBank = (bank: { capacity: number; ability?: string }): {
  bank: number;
  bankCap: number;
  bankAbility?: string;
  bankSave?: boolean;
} => {
  const ab = bank.ability ? BANK_ABILITIES[bank.ability] : undefined;
  return {
    bank: 0,
    bankCap: bank.capacity,
    ...(bank.ability ? { bankAbility: bank.ability } : {}),
    ...(ab?.saveByDefault ? { bankSave: true } : {}),
  };
};
