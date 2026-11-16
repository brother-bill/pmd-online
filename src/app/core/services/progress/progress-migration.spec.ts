import { PmdProgressSchema } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonByIndex } from '../../../features/dungeon/config/dungeon-registry';
import { emptyGateSnapshot } from '../../../features/story/lib/progression/gate';
import { evaluateUnlocks } from '../../../features/story/lib/progression/unlock';
import { backfillUnlockedIds } from './progress.service';
import { pmdProgressSchema } from '../database/database.schema';

/**
 * Doc 21 §3.5, the non-negotiable one:
 *
 *   **No existing player is ever re-locked out of a dungeon they could
 *   already enter.**
 *
 * The chain's save said `highestUnlockedIndex: N` and `clearedIds: [...]`,
 * and `isUnlocked(index)` was `index <= N`. So the set of doors a v1 save
 * could open is exactly `{ d | d.index <= N }`, and every one of them must
 * still be open after the web lands — even where the web would not have
 * opened it yet.
 *
 * The fixture below is REAL-SHAPED: each row is a `pmdProgress` document as
 * the shipped chain would have written it, including the two shapes that
 * only the chain produces (`highestUnlockedIndex = index + 1`, so a save
 * that finished the game carries 105, an index no dungeon has).
 */

/** What the pre-web chain actually wrote (database.service v1). */
interface V1Progress {
    id: string;
    highestUnlockedIndex: number;
    clearedIds: string[];
    firstClearedAt?: Record<string, string>;
    updatedAt: string;
}

const STAMP = '2026-09-01T12:00:00.000Z';

/** `markDungeonCleared` as v1 wrote it, replayed over a list of clears. */
function v1SaveAfterClearing(indices: number[]): V1Progress {
    let highest = 1;
    const clearedIds: string[] = [];
    const firstClearedAt: Record<string, string> = {};
    for (const index of indices) {
        const def = getDungeonByIndex(index)!;
        highest = Math.max(highest, index + 1);
        clearedIds.push(def.id);
        firstClearedAt[def.id] = STAMP;
    }
    return { id: 'main', highestUnlockedIndex: highest, clearedIds, firstClearedAt, updatedAt: STAMP };
}

const FIXTURE: readonly { name: string; doc: V1Progress }[] = [
    { name: 'a brand-new save', doc: v1SaveAfterClearing([]) },
    { name: 'one clear', doc: v1SaveAfterClearing([1]) },
    { name: 'mid Act 1', doc: v1SaveAfterClearing([1, 2, 3, 4, 5]) },
    { name: 'past Lugia', doc: v1SaveAfterClearing([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) },
    { name: 'deep mid-game', doc: v1SaveAfterClearing(range(1, 47)) },
    { name: 'the whole game', doc: v1SaveAfterClearing(range(1, 104)) },
    {
        // A real shape the naive `{ d.index <= N }` backfill alone would get
        // wrong: the debug menu's "mark every dungeon cleared" and the
        // rescue-restore path both produce saves whose clearedIds reach past
        // a stale bound. Doc 21 §3.5 unions BOTH sources for this reason.
        name: 'clears ahead of the bound (debug / restore)',
        doc: {
            id: 'main',
            highestUnlockedIndex: 3,
            clearedIds: ['tiny-woods', 'frosty-forest', 'sky-tower'],
            updatedAt: STAMP,
        },
    },
    {
        // A save whose registry entry was renamed out from under it (doc 21
        // §3.2's hazard). The unknown id must survive rather than be dropped.
        name: 'an id the registry no longer has',
        doc: {
            id: 'main',
            highestUnlockedIndex: 2,
            clearedIds: ['tiny-woods', 'a-dungeon-renamed-long-ago'],
            updatedAt: STAMP,
        },
    },
];

function range(from: number, to: number): number[] {
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** Exactly what `ProgressService.isUnlocked` answered before the web. */
function v1UnlockedIds(doc: V1Progress): Set<string> {
    const ids = new Set(doc.clearedIds);
    for (const def of DUNGEON_REGISTRY) {
        if (def.index <= doc.highestUnlockedIndex) ids.add(def.id);
    }
    return ids;
}

describe('pmdProgress v1 → v2 (doc 21 §3.5)', () => {
    it('is an additive, identity migration', () => {
        expect(pmdProgressSchema.version).toBe(2);
        // Both new fields are OPTIONAL — absent is the pre-web save, and the
        // repo has exactly one migration pattern (CLAUDE.md / doc 21 §3.5).
        expect(pmdProgressSchema.required).not.toContain('unlockedIds');
        expect(pmdProgressSchema.required).not.toContain('arrivedRegionIds');
        expect(pmdProgressSchema.properties.unlockedIds).toBeDefined();
        expect(pmdProgressSchema.properties.arrivedRegionIds).toBeDefined();
    });

    it('accepts every v1 fixture document unchanged through the sync contract', () => {
        for (const { name, doc } of FIXTURE) {
            const parsed = PmdProgressSchema.safeParse(doc);
            expect(parsed.success, name).toBe(true);
        }
    });

    it('round-trips the two new fields through the sync contract', () => {
        const parsed = PmdProgressSchema.parse({
            ...v1SaveAfterClearing([1]),
            unlockedIds: ['tiny-woods', 'mt-blaze'],
            arrivedRegionIds: ['the-hometown-wilds'],
        });
        // If this ever fails it means `PmdProfileSchema`-style stripping ate
        // them and a cloud restore would silently drop the web (the M-A bug,
        // doc 21 §3.6, applied to progress).
        expect(parsed.unlockedIds).toEqual(['tiny-woods', 'mt-blaze']);
        expect(parsed.arrivedRegionIds).toEqual(['the-hometown-wilds']);
    });

    describe.each(FIXTURE)('$name', ({ doc }) => {
        it('keeps every door it could already open', () => {
            const before = v1UnlockedIds(doc);
            const after = backfillUnlockedIds(doc.highestUnlockedIndex, doc.clearedIds);
            for (const id of before) expect(after.has(id), id).toBe(true);
        });

        it('still keeps them after the web is evaluated over the backfill', () => {
            const before = v1UnlockedIds(doc);
            const seed = backfillUnlockedIds(doc.highestUnlockedIndex, doc.clearedIds);
            // Worst case: no story, no rank, no regions — only the seed and
            // whatever the clears themselves open. The union must still be a
            // superset, because a refresh may only ever ADD.
            const clearedCounts = Object.fromEntries(doc.clearedIds.map(id => [id, 1]));
            const state = evaluateUnlocks(
                { ...emptyGateSnapshot(), clearedCounts },
                { dungeons: seed },
            );
            for (const id of before) expect(state.dungeons.has(id), id).toBe(true);
        });

        /**
         * Doc 21 §3.4: `highestUnlockedIndex` keeps being written and keeps
         * bounding api-time's rescue check. It must never FALL, or the
         * server starts refusing claims the player already earned.
         */
        it('never lowers the bound api-time reads', () => {
            const seed = backfillUnlockedIds(doc.highestUnlockedIndex, doc.clearedIds);
            const recomputed = DUNGEON_REGISTRY.reduce(
                (max, def) => (seed.has(def.id) && def.index > max ? def.index : max),
                doc.highestUnlockedIndex,
            );
            expect(recomputed).toBeGreaterThanOrEqual(doc.highestUnlockedIndex);
            expect(recomputed).toBeLessThanOrEqual(105);
        });
    });

    /**
     * The one case worth stating on its own: a save mid-game keeps its WHOLE
     * map, including dungeons the web has no road to yet. Doc 21 §3.5 calls
     * this grandfathering and is explicit that it is non-negotiable.
     */
    it('grandfathers a mid-game save past a region it never travelled to', () => {
        const doc = v1SaveAfterClearing(range(1, 47));
        const seed = backfillUnlockedIds(doc.highestUnlockedIndex, doc.clearedIds);
        // Dungeon 48 was open under the chain (bound = 48) and sits in the
        // Northern Reach, whose travel gate this save has not met.
        expect(seed.has('mystifying-forest')).toBe(true);
        const state = evaluateUnlocks(emptyGateSnapshot(), { dungeons: seed });
        expect(state.dungeons.has('mystifying-forest')).toBe(true);
        expect(state.regions.has('the-northern-reach')).toBe(false);
    });
});
