/**
 * Adventure capstones and road pieces that change engine rules for one player. Each is a
 * flag on PlayerState.capstones; the Adventure seats them at fight start.
 */
import type { GameState, PlayerId } from '@engine/types';

export type CapstoneFlag = 'overflow' | 'duo' | 'growthDouble' | 'retrigger' | 'manaTide' | 'halfBurst' | 'echo';

export const hasCapstone = (s: GameState, p: PlayerId, id: CapstoneFlag): boolean =>
  Boolean(s.players[p].capstones?.includes(id));
