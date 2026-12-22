import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FRIEND_ERROR_CODES, type FriendErrorCode } from '@singularity/pmd-contracts';
import { answerPmdApi, failPmdApiOffline, type PmdApiAnswer, type PmdApiMethod } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { FriendsService, worldFriendTarget, type FriendsActionResult, type FriendsParting } from './friends.service';
import { FRIENDS } from '../../../shared/config/balance.config';

const card = (userId: number) => ({ userId, teamName: 'Team', alias: 'Brave Pikachu #1234', aliasAvatar: 'Pikachu', leaderSpecies: null, rankTier: 1 });
const friend = { ...card(2), since: '2026-10-14' };
const request = { id: 7, from: card(2), to: card(1), createdAt: '2026-10-14' };
const LIST = '/api/pmd/friends';
const REQUESTS = `${LIST}/requests`;
const NO_CONTENT: PmdApiAnswer = { status: 204 };

/** A request held open, answered later by hand: the network error a browser reports. */
function unreachable(held: TestRequest): void {
    held.error(new ProgressEvent('error'), { status: 0, statusText: '' });
}

describe('FriendsService canonical account API', () => {
    let service: FriendsService;
    let http: HttpTestingController;
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number; email: string } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let friends: unknown;
    let requests: unknown;

    beforeEach(() => {
        version = signal(1);
        user = signal({ id: 1, email: 'private@example.test' });
        signedIn = signal(true);
        friends = { friends: [] };
        requests = { incoming: [], outgoing: [] };
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: {
            user, isSignedIn: signedIn, get accountVersion() { return version(); }, renewSession: async () => false,
        } }] });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(FriendsService);
    });
    afterEach(() => { http.verify(); vi.useRealTimers(); });

    function switchAccount(id: number | null) {
        version.update(value => value + 1);
        user.set(id === null ? null : { id, email: 'other@example.test' });
        signedIn.set(id !== null);
    }

    /** Both canonical list reads, answered with `friends` and `requests` as they stand. */
    function answerLists(): TestRequest[] {
        return [answerPmdApi(http, 'GET', LIST, { body: friends }), answerPmdApi(http, 'GET', REQUESTS, { body: requests })];
    }
    /** The same, once a mutation's answer has sent them. */
    async function answerListsWhenSent(): Promise<TestRequest[]> {
        const list = await vi.waitFor(() => answerPmdApi(http, 'GET', LIST, { body: friends }), { interval: 1 });
        return [list, answerPmdApi(http, 'GET', REQUESTS, { body: requests })];
    }
    async function refreshed(): Promise<void> {
        const done = service.refresh();
        answerLists();
        await done;
    }
    /** The one mutation out answered with a 204, and the two lists that success reloads. */
    async function succeeded(action: Promise<FriendsActionResult>, method: PmdApiMethod, url: string): Promise<FriendsActionResult> {
        answerPmdApi(http, method, url, NO_CONTENT);
        await answerListsWhenSent();
        return action;
    }

    it.each([
        ['send', 'POST', '/requests', { toUserId: 2 }],
        ['accept', 'POST', '/requests/2/accept', null],
        ['decline', 'POST', '/requests/2/decline', null],
        ['remove', 'DELETE', '/2', null],
    ] as const)('uses a real empty 204 for %s and reloads both canonical lists', async (action, method, path, body) => {
        const done = service[action](2);
        // The 204 carries no body, and none is read.
        const { request: sent } = answerPmdApi(http, method, LIST + path, NO_CONTENT);
        http.expectNone({ method: 'GET', url: LIST });
        const lists = await answerListsWhenSent();
        expect((await done).code).toBe('success');
        expect(sent.body).toEqual(body);
        expect(sent.headers.get('Content-Type')).toBe(body ? 'application/json' : null);
        expect(sent.withCredentials).toBe(true);
        expect(lists.map(({ request: read }) => [read.urlWithParams, read.withCredentials])).toEqual([[LIST, true], [REQUESTS, true]]);
        expect(service.friends()).toEqual([]);
        expect(service.unknown()).toBe(false);
        expect(service.consumeOutcome()?.key).toBe('story.friends.outcome.success');
        expect(service.consumeOutcome()).toBeNull();
    });

    it('moves friendIds only when who is on the list changes, and reads it unknown for another account', async () => {
        const seen: (readonly number[] | null)[] = [];
        const record = () => {
            const ids = service.friendIds();
            if (seen.at(-1) !== ids) seen.push(ids);
        };
        record();
        friends = { friends: [{ ...friend, userId: 3 }, friend] };
        await refreshed();
        record();
        // The same people again, in another order: the same value, not a new one.
        friends = { friends: [friend, { ...friend, userId: 3 }] };
        await refreshed();
        record();
        friends = { friends: [friend] };
        await refreshed();
        record();
        expect(seen).toEqual([null, [2, 3], [2]]);
        switchAccount(4);
        expect(service.friendIds()).toBeNull();
    });

    it('parses canonical player cards and refreshes a reverse request into mutual friendship', async () => {
        requests = { incoming: [request], outgoing: [] };
        await refreshed();
        expect(service.incoming()).toEqual([request]);
        friends = { friends: [friend] };
        requests = { incoming: [], outgoing: [] };
        await succeeded(service.send(2), 'POST', REQUESTS);
        expect(service.friends()).toEqual([friend]);
        expect(service.incoming()).toEqual([]);
        expect(service.outgoing()).toEqual([]);
    });

    it.each(['friends', 'requests'])('rejects schema-invalid %s without calling it an empty list', async kind => {
        if (kind === 'friends') friends = { friends: [{ ...friend, userId: '2' }] };
        else requests = { incoming: [{ ...request, from: { ...card(2), rankTier: 0 } }], outgoing: [] };
        await refreshed();
        expect(service.failure()?.code).toBe('invalid-response');
        expect(service.friends()).toBeNull();
        expect(service.unknown()).toBe(true);
    });

    it('retains verified lists on transport failure and recovers to a successful empty list', async () => {
        friends = { friends: [friend] };
        await refreshed();
        const offline = service.refresh();
        failPmdApiOffline(http, 'GET', LIST);
        answerPmdApi(http, 'GET', REQUESTS, { body: requests });
        await offline;
        expect(service.offline()).toBe(true);
        expect(service.friends()).toEqual([friend]);
        friends = { friends: [] };
        await refreshed();
        expect(service.failure()).toBeNull();
        expect(service.friends()).toEqual([]);
    });

    it('treats an unreachable api-time as offline while the account survives', async () => {
        const refresh = service.refresh();
        failPmdApiOffline(http, 'GET', LIST);
        failPmdApiOffline(http, 'GET', REQUESTS);
        await refresh;
        expect(service.offline()).toBe(true);
        expect(service.unknown()).toBe(true);
        const sent = service.send(2);
        failPmdApiOffline(http, 'POST', REQUESTS);
        expect((await sent).code).toBe('offline');
    });

    it.each(['send', 'accept', 'remove'] as const)('coalesces concurrent duplicate %s while allowing another target', async action => {
        const first = service[action](2);
        const second = service[action](2);
        expect(first).toBe(second);
        const other = service[action](3);
        // Oldest first: the one for 2, held, and the one for 3.
        const mutations = http.match(sent => sent.method !== 'GET');
        expect(mutations).toHaveLength(2);
        const [held, answered] = mutations;
        answered.flush(null, { status: 204, statusText: 'No Content' });
        await answerListsWhenSent();
        await other;
        held.flush(null, { status: 204, statusText: 'No Content' });
        await answerListsWhenSent();
        await first;
        expect(service.busy()).toEqual([]);
    });

    it('sends a world stranger’s request by card token, the same busy, outcome and refresh path (#4541)', async () => {
        const first = service.sendToWorldPeer('card.tok.en');
        expect(service.sendToWorldPeer('card.tok.en')).toBe(first);
        expect(service.busy()).toEqual([worldFriendTarget('card.tok.en')]);
        expect(service.isWorldBusy('card.tok.en')).toBe(true);
        expect(service.isWorldBusy('other.tok.en')).toBe(false);
        const { request: sent } = answerPmdApi(http, 'POST', `${LIST}/world`, NO_CONTENT);
        // The token, and no account id: this client never learns one.
        expect(sent.body).toEqual({ token: 'card.tok.en' });
        expect(sent.withCredentials).toBe(true);
        await answerListsWhenSent();
        expect((await first).code).toBe('success');
        expect(service.busy()).toEqual([]);
        expect(service.consumeOutcome()?.key).toBe('story.friends.outcome.success');
    });

    it('reads an expired or foreign card token’s refusal as player-gone, reloading nothing', async () => {
        const sent = service.sendToWorldPeer('old.tok.en');
        answerPmdApi(http, 'POST', `${LIST}/world`, { status: 404, body: { code: 'player-gone' } });
        expect((await sent).code).toBe('player-gone');
    });

    it('sends nothing to a world stranger while signed out', async () => {
        switchAccount(null);
        expect((await service.sendToWorldPeer('card.tok.en')).code).toBe('signed-out');
        http.expectNone(() => true);
    });

    it('knows a request answer in flight by the request id', async () => {
        requests = { incoming: [request], outgoing: [] };
        await refreshed();
        const accept = service.accept(7);
        expect(service.isRequestBusy(7)).toBe(true);
        expect(service.isRequestBusy(8)).toBe(false);
        await succeeded(accept, 'POST', `${REQUESTS}/7/accept`);
        expect(service.isRequestBusy(7)).toBe(false);
    });

    it('coalesces send and accept for the same known player', async () => {
        requests = { incoming: [request], outgoing: [] };
        await refreshed();
        const send = service.send(2);
        expect(service.accept(7)).toBe(send);
        await succeeded(send, 'POST', REQUESTS);
    });

    it.each(['resolve', 'reject'] as const)('ignores a held old-account list %s and its finally', async finish => {
        const old = service.refresh();
        const oldList = http.expectOne({ method: 'GET', url: LIST });
        answerPmdApi(http, 'GET', REQUESTS, { body: requests });
        switchAccount(3);
        expect(service.friends()).toBeNull();
        const current = service.refresh();
        const newList = http.expectOne({ method: 'GET', url: LIST });
        answerPmdApi(http, 'GET', REQUESTS, { body: requests });
        if (finish === 'resolve') oldList.flush({ friends: [friend] });
        else unreachable(oldList);
        await old;
        expect(service.loading()).toBe(true);
        expect(service.failure()).toBeNull();
        newList.flush({ friends: [] });
        await current;
        expect(service.loading()).toBe(false);
    });

    it.each(['success', 'refusal', 'transport'] as const)('ignores old action %s and cannot release a newer busy lock', async finish => {
        const old = service.send(2);
        const oldSend = http.expectOne({ method: 'POST', url: REQUESTS });
        switchAccount(3);
        const current = service.send(2);
        const newSend = http.expectOne({ method: 'POST', url: REQUESTS });
        if (finish === 'transport') unreachable(oldSend);
        else if (finish === 'success') oldSend.flush(null, { status: 204, statusText: 'No Content' });
        else oldSend.flush({ message: 'player-gone' }, { status: 404, statusText: 'Not Found' });
        expect((await old).code).toBe('stale');
        expect(service.send(2)).toBe(current);
        expect(service.busy()).toEqual(['player:2']);
        expect(service.outcome()).toBeNull();
        newSend.flush(null, { status: 204, statusText: 'No Content' });
        await answerListsWhenSent();
        await current;
        expect(service.busy()).toEqual([]);
    });

    it('clears private cache immediately on signout and ignores late replies', async () => {
        friends = { friends: [friend] };
        await refreshed();
        const action = service.remove(2);
        const held = http.expectOne({ method: 'DELETE', url: `${LIST}/2` });
        switchAccount(null);
        expect(service.friends()).toBeNull();
        expect(service.outcome()).toBeNull();
        expect(service.busy()).toEqual([]);
        held.flush(null, { status: 204, statusText: 'No Content' });
        expect((await action).code).toBe('stale');
        expect((await service.send(2)).code).toBe('signed-out');
    });

    it('invalidates an accepted new session even for the same principal', async () => {
        friends = { friends: [friend] };
        await refreshed();
        version.update(value => value + 1);
        expect(service.friends()).toBeNull();
        expect(service.unknown()).toBe(true);
    });

    it('a renewal of the same account preserves a current mutation', async () => {
        const action = service.send(2);
        const held = http.expectOne({ method: 'POST', url: REQUESTS });
        user.set({ id: 1, email: 'private@example.test' });
        held.flush(null, { status: 204, statusText: 'No Content' });
        const [list] = await answerListsWhenSent();
        expect((await action).code).toBe('success');
        expect(list.request.withCredentials).toBe(true);
    });

    const statuses: Record<FriendErrorCode, number> = {
        'player-gone': 404, 'self-request': 400, 'already-friends': 409, 'request-pending': 409,
        'request-gone': 404, 'not-request-recipient': 403, 'friend-limit': 409,
        'pending-outgoing-limit': 409, 'not-friends': 404, 'rate-limited': 429, blocked: 409, 'block-limit': 409,
    };
    it.each(FRIEND_ERROR_CODES)('maps canonical refusal %s', async code => {
        const sent = service.send(2);
        answerPmdApi(http, 'POST', REQUESTS, { status: statuses[code], body: { message: code } });
        expect((await sent).code).toBe(code);
        expect(service.consumeOutcome()?.code).toBe(code);
        // A refusal reloads nothing: `verify` fails any list read.
    });

    it.each(['2', 'Wed, 14 Oct 2026 00:00:02 GMT'])('honors Retry-After %s and allows recovery', async header => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-14T00:00:00Z'));
        const limited = service.send(2);
        answerPmdApi(http, 'POST', REQUESTS, { status: 429, body: { code: 'rate-limited' }, headers: { 'Retry-After': header } });
        expect((await limited).code).toBe('rate-limited');
        expect(service.retryAt()).toBe(Date.now() + 2000);
        expect((await service.remove(3)).code).toBe('rate-limited');
        await service.refresh();
        http.expectNone(() => true);
        vi.advanceTimersByTime(2000);
        expect((await succeeded(service.send(2), 'POST', REQUESTS)).code).toBe('success');
    });
    describe('blocks (doc 84 §4.2)', () => {
        const BLOCKS = `${LIST}/blocks`;
        const blocked = (userId: number) => ({ ...card(userId), since: '2026-12-20' });
        let blockList: unknown;
        let partings: FriendsParting[];

        beforeEach(() => {
            blockList = { blocked: [] };
            partings = [];
            service.parted.subscribe(parting => partings.push(parting));
        });

        /** The mutation out answered with a 204, then the three reads it sets off. */
        async function settled(action: Promise<FriendsActionResult>, method: PmdApiMethod, url: string) {
            const { request: sent } = answerPmdApi(http, method, url, NO_CONTENT);
            await answerListsWhenSent();
            answerPmdApi(http, 'GET', BLOCKS, { body: blockList });
            return { sent, outcome: await action };
        }

        it('reads the block list apart from the badge\'s lists, unknown until then', async () => {
            await refreshed();
            expect(service.blocks()).toBeNull();
            const read = service.refreshBlocks();
            expect(service.blocksLoading()).toBe(true);
            answerPmdApi(http, 'GET', BLOCKS, { body: { blocked: [blocked(9)] } });
            await read;
            expect(service.blocks()).toEqual([blocked(9)]);
            expect(service.blocksLoading()).toBe(false);
        });

        it('a failed read keeps the last verified block list and says why, leaving the friend lists alone', async () => {
            const first = service.refreshBlocks();
            answerPmdApi(http, 'GET', BLOCKS, { body: { blocked: [blocked(9)] } });
            await first;
            const second = service.refreshBlocks();
            failPmdApiOffline(http, 'GET', BLOCKS);
            await second;
            expect(service.blocks()).toEqual([blocked(9)]);
            expect(service.blocksFailure()?.code).toBe('offline');
            expect(service.failure()).toBeNull();
        });

        it('blocks an account: a PUT, then the friends and the blocks read again', async () => {
            friends = { friends: [friend] };
            await refreshed();
            friends = { friends: [] };
            blockList = { blocked: [blocked(2)] };
            const { sent, outcome } = await settled(service.block(2), 'PUT', `${BLOCKS}/2`);
            expect(sent.withCredentials).toBe(true);
            expect(outcome.code).toBe('success');
            expect(service.friends()).toEqual([]);
            expect(service.blocks()).toEqual([blocked(2)]);
            expect(service.busy()).toEqual([]);
            expect(partings).toEqual([{ userId: 2, kind: 'blocked' }]);
        });

        it('blocks a world stranger by card token, which names no account', async () => {
            const { sent, outcome } = await settled(service.blockWorldPeer('card.tok.en'), 'PUT', `${BLOCKS}/world`);
            expect(sent.body).toEqual({ token: 'card.tok.en' });
            expect(outcome.code).toBe('success');
            expect(partings).toEqual([{ userId: null, kind: 'blocked' }]);
        });

        it('unblocks, knowing it is out', async () => {
            const read = service.refreshBlocks();
            answerPmdApi(http, 'GET', BLOCKS, { body: { blocked: [blocked(2), blocked(9)] } });
            await read;
            blockList = { blocked: [blocked(9)] };
            const action = service.unblock(2);
            expect(service.isUnblockBusy(2)).toBe(true);
            expect(service.isUnblockBusy(9)).toBe(false);
            expect((await settled(action, 'DELETE', `${BLOCKS}/2`)).outcome.code).toBe('success');
            expect(service.blocks()).toEqual([blocked(9)]);
            expect(service.isUnblockBusy(2)).toBe(false);
            expect(partings).toEqual([{ userId: 2, kind: 'unblocked' }]);
        });

        it('a blocked player is off every list at once, even when the reads after it fail', async () => {
            friends = { friends: [friend, { ...friend, userId: 3 }] };
            requests = { incoming: [request], outgoing: [{ ...request, id: 8, from: card(1), to: card(2) }] };
            await refreshed();
            const action = service.block(2);
            answerPmdApi(http, 'PUT', `${BLOCKS}/2`, NO_CONTENT);
            await vi.waitFor(() => failPmdApiOffline(http, 'GET', LIST), { interval: 1 });
            failPmdApiOffline(http, 'GET', REQUESTS);
            failPmdApiOffline(http, 'GET', BLOCKS);
            expect((await action).code).toBe('success');
            expect(service.friendIds()).toEqual([3]);
            expect(service.incoming()).toEqual([]);
            expect(service.outgoing()).toEqual([]);
        });

        it('is sent though an unfriend of the same player is still out', async () => {
            const removing = service.remove(2);
            const blocking = service.block(2);
            expect(blocking).not.toBe(removing);
            const [first, second] = http.match(sent => sent.method !== 'GET');
            expect([first.request.method, second.request.method]).toEqual(['DELETE', 'PUT']);
            first.flush({ message: 'not-friends' }, { status: 404, statusText: 'Not Found' });
            expect((await removing).code).toBe('not-friends');
            second.flush(null, { status: 204, statusText: 'No Content' });
            await answerListsWhenSent();
            answerPmdApi(http, 'GET', BLOCKS, { body: blockList });
            expect((await blocking).code).toBe('success');
        });

        it('a refused block says why, parts nobody and reads nothing', async () => {
            const action = service.block(2);
            answerPmdApi(http, 'PUT', `${BLOCKS}/2`, { status: 409, body: { message: 'block-limit' } });
            expect(await action).toEqual({ code: 'block-limit', key: 'story.friends.outcome.block-limit' });
            expect(partings).toEqual([]);
        });

        it('an unfriend parts too, and reads no blocks', async () => {
            await succeeded(service.remove(2), 'DELETE', `${LIST}/2`);
            expect(partings).toEqual([{ userId: 2, kind: 'removed' }]);
        });

        it('another account sees none of the last one\'s blocks', async () => {
            const read = service.refreshBlocks();
            answerPmdApi(http, 'GET', BLOCKS, { body: { blocked: [blocked(9)] } });
            await read;
            switchAccount(3);
            expect(service.blocks()).toBeNull();
        });
    });

    describe('the menu badge (pendingCount, refreshIfStale, watch)', () => {
        /** Let an answered read settle (its `loading` back to false). */
        async function flush(): Promise<void> {
            for (let i = 0; i < 20; i++) await Promise.resolve();
            expect(service.loading()).toBe(false);
        }
        it('counts requests waiting on me, and 0 before the first answer and signed out', async () => {
            expect(service.pendingCount()).toBe(0);
            requests = { incoming: [request, { ...request, id: 8 }], outgoing: [] };
            await refreshed();
            expect(service.pendingCount()).toBe(2);
            switchAccount(null);
            expect(service.pendingCount()).toBe(0);
        });

        it('refreshIfStale asks once inside FRIENDS.badgeMinGapMs, and again after it', async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(1_000_000);
            let done = service.refreshIfStale();
            answerLists();
            await done;
            // Fresh: nothing goes out.
            vi.setSystemTime(1_000_000 + FRIENDS.badgeMinGapMs - 1);
            await service.refreshIfStale();
            http.expectNone({ method: 'GET', url: LIST });
            vi.setSystemTime(1_000_000 + FRIENDS.badgeMinGapMs);
            done = service.refreshIfStale();
            answerLists();
            await done;
        });

        it('a new account\'s first ask is never throttled by the last account\'s', async () => {
            await refreshed();
            switchAccount(5);
            const done = service.refreshIfStale();
            answerLists();
            await done;
        });

        it('watch asks now, polls every FRIENDS.badgePollMs while visible, and stops with its last watcher', async () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
            vi.setSystemTime(2_000_000);
            const first = service.watch();
            const second = service.watch();
            answerLists();
            await flush();
            // One timer for two watchers: one read per beat.
            vi.setSystemTime(2_000_000 + FRIENDS.badgePollMs);
            vi.advanceTimersByTime(FRIENDS.badgePollMs);
            answerLists();
            await flush();
            first();
            first();
            vi.setSystemTime(2_000_000 + 2 * FRIENDS.badgePollMs);
            vi.advanceTimersByTime(FRIENDS.badgePollMs);
            answerLists();
            await flush();
            second();
            vi.setSystemTime(2_000_000 + 3 * FRIENDS.badgePollMs);
            vi.advanceTimersByTime(FRIENDS.badgePollMs);
            http.expectNone({ method: 'GET', url: LIST });
        });

        it('watch skips a beat while the page is hidden, and asks when it comes back', async () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
            vi.setSystemTime(3_000_000);
            let state: DocumentVisibilityState = 'hidden';
            vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
            const stop = service.watch();
            vi.setSystemTime(3_000_000 + FRIENDS.badgePollMs);
            vi.advanceTimersByTime(FRIENDS.badgePollMs);
            http.expectNone({ method: 'GET', url: LIST });
            state = 'visible';
            document.dispatchEvent(new Event('visibilitychange'));
            answerLists();
            stop();
            await flush();
        });

        it('a signed-out watch sends nothing', () => {
            switchAccount(null);
            const stop = service.watch();
            http.expectNone({ method: 'GET', url: LIST });
            stop();
        });
    });
});
