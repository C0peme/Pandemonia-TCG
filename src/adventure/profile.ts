/**
 * What carries between Adventure runs: a record and more variety, never raw power, so
 * Copper Mech's 413 stays a fair check.
 *
 *  - Run history: leader, seed, Deep Mist level, act reached, what ended it, the best
 *    damage to Copper Mech and the powers held.
 *  - Records by leader: best damage to Copper Mech, the deepest act, and the highest Deep
 *    Mist level opened (beating Copper Mech at a level opens the next, for that leader).
 *  - The pool grows: some events and forest copies join only once a milestone is met.
 *
 * Pure data and functions; the store persists it.
 */
import { z } from 'zod';
import type { RunState } from '@adventure/schema';
import { MAX_MIST_LEVEL } from '@adventure/data/mist';

export const runRecordSchema = z
  .object({
    leaderId: z.string(),
    seed: z.number().int(),
    mistLevel: z.number().int().min(0),
    actReached: z.number().int().min(1),
    end: z.enum(['fell', 'won', 'abandoned']),
    copperBest: z.number().int().min(0),
    powers: z.array(z.string()),
    bossesBeaten: z.number().int().min(0),
    infectedWins: z.number().int().min(0),
    /** When it ended, as an ISO date. */
    at: z.string(),
  })
  .strict();
export type RunRecord = z.infer<typeof runRecordSchema>;

export const leaderRecordSchema = z
  .object({
    copperBest: z.number().int().min(0).default(0),
    deepestAct: z.number().int().min(0).default(0),
    /** The highest Deep Mist level this leader may start at. */
    mistOpen: z.number().int().min(0).default(0),
    wins: z.number().int().min(0).default(0),
  })
  .strict();
export type LeaderRecord = z.infer<typeof leaderRecordSchema>;

export const profileSchema = z
  .object({
    version: z.literal(1),
    history: z.array(runRecordSchema).default([]),
    leaders: z.record(z.string(), leaderRecordSchema).default({}),
    /** Milestone ids already met. */
    milestones: z.array(z.string()).default([]),
  })
  .strict();
export type Profile = z.infer<typeof profileSchema>;

/** Runs kept in the history (oldest drop off). */
export const HISTORY_MAX = 50;

export const emptyProfile = (): Profile => ({ version: 1, history: [], leaders: {}, milestones: [] });

export const parseProfile = (raw: unknown): Profile => {
  const r = profileSchema.safeParse(raw);
  return r.success ? r.data : emptyProfile();
};

export interface Milestone {
  id: string;
  /** What the player has to do, in a line. */
  text: string;
  /** Met, given the profile's history? */
  met: (p: Profile) => boolean;
  /** Content ids that join the pool: `event:<id>`, `copy:<id>` and `power:<id>`. */
  unlocks: string[];
}

const sum = (p: Profile, f: (r: RunRecord) => number): number => p.history.reduce((n, r) => n + f(r), 0);

export const MILESTONES: readonly Milestone[] = [
  {
    id: 'deeper',
    text: 'Reach act 3 in any run.',
    met: (p) => p.history.some((r) => r.actReached >= 3),
    unlocks: ['event:walrus', 'event:mirror-pool', 'event:stair-down', 'copy:bramble-sentinels', 'copy:down-under-dream'],
  },
  {
    id: 'bosses',
    text: 'Beat 6 bosses across your runs.',
    met: (p) => sum(p, (r) => r.bossesBeaten) >= 6,
    unlocks: ['event:black-shore', 'event:rotting-grove', 'event:cold-steam', 'copy:clank-factory', 'copy:salt-church', 'power:faithful', 'power:stress'],
  },
  {
    id: 'ichor',
    text: 'Win 10 infected fights across your runs.',
    met: (p) => sum(p, (r) => r.infectedWins) >= 10,
    unlocks: ['event:noctua-raven', 'event:lantern-bearer', 'power:gather'],
  },
];

/** Content kept out of a new run's pool by milestones not yet met. */
export const lockedContent = (p: Profile): string[] =>
  MILESTONES.filter((m) => !p.milestones.includes(m.id)).flatMap((m) => m.unlocks);

/** A leader's record, with defaults for a leader never played. */
export const leaderRecord = (p: Profile, leaderId: string): LeaderRecord =>
  p.leaders[leaderId] ?? { copperBest: 0, deepestAct: 0, mistOpen: 0, wins: 0 };

/** Record a finished run; returns the new profile and the milestones it met. */
export const recordRun = (
  p: Profile,
  run: RunState,
  end: RunRecord['end'],
  at: string,
): { profile: Profile; newMilestones: Milestone[] } => {
  const entry: RunRecord = {
    leaderId: run.leaderId,
    seed: run.seed,
    mistLevel: run.mistLevel,
    actReached: run.act,
    end,
    copperBest: run.copperBest,
    powers: [...run.powers],
    bossesBeaten: run.bossesBeaten,
    infectedWins: run.infectedWins,
    at,
  };
  const prev = leaderRecord(p, run.leaderId);
  const won = end === 'won';
  const rec: LeaderRecord = {
    copperBest: Math.max(prev.copperBest, run.copperBest),
    deepestAct: Math.max(prev.deepestAct, run.act),
    mistOpen: won ? Math.min(MAX_MIST_LEVEL, Math.max(prev.mistOpen, run.mistLevel + 1)) : prev.mistOpen,
    wins: prev.wins + (won ? 1 : 0),
  };
  const next: Profile = {
    ...p,
    history: [entry, ...p.history].slice(0, HISTORY_MAX),
    leaders: { ...p.leaders, [run.leaderId]: rec },
  };
  const newMilestones = MILESTONES.filter((m) => !p.milestones.includes(m.id) && m.met(next));
  return { profile: { ...next, milestones: [...p.milestones, ...newMilestones.map((m) => m.id)] }, newMilestones };
};
