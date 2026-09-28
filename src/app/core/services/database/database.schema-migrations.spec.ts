import { describe, expect, it } from 'vitest';
import { saveCollections } from './database.service';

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
