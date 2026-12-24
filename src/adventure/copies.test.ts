import { describe, expect, it } from 'vitest';
import { buildRegistry } from '@cards/registry';
import { parseCard } from '@cards/schema';
import { starterCards, starterLeaders } from '@cards/data/starter';
import { FOREST_COPIES, copiesForAct, copyCards, copyCardId, copyForNode } from '@adventure/data/copies';
import { buildFight } from '@adventure/encounters';
import { startRun } from '@adventure/run';

const base = buildRegistry(starterCards, starterLeaders);

describe('forest copies', () => {
  it('twelve copies, four an act, each with ten real cards and a real signature', () => {
    expect(FOREST_COPIES).toHaveLength(12);
    for (const act of [1, 2, 3] as const) expect(FOREST_COPIES.filter((c) => c.act === act)).toHaveLength(4);
    for (const c of FOREST_COPIES) {
      expect(new Set(c.cards).size, c.id).toBe(10);
      for (const id of c.cards) expect(base.cards.has(id), `${c.id}: ${id}`).toBe(true);
      expect(base.cards.has(c.signatureCardId), c.id).toBe(true);
    }
  });

  it('each act keeps the copies before it', () => {
    expect(copiesForAct(1)).toHaveLength(4);
    expect(copiesForAct(2)).toHaveLength(8);
    expect(copiesForAct(5)).toHaveLength(12);
  });

  it("the rule rewrites only the copy's own defs, never the base card", () => {
    const wolves = FOREST_COPIES.find((c) => c.id === 'copied-wolves')!;
    const defs = copyCards(base, wolves);
    const hound = defs.find((d) => d.id === copyCardId(wolves, 'blaze-hound'))!;
    expect(hound.type === 'unit' && hound.keywords.battleReady).toBe(true);
    const baseHound = base.cards.get('blaze-hound')!;
    expect(baseHound.type === 'unit' && baseHound.keywords.battleReady).toBeFalsy();
    for (const d of defs) expect(() => parseCard({ ...d, id: d.id })).not.toThrow();
  });

  it('only plain fights face a copy', () => {
    expect(copyForNode({ kind: 'combat', seed: 1 }, 1)).toBeTruthy();
    for (const kind of ['elite', 'trial', 'boss', 'event'] as const) expect(copyForNode({ kind, seed: 1 }, 1)).toBeUndefined();
  });

  it('a plain fight seats the copy and plays its rewritten cards', () => {
    const run = startRun('kedou', 3);
    const id = run.map.layers[0]![0]!;
    const { initial, enc, registry } = buildFight(base, run, id, 1);
    expect(enc.copy).toBeTruthy();
    const ids = [...initial.players[1].deck, ...initial.players[1].hand].map((c) => c.cardId);
    for (const cid of ids) if (!cid.startsWith('__')) expect(cid.startsWith(`copy:${enc.copy!.id}:`), cid).toBe(true);
    expect(registry.leaders.get(initial.players[1].leaderId)).toBeTruthy();
  });
});
