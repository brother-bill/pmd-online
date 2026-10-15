import { TestBed } from '@angular/core/testing';
import { MODEL_HOMES } from '../../../shared/config/model-homes';
import { HomeVisitStore } from './home-visit.store';
import { HomeService } from './home.service';
import type { HomeVisitResult } from './home.service';
import { PartySessionService } from '../party/party-session.service';

const owner = Object.freeze({ userId: 42, teamName: 'Team Owner', alias: 'Brave Charizard #42', aliasAvatar: 'Charizard', leaderSpecies: null, rankTier: 3 });
const snapshot = MODEL_HOMES[0].snapshot;

function deferred() {
    let resolve!: (value: HomeVisitResult | null) => void;
    const promise = new Promise<HomeVisitResult | null>(done => { resolve = done; });
    return { promise, resolve };
}

describe('HomeVisitStore account metadata', () => {
    let store: HomeVisitStore;
    let fetchVisitHome: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchVisitHome = vi.fn().mockResolvedValue({ snapshot, owner });
        TestBed.configureTestingModule({ providers: [
            HomeVisitStore,
            { provide: HomeService, useValue: { fetchVisitHome } },
            { provide: PartySessionService, useValue: { selfId: 'self', updateLocalStatus: vi.fn() } },
        ] });
        store = TestBed.inject(HomeVisitStore);
    });

    it('retains the immutable account card without changing the snapshot', async () => {
        const pending = store.begin({ kind: 'async', userId: String(owner.userId), teamName: owner.teamName });
        const operation = store.operation();
        const visit = await pending;
        expect(store.operation()).toBe(operation);
        expect(fetchVisitHome).toHaveBeenCalledWith('42');
        expect(visit.owner).toBe(owner);
        expect(visit.snapshot).toBe(snapshot);
        expect(visit.plotKey).toBe('async:42');
        store.end();
        expect(store.operation()).not.toBe(operation);
        expect(store.visit()).toBeNull();
    });

    it('retires account metadata on model replacement and leaving the plot', async () => {
        await store.begin({ kind: 'async', userId: '42', teamName: owner.teamName });
        const model = await store.begin({ kind: 'model', id: MODEL_HOMES[0].id, teamName: 'Model' });
        expect(model.owner).toBeUndefined();
        expect(model.kind).toBe('model');
        expect(model.source).toBe('local');
        store.leftPlot();
        expect(store.visit()).toBeNull();
    });

    it('keeps private, removed and missing homes generically empty without an owner', async () => {
        fetchVisitHome.mockResolvedValue(null);
        const visit = await store.begin({ kind: 'async', userId: '42', teamName: 'Friend' });
        expect(visit.status).toBe('empty');
        expect(visit.owner).toBeUndefined();
        expect(visit.snapshot).toBeNull();
    });

    it('ignores an older reply even when a replacement visits the same account', async () => {
        const old = deferred();
        fetchVisitHome.mockReturnValueOnce(old.promise);
        const previous = store.begin({ kind: 'async', userId: '42', teamName: 'Old' });
        const freshOwner = Object.freeze({ ...owner, teamName: 'Fresh' });
        fetchVisitHome.mockResolvedValueOnce({ snapshot, owner: freshOwner });
        await store.begin({ kind: 'async', userId: '42', teamName: 'Fresh' });
        old.resolve({ snapshot, owner });
        await previous;
        expect(store.visit()!.owner).toBe(freshOwner);
    });

    it('ignores a reply after closing the visit', async () => {
        const request = deferred();
        fetchVisitHome.mockReturnValueOnce(request.promise);
        const pending = store.begin({ kind: 'async', userId: '42', teamName: 'Friend' });
        store.end();
        request.resolve({ snapshot, owner });
        await pending;
        expect(store.visit()).toBeNull();
    });
});
