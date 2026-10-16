import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { environment } from '../../../../../environments/environment';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { FriendsService } from '../../../../core/services/friends/friends.service';
import type { FriendsOutcome } from '../../../../core/services/friends/friends.service';
import { FriendActionComponent, friendCardName } from './friend-action.component';

/**
 * The Add friend action for one canonical account card (doc 19 §4), against
 * the REAL FriendsService over a stubbed fetch: what it offers is read from
 * the canonical lists, and what it sends is the canonical route.
 */
const base = `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/friends`;
const card = (userId: number, extra: Partial<PlayerCard> = {}): PlayerCard => ({
    userId, teamName: `Team ${userId}`, alias: `Brave Pikachu #${userId}`, aliasAvatar: 'Pikachu',
    leaderSpecies: 'Pikachu', rankTier: 2, ...extra,
});

function held<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

describe('FriendActionComponent', () => {
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let lists: { friends: unknown[]; incoming: unknown[]; outgoing: unknown[] };
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let fixture: ComponentFixture<FriendActionComponent>;
    let outcomes: FriendsOutcome[];

    async function settle(): Promise<void> {
        for (let i = 0; i < 6; i++) await new Promise(done => setTimeout(done, 0));
        fixture.detectChanges();
    }

    function mount(target: PlayerCard): void {
        fixture = TestBed.createComponent(FriendActionComponent);
        fixture.componentRef.setInput('card', target);
        outcomes = [];
        fixture.componentInstance.outcome.subscribe(outcome => outcomes.push(outcome));
        fixture.detectChanges();
    }

    const buttons = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();

    beforeEach(() => {
        version = signal(1);
        user = signal({ id: 1 });
        signedIn = signal(true);
        lists = { friends: [], incoming: [], outgoing: [] };
        fetchMock = vi.fn<typeof fetch>(async (url, init) => {
            if (init?.method) return new Response(null, { status: 204 });
            return String(url).endsWith('/requests')
                ? Response.json({ incoming: lists.incoming, outgoing: lists.outgoing })
                : Response.json({ friends: lists.friends });
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); },
                    getValidAccessToken: async () => 'bearer',
                } },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        params?.['team'] ? `${key}|${params['team']}` : key,
                } },
            ],
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('names a card by its team, falling back to the pseudonym — never an account name', () => {
        expect(friendCardName(card(2))).toBe('Team 2');
        expect(friendCardName(card(2, { teamName: '' }))).toBe('Brave Pikachu #2');
    });

    it('offers Add friend with an explicit name that starts with its visible label', async () => {
        await TestBed.inject(FriendsService).refresh();
        mount(card(2));
        const [add] = buttons();
        expect(add.textContent!.trim()).toBe('story.friends.action.add');
        expect(add.getAttribute('aria-label')).toBe('story.friends.action.add-name|Team 2');
        expect(add.hasAttribute('aria-disabled')).toBe(false);

        add.click();
        await settle();
        expect(fetchMock).toHaveBeenCalledWith(`${base}/requests`, expect.objectContaining({
            method: 'POST', body: JSON.stringify({ toUserId: 2 }),
        }));
        expect(outcomes.map(outcome => outcome.key)).toEqual(['story.friends.outcome.success']);
    });

    it('renders nothing for my own card', async () => {
        await TestBed.inject(FriendsService).refresh();
        mount(card(1));
        expect(buttons()).toHaveLength(0);
        expect(text()).toBe('');
    });

    it('signed out: the button stays focusable, aria-disabled, with its reason, and sends nothing', () => {
        signedIn.set(false);
        user.set(null);
        mount(card(2));
        const [add] = buttons();
        expect(add.getAttribute('aria-disabled')).toBe('true');
        const reason = (fixture.nativeElement as HTMLElement).querySelector(`#${add.getAttribute('aria-describedby')}`);
        expect(reason?.textContent).toBe('story.friends.action.reason.signed-out');
        add.click();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads accepted friends and outgoing requests as statuses, not actions', async () => {
        lists.friends = [{ ...card(2), since: '2026-10-14' }];
        lists.outgoing = [{ id: 9, from: card(1), to: card(3), createdAt: '2026-10-14' }];
        await TestBed.inject(FriendsService).refresh();
        mount(card(2));
        expect(buttons()).toHaveLength(0);
        expect(text()).toBe('story.friends.action.friends');
        fixture.componentRef.setInput('card', card(3));
        fixture.detectChanges();
        expect(buttons()).toHaveLength(0);
        expect(text()).toBe('story.friends.action.sent');
    });

    it('answers an incoming request by its id with Accept and Decline', async () => {
        lists.incoming = [{ id: 41, from: card(2), to: card(1), createdAt: '2026-10-14' }];
        await TestBed.inject(FriendsService).refresh();
        mount(card(2));
        const [accept, decline] = buttons();
        expect(accept.getAttribute('aria-label')).toBe('story.friends.action.accept-name|Team 2');
        expect(decline.getAttribute('aria-label')).toBe('story.friends.action.decline-name|Team 2');

        lists.incoming = [];
        lists.friends = [{ ...card(2), since: '2026-10-15' }];
        accept.click();
        await settle();
        expect(fetchMock).toHaveBeenCalledWith(`${base}/requests/41/accept`, expect.objectContaining({ method: 'POST' }));
        expect(text()).toBe('story.friends.action.friends');
        expect(outcomes.map(outcome => outcome.code)).toEqual(['success']);
    });

    it('is busy while its own request is in flight, and ignores a second press', async () => {
        await TestBed.inject(FriendsService).refresh();
        const reply = held<Response>();
        fetchMock.mockImplementationOnce(() => reply.promise);
        mount(card(2));
        buttons()[0].click();
        await settle();
        const [add] = buttons();
        expect(add.getAttribute('aria-disabled')).toBe('true');
        expect(text()).toContain('story.friends.action.reason.busy');
        add.click();
        expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
        reply.resolve(new Response(null, { status: 204 }));
        await settle();
        expect(buttons()[0].hasAttribute('aria-disabled')).toBe(false);
    });

    it('announces a refusal, but never an answer that lands after the account changed', async () => {
        await TestBed.inject(FriendsService).refresh();
        fetchMock.mockResolvedValueOnce(Response.json({ code: 'pending-outgoing-limit' }, { status: 409 }));
        mount(card(2));
        buttons()[0].click();
        await settle();
        expect(outcomes.map(outcome => outcome.key)).toEqual(['story.friends.outcome.pending-outgoing-limit']);

        const reply = held<Response>();
        fetchMock.mockImplementationOnce(() => reply.promise);
        buttons()[0].click();
        await settle();
        version.update(value => value + 1);
        user.set({ id: 5 });
        reply.resolve(Response.json({ code: 'rate-limited' }, { status: 409 }));
        await settle();
        expect(outcomes).toHaveLength(1);
        // The new account's control is not held by the old one's request.
        expect(buttons()[0].hasAttribute('aria-disabled')).toBe(false);
    });

    it('drops an answer that lands after it was destroyed', async () => {
        await TestBed.inject(FriendsService).refresh();
        const reply = held<Response>();
        fetchMock.mockImplementationOnce(() => reply.promise);
        mount(card(2));
        buttons()[0].click();
        await settle();
        fixture.destroy();
        reply.resolve(Response.json({ code: 'friend-limit' }, { status: 409 }));
        for (let i = 0; i < 6; i++) await new Promise(done => setTimeout(done, 0));
        expect(outcomes).toEqual([]);
    });
});
