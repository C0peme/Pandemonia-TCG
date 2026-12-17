import { describe, expect, it } from 'vitest';
import { canAfford, payCost, settleCost } from '@engine/energy';
import { costSchema } from '@cards/schema';
import { blankState } from '@engine/testkit';
import type { PlayerState } from '@engine/types';

const player = (energy: number, bank = 0, extra: Partial<PlayerState> = {}): PlayerState => ({
  ...blankState().players[0],
  energy,
  bank,
  bankCap: 8,
  ...extra,
});

describe('canAfford', () => {
  it('checks plain Manna', () => {
    expect(canAfford(player(3), { energy: 3 }).ok).toBe(true);
    expect(canAfford(player(2), { energy: 3 }).ok).toBe(false);
  });

  it('pays pips from the bank, then Manna for the shortfall', () => {
    expect(canAfford(player(3, 2), { energy: 3, pips: 2 }).ok).toBe(true);
    expect(canAfford(player(3, 1), { energy: 3, pips: 2 }).ok).toBe(false); // 1 short, no Manna left
    expect(canAfford(player(4, 1), { energy: 3, pips: 2 }).ok).toBe(true);
    expect(canAfford(player(0, 1), { energy: 0, pips: 1 }).ok).toBe(true); // bank alone
  });

  it('names the Manna needed when it fails', () => {
    expect(canAfford(player(2, 1), { energy: 3, pips: 2 }).reason).toBe('Need 4 Manna, have 2');
  });
});

describe('payCost', () => {
  it('takes pips from the bank first', () => {
    const after = payCost(player(5, 2), { energy: 2, pips: 3 });
    expect(after.bank).toBe(0);
    expect(after.energy).toBe(2);
  });

  it('with Save the bank on, takes pips from Manna first', () => {
    const after = payCost(player(5, 2, { bankSave: true }), { energy: 2, pips: 2 });
    expect(after.bank).toBe(2);
    expect(after.energy).toBe(1);
    // Manna runs out: the bank covers what's left.
    const short = payCost(player(3, 2, { bankSave: true }), { energy: 2, pips: 2 });
    expect(short.energy).toBe(0);
    expect(short.bank).toBe(1);
  });

  it("Corpselock's bank pays the whole cost after Manna runs out", () => {
    const corpselock = player(2, 5, { bankAbility: 'spreadingCancer' });
    expect(canAfford(corpselock, { energy: 4, pips: 1 }).ok).toBe(true);
    const after = payCost(corpselock, { energy: 4, pips: 1 });
    expect(after.energy).toBe(0);
    expect(after.bank).toBe(2);
    expect(settleCost(corpselock, { energy: 6, pips: 2 }).energy).toBeLessThan(0);
  });
});

describe('cost schema', () => {
  it('reads an old element cost as plain pips', () => {
    expect(costSchema.parse({ energy: 2, elements: [{ type: 'fire', amount: 1 }, { type: 'water', amount: 2 }] })).toEqual({ energy: 2, pips: 3 });
    expect(costSchema.parse({ energy: 2 })).toEqual({ energy: 2 });
  });
});
