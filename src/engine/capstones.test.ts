/**
 * Adventure capstones that change engine rules for one player.
 */
import { describe, expect, it } from 'vitest';
import { resolveEndOfTurn } from '@engine/endOfTurn';
import { bankStartOfTurn, storeBank } from '@engine/bank';
import { blankState, place, unit } from '@engine/testkit';
import type { GameEvent } from '@engine/events';
import { processDeaths } from '@engine/effects';

describe('capstones', () => {
  it('Deep roots doubles every Growth gain', () => {
    const s = blankState();
    s.players[0].capstones = ['growthDouble'];
    place(s, 0, 'ground1', unit({ owner: 0, attack: 2, hp: 3, keywords: { growth: { attack: 1, hp: 1 } } }));
    resolveEndOfTurn(s, 0, []);
    const u = s.players[0].lanes.ground1.front!;
    expect(u.attack).toBe(4);
    expect(u.maxHp).toBe(5);
  });

  it('Overflow lets the bank hold up to twice its capacity', () => {
    const s = blankState();
    const me = s.players[0];
    me.bankCap = 4;
    me.bank = 0;
    storeBank(s, 0, 9, []);
    expect(me.bank).toBe(4);
    me.capstones = ['overflow'];
    storeBank(s, 0, 9, []);
    expect(me.bank).toBe(8);
  });

  it('Mana tide stores 1 at the start of each turn', () => {
    const s = blankState();
    const me = s.players[0];
    me.bankCap = 5;
    me.bank = 0;
    me.capstones = ['manaTide'];
    const events: GameEvent[] = [];
    bankStartOfTurn(s, 0, events);
    expect(me.bank).toBe(1);
  });

  it('Duo power stores 1 more for a borrowed rule, not for the leader’s own', () => {
    const s = blankState({ phase: 'main' });
    const me = s.players[0];
    me.bankCap = 9;
    me.bank = 0;
    me.bankPowers = ['faithful'];
    for (const l of ['ground1', 'ground2'] as const) place(s, 0, l, unit({ owner: 0, attack: 1, hp: 1 }));
    bankStartOfTurn(s, 0, []);
    expect(me.bank).toBe(1);
    me.bank = 0;
    me.capstones = ['duo'];
    bankStartOfTurn(s, 0, []);
    expect(me.bank).toBe(2);
    me.bank = 0;
    me.bankPowers = [];
    me.bankAbility = 'faithful';
    bankStartOfTurn(s, 0, []);
    expect(me.bank).toBe(1);
  });

  it('Echoes fires every Kamikaze twice', () => {
    const hit = (flags?: string[]): number => {
      const s = blankState({ phase: 'main' });
      s.players[1].leaderHp = 20;
      if (flags) s.players[0].capstones = flags;
      const u = unit({ owner: 0, attack: 1, hp: 1, keywords: { kamikaze: { kind: 'damage', amount: 2, target: 'leader' } } });
      place(s, 0, 'ground1', u);
      s.players[0].lanes.ground1.front!.hp = 0;
      processDeaths(s, []);
      return 20 - s.players[1].leaderHp;
    };
    expect(hit(['retrigger'])).toBe(2 * hit());
    expect(hit()).toBeGreaterThan(0);
  });
});
