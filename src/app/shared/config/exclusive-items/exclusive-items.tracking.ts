import type { ExclusiveEffectKind } from './exclusive-effects';

/**
 * Adherence tracking for Explorers of Sky's exclusive items (owner,
 * 2026-12-12: "adhere faithfully … and TRACK adherence"; doc 88 §7).
 *
 * An item's status is computed, never written down:
 *   - built: an `ITEM_REGISTRY` row carries `exclusive` with this item's
 *     name, its stars, who it helps and its effect equal to the source row,
 *     and the engine reads that effect's kind from the bag
 *     (`EXCLUSIVE_EFFECT_KINDS_WIRED`);
 *   - verified: built, and named below with the spec that proves it in play;
 *   - not started: anything else.
 * `exclusive-items-fidelity.spec.ts` checks all three, and
 * `docs/audit/exclusive-items.md` (`pnpm run audit:exclusive-items`) lists
 * every item with its status.
 */

/**
 * How many source items are not built yet: EoS's 906 and the Fairy
 * family's four (doc 88 §2.5). A counted allowlist like
 * `eslint-rules/lib-allowlist.mjs`: it only goes DOWN. The spec fails when
 * more items than this are unbuilt (an implementation was removed, or the
 * source table grew) and when fewer are (lower it to the new count).
 */
export const EXCLUSIVE_ITEMS_NOT_BUILT = 910;

/**
 * Effect kinds the dungeon engine applies from the bag. A kind joins when
 * its bag hook lands (doc 88 §8, EX-1 and after); a registry row whose kind
 * is not here is not built, and the spec says so. EX-1a gave EX-1's ten
 * kinds their 629 registry rows (`EXCLUSIVE_ITEM_DEFS`) and wired none, so
 * this is still empty and every item still counts as not built.
 */
export const EXCLUSIVE_EFFECT_KINDS_WIRED: ReadonlySet<ExclusiveEffectKind> = new Set<ExclusiveEffectKind>([]);

/**
 * Built items checked in play, by source name, with the spec that checks
 * each one (a path from the app root). The spec fails on a name that is not
 * built or a path that does not exist.
 */
export const EXCLUSIVE_ITEMS_VERIFIED: Readonly<Record<string, string>> = {};
