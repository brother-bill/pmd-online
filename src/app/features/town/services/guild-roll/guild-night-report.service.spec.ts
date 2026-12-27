import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    GUILD_ERROR_CODES,
    GUILD_NIGHT,
    GUILD_NIGHT_REWARD,
    GuildNightPartRequestSchema,
    MyGuildResponseSchema,
    type GuildNightPartRequest,
    type MyGuildResponse,
} from '@singularity/pmd-contracts';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GUILD_NIGHT_REPORT } from '../../../multiplayer/services/guild-night-report';
import { PartySessionService, type PeerPresence } from '../../../multiplayer/services/party-session.service';
import { GuildNightMeetingsService } from './guild-night-meetings.service';
import { provideGuildNightReport } from './guild-night-report.service';
import { GuildRollService } from './guild-roll.service';

/** What the server hears about a guild night (doc 107 §3, §4): whom the player met, and what they finished. */

const ME = 11;
const GUILD = 7;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const EIGHT = Date.parse('2026-12-25T20:00:00.000Z');
const EMBLEM = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' } as const;
const { meetMs, retryMs } = BALANCE.guildNight;
const iso = (at: number) => new Date(at).toISOString();

const standing = (startsAt: number | null, over: Partial<MyGuildResponse> = {}): MyGuildResponse => MyGuildResponseSchema.parse({
    membership: {
        guild: {
            id: GUILD, name: 'Lamp Bearers', tag: 'LAMP', emblem: EMBLEM, memberCount: 1, openToNewPlayers: true,
            foundedAt: iso(0),
            members: [{
                player: { userId: ME, teamName: 'Team Tidepool', alias: 'Brave Totodile #0042', aliasAvatar: '0158', leaderSpecies: 'Totodile', rankTier: 3 },
                role: 'member', joinedAt: iso(0),
            }],
            stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
        },
        role: 'member', joinedAt: iso(0), renameAvailableAt: null, applications: [],
        night: { next: startsAt === null ? null : { startsAt: iso(startsAt), activity: 'cafe', coming: [] }, changeAvailableAt: null },
    },
    invites: [], applications: [], rejoinAvailableAt: null,
    nightReward: { poke: GUILD_NIGHT_REWARD.poke, state: 'open', ready: null },
    ...over,
});

/** Somebody in the room: the Guild they wear, or null for no mark. */
const peer = (peerId: string, guild: number | null): PeerPresence =>
    ({ peerId, ...(guild === null ? {} : { guildMark: { id: guild, tag: 'LAMP', emblem: EMBLEM } }) }) as unknown as PeerPresence;

const refusal = (code: string, status = 409): PmdApiReply => ({ status, body: { message: code } });

async function setup({ mine = standing(EIGHT), at = EIGHT + 5 * MINUTE }: { mine?: MyGuildResponse; at?: number } = {}) {
    vi.setSystemTime(at);
    const server = {
        mine,
        reports: [] as GuildNightPartRequest[],
        reads: 0,
        answer: ((): PmdApiReply => ({ body: { poke: GUILD_NIGHT_REWARD.poke, state: 'waiting', ready: null } })) as (sent: GuildNightPartRequest) => PmdApiReply | Promise<PmdApiReply>,
    };
    const town = {
        peers: [] as PeerPresence[],
        /** World ids of the player's own party. */
        party: [] as string[],
        card: vi.fn(async (peerId: string): Promise<string | null> => `pass-${peerId}`),
    };
    const user = signal<{ id: number } | null>({ id: ME });
    const load = async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    if (request.method === 'GET' && request.url === '/api/pmd/guilds/mine') {
                        server.reads++;
                        return { body: server.mine };
                    }
                    expect([request.method, request.url]).toEqual(['POST', '/api/pmd/guilds/mine/night/part']);
                    const sent = GuildNightPartRequestSchema.parse(request.body);
                    server.reports.push(sent);
                    return server.answer(sent);
                }),
                { provide: PmdAuthService, useValue: { user, isSignedIn: () => user() !== null, accountVersion: 0, renewSession: async () => false } },
                { provide: GAME_CLOCK, useValue: { now: () => new Date() } },
                {
                    provide: PartySessionService,
                    useValue: {
                        worldPeersHere: () => town.peers,
                        guildMarkOf: (who: PeerPresence) => who.guildMark ?? null,
                        partyPeerForWorldId: (id: string) => (town.party.includes(id) ? `p-${id}` : null),
                        requestWorldCard: town.card,
                    },
                },
                provideGuildNightReport(),
            ],
        });
        await TestBed.inject(GuildRollService).loadMine();
        TestBed.inject(GuildNightMeetingsService).start();
        TestBed.tick();
    };
    await load();
    const pass = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
    };
    return {
        server, town, user, pass,
        /** A new page load on the same device. */
        reload: load,
        did: async (...what: Parameters<ReturnType<typeof report>['did']>) => {
            report().did(...what);
            await pass(1);
        },
        activities: () => server.reports.flatMap(({ activity }) => activity ?? []),
        passes: () => server.reports.flatMap(({ passes }) => passes ?? []),
        asked: () => town.card.mock.calls.map(([id]) => id),
    };
}
const report = () => TestBed.inject(GUILD_NIGHT_REPORT);

describe('guild night\'s reports', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    describe('"we met"', () => {
        it('asks once a night for each guildmate in the room, all in one report, and never for a stranger', async () => {
            const h = await setup();
            h.town.peers = [peer('w-ann', GUILD), peer('w-bob', GUILD), peer('w-eve', 8), peer('w-sam', null)];
            await h.pass(meetMs);
            expect(h.server.reports).toEqual([{ startsAt: iso(EIGHT), passes: ['pass-w-ann', 'pass-w-bob'] }]);
            await h.pass(HOUR);
            h.town.peers = [...h.town.peers, peer('w-cat', GUILD)];
            await h.pass(HOUR);
            expect(h.asked()).toEqual(['w-ann', 'w-bob', 'w-cat']);
            expect(h.passes()).toEqual(['pass-w-ann', 'pass-w-bob', 'pass-w-cat']);
            // The same night after a page load.
            await h.reload();
            await h.pass(retryMs);
            expect(h.asked()).toHaveLength(3);
            // The next week's night is another one.
            const next = EIGHT + 7 * 24 * HOUR;
            h.server.mine = standing(next);
            await TestBed.inject(GuildRollService).loadMine();
            vi.setSystemTime(next);
            await h.pass(meetMs);
            expect(h.asked()).toHaveLength(6);
        });

        it('asks about a party-mate who shows no mark, and not about one who shows another Guild\'s', async () => {
            const h = await setup();
            h.town.peers = [peer('w-ann', null), peer('w-bob', 8), peer('w-sam', null)];
            h.town.party = ['w-ann', 'w-bob'];
            await h.pass(meetMs * 3);
            expect(h.asked()).toEqual(['w-ann']);
            expect(h.passes()).toEqual(['pass-w-ann']);
        });

        it('sends no more passes in a report than it may carry', async () => {
            const h = await setup();
            h.town.peers = Array.from({ length: GUILD_NIGHT_REWARD.maxPassesPerReport + 2 }, (_, i) => peer(`w-${i}`, GUILD));
            await h.pass(meetMs * 2);
            expect(h.server.reports.map(({ passes }) => passes?.length)).toEqual([GUILD_NIGHT_REWARD.maxPassesPerReport, 2]);
        });

        it('asks again, later, for a pass that did not come or a report nobody answered', async () => {
            const h = await setup();
            h.town.peers = [peer('w-ann', GUILD)];
            h.town.card.mockResolvedValueOnce(null);
            await h.pass(meetMs * 2);
            expect(h.asked()).toHaveLength(1);
            expect(h.server.reports).toEqual([]);
            h.server.answer = () => 'offline';
            await h.pass(retryMs);
            expect(h.server.reports).toHaveLength(1);
            h.server.answer = () => ({ body: {} });
            await h.pass(retryMs + meetMs);
            // A new pass: the first one has run out.
            expect(h.asked()).toHaveLength(3);
            expect(h.server.reports).toHaveLength(2);
        });

        it('sends no pass that ran out, or that the last account asked for', async () => {
            const h = await setup();
            h.town.peers = [peer('w-ann', GUILD)];
            let answer!: (pass: string) => void;
            const slow = () => new Promise<string>(resolve => (answer = resolve));
            h.town.card.mockImplementationOnce(slow);
            await h.pass(meetMs);
            vi.setSystemTime(Date.now() + MINUTE);
            h.town.card.mockImplementationOnce(slow);
            answer('old');
            await h.pass(meetMs);
            h.user.set({ id: 12 });
            answer('mine, not theirs');
            await h.pass(1);
            expect(h.server.reports).toEqual([]);
        });
    });

    describe('"I finished it"', () => {
        it('adds amounts up and reports an activity once there is enough of it, then reads the Guild again', async () => {
            const h = await setup();
            await h.did('fishing', GUILD_NIGHT_REWARD.needs.fishing - 1);
            expect(h.server.reports).toEqual([]);
            await h.reload();
            const reads = h.server.reads;
            await h.did('fishing');
            expect(h.server.reports).toEqual([{ startsAt: iso(EIGHT), activity: 'fishing' }]);
            expect(h.server.reads).toBe(reads + 1);
            await h.did('fishing', GUILD_NIGHT_REWARD.needs.fishing);
            expect(h.server.reports).toHaveLength(1);
        });

        it('tells of every raid, for the party may be another one', async () => {
            const h = await setup();
            await h.did('raid');
            await h.did('raid');
            expect(h.activities()).toEqual(['raid', 'raid']);
        });

        it('still reports for a player who has this week\'s reward', async () => {
            const h = await setup({ mine: standing(EIGHT, { nightReward: { poke: 1, state: 'earned', ready: null } }) });
            await h.did('cafe');
            expect(h.activities()).toEqual(['cafe']);
        });

        it('keeps what got no answer, over a page load too, and sends it again', async () => {
            const h = await setup();
            h.server.answer = () => 'offline';
            await h.did('cafe');
            await h.did('raid');
            expect(h.activities()).toEqual(['cafe']);
            await h.reload();
            h.server.answer = () => ({ body: {} });
            await h.pass(meetMs);
            expect(h.activities()).toEqual(['cafe', 'raid', 'cafe']);
            await h.pass(HOUR);
            expect(h.activities()).toHaveLength(3);
        });

        it.each([
            ['the server is down', { status: 503 }, retryMs],
            ['the server asks for time', { status: 429, headers: { 'Retry-After': '300' } }, 300_000],
        ] as const)('waits before it tries again when %s', async (_why, answer, wait) => {
            const h = await setup();
            h.server.answer = () => answer;
            await h.did('cafe');
            await h.pass(wait - meetMs);
            expect(h.server.reports).toHaveLength(1);
            await h.pass(meetMs * 2);
            expect(h.server.reports).toHaveLength(2);
        });

        it('does not send a refused one again', async () => {
            const h = await setup();
            h.server.answer = () => refusal(GUILD_ERROR_CODES.nightNotOn);
            await h.did('cafe');
            await h.pass(HOUR);
            expect(h.activities()).toEqual(['cafe']);
        });

        it('says no more of a night the player joined too late for', async () => {
            const h = await setup();
            h.server.answer = () => refusal(GUILD_ERROR_CODES.joinedTooLate);
            await h.did('cafe');
            await h.did('raid');
            h.town.peers = [peer('w-ann', GUILD)];
            await h.pass(HOUR);
            expect(h.activities()).toEqual(['cafe']);
            expect(h.asked()).toEqual([]);
        });

        it('keeps one account\'s part from another\'s', async () => {
            const h = await setup();
            h.server.answer = () => 'offline';
            await h.did('cafe');
            h.server.answer = () => ({ body: {} });
            h.user.set({ id: 12 });
            await TestBed.inject(GuildRollService).loadMine();
            TestBed.tick();
            await h.pass(HOUR);
            expect(h.server.reports).toHaveLength(1);
            h.user.set({ id: ME });
            await TestBed.inject(GuildRollService).loadMine();
            TestBed.tick();
            await h.pass(meetMs);
            expect(h.activities()).toEqual(['cafe', 'cafe']);
        });

        it('reads the Guild first for a player who never entered the square', async () => {
            const h = await setup();
            h.user.set({ id: 12 });
            const reads = h.server.reads;
            await h.did('raid');
            expect(h.server.reads).toBe(reads + 2);
            expect(h.activities()).toEqual(['raid']);
        });
    });

    describe('when nothing is sent', () => {
        const closes = EIGHT + GUILD_NIGHT.hours * HOUR + GUILD_NIGHT_REWARD.closesAfterMinutes * MINUTE;
        const opens = EIGHT - GUILD_NIGHT_REWARD.opensBeforeMinutes * MINUTE;
        const quiet = async (h: Awaited<ReturnType<typeof setup>>) => {
            h.town.peers = [peer('w-ann', GUILD)];
            await h.did('raid');
            await h.pass(meetMs * 2);
            expect(h.server.reports).toEqual([]);
            expect(h.asked()).toEqual([]);
        };

        it.each([
            ['with no Guild', { mine: standing(EIGHT, { membership: null }) }],
            ['with no guild night', { mine: standing(null) }],
            ['when the server says nothing about a reward', { mine: standing(EIGHT, { nightReward: undefined }) }],
            ['before the hours', { at: opens - 5 * MINUTE }],
            ['after them', { at: closes }],
        ] as const)('%s', async (_when, given) => quiet(await setup(given)));

        it('for a guest', async () => {
            const h = await setup();
            h.user.set(null);
            const reads = h.server.reads;
            await quiet(h);
            expect(h.server.reads).toBe(reads);
        });

        it('but from half an hour before to an hour after it does count', async () => {
            const h = await setup({ at: opens });
            await h.did('raid');
            // By the last hour the Guild's night is next week's.
            h.server.mine = standing(EIGHT + 7 * 24 * HOUR);
            await TestBed.inject(GuildRollService).loadMine();
            vi.setSystemTime(closes - 1000);
            await h.did('cafe');
            expect(h.server.reports).toEqual([
                { startsAt: iso(EIGHT), activity: 'raid' },
                { startsAt: iso(EIGHT), activity: 'cafe' },
            ]);
        });
    });

    describe('a night the leader moved while it was on', () => {
        const NINE = EIGHT + HOUR;
        const move = async (h: Awaited<ReturnType<typeof setup>>, to: number | null) => {
            h.server.mine = standing(to);
            await TestBed.inject(GuildRollService).loadMine();
        };

        it('stays the night of a player who has begun, until it closes', async () => {
            const h = await setup();
            await h.did('cafe');
            await move(h, NINE);
            await h.did('raid');
            await move(h, null);
            await h.did('colosseum');
            expect(h.server.reports.map(({ startsAt }) => startsAt)).toEqual([iso(EIGHT), iso(EIGHT), iso(EIGHT)]);
        });

        it('is the new night for everybody else', async () => {
            const h = await setup();
            await h.pass(meetMs);
            await move(h, NINE);
            vi.setSystemTime(NINE);
            await h.did('raid');
            expect(h.server.reports).toEqual([{ startsAt: iso(NINE), activity: 'raid' }]);
        });

        it('takes along what was finished in the new hours when the move is news to this player', async () => {
            const h = await setup({ at: NINE });
            h.server.mine = standing(NINE);
            h.server.answer = ({ startsAt }) => (startsAt === iso(NINE) ? { body: {} } : refusal(GUILD_ERROR_CODES.nightNotOn));
            await h.did('cafe');
            await h.pass(HOUR);
            expect(h.server.reports).toEqual([
                { startsAt: iso(EIGHT), activity: 'cafe' },
                { startsAt: iso(NINE), activity: 'cafe' },
            ]);
        });
    });
});
