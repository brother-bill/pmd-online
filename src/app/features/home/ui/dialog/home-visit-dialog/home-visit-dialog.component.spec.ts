import { onTestFinished } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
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
import { HOME_VISIT_FACE, HomeVisitDialogComponent, provideFriendsDialog } from './home-visit-dialog.component';
import type { CardWithBadges } from '../../../../../shared/lib/player-badges/player-badges';
import { FRIENDS_DIALOG } from '../../../../../core/dialogs/friends.dialog';
import type { DialogRegistration } from '../../../../../core/services/dialog/dialog-key';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { HomeVisitRequestService } from '../../../services/home-visit-request.service';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { environment } from '../../../../../../environments/environment';
import { ChatService } from '../../../../multiplayer/services/chat.service';
import { FriendMessagesService } from '../../../../multiplayer/services/friend-messages.service';
import { FriendsService } from '../../../../multiplayer/services/friends.service';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { MODEL_HOMES } from '../../../config/model-homes';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadPmdDex } from '../../../../../shared/lib/pokemon-data/pmd-generations';
import {
    answerPmdRequest,
    failPmdRequestOffline,
    sentPmdApi,
    startPmdApiServer,
    type PmdApiAnswer,
    type PmdApiResponder,
} from '../../../../../../testing/pmd-api-testing';

/**
 * The slice of `PortraitLoaderService` that `loadSpeciesArt` calls, answered
 * from memory. The real one fetches (not HttpClient), so unstubbed it would
 * reach the network from jsdom. Only the dex numbers in `withArt` have a
 * portrait set; every other species has no art.
 */
function standInPortraits(withArt: readonly string[] = ['0133']) {
    return {
        getManifest: vi.fn(async (dexId: string) =>
            withArt.includes(dexId)
                ? { id: dexId, default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } }
                : null,
        ),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn((dexId: string, v: { path: string }, trait: string) => `stand-in/${dexId}/${v.path}/${trait}.png`),
    };
}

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
                { provide: PmdAuthService, useValue: { isSignedIn: signal(false), user: signal(null), accountVersion: 0, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, signedOut$: NEVER, accountChangedElsewhere$: NEVER, signedOutOnPurpose: () => false, whenSettled: async () => undefined } },
                { provide: ChatService, useValue: {} },
                { provide: FriendMessagesService, useValue: { onlineFriendIds: signal([]) } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: PortraitLoaderService, useValue: standInPortraits() },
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
 * The Friends tab (doc 19 §4) against the REAL FriendsService and the REAL
 * FriendPlotsService (My deeds), both over the app's HttpClient: a small
 * api-time answers `/pmd/friends*` (the canonical lists, the canonical
 * routes, real 204s), `/pmd/plots` and `/pmd/homes/…/plots`
 * (`startPmdApiServer`). A test that holds a request stops it and answers
 * that one by hand (`sentPmdApi`).
 */
describe('home-visit dialog Friends tab', () => {
    const base = `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/friends`;
    // A card as pmd-shared #42 types it (badges), until the pin carries it.
    const card = (userId: number, extra: Partial<CardWithBadges<PlayerCard>> = {}): CardWithBadges<PlayerCard> => ({
        userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee',
        leaderSpecies: 'Eevee', rankTier: 3, ...extra,
    });

    let pad: Subject<{ type: string; action: string }>;
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let lists: { friends: unknown[]; incoming: unknown[]; outgoing: unknown[] };
    let blocked: unknown[];
    /** The friends a direct message would reach (`FriendMessagesService`). */
    let online: ReturnType<typeof signal<readonly number[]>>;
    let muted: Set<string>;
    let openFriendChat: ReturnType<typeof vi.fn>;
    let directory: unknown[];
    let peers: ReturnType<typeof signal<unknown[]>>;
    let visit: ReturnType<typeof signal<unknown>>;
    let closed: unknown[];
    let deeds: unknown[];
    let http: HttpTestingController;
    /** Every request api-time answered, in order (HttpClient's, as it went over the wire). */
    let requests: HttpRequest<unknown>[];
    let stopApi: (() => void) | null;
    /** How api-time answers the two friend list reads: the lists as they stand, or the network error. */
    let friendReads: 'lists' | 'offline';
    /** api-time's answers to the next friends mutations, in order; a real 204 once none is left. */
    let mutationAnswers: PmdApiAnswer[];
    /** api-time for the friends routes: the canonical lists for a read, `mutationAnswers` for a write. */
    const friendsApi: PmdApiResponder = request => {
        if (request.method !== 'GET') return mutationAnswers.shift() ?? { status: 204 };
        if (friendReads === 'offline') return 'offline';
        if (request.url.endsWith('/blocks')) return { body: { blocked } };
        return request.url.endsWith('/requests')
            ? { body: { incoming: lists.incoming, outgoing: lists.outgoing } }
            : { body: { friends: lists.friends } };
    };
    /** …and for the plot routes: real 204s for a write, my deed list for a read. */
    const api: PmdApiResponder = request => {
        if (request.url.startsWith(base)) return friendsApi(request);
        if (request.method !== 'GET') return { status: 204 };
        if (request.url.endsWith('/pmd/plots/mine')) return { body: { deeds, refunds: [] } };
        throw new Error(`unexpected ${request.method} ${request.url}`);
    };
    const serveApi = () => { stopApi = startPmdApiServer(http, api, requests).stop; };

    async function settle(): Promise<void> {
        for (let i = 0; i < 8; i++) {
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
    const isFriends = (request: HttpRequest<unknown>) => request.url.startsWith(base);
    /** The friends DELETEs sent, by URL. */
    const deletes = () => requests.filter(request => isFriends(request) && request.method === 'DELETE').map(request => request.urlWithParams);
    const plotDeletes = () => requests.filter(request => !isFriends(request) && request.method === 'DELETE');
    /** The friends mutation sent as `method url`, if one was. */
    const sentTo = (method: string, url: string) =>
        requests.find(request => request.method === method && request.urlWithParams === url);

    async function friendsTab(): Promise<void> {
        tab('friends').click();
        await settle();
    }

    beforeEach(async () => {
        // The portraits' species lookups read the dex, a lazy chunk: loaded
        // here, so no test ends with its import still in flight.
        await loadPmdDex();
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
        blocked = [];
        online = signal([]);
        muted = new Set();
        openFriendChat = vi.fn(() => true);
        directory = [];
        peers = signal([]);
        visit = signal(null);
        deeds = [];
        requests = [];
        friendReads = 'lists';
        mutationAnswers = [];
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
                { provide: FriendMessagesService, useValue: { onlineFriendIds: online } },
                { provide: ChatService, useValue: {
                    canMessage: (id: number) => online().includes(id),
                    openFriendChat,
                    mute: (name: string) => muted.add(name),
                    isMuted: (name: string) => muted.has(name),
                } },
                { provide: PartySessionService, useValue: { peers, selfId: 'me' } },
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); },
                    renewSession: async () => false, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, signedOut$: NEVER, accountChangedElsewhere$: NEVER, signedOutOnPurpose: () => false, whenSettled: async () => undefined,
                } },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        params?.['team'] ? `${key}|${params['team']}${params['slot'] ? `|${params['slot']}` : ''}` : key,
                } },
                { provide: SaveService, useValue: { getProfile: async () => ({ money: 0 }) } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: PortraitLoaderService, useValue: standInPortraits() },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        serveApi();
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        stopApi?.();
        stopApi = null;
        http.verify();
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

    /**
     * #6113: two Glaceon in town must be told apart. Every Friends row puts
     * the pseudonym on its third line and its leader's portrait first; the
     * slot stays, empty, for no leader and for no art, so the rows keep one
     * stride.
     */
    it('every Friends row carries the pseudonym and its leader\'s portrait', async () => {
        lists = {
            friends: [
                { ...card(328, { leaderSpecies: null }), since: '2026-10-14' },
                // No team name: the name line is already the alias.
                { ...card(5, { teamName: '', leaderSpecies: 'Glaceon' }), since: '2026-10-14' },
            ],
            incoming: [{ id: 41, from: card(2), to: card(1), createdAt: '2026-10-14' }],
            outgoing: [{ id: 42, from: card(1), to: card(3), createdAt: '2026-10-14' }],
        };
        open();
        await settle();
        await friendsTab();
        expect(cards().map(node => node.querySelector('.card-name')!.textContent!.trim())).toEqual([
            'Team 2', 'Team 328', 'Calm Eevee #5', 'Team 3',
        ]);
        expect(cards().map(node => node.querySelector('.card-blurb')?.textContent!.trim())).toEqual([
            'Calm Eevee #2', 'Calm Eevee #328', '', 'Calm Eevee #3',
        ]);
        // A slot on every row, decorative; a picture only where there is a
        // leader with art (Eevee has a set here, Glaceon none).
        const portraits = cards().map(node => node.querySelector('.card-portrait'));
        expect(portraits.every(slot => slot?.getAttribute('aria-hidden') === 'true')).toBe(true);
        expect(portraits.map(slot => slot!.querySelector('img')?.getAttribute('src') ?? null)).toEqual([
            'stand-in/0133/0000/Normal.png', null, null, 'stand-in/0133/0000/Normal.png',
        ]);
        expect(portraits[0]!.querySelector('img')!.getAttribute('alt')).toBe('');
        // The species is still named in words, and the card's name still
        // begins with the team: the portrait adds no text and no focus stop.
        expect(cards()[2].querySelector('.card-detail')!.textContent!.trim()).toBe('Glaceon · story.home.visit.friends.friend');
        expect(cards()[0].textContent!.trim()).toMatch(/^Team 2\b/);
        expect(qa('.rows .card-portrait [tabindex], .rows .card-portrait button')).toHaveLength(0);
    });

    describe('My deeds', () => {
        /** The home routes' base in a spec: `apiBase()`, the environment's `/api`. */
        const plotsBase = '/api/pmd';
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
            expect(requests.map(request => ({
                url: request.urlWithParams, method: request.method, body: request.serializeBody(),
            }))).toContainEqual({
                url: `${plotsBase}/homes/7/plots/0/layout`, method: 'PUT', body: JSON.stringify({ placed: [], baseVersion: 4 }),
            });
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
            expect(plotDeletes()).toEqual([]);
            expect(deletes()).toEqual([]);
            deeds = [deeds[1]];
            deedButtons(0)[2].click();
            await settle();
            answer.resolve(true);
            await settle();
            expect(plotDeletes().map(request => request.urlWithParams)).toEqual([`${plotsBase}/homes/328/plots/1/deed`]);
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
        expect(sentTo('POST', `${base}/requests/41/accept`)).toBeDefined();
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
        expect(sentTo('POST', `${base}/requests/41/decline`)).toBeDefined();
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
                title: 'story.home.visit.friends.remove.title|Team 328',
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
            // The DELETE is held: nothing answers it until the account has changed.
            stopApi?.();
            answer.resolve(true);
            const held = await sentPmdApi(http, 'DELETE', `${base}/328`);
            requests.push(held.request);
            await settle();
            expect(deletes()).toHaveLength(1);
            version.update(value => value + 1);
            user.set({ id: 7 });
            const elsewhere = document.createElement('button');
            document.body.append(elsewhere);
            onTestFinished(() => elsewhere.remove());
            elsewhere.focus();
            answerPmdRequest(held, { status: 409, body: { code: 'not-friends' } });
            serveApi();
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

    describe('who is online, and Message (doc 84 §4.2, §4.3)', () => {
        const names = () => actionButtons().map(node => node.getAttribute('aria-label'));

        it('says Online in words, in the row and so in its accessible name, for a friend who is', async () => {
            lists = { incoming: [], outgoing: [], friends: [{ ...card(328), since: '2026-10-14' }, { ...card(5), since: '2026-10-14' }] };
            online.set([328]);
            open();
            await settle();
            await friendsTab();
            const details = () => cards().map(node => node.querySelector('.card-detail')!.textContent!.trim());
            expect(details()).toEqual([
                'story.friends.online · Eevee · story.home.visit.friends.friend',
                'Eevee · story.home.visit.friends.friend',
            ]);
            // The button has no label of its own, so its text is its name.
            expect(cards()[0].hasAttribute('aria-label')).toBe(false);
            expect(cards()[0].querySelector('.online')!.closest('[aria-hidden]')).toBeNull();
            // Live: they leave while the list is up.
            online.set([]);
            await settle();
            expect(details()[0]).toBe('Eevee · story.home.visit.friends.friend');
        });

        it('offers Message only to an online friend; it closes the list, then opens the chat on them', async () => {
            open();
            await settle();
            await friendsTab();
            cards()[1].focus();
            await settle();
            expect(names()).toEqual(['story.home.visit.friends.remove.name|Team 328', 'story.friends.block.name|Team 328']);
            online.set([328]);
            await settle();
            expect(names()[0]).toBe('story.friends.message.name|Team 328');
            openFriendChat.mockImplementation(() => {
                expect(closed, 'the dialog is gone first').toEqual([undefined]);
                return true;
            });
            actionButtons()[0].click();
            await settle();
            expect(openFriendChat).toHaveBeenCalledExactlyOnceWith(328);
        });
    });

    describe('Block and the Blocked list (doc 84 §4.2)', () => {
        const blockedPlayer = (userId: number) => ({ ...card(userId), since: '2026-12-20' });
        const toggle = () => q('.blocked-toggle')!;
        const names = () => cards().map(node => node.querySelector('.card-name')!.textContent!.trim());
        let answer: boolean;
        let confirm: ReturnType<typeof vi.spyOn>;

        beforeEach(() => {
            answer = true;
            confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockImplementation(async () => answer);
        });

        async function pressBlock(): Promise<void> {
            open();
            await settle();
            await friendsTab();
            cards()[1].focus();
            await settle();
            actionButtons().find(node => node.getAttribute('aria-label') === 'story.friends.block.name|Team 328')!.click();
            await settle();
        }

        async function showBlocked(): Promise<void> {
            open();
            await settle();
            await friendsTab();
            toggle().click();
            await settle();
        }

        it('asks first, saying what it ends, with Cancel focused; Cancel sends nothing', async () => {
            answer = false;
            await pressBlock();
            expect(confirm).toHaveBeenCalledWith({
                title: 'story.friends.block.title|Team 328',
                body: 'story.friends.block.body|Team 328',
                confirmLabel: 'story.friends.block.confirm',
                cancelLabel: 'story.friends.block.cancel',
                defaultTo: 'cancel',
            });
            expect(sentTo('PUT', `${base}/blocks/328`)).toBeUndefined();
            expect(muted.size).toBe(0);
        });

        it('confirmed: they are blocked, muted by the name they carry in town, and off the list', async () => {
            lists.friends = [];
            const before = { ...lists, friends: [{ ...card(328), since: '2026-10-14' }] };
            const after = lists;
            lists = before;
            confirm.mockImplementation(async () => { lists = after; return true; });
            await pressBlock();
            expect(sentTo('PUT', `${base}/blocks/328`)).toBeDefined();
            expect([...muted]).toEqual(['Calm Eevee #328']);
            expect(notice()).toBe('story.friends.block.done|Team 328');
            expect(names()).toEqual(['Team 2', 'Team 3']);
            expect(q('.rows')!.contains(document.activeElement)).toBe(true);
        });

        it('a refused block says why, mutes nobody and keeps the friend', async () => {
            mutationAnswers.push({ status: 409, body: { message: 'block-limit' } });
            await pressBlock();
            expect(notice()).toBe('story.friends.outcome.block-limit');
            expect(muted.size).toBe(0);
            expect(names()).toContain('Team 328');
        });

        it('an account switch under the question blocks nobody', async () => {
            confirm.mockImplementation(async () => {
                version.update(value => value + 1);
                user.set({ id: 7 });
                return true;
            });
            await pressBlock();
            expect(requests.filter(request => request.method === 'PUT')).toEqual([]);
        });

        it('Blocked players swaps the list for them, each with Unblock, and swaps back', async () => {
            blocked = [blockedPlayer(8), blockedPlayer(9)];
            await showBlocked();
            expect(toggle().getAttribute('aria-pressed')).toBe('true');
            expect(q('.rows')!.getAttribute('aria-label')).toBe('story.friends.blocked.title');
            expect(names()).toEqual(['Team 8', 'Team 9']);
            expect(cards()[0].querySelector('.card-detail')!.textContent!.trim()).toBe('Eevee · story.friends.blocked.row');
            for (const [index, id] of [[0, 8], [1, 9]]) {
                cards()[index].click();
                await settle();
                cards()[index].focus();
                await settle();
                expect(actionButtons().map(node => node.getAttribute('aria-label'))).toEqual([`story.friends.block.unblock-name|Team ${id}`]);
            }
            toggle().click();
            await settle();
            expect(toggle().getAttribute('aria-pressed')).toBe('false');
            expect(names()).toEqual(['Team 2', 'Team 328', 'Team 3']);
        });

        it('a blocked row hands focus to Unblock, which lifts the block and says a mute is still on', async () => {
            blocked = [blockedPlayer(8), blockedPlayer(9)];
            muted.add('Calm Eevee #8');
            await showBlocked();
            cards()[0].focus();
            cards()[0].click();
            await settle();
            expect(document.activeElement).toBe(actionButtons()[0]);
            blocked = [blockedPlayer(9)];
            actionButtons()[0].click();
            await settle();
            expect(deletes()).toEqual([`${base}/blocks/8`]);
            expect(names()).toEqual(['Team 9']);
            expect(notice()).toBe('story.friends.block.undone-muted|Team 8');
            expect(q('.rows')!.contains(document.activeElement)).toBe(true);

            // The last one: the list is empty, and focus has somewhere to be.
            blocked = [];
            actionButtons()[0].focus();
            actionButtons()[0].click();
            await settle();
            expect(notice()).toBe('story.friends.block.undone|Team 9');
            expect(q('.row.empty')!.textContent!.trim()).toBe('story.friends.blocked.none');
            expect(tab('friends').contains(document.activeElement)).toBe(true);
        });

        it('a list that cannot be read says so and offers Retry', async () => {
            friendReads = 'offline';
            await showBlocked();
            expect(q('.row.empty')!.textContent!.trim()).toBe('story.friends.outcome.offline');
            friendReads = 'lists';
            blocked = [blockedPlayer(8)];
            q('.retry')!.click();
            await settle();
            expect(names()).toEqual(['Team 8']);
            expect(notice()).toBe('story.friends.blocked.loaded');
        });

        it('is not offered signed out', async () => {
            signedIn.set(false);
            user.set(null);
            open();
            await settle();
            await friendsTab();
            expect(q('.blocked-toggle')).toBeNull();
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
        // Nothing answers them until they fail.
        stopApi?.();
        open();
        await settle();
        await friendsTab();
        const held = [
            await sentPmdApi(http, 'GET', base),
            await sentPmdApi(http, 'GET', `${base}/requests`),
            await sentPmdApi(http, 'GET', '/api/pmd/plots/mine'),
        ];
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.home.visit.friends.loading');
        expect(q('.deeds .quiet')!.textContent!.trim()).toBe('story.home.plots.deeds.loading');
        held.forEach(failPmdRequestOffline);
        serveApi();
        await settle();
        expect(q('.row.empty')!.textContent!.trim()).toBe('story.friends.outcome.offline');
        expect(q('.deeds .quiet')!.textContent!.trim()).toBe('story.home.plots.outcome.offline');
        expect(q('.deeds-retry')).toBeTruthy();

        lists = { friends: [], incoming: [], outgoing: [] };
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
        friendReads = 'offline';
        await TestBed.inject(FriendsService).refresh();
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
        // The Directory keeps its look: no portrait slot, no third line.
        expect(qa('.rows .card-portrait')).toHaveLength(0);
        expect(qa('.rows .card-blurb')).toHaveLength(0);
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
        expect(sentTo('POST', `${base}/requests`)?.body).toEqual({ toUserId: 9 });
        expect(notice()).toBe('story.friends.outcome.success');

        tab('model').click();
        await settle();
        expect(cards().length).toBeGreaterThan(0);
        expect(qa('.rows .card-portrait')).toHaveLength(0);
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

    describe('badges (#6137)', () => {
        const badgeIds = (root: Element) => [...root.querySelectorAll('app-player-badges .player-badge')].map(b => b.getAttribute('data-badge'));

        /*
         * Directory rows: their owner cards reach the dialog as HomeService
         * hands them over (stubbed here). A friend row goes over the wire
         * through the pinned contract's FriendSchema, which strips badges
         * until the pmd-shared pin carries #42; both rows draw through the
         * same badgesOf, so these cover the Friends tab's rows too.
         */
        const account = (userId: number, badges?: string[]) => ({
            key: `async:${userId}`, kind: 'account', owner: card(userId, badges ? { badges } : {}), teamName: `Team ${userId}`,
            leaderSpecies: 'Eevee', badge: '', rankTier: 3, tier: 1, updatedAt: '2026-10-14',
        });

        it("says an account's badges in words inside its card, known ids only, nothing focusable", async () => {
            lists = { friends: [], incoming: [], outgoing: [] };
            directory = [account(9, ['sos-rescuer', 'founder', 'helper']), account(10)];
            open();
            await settle();
            const [badged, plain] = cards();
            expect(badgeIds(badged)).toEqual(['sos-rescuer', 'helper']);
            // Still ONE button: the badges add no control inside it.
            expect(badged.querySelector('button, [tabindex]')).toBeNull();
            expect([...badged.querySelectorAll('.player-badge .sr-only')].map(node => node.textContent!.trim())).toEqual([
                'story.player-card.badges.badge',
                'story.player-card.badges.badge',
            ]);
            // A card from an api-time without badges shows none.
            expect(badgeIds(plain)).toEqual([]);
        });

        it("puts what each badge means behind an info button in the selected card's actions, after Add friend", async () => {
            lists = { friends: [], incoming: [], outgoing: [] };
            directory = [account(9, ['playtester'])];
            open();
            await settle();
            cards()[0].focus();
            await settle();
            const group = q('.row-actions')!;
            expect(badgeIds(group)).toEqual(['playtester']);
            const tip = group.querySelector<HTMLButtonElement>('app-player-badges .lib-info-tip__trigger')!;
            expect(tip.getAttribute('aria-label')).toBe('story.player-card.badges.badge');
            expect(document.getElementById(tip.getAttribute('aria-describedby')!)!.textContent!.trim())
                .toBe('story.player-card.badges.playtester.about');
            // Add friend stays first.
            expect(actionButtons()[0].getAttribute('aria-label')).toBe('story.friends.action.add-name|Team 9');
        });

        it("shows the owner's badges beside Add friend on an async visit", async () => {
            lists = { friends: [], incoming: [], outgoing: [] };
            visit.set({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', status: 'ready', source: 'server',
                snapshot: null, owner: card(328, { badges: ['helper'] }) });
            open();
            await settle();
            expect(badgeIds(q('.visited')!)).toEqual(['helper']);
        });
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

    /**
     * The Escape menu's Friends list (owner 2026-12-02): this dialog on its
     * Friends face, which is what `provideFriendsDialog` registers
     * `FRIENDS_DIALOG` as. The same rows and actions as the tab above; only
     * the frame around them and where a Visit goes differ.
     */
    describe('the Friends face (Escape menu)', () => {
        function openFace(): void {
            const ref = TestBed.inject(DialogService).open(HomeVisitDialogComponent, {
                providers: [{ provide: HOME_VISIT_FACE, useValue: 'friends' }],
            });
            ref.closed.subscribe(value => closed.push(value));
        }

        it('is registered as FRIENDS_DIALOG on its Friends face', () => {
            const provider = provideFriendsDialog() as { useValue: DialogRegistration };
            expect(provider.useValue.key).toBe(FRIENDS_DIALOG);
            expect(provider.useValue.component).toBe(HomeVisitDialogComponent);
            expect(provider.useValue.defaults?.providers).toEqual([{ provide: HOME_VISIT_FACE, useValue: 'friends' }]);
        });

        it('is the Friends tab alone: titled Friends, no tabs, no door footer', async () => {
            openFace();
            await settle();
            const container = q('cdk-dialog-container')!;
            expect(container.getAttribute('aria-label')).toBe('story.friends.menu.title');
            expect(q('h2.title')!.textContent!.trim()).toBe('story.friends.menu.title');
            expect(qa('[role="tab"]')).toHaveLength(0);
            expect(q('.tab-panel')!.hasAttribute('role')).toBe(false);
            expect(q('.tab-panel')!.hasAttribute('aria-labelledby')).toBe(false);
            expect(q('fieldset.visibility')).toBeNull();
            // The same list, in the same order, with My deeds under it.
            expect(cards().map(node => node.querySelector('.card-name')!.textContent!.trim())).toEqual(['Team 2', 'Team 328', 'Team 3']);
            expect(q('[data-slot="my-deeds"]')).not.toBeNull();
            expect(qa('[role="status"]')).toHaveLength(1);
        });

        it('a friend\'s card closes the list and asks for the visit from wherever the player stands', async () => {
            const request = vi.spyOn(TestBed.inject(HomeVisitRequestService), 'request').mockResolvedValue(undefined);
            openFace();
            await settle();
            cards()[1].click();
            await settle();
            expect(closed).toEqual([undefined]);
            expect(request).toHaveBeenCalledWith({ kind: 'async', userId: '328', teamName: 'Team 328' });
        });

        it('accepts a request in place, as the tab does', async () => {
            openFace();
            await settle();
            cards()[0].click();
            await settle();
            lists = { ...lists, incoming: [], friends: [...lists.friends, { ...card(2), since: '2026-10-15' }] };
            actionButtons()[0].click();
            await settle();
            expect(sentTo('POST', `${base}/requests/41/accept`)).toBeDefined();
            expect(notice()).toBe('story.friends.outcome.success');
        });

        it('signed out: says friends need an account, and Sign in opens the sign-in dialog', async () => {
            signedIn.set(false);
            user.set(null);
            const openSignIn = vi.spyOn(TestBed.inject(AuthFlowHostService), 'openSignIn').mockResolvedValue(undefined);
            openFace();
            await settle();
            expect(q('.rows .empty')!.textContent!.trim()).toBe('story.friends.menu.signed-out');
            const signIn = q<HTMLButtonElement>('.sign-in-action')!;
            expect(signIn.textContent!.trim()).toBe('story.friends.menu.sign-in');
            expect(signIn.hasAttribute('libgamebtn')).toBe(true);
            signIn.click();
            expect(openSignIn).toHaveBeenCalledOnce();
            expect(requests.filter(isFriends)).toEqual([]);
        });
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
                    accountVersion: 1, isSignedIn: () => true, renewSession: async () => false, sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, signedOut$: NEVER, accountChangedElsewhere$: NEVER, signedOutOnPurpose: () => false, whenSettled: async () => undefined,
                } },
                { provide: SaveService, useValue: {} },
                { provide: HomeResidentsService, useValue: {} },
                { provide: StoryStateService, useValue: {} },
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
        TestBed.resetTestingModule();
    });

    it('fetches the friend\'s home by id with the cookie session and keeps the canonical owner', async () => {
        const visiting = TestBed.inject(HomeService).fetchVisitHome('328');
        const home = answerPmdRequest(await sentPmdApi(TestBed.inject(HttpTestingController), 'GET', '/api/pmd/homes/328'), {
            body: { owner, layout: MODEL_HOMES[0].snapshot, updatedAt: '2026-10-15T00:00:00.000Z' },
        });
        const result = await visiting;
        expect(home.request.url).toMatch(/\/pmd\/homes\/328$/);
        expect(home.request.withCredentials).toBe(true);
        expect(home.request.headers.has('Authorization')).toBe(false);
        expect(result?.owner).toEqual(owner);
        expect(result?.snapshot).not.toBeNull();
    });

    it('a 404 stays a generic refusal', async () => {
        const visiting = TestBed.inject(HomeService).fetchVisitHome('328');
        answerPmdRequest(await sentPmdApi(TestBed.inject(HttpTestingController), 'GET', '/api/pmd/homes/328'), { status: 404 });
        expect(await visiting).toBeNull();
    });
});
