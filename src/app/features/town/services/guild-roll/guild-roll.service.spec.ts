import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    FoundGuildRequestSchema,
    GuildDeclineRequestSchema,
    GuildNightComingRequestSchema,
    PlayerReportRequestSchema,
    RenameGuildRequestSchema,
    SetGuildNightRequestSchema,
    UpdateGuildSettingsRequestSchema,
    type GuildCard,
    type GuildSummary,
    type MyGuildResponse,
} from '@singularity/pmd-contracts';
import { answerPmdRequest, failPmdRequestOffline, sentPmdApi } from '../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GuildRollService } from './guild-roll.service';

/**
 * The Guild Roll's calls (doc 87 §6): the REAL route definitions against
 * Angular's testing backend, so what is sent is the contract's path, query
 * and body, on the cookie session.
 */

const SUMMARY: GuildSummary = {
    id: 7,
    name: 'Lamp Bearers',
    tag: 'LAMP',
    emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
    memberCount: 2,
    openToNewPlayers: true,
    foundedAt: '2026-12-01T00:00:00.000Z',
};

function card(user: number, alias: string) {
    return { userId: user, teamName: `${alias}'s team`, alias, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 3 };
}

const CARD: GuildCard = {
    ...SUMMARY,
    members: [
        { player: card(11, 'Ada'), role: 'leader', joinedAt: '2026-12-01T00:00:00.000Z' },
        { player: card(12, 'Bo'), role: 'member', joinedAt: '2026-12-02T00:00:00.000Z' },
    ],
    stats: { membersByBadge: [], confirmedRescues: 3, raidClaims: 1 },
};

const MINE: MyGuildResponse = {
    membership: { guild: CARD, role: 'member', joinedAt: '2026-12-02T00:00:00.000Z', renameAvailableAt: null, applications: [] },
    invites: [],
    applications: [],
    rejoinAvailableAt: null,
};

const NONE: MyGuildResponse = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };

describe('GuildRollService (doc 87 §6)', () => {
    let http: HttpTestingController;
    let service: GuildRollService;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let version: ReturnType<typeof signal<number>>;

    beforeEach(() => {
        signedIn = signal(true);
        user = signal({ id: 12 });
        version = signal(1);
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); }, renewSession: async () => false,
                } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(GuildRollService);
    });
    afterEach(() => http.verify());

    it('reads the caller\'s standing on the cookie session and keeps their guild for their card', async () => {
        expect(service.myGuild()).toBeNull();
        const read = service.loadMine();
        const sent = answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await expect(read).resolves.toEqual({ ok: true, data: MINE });
        expect(sent.request.withCredentials).toBe(true);
        expect(service.myGuild()?.name).toBe('Lamp Bearers');
    });

    it('keeps this week\'s lamps and the pennants api-time sends with them (doc 102 §4 idea 2)', async () => {
        const pennants = [{ boss: 'Rayquaza', dexNo: 384, weekKey: '2026-W41' }];
        const lamps = { weekKey: '2026-W53', size: 3, mayLight: false, lit: [{ deed: 'board', userId: 11 }, { deed: 'raid' }] };
        const body = { ...MINE, membership: { ...MINE.membership, guild: { ...CARD, pennants }, lamps } };
        const read = service.loadMine();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body });
        await expect(read).resolves.toEqual({ ok: true, data: body });

        const shown = service.loadGuild(7);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/7'), { body: { ...CARD, pennants } });
        await expect(shown).resolves.toEqual({ ok: true, data: { ...CARD, pennants } });
    });

    it('keeps when each member was last online, and reads an api-time that does not say', async () => {
        const [ada, bo] = CARD.members;
        const guild = { ...CARD, members: [{ ...ada, lastOnlineAt: '2026-12-24T09:00:00.000Z' }, bo] };
        const body = { ...MINE, membership: { ...MINE.membership, guild } };
        const read = service.loadMine();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body });
        await expect(read).resolves.toEqual({ ok: true, data: body });
    });

    it('keeps whether others see the caller\'s Guild on them, and changes it (doc 102 §4 idea 5)', async () => {
        const write = service.setMarkShown(false);
        const sent = answerPmdRequest(await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/mark'), { status: 204 });
        expect(sent.request.body).toEqual({ shown: false });
        const body = { ...MINE, membership: { ...MINE.membership, markShown: false } };
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body });
        await expect(write).resolves.toBe('ok');
        expect(service.mine()?.membership?.markShown).toBe(false);
    });

    it('reads a page of the roll with the page size and the cursor', async () => {
        const first = service.loadRoll(null);
        answerPmdRequest(await sentPmdApi(http, 'GET', `/api/pmd/guilds?limit=${BALANCE.guildRoll.pageSize}`), {
            body: { items: [SUMMARY], nextCursor: 'c2', hasMore: true },
        });
        await expect(first).resolves.toMatchObject({ ok: true, data: { items: [SUMMARY], hasMore: true } });

        const second = service.loadRoll('c2');
        const sent = await sentPmdApi(http, 'GET', `/api/pmd/guilds?cursor=c2&limit=${BALANCE.guildRoll.pageSize}`);
        answerPmdRequest(sent, { body: { items: [], nextCursor: null, hasMore: false } });
        await expect(second).resolves.toMatchObject({ ok: true, data: { items: [] } });
    });

    it('reads a guild\'s card, and a gone guild is guild-gone', async () => {
        const read = service.loadGuild(7);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/7'), { body: CARD });
        await expect(read).resolves.toEqual({ ok: true, data: CARD });

        // Whether anyone joins without asking is kept when api-time sends it, and absent when it does not (above).
        const open = service.loadGuild(7);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/7'), { body: { ...CARD, joinWithoutAsking: true } });
        await expect(open).resolves.toEqual({ ok: true, data: { ...CARD, joinWithoutAsking: true } });

        const gone = service.loadGuild(8);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/8'), { status: 404, body: { message: 'guild-gone' } });
        await expect(gone).resolves.toEqual({ ok: false, outcome: 'guild-gone' });
    });

    it('renames the caller\'s guild and reads their standing again; a rename inside the week is its own refusal', async () => {
        const renamed = service.rename('Lamp Lighters');
        const sent = answerPmdRequest(await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/name'), { body: CARD });
        expect(RenameGuildRequestSchema.parse(sent.request.body)).toEqual({ name: 'Lamp Lighters' });
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await expect(renamed).resolves.toBe('ok');

        const again = service.rename('Lamp Keepers');
        answerPmdRequest(await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/name'), { status: 409, body: { message: 'rename-cooldown' } });
        await expect(again).resolves.toBe('rename-cooldown');
    });

    it('sends only the settings that change, and an api-time without the route is unavailable', async () => {
        const saved = service.updateSettings({ openToNewPlayers: false });
        const sent = answerPmdRequest(await sentPmdApi(http, 'PATCH', '/api/pmd/guilds/mine/settings'), { body: CARD });
        expect(sent.request.body).toEqual({ openToNewPlayers: false });
        expect(UpdateGuildSettingsRequestSchema.parse(sent.request.body)).toEqual({ openToNewPlayers: false });
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await expect(saved).resolves.toBe('ok');

        const joins = service.updateSettings({ joinWithoutAsking: true });
        const alone = answerPmdRequest(await sentPmdApi(http, 'PATCH', '/api/pmd/guilds/mine/settings'), { body: CARD });
        expect(alone.request.body).toEqual({ joinWithoutAsking: true });
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await expect(joins).resolves.toBe('ok');

        const old = service.updateSettings({ tag: 'LITE' });
        answerPmdRequest(await sentPmdApi(http, 'PATCH', '/api/pmd/guilds/mine/settings'), { status: 404, body: { message: 'Cannot PATCH /pmd/guilds/mine/settings' } });
        await expect(old).resolves.toBe('unavailable');
    });

    it('reads the Guild\'s open homes, and an api-time without the route is unavailable', async () => {
        const home = { owner: card(12, 'Bo'), tier: 1, updatedAt: '2026-12-20T00:00:00.000Z', visibility: 'friends' };
        const read = service.loadHomes();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine/homes'), { body: { homes: [home] } });
        await expect(read).resolves.toEqual({ ok: true, data: { homes: [home] } });

        const missing = service.loadHomes();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine/homes'), { status: 404, body: { message: 'Cannot GET /pmd/guilds/mine/homes' } });
        await expect(missing).resolves.toEqual({ ok: false, outcome: 'unavailable' });
    });

    it('an answer this build cannot read is invalid-response, never a guess', async () => {
        const read = service.loadGuild(7);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/7'), { body: { id: 7 } });
        await expect(read).resolves.toEqual({ ok: false, outcome: 'invalid-response' });
    });

    it('a guest is answered signed-out, and nothing is asked', async () => {
        signedIn.set(false);
        await expect(service.loadMine()).resolves.toEqual({ ok: false, outcome: 'signed-out' });
        await expect(service.loadRoll(null)).resolves.toEqual({ ok: false, outcome: 'signed-out' });
        await expect(service.apply(7)).resolves.toBe('signed-out');
        await expect(service.report(CARD)).resolves.toBe('signed-out');
        http.expectNone(() => true);
    });

    it('founds a guild with the contract\'s body, then reads the standing again', async () => {
        const body = { name: 'Lamp Bearers', tag: 'LAMP', emblem: SUMMARY.emblem, openToNewPlayers: true };
        const found = service.found(body);
        const sent = answerPmdRequest(await sentPmdApi(http, 'POST', '/api/pmd/guilds'), { status: 201, body: CARD });
        expect(FoundGuildRequestSchema.parse(sent.request.body)).toEqual(body);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await expect(found).resolves.toBe('ok');
        expect(service.myGuild()?.id).toBe(7);
    });

    it.each<[string, () => Promise<unknown>, 'POST' | 'DELETE', string, unknown]>([
        ['apply', () => TestBed.inject(GuildRollService).apply(7), 'POST', '/api/pmd/guilds/7/applications', null],
        ['invite', () => TestBed.inject(GuildRollService).invite(21), 'POST', '/api/pmd/guilds/mine/invites', { userId: 21 }],
        ['accept', () => TestBed.inject(GuildRollService).accept(5), 'POST', '/api/pmd/guilds/requests/5/accept', null],
        ['leave', () => TestBed.inject(GuildRollService).leave(), 'POST', '/api/pmd/guilds/mine/leave', null],
        ['remove', () => TestBed.inject(GuildRollService).remove(12), 'DELETE', '/api/pmd/guilds/mine/members/12', null],
        ['promote', () => TestBed.inject(GuildRollService).promote(12), 'POST', '/api/pmd/guilds/mine/members/12/promote', null],
        ['demote', () => TestBed.inject(GuildRollService).demote(12), 'POST', '/api/pmd/guilds/mine/members/12/demote', null],
    ])('%s goes to its route, then the standing is read again', async (_name, run, method, url, body) => {
        const done = run();
        const sent = answerPmdRequest(await sentPmdApi(http, method, url), { status: 204 });
        if (body !== null) expect(sent.request.body).toEqual(body);
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: NONE });
        await expect(done).resolves.toBe('ok');
    });

    it('declines, for good when asked, with the contract\'s body', async () => {
        const done = service.decline(5, true);
        const sent = answerPmdRequest(await sentPmdApi(http, 'POST', '/api/pmd/guilds/requests/5/decline'), { status: 204 });
        expect(GuildDeclineRequestSchema.parse(sent.request.body)).toEqual({ dontAskAgain: true });
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: NONE });
        await expect(done).resolves.toBe('ok');
    });

    it.each<[string, { status: number; body?: unknown }, string]>([
        ['409 guild-full', { status: 409, body: { message: 'guild-full' } }, 'guild-full'],
        ['409 rejoin-wait', { status: 409, body: { message: 'rejoin-wait' } }, 'rejoin-wait'],
        ['403 online_banned', { status: 403, body: { code: 'online_banned', message: 'online play is closed' } }, 'account-banned'],
        ['403 frozen', { status: 403, body: { code: 'frozen', message: 'this account is under review' } }, 'account-frozen'],
        ['429 rate-limited', { status: 429, body: { message: 'rate-limited' } }, 'rate-limited'],
        ['401 the session could not renew', { status: 401 }, 'signed-out'],
        ['503', { status: 503 }, 'unavailable'],
    ])('a refused write (%s) is its outcome, and nothing more is read', async (_name, reply, outcome) => {
        const done = service.apply(7);
        answerPmdRequest(await sentPmdApi(http, 'POST', '/api/pmd/guilds/7/applications'), reply);
        await expect(done).resolves.toBe(outcome);
        http.expectNone({ method: 'GET', url: '/api/pmd/guilds/mine' });
    });

    it('no answer at all is offline', async () => {
        const done = service.leave();
        failPmdRequestOffline(await sentPmdApi(http, 'POST', '/api/pmd/guilds/mine/leave'));
        await expect(done).resolves.toBe('offline');
    });

    it('reports a guild by naming its leader, with reason guild', async () => {
        const done = service.report(CARD);
        const sent = answerPmdRequest(await sentPmdApi(http, 'POST', '/api/pmd/players/report'), { status: 204 });
        expect(PlayerReportRequestSchema.parse(sent.request.body)).toEqual({ userId: 11, reason: 'guild' });
        await expect(done).resolves.toBe('sent');

        const again = service.report(CARD);
        answerPmdRequest(await sentPmdApi(http, 'POST', '/api/pmd/players/report'), { status: 409, body: { message: 'already-reported' } });
        await expect(again).resolves.toBe('already-reported');
    });

    it('another account drops the last one\'s standing, and a read the switch overtook is nobody\'s', async () => {
        const read = service.loadMine();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: MINE });
        await read;
        expect(service.myGuild()).not.toBeNull();
        user.set({ id: 99 });
        version.set(2);
        expect(service.myGuild()).toBeNull();

        const overtaken = service.loadMine();
        const pending = await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine');
        user.set({ id: 100 });
        version.set(3);
        answerPmdRequest(pending, { body: MINE });
        await expect(overtaken).resolves.toEqual({ ok: false, outcome: 'unavailable' });
        expect(service.myGuild()).toBeNull();
    });

    describe('guild night (doc 102 §4 idea 7)', () => {
        const FRIDAY = '2026-12-26T01:00:00.000Z';
        const board = (coming: number[], startsAt = FRIDAY) => ({ next: { startsAt, activity: 'cafe' as const, coming }, changeAvailableAt: null });
        const withNight = (night: ReturnType<typeof board>): MyGuildResponse => ({ ...MINE, membership: { ...MINE.membership!, night } });
        const load = async (body: MyGuildResponse) => {
            const read = service.loadMine();
            answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body });
            await read;
        };
        const night = () => service.mine()?.membership?.night;

        it('knows no night from a server that sends none', async () => {
            await load(MINE);
            expect(service.mine()?.membership).not.toBeNull();
            expect(night()).toBeUndefined();
        });

        it('sends each call as the contract has it, and keeps the night each one answers without asking again', async () => {
            await load(withNight(board([])));
            const picked = service.setNight({ startsAt: FRIDAY, activity: 'cafe' });
            const put = await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/night');
            expect(SetGuildNightRequestSchema.parse(put.request.body)).toEqual({ startsAt: FRIDAY, activity: 'cafe' });
            answerPmdRequest(put, { body: board([11]) });
            await expect(picked).resolves.toBe('ok');
            expect(night()?.next?.coming).toEqual([11]);

            const come = service.answerNight({ startsAt: FRIDAY, coming: true });
            const answer = await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/night/coming');
            expect(GuildNightComingRequestSchema.parse(answer.request.body)).toEqual({ startsAt: FRIDAY, coming: true });
            answerPmdRequest(answer, { body: board([11, 12]) });
            await expect(come).resolves.toBe('ok');
            expect(night()?.next?.coming).toEqual([11, 12]);

            const stop = service.stopNight();
            answerPmdRequest(await sentPmdApi(http, 'DELETE', '/api/pmd/guilds/mine/night'), { body: { next: null, changeAvailableAt: FRIDAY } });
            await expect(stop).resolves.toBe('ok');
            expect(night()).toEqual({ next: null, changeAvailableAt: FRIDAY });
        });

        it('reads the guild again on night-changed, so the new evening is there with the refusal', async () => {
            await load(withNight(board([])));
            const come = service.answerNight({ startsAt: FRIDAY, coming: true });
            answerPmdRequest(await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/night/coming'), { status: 409, body: { message: 'night-changed' } });
            const moved = '2026-12-27T01:00:00.000Z';
            answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine'), { body: withNight(board([], moved)) });
            await expect(come).resolves.toBe('night-changed');
            expect(night()?.next?.startsAt).toBe(moved);
        });

        it('does not let a read that was already out undo an answer', async () => {
            await load(withNight(board([])));
            const read = service.loadMine();
            const older = await sentPmdApi(http, 'GET', '/api/pmd/guilds/mine');
            const come = service.answerNight({ startsAt: FRIDAY, coming: true });
            answerPmdRequest(await sentPmdApi(http, 'PUT', '/api/pmd/guilds/mine/night/coming'), { body: board([12]) });
            await come;
            answerPmdRequest(older, { body: withNight(board([])) });
            await read;
            expect(night()?.next?.coming).toEqual([12]);
        });
    });
});
