import { TestBed } from '@angular/core/testing';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { PendingGrantStore } from './pending-grant.store';

function setup() {
    const fake = fakeDatabaseService({ pendingGrants: [] });
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    return { store: TestBed.inject(PendingGrantStore), rows: fake.collections.pmdPendingGrants };
}

describe('pending-grant insert failures', () => {
    it('rethrows the original insert failure when no durable racing row exists', async () => {
        const { store, rows } = setup();
        const error = new Error('storage unavailable');
        vi.spyOn(rows, 'insert').mockRejectedValueOnce(error);
        await expect(store.enqueue({ id: 'story:test:wood', itemId: 'wood', qty: 3 })).rejects.toBe(error);
        expect(await store.get('story:test:wood')).toBeNull();
        await expect(store.enqueue({ id: 'story:test:wood', itemId: 'wood', qty: 3 })).resolves.toBe('queued');
        expect((await store.queued()).map(row => row.id)).toEqual(['story:test:wood']);
    });
    it.each(['queued', 'settled'] as const)('preserves a genuine %s winner after a racing insert fails', async status => {
        const { store, rows } = setup();
        const insert = rows.insert.bind(rows);
        vi.spyOn(rows, 'insert').mockImplementationOnce(async row => {
            await insert({ ...row, status });
            throw new Error('unique constraint');
        });
        await expect(store.enqueue({ id: 'story:test:wood', itemId: 'wood', qty: 3 })).resolves.toBe(status === 'settled' ? 'settled' : 'duplicate');
        expect(await store.get('story:test:wood')).toMatchObject({ status, qty: 3 });
    });
});
