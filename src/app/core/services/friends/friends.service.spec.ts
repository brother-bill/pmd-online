import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FRIEND_ERROR_CODES, type FriendErrorCode } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { FriendsService } from './friends.service';

function held<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
const card = (userId: number) => ({ userId, teamName: 'Team', alias: 'Brave Pikachu #1234', aliasAvatar: 'Pikachu', leaderSpecies: null, rankTier: 1 });
const friend = { ...card(2), since: '2026-10-14' };
const request = { id: 7, from: card(2), to: card(1), createdAt: '2026-10-14' };
const base = `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/friends`;

describe('FriendsService canonical account API', () => {
    let service: FriendsService;
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number; email: string } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let token: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let friends: unknown;
    let requests: unknown;

    beforeEach(() => {
        version = signal(1);
        user = signal({ id: 1, email: 'private@example.test' });
        signedIn = signal(true);
        token = vi.fn(async () => 'own-bearer');
        friends = { friends: [] };
        requests = { incoming: [], outgoing: [] };
        fetchMock = vi.fn(async (url, init) => {
            if (init?.method) return new Response(null, { status: 204 });
            return Response.json(String(url).endsWith('/requests') ? requests : friends);
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: {
            user, isSignedIn: signedIn, get accountVersion() { return version(); }, getValidAccessToken: token,
        } }] });
        service = TestBed.inject(FriendsService);
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    function switchAccount(id: number | null) {
        version.update(value => value + 1);
        user.set(id === null ? null : { id, email: 'other@example.test' });
        signedIn.set(id !== null);
    }

    it.each([
        ['send', '/requests', 'POST', '{"toUserId":2}'],
        ['accept', '/requests/2/accept', 'POST', undefined],
        ['decline', '/requests/2/decline', 'POST', undefined],
        ['remove', '/2', 'DELETE', undefined],
    ] as const)('uses a real empty 204 for %s and reloads both canonical lists', async (action, path, method, body) => {
        const response = new Response(null, { status: 204 });
        const json = vi.spyOn(response, 'json');
        fetchMock.mockResolvedValueOnce(response);
        expect((await service[action](2)).code).toBe('success');
        expect(json).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenNthCalledWith(1, base + path, {
            method, headers: { Authorization: 'Bearer own-bearer', ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body } : {}),
        });
        expect(fetchMock).toHaveBeenNthCalledWith(2, base, { headers: { Authorization: 'Bearer own-bearer' } });
        expect(fetchMock).toHaveBeenNthCalledWith(3, base + '/requests', { headers: { Authorization: 'Bearer own-bearer' } });
        expect(service.friends()).toEqual([]);
        expect(service.unknown()).toBe(false);
        expect(service.consumeOutcome()?.key).toBe('story.friends.outcome.success');
        expect(service.consumeOutcome()).toBeNull();
    });

    it('parses canonical player cards and refreshes a reverse request into mutual friendship', async () => {
        requests = { incoming: [request], outgoing: [] };
        await service.refresh();
        expect(service.incoming()).toEqual([request]);
        friends = { friends: [friend] };
        requests = { incoming: [], outgoing: [] };
        await service.send(2);
        expect(service.friends()).toEqual([friend]);
        expect(service.incoming()).toEqual([]);
        expect(service.outgoing()).toEqual([]);
    });

    it.each(['friends', 'requests'])('rejects schema-invalid %s without calling it an empty list', async kind => {
        if (kind === 'friends') friends = { friends: [{ ...friend, userId: '2' }] };
        else requests = { incoming: [{ ...request, from: { ...card(2), rankTier: 0 } }], outgoing: [] };
        await service.refresh();
        expect(service.failure()?.code).toBe('invalid-response');
        expect(service.friends()).toBeNull();
        expect(service.unknown()).toBe(true);
    });

    it('retains verified lists on transport failure and recovers to a successful empty list', async () => {
        friends = { friends: [friend] };
        await service.refresh();
        fetchMock.mockRejectedValueOnce(new TypeError('offline'));
        await service.refresh();
        expect(service.offline()).toBe(true);
        expect(service.friends()).toEqual([friend]);
        friends = { friends: [] };
        await service.refresh();
        expect(service.failure()).toBeNull();
        expect(service.friends()).toEqual([]);
    });

    it('treats a failed valid-token refresh as offline while the account survives', async () => {
        token.mockResolvedValue(null);
        await service.refresh();
        expect(service.offline()).toBe(true);
        expect(service.unknown()).toBe(true);
        expect((await service.send(2)).code).toBe('offline');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each(['send', 'accept', 'remove'] as const)('coalesces concurrent duplicate %s while allowing another target', async action => {
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const first = service[action](2);
        const second = service[action](2);
        expect(first).toBe(second);
        await service[action](3);
        expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(2);
        pending.resolve(new Response(null, { status: 204 }));
        await first;
        expect(service.busy()).toEqual([]);
    });

    it('coalesces send and accept for the same known player', async () => {
        requests = { incoming: [request], outgoing: [] };
        await service.refresh();
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const send = service.send(2);
        expect(service.accept(7)).toBe(send);
        pending.resolve(new Response(null, { status: 204 }));
        await send;
    });

    it.each(['resolve', 'reject'] as const)('ignores a held old-account list %s and its finally', async finish => {
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const old = service.refresh();
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        switchAccount(3);
        expect(service.friends()).toBeNull();
        const newer = held<Response>();
        fetchMock.mockReturnValueOnce(newer.promise);
        const current = service.refresh();
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
        if (finish === 'resolve') pending.resolve(Response.json({ friends: [friend] }));
        else pending.reject(new TypeError('offline'));
        await old;
        expect(service.loading()).toBe(true);
        expect(service.failure()).toBeNull();
        newer.resolve(Response.json({ friends: [] }));
        await current;
        expect(service.loading()).toBe(false);
    });

    it.each(['success', 'refusal', 'transport'] as const)('ignores old action %s and cannot release a newer busy lock', async finish => {
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const old = service.send(2);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        switchAccount(3);
        const newer = held<Response>();
        fetchMock.mockReturnValueOnce(newer.promise);
        const current = service.send(2);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        if (finish === 'transport') pending.reject(new TypeError('offline'));
        else pending.resolve(finish === 'success' ? new Response(null, { status: 204 }) : Response.json({ message: 'player-gone' }, { status: 404 }));
        expect((await old).code).toBe('stale');
        expect(service.send(2)).toBe(current);
        expect(service.busy()).toEqual(['player:2']);
        expect(service.outcome()).toBeNull();
        newer.resolve(new Response(null, { status: 204 }));
        await current;
        expect(service.busy()).toEqual([]);
    });

    it('clears private cache immediately on signout and ignores late replies', async () => {
        friends = { friends: [friend] };
        await service.refresh();
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const action = service.remove(2);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
        switchAccount(null);
        expect(service.friends()).toBeNull();
        expect(service.outcome()).toBeNull();
        expect(service.busy()).toEqual([]);
        pending.resolve(new Response(null, { status: 204 }));
        expect((await action).code).toBe('stale');
        expect((await service.send(2)).code).toBe('signed-out');
    });

    it('invalidates an accepted new session even for the same principal', async () => {
        friends = { friends: [friend] };
        await service.refresh();
        version.update(value => value + 1);
        expect(service.friends()).toBeNull();
        expect(service.unknown()).toBe(true);
    });

    it('captures ownership before awaiting a token and never sends it for another account', async () => {
        const pending = held<string | null>();
        token.mockReturnValueOnce(pending.promise);
        const action = service.send(2);
        switchAccount(3);
        pending.resolve('old-bearer');
        expect((await action).code).toBe('stale');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('ordinary same-account token refresh preserves a current mutation', async () => {
        const pending = held<Response>();
        fetchMock.mockReturnValueOnce(pending.promise);
        const action = service.send(2);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        user.set({ id: 1, email: 'private@example.test' });
        token.mockResolvedValue('refreshed-bearer');
        pending.resolve(new Response(null, { status: 204 }));
        expect((await action).code).toBe('success');
        expect(fetchMock).toHaveBeenNthCalledWith(2, base, { headers: { Authorization: 'Bearer refreshed-bearer' } });
    });

    const statuses: Record<FriendErrorCode, number> = {
        'player-gone': 404, 'self-request': 400, 'already-friends': 409, 'request-pending': 409,
        'request-gone': 404, 'not-request-recipient': 403, 'friend-limit': 409,
        'pending-outgoing-limit': 409, 'not-friends': 404, 'rate-limited': 429,
    };
    it.each(FRIEND_ERROR_CODES)('maps canonical refusal %s', async code => {
        fetchMock.mockResolvedValueOnce(Response.json({ message: code }, { status: statuses[code] }));
        expect((await service.send(2)).code).toBe(code);
        expect(service.consumeOutcome()?.code).toBe(code);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each(['2', 'Wed, 14 Oct 2026 00:00:02 GMT'])('honors Retry-After %s and allows recovery', async header => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-14T00:00:00Z'));
        fetchMock.mockResolvedValueOnce(Response.json({ code: 'rate-limited' }, { status: 429, headers: { 'Retry-After': header } }));
        expect((await service.send(2)).code).toBe('rate-limited');
        expect(service.retryAt()).toBe(Date.now() + 2000);
        expect((await service.remove(3)).code).toBe('rate-limited');
        await service.refresh();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(2000);
        expect((await service.send(2)).code).toBe('success');
    });
});
