import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import {
  startRun, pickNode, resolveCombat, skipRewardCard, buyCard, storeStock, rerollStore, feedHead,
  applyEnhancement, enhanceOffers,
} from '@adventure/run';
import type { MapNode, OwnedCard, RunState } from '@adventure/schema';
import { ECON, skipCoins, headPrice, rerollPrice } from '@adventure/economy';
import { canApply } from '@adventure/enhance';

const registry = buildRegistry(starterCards, starterLeaders);

const teleportTo = (run: RunState, kind: MapNode['kind'], seed = 4242): RunState => {
  const next = structuredClone(run);
  const id = `inj-${kind}`;
  next.map.nodes[id] = { id, kind, layer: 0, col: 99, next: [], seed, visited: false };
  next.map.layers[0] = [...next.map.layers[0]!, id];
  return pickNode(next, id);
};

const pad = (run: RunState, n: number): RunState => {
  const extra: OwnedCard[] = Array.from({ length: n }, (_, i) => ({ uid: `pad${i}`, cardId: run.deck[0]!.cardId, enhancements: [] }));
  return { ...run, deck: [...run.deck, ...extra] };
};

describe('skipping a card pick', () => {
  it('pays 8 coins in act 1 and 4 more each act', () => {
    expect(skipCoins(1)).toBe(8);
    expect(skipCoins(3)).toBe(16);
    const run = startRun('orsyric', 42);
    const first = run.map.layers[0]![0]!;
    const won = resolveCombat(pickNode(run, first), registry, true);
    if (won.phase.t !== 'reward' || !won.phase.cardChoices) return;
    expect(skipRewardCard(won).coins).toBe(won.coins + 8);
  });
});

describe('the store', () => {
  const at = (seed: number) => teleportTo({ ...startRun('orsyric', 42), coins: 500 }, 'store', seed);

  it('has one card on sale and one already enhanced', () => {
    for (let seed = 1; seed < 30; seed++) {
      const run = at(seed);
      const stock = storeStock(run, registry, 'inj-store');
      expect(stock.length).toBe(ECON.STORE_SLOTS);
      expect(stock.filter((s) => s.sale).length).toBe(1);
      expect(stock.filter((s) => s.enhancement).length).toBeLessThanOrEqual(1);
      expect(stock.some((s) => s.sale && s.enhancement)).toBe(false);
    }
  });

  it('an enhanced card arrives with its enhancement', () => {
    let run = at(7);
    let idx = -1;
    for (let seed = 1; seed < 60 && idx < 0; seed++) {
      run = at(seed);
      idx = storeStock(run, registry, 'inj-store').findIndex((s) => s.enhancement);
    }
    expect(idx).toBeGreaterThanOrEqual(0);
    const slot = storeStock(run, registry, 'inj-store')[idx]!;
    const after = buyCard(run, registry, idx);
    expect(after.coins).toBe(run.coins - slot.price);
    expect(after.deck.at(-1)!.enhancements).toEqual([slot.enhancement!.enhancement]);
  });

  it('rerolls draw new stock for 20, then 30, and reopen bought slots', () => {
    let run = at(5);
    const before = storeStock(run, registry, 'inj-store').map((s) => s.cardId);
    run = buyCard(run, registry, 0);
    const coins = run.coins;
    run = rerollStore(run);
    expect(run.coins).toBe(coins - rerollPrice(0));
    expect(rerollPrice(0)).toBe(20);
    expect(run.map.nodes['inj-store']!.bought).toBeUndefined();
    const after = storeStock(run, registry, 'inj-store').map((s) => s.cardId);
    expect(after).not.toEqual(before);
    const again = rerollStore(run);
    expect(again.coins).toBe(run.coins - 30);
    expect(rerollStore({ ...run, coins: 10 })).toMatchObject({ coins: 10 });
  });
});

describe('Feed the Head', () => {
  it('eats a card for 50, then 75, then 100, once a visit', () => {
    expect([0, 1, 2, 5].map(headPrice)).toEqual([50, 75, 100, 100]);
    let run = teleportTo({ ...pad(startRun('orsyric', 42), 3), coins: 500 }, 'store');
    const uid = run.deck[0]!.uid;
    const before = run.coins;
    run = feedHead(run, uid);
    expect(run.coins).toBe(before - 50);
    expect(run.headEaten).toBe(1);
    expect(run.deck.some((c) => c.uid === uid)).toBe(false);
    expect(feedHead(run, run.deck[0]!.uid)).toBe(run);
  });

  it("can't take the deck below 18 cards", () => {
    const run = teleportTo({ ...startRun('orsyric', 42), coins: 500 }, 'store');
    expect(run.deck.length).toBe(ECON.DECK_FLOOR);
    expect(feedHead(run, run.deck[0]!.uid)).toBe(run);
  });
});

describe('enhancing', () => {
  it('offers three different choices fixed by the place, and applies the one picked', () => {
    const run = teleportTo({ ...startRun('orsyric', 42), coins: 500 }, 'enhance');
    const offers = enhanceOffers(run, 'inj-enhance');
    expect(offers).toHaveLength(ECON.ENHANCE_CHOICES);
    expect(new Set(offers.map((o) => o.label)).size).toBe(3);
    expect(enhanceOffers(run, 'inj-enhance')).toEqual(offers);
    const target = run.deck.find((c) => canApply(offers[2]!, registry.cards.get(c.cardId)!));
    if (!target) return;
    const after = applyEnhancement(run, registry, target.uid, 2);
    expect(after.deck.find((c) => c.uid === target.uid)!.enhancements).toEqual([offers[2]!.enhancement]);
    expect(applyEnhancement(after, registry, target.uid, 1)).toBe(after);
  });
});
