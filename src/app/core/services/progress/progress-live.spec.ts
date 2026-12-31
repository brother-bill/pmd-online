import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
    addRxPlugin,
    createRxDatabase,
    randomToken,
    type RxCollection,
    type RxDatabase,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { DatabaseService, type PmdProgress } from '../database/database.service';
import { pmdProgressSchema } from '../database/database.schema';
import { UnlockEvents } from '../database/unlock-events';
import { ProgressService } from './progress.service';

/**
 * The cleared set follows the SAVE, not the boot (owner 2026-09-23: Kecleon's
 * Wares showed no swatches for dungeons that had been cleared).
 *
 * `ProgressService` used to read the progress doc once, when the root
 * service was built, and a cloud restore replaced that doc underneath it —
 * so the session kept the set from the save it had just replaced. These run
 * the REAL `DatabaseService` progress methods over the real schema, on
 * RxDB's memory storage (jsdom has no IndexedDB; see `run-state.spec.ts`
 * for the same harness), and write the doc the way each path really does:
 * `importBlob`'s wipe-then-insert for a restore, `resetProgress` for a
 * reset, a bare upsert for another tab.
 */

type ProgressDb = RxDatabase<{ pmdProgress: RxCollection<PmdProgress> }>;

addRxPlugin(RxDBMigrationSchemaPlugin);

const IDENTITY_MIGRATIONS = Object.fromEntries(
    Array.from({ length: pmdProgressSchema.version }, (_, i) => [i + 1, (d: unknown) => d]),
);

let open: ProgressDb | null = null;

afterEach(async () => {
    if (open && !open.closed) await open.remove();
    open = null;
});

async function boot(seed?: Omit<PmdProgress, 'id' | 'updatedAt'>) {
    const db = (await createRxDatabase({
        // Unique per test: the memory storage is module-level (CLAUDE.md,
        // "Specs share module singletons").
        name: `pmd_progress_${randomToken(8)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    })) as unknown as ProgressDb;
    await db.addCollections({
        pmdProgress: { schema: pmdProgressSchema, migrationStrategies: IDENTITY_MIGRATIONS },
    });
    open = db;
    if (seed) await db.pmdProgress.insert({ id: 'main', updatedAt: stamp(), ...seed });

    const unlockEvents = new UnlockEvents();
    // The real service without its constructor, which would open Dexie.
    const database = Object.create(DatabaseService.prototype) as DatabaseService;
    Object.assign(database, { database: db, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(), unlockEvents });
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: database }] });
    const progress = TestBed.inject(ProgressService);
    await progress.whenLoaded();
    return { db, database, progress, unlockEvents };
}

const stamp = () => new Date().toISOString();

/** Resolves once `read()` holds — the live query is async by nature. */
async function until(read: () => boolean): Promise<void> {
    for (let i = 0; i < 50 && !read(); i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(read()).toBe(true);
}

/** `SaveService.importBlob`'s progress half, step for step. */
async function restore(db: ProgressDb, blobProgress: Omit<PmdProgress, 'id'>): Promise<void> {
    const docs = await db.pmdProgress.find().exec();
    await Promise.all(docs.map(d => d.remove()));
    await db.pmdProgress.insert({ ...blobProgress, id: 'main' });
}

describe('ProgressService — the cleared set is live', () => {
    it('picks up a cloud restore that lands after boot', async () => {
        const { db, progress } = await boot();
        expect(progress.clearedIds().size).toBe(0);

        await restore(db, {
            highestUnlockedIndex: 3,
            clearedIds: ['tiny-woods', 'frosty-forest'],
            unlockedIds: ['tiny-woods', 'frosty-forest', 'mt-thunder'],
            arrivedRegionIds: [],
            updatedAt: stamp(),
        });

        await until(() => progress.clearedIds().size === 2);
        expect(progress.isCleared('tiny-woods')).toBe(true);
        expect(progress.isCleared('frosty-forest')).toBe(true);
        expect(progress.isUnlocked('mt-thunder')).toBe(true);
        expect(progress.highestUnlockedIndex()).toBe(3);
    });

    it('drops the replaced save’s clears when the restored one has fewer', async () => {
        const { db, progress } = await boot({
            highestUnlockedIndex: 2,
            clearedIds: ['tiny-woods'],
            unlockedIds: ['tiny-woods', 'frosty-forest'],
        });
        expect(progress.isCleared('tiny-woods')).toBe(true);

        await restore(db, { highestUnlockedIndex: 1, clearedIds: [], updatedAt: stamp() });

        await until(() => !progress.isCleared('tiny-woods'));
        // A pre-web blob takes the same backfill the boot read does.
        expect(progress.isUnlocked('tiny-woods')).toBe(true);
    });

    it('publishes a fresh save for a wiped doc, without writing one', async () => {
        const { db, progress } = await boot({
            highestUnlockedIndex: 2,
            clearedIds: ['tiny-woods'],
        });

        const docs = await db.pmdProgress.find().exec();
        await Promise.all(docs.map(d => d.remove()));

        await until(() => progress.clearedIds().size === 0);
        // The restore that wiped it is about to insert its own doc; one
        // created here would make that insert collide.
        expect(await db.pmdProgress.findOne('main').exec()).toBeNull();
    });

    it('picks up a write from another tab', async () => {
        const { db, progress } = await boot();
        await db.pmdProgress.upsert({
            id: 'main',
            highestUnlockedIndex: 2,
            clearedIds: ['tiny-woods'],
            updatedAt: stamp(),
        });
        await until(() => progress.isCleared('tiny-woods'));
    });

    it('still answers markCleared and reset the moment they resolve', async () => {
        const { progress } = await boot();

        await progress.markCleared(1, 'tiny-woods');
        expect(progress.isCleared('tiny-woods')).toBe(true);
        expect(progress.highestUnlockedIndex()).toBe(2);

        await progress.reset();
        expect(progress.clearedIds().size).toBe(0);
        expect(progress.isUnlocked('tiny-woods')).toBe(true);
    });
});

describe('ProgressService: a door that opens is announced (UnlockEvents)', () => {
    it('once per door, after it is written, and never for a refresh that opens nothing or a restore', async () => {
        const { db, progress, unlockEvents } = await boot({ highestUnlockedIndex: 1, clearedIds: [], unlockedIds: ['tiny-woods'], arrivedRegionIds: [] });
        const heard: Promise<number | undefined>[] = [];
        unlockEvents.listen(() => { heard.push(db.pmdProgress.findOne('main').exec().then(doc => doc?.highestUnlockedIndex)); });

        expect(await progress.applyUnlocks(['tiny-woods'], [])).toBe(false);
        expect(heard).toHaveLength(0);

        expect(await progress.applyUnlocks(['tiny-woods', 'thunderwave-cave'], [])).toBe(true);
        expect(heard).toHaveLength(1);
        expect(await heard[0]).toBe(progress.highestUnlockedIndex());
        expect(progress.highestUnlockedIndex()).toBeGreaterThan(1);

        await restore(db, { highestUnlockedIndex: 9, clearedIds: [], updatedAt: stamp() });
        await until(() => progress.highestUnlockedIndex() === 9);
        expect(heard).toHaveLength(1);
    });
});
