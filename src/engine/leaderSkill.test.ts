import { describe, expect, it } from 'vitest';
import { starterLeaders } from '@cards/data/starter';
import type { HeroPower } from '@cards/schema';
import { applyAction, legalActions } from '@engine/engine';
import { blankState, testRegistry } from '@engine/testkit';
import { canUseSkill, isRepeatableSkill, skillCastsAvailable } from '@engine/leaderSkill';

const pipSkill: HeroPower = { name: 'Zap', cost: { energy: 0, pips: 2 }, effects: [{ kind: 'damage', amount: 1 }] };

describe('Leader Skill', () => {
  it('the 13 standard leaders have no skill button: the bank is their skill', () => {
    for (const l of starterLeaders) {
      expect(l.heroPower, l.id).toBeUndefined();
      expect(l.bank.capacity, l.id).toBeGreaterThan(0);
      expect(l.bank.ability, l.id).toBeTruthy();
    }
  });

  it('a no-pip skill (the test leader) is once per turn and paid in Manna', () => {
    const s = blankState();
    s.players[0].energy = 3;
    const cast = { type: 'heroPower' as const, targets: [{ kind: 'leader' as const, player: 1 as const }] };
    const first = applyAction(testRegistry, s, cast);
    expect(first.events.some((e) => e.t === 'error')).toBe(false);
    expect(first.state.players[0].energy).toBe(2);
    expect(legalActions(testRegistry, first.state).some((a) => a.type === 'heroPower')).toBe(false);
  });

  it('a pip skill is paid from the bank only and repeats while it can pay', () => {
    const p = { ...blankState().players[0], bank: 5, energy: 10 };
    expect(isRepeatableSkill(pipSkill)).toBe(true);
    expect(canUseSkill(p, pipSkill).ok).toBe(true);
    expect(skillCastsAvailable(p, pipSkill)).toBe(2);
    expect(canUseSkill({ ...p, bank: 1 }, pipSkill).ok).toBe(false); // no Manna fallback
    expect(skillCastsAvailable(p, undefined)).toBe(0);
  });
});
