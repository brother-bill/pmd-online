/**
 * The move the REGULAR attack (spacebar / A) borrows its power, accuracy and
 * range from. It is cast typeless (see CombatResolver.resolve), so this is a
 * stat block, not the Normal-type move — Ghosts are not immune to a swing.
 *
 * A leaf file: `combat-resolver.ts` re-exports it, and the partner's move
 * scorer (`ally-move-scoring.ts`) reads it from here without importing the
 * resolver.
 */
export const REGULAR_ATTACK_MOVE = 'Tackle';
