/**
 * The Manna bank: one pool per leader, its capacity, and each leader's bank rules
 * (stored, held, full / burst). See bank.ts and bankAbilities.ts.
 */
import { describe, expect, it } from 'vitest';
import { starterDecks, starterRegistry as reg } from '@cards/data/starter';
import { validateDeck } from '@cards/registry';
import { applyAction, legalActions } from '@engine/engine';
import { BANK_LEFTOVER_MAX, initialBank, refreshBankAuras } from '@engine/bank';
import { initGame } from '@engine/setup';
import { blankState, place, unit } from '@engine/testkit';
import type { GameState, PlayerId } from '@engine/types';

/** A blank board with both seats taken by starter leaders. */
const seated = (a: string, b = 'kedou', over: Partial<GameState> = {}): GameState => {
  const s = blankState({ round: 2, ...over });
  for (const [p, id] of [[0, a], [1, b]] as const) {
    const l = reg.leaders.get(id)!;
    s.players[p].leaderId = id;
    s.players[p].leaderHp = l.hp;
    s.players[p].leaderMaxHp = l.hp;
    s.players[p].signatureCardId = l.signatureCardId;
    Object.assign(s.players[p], initialBank(l.bank));
  }
  return s;
};

const act = (s: GameState, a: Parameters<typeof applyAction>[2]) => {
  const r = applyAction(reg, s, a);
  const err = r.events.find((e) => e.t === 'error');
  if (err) throw new Error(`action failed: ${JSON.stringify(err)}`);
  return r;
};

const allUnits = (s: GameState, p: PlayerId) =>
  (['heights', 'ground1', 'ground2', 'water'] as const).flatMap((l) => [s.players[p].lanes[l].front, s.players[p].lanes[l].back].filter(Boolean));

describe('the bank', () => {
  it("every leader's capacity matches the Dec 17 table", () => {
    const caps = Object.fromEntries([...reg.leaders.values()].map((l) => [l.id, l.bank.capacity]));
    expect(caps).toEqual({
      kedou: 4, cleath: 6, orsyric: 3, aleph: 3, phantom: 4, screyera: 5, ringleader: 5,
      corpselock: 8, johnpork: 6, autopus: 6, eksana: 6, noctua: 6, naife: 5,
      saltmother: 6, clefiuscardenas: 5,
    });
  });

  it('stores up to 2 leftover Manna at the end of the turn, and loses the rest', () => {
    const s = seated('kedou');
    s.players[0].energy = 7;
    s.players[0].bank = 1;
    const { state, events } = act(s, { type: 'endTurn' });
    expect(state.players[0].bank).toBe(1 + BANK_LEFTOVER_MAX);
    expect(events.some((e) => e.t === 'bankStore' && e.player === 0)).toBe(true);
  });

  it('Save the bank pays pips with Manna first', () => {
    const s = seated('orsyric');
    expect(act(s, { type: 'setBankSave', save: true }).state.players[0].bankSave).toBe(true);
    // Not offered as a legal action: it is a setting, not a move the AI searches.
    expect(legalActions(reg, s).some((a) => a.type === 'setBankSave')).toBe(false);
  });

  it('held-level leaders start with Save the bank on', () => {
    for (const id of ['cleath', 'ringleader', 'noctua']) expect(initialBank(reg.leaders.get(id)!.bank).bankSave, id).toBe(true);
    expect(initialBank(reg.leaders.get('kedou')!.bank).bankSave).toBeUndefined();
  });
});

describe('Kedou: Banked Heat and Flame Seed', () => {
  it('stores 1 per burning or poisoned enemy at the end of the turn', () => {
    const s = seated('kedou');
    place(s, 1, 'ground1', unit({ owner: 1, hp: 5, status: { burn: 1 } }));
    place(s, 1, 'ground2', unit({ owner: 1, hp: 5, status: { poisoned: 1 } }));
    place(s, 1, 'water', unit({ owner: 1, hp: 5 }));
    expect(act(s, { type: 'endTurn' }).state.players[0].bank).toBe(2);
  });

  it('when full, spends 4 and burns every enemy unit', () => {
    const s = seated('kedou');
    s.players[0].bank = 3;
    s.players[0].energy = 1;
    place(s, 1, 'ground1', unit({ owner: 1, hp: 5 }));
    place(s, 1, 'ground2', unit({ owner: 1, hp: 5 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst' && e.name === 'Flame Seed')).toBe(true);
    expect(state.players[0].bank).toBe(0);
    for (const u of allUnits(state, 1)) expect(u!.status.burn ?? 0).toBe(3);
  });
});

describe('Orsyric: Psychic Whip and Overload', () => {
  it('stores 1 when his unit hits the enemy leader', () => {
    const s = seated('orsyric');
    place(s, 0, 'ground1', unit({ owner: 0, attack: 2, hp: 2 }));
    const { state } = act(s, { type: 'endTurn' });
    expect(state.players[1].leaderHp).toBe(28);
    expect(state.players[0].bank).toBe(1);
  });

  it('when full, spends 2: Orsyric takes 2, every enemy unit and the enemy leader take 1', () => {
    const s = seated('orsyric');
    s.players[0].bank = 2;
    place(s, 0, 'ground1', unit({ owner: 0, attack: 2, hp: 2 }));
    place(s, 1, 'ground2', unit({ owner: 1, attack: 0, hp: 3 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.filter((e) => e.t === 'bankBurst')).toHaveLength(1);
    expect(state.players[0].leaderHp).toBe(28);
    expect(state.players[1].leaderHp).toBe(27); // 2 from the hit, 1 from Overload
    expect(state.players[1].lanes.ground2.front?.hp).toBe(2);
    expect(state.players[0].bank).toBe(1);
  });

  it('never fires when it would kill him', () => {
    const s = seated('orsyric');
    s.players[0].bank = 2;
    s.players[0].leaderHp = 2;
    place(s, 0, 'ground1', unit({ owner: 0, attack: 1, hp: 2 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst')).toBe(false);
    expect(state.players[0].leaderHp).toBe(2);
    expect(state.players[0].bank).toBe(3); // waits, full
  });
});

describe('Phantom: Adoration and Mask Flip', () => {
  it('stores 1 when an enemy is Frozen, but not from Masking', () => {
    const s = seated('phantom');
    s.round = 3;
    s.players[0].energy = 5;
    place(s, 1, 'ground1', unit({ owner: 1, hp: 5 }));
    place(s, 0, 'ground2', unit({ owner: 0, hp: 5 }));
    s.players[0].hand = [{ iid: 'mask', cardId: 'sig-deep-freeze' }];
    const ally = s.players[0].lanes.ground2.front!.iid;
    const r = act(s, { type: 'playSpell', iid: 'mask', targets: [{ kind: 'unit', iid: ally }] });
    expect(r.state.players[1].lanes.ground1.front!.status.freeze ?? 0).toBeGreaterThan(0);
    expect(r.state.players[0].bank).toBe(0);
  });

  it('a burst filled on the opponent\'s turn waits for Phantom\'s next turn', () => {
    // Phantom (seat 1) fills during seat 0's turn: the Mask Flip choice is held, then asked.
    const s = seated('kedou', 'phantom');
    s.players[1].bank = 3;
    place(s, 1, 'ground1', unit({ owner: 1, hp: 5 }));
    place(s, 0, 'ground1', unit({ owner: 0, hp: 5 }));
    s.players[0].energy = 3;
    s.players[0].hand = [{ iid: 'sp', cardId: 'sig-deep-freeze' }];
    // Freeze from a non-Masking source: use a plain applyStatus through the debug of a unit.
    s.players[0].lanes.ground1.front!.status.freeze = 0;
    const next = structuredClone(s);
    // Simulate Phantom's bank filling by a store during seat 0's turn.
    // The burst already spent the full bank; only its choice waits.
    next.players[1].bank = 0;
    next.deferred = [{ player: 1, sourceIid: 'bank:1', kind: 'status', status: 'sleep', scope: 'enemy', noBankStore: true, label: 'Mask Flip: Sleep' }];
    const { state } = act(next, { type: 'endTurn' });
    expect(state.active).toBe(1);
    expect(state.pending?.[0]?.label).toBe('Mask Flip: Sleep');
    expect(state.deferred).toBeUndefined();
    const after = act(state, { type: 'resolvePending', targetIid: state.players[0].lanes.ground1.front!.iid }).state;
    expect(after.players[0].lanes.ground1.front!.status.sleep ?? 0).toBeGreaterThan(0);
    expect(after.players[1].bank).toBe(0); // Mask Flip's statuses store nothing
  });
});

describe('Aleph: Perfectionist', () => {
  it('when full, doubles the next unit played', () => {
    const s = seated('aleph');
    // Perfectionist already burst: the bank is spent and the next unit is marked.
    s.players[0].bank = 0;
    s.players[0].doubleNext = true;
    s.players[0].energy = 5;
    s.players[0].hand = [{ iid: 'u1', cardId: 'field-mouse' }];
    const def = reg.cards.get('field-mouse')!;
    const { state } = act(s, { type: 'playUnit', iid: 'u1', lane: 'ground1' });
    const u = state.players[0].lanes.ground1.front!;
    expect(def.type).toBe('unit');
    if (def.type !== 'unit') return;
    expect(u.attack).toBe(def.attack * 2);
    expect(u.maxHp).toBe(def.hp * 2);
    expect(state.players[0].doubleNext).toBeUndefined();
  });
});

describe('Ring Leader: House Edge, Sleight of Hand and the optional leader-unit', () => {
  it('gives the strongest unit +1 attack per 3 banked, lost again when spent', () => {
    const s = seated('ringleader');
    place(s, 0, 'ground1', unit({ owner: 0, attack: 3, hp: 3 }));
    place(s, 0, 'ground2', unit({ owner: 0, attack: 1, hp: 3 }));
    s.players[0].bank = 3;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.attack).toBe(4);
    expect(s.players[0].lanes.ground2.front!.attack).toBe(1);
    s.players[0].bank = 2;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.attack).toBe(3);
  });

  it('only Ring Leader may run Incarnate, at one copy', () => {
    const guardian = starterDecks.find((d) => d.leaderId === 'ringleader')!;
    expect(validateDeck(reg, guardian).ok).toBe(true);
    const stolen = { ...guardian, leaderId: 'kedou' };
    expect(validateDeck(reg, stolen).errors.some((e) => e.includes('ringleader-avatar'))).toBe(true);
    // Two copies, with another card trimmed so the deck stays at 40.
    const trim = guardian.cards.find((c) => c.cardId !== 'ringleader-avatar' && c.count > 1)!.cardId;
    const two = {
      ...guardian,
      cards: guardian.cards.map((c) =>
        c.cardId === 'ringleader-avatar' ? { ...c, count: 2 } : c.cardId === trim ? { ...c, count: c.count - 1 } : c,
      ),
    };
    expect(validateDeck(reg, two).errors.some((e) => e.includes('At most 1'))).toBe(true);
  });

  it('starts Incarnate on the board only when the deck has it', () => {
    const guardian = starterDecks.find((d) => d.leaderId === 'ringleader')!;
    const without = { ...guardian, cards: guardian.cards.filter((c) => c.cardId !== 'ringleader-avatar').concat([{ cardId: 'field-mouse', count: 1 }]) };
    const other = starterDecks.find((d) => d.leaderId !== 'ringleader')!;
    const has = (deck: typeof guardian) => {
      const st = initGame({ registry: reg, decks: [deck, other], seed: 3 });
      return allUnits(st, 0).some((u) => u!.isLeaderUnit);
    };
    expect(has(guardian)).toBe(true);
    expect(has(without as typeof guardian)).toBe(false);
  });

  it('Core Component falls back to the strongest unit with no leader-unit', () => {
    const s = seated('ringleader');
    s.players[0].energy = 3;
    place(s, 0, 'ground1', unit({ owner: 0, attack: 4, hp: 3 }));
    place(s, 0, 'ground2', unit({ owner: 0, attack: 1, hp: 3 }));
    s.players[0].hand = [{ iid: 'cc', cardId: 'sig-incarnate' }];
    const { state } = act(s, { type: 'playSpell', iid: 'cc', targets: [] });
    const strong = state.players[0].lanes.ground1.front!;
    expect(strong.keywords.pierce).toBe(true);
    expect(strong.shield ?? 0).toBeGreaterThan(0);
    expect(state.players[0].lanes.ground2.front!.keywords.pierce).toBeFalsy();
  });
});

describe('Corpselock: Spreading Cancer and Stage 4', () => {
  it('stores half the bank (rounded down) at the start of his turn', () => {
    const s = seated('kedou', 'corpselock');
    s.players[1].bank = 5;
    expect(act(s, { type: 'endTurn' }).state.players[1].bank).toBe(7);
  });

  it('Stage 4 fills the bank to its capacity', () => {
    const s = seated('corpselock');
    s.players[0].energy = 2;
    s.players[0].hand = [{ iid: 'st', cardId: 'sig-overflow' }];
    expect(act(s, { type: 'playSpell', iid: 'st', targets: [] }).state.players[0].bank).toBe(8);
  });

  it('his bank pays whole costs, not just pips', () => {
    const s = seated('corpselock');
    s.players[0].energy = 0;
    s.players[0].bank = 4;
    s.players[0].hand = [{ iid: 'u1', cardId: 'field-mouse' }];
    const cost = reg.cards.get('field-mouse')!.cost;
    const { state } = act(s, { type: 'playUnit', iid: 'u1', lane: 'ground1' });
    expect(state.players[0].bank).toBe(4 - cost.energy - (cost.pips ?? 0));
  });
});

describe('John Pork: Hydra Feeds and Ritual Day', () => {
  it('every 3 Manna stored makes the opponent forget a card', () => {
    const s = seated('johnpork');
    s.players[0].energy = 2;
    s.players[0].bankTally = 2; // 2 already counted toward the next forget
    s.players[1].deck = [{ iid: 'a', cardId: 'v0' }, { iid: 'b', cardId: 'v0' }, { iid: 'c', cardId: 'v0' }];
    const { state } = act(s, { type: 'endTurn' });
    // 2 stored makes 4 counted: one forgotten (1 left toward the next), then the opponent draws one.
    expect(state.players[1].deck.length).toBe(1);
    expect(state.players[0].bank).toBe(2);
    expect(state.players[0].bankTally).toBe(1);
  });
});

describe('Autopus: Techtacles', () => {
  it('stores 1 when his unit dies, and when full summons two Techtacles', () => {
    const s = seated('autopus');
    s.players[0].bank = 5;
    place(s, 0, 'ground1', unit({ owner: 0, attack: 0, hp: 1 }));
    place(s, 1, 'ground1', unit({ owner: 1, attack: 3, hp: 3 }));
    // Opponent's turn: their unit kills Autopus's.
    s.active = 1;
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst' && e.player === 0)).toBe(true);
    const tentacles = allUnits(state, 0).filter((u) => u!.cardId === 'critter-elite');
    expect(tentacles).toHaveLength(2);
  });
});

describe('Noctua: Gather and Artificer\'s Echo', () => {
  it('at 1 or more banked, buffs on her units give +1 health more', () => {
    const s = seated('noctua');
    place(s, 0, 'ground1', unit({ owner: 0, attack: 1, hp: 2 }));
    s.players[0].bank = 1;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.bankEcho).toBe(true);
    s.players[0].bank = 0;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.bankEcho).toBeUndefined();
  });
});

describe('Naife: Shell Step and Every Engraving', () => {
  it('every 6 stored moves an enemy unit, Water included; when full, every drowning enemy takes 2', () => {
    const s = seated('naife');
    s.players[0].bank = 3;
    s.players[0].bankTally = 4;
    s.players[0].energy = 2;
    place(s, 1, 'ground1', unit({ owner: 1, attack: 2, hp: 5 }));
    place(s, 1, 'water', unit({ owner: 1, attack: 0, hp: 2 }));
    s.players[1].lanes.water.front!.status.drowning = true;
    s.round = 1; // no combat, so the end of turn is just the store
    const { state } = act(s, { type: 'endTurn' });
    // Storing 2 filled the bank (Every Engraving fired) and made 6 counted (one Shell Step).
    expect(state.players[0].bank).toBe(0);
    expect(state.players[1].lanes.water.front).toBeUndefined(); // the drowning 2-health unit died
    expect(state.players[1].lanes.ground1.front!.hp).toBe(5);
    expect(state.pending!.map((p) => p.kind)).toEqual(['move']);
    const foe = state.players[1].lanes.ground1.front!.iid;
    expect(legalActions(reg, state).some((x) => x.type === 'resolvePending' && x.toLane === 'water')).toBe(true);
    const cur = act(state, { type: 'resolvePending', targetIid: foe, toLane: 'water' }).state;
    expect(cur.players[1].lanes.water.front?.iid).toBe(foe);
    expect(cur.players[1].lanes.water.front?.status.drowning).toBeTruthy();
    expect(cur.active).toBe(1);
  });
});

describe('Cleath: Grindstone and Repair and Sharpen', () => {
  it('gives health at 3 and 5 banked, double for Taunt units', () => {
    const s = seated('cleath');
    place(s, 0, 'ground1', unit({ owner: 0, attack: 1, hp: 2 }));
    place(s, 0, 'ground2', unit({ owner: 0, attack: 1, hp: 2, keywords: { taunt: true } }));
    s.players[0].bank = 5;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.maxHp).toBe(4);
    expect(s.players[0].lanes.ground2.front!.maxHp).toBe(6);
    s.players[0].bank = 3;
    refreshBankAuras(s);
    expect(s.players[0].lanes.ground1.front!.maxHp).toBe(3);
  });

  it('when full at the end of his turn, the most damaged unit gets Shield 1 and +1 attack', () => {
    const s = seated('cleath');
    s.round = 1;
    s.players[0].bank = 6;
    const hurt = unit({ owner: 0, attack: 1, hp: 4 });
    hurt.hp = 1;
    place(s, 0, 'ground1', hurt);
    const { state } = act(s, { type: 'endTurn' });
    expect(state.players[0].lanes.ground1.front!.shield ?? 0).toBeGreaterThan(0);
    expect(state.players[0].lanes.ground1.front!.attack).toBe(2);
  });
});

describe('Eksana: Bounty and Exploit', () => {
  it('stores 1 when Spike lands, and when full gives every enemy unit -1/-1', () => {
    const s = seated('eksana');
    s.players[0].bank = 5;
    s.players[0].energy = 1;
    s.round = 1;
    place(s, 1, 'ground1', unit({ owner: 1, attack: 3, hp: 3 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst' && e.name === 'Exploit')).toBe(true);
    expect(state.players[1].lanes.ground1.front!.attack).toBe(2);
    expect(state.players[1].lanes.ground1.front!.hp).toBe(2);
  });
});

describe('Screyera: Watchful Eye and Price of Sight', () => {
  it('stores 1 per Foundation at the start of her turn; when full, draws 2', () => {
    const s = seated('kedou', 'screyera');
    s.players[1].bank = 4;
    s.players[1].deck = [{ iid: 'a', cardId: 'v0' }, { iid: 'b', cardId: 'v0' }, { iid: 'c', cardId: 'v0' }, { iid: 'd', cardId: 'v0' }];
    place(s, 1, 'ground1', { ...unit({ owner: 1, attack: 1, hp: 3 }), foundation: { cardId: 'v0' } as never });
    const before = s.players[1].hand.length;
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst' && e.name === 'Price of Sight')).toBe(true);
    expect(state.players[1].hand.length).toBe(before + 3); // turn draw + 2
  });
});

describe('Salt Mother: The faithful gather and Judgement of Salt', () => {
  it('stores 1 for every 2 of her units at the start of her turn; when full, hits every enemy for 1 per unit, at most 3', () => {
    const s = seated('kedou', 'saltmother');
    s.players[1].bank = 4;
    for (const l of ['heights', 'ground1', 'ground2'] as const) place(s, 1, l, unit({ owner: 1, attack: 0, hp: 5 }));
    // A Foundation standing alone counts as one of the faithful.
    s.players[1].lanes.water.standaloneFoundation = unit({ owner: 1, attack: 0, hp: 5, cardId: 'salt-pillar' });
    place(s, 0, 'heights', unit({ owner: 0, attack: 0, hp: 2 }));
    place(s, 0, 'ground1', unit({ owner: 0, attack: 0, hp: 4 }));
    const hp0 = s.players[0].leaderHp;
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankStore' && e.player === 1 && e.amount === 2)).toBe(true);
    expect(events.some((e) => e.t === 'bankBurst' && e.name === 'Judgement of Salt')).toBe(true);
    // 4 bodies: 3 damage (the most it deals) to each enemy unit and the enemy leader.
    expect(state.players[0].lanes.heights.front).toBeUndefined();
    expect(state.players[0].lanes.ground1.front!.hp).toBe(1);
    expect(state.players[0].leaderHp).toBe(hp0 - 3);
    expect(state.players[1].bank).toBe(0);
  });

  it('waits, full, while none of her units stand', () => {
    const s = seated('kedou', 'saltmother');
    s.players[1].bank = 6;
    place(s, 0, 'heights', unit({ owner: 0, attack: 0, hp: 2 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'bankBurst' && e.player === 1)).toBe(false);
    expect(state.players[1].bank).toBe(6);
  });
});

describe('Clefius and Cardenas: Stress and Desperate Melody', () => {
  it('stores 1 when a Brittle unit of theirs spends itself; when full, every unit gets +1/+1 and a Hard Worker joins', () => {
    const s = seated('clefiuscardenas');
    s.players[0].bank = 4;
    place(s, 0, 'ground1', unit({ owner: 0, attack: 1, hp: 3, keywords: { brittle: true } }));
    place(s, 0, 'ground2', unit({ owner: 0, attack: 0, hp: 2 }));
    place(s, 1, 'ground1', unit({ owner: 1, attack: 0, hp: 5 }));
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'unitDestroyed' && e.spent)).toBe(true);
    expect(events.some((e) => e.t === 'bankBurst' && e.name === 'Desperate Melody')).toBe(true);
    const miner = state.players[0].lanes.ground2.front!;
    expect([miner.attack, miner.hp]).toEqual([1, 3]);
    expect(allUnits(state, 0).filter((u) => u!.cardId === 'hard-worker')).toHaveLength(1);
    expect(state.players[0].bank).toBe(1);
  });

  it('does not store when a unit that did not spend itself dies', () => {
    const s = seated('clefiuscardenas');
    place(s, 0, 'ground1', unit({ owner: 0, attack: 0, hp: 1 }));
    place(s, 1, 'ground1', unit({ owner: 1, attack: 3, hp: 3 }));
    s.active = 1;
    const { state, events } = act(s, { type: 'endTurn' });
    expect(events.some((e) => e.t === 'unitDestroyed' && e.owner === 0 && !e.spent)).toBe(true);
    expect(state.players[0].bank).toBe(0);
  });
});

describe('borrowed powers (Adventure: Copper Mech and rogue Black Ichor)', () => {
  it("a power adds another leader's stored rule to the bank, not its burst", () => {
    const s = seated('kedou');
    s.players[0].bankPowers = ['techtacles']; // Spare Parts: store 1 when one of your units dies
    place(s, 0, 'ground1', unit({ owner: 0, attack: 0, hp: 1 }));
    place(s, 1, 'ground1', unit({ owner: 1, attack: 3, hp: 3 }));
    s.active = 1;
    const { state } = act(s, { type: 'endTurn' });
    expect(state.players[0].bank).toBe(1);
    // Kedou's own burst is still Flame Seed: no Techtacles appear.
    expect(allUnits(state, 0).some((u) => u!.cardId === 'critter-elite')).toBe(false);
  });
});
