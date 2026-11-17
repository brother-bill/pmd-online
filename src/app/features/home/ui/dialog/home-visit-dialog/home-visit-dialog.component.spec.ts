import { onTestFinished } from 'vitest';
import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeService } from '../../../services/home.service';
import { HomeVisitStore } from '../../../services/home-visit.store';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { HomeVisitDialogComponent } from './home-visit-dialog.component';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { environment } from '../../../../../../environments/environment';
import { answerEachPmdApi, type PmdApiAnswer } from '../../../../../../testing/pmd-api-testing';
import { FriendsService } from '../../../../multiplayer/services/friends.service';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { MODEL_HOMES } from '../../../config/model-homes';
import { SyncService } from '../../../../../core/services/sync/sync.service';

/**
 * UI audit 2026-09-11 #2: the road sign was the one dialog left writing
 * `role="dialog"` onto its frame, so a screen reader met a nameless modal
 * wrapping a second, nested dialog. The name belongs on the CDK container
 * (via the frame's `label`), and there must be exactly one dialog role.
 */
describe('home-visit dialog accessible name', () => {
    let pad: Subject<{ type: string; action: string }>;

    async function settle(): Promise<void> {
        for (let i = 0; i < 8; i++) await Promise.resolve();
        TestBed.inject(ApplicationRef).tick();
    }

    beforeEach(async () => {
        pad = new Subject();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: HomeService,
                    useValue: {
                        lastDirectory: signal(null),
                        friendsAvailable: false,
                        directory: async () => ({ source: 'local', entries: [] }),
                        visibility: async () => 'private',
                        setVisibility: async () => undefined,
                    },
                },
                { provide: HomeVisitStore, useValue: { visit: signal(null) } },
                { provide: PartySessionService, useValue: { peers: signal([]), selfId: 'me' } },
                { provide: PmdAuthService, useValue: { isSignedIn: signal(false), user: signal(null), accountVersion: 0, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, whenSettled: async () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
                },
            ],
        });
        TestBed.inject(DialogService).open(HomeVisitDialogComponent);
        await settle();
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('exposes exactly one dialog role, and it carries the name', () => {
        const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        expect(dialogs).toHaveLength(1);
        const container = document.querySelector('cdk-dialog-container');
        expect(dialogs[0]).toBe(container);
        expect(container!.getAttribute('aria-label')).toBe('story.home.visit.title');
    });

    it('leaves no label stranded on the frame inside the container', () => {
        const frame = document.querySelector('app-pmd-dialog-frame')!;
        expect(frame.hasAttribute('role')).toBe(false);
        expect(frame.hasAttribute('aria-label')).toBe(false);
    });

    // The rail used to bring a second status region of its own, which made
    // two for AT to arbitrate (and a strict-mode failure for the e2e's
    // getByRole('status')). It speaks through the CDK LiveAnnouncer now.
    it('renders exactly one status region, with its cursor rail mounted', () => {
        const container = document.querySelector('cdk-dialog-container')!;
        expect(container.querySelector('app-pmd-cursor-rail')).not.toBeNull();
        const status = container.querySelectorAll('[role="status"]');
        expect(status).toHaveLength(1);
        expect(status[0].classList).toContain('notice');
    });
});

/**
 * The Friends tab (doc 19 §4) against the REAL FriendsService over the
 * generated client and Angular's testing backend: the canonical lists, the
 * canonical routes, real 204s. The deeds (`FriendPlotsService`) are still a
 * stubbed fetch.
 */
describe('home-visit dialog Friends tab', () => {
    const base = '/api/pmd/friends';
    const card = (userId: number, extra: Partial<PlayerCard> = {}): PlayerCard => ({
        userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee',
        leaderSpecies: 'Eevee', rankTier: 3, ...extra,
    });

    let pad: Subject<{ type: string; action: string }>;
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let lists: { friends: unknown[]; incoming: unknown[]; outgoing: unknown[] };
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let http: HttpTestingController;
    /** How api-time answers the two friend list reads: the lists as they stand, the network error, or not yet. */
    let friendReads: 'lists' | 'offline' | 'hold';
    /** api-time's answers to the next friends mutations, in order; a 204 once none is left. */
    let mutationAnswers: (PmdApiAnswer | 'hold')[];
    /** Every friends mutation sent: send, accept, decline, remove. */
    let friendMutations: { method: string; url: string; body: unknown }[];
    /** Friends requests held open (`'hold'`), oldest first, for a test to answer. */
    let held: TestRequest[];
    let directory: unknown[];
    let peers: ReturnType<typeof signal<unknown[]>>;
    let visit: ReturnType<typeof signal<unknown>>;
    let closed: unknown[];
    let deeds: unknown[];

    /** api-time answering every friends request that is out, as `friendReads` and `mutationAnswers` say. */
    function serveFriends(): void {
        const reads = [
            { url: base, body: () => ({ friends: lists.friends }) },
            { url: `${base}/requests`, body: () => ({ incoming: lists.incoming, outgoing: lists.outgoing }) },
        ];
        for (const read of reads) {
            if (friendReads === 'hold') held.push(...http.match({ method: 'GET', url: read.url }));
            else answerEachPmdApi(http, 'GET', read.url, friendReads === 'offline' ? 'offline' : () => ({ body: read.body() }));
        }
        for (const sent of http.match(request => request.method !== 'GET' && request.url.startsWith(base))) {
            friendMutations.push({ method: sent.request.method, url: sent.request.urlWithParams, body: sent.request.body });
            const answer = mutationAnswers.shift() ?? { status: 204 };
            if (answer === 'hold') held.push(sent);
            else sent.flush(answer.body ?? null, { status: answer.status ?? 200, statusText: 'answered' });
        }
    }

    function unreachable(request: TestRequest): void {
        request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    }

    async function settle(): Promise<void> {
        for (let i = 0; i < 8; i++) {
            serveFriends();
            await new Promise(done => setTimeout(done, 0));
            TestBed.inject(ApplicationRef).tick();
        }
    }

    function open(): void {
        const ref = TestBed.inject(DialogService).open(HomeVisitDialogComponent);
        ref.closed.subscribe(value => closed.push(value));
    }

    const q = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector);
    const qa = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    const tab = (key: string) => qa('[role="tab"]').find(node => node.textContent!.trim() === `story.home.visit.tab.${key}`)!;
    const cards = () => qa('.rows .card');
    const actionButtons = () => qa('.row-actions button');
    const notice = () => q('.notice[role="status"]')!.textContent!.trim();
    /** Every DELETE sent: a deed's (fetch) and a friend's (the generated client). */
    const deletes = () => [
        ...fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url)),
        ...friendMutations.filter(sent => sent.method === 'DELETE').map(sent => sent.url),
    ];

    async function friendsTab(): Promise<void> {
        tab('friends').click();
        await settle();
    }

    beforeEach(() => {
        pad = new Subject();
        version = signal(1);
        user = signal({ id: 1 });
        signedIn = signal(true);
        closed = [];
        lists = {
            friends: [{ ...card(328, { leaderSpecies: null }), since: '2026-10-14' }],
            incoming: [{ id: 41, from: card(2), to: card(1), createdAt: '2026-10-14' }],
            outgoing: [{ id: 42, from: card(1), to: card(3), createdAt: '2026-10-14' }],
        };
        directory = [];
        peers = signal([]);
        visit = signal(null);
        deeds = [];
        friendReads = 'lists';
        mutationAnswers = [];
        friendMutations = [];
        held = [];
        fetchMock = vi.fn<typeof fetch>(async (url, init) => {
            if (init?.method) return new Response(null, { status: 204 });
            if (String(url).endsWith('/pmd/plots/mine')) return Response.json({ deeds, refunds: [] });
            return Response.json({});
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: HomeService,
                    useValue: {
                        lastDirectory: signal(null),
                        friendsAvailable: true,
                        directory: async () => ({ source: 'server', entries: directory }),
                        visibility: async () => 'friends',
                        setVisibility: async () => undefined,
                    },
                },
                { provide: HomeVisitStore, useValue: { visit } },
                { provide: PartySessionService, useValue: { peers, selfId: 'me' } },
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); },
                    renewSession: async () => false, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, whenSettled: async () => undefined,
                } },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        params?.['team'] ? `${key}|${params['team']}${params['slot'] ? `|${params['slot']}` : ''}` : key,
                } },
                { provide: SaveService, useValue: { getProfile: async () => ({ money: 0 }) } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        http.verify();
        pad.complete();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('is a real tab with requests to me, friends, then requests from me — and My deeds under it', async () => {
        open();
        await settle();
        expect(tab('friends')).toBeTruthy();
        await friendsTab();
        expect(q('.rows')!.getAttribute('aria-label')).toBe('story.home.visit.tab.friends');
        expect(cards().map(node => node.querySelector('.card-name')!.textContent!.trim())).toEqual(['Team 2', 'Team 328', 'Team 3']);
        expect(cards().map(node => node.querySelector('.card-detail')!.textContent!.trim())).toEqual([
            'Eevee · story.home.visit.friends.incoming',
            // A save with no leader still names something neutral.
            'story.home.visit.friends.no-leader · story.home.visit.friends.friend',
            'Eevee · story.home.visit.friends.outgoing',
        ]);
        // Waiting on someone else: focusable in the list, but not an action.
        expect(cards()[2].getAttribute('aria-disabled')).toBe('true');
        const slot = q('[data-slot="my-deeds"]')!;
        expect(slot.getAttribute('aria-labelledby')).toBe('pmd-visit-deeds-title');
        expect(q('#pmd-visit-deeds-title')!.textContent!.trim()).toBe('story.home.plots.deeds.title');
        // A verified empty list says how to get a deed, not nothing.
        expect(slot.querySelector('.deed-list')!.textContent!.trim()).toBe('story.home.plots.deeds.none');
    });

    describe('My deeds', () => {
        const plotsBase = `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd`;
        let answer: { resolve: (value: boolean) => void };
        let confirm: ReturnType<typeof vi.spyOn>;
        const deedButtons = (index: number) => [...qa('.deed')[index].querySelectorAll<HTMLElement>('button')];

        beforeEach(() => {
            deeds = [
                { host: card(328), slot: 1, mayDecorate: true, placed: [], version: 0 },
                { host: card(7), slot: 0, mayDecorate: false, placed: [{ instanceId: 'a', furnitureId: 'crate', x: 1, y: 1, rot: 0, layer: 'object' }], version: 4 },
            ];
            confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockImplementation(
                () => new Promise<boolean>(resolve => { answer = { resolve }; }),
            );
        });

        it('lists each deed by host, slot and permission, with three named actions', async () => {
            open();
            await settle();
            await friendsTab();
            const rows = qa('.deed');
            expect(rows.map(row => row.querySelector('.deed-name')!.textContent!.trim())).toEqual([
                'story.home.plots.deeds.row|Team 328|2',
                'story.home.plots.deeds.row|Team 7|1',
            ]);
            expect(rows.map(row => row.querySelector('.deed-detail')!.textContent!.trim())).toEqual([
                'story.home.plots.deeds.decorate-on',
                'story.home.plots.deeds.decorate-off',
            ]);
            expect(rows[0].querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('story.home.plots.deeds.row|Team 328|2');
            expect(deedButtons(0).map(button => button.getAttribute('aria-label'))).toEqual([
                'story.home.plots.visit.name|Team 328|2',
                'story.home.plots.pack-up.name|Team 328|2',
                'story.home.plots.give-up.name|Team 328|2',
            ]);
        });

        it('Visit walks into the host\'s home, arriving at my own sign', async () => {
            open();
            await settle();
            await friendsTab();
            deedButtons(0)[0].click();
            await settle();
            expect(closed).toEqual([{ kind: 'async', userId: '328', teamName: 'Team 328', plotSlot: 1 }]);
        });

        it('Pack up asks first, then writes an empty layout at the deed\'s version', async () => {
            open();
            await settle();
            await friendsTab();
            deedButtons(1)[1].click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
                title: 'story.home.plots.pack-up.title', defaultTo: 'cancel',
            }));
            answer.resolve(true);
            await settle();
            expect(fetchMock).toHaveBeenCalledWith(`${plotsBase}/homes/7/plots/0/layout`, expect.objectContaining({
                method: 'PUT', body: JSON.stringify({ placed: [], baseVersion: 4 }),
            }));
            expect(notice()).toBe('story.home.plots.done.packed');
        });

        it('Pack up on an empty plot says so and sends nothing', async () => {
            open();
            await settle();
            await friendsTab();
            deedButtons(0)[1].click();
            await settle();
            expect(confirm).not.toHaveBeenCalled();
            expect(notice()).toBe('story.home.plots.pack-up.empty|Team 328|2');
        });

        it('Give up warns there is no refund; Cancel sends nothing, confirm DELETEs the deed', async () => {
            open();
            await settle();
            await friendsTab();
            deedButtons(0)[2].click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
                title: 'story.home.plots.give-up.title',
                body: 'story.home.plots.give-up.body|Team 328|2',
                defaultTo: 'cancel',
            }));
            answer.resolve(false);
            await settle();
            expect(deletes()).toEqual([]);
            deeds = [deeds[1]];
            deedButtons(0)[2].click();
            await settle();
            answer.resolve(true);
            await settle();
            expect(deletes()).toEqual([`${plotsBase}/homes/328/plots/1/deed`]);
            expect(notice()).toBe('story.home.plots.done.given-up');
            expect(qa('.deed')).toHaveLength(1);
        });
    });

    it('walks into a friend\'s home by account id, through the async visit target', async () => {
        open();
        await settle();
        await friendsTab();
        cards()[1].click();
        await settle();
        expect(closed).toEqual([{ kind: 'async', userId: '328', teamName: 'Team 328' }]);
    });

    it('an incoming card hands focus to Accept; accepting is a real 204 and a refresh', async () => {
        open();
        await settle();
        await friendsTab();
        cards()[0].focus();
        await settle();
        const group = q('.row-actions')!;
        expect(group.getAttribute('role')).toBe('group');
        expect(group.getAttribute('aria-label')).toBe('story.home.visit.friends.actions|Team 2');
        // The actions are NOT inside the list: a card stays one button.
        expect(q('.rows')!.contains(group)).toBe(false);

        cards()[0].click();
        await settle();
        const [accept, decline] = actionButtons();
        expect(document.activeElement).toBe(accept);
        expect(accept.getAttribute('aria-label')).toBe('story.friends.action.accept-name|Team 2');
        expect(decline.getAttribute('aria-label')).toBe('story.friends.action.decline-name|Team 2');

        lists = { ...lists, incoming: [], friends: [...lists.friends, { ...card(2), since: '2026-10-15' }] };
        accept.click();
        await settle();
        expect(friendMutations).toContainEqual(expect.objectContaining({ method: 'POST', url: `${base}/requests/41/accept` }));
        expect(notice()).toBe('story.friends.outcome.success');
        expect(cards().map(node => node.querySelector('.card-name')!.textContent!.trim())).toEqual(['Team 328', 'Team 2', 'Team 3']);
    });

    it('declines by request id', async () => {
        open();
        await settle();
        await friendsTab();
        cards()[0].focus();
        await settle();
        lists = { ...lists, incoming: [] };
        actionButtons()[1].click();
        await settle();
        expect(friendMutations).toContainEqual(expect.objectContaining({ method: 'POST', url: `${base}/requests/41/decline` }));
        expect(cards()).toHaveLength(2);
    });

    describe('Remove friend', () => {
        let answer: { resolve: (value: boolean) => void };
        let confirm: ReturnType<typeof vi.spyOn>;

        beforeEach(() => {
            confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockImplementation(
                () => new Promise<boolean>(resolve => { answer = { resolve }; }),
            );
        });

        async function removeButton(): Promise<HTMLElement> {
            open();
            await settle();
            await friendsTab();
            cards()[1].focus();
            await settle();
            const [remove] = actionButtons();
            expect(remove.textContent!.trim()).toBe('story.home.visit.friends.remove.label');
            expect(remove.getAttribute('aria-label')).toBe('story.home.visit.friends.remove.name|Team 328');
            return remove;
        }

        it('asks first with Cancel focused; Cancel sends no DELETE', async () => {
            (await removeButton()).click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
                title: 'story.home.visit.friends.remove.title',
                body: 'story.home.visit.friends.remove.body|Team 328',
                defaultTo: 'cancel',
            }));
            answer.resolve(false);
            await settle();
            expect(deletes()).toEqual([]);
            expect(actionButtons()[0].hasAttribute('aria-disabled')).toBe(false);
        });

        it('confirmed: DELETE, refresh, a polite announcement, and focus back on the list', async () => {
            const remove = await removeButton();
            remove.focus();
            remove.click();
            await settle();
            // A second press while the prompt is up opens no second prompt.
            expect(actionButtons()[0].getAttribute('aria-disabled')).toBe('true');
            actionButtons()[0].click();
            expect(confirm).toHaveBeenCalledTimes(1);

            lists = { ...lists, friends: [] };
            answer.resolve(true);
            await settle();
            expect(deletes()).toEqual([`${base}/328`]);
            expect(notice()).toBe('story.friends.outcome.success');
            expect(cards().map(node => node.querySelector('.card-name')!.textContent!.trim())).toEqual(['Team 2', 'Team 3']);
            expect(q('.rows')!.contains(document.activeElement)).toBe(true);
        });

        it('an account switch while the prompt is up sends no DELETE, and the new account\'s controls work', async () => {
            (await removeButton()).click();
            await settle();
            version.update(value => value + 1);
            user.set({ id: 7 });
            await settle();
            answer.resolve(true);
            await settle();
            expect(deletes()).toEqual([]);
            expect(notice()).toBe('');

            // The new account's lists, and a Remove that is not held by the old prompt.
            await settle();
            tab('directory').click();
            await settle();
            await friendsTab();
            const friendCard = cards().find(node => node.textContent!.includes('Team 328'));
            friendCard!.focus();
            await settle();
            expect(actionButtons()[0].hasAttribute('aria-disabled')).toBe(false);
        });

        it('an account switch while the DELETE is in flight announces nothing and moves no focus', async () => {
            (await removeButton()).click();
            await settle();
            mutationAnswers.push('hold');
            answer.resolve(true);
            await settle();
            expect(deletes()).toHaveLength(1);
            version.update(value => value + 1);
            user.set({ id: 7 });
            const elsewhere = document.createElement('button');
            document.body.append(elsewhere);
            onTestFinished(() => elsewhere.remove());
            elsewhere.focus();
            held.splice(0).forEach(request => request.flush({ code: 'not-friends' }, { status: 409, statusText: 'Conflict' }));
            await settle();
            expect(notice()).toBe('');
            expect(document.activeElement).toBe(elsewhere);
        });

        it('a newer dialog that took focus keeps it when the scheduled focus move runs', async () => {
            (await removeButton()).click();
            await settle();
            lists = { ...lists, friends: [] };
            answer.resolve(true);
            // Before the render that would move focus: another dialog opens.
            const other = document.createElement('div');
            other.className = 'cdk-dialog-container';
            const inside = document.createElement('button');
            other.append(inside);
            document.body.append(other);
            onTestFinished(() => other.remove());
            inside.focus();
            await settle();
            expect(notice()).toBe('story.friends.outcome.success');
            expect(document.activeElement).toBe(inside);
        });

        it('a failed DELETE keeps the friend and a usable Remove, and says why', async () => {
            (await removeButton()).click();
            await settle();
            mutationAnswers.push({ status: 409, body: { code: 'not-friends' } });
            answer.resolve(true);
            await settle();
            expect(notice()).toBe('story.friends.outcome.not-friends');
            expect(cards().some(node => node.textContent!.includes('Team 328'))).toBe(true);
            expect(actionButtons()[0].hasAttribute('aria-disabled')).toBe(false);
        });

        it('a late answer after the sign closed announces nothing and sends nothing', async () => {
            (await removeButton()).click();
            await settle();
            TestBed.inject(DialogService).closeAll();
            await settle();
            answer.resolve(true);
            await settle();
            expect(deletes()).toEqual([]);
        });
    });

    it('signed out, loading, unreachable and empty are four different lines', async () => {
        signedIn.set(false);
        user.set(null);
        open();
        await settle();
        await friendsTab();
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.home.visit.friends.signed-out');
        TestBed.inject(DialogService).closeAll();
        await settle();

        signedIn.set(true);
        user.set({ id: 1 });
        version.update(value => value + 1);
        // Every pending read fails together: the friend lists AND the deeds.
        const releases: (() => void)[] = [];
        fetchMock.mockImplementation(() => new Promise<Response>((_, fail) => { releases.push(() => fail(new Error('offline'))); }));
        friendReads = 'hold';
        open();
        await settle();
        await friendsTab();
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.home.visit.friends.loading');
        expect(q('.deeds .quiet')!.textContent!.trim()).toBe('story.home.plots.deeds.loading');
        releases.forEach(release => release());
        held.splice(0).forEach(unreachable);
        friendReads = 'offline';
        await settle();
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.friends.outcome.offline');
        expect(q('.deeds .quiet')!.textContent!.trim()).toBe('story.home.plots.outcome.offline');
        expect(q('.deeds-retry')).toBeTruthy();

        lists = { friends: [], incoming: [], outgoing: [] };
        fetchMock.mockImplementation(async () => Response.json({ friends: [] }));
        friendReads = 'lists';
        q('.retry')!.click();
        await settle();
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.home.visit.friends.none');
        expect(notice()).toBe('story.home.visit.friends.loaded');
        expect(q('.retry')).toBeNull();
    });

    it('a refresh that fails after a good load keeps the lists, says so, and offers Retry', async () => {
        open();
        await settle();
        await friendsTab();
        fetchMock.mockRejectedValue(new Error('offline'));
        friendReads = 'offline';
        const refresh = TestBed.inject(FriendsService).refresh();
        serveFriends();
        await refresh;
        await settle();
        expect(cards()).toHaveLength(3);
        expect(qa('.quiet').map(node => node.textContent!.trim())).toContain('story.home.visit.friends.stale');
        q('.retry')!.click();
        await settle();
        expect(notice()).toBe('story.friends.outcome.offline');
        expect(q('.retry')).not.toBeNull();
    });

    it('offers Add friend on another account\'s directory card — never on mine, a live peer\'s or a model home', async () => {
        lists = { friends: [], incoming: [], outgoing: [] };
        const entry = (userId: number) => ({
            key: `async:${userId}`, kind: 'account', owner: card(userId), teamName: `Team ${userId}`,
            leaderSpecies: 'Eevee', badge: '', rankTier: 3, tier: 1, updatedAt: '2026-10-14',
        });
        directory = [entry(1), entry(9), {
            key: 'model:bidoof', kind: 'model', teamName: 'Bidoof', leaderSpecies: 'Bidoof',
            badge: '', rankTier: 1, tier: 1, updatedAt: '',
        }];
        peers.set([{ peerId: 'p1', location: 'plot', name: 'Live Team', species: 'Mew', rankTier: 1, badge: '' }]);
        open();
        await settle();
        const names = cards().map(node => node.querySelector('.card-name')!.textContent!.trim());
        expect(names).toEqual(['Live Team', 'Team 1', 'Team 9']);
        const actionsFor = async (index: number) => {
            cards()[index].focus();
            await settle();
            return actionButtons().map(node => node.getAttribute('aria-label'));
        };
        expect(await actionsFor(0)).toEqual([]);
        expect(await actionsFor(1)).toEqual([]);
        expect(await actionsFor(2)).toEqual(['story.friends.action.add-name|Team 9']);
        actionButtons()[0].click();
        await settle();
        expect(friendMutations).toContainEqual({ method: 'POST', url: `${base}/requests`, body: { toUserId: 9 } });
        expect(notice()).toBe('story.friends.outcome.success');

        tab('model').click();
        await settle();
        cards()[0].focus();
        await settle();
        expect(q('.row-actions')).toBeNull();
    });

    it('keyboard: Tab goes from the selected card to its actions, outside the list', async () => {
        open();
        await settle();
        await friendsTab();
        cards()[0].focus();
        await settle();
        // Tab order: every enabled button the sequential walk can land on.
        const focusables = qa('cdk-dialog-container button:not([tabindex="-1"]):not([disabled])');
        const card0 = focusables.indexOf(cards()[0]);
        expect(focusables[card0 + 1]).toBe(actionButtons()[0]);
        expect(cards().filter(node => node.getAttribute('tabindex') === '0')).toEqual([cards()[0]]);
    });

    it('names the owner of an async visit and offers them Add friend', async () => {
        lists = { friends: [], incoming: [], outgoing: [] };
        visit.set({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', status: 'ready', source: 'server',
            snapshot: null, owner: card(328) });
        open();
        await settle();
        expect(q('.visited-name')!.textContent!.trim()).toBe('story.home.visit.friends.visiting|Team 328');
        expect(q('.visited button')!.getAttribute('aria-label')).toBe('story.friends.action.add-name|Team 328');
    });
});

/**
 * The visit a friend card asks for, through the real HomeService and the
 * canonical `GET /pmd/homes/:userId` wire shape: a friends-only home comes
 * back with its owner card, and a 404 (closed, private, not a friend — the
 * server does not say which) is a generic "nobody home".
 */
describe('friend home visit wire', () => {
    const owner = { userId: 328, teamName: 'Team 328', alias: 'Calm Eevee #328', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 3 };

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    accountVersion: 1, isSignedIn: () => true, renewSession: async () => false, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, whenSettled: async () => undefined,
                } },
                { provide: SaveService, useValue: {} },
                { provide: HomeResidentsService, useValue: {} },
                { provide: StoryStateService, useValue: {} },
            ],
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('fetches the friend\'s home by id with the cookie session and keeps the canonical owner', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => Response.json({
            owner, layout: MODEL_HOMES[0].snapshot, updatedAt: '2026-10-15T00:00:00.000Z',
        }));
        vi.stubGlobal('fetch', fetchMock);
        const result = await TestBed.inject(HomeService).fetchVisitHome('328');
        expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/pmd\/homes\/328$/);
        const init = fetchMock.mock.calls[0][1];
        expect(init).toEqual(expect.objectContaining({ credentials: 'include' }));
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
        expect(result?.owner).toEqual(owner);
        expect(result?.snapshot).not.toBeNull();
    });

    it('a 404 stays a generic refusal', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
        expect(await TestBed.inject(HomeService).fetchVisitHome('328')).toBeNull();
    });
});
