import { describe, expect, it } from 'vitest';
import { blankState, testRegistry, unit, place } from '@engine/testkit';
import { applyEffects, applyTriggeredEffects } from '@engine/effects';
import type { GameEvent } from '@engine/events';

// Corpselock's signature (Stage 4): fill the bank to its capacity.
describe('bankMax', () => {
  const fire = (s: ReturnType<typeof blankState>, player: 0 | 1 = 0) => {
    const events: GameEvent[] = [];
    applyEffects(s, player, [{ kind: 'bankMax' }], [], undefined, events, testRegistry);
    return events;
  };

  it('fills the bank to its capacity', () => {
    const s = blankState();
    s.players[0].bankCap = 8;
    s.players[0].bank = 3;
    const events = fire(s);
    expect(s.players[0].bank).toBe(8);
    expect(events.filter((e) => e.t === 'bankStore')).toHaveLength(1);
  });

  it('does nothing to a full bank', () => {
    const s = blankState();
    s.players[0].bank = s.players[0].bankCap;
    expect(fire(s).filter((e) => e.t === 'bankStore')).toHaveLength(0);
  });

  it('never touches the opponent', () => {
    const s = blankState();
    fire(s, 0);
    expect(s.players[1].bank).toBe(0);
  });

  it('resolves from a triggered context, not just a cast', () => {
    const s = blankState();
    const u = unit({ owner: 0, attack: 1, hp: 2 });
    place(s, 0, 'ground1', u);
    const events: GameEvent[] = [];
    applyTriggeredEffects(s, u, [{ kind: 'bankMax' }], events, undefined, testRegistry);
    expect(s.players[0].bank).toBe(s.players[0].bankCap);
  });
});
