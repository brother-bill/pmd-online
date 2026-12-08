import { pmdXpForLevel } from '@singularity/pmd-contracts';
import { MAX_LEVEL } from '../../../shared/types/pokemon';

/**
 * Saves holding a Pokémon above `MAX_LEVEL` (Discord report, relayed by the
 * owner 2026-12-07). A Golden Seed eaten at level 100 went on raising the
 * level, because only the first-clear-capped branch of the seed clamped. The
 * contract's roster row allows levels 1-100, so ONE such Pokémon made
 * `SyncService.buildSaveBlob` throw, and the whole save stopped uploading.
 * The newest copy of that save is on the player's device and nowhere else.
 *
 * The seed is fixed at the source (`applyLevelUps` stops at the cap). This
 * mends what it already wrote. `DatabaseService` runs it as part of the open,
 * before `ready` resolves, so nothing reads the save first: not the cloud
 * reconcile (which builds, compares, restores and pushes), not a scene.
 * Every save slot is its own database (`save-slot-pointer.ts`), so each slot
 * is mended the first time it is opened.
 *
 * What it changes (owner approved 2026-12-07):
 * - every roster row above the cap, party and storage alike (they are one
 *   collection; `partySlot` -1 is storage): level `MAX_LEVEL`, xp
 *   `xpForLevel(MAX_LEVEL)`. Moves, PP, links, vitamins, IQ, the held item
 *   and every other field stay as they are.
 * - the Pit copies of a parked run (`pitParty`), the one place a run keeps
 *   its own levels: the same two fields per copy. A story run's parked
 *   vitals (`party`) hold no level. A resume rebuilds every stat from the
 *   roster's level and clamps the saved HP to the rebuilt max
 *   (`applyResumedVitals`), so an inflated `maxHp` there never comes back.
 *
 * Nothing else can bring such a row back. A cloud, parked or set-aside save
 * and a downloaded save file were all built by `buildSaveBlob` and parsed
 * by the same contract, and a tutorial-skip settlement's members are held
 * to 1-100 by the run-state schema.
 *
 * Idempotent: a second pass finds nothing above the cap and writes nothing.
 */

/** The info event a repair sends (`DatabaseService`), so the owner can count the saves it reached. */
export const LEVEL_CAP_REPAIR_REPORT = {
    where: 'save/level-cap-repair',
    message: 'Pokémon above level 100 brought down to it',
} as const;

/** The two fields the repair writes on a row or a Pit copy. */
export interface LevelCapPatch {
    readonly level: number;
    readonly xp: number;
}

/** A level and XP total at the cap. */
export function levelCapPatch(): LevelCapPatch {
    return { level: MAX_LEVEL, xp: pmdXpForLevel(MAX_LEVEL) };
}

/** Is this level above the cap? */
export function overLevelCap(level: unknown): boolean {
    return typeof level === 'number' && level > MAX_LEVEL;
}

/**
 * A Pit party with every copy above the cap brought down to it, or null
 * when no copy is above it. Copies within the cap are returned as they were.
 */
export function cappedPitParty<T extends { level: number; xp: number }>(party: readonly T[] | undefined): T[] | null {
    if (!party?.some(copy => overLevelCap(copy.level))) return null;
    return party.map(copy => (overLevelCap(copy.level) ? { ...copy, ...levelCapPatch() } : copy));
}

/** A stored document, as far as the repair reads and writes it. */
interface LevelCapDoc<T> {
    toJSON(): T;
    incrementalPatch(patch: Partial<T>): Promise<unknown>;
}

/** A collection, as far as the repair reads it: every document, once. */
interface LevelCapCollection<T> {
    find(): { exec(): Promise<LevelCapDoc<T>[]> };
}

/**
 * The two collections the repair reads: the roster and the parked runs,
 * described by the fields it touches. `DatabaseService` passes its own
 * `pmdRoster` and `pmdRunState`, which fit this shape; the type is written
 * here rather than picked from `DatabaseCollections` so this file imports
 * nothing from `database.service.ts`, which imports it (the type-cycle
 * ceiling in `scripts/check-import-cycles.mjs`).
 */
export interface LevelCapCollections {
    readonly pmdRoster: LevelCapCollection<{ level: number; xp: number }>;
    readonly pmdRunState: LevelCapCollection<{ pitParty?: readonly { level: number; xp: number }[] }>;
}

/** What one pass mended: roster rows, and Pit copies across the parked runs. */
export interface LevelCapRepair {
    readonly roster: number;
    readonly pitCopies: number;
}

/** Bring every roster row and parked Pit copy above `MAX_LEVEL` down to it. */
export async function repairLevelsOverCap(collections: LevelCapCollections): Promise<LevelCapRepair> {
    let roster = 0;
    for (const doc of await collections.pmdRoster.find().exec()) {
        if (!overLevelCap(doc.toJSON().level)) continue;
        await doc.incrementalPatch(levelCapPatch());
        roster++;
    }
    let pitCopies = 0;
    for (const doc of await collections.pmdRunState.find().exec()) {
        const before = doc.toJSON().pitParty;
        const pitParty = cappedPitParty(before);
        if (!pitParty) continue;
        await doc.incrementalPatch({ pitParty });
        pitCopies += before?.filter(copy => overLevelCap(copy.level)).length ?? 0;
    }
    return { roster, pitCopies };
}

/** Did the pass change anything (so the save is due an upload)? */
export function repairedAny(repair: LevelCapRepair): boolean {
    return repair.roster + repair.pitCopies > 0;
}
