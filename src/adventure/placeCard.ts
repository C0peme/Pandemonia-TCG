/**
 * Full place cards and the planned route: everything a place on the map holds, stated
 * before you go, so a whole act can be planned from the map.
 *
 * Pure functions over the run; the map screen draws them.
 */
import type { Registry } from '@cards/registry';
import type { MapNode, RunState } from '@adventure/schema';
import { rollEncounter } from '@adventure/encounters';
import { enhanceOffers, lockedOf, mist, storeStock } from '@adventure/run';
import { powerById } from '@adventure/data/powers';
import { trialById } from '@adventure/trials';
import { restHealAmount } from '@adventure/economy';
import { aggregateMods } from '@adventure/relics';
import { eventById } from '@adventure/data/events';

export interface PlaceLine {
  label: string;
  text: string;
}

export interface PlaceInfo {
  /** The tag at the top, such as "Fight · Infected". */
  tag: string;
  title: string;
  blurb: string;
  lines: PlaceLine[];
  /** 0 to 3, for the danger pips (fights only). */
  danger: number;
  /** Coins a win here pays, for the plan's total (0 where nothing is paid). */
  coins: number;
  infected: boolean;
  fight: boolean;
}

const FIGHTS: readonly MapNode['kind'][] = ['combat', 'elite', 'trial', 'boss'];

export const placeInfo = (base: Registry, run: RunState, nodeId: string): PlaceInfo | undefined => {
  const n = run.map.nodes[nodeId];
  if (!n) return undefined;
  const infection = (n.infection ?? []).map((id) => powerById(id)).filter((p) => p !== undefined);
  const infected = infection.length > 0;
  const ichorLines: PlaceLine[] = infection.map((p) => ({ label: 'Ichor', text: `${p.name}: ${p.text}` }));

  if (FIGHTS.includes(n.kind)) {
    const enc = rollEncounter(base, n, run.act, aggregateMods(run.relics).enemyHpDelta + 4 * mist(run, 'heavyAir'), lockedOf(run, 'copy'));
    const leader = base.leaders.get(enc.enemyLeaderId);
    const kindName = n.kind === 'combat' ? 'Fight' : n.kind === 'elite' ? 'Elite' : n.kind === 'trial' ? 'Trial' : 'Boss';
    const lines: PlaceLine[] = [];
    let title = leader?.name ?? 'A fight';
    let blurb = '';
    if (enc.copy) {
      title = enc.copy.name;
      blurb = enc.copy.blurb;
      lines.push({ label: 'Rule', text: enc.copy.ruleText });
    }
    if (enc.boss) {
      title = enc.boss.name;
      blurb = enc.boss.gimmick;
    }
    if (enc.twist) lines.push({ label: 'Twist', text: `${enc.twist.name}: ${enc.twist.blurb}` });
    else if (n.kind === 'trial' && n.twistId) {
      const t = trialById(n.twistId);
      if (t) lines.push({ label: 'Twist', text: `${t.name}: ${t.blurb}` });
    }
    lines.push(...ichorLines);
    lines.push({ label: 'Enemy', text: `${enc.enemyHp} health, ${enc.enemyDeck.cards.reduce((s, c) => s + c.count, 0)} cards` });
    const reward =
      n.kind === 'trial' ? 'and a relic, no card'
        : n.kind === 'elite' ? 'and a pick of 5 cards, then a relic or the Ichor'
          : n.kind === 'boss' ? 'and a relic'
            : 'and a pick of 3 cards';
    lines.push({ label: 'Reward', text: `${enc.coinReward} coins ${reward}` });
    const danger = Math.min(3, (n.kind === 'boss' ? 3 : n.kind === 'elite' ? 2 : 1) + (infected && n.kind === 'combat' ? 1 : 0));
    return { tag: infected ? `${kindName} · Infected` : kindName, title, blurb, lines, danger, coins: enc.coinReward, infected, fight: true };
  }

  const simple = (tag: string, title: string, blurb: string, lines: PlaceLine[]): PlaceInfo => ({
    tag, title, blurb, lines, danger: 0, coins: 0, infected: false, fight: false,
  });
  switch (n.kind) {
    case 'store': {
      const stock = storeStock(run, base, nodeId);
      const best = [...stock].sort((a, b) => b.price - a.price)[0];
      const bestName = best ? base.cards.get(best.cardId)?.name : undefined;
      return simple('Store', "Copper Mech's store", 'Cards, his deals, and the Dragon Head.', [
        { label: 'Stock', text: `${stock.length} cards, one at half price, one already enhanced` },
        ...(bestName ? [{ label: 'Best', text: `${bestName} for ${best!.price} coins` }] : []),
        { label: 'Deals', text: 'Two of his powers for sale' },
        { label: 'Head', text: 'Feed it a card, or reroll the stock' },
      ]);
    }
    case 'enhance':
      return simple('Enhancing', 'An altar', 'Change one card for good, or deepen your bank.', [
        { label: 'Offers', text: enhanceOffers(run, nodeId).map((o) => o.label).join(', ') },
      ]);
    case 'rest':
      return simple('Rest', 'A clearing to rest', 'One service: rest, take a card, or Kindle.', [
        { label: 'Heal', text: `About ${restHealAmount(run.maxHp)} health` },
      ]);
    case 'event': {
      const ev = n.eventId ? eventById(n.eventId) : undefined;
      return simple('Event', ev ? ev.title : 'Something copied', ev ? `${ev.place}. ${ev.body}` : 'A place the forest swallowed.', [
        { label: 'Steps', text: 'Two steps, and a real choice' },
      ]);
    }
    default:
      return simple('Place', n.kind, '', []);
  }
};

/** Is `path` a route the run can follow from where it stands? */
export const validPlan = (run: RunState, path: readonly string[]): boolean => {
  if (!path.length) return true;
  const first = run.map.nodes[path[0]!];
  if (!first || first.visited) return false;
  const start = run.currentNodeId ? run.map.nodes[run.currentNodeId]?.next ?? [] : run.map.layers[0] ?? [];
  if (!start.includes(path[0]!)) return false;
  for (let i = 1; i < path.length; i++) {
    if (!run.map.nodes[path[i - 1]!]?.next.includes(path[i]!)) return false;
  }
  return true;
};

/** Add a place to the plan: it extends the route, or starts a new one where it can't. */
export const extendPlan = (run: RunState, path: readonly string[], nodeId: string): string[] => {
  const at = path.indexOf(nodeId);
  if (at >= 0) return path.slice(0, at); // tapping a planned place drops it and what follows
  const last = path.at(-1);
  if (last && run.map.nodes[last]?.next.includes(nodeId)) return [...path, nodeId];
  return validPlan(run, [nodeId]) ? [nodeId] : [...path];
};

export interface PlanTotals {
  fights: number;
  infected: number;
  elites: number;
  events: number;
  rests: number;
  stores: number;
  coins: number;
}

export const planTotals = (base: Registry, run: RunState, path: readonly string[]): PlanTotals => {
  const t: PlanTotals = { fights: 0, infected: 0, elites: 0, events: 0, rests: 0, stores: 0, coins: 0 };
  for (const id of path) {
    const n = run.map.nodes[id];
    const info = placeInfo(base, run, id);
    if (!n || !info) continue;
    if (info.fight) t.fights += 1;
    if (info.infected) t.infected += 1;
    if (n.kind === 'elite') t.elites += 1;
    if (n.kind === 'event') t.events += 1;
    if (n.kind === 'rest') t.rests += 1;
    if (n.kind === 'store') t.stores += 1;
    t.coins += info.coins;
  }
  return t;
};

/** The plan's totals in a line, as the map's corner shows it. */
export const planLine = (t: PlanTotals): string => {
  const parts: string[] = [];
  if (t.fights) parts.push(`${t.fights} fight${t.fights > 1 ? 's' : ''}${t.infected ? `, ${t.infected} infected` : ''}`);
  if (t.elites) parts.push(`${t.elites} elite${t.elites > 1 ? 's' : ''}`);
  if (t.events) parts.push(`${t.events} event${t.events > 1 ? 's' : ''}`);
  if (t.rests) parts.push(`${t.rests} rest${t.rests > 1 ? 's' : ''}`);
  if (t.stores) parts.push(`${t.stores} store${t.stores > 1 ? 's' : ''}`);
  if (t.coins) parts.push(`about ${t.coins} coins`);
  return parts.join(' · ') || 'Nothing planned yet';
};
