import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { starterCards, starterLeaders } from '@cards/data/starter';
import {
  applyHeroUpgrades, applicableUpgrades, leaderUpgrade, hasUnique,
  heroStateMods, applyHeroModsToState, LEADER_UPGRADES, MAX_DEEPEN,
} from '@adventure/hero';
import { ADVENTURE_STARTERS } from '@adventure/data/starters';
import { initGame } from '@engine/setup';
import { starterDecks } from '@cards/data/starter';
import type { Leader } from '@cards/schema';

const base = buildRegistry(starterCards, starterLeaders);
const leader = (id: string): Leader => base.leaders.get(id)!;
const freshState = () => initGame({ registry: base, decks: [starterDecks[1]!, starterDecks[3]!], seed: 1 });

describe('LEADER_UPGRADES coverage', () => {
  it('gives every playable leader exactly one unique, a bank dial', () => {
    for (const l of starterLeaders) {
      if (!ADVENTURE_STARTERS[l.id]) continue;
      const up = LEADER_UPGRADES[l.id];
      expect(up, `no unique upgrade for ${l.id}`).toBeTruthy();
      expect(up!.bank, `${l.id} has no bank dial`).toBeTruthy();
      expect(applicableUpgrades(l.id, [])).toContain('unique');
    }
  });

  it('offers the unique only until taken, and Deepen at most twice', () => {
    expect(applicableUpgrades('orsyric', [])).toEqual(['unique', 'attune']);
    const taken = applicableUpgrades('orsyric', [{ kind: 'unique' }]);
    expect(taken).not.toContain('unique');
    expect(taken).toContain('attune');
    const two = Array.from({ length: MAX_DEEPEN }, () => ({ kind: 'attune', element: 'fire' }) as const);
    expect(applicableUpgrades('orsyric', two)).not.toContain('attune');
  });

  it('has no unique for an unknown leader, but still allows Deepen', () => {
    expect(leaderUpgrade('nope')).toBeUndefined();
    expect(applicableUpgrades('nope', [])).toEqual(['attune']);
  });
});

describe('applyHeroUpgrades', () => {
  it('leaves the registry leader alone (the dial lives on the opening state)', () => {
    const l = leader('orsyric');
    expect(applyHeroUpgrades(l, [])).toBe(l);
    expect(applyHeroUpgrades(l, [{ kind: 'unique' }])).toBe(l);
  });
});

describe('unique bank dials', () => {
  it('a burst leader holds 1 less, so the burst comes sooner', () => {
    const state = freshState(); // seat 0 is Orsyric
    const before = state.players[0].bankCap;
    applyHeroModsToState(state, heroStateMods('orsyric', [{ kind: 'unique' }]));
    expect(state.players[0].bankCap).toBe(before - 1);
  });

  it('a held-level leader starts each fight with Manna stored', () => {
    const state = freshState();
    state.players[0].bankCap = 6;
    applyHeroModsToState(state, heroStateMods('cleath', [{ kind: 'unique' }]));
    expect(state.players[0].bank).toBe(3);
  });

  it('Corpselock holds 2 more', () => {
    expect(heroStateMods('corpselock', [{ kind: 'unique' }]).bankCapDelta).toBe(2);
  });

  it('does nothing until the unique is owned', () => {
    const mods = heroStateMods('orsyric', []);
    expect([mods.bankCapDelta, mods.startBank]).toEqual([0, 0]);
  });
});

describe('heroStateMods', () => {
  it('turns each attune into a +1 cap delta for its own element', () => {
    const mods = heroStateMods('orsyric', [
      { kind: 'attune', element: 'fire' },
      { kind: 'attune', element: 'fire' },
      { kind: 'attune', element: 'water' },
    ]);
    expect(mods.elementCapDeltas).toEqual([
      { element: 'fire', amount: 1 },
      { element: 'fire', amount: 1 },
      { element: 'water', amount: 1 },
    ]);
  });

  it("carries a unique's cost discount only once the unique is bought", () => {
    expect(heroStateMods('naife', []).costMods).toEqual({});
    expect(heroStateMods('naife', [{ kind: 'unique' }]).costMods).toEqual({ environment: -1 });
    // A leader whose unique is only a bank dial contributes no cost mods.
    expect(heroStateMods('kedou', [{ kind: 'unique' }]).costMods).toEqual({});
  });

  it('applies caps and discounts to the player seat only', () => {
    const state = freshState();
    const beforeFire = state.players[0].bankCap;
    const oppFire = state.players[1].bankCap;
    applyHeroModsToState(state, heroStateMods('naife', [{ kind: 'unique' }, { kind: 'attune', element: 'fire' }]));
    // A Deepen widens the one bank by 1 and Naife's dial takes 1 off again.
    expect(state.players[0].bankCap).toBe(beforeFire);
    // The discount lives on the PERSISTENT costBase so it survives turn-end (the bug it
    // fixes was a one-turn-only discount when it lived on costMods).
    expect(state.players[0].costBase?.environment).toBe(-1);
    expect(state.players[0].costMods.environment).toBe(0); // temporary lane untouched
    expect(state.players[1].bankCap).toBe(oppFire); // opponent untouched
    expect(state.players[1].costBase?.environment ?? 0).toBe(0);
  });

  it('stacks repeated attunes on the same element', () => {
    const state = freshState();
    const before = state.players[0].bankCap;
    applyHeroModsToState(state, heroStateMods('phantom', [
      { kind: 'attune', element: 'water' },
      { kind: 'attune', element: 'water' },
    ]));
    expect(state.players[0].bankCap).toBe(before + 2);
  });
});

describe('hasUnique', () => {
  it('detects the one-time unique among attunes', () => {
    expect(hasUnique([])).toBe(false);
    expect(hasUnique([{ kind: 'attune', element: 'fire' }])).toBe(false);
    expect(hasUnique([{ kind: 'attune', element: 'fire' }, { kind: 'unique' }])).toBe(true);
  });
});
