import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { ProgressionService } from './progression.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProgress } from '../../../core/services/database/database.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';

/**
 * The web, end to end over the real `ProgressService` and a fake RxDB: a
 * document goes in, gates are evaluated, and what opened is written back.
 *
 * The DatabaseService stand-in is one mutable document, because the two
 * things worth proving here are both about what lands in it — doc 21
 * §3.5's grandfathering (a v1 save keeps every door) and §3.4's bound
 * (`highestUnlockedIndex` only ever rises).
 */

const STAMP = '2026-09-01T12:00:00.000Z';

function configure(doc: PmdProgress, profile: { rankPoints: number; beats?: Record<string, boolean> } = { rankPoints: 0 }) {
    let stored: PmdProgress = { ...doc };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: {
                    getProgress: async () => ({ ...stored }),
                    // Every write here goes through the service's own
                    // writers, which publish what they wrote; the live
                    // stream (a write from a restore or another tab) is
                    // `progress-live.spec.ts`'s subject, not this one's.
                    progressChanges: () => NEVER,
                    markDungeonCleared: async (index: number, dungeonId: string) => {
                        stored = {
                            ...stored,
                            highestUnlockedIndex: Math.max(
                                stored.highestUnlockedIndex,
                                index + 1,
                            ),
                            clearedIds: stored.clearedIds.includes(dungeonId)
                                ? stored.clearedIds
                                : [...stored.clearedIds, dungeonId],
                            updatedAt: STAMP,
                        };
                        return { ...stored };
                    },
                    saveUnlocks: async (patch: {
                        unlockedIds: string[];
                        arrivedRegionIds: string[];
                        highestUnlockedIndex: number;
                    }) => {
                        stored = {
                            ...stored,
                            ...patch,
                            highestUnlockedIndex: Math.max(
                                stored.highestUnlockedIndex,
                                patch.highestUnlockedIndex,
                            ),
                            updatedAt: STAMP,
                        };
                        return { ...stored };
                    },
                    resetProgress: async () => {
                        stored = {
                            id: 'main',
                            highestUnlockedIndex: 1,
                            clearedIds: [],
                            updatedAt: STAMP,
                        };
                        return { ...stored };
                    },
                },
            },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => ({
                        rankPoints: profile.rankPoints,
                        story: { beats: profile.beats ?? {}, choices: {}, witnessed: {} },
                    }),
                },
            },
        ],
    });
    return {
        progression: TestBed.inject(ProgressionService),
        progress: TestBed.inject(ProgressService),
        read: () => stored,
    };
}

const fresh = (): PmdProgress => ({
    id: 'main',
    highestUnlockedIndex: 1,
    clearedIds: [],
    updatedAt: STAMP,
});

describe('ProgressionService', () => {
    it('a fresh save has exactly one door, and it is Tiny Woods', async () => {
        const { progression, progress } = configure(fresh());
        await progression.refresh();
        expect(progress.isUnlocked('tiny-woods')).toBe(true);
        expect(progress.isUnlocked('frosty-forest')).toBe(false);
        expect(progress.isRegionArrived('the-hometown-wilds')).toBe(true);
    });

    it('persists what opened, so the next session does not have to re-derive it', async () => {
        const { progression, read } = configure(fresh());
        await progression.refresh();
        expect(read().unlockedIds).toEqual(['tiny-woods']);
        expect(read().arrivedRegionIds).toEqual(['the-hometown-wilds']);
    });

    it('a clear opens the region as a cluster (doc 21 §2.4d)', async () => {
        const { progression, progress } = configure(fresh());
        await progression.recordClear(getDungeonByIndex(1)!);
        expect(progress.isUnlocked('frosty-forest')).toBe(true);
        expect(progress.isUnlocked('buried-relic')).toBe(true);
        // Doc 21 §2.5: 3–8 doors at a time, from one actionable row.
        expect(progress.unlockedIds().size).toBeGreaterThanOrEqual(3);
    });

    /**
     * Doc 21 §3.5's hard rule, at the service boundary: a save that the web
     * would not have opened yet keeps every door the chain gave it.
     */
    it('grandfathers a v1 save with no story, no rank and no regions', async () => {
        const v1: PmdProgress = {
            id: 'main',
            // The chain wrote index + 1, so this save could enter 1..48.
            highestUnlockedIndex: 48,
            clearedIds: ['tiny-woods', 'frosty-forest'],
            updatedAt: STAMP,
        };
        const { progression, progress } = configure(v1);
        await progression.refresh();
        for (let index = 1; index <= 48; index++) {
            const def = getDungeonByIndex(index)!;
            expect(progress.isUnlocked(def.id), def.id).toBe(true);
        }
        // …and the web still governs what opens NEXT: nothing past the bound.
        expect(progress.isUnlocked(getDungeonByIndex(60)!.id)).toBe(false);
    });

    it('never lowers the bound api-time reads (doc 21 §3.4)', async () => {
        const finished: PmdProgress = {
            id: 'main',
            // Clearing dungeon 104 wrote 105 — an index no dungeon has.
            highestUnlockedIndex: 105,
            clearedIds: ['tiny-woods'],
            updatedAt: STAMP,
        };
        const { progression, read } = configure(finished);
        await progression.refresh();
        expect(read().highestUnlockedIndex).toBe(105);
    });

    it('raises the bound to the highest index it has opened', async () => {
        const { progression, read } = configure({
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: STAMP,
        });
        await progression.recordClear(getDungeonByIndex(1)!);
        // Tiny Woods opens through Buried Relic (index 6) and the crater
        // route (index 8), so the bound is the highest of those.
        expect(read().highestUnlockedIndex).toBeGreaterThanOrEqual(6);
        expect(read().highestUnlockedIndex).toBeLessThanOrEqual(105);
    });

    it('is monotone: a refresh can only ever add doors', async () => {
        const { progression, progress } = configure(fresh());
        await progression.recordClear(getDungeonByIndex(1)!);
        const after = new Set(progress.unlockedIds());
        // Re-evaluate with nothing changed, twice.
        await progression.refresh();
        await progression.refresh();
        for (const id of after) expect(progress.isUnlocked(id), id).toBe(true);
    });

    it('explains a shut door with the nearest unmet clause', async () => {
        const { progression } = configure(fresh());
        await progression.refresh();
        expect(progression.whyDungeonLocked('frosty-forest')).toEqual({
            kind: 'cleared',
            dungeonId: 'tiny-woods',
            times: 1,
        });
        // …and says nothing about a door that is open.
        expect(progression.whyDungeonLocked('tiny-woods')).toBeNull();
    });

    it('offers a slow path out of a wall: rank alone moves a region', async () => {
        const { progression, progress } = configure(fresh(), { rankPoints: 100_000 });
        await progression.refresh();
        expect(progress.isRegionArrived('the-sealed-coast')).toBe(true);
        expect(progress.isUnlocked('surrounded-sea')).toBe(true);
    });

    it('a debug reset goes back to one door, not to none', async () => {
        const { progression, progress } = configure(fresh());
        await progression.recordClear(getDungeonByIndex(1)!);
        await progress.reset();
        expect(progress.isUnlocked('tiny-woods')).toBe(true);
        expect(progress.isUnlocked('frosty-forest')).toBe(false);
    });
});
