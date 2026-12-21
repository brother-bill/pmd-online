import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRxDatabase, type RxCollection, type RxDatabase, type RxJsonSchema } from 'rxdb';
import { pmdLocalSchema, type PmdLocalKind } from './database.schema';
import type { PmdPendingGrant } from './database.service';
import { FakeCollection, fakeDatabaseService } from './database.testing';
import { localKey, localRows, type PmdLocalCollection, type PmdLocalRow, type PmdLocalRowOf } from './local-rows';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { RETIRED_SAVE_SCHEMAS } from './save-schema.fixture';
import { storedDocOnConflict } from './stored-doc-on-conflict';

/**
 * `localRows(collection, kind)` (doc 74 §4.3) against a real RxDB on
 * `saveTestStorage` (the save's own validator on top), with `pmdLocal` opened
 * alone, and the same scenarios against `FakeCollection`, so the double the
 * store specs run on answers as the database does.
 */

const AT = '2026-12-20T00:00:00.000Z';

const ROWS: { [K in PmdLocalKind]: PmdLocalRowOf[K] } = {
    grant: { id: 'mission:m1:reward', itemId: 'oran_berry', qty: 2, source: 'loot', status: 'queued', createdAt: AT },
    unlock: { id: 'u1', kind: 'baseline', unlockId: 'tiny-woods', occurredAt: AT, snapshot: { clearedIds: [] }, status: 'queued' },
    transfer: { id: 't1', itemId: 'lamp', direction: 'to-home', instanceId: 'i1', expectOwned: 2, status: 'open', createdAt: AT },
    trade: {
        id: 'abcdefghijklmnopqrstuv',
        role: 'requester',
        phase: 'escrowing',
        h: 12,
        out: [['oran_berry', 1]],
        in: [],
        expectOut: { oran_berry: 0 },
        peerName: 'Pip',
        peerSpecies: 'pikachu',
        createdAt: 1_766_188_800_000,
        settledAt: null,
    },
    install: { id: 'main', installId: '3f6c1f7e-0000-4000-8000-000000000000', createdAt: AT, sentAt: null },
    quiz: { id: 'q1-1', questionId: 'q1', selectedOption: 2, timestamp: AT },
};
const KINDS = Object.keys(ROWS) as PmdLocalKind[];

const grant = (id: string, status: string, extra: Partial<PmdPendingGrant> = {}): PmdPendingGrant => ({
    ...ROWS.grant,
    id,
    status: status as PmdPendingGrant['status'],
    ...extra,
});

interface Backend {
    collection: PmdLocalCollection;
    /** Every stored document, as the collection holds it. */
    stored(): Promise<PmdLocalRow[]>;
}

const opened: RxDatabase[] = [];
afterEach(async () => {
    await Promise.all(opened.splice(0).map(db => db.close()));
});

async function openDatabase<T>(prefix: string, name: string, schema: unknown): Promise<RxCollection<T>> {
    const db = await createRxDatabase({ name: uniqueDbName(prefix), storage: saveTestStorage(), multiInstance: false });
    opened.push(db);
    const collections = await db.addCollections({ [name]: { schema: schema as RxJsonSchema<T> } });
    return collections[name] as RxCollection<T>;
}

async function realBackend(): Promise<Backend> {
    const collection = await openDatabase<PmdLocalRow>('local-rows', 'pmdLocal', pmdLocalSchema);
    return {
        collection: collection as unknown as PmdLocalCollection,
        stored: async () => (await collection.find().exec()).map(doc => doc.toJSON() as PmdLocalRow),
    };
}

async function fakeBackend(): Promise<Backend> {
    const collection = new FakeCollection<PmdLocalRow>('key');
    return {
        collection,
        stored: async () => collection.rows.map(row => ({ ...row })),
    };
}

/** The fake `pmdLocal` the store specs get: a view over the six per-kind collections. */
async function fakeServiceBackend(): Promise<Backend> {
    const fake = fakeDatabaseService();
    return {
        collection: fake.collections.pmdLocal,
        stored: async () => fake.collections.pmdLocal.rows,
    };
}

describe.each([
    ['a real RxDB', realBackend],
    ['FakeCollection', fakeBackend],
    ['fakeDatabaseService\'s pmdLocal', fakeServiceBackend],
] as const)('localRows over %s', (_label, open) => {
    it.each(KINDS)('%s: a row reads back verbatim; every write carries its kind\'s sub-object, keyed kind|id (doc 74 §4.2)', async kind => {
        const { collection, stored } = await open();
        const rows = localRows(collection, kind);
        await rows.insert(ROWS[kind]);

        const doc = await rows.findOne(ROWS[kind].id);
        expect(doc?.toJSON()).toEqual(ROWS[kind]);
        // The row's fields read off the doc, as they did off its RxDocument.
        expect(doc?.id).toBe(ROWS[kind].id);
        expect(await stored()).toEqual([{ key: `${kind}|${ROWS[kind].id}`, kind, ref: ROWS[kind].id, [kind]: ROWS[kind] }]);
        expect(localKey(kind, ROWS[kind].id)).toBe(`${kind}|${ROWS[kind].id}`);
    });

    it('a kind sees only its own rows, even under the same id', async () => {
        const { collection } = await open();
        await localRows(collection, 'grant').insert({ ...ROWS.grant, id: 'same' });
        await localRows(collection, 'quiz').insert({ ...ROWS.quiz, id: 'same' });

        expect((await localRows(collection, 'grant').findOne('same'))?.toJSON()).toEqual({ ...ROWS.grant, id: 'same' });
        expect((await localRows(collection, 'quiz').findOne('same'))?.toJSON()).toEqual({ ...ROWS.quiz, id: 'same' });
        expect(await localRows(collection, 'trade').findOne('same')).toBeNull();
        expect((await localRows(collection, 'grant').find()).map(doc => doc.toJSON())).toEqual([{ ...ROWS.grant, id: 'same' }]);
    });

    it('find(selector) matches the row\'s fields, equality and operators alike', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'queued'));
        await grants.insert(grant('b', 'delivering'));
        await grants.insert(grant('c', 'settled'));
        // A transfer row is `status: 'open'`; a grant query never sees it.
        await localRows(collection, 'transfer').insert(ROWS.transfer);

        const ids = async (selector?: Record<string, unknown>) => (await grants.find(selector)).map(doc => doc.id).sort();
        expect(await ids({ status: 'queued' })).toEqual(['a']);
        expect(await ids({ status: { $in: ['queued', 'delivering'] } })).toEqual(['a', 'b']);
        expect(await ids({ status: 'open' })).toEqual([]);
        expect(await ids()).toEqual(['a', 'b', 'c']);
    });

    it('the unlock row\'s own `kind` is a field of the row, not the document\'s kind', async () => {
        const { collection } = await open();
        const unlocks = localRows(collection, 'unlock');
        await unlocks.insert({ ...ROWS.unlock, id: 'u1', kind: 'baseline' });
        await unlocks.insert({ ...ROWS.unlock, id: 'u2', kind: 'zone' });
        await unlocks.insert({ ...ROWS.unlock, id: 'u3', kind: 'baseline' });

        expect((await unlocks.find({ kind: 'zone' })).map(doc => doc.id)).toEqual(['u2']);
        expect(await unlocks.find({ kind: 'baseline' }, { limit: 1 })).toHaveLength(1);
        expect(await unlocks.find({ kind: 'unlock' })).toEqual([]);
    });

    it('insert refuses an id already there and keeps the stored row', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'settled'));
        await expect(grants.insert(grant('a', 'queued'))).rejects.toThrow();
        expect((await grants.findOne('a'))?.status).toBe('settled');
    });

    it('upsert stores the row whole: a key the new row leaves out is gone', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.upsert(grant('a', 'settled', { outcome: 'bag', settledAt: AT }));
        await grants.upsert(grant('a', 'queued'));
        expect((await grants.findOne('a'))?.toJSON()).toEqual(grant('a', 'queued'));
        expect(await grants.find()).toHaveLength(1);
    });

    it('incrementalModify stores what the modifier returns and hands back the new doc', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'delivering', { outcome: 'bag', expectQty: 3 }));
        const doc = (await grants.findOne('a'))!;

        const updated = await doc.incrementalModify(current => {
            const { outcome: _outcome, expectQty: _expectQty, ...rest } = current;
            return { ...rest, status: 'queued' };
        });
        expect(updated.status).toBe('queued');
        expect(updated.toJSON()).toEqual(grant('a', 'queued'));
        expect((await grants.findOne('a'))?.toJSON()).toEqual(grant('a', 'queued'));
        // The doc read before the write is a snapshot, as an RxDocument is.
        expect(doc.status).toBe('delivering');
    });

    it('incrementalPatch assigns every key, an undefined one included, and leaves the rest', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'delivering', { outcome: 'bag', expectQty: 3 }));

        // PendingGrantStore's reset of a claim.
        const patched = await (await grants.findOne('a'))!.incrementalPatch({ status: 'queued', outcome: undefined, expectQty: undefined });
        expect(patched.status).toBe('queued');
        const read = (await grants.findOne('a'))!.toJSON();
        expect(read).toEqual(grant('a', 'queued'));
        expect(read.outcome).toBeUndefined();
        expect(read.expectQty).toBeUndefined();
    });

    it('remove deletes the row and nothing else', async () => {
        const { collection } = await open();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'settled'));
        await grants.insert(grant('b', 'settled'));
        await localRows(collection, 'install').insert(ROWS.install);

        await (await grants.findOne('a'))!.remove();
        expect(await grants.findOne('a')).toBeNull();
        expect((await grants.find()).map(doc => doc.id)).toEqual(['b']);
        expect(await localRows(collection, 'install').findOne('main')).not.toBeNull();
    });

    it('refuses a top-level operator rather than matching the wrong rows', async () => {
        const { collection } = await open();
        await expect(localRows(collection, 'grant').find({ $or: [{ status: 'queued' }] })).rejects.toThrow(/\$or/);
    });
});

describe('localRows over a real RxDB: the parts the double does not model', () => {
    it('a duplicate insert is RxDB\'s CONFLICT, as the stores catch it today', async () => {
        const { collection } = await realBackend();
        const grants = localRows(collection, 'grant');
        await grants.insert(grant('a', 'queued'));
        const error: unknown = await grants.insert(grant('a', 'queued')).catch((e: unknown) => e);
        expect((error as { code?: string }).code).toBe('CONFLICT');
    });

    it('a CONFLICT names the stored ROW, so a singleton\'s find-or-insert reads the winner as before (PMD-ONLINE-4J)', async () => {
        // InstallIdService mints `main` once; a second tab's insert loses and
        // reads the first tab's id off the conflict (`storedDocOnConflict`).
        const { collection } = await realBackend();
        const install = localRows(collection, 'install');
        await install.insert(ROWS.install);
        const error: unknown = await install.insert({ ...ROWS.install, installId: 'another' }).catch((e: unknown) => e);
        expect((error as { code?: string }).code).toBe('CONFLICT');
        expect(storedDocOnConflict(error, 'main')).toEqual(ROWS.install);
        // Another kind's stored row under the same ref is never mistaken for it.
        expect(storedDocOnConflict(error, 'other')).toBeNull();
    });

    it('a row its kind\'s sub-schema rejects is refused by the save\'s validator', async () => {
        const { collection } = await realBackend();
        const { status: _status, ...withoutStatus } = ROWS.grant;
        await expect(localRows(collection, 'grant').insert(withoutStatus as PmdPendingGrant)).rejects.toThrow(/VD2/);
        await expect(
            localRows(collection, 'trade').insert({ ...ROWS.trade, createdAt: AT as unknown as number }),
        ).rejects.toThrow(/VD2/);
    });

    it('incrementalPatch leaves the same row as RxDB\'s own incrementalPatch on pmdPendingGrants', async () => {
        const { collection } = await realBackend();
        const grants = localRows(collection, 'grant');
        // The retired collection as a pre-merge save last stored it.
        const reference = await openDatabase<PmdPendingGrant>('local-rows-ref', 'pmdPendingGrants', structuredClone(RETIRED_SAVE_SCHEMAS['pmdPendingGrants'].schema));
        const start = grant('a', 'delivering', { outcome: 'storage', expectQty: 5 });
        await grants.insert(start);
        await reference.insert(start);

        const patch = { status: 'queued', outcome: undefined, expectQty: undefined } as const;
        await (await grants.findOne('a'))!.incrementalPatch(patch);
        await (await reference.findOne('a').exec())!.incrementalPatch(patch);

        const ours = (await grants.findOne('a'))!.toJSON();
        const theirs = (await reference.findOne('a').exec())!.toJSON() as PmdPendingGrant;
        expect(ours).toEqual(theirs);
        expect(Object.keys(ours).sort()).toEqual(Object.keys(theirs).sort());
    });
});

describe('fakeDatabaseService: pmdLocal reads the local-only collections as one (doc 74 §4.2)', () => {
    it('seeds pmdLocal from the old seed keys, each under its kind', () => {
        const fake = fakeDatabaseService({
            pendingGrants: [{ ...ROWS.grant }],
            unlockLedger: [{ ...ROWS.unlock }],
            furnitureTransfers: [{ ...ROWS.transfer }],
            trades: [{ ...ROWS.trade }],
            install: [{ ...ROWS.install }],
        });
        expect(fake.collections.pmdLocal.rows.map(row => row.key).sort()).toEqual([
            `grant|${ROWS.grant.id}`,
            `install|${ROWS.install.id}`,
            `trade|${ROWS.trade.id}`,
            `transfer|${ROWS.transfer.id}`,
            `unlock|${ROWS.unlock.id}`,
        ]);
        expect(fake.collections.pmdPendingGrants.rows).toEqual([ROWS.grant]);
        expect(fake.collections.pmdUnlockLedger.rows).toEqual([ROWS.unlock]);
        expect(fake.collections.pmdFurnitureTransfers.rows).toEqual([ROWS.transfer]);
        expect(fake.collections.pmdTrades.rows).toEqual([ROWS.trade]);
        expect(fake.collections.pmdInstall.rows).toEqual([ROWS.install]);
    });

    it('a write through the old collection is a pmdLocal row, and the reverse', async () => {
        const fake = fakeDatabaseService();
        await fake.collections.pmdPendingGrants.insert({ ...grant('a', 'queued') });
        expect((await localRows(fake.collections.pmdLocal, 'grant').findOne('a'))?.toJSON()).toEqual(grant('a', 'queued'));

        await localRows(fake.collections.pmdLocal, 'grant').insert(grant('b', 'settled'));
        expect(fake.collections.pmdPendingGrants.rows.map(row => row['id'])).toEqual(['a', 'b']);
        expect((await fake.collections.pmdPendingGrants.find({ selector: { status: 'settled' } }).exec()).map(doc => doc['id'])).toEqual(['b']);

        const doc = (await fake.collections.pmdPendingGrants.findOne('a').exec())!;
        await doc.incrementalPatch({ status: 'settled' });
        expect(fake.collections.pmdPendingGrants.rows.map(row => row['status'])).toEqual(['settled', 'settled']);
        expect(await fake.collections.pmdPendingGrants.count({ selector: { status: 'settled' } }).exec()).toBe(2);
    });

    it('a write through pmdLocal lands in the live rows a spec already holds, and through its spies', async () => {
        const fake = fakeDatabaseService({ pendingGrants: [{ ...grant('a', 'delivering', { outcome: 'bag', expectQty: 3 }) }] });
        const rows = fake.collections.pmdPendingGrants.rows;
        const held = rows[0];
        const grants = localRows(fake.collections.pmdLocal, 'grant');

        await (await grants.findOne('a'))!.incrementalPatch({ status: 'queued', outcome: undefined, expectQty: undefined });
        expect(held['status']).toBe('queued');
        expect(held['outcome']).toBeUndefined();

        await grants.insert(grant('b', 'queued'));
        expect(rows.map(row => row['id'])).toEqual(['a', 'b']);

        const insert = vi.spyOn(fake.collections.pmdPendingGrants, 'insert').mockRejectedValueOnce(new Error('disk unavailable'));
        await expect(grants.insert(grant('c', 'queued'))).rejects.toThrow('disk unavailable');
        expect(insert).toHaveBeenCalledWith(grant('c', 'queued'));
    });

    it('answers only the adapter\'s own calls', async () => {
        const { pmdLocal } = fakeDatabaseService().collections;
        expect(() => pmdLocal.findOne('orphan|x')).toThrow(/orphan/);
        expect(() => pmdLocal.find({ selector: { kind: 'grant', status: 'queued' } })).toThrow(/status/);
        await expect(pmdLocal.insert({ key: 'grant|x', kind: 'grant', ref: 'y', grant: grant('x', 'queued') })).rejects.toThrow(/keyed by its id/);
    });

    it('assigning rows replaces that kind\'s rows and no other kind\'s', () => {
        const fake = fakeDatabaseService({ pendingGrants: [{ ...ROWS.grant }], install: [{ ...ROWS.install }] });
        fake.collections.pmdPendingGrants.rows = [];
        expect(fake.collections.pmdPendingGrants.rows).toEqual([]);
        expect(fake.collections.pmdInstall.rows).toEqual([ROWS.install]);

        fake.collections.pmdPendingGrants.rows = [{ ...grant('c', 'queued') }];
        expect(fake.collections.pmdLocal.rows.map(row => row.key).sort()).toEqual(['grant|c', 'install|main']);
    });
});
