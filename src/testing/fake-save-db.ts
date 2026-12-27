import { signal } from '@angular/core';
import { Subject, concat, defer, filter, map, of } from 'rxjs';
/**
 * An in-memory stand-in for the RxDB collections SaveService writes — enough
 * of `DatabaseService` for the Trade Post withdrawal door (bag, storage,
 * roster, profile, town records) to run the REAL SaveService against.
 * Provide `makeDb().service` as `DatabaseService`; `collections` is the raw
 * rows, for a spec that wants to look underneath the service.
 */

import { DatabaseService } from '../app/core/services/database/database.service';
import { withFakeLocal } from '../app/core/services/database/database.testing';

interface FakeDoc {
    toJSON(): Record<string, unknown>;
    incrementalPatch(patch: Record<string, unknown>): Promise<void>;
    remove(): Promise<void>;
    [key: string]: unknown;
}

class FakeCollection {
    readonly rows = new Map<string, Record<string, unknown>>();
    /** The id of every row written or removed — what RxDB's live queries hear. */
    private readonly written = new Subject<string>();

    constructor(private readonly primaryKey: string) {}

    private doc(id: string): FakeDoc | null {
        const data = this.rows.get(id);
        if (!data) return null;
        return {
            ...data,
            toJSON: () => ({ ...this.rows.get(id) }),
            incrementalPatch: async (patch: Record<string, unknown>) => {
                this.rows.set(id, { ...this.rows.get(id), ...patch });
                this.written.next(id);
            },
            incrementalModify: async (change: (row: Record<string, unknown>) => Record<string, unknown>) => {
                this.rows.set(id, change({ ...this.rows.get(id) }));
                this.written.next(id);
            },
            remove: async () => {
                this.rows.delete(id);
                this.written.next(id);
            },
        };
    }

    findOne(id: string) {
        return {
            exec: async () => this.doc(id),
            // RxDB's `$`: the doc now (null when absent), then after every write to it.
            $: defer(() =>
                concat(
                    of(this.doc(id)),
                    this.written.pipe(
                        filter(written => written === id),
                        map(() => this.doc(id)),
                    ),
                ),
            ),
        };
    }

    find() {
        return {
            exec: async () => [...this.rows.keys()].map(id => this.doc(id)!),
        };
    }

    count() {
        return { exec: async () => this.rows.size };
    }

    async insert(row: Record<string, unknown>) {
        const id = String(row[this.primaryKey]);
        this.rows.set(id, { ...row });
        this.written.next(id);
        return row;
    }

    async upsert(row: Record<string, unknown>) {
        return this.insert(row);
    }
}

export function makeDb() {
    const collections = withFakeLocal({
        pmdProfile: new FakeCollection('id'),
        pmdRoster: new FakeCollection('id'),
        pmdBag: new FakeCollection('itemId'),
        pmdStorage: new FakeCollection('itemId'),
        pmdMissions: new FakeCollection('id'),
        pmdProgress: new FakeCollection('id'),
        pmdTownRecords: new FakeCollection('id'),
        // Home storage's limit follows the home tier (doc 57), so every
        // storage write reads this row.
        pmdHome: new FakeCollection('id'),
    });
    return {
        collections,
        service: Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
            // Exercise the production save/replacement queue with its actual initial state.
            saveOperations: Promise.resolve(),
            saveEpoch: signal(0),
            collections: async () => collections,
            listRunStates: async () => [],
            getProgress: async () => ({
                id: 'main',
                highestUnlockedIndex: 1,
                clearedIds: [],
                updatedAt: '2026-09-10T00:00:00.000Z',
            }),
        }),
    };
}
