import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import type { HomeVisibility } from '../../../shared/lib/home-snapshot/home-snapshot';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SAVE_SLOT_POINTER_KEY } from '../../../core/services/save-slots/save-slot-pointer';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { clearSaveOwner, writeSaveOwner } from '../../../core/services/sync/save-owner';
import { SyncService } from '../../../core/services/sync/sync.service';
import type { PlaySaveState } from '../../../core/services/sync/sync.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { enInstant } from '../../../../testing/en-pack';
import { answerPmdRequest, failPmdRequestOffline } from '../../../../testing/pmd-api-testing';
import { readVisitorSetting } from '../lib/visitor-setting';
import { HomeResidentsService } from './home-residents.service';
import { HomeVisitorRetryService } from './home-visitor-retry.service';
import { HomeService } from './home.service';

/**
 * The visitor setting reaches the server (doc 22 §6.2): what is sent, when it
 * is sent again, and which answers count, through the real `HomeService` and
 * `HomeVisitorRetryService`. A "reload" is a new injector over the same
 * localStorage and the same saved home.
 */
const MINE = '/api/pmd/homes/mine';
const A = 7;
const B = 8;
const { waitsMs, onlineGapMs } = BALANCE.homeVisitorRetry;

/** What outlives a reload: the saved home. */
class DeviceSave {
    home: Record<string, unknown> = { id: 'main', tier: 1, visibility: 'public' };
    async getHome() { return this.home; }
    async updateHome(patch: Record<string, unknown>) { return (this.home = { ...this.home, ...patch }); }
    async changeHomeIfOwned(change: (home: unknown) => Record<string, unknown> | null) {
        const patch = change(this.home);
        return patch ? this.updateHome(patch) : this.home;
    }
    async getProfile() { return { teamName: 'Team Test', rankPoints: 0, settings: {} }; }
    async getLeader() { return { species: 'Pikachu' }; }
}

class Session {
    accountVersion = 0;
    restoring = false;
    readonly sessionStarted$ = new Subject<void>();
    private readonly signedIn = signal<number | null>(null);
    constructor(account: number | null) { this.account = account; }
    get account() { return this.signedIn(); }
    set account(account: number | null) { this.signedIn.set(account); }
    isSignedIn() { return this.account !== null; }
    resolving() { return this.restoring; }
    user() { return this.account === null ? null : { id: this.account, email: '' }; }
    renewSession() { return Promise.resolve(false); }
    signIn(account: number) {
        this.account = account;
        this.accountVersion++;
        this.sessionStarted$.next();
    }
    signOut() {
        this.account = null;
        this.accountVersion++;
    }
}

describe('the visitor setting, until the server has it', () => {
    let save: DeviceSave;
    let session: Session;
    let saveState: PlaySaveState;
    /** Holds the start's reconcile open until resolved. */
    let reconcile: Promise<void>;
    let homes: HomeService;
    let http: HttpTestingController;

    /** Start the app on this device, `account` signed in (null: nobody), and let it settle. */
    async function boot(account: number | null = A): Promise<void> {
        TestBed.resetTestingModule();
        session = new Session(account);
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: session },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { readyForPlay: () => reconcile.then(() => (session.isSignedIn() ? saveState : 'guest')) } },
                { provide: HomeResidentsService, useValue: { residents: async () => [] } },
                { provide: StoryStateService, useValue: { cast: async () => null } },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            ],
        });
        homes = TestBed.inject(HomeService);
        http = TestBed.inject(HttpTestingController);
        TestBed.inject(HomeVisitorRetryService).start();
        await tick();
    }

    /** Let what is due now run, or what is due within `ms`. */
    const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

    /** The one request out, by method and (for a PUT) the setting it carries. */
    function sent(expected: 'DELETE' | HomeVisibility) {
        const request = http.expectOne(MINE);
        const { method, body } = request.request;
        expect(method === 'PUT' ? (body as { visibility: string }).visibility : method).toBe(expected);
        return request;
    }
    async function landed(expected: 'DELETE' | HomeVisibility) {
        const request = sent(expected);
        answerPmdRequest(request, request.request.method === 'DELETE' ? { status: 204 } : {});
        await tick();
    }
    async function offline(expected: 'DELETE' | HomeVisibility) {
        failPmdRequestOffline(sent(expected));
        await tick();
    }
    const quiet = () => http.expectNone(MINE);
    async function change(setting: HomeVisibility) {
        void homes.setVisibility(setting);
        await tick();
    }
    const pending = (account = A) => readVisitorSetting(account)?.pending;

    beforeEach(async () => {
        vi.useFakeTimers();
        save = new DeviceSave();
        saveState = 'ready';
        reconcile = Promise.resolve();
        writeSaveOwner(A);
        await boot();
        quiet();
    });
    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('is confirmed by the answer, and never sent again', async () => {
        await change('friends');
        expect(pending()).toBe(true);
        await landed('friends');
        expect(pending()).toBe(false);
        await boot();
        window.dispatchEvent(new Event('online'));
        await tick(60 * 60_000);
        quiet();
    });

    it.each([['private', 'DELETE'], ['friends', 'friends']] as const)('sends a failed change to %s again after a reload', async (setting, wire) => {
        await change(setting);
        await offline(wire);
        expect(save.home['visibility']).toBe(setting);
        await boot();
        await landed(wire);
        expect(pending()).toBe(false);
    });

    it('sends again after a reload that came before any answer', async () => {
        await change('private');
        sent('DELETE');
        await boot();
        await landed('DELETE');
        expect(pending()).toBe(false);
    });

    it.each([500, 429])('waits longer between tries after a %s, then stops', async status => {
        await change('private');
        const refuse = async () => {
            answerPmdRequest(sent('DELETE'), { status, body: {} });
            await tick();
        };
        await refuse();
        for (const wait of waitsMs) {
            await tick(wait - 1);
            quiet();
            await tick(1);
            await refuse();
        }
        await tick(24 * 60 * 60_000);
        quiet();
        expect(pending()).toBe(true);
    });

    it('gives a request that never answers its timeout, then tries again', async () => {
        await change('private');
        expect(sent('DELETE').cancelled).toBe(false);
        await tick(BALANCE.homeApiTimeoutMs + waitsMs[0]);
        await landed('DELETE');
        expect(pending()).toBe(false);
    });

    it('does not repeat a layout the server refused until the next start', async () => {
        await change('friends');
        answerPmdRequest(sent('friends'), { status: 400, body: {} });
        await tick(24 * 60 * 60_000);
        TestBed.inject(SavePushedEvents).emit();
        await tick();
        quiet();
        await boot();
        await landed('friends');
    });

    it('sends when the browser is back online, at most once per gap', async () => {
        await change('private');
        await offline('DELETE');
        for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('online'));
        await tick(onlineGapMs - 1);
        quiet();
        await tick(1);
        await offline('DELETE');
        // Past the tries of its own that follow, so what is sent is the return's.
        for (const wait of waitsMs) {
            await tick(wait);
            await offline('DELETE');
        }
        await tick(onlineGapMs);
        quiet();
        window.dispatchEvent(new Event('online'));
        await tick();
        await landed('DELETE');
        expect(pending()).toBe(false);
    });

    describe('a change made while the start is still looking', () => {
        let reconciled: () => void;
        beforeEach(async () => {
            reconcile = new Promise(resolve => { reconciled = resolve; });
            await boot();
        });

        it.each([
            ['the reconcile answers after the change failed', async () => { await offline('friends'); reconciled(); }],
            ['the reconcile answers while the change is out', async () => { reconciled(); await tick(); await offline('friends'); }],
        ])('waits before it sends again: %s', async (_label, fail) => {
            await change('friends');
            await fail();
            await tick(waitsMs[0] - 1);
            quiet();
            await tick(1);
            await landed('friends');
        });
    });

    describe('two quick changes', () => {
        it('sends the second after the first, and only its answer confirms', async () => {
            await change('friends');
            await change('private');
            // The DELETE waits: a PUT still out must not land on top of it.
            const first = sent('friends');
            quiet();
            answerPmdRequest(first);
            await tick();
            expect(pending()).toBe(true);
            await landed('DELETE');
            expect(pending()).toBe(false);
        });

        it('keeps the newest when the first fails', async () => {
            await change('private');
            await change('public');
            await offline('DELETE');
            await landed('public');
            expect(readVisitorSetting(A)).toMatchObject({ setting: 'public', pending: false });
            await tick(60 * 60_000);
            quiet();
        });

        it('sends the newest again when an older request may have landed over it', async () => {
            await change('public');
            // Another tab closed the door, and its request was answered first.
            const note = { setting: 'private', id: 'other-tab', slot: 1, pending: false };
            localStorage.setItem(`pmd.home.visitorSetting.${A}`, JSON.stringify(note));
            save.home['visibility'] = 'private';
            await landed('public');
            expect(pending()).toBe(true);
            await tick(waitsMs[0]);
            await landed('DELETE');
            expect(pending()).toBe(false);
        });
    });

    it('a home edit that lands confirms the setting it carried', async () => {
        await change('friends');
        await offline('friends');
        void homes.publishNow();
        await tick();
        await landed('friends');
        expect(pending()).toBe(false);
    });

    describe('the warning that a change has not arrived', () => {
        const WARNING = 'This change has not reached the server yet. Until it does, your home may still be open to the people it was open to before. We\'ll keep trying.';
        const notices = () => TestBed.inject(ScreenNoticeService);
        const warning = () => {
            TestBed.tick();
            return notices().current()?.text ?? null;
        };
        /** The tries still to come after a change's own, each with no answer. */
        async function retriesFail(wire: 'DELETE' | HomeVisibility, waits: readonly number[] = waitsMs) {
            for (const wait of waits) {
                await tick(wait);
                await offline(wire);
            }
        }
        async function changeFails(setting: HomeVisibility) {
            await change(setting);
            const wire = setting === 'private' ? 'DELETE' : setting;
            await offline(wire);
            await retriesFail(wire);
        }

        it('comes within two minutes, however slowly the tries fail', () => {
            const waits = waitsMs.reduce((sum, wait) => sum + wait, 0);
            expect(waitsMs).toHaveLength(3);
            expect(waits + (waitsMs.length + 1) * BALANCE.homeApiTimeoutMs).toBeLessThanOrEqual(120_000);
        });

        it('is shown when the third retry has failed too, not before, and stays', async () => {
            await change('private');
            await offline('DELETE');
            await retriesFail('DELETE', waitsMs.slice(0, 2));
            expect(warning()).toBeNull();
            await retriesFail('DELETE', waitsMs.slice(2));
            expect(warning()).toBe(WARNING);
            await tick(60 * 60_000);
            expect(warning()).toBe(WARNING);
        });

        it('goes by itself when a later try lands', async () => {
            await changeFails('private');
            window.dispatchEvent(new Event('online'));
            await tick(onlineGapMs);
            expect(warning()).toBe(WARNING);
            await landed('DELETE');
            expect(warning()).toBeNull();
        });

        it('is said once per change: dismissed, the tries go on without it, a reload in between or not', async () => {
            await changeFails('private');
            expect(warning()).toBe(WARNING);
            notices().dismiss();
            window.dispatchEvent(new Event('online'));
            await tick(onlineGapMs);
            await offline('DELETE');
            await retriesFail('DELETE');
            expect(warning()).toBeNull();
            await boot();
            await offline('DELETE');
            await retriesFail('DELETE');
            expect(warning()).toBeNull();
            await boot();
            await landed('DELETE');
            expect(pending()).toBe(false);
        });

        it('is not said again for the same choice picked again, but is for another change', async () => {
            await changeFails('friends');
            notices().dismiss();
            await changeFails('friends');
            expect(warning()).toBeNull();
            await changeFails('private');
            expect(warning()).toBe(WARNING);
        });

        it.each([
            ['private', 'friends'], ['private', 'public'], ['friends', 'public'],
        ] as const)('says nothing when %s became %s, and sends it all the same', async (from, to) => {
            save.home['visibility'] = from;
            await changeFails(to);
            expect(warning()).toBeNull();
            window.dispatchEvent(new Event('online'));
            await tick(onlineGapMs);
            await landed(to);
        });

        it('says nothing when the door was never set, so nothing was ever open', async () => {
            delete save.home['visibility'];
            await changeFails('private');
            expect(warning()).toBeNull();
        });

        it('counts from what the server may hold, not from the last thing picked', async () => {
            // Open at the server; shut, then friends, neither of them answered.
            await change('private');
            await offline('DELETE');
            await changeFails('friends');
            expect(warning()).toBe(WARNING);
        });

        it('says nothing when the server has already closed the home', async () => {
            await change('private');
            await landed('DELETE');
            await changeFails('friends');
            expect(warning()).toBeNull();
        });

        it('goes when a newer change takes its place', async () => {
            await changeFails('private');
            expect(warning()).toBe(WARNING);
            await change('public');
            expect(warning()).toBeNull();
            await landed('public');
        });

        it('goes when another tab gets the answer', async () => {
            await changeFails('private');
            const key = `pmd.home.visitorSetting.${A}`;
            localStorage.setItem(key, JSON.stringify({ ...readVisitorSetting(A), pending: false }));
            window.dispatchEvent(new StorageEvent('storage', { key }));
            expect(warning()).toBeNull();
        });

        it.each([
            ['signs out', () => session.signOut()],
            ['switches', () => session.signIn(B)],
        ])('goes when the account %s', async (_label, leave) => {
            await changeFails('private');
            expect(warning()).toBe(WARNING);
            leave();
            expect(warning()).toBeNull();
            await tick();
        });

        it('comes for a game started while the server is down, whose save has no answer either', async () => {
            await change('friends');
            await offline('friends');
            saveState = 'unanswered';
            await boot();
            for (const wait of waitsMs) {
                expect(warning()).toBeNull();
                await tick(wait);
            }
            expect(warning()).toBe(WARNING);
            await tick(60 * 60_000);
            quiet();
            // The save's own answer, when it comes, sends the change.
            saveState = 'ready';
            TestBed.inject(SavePushedEvents).emit();
            await tick();
            await landed('friends');
            expect(warning()).toBeNull();
        });

        it('goes once the server has taken the home down, though the save has yet to agree', async () => {
            await changeFails('private');
            writeSaveOwner(B);
            window.dispatchEvent(new Event('online'));
            await tick(onlineGapMs);
            await landed('DELETE');
            expect(pending()).toBe(true);
            expect(warning()).toBeNull();
        });
    });

    describe('accounts', () => {
        it('keeps a removal for its account through a sign-out and another account', async () => {
            await change('private');
            await offline('DELETE');
            session.signOut();
            await tick(60 * 60_000);
            window.dispatchEvent(new Event('online'));
            await tick();
            quiet();

            writeSaveOwner(B);
            save.home = { id: 'main', tier: 1, visibility: 'public' };
            session.signIn(B);
            await tick(60 * 60_000);
            quiet();
            expect(pending(A)).toBe(true);
            expect(readVisitorSetting(B)).toBeNull();

            // A is back, on a save that is not theirs yet: a removal needs none.
            session.signIn(A);
            await tick();
            await landed('DELETE');
            expect(pending(A)).toBe(true);
            writeSaveOwner(A);
            save.home['visibility'] = 'private';
            TestBed.inject(SavePushedEvents).emit();
            await tick();
            await landed('DELETE');
            expect(pending(A)).toBe(false);
        });

        it.each([
            ['another account signed in', () => session.signIn(B)],
            ['another tab is changing the session', () => { session.restoring = true; }],
        ])('does not take an answer that came after %s', async (_label, moved) => {
            await change('private');
            const request = sent('DELETE');
            moved();
            answerPmdRequest(request, { status: 204 });
            await tick();
            expect(pending(A)).toBe(true);
            expect(readVisitorSetting(B)).toBeNull();
        });

        it('never publishes a save that is not the account\'s', async () => {
            await change('friends');
            await offline('friends');
            writeSaveOwner(B);
            await boot(A);
            await tick(60 * 60_000);
            quiet();
        });

        it('keeps a change made after the session expired for the save\'s owner', async () => {
            await change('public');
            await landed('public');
            session.signOut();
            await change('private');
            quiet();
            session.signIn(A);
            await tick();
            await landed('DELETE');
            expect(pending()).toBe(false);
        });

        it('notes and sends nothing for a guest', async () => {
            clearSaveOwner();
            await boot(null);
            await change('private');
            window.dispatchEvent(new Event('online'));
            await tick(60 * 60_000);
            quiet();
            expect(Object.keys(localStorage).filter(key => key.startsWith('pmd.home.visitorSetting'))).toEqual([]);
        });
    });

    describe('a save that took the place of the one the change was made in', () => {
        it('keeps the door shut, in the save too', async () => {
            await change('private');
            await offline('DELETE');
            save.home['visibility'] = 'public';
            await boot();
            expect(save.home['visibility']).toBe('private');
            await landed('DELETE');
        });

        it('takes the save\'s setting when that lets in fewer people', async () => {
            await change('public');
            await offline('public');
            save.home['visibility'] = 'private';
            await boot();
            await landed('DELETE');
            expect(readVisitorSetting(A)).toMatchObject({ setting: 'private', pending: false });
        });

        it('waits for the reconcile before it publishes', async () => {
            await change('friends');
            await offline('friends');
            saveState = 'unanswered';
            await boot();
            quiet();
            saveState = 'ready';
            TestBed.inject(SavePushedEvents).emit();
            await tick();
            await landed('friends');
        });
    });

    it('does not publish the other save slot\'s home for a change made in this one', async () => {
        await change('friends');
        await offline('friends');
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
        writeSaveOwner(A);
        await boot();
        quiet();
        // An edit there replaces the copy the change was about.
        void homes.publishNow();
        await tick();
        await landed('friends');
        expect(pending()).toBe(false);
    });

    describe('a private home with no note yet', () => {
        it('is taken down once, not at every start', async () => {
            save.home['visibility'] = 'private';
            await boot();
            await landed('DELETE');
            await boot();
            await boot();
            quiet();
        });

        it('is asked again only while the take-down has no answer', async () => {
            save.home['visibility'] = 'private';
            await boot();
            await offline('DELETE');
            await boot();
            await landed('DELETE');
            await boot();
            quiet();
        });

        it.each([
            ['the door was never set', () => { delete save.home['visibility']; }],
            ['the save may still be replaced', () => { save.home['visibility'] = 'private'; saveState = 'unanswered'; }],
            ['the save is another account\'s', () => { save.home['visibility'] = 'private'; writeSaveOwner(B); }],
        ])('sends nothing when %s', async (_label, arrange) => {
            arrange();
            await boot();
            quiet();
            expect(readVisitorSetting(A)).toBeNull();
        });
    });
});
