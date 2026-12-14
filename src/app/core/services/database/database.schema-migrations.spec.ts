import { describe, expect, it } from 'vitest';
import { saveCollections } from './database.service';
import { pmdRunStateSeedsMigration } from './database.schema';

/**
 * RxDB checks migration strategies only when an existing save opens, which is
 * on a player's machine, after the deploy. A schema at version N needs a
 * strategy for every version 1..N; one missing fails the whole database with
 * DM4 and the game never starts. That happened on 2026-09-28: pmdTownRecords
 * went to v6 (the Kecleon sold ledger) without a `6:` strategy.
 */
describe('save collections: migration strategies', () => {
    const collections = Object.entries(saveCollections({ info: () => undefined })) as [
        string,
        { schema: { version: number }; migrationStrategies?: Record<number, unknown> },
    ][];

    it.each(collections)('%s has a strategy for every schema version', (_name, collection) => {
        const version = collection.schema.version;
        const strategies = collection.migrationStrategies ?? {};
        const expected = Array.from({ length: version }, (_, i) => i + 1);
        const missing = expected.filter(v => typeof strategies[v] !== 'function');
        expect(missing).toEqual([]);
    });

    // A missing strategy is DM4 on a player's machine. An EXTRA one is ignored
    // in production but is COL12 under RxDB's dev-mode, which fails the whole
    // database in `ng serve` — and it is usually a strategy that was meant for
    // a different collection: #436 put pmdTownRecords' `6:` on pmdProfile.
    it.each(collections)('%s has no strategy past its schema version', (_name, collection) => {
        const version = collection.schema.version;
        const extra = Object.keys(collection.migrationStrategies ?? {})
            .map(Number)
            .filter(v => !(v >= 1 && v <= version));
        expect(extra).toEqual([]);
    });
});

/**
 * pmdRunState v18 (doc 87 §9.2.3): every parked run before the layout salt
 * played its seed unsalted, so it is that seed, offline.
 */
describe('pmdRunState v18: the public seed and its source', () => {
    it('gives an older row publicSeed = runSeed and offline, which it was', () => {
        const v17 = { id: 'tiny-woods', dungeonId: 'tiny-woods', runSeed: 4242, floorNumber: 2, belly: 80, inventory: [], status: 'active', updatedAt: 'x' };
        expect(pmdRunStateSeedsMigration(v17)).toEqual({ ...v17, publicSeed: 4242, layoutSource: 'offline' });
    });

    it('holds the public seed as the int32 the run holds', () => {
        expect(pmdRunStateSeedsMigration({ runSeed: 0xfffffffe })).toEqual({ runSeed: 0xfffffffe, publicSeed: -2, layoutSource: 'offline' });
    });

    it('is the strategy the collection registers', () => {
        const runState = saveCollections({ info: () => undefined }).pmdRunState as { migrationStrategies: Record<number, unknown> };
        expect(runState.migrationStrategies[18]).toBe(pmdRunStateSeedsMigration);
    });

    it('leaves a row it cannot read as it is, for the schema to judge', () => {
        expect(pmdRunStateSeedsMigration(null)).toBeNull();
        expect(pmdRunStateSeedsMigration({ runSeed: 'x' })).toEqual({ runSeed: 'x' });
    });
});
