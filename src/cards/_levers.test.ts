import { describe, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { starterCards, starterLeaders, starterDecks } from '@cards/data/starter';
import { buildRegistry } from '@cards/registry';
import { parseCard, type Deck, type Leader } from '@cards/schema';
import { simulateGame } from '@engine/sim';
import type { PlayerId } from '@engine/types';
import { BANK_ABILITIES } from '@engine/bankAbilities';

/**
 * Lever study: which part of a leader makes it win? For each leader, the same games are
 * replayed with one lever neutralised, against the 12 unchanged opponents:
 *   base     – as shipped
 *   cap5     – bank capacity set to 5 (the default)
 *   noSkill  – bank rules removed
 *   noMark   – Mark of Manna (signature card) replaced by a card that does nothing
 *   blank    – all three removed: only the deck is left
 * Seeds are shared across variants, so differences are paired.
 *
 *   RUN_LEVERS=1 LEVER_SHARD=0 LEVER_SHARDS=4 LEVER_GAMES=4 npx vitest run src/cards/_levers.test.ts
 */
const RUN = process.env.RUN_LEVERS === '1';
const GAMES = Number(process.env.LEVER_GAMES ?? 4);
const SHARD = Number(process.env.LEVER_SHARD ?? 0);
const SHARDS = Number(process.env.LEVER_SHARDS ?? 1);
const OUT = process.env.LEVER_OUT ?? 'lever-out';
const VARIANTS = (process.env.LEVER_VARIANTS ?? 'base,cap5,noSkill,noMark,blank').split(',');

const blankSig = parseCard({ id: 'sig-blank', name: 'Blank Mark', element: 'fire', text: 'Does nothing.', tags: ['signature'], wip: false, type: 'spell', cost: { energy: 0 }, effects: [{ kind: 'buff', target: 'ally', stat: { attack: 0 } }] });

const variantLeader = (l: Leader, v: string): Leader => {
  switch (v) {
    case 'cap5': return { ...l, bank: { ...l.bank, capacity: 5 } };
    case 'noSkill': return { ...l, bank: { capacity: l.bank.capacity } };
    case 'noMark': return { ...l, signatureCardId: 'sig-blank' };
    case 'blank': return { ...l, bank: { capacity: 5 }, signatureCardId: 'sig-blank' };
    default: return l;
  }
};

describe.skipIf(!RUN)('lever study', () => {
  it('runs this shard', { timeout: 36_000_000 }, () => {
    const decks = starterDecks as Deck[];
    const units: { t: number; o: number; v: string }[] = [];
    const ONLY = process.env.LEVER_ONLY?.split(',');
    for (let t = 0; t < decks.length; t++) if (!ONLY || ONLY.includes(decks[t]!.leaderId)) for (const v of VARIANTS) for (let o = 0; o < decks.length; o++) if (o !== t) units.push({ t, o, v });
    const SKIP = Number(process.env.LEVER_SKIP ?? 0), SUB = Number(process.env.LEVER_SUB ?? 0), SUBS = Number(process.env.LEVER_SUBS ?? 1);
    const mine = units.filter((_, i) => i % SHARDS === SHARD).slice(SKIP).filter((_, i) => i % SUBS === SUB);
    const tag = SUBS > 1 || SKIP > 0 ? `${SHARD}-s${SUB}` : `${SHARD}`;
    const rows: { leader: string; deck: string; opp: string; variant: string; wins: number; games: number; bursts: number; sigs: number }[] = [];
    const t0 = Date.now();
    for (const { t, o, v } of mine) {
      const target = decks[t]!;
      const leaders = starterLeaders.map((l) => (l.id === target.leaderId ? variantLeader(l, v) : l));
      const reg = buildRegistry([...starterCards, blankSig], leaders);
      const abId = starterLeaders.find((l) => l.id === target.leaderId)!.bank.ability;
      const ab = abId ? (BANK_ABILITIES as Record<string, { burst?: unknown }>)[abId] : undefined;
      const savedBurst = ab?.burst;
      if (v === 'noBurst' && !savedBurst) continue;
      if (v === 'noBurst' && ab) delete ab.burst;
      let wins = 0, bursts = 0, sigs = 0;
      for (let g = 0; g < GAMES; g++) {
        const seed = 7000 + t * 1000 + o * 50 + g; // same per (target, opp, game) across variants
        const side: PlayerId = g % 2 === 0 ? 0 : 1;
        const seated: [Deck, Deck] = side === 0 ? [target, decks[o]!] : [decks[o]!, target];
        const r = simulateGame(reg, seated, seed, true);
        if (r.winner === side) wins++;
        bursts += r.bursts[side];
        sigs += (r.played[side]['sig-blank'] ?? 0) + Object.entries(r.played[side]).filter(([id]) => id.startsWith('sig-')).reduce((a, [, n]) => a + n, 0) - (r.played[side]['sig-blank'] ?? 0);
      }
      if (v === 'noBurst' && ab) ab.burst = savedBurst;
      rows.push({ leader: target.leaderId, deck: target.name, opp: decks[o]!.name, variant: v, wins, games: GAMES, bursts, sigs });
      console.log(`${target.name} [${v}] vs ${decks[o]!.name}: ${wins}/${GAMES} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/lever-shard-${tag}.json`, JSON.stringify({ shard: SHARD, shards: SHARDS, done: rows.length, total: mine.length, rows }, null, 1));
    }
  });
});
