import type { MoveCategoryRule } from './move-rule';

/**
 * Protection (doc 83 §3.14): the states a move lays on its user or team to
 * turn hits away (Protect, Reflect, Safeguard, Mist), and the Decoy
 * (Substitute, Shed Tail). The resolver dispatches each by name today
 * (`DEFENSIVE_STATUS_MOVES`, `DECOY_MOVE` and `SHED_TAIL_MOVE` in the turn
 * system's `move-support.ts`); `move-rules-parity.spec.ts` holds this list
 * to those tables. Counter, Mirror Coat and Metal Burst sit in the same
 * table but answer hits, so they are `counter.ts`'s.
 */

/** The protecting moves, keyed by dex id. */
export const PROTECTION_MOVE_IDS: readonly string[] = [
    'protect',
    'detect',
    'kingsshield',
    'spikyshield',
    'banefulbunker',
    'obstruct',
    'silktrap',
    'burningbulwark',
    'maxguard',
    'reflect',
    'lightscreen',
    'safeguard',
    'mist',
    'substitute',
    'shedtail',
];

export const protectionRule: MoveCategoryRule = {
    category: 'protection',
    matches: input => PROTECTION_MOVE_IDS.includes(input.id),
};
