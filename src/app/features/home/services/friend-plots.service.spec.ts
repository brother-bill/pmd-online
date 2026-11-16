import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import type { FriendPlot } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { FriendPlotsService } from './friend-plots.service';
import { PlotLoansService } from './plot-loans.service';

const base = `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd`;
const card = (userId: number) => ({
    userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2,
});
const plot = (slot: number, owner: number | null = null) => ({
    slot, owner: owner === null ? null : card(owner), mayDecorate: false, placed: [], version: 0, updatedAt: '2026-10-16T00:00:00Z',
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('FriendPlotsService (doc 22 §6.4)', () => {
    let service: FriendPlotsService;
    let version: ReturnType<typeof signal<number>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let money: number;
    let credits: string[];
    let creditAnswer: 'credited' | 'already' | null;
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let mine: unknown;
    let markDirty: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        version = signal(1);
        user = signal({ id: 1 });
        signedIn = signal(true);
        money = 1000;
        credits = [];
        creditAnswer = 'credited';
        mine = { deeds: [], refunds: [] };
        markDirty = vi.fn();
        fetchMock = vi.fn<typeof fetch>(async (url, init) => {
            if (init?.method) return new Response(null, { status: 204 });
            if (String(url).endsWith('/plots/mine')) return Response.json(mine);
            return Response.json({ plots: [plot(2), plot(0, 5), plot(1)], viewer: { isFriend: true, canBuy: true, ownedSlot: null } });
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); },
                    renewSession: async () => false,
                } },
                { provide: SaveService, useValue: {
                    getProfile: async () => ({ money }),
                    mutateProfile: async (mutate: (current: { money: number }) => { patch: { money?: number } }) => {
                        const { patch } = mutate({ money });
                        if (patch.money !== undefined) money = patch.money;
                    },
                    creditPlotRefund: async (id: number, amount: number) => {
                        credits.push(`credit:${id}:${amount}`);
                        if (creditAnswer === 'credited') money += amount;
                        return creditAnswer;
                    },
                } },
                { provide: SyncService, useValue: { markDirty } },
            ],
        });
        service = TestBed.inject(FriendPlotsService);
    });
    afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });

    const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method);

    describe('reading a host\'s slots', () => {
        it('reads a visited home with the cookie session and hands the slots back in slot order', async () => {
            const read = await service.plots(328);
            expect(fetchMock).toHaveBeenCalledWith(`${base}/homes/328/plots`, { credentials: 'include' });
            expect(read.ok && read.plots.map(row => row.slot)).toEqual([0, 1, 2]);
            expect(read.ok && read.plots[0].owner?.userId).toBe(5);
        });

        it('a guest still reads a visited home (the route is public); their own needs an account', async () => {
            signedIn.set(false);
            user.set(null);
            version.update(value => value + 1);
            expect((await service.plots(328)).ok).toBe(true);
            expect(fetchMock).toHaveBeenLastCalledWith(`${base}/homes/328/plots`, { credentials: 'include' });
            const own = await service.plots('mine');
            expect(own.ok ? null : own.outcome.code).toBe('signed-out');
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('names the server\'s refusal, and refuses a malformed body', async () => {
            fetchMock.mockResolvedValueOnce(Response.json({ message: 'home-gone', statusCode: 404 }, { status: 404 }));
            const gone = await service.plots('mine');
            expect(gone.ok ? null : gone.outcome.key).toBe('story.home.plots.outcome.home-gone');
            fetchMock.mockResolvedValueOnce(Response.json({ plots: [plot(0)], viewer: { isFriend: true, canBuy: true, ownedSlot: null } }));
            const short = await service.plots(328);
            expect(short.ok ? null : short.outcome.code).toBe('invalid-response');
            fetchMock.mockRejectedValueOnce(new TypeError('offline'));
            const offline = await service.plots(328);
            expect(offline.ok ? null : offline.outcome.code).toBe('offline');
        });
    });

    describe('buying a deed', () => {
        it('checks local Poké first and sends nothing it cannot pay for', async () => {
            money = FRIEND_PLOT_CONFIG.deedPrice - 1;
            expect((await service.buy(328, 1)).code).toBe('not-enough-poke');
            expect(fetchMock).not.toHaveBeenCalled();
            expect(money).toBe(FRIEND_PLOT_CONFIG.deedPrice - 1);
        });

        it('POSTs with an Idempotency-Key, and debits the price only on 2xx', async () => {
            expect((await service.buy(328, 1)).code).toBe('success');
            const [[url, init]] = writes();
            expect(url).toBe(`${base}/homes/328/plots/1/deed`);
            expect(init?.method).toBe('POST');
            const headers = init?.headers as Record<string, string>;
            expect(init?.credentials).toBe('include');
            expect(new Headers(headers).has('Authorization')).toBe(false);
            expect(headers['Idempotency-Key']).toMatch(UUID);
            expect(money).toBe(1000 - FRIEND_PLOT_CONFIG.deedPrice);
            expect(markDirty).toHaveBeenCalled();
            // The deed list is re-read, so My deeds shows the new one.
            expect(fetchMock).toHaveBeenLastCalledWith(`${base}/plots/mine`, { credentials: 'include' });
        });

        it.each([
            [409, 'slot-taken'],
            [403, 'not-friends'],
            [409, 'deed-limit'],
        ] as const)('a %s %s costs nothing', async (status, code) => {
            fetchMock.mockResolvedValueOnce(Response.json({ message: code }, { status }));
            const result = await service.buy(328, 1);
            expect(result.code).toBe(code);
            expect(money).toBe(1000);
        });

        it('a lost request costs nothing', async () => {
            fetchMock.mockRejectedValueOnce(new TypeError('offline'));
            expect((await service.buy(328, 1)).code).toBe('offline');
            expect(money).toBe(1000);
        });

        it('an account switched mid-request is stale and debits no save', async () => {
            let answer!: (response: Response) => void;
            fetchMock.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
            const pending = service.buy(328, 1);
            await vi.waitFor(() => expect(writes()).toHaveLength(1));
            version.update(value => value + 1);
            user.set({ id: 2 });
            answer(new Response(null, { status: 204 }));
            expect((await pending).code).toBe('stale');
            expect(money).toBe(1000);
        });

        it('coalesces a double press on the same slot into one purchase', async () => {
            const first = service.buy(328, 1);
            const second = service.buy(328, 1);
            await Promise.all([first, second]);
            expect(writes()).toHaveLength(1);
            expect(money).toBe(1000 - FRIEND_PLOT_CONFIG.deedPrice);
        });
    });

    describe('the other verbs', () => {
        it.each([
            ['giveUp', () => [328, 2], `/homes/328/plots/2/deed`, 'DELETE', undefined],
            ['packUp', () => [328, 2, 7], `/homes/328/plots/2/layout`, 'PUT', '{"placed":[],"baseVersion":7}'],
            ['setPermission', () => [0, true], `/homes/mine/plots/0/permission`, 'PUT', '{"mayDecorate":true}'],
            ['evict', () => [1], `/homes/mine/plots/1`, 'DELETE', undefined],
        ] as const)('%s uses its route', async (verb, args, path, method, body) => {
            const call = service[verb] as (...values: unknown[]) => Promise<{ code: string }>;
            expect((await call.apply(service, [...args()])).code).toBe('success');
            const [[url, init]] = writes();
            expect(url).toBe(base + path);
            expect(init?.method).toBe(method);
            expect(init?.body).toBe(body);
            // Nothing but a purchase ever touches the balance.
            expect(money).toBe(1000);
        });

        it('honours a 429 until Retry-After passes', async () => {
            fetchMock.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }));
            expect((await service.evict(0)).code).toBe('rate-limited');
            expect((await service.evict(0)).code).toBe('rate-limited');
            expect(writes()).toHaveLength(1);
        });

        it('a signed-out player is told so without a request', async () => {
            signedIn.set(false);
            user.set(null);
            version.update(value => value + 1);
            expect((await service.giveUp(328, 0)).code).toBe('signed-out');
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('My deeds and refunds', () => {
        const refund = (id: number) => ({ id, host: card(328), amount: FRIEND_PLOT_CONFIG.deedPrice, reason: 'evicted' as const });

        it('lists deeds; null is unknown, [] is verified', async () => {
            expect(service.deeds()).toBeNull();
            await service.refreshDeeds();
            expect(service.deeds()).toEqual([]);
            mine = { deeds: [{ host: card(328), slot: 2, mayDecorate: true, placed: [], version: 3 }], refunds: [] };
            await service.refreshDeeds();
            expect(service.deeds()?.map(deed => deed.slot)).toEqual([2]);
            fetchMock.mockRejectedValueOnce(new TypeError('offline'));
            await service.refreshDeeds();
            expect(service.deedsFailure()?.code).toBe('offline');
            expect(service.deeds()?.map(deed => deed.slot)).toEqual([2]);
        });

        it('credits each refund before acking it', async () => {
            const order: string[] = [];
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) {
                    order.push(`ack:${String(url).split('/').at(-2)}`);
                    return new Response(null, { status: 204 });
                }
                return Response.json({ deeds: [], refunds: [refund(4), refund(6)] });
            });
            const save = TestBed.inject(SaveService) as unknown as { creditPlotRefund: (...args: unknown[]) => Promise<unknown> };
            const credit = save.creditPlotRefund;
            save.creditPlotRefund = async (...args) => {
                order.push(`credit:${args[0]}`);
                return credit(...args);
            };
            await service.refreshDeeds();
            expect(order).toEqual(['credit:4', 'ack:4', 'credit:6', 'ack:6']);
            expect(money).toBe(1000 + 2 * FRIEND_PLOT_CONFIG.deedPrice);
            expect(writes().map(([url]) => url)).toEqual([`${base}/plots/refunds/4/ack`, `${base}/plots/refunds/6/ack`]);
        });

        it('a refund this save already credited is acked, not paid again', async () => {
            mine = { deeds: [], refunds: [refund(4)] };
            creditAnswer = 'already';
            await service.refreshDeeds();
            expect(money).toBe(1000);
            expect(writes().map(([url]) => url)).toEqual([`${base}/plots/refunds/4/ack`]);
        });

        it('a refund the save could not take is left un-acked for the next pass', async () => {
            mine = { deeds: [], refunds: [refund(4)] };
            creditAnswer = null;
            await service.refreshDeeds();
            expect(writes()).toEqual([]);
        });
    });

    describe('saving my plot\'s layout (the decorate flow)', () => {
        const piece = (furnitureId: string, x: number) => ({ instanceId: `${furnitureId}-${x}`, furnitureId, x, y: 1, rot: 0, layer: 'object' });
        const chair = piece('chair', 2);
        const lamp = piece('lamp', 4);
        /** Slot 1 of host 328, held by me (user 1), at `version`. */
        const mineAt = (version: number, placed: unknown[], mayDecorate = true) => ({
            plots: [plot(0), { ...plot(1, 1), version, placed, mayDecorate }, plot(2)],
            viewer: { isFriend: true, canBuy: false, ownedSlot: 1 },
        });
        const deedAt = (version: number, placed: unknown[]) => ({
            deeds: [{ host: card(328), slot: 1, mayDecorate: true, placed, version }], refunds: [],
        });
        const puts = () => writes().map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init?.body)) }));
        type Placed = FriendPlot['placed'];
        const addChair = (placed: Placed): Placed | null =>
            placed.some(item => item.instanceId === chair.instanceId) ? null : [...placed, chair];

        it('PUTs the change against the version it was read at; the new version is the deed list\'s', async () => {
            mine = deedAt(4, [chair]);
            const result = await service.saveLayout(328, 1, { placed: [], version: 3 }, addChair);
            expect(puts()).toEqual([{ url: `${base}/homes/328/plots/1/layout`, body: { placed: [chair], baseVersion: 3 } }]);
            expect(result).toMatchObject({ outcome: { code: 'success' }, plot: { version: 4, placed: [chair] }, reapplied: false });
        });

        it('on a 409, re-reads the slot and applies the SAME change on top of the newer copy', async () => {
            let put = 0;
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) {
                    return ++put === 1
                        ? Response.json({ message: 'version-conflict', statusCode: 409 }, { status: 409 })
                        : new Response(null, { status: 204 });
                }
                if (String(url).endsWith('/plots/mine')) return Response.json(deedAt(7, [lamp, chair]));
                return Response.json(mineAt(6, [lamp]));
            });
            const result = await service.saveLayout(328, 1, { placed: [], version: 3 }, addChair);
            expect(puts().map(write => write.body)).toEqual([
                { placed: [chair], baseVersion: 3 },
                { placed: [lamp, chair], baseVersion: 6 },
            ]);
            expect(fetchMock).toHaveBeenCalledWith(`${base}/homes/328/plots`, { credentials: 'include' });
            expect(result).toMatchObject({ outcome: { code: 'success' }, plot: { version: 7 }, reapplied: true, conflict: false });
        });

        it('a change that no longer fits the newer copy is not sent; the newer copy comes back to show', async () => {
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) return Response.json({ message: 'version-conflict' }, { status: 409 });
                return Response.json(mineAt(6, [chair]));
            });
            const result = await service.saveLayout(328, 1, { placed: [], version: 3 }, addChair);
            expect(puts()).toHaveLength(1);
            expect(result).toMatchObject({
                outcome: { code: 'version-conflict' }, plot: { version: 6, placed: [chair] }, reapplied: true, conflict: true,
            });
        });

        it('stops after two re-reads, says why, and never loops', async () => {
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) return Response.json({ message: 'version-conflict' }, { status: 409 });
                return Response.json(mineAt(6, []));
            });
            const result = await service.saveLayout(328, 1, { placed: [], version: 3 }, addChair);
            expect(puts()).toHaveLength(3);
            expect(result).toMatchObject({ outcome: { code: 'version-conflict' }, conflict: true });
        });

        it('a slot that is no longer mine on the re-read is refused, not overwritten', async () => {
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) return Response.json({ message: 'version-conflict' }, { status: 409 });
                return Response.json({ ...mineAt(6, []), plots: [plot(0), { ...plot(1, 9), version: 6 }, plot(2)] });
            });
            const result = await service.saveLayout(328, 1, { placed: [], version: 3 }, addChair);
            expect(puts()).toHaveLength(1);
            expect(result.outcome.code).toBe('not-plot-owner');
        });

        it('pack up is empty whatever the server held, so its 409 is re-sent empty', async () => {
            let put = 0;
            fetchMock.mockImplementation(async (url, init) => {
                if (init?.method) {
                    return ++put === 1
                        ? Response.json({ message: 'version-conflict' }, { status: 409 })
                        : new Response(null, { status: 204 });
                }
                if (String(url).endsWith('/plots/mine')) return Response.json(deedAt(9, []));
                return Response.json(mineAt(8, [chair, lamp], false));
            });
            expect((await service.packUp(328, 1, 3)).code).toBe('success');
            expect(puts().map(write => write.body)).toEqual([{ placed: [], baseVersion: 3 }, { placed: [], baseVersion: 8 }]);
        });

        it('the deed list it re-reads is the loan: pieces on deeds are recorded for offline', async () => {
            mine = deedAt(4, [chair, chair]);
            await service.saveLayout(328, 1, { placed: [], version: 3 }, () => [chair]);
            expect(TestBed.inject(PlotLoansService).loaned()).toEqual(new Map([['chair', 2]]));
        });
    });
});
