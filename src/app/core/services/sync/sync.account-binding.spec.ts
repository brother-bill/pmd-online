import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SAVE_ERRORS, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest, type SaveApiServer } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { readParkedSave, readSaveOwner, writeSaveOwner } from './save-owner';
import { answeredAccount, isAccountMismatch, isOtherAccount } from './save-account';
import { SyncService } from './sync.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * Ticket #4061 (found reviewing #1399): a save request names its account.
 *
 * The cookies are shared by every tab, and this tab hears of another tab's
 * sign-in one `storage` event later. `sync.account-switch.spec.ts` covers
 * what happens once it hears; this file covers the gap BEFORE it does, when
 * a request leaves under the other account's cookies while `user()` still
 * names this one. The other tab's event is never delivered here, which is
 * the worst case: only the server's answer can say the session moved.
 *
 * The fake api-time below behaves as api-time now does: every answer carries
 * `accountId` (the cookies' account), and a PUT whose `expectedAccountId`
 * is not the cookies' account is refused 409 `save.accountMismatch` and
 * stores nothing.
 */

const A = { id: 7, email: 'a@example.com' };
const B = { id: 8, email: 'b@example.com' };
const LOCAL_AT = '2026-09-19T10:00:00.000Z';
const OLD_AT = '2026-09-01T10:00:00.000Z';
const NEWER_AT = '2026-09-25T10:00:00.000Z';

function blob(teamName: string, at: string): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName, money: 1, rankPoints: 0, storyFlags: {}, updatedAt: at },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: at },
        missions: [],
        savedAt: at,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

/** One request to `/pmd/save`: what, under whose cookies, for whom, and what came of it. */
interface SaveCall {
    method: string;
    as: number | null;
    team?: string;
    expected?: number;
    status: number;
}

describe('SyncService: a save request names its account (ticket #4061)', () => {
    let server: FakeAuthServer;
    let clouds: Map<number, PmdSaveBlob | null>;
    let calls: SaveCall[];
    let local: PmdSaveBlob;
    /** When set, the next GET waits on it, then answers for whoever the cookies name THEN. */
    let getGate: Promise<void> | null;
    /** False: the fake is an api-time from before the field (no `accountId`, no check). */
    let bindsAccounts: boolean;
    /** api-time's save routes; a test may swap in a server of its own. */
    let serve: SaveApiServer;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');
    const stored = () => puts().filter(call => call.status === 200);

    function boot(options: { hint?: number } = {}) {
        if (options.hint !== undefined) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: options.hint }));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(request => serve(request)),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => local.profile,
                        getRoster: async () => local.roster,
                        getBag: async () => local.bag,
                        getStorage: async () => local.storage ?? [],
                        getMissions: async () => local.missions ?? [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        importBlob: async (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            local = structuredClone(next);
                            return NOTHING_KEPT;
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => local.progress,
                        recreated: () => false, dexNoRepair: () => null,
                        recreate: async () => true,
                    },
                },
            ],
        });
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        return { auth, sync };
    }

    /** Boot signed in as A with no cloud save: the reconcile pushes, and the save becomes A's. */
    async function bootAsA() {
        clouds.set(A.id, null);
        const booted = boot({ hint: A.id });
        expect(await booted.sync.settled()).toBe(true);
        expect(stored()).toEqual([{ method: 'PUT', as: A.id, team: 'Team A', expected: A.id, status: 200 }]);
        expect(readSaveOwner()).toBe(A.id);
        calls = [];
        return booted;
    }

    /**
     * Another tab signed in as `who`: the cookies are `who`'s from now on.
     * Its `storage` event is NOT delivered to this tab.
     */
    function cookiesMoveSilentlyTo(who: typeof A): void {
        server.user = who;
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        calls = [];
        local = blob('Team A', LOCAL_AT);
        getGate = null;
        bindsAccounts = true;
        serve = apiTime;
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(A.id);
    });

    /** api-time as it is now: every answer names the cookies' account, and a PUT for another is refused. */
    async function apiTime({ method, url, body: sent }: SaveApiRequest): Promise<PmdApiAnswer> {
        if (!url.includes('/pmd/save')) return json(200, {});
        if (method === 'GET') {
            if (getGate) {
                const gate = getGate;
                getGate = null;
                await gate;
            }
            // Answered under the cookies as they are when it is served.
            const as = server.user?.id ?? null;
            const status = as === null ? 401 : 200;
            calls.push({ method, as, status });
            if (as === null) return json(401, {});
            const answer = { blob: clouds.get(as) ?? null, revision: 0 };
            return json(200, bindsAccounts ? { ...answer, accountId: as } : answer);
        }
        const as = server.user?.id ?? null;
        const body = sent as PmdSaveBlob & { expectedAccountId?: number };
        const call: SaveCall = { method, as, team: body.profile.teamName, expected: body.expectedAccountId, status: 200 };
        calls.push(call);
        if (as === null) {
            call.status = 401;
            return json(401, {});
        }
        if (bindsAccounts && body.expectedAccountId !== undefined && body.expectedAccountId !== as) {
            call.status = 409;
            return json(409, { code: SAVE_ERRORS.accountMismatch, message: 'another account' });
        }
        clouds.set(as, body);
        const answer = { savedAt: body.savedAt, schemaVersion: body.schemaVersion, blob: null, revision: 0 };
        return json(200, bindsAccounts ? { ...answer, accountId: as } : answer);
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    it('every PUT names the account this page believes it is on', async () => {
        const { sync } = await bootAsA();
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts()).toEqual([{ method: 'PUT', as: A.id, team: 'Team A', expected: A.id, status: 200 }]);
    });

    describe('a PUT that lands under another account', () => {
        it('is refused, stores nothing, stops the pushes and reconciles as the account the cookies hold', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            cookiesMoveSilentlyTo(B);

            // A's checkpoint, still believing it is A: it goes out under B's cookies.
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()[0]).toEqual({ method: 'PUT', as: B.id, team: 'Team A', expected: A.id, status: 409 });

            // The refusal asked whose session this is, and the answer (B) is
            // reconciled like any other switch: B's cloud save is restored and
            // A's save parked, never pushed as B's.
            await vi.waitFor(() => expect(auth.user()?.id).toBe(B.id));
            expect(await sync.settled()).toBe(true);
            expect(clouds.get(B.id)?.profile.teamName, 'B’s cloud save untouched').toBe('Team B');
            expect(stored().filter(call => call.team === 'Team A'), 'A’s save never stored as B’s').toEqual([]);
            expect(local.profile.teamName).toBe('Team B');
            expect(readSaveOwner()).toBe(B.id);
            expect(readParkedSave(A.id)?.userId, 'A’s save kept on this device').toBe(A.id);

            // B's own checkpoints go to B, named as B's.
            calls = [];
            expect(await sync.pushSnapshot()).toBe(true);
            expect(puts()).toEqual([{ method: 'PUT', as: B.id, team: 'Team B', expected: B.id, status: 200 }]);
        });
    });

    describe('a GET answered for another account', () => {
        it('is discarded, never restored as this account’s, and the reconcile runs again as the account the cookies hold', async () => {
            // A's boot reconcile: the GET leaves as A, and the cookies move to
            // B before it is served. B's cloud save is NEWER than A's local
            // one, so taking it as A's would restore B's save over A's, as A's.
            writeSaveOwner(A.id);
            clouds.set(A.id, null);
            clouds.set(B.id, blob('Team B', NEWER_AT));
            let serve!: () => void;
            getGate = new Promise<void>(resolve => (serve = resolve));
            const { auth, sync } = boot({ hint: A.id });
            await vi.waitFor(() => expect(getGate).toBeNull());
            cookiesMoveSilentlyTo(B);
            serve();

            await vi.waitFor(() => expect(auth.user()?.id).toBe(B.id));
            await sync.settled();
            const gets = calls.filter(call => call.method === 'GET');
            expect(gets.length, 'asked again after the discarded answer').toBeGreaterThanOrEqual(2);
            expect(puts(), 'nothing pushed into either account').toEqual([]);
            // B's save is on the device as B's, and A's is parked as A's:
            // nothing of B's ever got recorded as A's save.
            expect(local.profile.teamName).toBe('Team B');
            expect(readSaveOwner()).toBe(B.id);
            expect(readParkedSave(A.id)?.blob).toMatchObject({ profile: { teamName: 'Team A' } });
        });

        it('pushes nothing while the answer disagrees and a restore keeps naming the same account', async () => {
            const { auth, sync } = await bootAsA();
            // A server whose save answers name another account while its
            // session names A: the page asks once, then waits for the next
            // checkpoint rather than spinning.
            serve = ({ method, url }) => {
                if (!url.includes('/pmd/save')) return json(200, {});
                calls.push({ method, as: A.id, status: 200 });
                return json(200, { blob: null, revision: 0, accountId: B.id });
            };
            const recheck = vi.spyOn(auth, 'recheckSession');
            // Something makes this page ask whose session it holds: a new
            // session here, which owes a reconcile.
            auth.recheckSession();
            await sync.settled();
            // Ours, and the one the disagreeing answer asked; no more.
            expect(recheck).toHaveBeenCalledTimes(2);

            expect(await sync.pushSnapshot()).toBe(false);
            expect(recheck, 'the checkpoint asks the server again, not the session').toHaveBeenCalledTimes(2);
            expect(puts()).toEqual([]);
            expect(auth.user()?.id).toBe(A.id);
        });
    });

    describe('an api-time from before the field', () => {
        it('answers with no account and checks none: sync carries on as before', async () => {
            bindsAccounts = false;
            const { sync } = await bootAsA();
            expect(await sync.pushSnapshot()).toBe(true);
            expect(stored()).toHaveLength(1);
        });
    });
});

describe('save-account readers', () => {
    it('reads the account an answer is about, and null when it does not say', () => {
        expect(answeredAccount({ accountId: 7 })).toBe(7);
        expect(answeredAccount({ blob: null })).toBeNull();
        expect(answeredAccount(null)).toBeNull();
        expect(answeredAccount({ accountId: 'seven' })).toBeNull();
    });

    it('calls an answer another account’s only when both sides are known and differ', () => {
        expect(isOtherAccount({ accountId: 8 }, 7)).toBe(true);
        expect(isOtherAccount({ accountId: 7 }, 7)).toBe(false);
        expect(isOtherAccount({}, 7)).toBe(false);
        expect(isOtherAccount({ accountId: 8 }, null)).toBe(false);
    });

    it('tells the account refusal from the other 409s', () => {
        expect(isAccountMismatch({ code: SAVE_ERRORS.accountMismatch })).toBe(true);
        expect(isAccountMismatch({ message: SAVE_ERRORS.accountMismatch })).toBe(true);
        expect(isAccountMismatch({ code: SAVE_ERRORS.superseded })).toBe(false);
        expect(isAccountMismatch(null)).toBe(false);
    });
});
