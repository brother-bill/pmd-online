import type { MoveCategoryRule } from './move-rule';

/**
 * Counters (doc 83 §3.15): the moves whose power is what happened to the
 * user or what it holds (Counter, Mirror Coat, Metal Burst, Bide,
 * Comeuppance, Beat Up, Fling, Payback, Revenge, Avalanche, Assurance) and
 * the callers (Metronome, Assist, Copycat, Mimic, Me First). The resolver
 * dispatches the first seven and the callers by name today (`move-support.ts`
 * in the turn system; `move-rules-parity.spec.ts` holds this list to it).
 * Payback, Revenge, Avalanche and Assurance are still the plain calc.
 */

/** The counter and caller moves, keyed by dex id. */
export const COUNTER_MOVE_IDS: readonly string[] = [
    'counter',
    'mirrorcoat',
    'metalburst',
    'bide',
    'comeuppance',
    'beatup',
    'fling',
    'payback',
    'revenge',
    'avalanche',
    'assurance',
    'metronome',
    'assist',
    'copycat',
    'mimic',
    'mefirst',
];

export const counterRule: MoveCategoryRule = {
    category: 'counter',
    matches: input => COUNTER_MOVE_IDS.includes(input.id),
};
