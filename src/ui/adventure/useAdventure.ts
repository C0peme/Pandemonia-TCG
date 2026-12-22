import { useSyncExternalStore } from 'react';
import { getProfile, getRun, subscribe } from '@adventure/store';
import type { Profile } from '@adventure/profile';
import type { RunState } from '@adventure/schema';

/** Live view of the current Adventure run (null = no run in progress). */
export const useAdventure = (): RunState | null => useSyncExternalStore(subscribe, getRun, getRun);

/** Live view of what carries between runs: history, records, the pool's milestones. */
export const useProfile = (): Profile => useSyncExternalStore(subscribe, getProfile, getProfile);
