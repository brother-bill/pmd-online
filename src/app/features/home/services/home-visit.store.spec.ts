import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MODEL_HOMES } from '../config/model-homes';
import { HomeVisitStore } from './home-visit.store';
import { HomeService } from './home.service';
import type { HomeVisitResult } from './home.service';
import { PartySessionService } from '../../../core/services/party/party-session.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { HomeResidentsService } from './home-residents.service';
import { StoryStateService } from '../../../core/services/story/story-state.service';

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


it('the real HomeService cannot install a held authenticated visit after the session ends', async () => {
    localStorage.clear();
    // PmdAuthService as the store presents it: signed in until the session
    // store publishes signed out (here, mid-request), which leaves
    // accountVersion where it was.
    const signedIn = signal(true);
    const auth = { accountVersion: 0, isSignedIn: () => signedIn(), renewSession: async () => false };
    let releaseHome!: (value: Response) => void;
    const homeReply = new Promise<Response>(done => { releaseHome = done; });
    const fetchSpy = vi.fn((_input: string) => homeReply);
    vi.stubGlobal('fetch', fetchSpy);
    TestBed.configureTestingModule({ providers: [HomeVisitStore, HomeService,
        { provide: PmdAuthService, useValue: auth },
        { provide: SaveService, useValue: {} }, { provide: HomeResidentsService, useValue: {} },
        { provide: StoryStateService, useValue: {} },
        { provide: PartySessionService, useValue: { selfId: 'self', updateLocalStatus: vi.fn() } },
    ] });
    const store = TestBed.inject(HomeVisitStore);
    const version = auth.accountVersion;
    try {
        const visiting = store.begin({ kind: 'async', userId: '42', teamName: 'Friend' });
        await vi.waitFor(() => expect(fetchSpy.mock.calls.some(([url]) => url.includes('/pmd/homes/42'))).toBe(true));
        signedIn.set(false);
        expect(auth.accountVersion).toBe(version); expect(auth.isSignedIn()).toBe(false);
        releaseHome({ ok: true, status: 200, json: async () => ({ owner, layout: { ...snapshot, visibility: 'friends' } }) } as Response);
        const state = await visiting;
        expect(state.status).toBe('empty'); expect(state.snapshot).toBeNull(); expect(state.owner).toBeUndefined();
        expect(store.visit()?.status).not.toBe('ready'); expect(store.visit()?.snapshot).toBeNull();
    } finally { store.end(); vi.unstubAllGlobals(); localStorage.clear(); }
});
