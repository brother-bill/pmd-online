import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService, SIGNED_OUT_ON_PURPOSE_KEY } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { LAST_SYNCED_KEY } from './last-synced';
import {
    PARKED_SAVE_KEY_PREFIX,
    clearSaveOwner,
    readGuestOffered,
    readGuestSave,
    readParkedSave,
    readPendingRestore,
    readSaveOwner,
    writeSaveOwner,
} from './save-owner';
import { CLOUD_SAVE_UNREADABLE_NOTICE } from './cloud-save-unreadable';
import { RECONCILE_LEASE_KEY } from './reconcile-lease';
import {
    GUEST_KEPT_NOTICE,
    NEW_FOR_ACCOUNT_NOTICE,
    OTHER_ACCOUNT_NOTICE,
    SIGNED_OUT_GUEST_NOTICE,
    SIGNED_OUT_NEW_NOTICE,
    SyncService,
    UNPARKED_NOTICE,
} from './sync.service';
import { SAVE_REVISION_NOTICE_KEY } from './save-revision';
import { startPmdAuth } from '../auth/pmd-auth.providers';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * Whose save goes to whose cloud, over the REAL cookie session (ngx-auth's
 * `SessionStore` driving `PmdAuthService`, the real `SyncService`), the way
 * `sync.cookie-session.spec.ts` drives it. Review of #1388:
 *
 * 1. The local save carries its owner. Account A's save is never PUT as
 *    account B's: B's cloud save is restored (A's is parked and comes back),
 *    and a B with no cloud save is asked.
 * 2. Another tab switching accounts is a new, unreconciled session here.
 * 3. A write whose session moved while it was being prepared is dropped.
 * 4. A cloud save that does not parse is reported and the player told.
 *
 * Plus a 401 mid-play and the re-auth after it. Every assertion is about
 * which requests the gate lets out, and as which account.
 */

const A = { id: 7, email: 'a@example.com' };
const B = { id: 8, email: 'b@example.com' };
const LOCAL_AT = '2026-09-19T10:00:00.000Z';
/** Older than anything this device played: the clocks alone would push over it. */
const OLD_AT = '2026-09-01T10:00:00.000Z';
const NEWER_AT = '2026-09-25T10:00:00.000Z';

/** `sealed` registered roster rows and `plain` unregistered ones. */
function sealedRoster(sealed: number, plain: number): PmdSaveBlob['roster'] {
    const row = (i: number, registered: boolean) =>
        ({
            id: `mon-${registered ? 's' : 'p'}${i}`,
            species: 'pikachu',
            dexNo: 25,
            level: 5,
            xp: 0,
            moves: ['tackle'],
            partySlot: -1,
            isBossRecruit: false,
            registered,
            recruitedAt: LOCAL_AT,
        }) as unknown as PmdSaveBlob['roster'][number];
    return [...Array.from({ length: sealed }, (_, i) => row(i, true)), ...Array.from({ length: plain }, (_, i) => row(i, false))];
}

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

/** One request to `/pmd/save`: what, under whose cookies, and for PUT whose team. */
interface SaveCall {
    method: string;
    as: number | null;
    team?: string;
}

describe('SyncService: the local save belongs to an account', () => {
    let server: FakeAuthServer;
    let clouds: Map<number, PmdSaveBlob | null>;
    let calls: SaveCall[];
    let local: PmdSaveBlob;
    let reload: ReturnType<typeof vi.fn>;
    let recreated: boolean;
    /** When set, `getProfile` waits on it (a blob being built). */
    let profileGate: Promise<void> | null;
    let profileReads: number;
    /** When set, the next GET waits on it before answering. */
    let getGate: Promise<void> | null;
    /** Overrides the PUT's answer. */
    let putStatus: number;
    /** Overrides the GET's body. */
    let getBody: (() => unknown) | null;
    /** When set, `importBlob` runs this instead of replacing `local` whole. */
    let importImpl: ((next: PmdSaveBlob) => Promise<void>) | null;
    /** What `isFreshInstall` answers (a wiped profile reads as a fresh install). */
    let fresh: boolean;
    /** When set, every `getRoster` (a read only a whole blob makes, `buildSaveBlob`) awaits it first. */
    let onRoster: (() => Promise<void>) | null;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');
    const methods = () => calls.map(call => call.method);

    function boot(options: { hint?: number } = {}) {
        if (options.hint !== undefined) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: options.hint }));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: reload },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => {
                            profileReads++;
                            if (profileGate) await profileGate;
                            return local.profile;
                        },
                        getRoster: async () => {
                            if (onRoster) await onRoster();
                            return local.roster;
                        },
                        getBag: async () => local.bag,
                        getStorage: async () => local.storage ?? [],
                        getMissions: async () => local.missions ?? [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => fresh,
                        importBlob: async (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            if (importImpl) await importImpl(next);
                            else {
                                local = structuredClone(next);
                                fresh = false;
                            }
                            return NOTHING_KEPT;
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => local.progress,
                        recreated: () => recreated, dexNoRepair: () => null,
                        recreate: async () => {
                            recreated = true;
                            // An empty database: a new install nobody played.
                            local = blob('Rescue Team', LOCAL_AT);
                            fresh = true;
                            return true;
                        },
                    },
                },
            ],
        });
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        return { auth, sync };
    }

    /**
     * Switch account to `who`, chosen in the sign-in dialog: its logout, then
     * the sign-in that follows, then the dialog closing. The save moves once,
     * for the account that signs in, never through a sign-out in between.
     */
    async function switchTo(auth: PmdAuthService, who: typeof A): Promise<void> {
        // The sign-in dialog the switch is chosen in holds `onSignedIn`.
        auth.onSignedIn = () => undefined;
        auth.switchAccount();
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        server.user = who;
        await auth.handleAuthFlowResult('signed_in');
        expect(auth.user()?.id).toBe(who.id);
        auth.onSignedIn = undefined;
        auth.signInClosed();
    }

    /** Sign out here, on purpose (Settings → Account, or the account menu). */
    async function signOut(auth: PmdAuthService): Promise<void> {
        auth.signOut();
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
    }

    /** Sign in as `who` from signed out (the sign-in dialog's return). */
    async function signIn(auth: PmdAuthService, who: typeof A): Promise<void> {
        server.user = who;
        await auth.handleAuthFlowResult('signed_in');
        expect(auth.user()?.id).toBe(who.id);
    }

    /** The line the page will say after its reload (`parkRevisionNotice`). */
    const noticeAfterReload = () => localStorage.getItem(SAVE_REVISION_NOTICE_KEY);

    /** Another tab of this browser signed in as `who` (or out, for null). */
    function otherTabSignsIn(who: typeof A | null): void {
        server.user = who;
        if (who) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: who.id }));
        else localStorage.removeItem(LAST_USER_HINT_KEY);
        window.dispatchEvent(new StorageEvent('storage', { key: LAST_USER_HINT_KEY, storageArea: localStorage }));
    }

    /** Boot signed in as A with no cloud save: the reconcile pushes, and the save becomes A's. */
    async function bootAsA() {
        clouds.set(A.id, null);
        const booted = boot({ hint: A.id });
        expect(await booted.sync.settled()).toBe(true);
        expect(calls).toEqual([
            { method: 'GET', as: A.id },
            { method: 'PUT', as: A.id, team: 'Team A' },
        ]);
        expect(readSaveOwner()).toBe(A.id);
        calls = [];
        return booted;
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        calls = [];
        local = blob('Team A', LOCAL_AT);
        reload = vi.fn();
        recreated = false;
        profileGate = null;
        profileReads = 0;
        getGate = null;
        putStatus = 200;
        getBody = null;
        importImpl = null;
        fresh = false;
        onRoster = null;
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(A.id);
    });

    /** api-time's save routes, answering as whoever the session's cookies name (`server.user`). */
    async function serve({ method, url, body: sent }: SaveApiRequest): Promise<PmdApiAnswer> {
        if (!url.includes('/pmd/save')) return json(200, {});
        const as = server.user?.id ?? null;
        if (method === 'GET') {
            calls.push({ method, as });
            if (getGate) {
                const gate = getGate;
                getGate = null;
                await gate;
            }
            if (as === null) return json(401, {});
            return json(200, getBody ? getBody() : { blob: clouds.get(as) ?? null });
        }
        const body = sent as PmdSaveBlob;
        calls.push({ method, as, team: body.profile.teamName });
        if (putStatus !== 200) return json(putStatus, {});
        if (as === null) return json(401, {});
        clouds.set(as, body);
        return json(200, { savedAt: body.savedAt });
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    describe('one tab, A then B', () => {
        it('B with a cloud save gets it restored; A’s save is never PUT as B’s, and comes back when A signs in again', async () => {
            const { auth, sync } = await bootAsA();
            // B's cloud save is OLDER than A's local save: on the clocks alone
            // (A's stamp ignored for B) this used to push A's save over it.
            clouds.set(B.id, blob('Team B', OLD_AT));

            await switchTo(auth, B);
            expect(await sync.settled()).toBe(true);
            expect(puts(), 'nothing is pushed into B').toEqual([]);
            expect(local.profile.teamName).toBe('Team B');
            expect(clouds.get(B.id)?.profile.teamName).toBe('Team B');
            expect(readSaveOwner()).toBe(B.id);
            expect(readParkedSave(A.id)?.userId, 'A’s save is kept on this device').toBe(A.id);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(OTHER_ACCOUNT_NOTICE);

            // B plays, and B's checkpoints go to B as B's save.
            calls = [];
            expect(await sync.pushSnapshot()).toBe(true);
            expect(puts()).toEqual([{ method: 'PUT', as: B.id, team: 'Team B' }]);

            // A comes back: A's own save is put back and recognised, and B's
            // save is never sent as A's.
            calls = [];
            await switchTo(auth, A);
            expect(await sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(readParkedSave(A.id), 'taken back out').toBeNull();
            expect(readParkedSave(B.id)?.userId).toBe(B.id);
            expect(puts().filter(call => call.team === 'Team B')).toEqual([]);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(UNPARKED_NOTICE);
        });

        it('B with no save anywhere is never shown A’s: A’s is kept, and B starts a new save, pushing nothing', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, null);

            await switchTo(auth, B);
            await sync.settled();
            expect(sync.foreignSave(), 'nothing of A’s is offered to B').toBeNull();
            expect(recreated).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(readSaveOwner()).toBe(B.id);
            expect(readParkedSave(A.id)?.userId, 'A keeps its save').toBe(A.id);
            expect(noticeAfterReload()).toBe(NEW_FOR_ACCOUNT_NOTICE);
            expect(puts()).toEqual([]);
        });

        it('a device from before owners were recorded reads its owner off its sync stamp', async () => {
            clearSaveOwner();
            localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: OLD_AT, contentHash: null, userId: A.id }));
            server.user = B;
            clouds.set(B.id, null);
            const { sync } = boot({ hint: B.id });
            expect(await sync.settled()).toBe(false);
            expect(sync.foreignSave()).not.toBeNull();
            expect(puts()).toEqual([]);
        });

        it('that save’s offer counts the registered Pokémon whose seals stay on A (player report 2026-12-12)', async () => {
            clearSaveOwner();
            localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: OLD_AT, contentHash: null, userId: A.id }));
            local = { ...local, roster: sealedRoster(3, 2) };
            server.user = B;
            clouds.set(B.id, null);
            const { sync } = boot({ hint: B.id });
            expect(await sync.settled()).toBe(false);
            expect(sync.foreignSave()?.registeredLeftBehind).toBe(3);
        });
    });

    describe('a restore interrupted between the park and the owner flip (review of #1392)', () => {
        /** An import that writes the profile and dies: `importBlob` is not rollback-atomic. */
        const dieMidway = async (next: PmdSaveBlob) => {
            local = { ...local, profile: structuredClone(next.profile) };
            throw new Error('import died midway');
        };

        /** The tab closed and opened again, signed in as `who`: a new app over the same storage. */
        function reloadAs(who: typeof A) {
            TestBed.resetTestingModule();
            // A closed tab's reconcile lease runs out (`LEASE_TTL_MS`).
            localStorage.removeItem(RECONCILE_LEASE_KEY);
            server.user = who;
            importImpl = null;
            calls = [];
            return boot({ hint: who.id });
        }

        const parkedTeam = (userId: number) =>
            (readParkedSave(userId)?.blob as PmdSaveBlob | undefined)?.profile.teamName;

        it('B’s cloud restore dies midway: the next load as B finishes it and never parks the half-imported save over A’s', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            importImpl = dieMidway;

            await switchTo(auth, B);
            await sync.settled();
            expect(local.profile.teamName, 'half of B’s save is in').toBe('Team B');
            expect(readPendingRestore()).toEqual({ userId: B.id, from: A.id });
            expect(parkedTeam(A.id)).toBe('Team A');
            // A checkpoint now tries the restore again (and it dies again): nothing is pushed.
            expect(await sync.pushSnapshot().catch(() => false)).toBe(false);
            expect(puts()).toEqual([]);

            const again = reloadAs(B);
            expect(await again.sync.settled()).toBe(true);
            expect(parkedTeam(A.id), 'A’s real save is still the one parked').toBe('Team A');
            expect(local.profile.teamName).toBe('Team B');
            expect(readSaveOwner()).toBe(B.id);
            expect(readPendingRestore()).toBeNull();
            expect(puts()).toEqual([]);

            // …and A gets A's own save back, not B's.
            calls = [];
            await switchTo(again.auth, A);
            expect(await again.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(puts().filter(call => call.team !== 'Team A')).toEqual([]);
        });

        it('…and if A signs in next instead, A’s parked save comes back and the half-imported one is never parked', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            importImpl = dieMidway;
            await switchTo(auth, B);
            await sync.settled();

            const again = reloadAs(A);
            expect(await again.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(readPendingRestore()).toBeNull();
            expect(readParkedSave(A.id), 'taken back out').toBeNull();
            expect(readParkedSave(B.id), 'nothing parked from the mixture').toBeNull();
            expect(puts().filter(call => call.team !== 'Team A')).toEqual([]);
        });

        it('a tab closed mid-import (the import never ends) is finished on the next load', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            let started = false;
            importImpl = next => {
                local = { ...local, profile: structuredClone(next.profile) };
                started = true;
                return new Promise<void>(() => undefined);
            };
            await switchTo(auth, B);
            await vi.waitFor(() => expect(started).toBe(true));
            expect(readSaveOwner(), 'the flip never happened').toBe(A.id);
            void sync;

            const again = reloadAs(B);
            expect(await again.sync.settled()).toBe(true);
            expect(readSaveOwner()).toBe(B.id);
            expect(readPendingRestore()).toBeNull();
            expect(parkedTeam(A.id)).toBe('Team A');
            expect(puts()).toEqual([]);
        });

        it('a session that moves during the import still leaves the restored save with its owner', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            let finish!: () => void;
            let started = false;
            importImpl = next =>
                new Promise<void>(resolve => {
                    started = true;
                    finish = () => {
                        local = structuredClone(next);
                        resolve();
                    };
                });
            await switchTo(auth, B);
            await vi.waitFor(() => expect(started).toBe(true));

            importImpl = null;
            otherTabSignsIn(A);
            finish();
            await vi.waitFor(() => expect(auth.user()?.id).toBe(A.id));
            await sync.settled();
            // B's save was restored, so it is B's (parked for B when A took
            // the device back), and A's own came back.
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(parkedTeam(B.id)).toBe('Team B');
            expect(puts().filter(call => call.team !== 'Team A')).toEqual([]);
        });

        it('a session that moves BEFORE the import (while A’s save is parked) restores nothing, as nobody', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            const C = { id: 9, email: 'c@example.com' };
            clouds.set(C.id, null);
            let open!: () => void;
            const released = new Promise<void>(resolve => (open = resolve));
            let parking = false;
            // Gate the park's read: the first blob built after B's GET.
            onRoster = async () => {
                if (parking || !calls.some(call => call.method === 'GET' && call.as === B.id)) return;
                parking = true;
                await released;
            };
            await switchTo(auth, B);
            await vi.waitFor(() => expect(parking).toBe(true));

            // Another tab signs in as C while B's pass is parking A's save.
            otherTabSignsIn(C);
            await vi.waitFor(() => expect(auth.user()?.id).toBe(C.id));
            onRoster = null;
            open();
            await sync.settled();

            // B's save never went in: C, with no save anywhere, starts a new
            // one (A's is kept), and nobody's data is stamped C's.
            expect(local.profile.teamName).not.toBe('Team B');
            expect(recreated).toBe(true);
            expect(readSaveOwner()).toBe(C.id);
            expect(readPendingRestore()).toBeNull();
            expect(sync.foreignSave(), 'C is never shown A’s save').toBeNull();
            expect(parkedTeam(A.id)).toBe('Team A');
            expect(puts()).toEqual([]);
        });

        it('B’s unpark dies midway: the next load as B redoes it from B’s parked copy, and A’s parked copy stays A’s', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            await switchTo(auth, B);
            await sync.settled();
            local = { ...local, profile: { ...local.profile, teamName: 'Team B played' } };
            await switchTo(auth, A);
            await sync.settled();
            expect(parkedTeam(B.id)).toBe('Team B played');

            // B again: A's save is parked, B's comes back, and the import dies.
            importImpl = dieMidway;
            await switchTo(auth, B);
            await sync.settled();
            expect(readPendingRestore()).toEqual({ userId: B.id, from: A.id });
            expect(parkedTeam(A.id)).toBe('Team A');
            expect(parkedTeam(B.id), 'kept until the owner moves').toBe('Team B played');

            const again = reloadAs(B);
            expect(await again.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team B played');
            expect(readSaveOwner()).toBe(B.id);
            expect(readParkedSave(B.id)).toBeNull();
            expect(parkedTeam(A.id), 'never overwritten by the mixture').toBe('Team A');
        });

        it('…and if A signs in next instead, A’s parked copy comes back and B’s stays parked', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            await switchTo(auth, B);
            await sync.settled();
            await switchTo(auth, A);
            await sync.settled();

            importImpl = dieMidway;
            await switchTo(auth, B);
            await sync.settled();

            const again = reloadAs(A);
            expect(await again.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(parkedTeam(B.id)).toBe('Team B');
            expect(readParkedSave(A.id)).toBeNull();
            expect(puts().filter(call => call.team !== 'Team A')).toEqual([]);
        });

        it('a restore left pending with nothing to finish it from asks the player rather than adopting the mixture', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));
            importImpl = dieMidway;
            await switchTo(auth, B);
            await sync.settled();

            // C has no cloud save and nothing parked here.
            const C = { id: 9, email: 'c@example.com' };
            clouds.set(C.id, null);
            const again = reloadAs(C);
            expect(await again.sync.settled()).toBe(false);
            expect(again.sync.foreignSave()?.kept, 'A’s save from before is still parked').toBe(true);
            expect(again.sync.foreignSave()?.interrupted, 'only a new save is offered').toBe(true);
            expect(puts()).toEqual([]);
            expect(parkedTeam(A.id)).toBe('Team A');
            expect(readParkedSave(B.id)).toBeNull();

            // "Carry it over" is refused even if asked for: the mixture is never pushed as C's.
            expect(await again.sync.adoptForeignSave()).toBe(false);
            expect(again.sync.foreignSave(), 'still asking').not.toBeNull();
            expect(puts()).toEqual([]);
            expect(readSaveOwner()).not.toBe(C.id);

            expect(await again.sync.startNewSave()).toBe(true);
            expect(recreated).toBe(true);
            expect(readSaveOwner()).toBe(C.id);
            expect(readPendingRestore()).toBeNull();
            expect(puts()).toEqual([]);
        });

        it('a restore that died after wiping the profile (the database reads as a fresh install) is still finished, not adopted', async () => {
            const { auth, sync } = await bootAsA();
            // A plays on after the push: only the parked copy has this.
            local = { ...local, profile: { ...local.profile, teamName: 'Team A played' } };
            clouds.set(B.id, blob('Team B', OLD_AT));
            importImpl = async () => {
                fresh = true;
                throw new Error('import died after the wipe');
            };
            await switchTo(auth, B);
            await sync.settled();
            expect(readPendingRestore()).toEqual({ userId: B.id, from: A.id });

            // A signs in next: the "fresh" database is not A's to adopt, and
            // A's cloud save is older than what A parked here.
            const again = reloadAs(A);
            expect(await again.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A played');
            expect(readSaveOwner()).toBe(A.id);
            expect(readPendingRestore()).toBeNull();
            expect(readParkedSave(A.id)).toBeNull();
            expect(puts().filter(call => call.team !== 'Team A played')).toEqual([]);
        });
    });

    describe('the cases #1392 left out', () => {
        it('a device from before owners were recorded, signed in again as the stamp’s account, is not asked and records the owner', async () => {
            local = blob('Team A', OLD_AT);
            localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: OLD_AT, contentHash: null, userId: A.id }));
            clouds.set(A.id, blob('Team A', OLD_AT));
            const { sync } = boot({ hint: A.id });
            expect(await sync.settled()).toBe(true);
            expect(sync.foreignSave()).toBeNull();
            expect(sync.conflict()).toBeNull();
            expect(readSaveOwner()).toBe(A.id);
            expect(readParkedSave(A.id)).toBeNull();
        });

        it('…and an older parked copy for the stamp’s account is never overwritten from a save only the stamp names', async () => {
            clearSaveOwner();
            const parked = { userId: A.id, parkedAt: OLD_AT, blob: blob('Team A parked', OLD_AT), stamp: null, revision: null };
            localStorage.setItem(`${PARKED_SAVE_KEY_PREFIX}${A.id}`, JSON.stringify(parked));
            localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: OLD_AT, contentHash: null, userId: A.id }));
            server.user = B;
            clouds.set(B.id, blob('Team B', OLD_AT));
            const { sync } = boot({ hint: B.id });
            expect(await sync.settled(), 'asked, never replaced').toBe(false);
            expect(sync.conflict()?.server.profile.teamName).toBe('Team B');
            expect((readParkedSave(A.id)?.blob as PmdSaveBlob).profile.teamName).toBe('Team A parked');
            expect(local.profile.teamName).toBe('Team A');
        });

        describe('the browser refuses the park (storage full)', () => {
            beforeEach(() => {
                const setItem = Storage.prototype.setItem;
                vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
                    if (key.startsWith(PARKED_SAVE_KEY_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
                    setItem.call(this, key, value);
                });
            });

            it('B with a cloud save is asked restore-or-keep, and A’s save is not replaced', async () => {
                const { auth, sync } = await bootAsA();
                clouds.set(B.id, blob('Team B', OLD_AT));
                await switchTo(auth, B);
                expect(await sync.settled()).toBe(false);
                expect(sync.conflict()?.server.profile.teamName).toBe('Team B');
                expect(local.profile.teamName).toBe('Team A');
                expect(readParkedSave(A.id)).toBeNull();
                expect(puts()).toEqual([]);
            });

            it('B with no cloud save is told no copy was kept, and offered only a new save', async () => {
                const { auth, sync } = await bootAsA();
                clouds.set(B.id, null);
                await switchTo(auth, B);
                expect(await sync.settled()).toBe(false);
                expect(sync.foreignSave()?.kept).toBe(false);
                expect(sync.foreignSave()?.privateSave).toBe(true);
                // A's save is never carried over to B, even when asked.
                expect(await sync.adoptForeignSave()).toBe(false);
                expect(puts()).toEqual([]);
                expect(local.profile.teamName).toBe('Team A');
            });
        });
    });

    describe('one local save per account, plus the guest’s (owner 2026-12-13, account-management §7)', () => {
        /** Another tab signed out ON PURPOSE: its confirmed logout wrote the marker first. */
        function otherTabSignsOut(): void {
            localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
            otherTabSignsIn(null);
        }

        /** Boot signed out with `teamName` on the device, nobody's: a guest's game. */
        async function bootAsGuest(teamName = 'Team Guest') {
            clearSaveOwner();
            server.user = null;
            local = blob(teamName, LOCAL_AT);
            const booted = boot();
            await booted.auth.sessionReady;
            expect(booted.auth.isSignedIn()).toBe(false);
            return booted;
        }

        const guestTeam = () => (readGuestSave()?.blob as PmdSaveBlob | undefined)?.profile.teamName;

        /** A save with progress (a dungeon cleared): a cloud save that is one, not a game started and left. */
        function played(teamName: string, at: string): PmdSaveBlob {
            const save = blob(teamName, at);
            return { ...save, progress: { ...save.progress, clearedIds: ['tiny-woods'] } } as PmdSaveBlob;
        }

        /** The reload a sign-out's new guest game ends in: a new page over the same storage. */
        function reloadPage() {
            // The logout cleared the cookies (the fake server does not by itself).
            server.user = null;
            TestBed.resetTestingModule();
            localStorage.removeItem(RECONCILE_LEASE_KEY);
            recreated = false;
            calls = [];
            return boot();
        }

        it('switching between two accounts: each gets its own save back, and neither is ever pushed as the other’s', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));

            await switchTo(auth, B);
            expect(await sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team B');
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            local = { ...local, profile: { ...local.profile, teamName: 'Team B played' } };

            await switchTo(auth, A);
            expect(await sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect((readParkedSave(B.id)?.blob as PmdSaveBlob).profile.teamName).toBe('Team B played');

            await switchTo(auth, B);
            expect(await sync.settled()).toBe(true);
            expect(local.profile.teamName, 'B’s own play, kept here, not the older cloud copy').toBe('Team B played');
            expect(puts().filter(call => (call.as === A.id) !== call.team?.startsWith('Team A'))).toEqual([]);
            expect(reload, 'no sign-out move between the two halves of a switch').not.toHaveBeenCalled();
        });

        it('guest, then sign-in to an account with a cloud save: the guest’s save is kept, never pushed, and the account’s loaded', async () => {
            const { auth, sync } = await bootAsGuest();
            clouds.set(A.id, played('Team A cloud', OLD_AT));

            await signIn(auth, A);
            expect(await sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A cloud');
            expect(readSaveOwner()).toBe(A.id);
            expect(guestTeam()).toBe('Team Guest');
            expect(puts().filter(call => call.team === 'Team Guest')).toEqual([]);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(GUEST_KEPT_NOTICE);
        });

        it('guest, then sign-in to an account with no save: asked once; “start a new save” keeps the guest’s, and nobody is asked again', async () => {
            const { auth, sync } = await bootAsGuest();
            clouds.set(A.id, null);
            clouds.set(B.id, null);

            await signIn(auth, A);
            expect(await sync.settled(), 'a question is open').toBe(false);
            expect(sync.foreignSave()).toMatchObject({ guest: true, kept: true, local: { profile: { teamName: 'Team Guest' } } });
            expect(sync.foreignSave()?.registeredLeftBehind, 'nothing sealed, nothing to warn about').toBe(0);
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toEqual([]);

            expect(await sync.startNewSave()).toBe(true);
            expect(recreated).toBe(true);
            expect(readSaveOwner()).toBe(A.id);
            expect(guestTeam(), 'the guest’s save stays kept').toBe('Team Guest');
            expect(readGuestOffered()).toBe(true);

            // Another account with no save: a new save, without asking again.
            recreated = false;
            await switchTo(auth, B);
            await sync.settled();
            expect(sync.foreignSave()).toBeNull();
            expect(readSaveOwner()).toBe(B.id);
            expect(guestTeam()).toBe('Team Guest');
            expect(puts().filter(call => call.team === 'Team Guest')).toEqual([]);
        });

        it('the guest’s save holding Pokémon registered on another account says how many stay there', async () => {
            const { auth, sync } = await bootAsGuest();
            local = { ...local, roster: sealedRoster(2, 1) };
            clouds.set(A.id, null);
            await signIn(auth, A);
            expect(await sync.settled()).toBe(false);
            expect(sync.foreignSave()).toMatchObject({ guest: true, registeredLeftBehind: 2 });
        });

        it('guest, then sign-in, and “move it into this account”: pushed as the account’s, and the guest copy goes', async () => {
            const { auth, sync } = await bootAsGuest();
            clouds.set(A.id, null);
            await signIn(auth, A);
            await sync.settled();

            expect(await sync.adoptForeignSave()).toBe(true);
            expect(puts()).toEqual([{ method: 'PUT', as: A.id, team: 'Team Guest' }]);
            expect(readSaveOwner()).toBe(A.id);
            expect(readGuestSave(), 'moved, not copied').toBeNull();
            expect(readGuestOffered()).toBe(false);
        });

        it('sign-out, then guest: the account’s save is kept and a new guest game starts; signing in again brings it back', async () => {
            const { auth, sync } = await bootAsA();
            await signOut(auth);
            await sync.settled();
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            expect(recreated).toBe(true);
            expect(readSaveOwner(), 'the new game is nobody’s').toBeNull();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(noticeAfterReload()).toBe(SIGNED_OUT_NEW_NOTICE);

            // The page reloads into the new game, and the guest plays.
            const after = reloadPage();
            await after.auth.sessionReady;
            local = blob('Team Guest', LOCAL_AT);
            fresh = false;
            expect(await after.sync.pushSnapshot(), 'a guest pushes nothing').toBe(false);

            await signIn(after.auth, A);
            expect(await after.sync.settled()).toBe(true);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(guestTeam()).toBe('Team Guest');
            expect(puts().filter(call => call.team === 'Team Guest')).toEqual([]);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(UNPARKED_NOTICE);
        });

        it('sign-out with a guest save kept: the guest’s comes back, and the account’s is kept', async () => {
            const { auth, sync } = await bootAsGuest();
            clouds.set(A.id, played('Team A cloud', OLD_AT));
            await signIn(auth, A);
            await sync.settled();
            local = { ...local, profile: { ...local.profile, teamName: 'Team A played' } };

            await signOut(auth);
            await sync.settled();
            expect(local.profile.teamName).toBe('Team Guest');
            expect(readSaveOwner()).toBeNull();
            expect(readGuestSave(), 'back on the device, so no second copy').toBeNull();
            expect((readParkedSave(A.id)?.blob as PmdSaveBlob).profile.teamName).toBe('Team A played');
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(SIGNED_OUT_GUEST_NOTICE);
            expect(localStorage.getItem(LAST_SYNCED_KEY), 'no cloud copy is the guest’s').toBeNull();
        });

        it('a switch in another tab is handled as one here: A’s save is kept, and B’s loaded', async () => {
            const { sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));

            // The other tab's Switch account: its logout (on purpose), then B.
            localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
            otherTabSignsIn(B);
            await vi.waitFor(() => expect(readSaveOwner()).toBe(B.id));
            await sync.settled();
            expect(local.profile.teamName).toBe('Team B');
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            expect(puts().filter(call => call.team === 'Team A')).toEqual([]);
        });

        it('a sign-out in another tab moves the save here too: A’s is kept, and a new guest game starts', async () => {
            const { auth, sync } = await bootAsA();
            otherTabSignsOut();
            await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
            await vi.waitFor(() => expect(recreated).toBe(true));
            await sync.settled();
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            expect(readSaveOwner()).toBeNull();
            expect(puts()).toEqual([]);
        });

        it('an expiry moves nothing: another tab’s session ending without a sign-out leaves A’s save on screen', async () => {
            const { auth, sync } = await bootAsA();
            otherTabSignsIn(null);
            await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
            await sync.settled();
            expect(recreated).toBe(false);
            expect(local.profile.teamName).toBe('Team A');
            expect(readSaveOwner()).toBe(A.id);
            expect(readParkedSave(A.id)).toBeNull();
        });

        it('a sign-out found at startup (the tab closed before it moved the save) is finished at boot', async () => {
            localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
            server.user = null;
            const { sync } = boot();
            await vi.waitFor(() => expect(recreated).toBe(true));
            await sync.settled();
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            expect(readSaveOwner()).toBeNull();
        });
    });

    describe('two tabs', () => {
        it('another tab signing in as B makes this tab reconcile before it pushes, and A’s save is never pushed as B’s', async () => {
            const { auth, sync } = await bootAsA();
            clouds.set(B.id, blob('Team B', OLD_AT));

            // Tab 1 signed out and in as B. This tab made no request since.
            otherTabSignsIn(B);
            // Its next checkpoint, at once: it waits for a reconcile of the
            // new session, which restores B's cloud save, and only then sends
            // (B's own save, as B's).
            await sync.pushSnapshot();
            await sync.settled();
            expect(auth.user()?.id).toBe(B.id);
            expect(calls[0], 'a GET first, under B’s cookies').toEqual({ method: 'GET', as: B.id });
            expect(puts().filter(call => call.team === 'Team A'), 'A’s save is never sent as B’s').toEqual([]);
            expect(local.profile.teamName).toBe('Team B');
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
        });

        it('another tab signing out signs this one out, and nothing is pushed', async () => {
            const { auth, sync } = await bootAsA();
            otherTabSignsIn(null);
            await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
            expect(await sync.pushSnapshot()).toBe(false);
            expect(calls).toEqual([]);
        });

        it('another tab restoring the same account changes nothing', async () => {
            const { sync } = await bootAsA();
            otherTabSignsIn(A);
            expect(await sync.pushSnapshot()).toBe(true);
            expect(methods(), 'still reconciled: a plain push').toEqual(['PUT']);
        });

        it('an open question about A’s saves is withdrawn when another tab switches to B', async () => {
            const { sync } = await bootAsA();
            // Another device pushed a newer save for A: the next pass asks.
            clouds.set(A.id, blob('Team A elsewhere', NEWER_AT));
            await switchTo(TestBed.inject(PmdAuthService), A);
            await sync.settled();
            expect(sync.conflict()).not.toBeNull();

            clouds.set(B.id, null);
            otherTabSignsIn(B);
            expect(sync.conflict(), 'not B’s question').toBeNull();
            await vi.waitFor(() => expect(readSaveOwner()).toBe(B.id));
            expect(recreated, 'B starts a new save; A’s is kept').toBe(true);
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
            expect(puts()).toEqual([]);
        });
    });

    describe('a session that moves under a write', () => {
        it('a checkpoint whose session moves while its blob is built is dropped before it is sent', async () => {
            const { sync } = await bootAsA();
            let open!: () => void;
            profileGate = new Promise<void>(resolve => (open = resolve));
            const reads = profileReads;
            const push = sync.pushSnapshot();
            await vi.waitFor(() => expect(profileReads).toBeGreaterThan(reads));

            clouds.set(B.id, null);
            otherTabSignsIn(B);
            profileGate = null;
            open();
            expect(await push).toBe(false);
            await sync.settled();
            expect(puts(), 'neither the old checkpoint nor the new session pushed').toEqual([]);
        });

        it('a reconcile whose session moves before the server answers decides nothing for it', async () => {
            writeSaveOwner(A.id);
            clouds.set(A.id, null);
            let answer!: () => void;
            getGate = new Promise<void>(resolve => (answer = resolve));
            const { auth, sync } = boot({ hint: A.id });
            await vi.waitFor(() => expect(calls).toEqual([{ method: 'GET', as: A.id }]));

            // The GET left under A's cookies, and its "no cloud save" would
            // be a push. The session moves before it lands.
            clouds.set(B.id, null);
            otherTabSignsIn(B);
            answer();
            await vi.waitFor(() => expect(auth.user()?.id).toBe(B.id));
            await sync.settled();
            expect(puts()).toEqual([]);
            expect(readSaveOwner(), 'B starts its own save instead').toBe(B.id);
            expect(readParkedSave(A.id)?.userId).toBe(A.id);
        });
    });

    describe('a 401 mid-play, then signing in again', () => {
        it('a checkpoint refused 401 with a refused renewal signs out; signing back in reconciles before any push', async () => {
            const { auth, sync } = await bootAsA();
            putStatus = 401;
            expect(await sync.pushSnapshot()).toBe(false);
            await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
            putStatus = 200;

            // Another device pushed for A meanwhile.
            clouds.set(A.id, blob('Team A elsewhere', NEWER_AT));
            calls = [];
            server.user = A;
            await auth.handleAuthFlowResult('signed_in');
            expect(await sync.pushSnapshot()).toBe(false);
            expect(methods()).toEqual(['GET']);
            expect(sync.conflict()?.server.profile.teamName).toBe('Team A elsewhere');
        });

        it('…and signing back in as another account never pushes A’s save', async () => {
            const { auth, sync } = await bootAsA();
            putStatus = 401;
            expect(await sync.pushSnapshot()).toBe(false);
            await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
            putStatus = 200;

            clouds.set(B.id, null);
            calls = [];
            server.user = B;
            await auth.handleAuthFlowResult('signed_in');
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toEqual([]);
            expect(readParkedSave(A.id)?.userId, 'A’s save is kept for A').toBe(A.id);
            expect(readSaveOwner()).toBe(B.id);
        });
    });

    describe('a cloud save this build cannot read', () => {
        it('is reported and the player told, once a page, and nothing is pushed over it', async () => {
            getBody = () => ({ blob: { profile: 'not a profile' } });
            const reports: unknown[] = [];
            const { sync } = boot({ hint: A.id });
            vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockImplementation(
                where => error => reports.push({ where, error }),
            );
            const notices = TestBed.inject(TransferNoticeService);

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toEqual([]);
            expect(notices.notice()?.key).toBe(CLOUD_SAVE_UNREADABLE_NOTICE);
            expect(reports).toHaveLength(1);
            expect(reports[0]).toMatchObject({ where: 'sync/unreadable-cloud-save' });
            expect(String((reports[0] as { error: Error }).error.message)).toContain('profile');
            expect(String((reports[0] as { error: Error }).error.message)).not.toContain('not a profile');

            // The next checkpoint asks again, still pushes nothing, and says nothing new.
            notices.dismiss();
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toEqual([]);
            expect(notices.notice()).toBeNull();
            expect(reports).toHaveLength(1);
        });
    });
});
