import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { answerEachPmdApi } from '../../../../../../testing/multiplayer-api-testing';
import { answerPmdApi } from '../../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { FriendsService } from '../../../services/friends.service';
import type { FriendsOutcome } from '../../../services/friends.service';
import { FriendActionComponent, friendCardName } from './friend-action.component';

/**
 * The Add friend action for one canonical account card (doc 19 §4), against
 * the REAL FriendsService over the generated client and Angular's testing
 * backend: what it offers is read from the canonical lists, and what it
 * sends is the canonical route.
 */
const base = '/api/pmd/friends';
const card = (userId: number, extra: Partial<PlayerCard> = {}): PlayerCard => ({
    userId, teamName: `Team ${userId}`, alias: `Brave Pikachu #${userId}`, aliasAvatar: 'Pikachu',
    leaderSpecies: 'Pikachu', rankTier: 2, ...extra,
});


describe('FriendActionComponent', () => {
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let lists: { friends: unknown[]; incoming: unknown[]; outgoing: unknown[] };
    let http: HttpTestingController;
    let fixture: ComponentFixture<FriendActionComponent>;
    let outcomes: FriendsOutcome[];

    /** api-time answering every list read that is out with `lists` as they stand. */
    function answerLists(): void {
        answerEachPmdApi(http, 'GET', base, { body: { friends: lists.friends } });
        answerEachPmdApi(http, 'GET', `${base}/requests`, { body: { incoming: lists.incoming, outgoing: lists.outgoing } });
    }

    /** Let the service run, api-time answering the list reads as they go out. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 6; i++) {
            answerLists();
            await new Promise(done => setTimeout(done, 0));
        }
        fixture.detectChanges();
    }

    async function refreshed(): Promise<void> {
        const done = TestBed.inject(FriendsService).refresh();
        answerLists();
        await done;
    }

    /** The one Add friend request out: `POST /api/pmd/friends/requests`. */
    const sentRequest = (): TestRequest => http.expectOne({ method: 'POST', url: `${base}/requests` });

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
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); },
                    renewSession: async () => false,
                } },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        params?.['team'] ? `${key}|${params['team']}` : key,
                } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
    });

    it('names a card by its team, falling back to the pseudonym — never an account name', () => {
        expect(friendCardName(card(2))).toBe('Team 2');
        expect(friendCardName(card(2, { teamName: '' }))).toBe('Brave Pikachu #2');
    });

    it('offers Add friend with an explicit name that starts with its visible label', async () => {
        await refreshed();
        mount(card(2));
        const [add] = buttons();
        expect(add.textContent!.trim()).toBe('story.friends.action.add');
        expect(add.getAttribute('aria-label')).toBe('story.friends.action.add-name|Team 2');
        expect(add.hasAttribute('aria-disabled')).toBe(false);

        add.click();
        const sent = answerPmdApi(http, 'POST', `${base}/requests`, { status: 204 });
        await settle();
        expect(sent.request.body).toEqual({ toUserId: 2 });
        expect(outcomes.map(outcome => outcome.key)).toEqual(['story.friends.outcome.success']);
    });

    it('renders nothing for my own card', async () => {
        await refreshed();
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
        http.expectNone(() => true);
    });

    it('reads accepted friends and outgoing requests as statuses, not actions', async () => {
        lists.friends = [{ ...card(2), since: '2026-10-14' }];
        lists.outgoing = [{ id: 9, from: card(1), to: card(3), createdAt: '2026-10-14' }];
        await refreshed();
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
        await refreshed();
        mount(card(2));
        const [accept, decline] = buttons();
        expect(accept.getAttribute('aria-label')).toBe('story.friends.action.accept-name|Team 2');
        expect(decline.getAttribute('aria-label')).toBe('story.friends.action.decline-name|Team 2');

        lists.incoming = [];
        lists.friends = [{ ...card(2), since: '2026-10-15' }];
        accept.click();
        answerPmdApi(http, 'POST', `${base}/requests/41/accept`, { status: 204 });
        await settle();
        expect(text()).toBe('story.friends.action.friends');
        expect(outcomes.map(outcome => outcome.code)).toEqual(['success']);
    });

    it('is busy while its own request is in flight, and ignores a second press', async () => {
        await refreshed();
        mount(card(2));
        buttons()[0].click();
        await settle();
        const [add] = buttons();
        expect(add.getAttribute('aria-disabled')).toBe('true');
        expect(text()).toContain('story.friends.action.reason.busy');
        add.click();
        // One POST, held until now.
        sentRequest().flush(null, { status: 204, statusText: 'No Content' });
        await settle();
        expect(buttons()[0].hasAttribute('aria-disabled')).toBe(false);
    });

    it('announces a refusal, but never an answer that lands after the account changed', async () => {
        await refreshed();
        mount(card(2));
        buttons()[0].click();
        answerPmdApi(http, 'POST', `${base}/requests`, { status: 409, body: { code: 'pending-outgoing-limit' } });
        await settle();
        expect(outcomes.map(outcome => outcome.key)).toEqual(['story.friends.outcome.pending-outgoing-limit']);

        buttons()[0].click();
        const held = sentRequest();
        await settle();
        version.update(value => value + 1);
        user.set({ id: 5 });
        held.flush({ code: 'rate-limited' }, { status: 409, statusText: 'Conflict' });
        await settle();
        expect(outcomes).toHaveLength(1);
        // The new account's control is not held by the old one's request.
        expect(buttons()[0].hasAttribute('aria-disabled')).toBe(false);
    });

    it('drops an answer that lands after it was destroyed', async () => {
        await refreshed();
        mount(card(2));
        buttons()[0].click();
        const held = sentRequest();
        await settle();
        fixture.destroy();
        held.flush({ code: 'friend-limit' }, { status: 409, statusText: 'Conflict' });
        for (let i = 0; i < 6; i++) await new Promise(done => setTimeout(done, 0));
        expect(outcomes).toEqual([]);
    });
});
