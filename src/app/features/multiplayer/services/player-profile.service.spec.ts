import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WORLD_CARD_TOKEN_TTL_S, WORLD_TICKET_CLOCK_LEEWAY_S } from '@singularity/pmd-contracts';
import { answerPmdRequest, failPmdRequestOffline, sentPmdApi } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { TEAM_NAME_MAX_LENGTH } from '../../../shared/lib/team/team-name';
import { PartySessionService } from './party-session.service';
import { PlayerProfileService } from './player-profile.service';

/**
 * A world peer's card (#4541): the relay's token through a stand-in
 * `PartySessionService`, then the REAL route definitions against Angular's
 * testing backend, so what is sent is the contract's route and body.
 */
const URL = '/api/pmd/players/world-card';
const CARD = { teamName: 'Lampkeepers', alias: 'Brave Charizard #4821', aliasAvatar: 'charizard', leaderSpecies: 'Charizard', rankTier: 3 };
const STATS = { leaderLevel: 36, dungeonsCleared: 12, registered: 48, joinedAt: '2026-01-01T00:00:00.000Z' };
const ANSWER = { card: CARD, stats: STATS, relation: 'none' };

describe('PlayerProfileService (#4541)', () => {
    let http: HttpTestingController;
    let service: PlayerProfileService;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let version: ReturnType<typeof signal<number>>;
    let inWorld: ReturnType<typeof signal<boolean>>;
    let requestWorldCard: ReturnType<typeof vi.fn<(peer: string) => Promise<string | null>>>;

    beforeEach(() => {
        signedIn = signal(true);
        user = signal({ id: 1 });
        version = signal(1);
        inWorld = signal(true);
        requestWorldCard = vi.fn((peer: string) => Promise.resolve(`token-for-${peer}`));
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); }, renewSession: async () => false,
                } },
                { provide: PartySessionService, useValue: { inWorld, requestWorldCard } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(PlayerProfileService);
    });
    afterEach(() => {
        http.verify();
        vi.useRealTimers();
    });

    /** The one card read out, answered. */
    async function answer(reply: { status?: number; body?: unknown; headers?: Record<string, string> } = { body: ANSWER }) {
        return answerPmdRequest(await sentPmdApi(http, 'POST', URL), reply);
    }

    it('trades the relay token with api-time on the cookie session and returns the card, the stats and the token', async () => {
        const load = service.load('alice');
        const sent = await answer({ body: { ...ANSWER, relation: 'incoming', requestId: 9 } });
        expect(requestWorldCard).toHaveBeenCalledWith('alice');
        expect(sent.request.body).toEqual({ token: 'token-for-alice' });
        expect(sent.request.withCredentials).toBe(true);
        // No account id anywhere: not in the URL, the body or the answer.
        expect(sent.request.urlWithParams).toBe(URL);
        await expect(load).resolves.toEqual({
            ok: true, card: CARD, stats: STATS, relation: 'incoming', requestId: 9, token: 'token-for-alice', walker: null,
        });
    });

    it('carries the walker\'s register species and origin, and reads an answer without one as none', async () => {
        const load = service.load('alice');
        await answer({ body: { ...ANSWER, walker: { species: 'Pikachu', origin: 'minecraft' } } });
        const profile = await load;
        expect(profile.ok && profile.walker).toEqual({ species: 'Pikachu', origin: 'minecraft' });

        const older = service.load('bob');
        await answer({ body: ANSWER });
        const none = await older;
        expect(none.ok && none.walker).toBeNull();
    });

    it('carries the Guild the server says they wear, and a mark it cannot read costs only the mark', async () => {
        const guild = { id: 9, name: 'Tidepool Rescue', tag: 'TIDE', emblem: { shape: 'circle', symbol: 'drop', primary: 'sky', secondary: 'ivory' } };
        const load = service.load('alice');
        await answer({ body: { ...ANSWER, card: { ...CARD, guild } } });
        const profile = await load;
        expect(profile.ok && profile.card.guild).toEqual(guild);

        const newer = service.load('bob');
        await answer({ body: { ...ANSWER, card: { ...CARD, guild: { ...guild, emblem: { ...guild.emblem, shape: 'anvil' } } } } });
        const none = await newer;
        expect(none.ok && none.card.guild).toBeUndefined();
    });

    it('holds a stranger’s team name to the presence rule: filtered, then bounded', async () => {
        const load = service.load('alice');
        await answer({ body: { ...ANSWER, card: { ...CARD, teamName: `Team SHIT ${'W'.repeat(40)}` } } });
        const profile = await load;
        expect(profile.ok && profile.card.teamName).toBe(`Team ♪♪♪ ${'W'.repeat(TEAM_NAME_MAX_LENGTH - 9)}`);
        expect(profile.ok && profile.requestId).toBeNull();
    });

    it('never lets an account id into the card: an extra key is stripped', async () => {
        const load = service.load('alice');
        await answer({ body: { ...ANSWER, card: { ...CARD, userId: 42 } } });
        const profile = await load;
        expect(profile.ok && Object.keys(profile.card).sort()).toEqual(Object.keys(CARD).sort());
    });

    it('asks nothing for a guest, and nothing with no world', async () => {
        signedIn.set(false);
        await expect(service.load('alice')).resolves.toEqual({ ok: false, reason: 'signed-out' });
        signedIn.set(true);
        inWorld.set(false);
        await expect(service.load('alice')).resolves.toEqual({ ok: false, reason: 'no-world' });
        expect(requestWorldCard).not.toHaveBeenCalled();
    });

    it('reads a null relay token as no world, and asks api-time nothing', async () => {
        requestWorldCard.mockResolvedValueOnce(null);
        await expect(service.load('gone')).resolves.toEqual({ ok: false, reason: 'no-world' });
        http.expectNone({ method: 'POST', url: URL });
    });

    it('loads each peer once at a time, and reuses a card for cacheMs, then asks again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const first = service.load('alice');
        const again = service.load('alice');
        expect(again).toBe(first);
        await answer();
        await first;
        await expect(service.load('alice')).resolves.toMatchObject({ ok: true });
        expect(requestWorldCard).toHaveBeenCalledTimes(1);

        vi.setSystemTime(Date.now() + BALANCE.playerCard.cacheMs);
        const later = service.load('alice');
        await answer();
        await later;
        expect(requestWorldCard).toHaveBeenCalledTimes(2);
    });

    it('keeps a card under the token’s lifetime, so its token is still live for the friend action', () => {
        const { cacheMs, requestTimeoutMs, tokenTimeoutMs } = BALANCE.playerCard;
        // Counted from the ask: the token wait and the card read both fit, with the clock leeway to spare.
        expect(cacheMs + tokenTimeoutMs + requestTimeoutMs + WORLD_TICKET_CLOCK_LEEWAY_S * 1000)
            .toBeLessThanOrEqual(WORLD_CARD_TOKEN_TTL_S * 1000);
    });

    it('forgets a card on request, and every card when the account changes', async () => {
        const load = service.load('alice');
        await answer();
        await load;
        service.forget('alice');
        const reload = service.load('alice');
        await answer();
        await reload;
        expect(requestWorldCard).toHaveBeenCalledTimes(2);

        version.update(value => value + 1);
        user.set({ id: 2 });
        const other = service.load('alice');
        await answer();
        await other;
        expect(requestWorldCard).toHaveBeenCalledTimes(3);
    });

    it('drops an answer that lands after the account changed', async () => {
        const load = service.load('alice');
        const held = await sentPmdApi(http, 'POST', URL);
        signedIn.set(false);
        answerPmdRequest(held, { body: ANSWER });
        await expect(load).resolves.toEqual({ ok: false, reason: 'signed-out' });
    });

    it.each([
        ['a 404 from an api-time without the route', { status: 404, body: { message: 'Cannot POST /api/pmd/players/world-card' } }],
        ['player-gone', { status: 404, body: { code: 'player-gone' } }],
        ['a 5xx', { status: 503 }],
        ['an answer this build cannot read', { body: { ...ANSWER, relation: 'stranger' } }],
        ['a requestId with no pending request', { body: { ...ANSWER, requestId: 4 } }],
        ['a walker origin this build does not know', { body: { ...ANSWER, walker: { species: 'Pikachu', origin: 'cobblemon' } } }],
    ] as const)('reads %s as unavailable, and keeps no card', async (_, reply) => {
        const load = service.load('alice');
        await answer(reply);
        await expect(load).resolves.toEqual({ ok: false, reason: 'unavailable' });
        const next = service.load('alice');
        await answer();
        await next;
        expect(requestWorldCard).toHaveBeenCalledTimes(2);
    });

    it('reads offline as unavailable', async () => {
        const load = service.load('alice');
        failPmdRequestOffline(await sentPmdApi(http, 'POST', URL));
        await expect(load).resolves.toEqual({ ok: false, reason: 'unavailable' });
    });

    it('reads a 401 the renewal cannot fix as signed out', async () => {
        const load = service.load('alice');
        await answer({ status: 401 });
        await expect(load).resolves.toEqual({ ok: false, reason: 'signed-out' });
    });

    it('waits out a 429’s Retry-After before asking again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const load = service.load('alice');
        await answer({ status: 429, headers: { 'Retry-After': '20' } });
        const limited = await load;
        expect(limited).toEqual({ ok: false, reason: 'rate-limited', retryAt: Date.now() + 20_000 });
        await expect(service.load('bob')).resolves.toEqual(limited);
        expect(requestWorldCard).toHaveBeenCalledTimes(1);
        vi.setSystemTime(Date.now() + 20_000);
        const after = service.load('bob');
        await answer();
        await expect(after).resolves.toMatchObject({ ok: true });
    });
});
