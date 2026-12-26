import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { CAFE_WEEKLY_ERRORS } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { writeRestorePending, writeSaveOwner } from '../../../core/services/sync/save-owner';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import type { RestaurantWeekly } from '../../../shared/types/records/restaurant';
import { StoryStateService } from '../../story/services/story-state.service';
import { emptyRestaurantRecord, restaurantRecordOf, weeklyServiceKey } from '../lib/economy/restaurant-records';
import { NO_ASSISTS, initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
import { weeklyShiftSetup } from '../lib/kitchen/weekly-shift';
import { weeklyShiftFor } from '../config/weekly-shift.config';
import { CafeWeeklyService } from './cafe-weekly.service';
import { RestaurantRecordsService } from './restaurant-records.service';

/**
 * Sending the Weekly Shift's best and reading its friends board (doc 45
 * §20.4), over the REAL `RestaurantRecordsService`, `HttpClient` and save
 * owner, with a save played by hand.
 */

const WEEK = '2026-W52';
const [ASH, MISTY] = [7, 8];
const SEND = '/pmd/cafe/weekly/results';
const BOARD = '/pmd/cafe/weekly/board';

function setup(options: { online?: boolean; account?: number | null; weekly?: Partial<RestaurantWeekly> } = {}) {
    const account = options.account === undefined ? ASH : options.account;
    if (account !== null) writeSaveOwner(account);
    const user = signal<{ id: number } | null>(account === null ? null : { id: account });
    const week = signal(WEEK);
    const health = vi.fn();
    let town: Record<string, unknown> = {};
    const keep = (weekly: Partial<RestaurantWeekly>) => {
        town = { restaurant: { ...emptyRestaurantRecord(), weekly: { week: WEEK, takings: 640, served: 12, paid: true, ...weekly } } };
    };
    if (options.weekly) keep(options.weekly);
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: ConnectionHealthService, useValue: { record: health } },
            { provide: ONLINE_FEATURES, useValue: options.online ?? true },
            { provide: PmdAuthService, useValue: { isSignedIn: () => user() !== null, user, renewSession: async () => false } },
            { provide: ServerClock, useValue: { now: () => new Date('2026-12-23T17:00:00Z'), gameWeek: () => week() } },
            { provide: ItemGrantService, useValue: { grant: async () => 'bag' } },
            { provide: StoryStateService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            {
                provide: SaveService,
                useValue: {
                    getTownRecords: async () => town,
                    creditOwedPoke: async () => 0,
                    dropOwedPokeReceipts: async () => undefined,
                    mutateTownRecords: async <T>(fn: (current: Record<string, unknown>) => { patch: Record<string, unknown>; result: T }) => {
                        const { patch, result } = fn(town);
                        town = { ...town, ...patch };
                        return result;
                    },
                },
            },
        ],
    });
    const records = TestBed.inject(RestaurantRecordsService);
    return {
        cafe: TestBed.inject(CafeWeeklyService),
        http: TestBed.inject(HttpTestingController),
        health,
        user,
        week,
        keep,
        weekly: () => restaurantRecordOf(town['restaurant']).weekly,
        /** Finish the week's shift with these takings. */
        finish: (takings: number, served: number) => {
            const s = initKitchen(weeklyShiftSetup(weeklyShiftFor(WEEK)!, { peer: 'me', species: 'Pikachu' }, NO_ASSISTS));
            const state: KitchenState = { ...s, phase: 'ended', score: { ...s.score, takings, served, stars: 1 } };
            return records.settle(state, weeklyServiceKey(WEEK), { week: WEEK, devTouched: false });
        },
    };
}

/** The one request to `path` in flight, once the lazy chunk has sent it. */
async function next(http: HttpTestingController, path: string): Promise<TestRequest> {
    let found: TestRequest[] = [];
    await vi.waitFor(() => {
        found = http.match(req => req.url.endsWith(path));
        expect(found).toHaveLength(1);
    });
    return found[0];
}

const stored = (takings: number, served: number) => ({ weekKey: WEEK, takings, served });
const down = { status: 503, statusText: 'Unavailable' };

afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
});

describe('CafeWeeklyService: sending the best', () => {
    it('sends a finished shift’s best, its week, takings and dishes only, and once', async () => {
        const { cafe, http, finish, weekly } = setup();
        await finish(640, 12);
        expect(cafe.standing()).toBe('waiting');
        const sending = cafe.sendBest();
        const request = await next(http, SEND);
        expect(request.request.method).toBe('POST');
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toEqual({ weekKey: WEEK, takings: 640, served: 12 });
        request.flush(stored(640, 12), { status: 201, statusText: 'Created' });
        await sending;
        expect(weekly()).toMatchObject({ account: ASH, board: 'sent' });
        expect(cafe.standing()).toBe('sent');

        await cafe.sendBest();
        // A worse try changes nothing the server holds.
        await finish(300, 5);
        await cafe.sendBest();
        http.expectNone(req => req.url.endsWith(SEND));
    });

    it('sends nothing for a guest, or in a build with no server', async () => {
        const guest = setup({ account: null });
        await guest.finish(640, 12);
        await guest.cafe.sendBest();
        expect(guest.cafe.standing()).toBe('guest');
        TestBed.resetTestingModule();

        const offline = setup({ online: false, weekly: {} });
        await offline.cafe.sendBest();
        expect(offline.cafe.standing()).toBeNull();
    });

    it('keeps a best with no answer, and sends it again the next time', async () => {
        const { cafe, http, weekly } = setup({ weekly: {} });
        for (const status of [503, 429, 404]) {
            const sending = cafe.sendBest();
            (await next(http, SEND)).flush({}, { status, statusText: 'No' });
            await sending;
            expect(weekly()!.board).toBeUndefined();
        }
        const again = cafe.sendBest();
        // Two asks at once are one request.
        expect(cafe.sendBest()).toBe(again);
        (await next(http, SEND)).flush(stored(640, 12));
        await again;
        expect(weekly()!.board).toBe('sent');
    });

    it('reports a timeout to the connection health, and keeps the best', async () => {
        const { cafe, http, health, weekly } = setup({ weekly: {} });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const sending = cafe.sendBest();
        await next(http, SEND);
        await vi.advanceTimersByTimeAsync(BALANCE.cafeWeeklyTimeoutMs);
        await sending;
        expect(health).toHaveBeenCalledWith('timeout', expect.any(Number));
        expect(weekly()!.board).toBeUndefined();
    });

    it('drops a best whose week the server has closed', async () => {
        const { cafe, http, weekly } = setup({ weekly: {} });
        const sending = cafe.sendBest();
        (await next(http, SEND)).flush({ message: CAFE_WEEKLY_ERRORS.weekClosed }, { status: 409, statusText: 'Conflict' });
        await sending;
        expect(weekly()!.board).toBe('closed');
        expect(cafe.standing()).toBe('closed');
        await cafe.sendBest();
    });

    it('sends nothing once the week has turned here', async () => {
        const { cafe, week } = setup({ weekly: {} });
        week.set('2026-W53');
        await cafe.sendBest();
    });

    it('sends a better try settled while the last one was on its way', async () => {
        const { cafe, http, finish, weekly } = setup();
        await finish(640, 12);
        const sending = cafe.sendBest();
        const first = await next(http, SEND);
        await finish(700, 13);
        first.flush(stored(640, 12));
        const second = await next(http, SEND);
        expect(second.request.body).toEqual({ weekKey: WEEK, takings: 700, served: 13 });
        second.flush(stored(700, 13));
        await sending;
        expect(weekly()).toMatchObject({ takings: 700, board: 'sent' });
    });
});

describe('CafeWeeklyService: whose best it is', () => {
    it('does not send the last account’s best for a new sign-in, before or after the save becomes theirs', async () => {
        const { cafe, user, weekly } = setup({ weekly: { account: ASH } });
        user.set({ id: MISTY });
        await cafe.sendBest();
        // The save is carried over to them, best and all.
        writeSaveOwner(MISTY);
        await cafe.sendBest();
        expect(weekly()).toMatchObject({ account: ASH, takings: 640 });
        expect(weekly()!.board).toBeUndefined();
    });

    it('sends nothing while the save is a guest’s, or is still being restored', async () => {
        const { cafe, user } = setup({ account: null, weekly: {} });
        user.set({ id: ASH });
        await cafe.sendBest();
        writeRestorePending(ASH, ASH);
        await cafe.sendBest();
    });

    it('writes no answer onto a save that changed hands during the send', async () => {
        const { cafe, http, user, keep, weekly } = setup({ weekly: {} });
        const sending = cafe.sendBest();
        const request = await next(http, SEND);
        writeSaveOwner(MISTY);
        user.set({ id: MISTY });
        keep({});
        request.flush(stored(640, 12));
        await sending;
        expect(weekly()!.board).toBeUndefined();
    });
});

describe('CafeWeeklyService: the friends board', () => {
    const ROW = { rank: 1, userId: ASH, you: true, alias: 'Ash', aliasAvatar: 'Pikachu', takings: 640, served: 12 };

    it('reads the week asked for', async () => {
        const { cafe, http } = setup();
        const reading = cafe.board(WEEK);
        const request = await next(http, BOARD);
        expect(request.request.params.get('key')).toBe(WEEK);
        request.flush({ key: WEEK, rows: [ROW] });
        expect(await reading).toEqual({ kind: 'board', board: { key: WEEK, rows: [ROW] } });
    });

    it('asks nothing for a guest, and tells an ended session from no answer', async () => {
        const guest = setup({ account: null });
        expect(await guest.cafe.board(WEEK)).toEqual({ kind: 'signed-out' });
        TestBed.resetTestingModule();

        const { cafe, http } = setup();
        const ended = cafe.board(WEEK);
        (await next(http, BOARD)).flush({}, { status: 401, statusText: 'Unauthorized' });
        expect(await ended).toEqual({ kind: 'signed-out' });
        const unreachable = cafe.board(WEEK);
        (await next(http, BOARD)).flush({}, down);
        expect(await unreachable).toEqual({ kind: 'unavailable' });
    });
});
