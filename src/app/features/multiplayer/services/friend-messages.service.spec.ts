import type { HttpRequest } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import { WORLD_FRIENDS_TOKEN_TTL_S, type Friend } from '@singularity/pmd-contracts';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { dmHistoryKey } from '../lib/dm/dm-history';
import { FriendMessagesService, SETTING_FRIEND_MESSAGES } from './friend-messages.service';
import { FriendsService, type FriendsParting } from './friends.service';
import { PartySessionService } from './party-session.service';

/**
 * `FriendMessagesService` (doc 84 §4) over stand-ins for the session, the
 * friends list, the account and the save, with api-time's friends token
 * answered as sent. The relay is the session stand-in: what reached
 * `sendWorldFriends` / `sendWorldDm` is what would have left the browser.
 */

const TOKEN_URL = '/api/pmd/world/friends-token';

const friend = (userId: number): Friend => ({
    userId, teamName: `Team ${userId}`, alias: 'Brave Pikachu #1234', aliasAvatar: 'Pikachu', leaderSpecies: null, rankTier: 1, since: '2026-12-01',
});

const QUICK: ChatPayload = { k: 'q', p: 'context.wait', t: '', ts: 1, seq: 1 };
const TEXT: ChatPayload = { k: 't', p: '', t: 'see you at the pond', ts: 2, seq: 2 };

function harness(options: { signedIn?: boolean; enabled?: boolean; inWorld?: boolean; friends?: number[] | null } = {}) {
    const user = signal<{ id: number; email: string } | null>(options.signedIn === false ? null : { id: 7, email: 'me@example.test' });
    const signedIn = signal(options.signedIn !== false);
    const worldState = signal<{ state: string }>({ state: options.inWorld === false ? 'off' : 'in' });
    const worldFriendsOnline = signal<readonly string[]>([]);
    const frames: { token: string; open: boolean }[] = [];
    /** The Guild channel's switch in each of `frames`. */
    const guildBits: boolean[] = [];
    const dms: { to: string; payload: ChatPayload }[] = [];
    const session = {
        worldState,
        inWorld: computed(() => worldState().state === 'in'),
        worldFriendsOnline,
        sendWorldFriends: vi.fn((token: string, open: boolean, guild: boolean) => {
            if (worldState().state !== 'in') return false;
            frames.push({ token, open });
            guildBits.push(guild);
            return true;
        }),
        sendWorldDm: vi.fn((to: string, payload: ChatPayload) => {
            dms.push({ to, payload });
            return true;
        }),
        onWorldWelcome: undefined as (() => void) | undefined,
        onWorldDm: undefined as ((from: string, payload: unknown) => void) | undefined,
        onWorldDmUnreachable: undefined as ((to: string) => void) | undefined,
    };
    const list = signal<Friend[] | null>(options.friends === null ? null : (options.friends ?? [42, 43]).map(friend));
    const friendsService = {
        friends: list,
        friendIds: computed(() => list()?.map(f => f.userId).sort((a, b) => a - b) ?? null, {
            equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
        }),
        refreshIfStale: vi.fn(() => Promise.resolve()),
        parted: new Subject<FriendsParting>(),
    };
    let settings: Record<string, string | number | boolean> = options.enabled ? { [SETTING_FRIEND_MESSAGES]: true } : {};
    const profiles = new Subject<PmdProfile>();
    const save = {
        profileChanges: () => profiles,
        mutateProfile: vi.fn(async (fn: (current: { settings?: Record<string, string | number | boolean> }) => { patch: { settings: Record<string, string | number | boolean> } }) => {
            settings = fn({ settings }).patch.settings;
            profiles.next({ settings } as unknown as PmdProfile);
        }),
    };
    /** What api-time answers the next token asks, in order; past the list, a fresh 900 s token each. */
    const replies: PmdApiReply[] = [];
    const asked: HttpRequest<unknown>[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FriendsService, useValue: friendsService },
            { provide: PmdAuthService, useValue: { user, isSignedIn: signedIn, accountVersion: 1, renewSession: async () => false } },
            { provide: SaveService, useValue: save },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            answerPmdApiAsSent(request => {
                asked.push(request);
                return replies.shift() ?? { status: 201, body: { token: `tok-${asked.length}`, expiresIn: WORLD_FRIENDS_TOKEN_TTL_S } };
            }),
        ],
    });
    const service = TestBed.inject(FriendMessagesService);
    service.start();
    profiles.next({ settings } as unknown as PmdProfile);

    /** Let the effects run and every answer land. */
    async function settle(ms = 0): Promise<void> {
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(0);
    }

    /** The relay welcomes a new session: the session raises its hook. */
    async function welcome(): Promise<void> {
        worldState.set({ state: 'in' });
        session.onWorldWelcome?.();
        await settle();
    }

    const tokenAsks = () => asked.filter(request => request.url === TOKEN_URL && request.method === 'POST').length;

    return {
        service, session, frames, guildBits, dms, user, signedIn, worldState, worldFriendsOnline, list, friendsService,
        save, replies, asked, tokenAsks, settle, welcome, settings: () => settings,
    };
}

describe('FriendMessagesService (doc 84 §4)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    describe('the switch', () => {
        it('is off by default, and on only for an explicit true', async () => {
            const h = harness();
            await h.settle();
            expect(h.service.enabled()).toBe(false);
            expect(harnessEnabled({ [SETTING_FRIEND_MESSAGES]: 'yes' })).toBe(false);
        });

        it('writes profile.settings beside the other keys, and turns on and off', async () => {
            const h = harness();
            await h.settle();
            await h.service.setEnabled(true);
            expect(h.service.enabled()).toBe(true);
            expect(h.settings()).toEqual({ [SETTING_FRIEND_MESSAGES]: true });
            await h.service.setEnabled(false);
            expect(h.service.enabled()).toBe(false);
            expect(h.settings()).toEqual({ [SETTING_FRIEND_MESSAGES]: false });
        });

        it('is inert for a guest: no write, no token, no frame', async () => {
            const h = harness({ signedIn: false });
            await h.settle();
            await expect(h.service.setEnabled(true)).resolves.toBe(false);
            expect(h.save.mutateProfile).not.toHaveBeenCalled();
            await h.welcome();
            expect(h.tokenAsks()).toBe(0);
            expect(h.frames).toEqual([]);
        });
    });

    describe('what the Friends channel reads', () => {
        it('is available only signed in, switched on and holding a world', async () => {
            const h = harness({ enabled: true, inWorld: false });
            await h.settle();
            expect(h.service.available(), 'no world').toBe(false);
            h.worldState.set({ state: 'in' });
            expect(h.service.available()).toBe(true);
            await h.service.setEnabled(false);
            expect(h.service.available(), 'switched off').toBe(false);
            await h.service.setEnabled(true);
            h.signedIn.set(false);
            expect(h.service.available(), 'signed out').toBe(false);
        });

        it('says which conversations are gone: a clear, an unfriend, another account', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            const gone: unknown[] = [];
            h.service.cleared.subscribe(which => gone.push(which));
            h.session.onWorldDm?.('42', QUICK);
            h.session.onWorldDm?.('43', QUICK);
            h.service.clearConversation(43);
            h.list.set([friend(43)]);
            await h.settle();
            h.service.clearAll();
            h.user.set({ id: 8, email: 'other@example.test' });
            await h.settle();
            expect(gone).toEqual([[43], [42], 'all', 'all']);
        });
    });

    describe('an unfriend, a block or an unblock made here (doc 84 §4.4)', () => {
        async function talkingToBoth() {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.onWorldDm?.('42', QUICK);
            h.session.onWorldDm?.('43', QUICK);
            return h;
        }

        it.each(['removed', 'blocked'] as const)('%s: their conversation goes at once, and nobody else\'s', async kind => {
            const h = await talkingToBoth();
            const gone: unknown[] = [];
            h.service.cleared.subscribe(which => gone.push(which));
            h.friendsService.parted.next({ userId: 42, kind });
            expect(gone).toEqual([[42]]);
            expect(h.service.conversation(42)).toEqual([]);
            expect(h.service.conversation(43)).toHaveLength(1);
        });

        it.each([{ userId: 42, kind: 'blocked' }, { userId: null, kind: 'blocked' }, { userId: 99, kind: 'unblocked' }] as const)(
            'the relay gets a token with the new block list: $kind $userId', async parting => {
                const h = await talkingToBoth();
                h.friendsService.parted.next(parting);
                await h.settle();
                expect(h.frames.map(f => f.token)).toEqual(['tok-1', 'tok-2']);
            });

        it('an unblock deletes nothing', async () => {
            const h = await talkingToBoth();
            h.friendsService.parted.next({ userId: 42, kind: 'unblocked' });
            expect(h.service.conversation(42)).toHaveLength(1);
        });
    });

    describe('the Guild channel\'s switch, in the same frame (doc 102 §4, idea 3)', () => {
        const sent = (h: ReturnType<typeof harness>) => h.frames.map(({ token, open }, i) => [token, open, h.guildBits[i]]);

        it('alone is enough for a token, with Friends chat said to be off and still off here', async () => {
            const h = harness({ friends: null });
            await h.settle();
            h.service.guildSwitch.set(true);
            await h.settle();
            expect(sent(h)).toEqual([['tok-1', false, true]]);
            expect(h.service.send(42, TEXT)).toBe(false);
            expect(h.friendsService.refreshIfStale, 'only Friends chat reads the list').not.toHaveBeenCalled();
        });

        it('turned on or off beside Friends chat, goes at once with the token in hand', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.service.guildSwitch.set(true);
            await h.settle();
            await h.service.setEnabled(false);
            await h.settle();
            h.service.guildSwitch.set(false);
            await h.settle();
            expect(sent(h)).toEqual([
                ['tok-1', true, false],
                ['tok-1', true, true],
                ['tok-1', false, true],
                ['tok-1', false, false],
            ]);
            expect(h.tokenAsks()).toBe(1);
            await h.welcome();
            expect(h.tokenAsks(), 'both off: nothing more is asked').toBe(1);
        });
    });

    describe('the token', () => {
        it('fetches one and sends it open while signed in, on and holding a world', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            expect(h.tokenAsks()).toBe(1);
            expect(h.frames).toEqual([{ token: 'tok-1', open: true }]);
        });

        it('waits for the world: nothing until it is held, then the welcome sends it', async () => {
            const h = harness({ enabled: true, inWorld: false });
            await h.settle();
            expect(h.tokenAsks()).toBe(0);
            await h.welcome();
            expect(h.frames).toEqual([{ token: 'tok-1', open: true }]);
        });

        it('sends a fresh token on every welcome: a reconnect or a move is a new relay session', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            await h.welcome();
            await h.welcome();
            expect(h.frames).toEqual([
                { token: 'tok-1', open: true },
                { token: 'tok-2', open: true },
                { token: 'tok-3', open: true },
            ]);
        });

        it('turning it on mid-session fetches and sends at once', async () => {
            const h = harness();
            await h.settle();
            expect(h.tokenAsks()).toBe(0);
            await h.service.setEnabled(true);
            await h.settle();
            expect(h.frames).toEqual([{ token: 'tok-1', open: true }]);
        });

        it('refreshes tokenRefreshMarginS before the token expires, and again after', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            const refreshMs = (WORLD_FRIENDS_TOKEN_TTL_S - BALANCE.friendMessages.tokenRefreshMarginS) * 1000;
            await h.settle(refreshMs - 1);
            expect(h.tokenAsks()).toBe(1);
            await h.settle(1);
            expect(h.frames.map(f => f.token)).toEqual(['tok-1', 'tok-2']);
            await h.settle(refreshMs);
            expect(h.frames.map(f => f.token)).toEqual(['tok-1', 'tok-2', 'tok-3']);
        });

        it('refreshes when who is on the friends list changes, not when the same list lands again', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.list.set([friend(43), friend(42)]);
            await h.settle();
            expect(h.tokenAsks()).toBe(1);
            h.list.set([friend(42)]);
            await h.settle();
            expect(h.frames.map(f => f.token)).toEqual(['tok-1', 'tok-2']);
        });

        it('asks for the friends list when it is unknown, since sending and receiving both read it', async () => {
            const h = harness({ enabled: true, friends: null });
            await h.settle();
            expect(h.friendsService.refreshIfStale).toHaveBeenCalled();
            // The first list read is the one the token was minted from: no second token.
            h.list.set([friend(42)]);
            await h.settle();
            expect(h.tokenAsks()).toBe(1);
        });

        it('fetches once more for asks that came while a fetch was out, and never sends the stale one', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            // A welcome's fetch is out when two asks for a newer token come.
            h.session.onWorldWelcome?.();
            h.service.refreshToken();
            h.service.refreshToken();
            await h.settle();
            expect(h.tokenAsks()).toBe(3);
            expect(h.frames.map(f => f.token)).toEqual(['tok-1', 'tok-3']);
        });

        it('tries again after tokenRetryMs when no token came', async () => {
            const h = harness();
            h.replies.push('offline');
            await h.service.setEnabled(true);
            await h.settle();
            expect(h.frames).toEqual([]);
            await h.settle(BALANCE.friendMessages.tokenRetryMs);
            expect(h.frames).toEqual([{ token: 'tok-2', open: true }]);
        });

        it('waits for the next welcome after a refusal that is an answer (a ban, no consent)', async () => {
            const h = harness();
            h.replies.push({ status: 403, body: { code: 'online_banned' } });
            await h.service.setEnabled(true);
            await h.settle(BALANCE.friendMessages.tokenRetryMs * 3);
            expect(h.tokenAsks()).toBe(1);
            expect(h.frames).toEqual([]);
            await h.welcome();
            expect(h.frames).toEqual([{ token: 'tok-2', open: true }]);
        });

        it('reads a token answer that does not fit the contract as no token', async () => {
            const h = harness();
            h.replies.push({ status: 201, body: { token: 'tok', expiresIn: WORLD_FRIENDS_TOKEN_TTL_S + 1 } });
            await h.service.setEnabled(true);
            await h.settle();
            expect(h.frames).toEqual([]);
        });

        it('turning it off sends open: 0 once with the held token, then nothing more', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            await h.service.setEnabled(false);
            await h.settle();
            expect(h.frames).toEqual([{ token: 'tok-1', open: true }, { token: 'tok-1', open: false }]);
            // No refresh, no welcome resend, no list-change fetch.
            await h.settle(WORLD_FRIENDS_TOKEN_TTL_S * 1000);
            await h.welcome();
            h.list.set([friend(42)]);
            await h.settle();
            expect(h.frames).toHaveLength(2);
            expect(h.tokenAsks()).toBe(1);
        });

        it('sends nothing when turned off before the relay ever held a token', async () => {
            const h = harness({ enabled: true, inWorld: false });
            await h.settle();
            await h.service.setEnabled(false);
            await h.settle();
            expect(h.frames).toEqual([]);
        });

        it('drops a token that lands after the switch went off', async () => {
            const h = harness({ enabled: true, inWorld: false });
            await h.settle();
            h.worldState.set({ state: 'in' });
            h.session.onWorldWelcome?.();
            // Off while the fetch is out.
            await h.service.setEnabled(false);
            await h.settle();
            expect(h.frames).toEqual([]);
        });

        it('signing out closes like the switch, and another account never gets the old token', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.signedIn.set(false);
            h.user.set(null);
            await h.settle();
            // The account is gone: its token is not sent again, open or closed.
            expect(h.frames).toEqual([{ token: 'tok-1', open: true }]);
            h.signedIn.set(true);
            h.user.set({ id: 8, email: 'other@example.test' });
            await h.settle();
            expect(h.frames.at(-1)).toEqual({ token: 'tok-2', open: true });
        });
    });

    describe('online friends and unreachable', () => {
        it('reads the relay’s friendsOnline as account ids, and nothing with the switch off', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.worldFriendsOnline.set(['42', '43', 'nobody', '0']);
            expect(h.service.onlineFriendIds()).toEqual([42, 43]);
            await h.service.setEnabled(false);
            expect(h.service.onlineFriendIds()).toEqual([]);
        });

        it('says unreachable once per dmRe, and keeps the line as not delivered', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            const heard: number[] = [];
            h.service.unreachable.subscribe(id => heard.push(id));
            expect(h.service.send(42, TEXT)).toBe(true);
            h.session.onWorldDmUnreachable?.('42');
            h.session.onWorldDmUnreachable?.('not an id');
            expect(heard).toEqual([42]);
            expect(h.service.conversation(42).map(line => line.delivered)).toEqual([false]);
        });
    });

    describe('sending', () => {
        it('sends Quick Chat and free text to a friend, without the channel marker, and keeps each', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            expect(h.service.send(42, QUICK)).toBe(true);
            expect(h.service.send(42, { ...TEXT, c: 'p' })).toBe(true);
            expect(h.dms).toEqual([{ to: '42', payload: QUICK }, { to: '42', payload: TEXT }]);
            expect(h.service.conversation(42)).toEqual([
                { at: expect.any(Number), dir: 'out', k: 'q', p: 'context.wait', t: '', delivered: true },
                { at: expect.any(Number), dir: 'out', k: 't', p: '', t: 'see you at the pond', delivered: true },
            ]);
        });

        it('sends nothing to a stranger, an emote, before the relay holds our token, or with the switch off', async () => {
            const h = harness({ enabled: true, inWorld: false });
            await h.settle();
            expect(h.service.send(42, QUICK)).toBe(false);
            await h.welcome();
            expect(h.service.send(99, QUICK)).toBe(false);
            expect(h.service.send(42, { k: 'e', p: 'wave', t: '', ts: 3, seq: 3 })).toBe(false);
            await h.service.setEnabled(false);
            expect(h.service.send(42, QUICK)).toBe(false);
            expect(h.dms).toEqual([]);
            expect(h.service.conversation(42)).toEqual([]);
        });

        it('keeps nothing when the frame did not leave', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.sendWorldDm.mockReturnValueOnce(false);
            expect(h.service.send(42, QUICK)).toBe(false);
            expect(h.service.conversation(42)).toEqual([]);
        });
    });

    describe('receiving', () => {
        it('keeps and announces a friend’s line, free text through the receive filter', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            const heard: unknown[] = [];
            h.service.received.subscribe(message => heard.push(message));
            h.session.onWorldDm?.('42', { ...QUICK });
            h.session.onWorldDm?.('42', { k: 't', p: '', t: '  you are a shit star  ', ts: 3, seq: 3 });
            const lines = h.service.conversation(42);
            expect(lines).toEqual([
                { at: expect.any(Number), dir: 'in', k: 'q', p: 'context.wait', t: '', delivered: true },
                { at: expect.any(Number), dir: 'in', k: 't', p: '', t: expect.not.stringContaining('shit'), delivered: true },
            ]);
            expect(lines[1].t).toMatch(/^you are a .+ star$/);
            expect(heard).toEqual([{ friend: 42, line: lines[0] }, { friend: 42, line: lines[1] }]);
        });

        it('drops a line from anyone not on the friends list, an unknown list, a bad payload or the switch off', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.onWorldDm?.('99', QUICK);
            h.session.onWorldDm?.('42abc', QUICK);
            h.session.onWorldDm?.('42', { k: 'e', p: 'wave', t: '', ts: 3, seq: 3 });
            h.session.onWorldDm?.('42', { k: 'q', p: 'not.a.phrase.this.build.knows', t: '', ts: 3, seq: 3 });
            h.session.onWorldDm?.('42', { k: 't', p: '', t: '   ', ts: 3, seq: 3 });
            h.session.onWorldDm?.('42', 'hello');
            expect(h.service.conversation(42)).toEqual([]);
            expect(h.service.conversation(99)).toEqual([]);
            h.list.set(null);
            h.session.onWorldDm?.('42', QUICK);
            expect(h.service.conversation(42)).toEqual([]);
            h.list.set([friend(42)]);
            await h.service.setEnabled(false);
            h.session.onWorldDm?.('42', QUICK);
            expect(h.service.conversation(42)).toEqual([]);
        });
    });

    it('with Team Talk off, a friend’s free text is neither kept nor announced, and Quick Chat still is', async () => {
        const h = harness({ enabled: true });
        await h.settle();
        h.service.acceptsFreeText = () => false;
        const heard: unknown[] = [];
        h.service.received.subscribe(message => heard.push(message));
        h.session.onWorldDm?.('42', TEXT);
        h.session.onWorldDm?.('42', QUICK);
        expect(h.service.conversation(42).map(line => line.k)).toEqual(['q']);
        expect(heard).toHaveLength(1);
    });

    describe('the local history', () => {
        it('is kept under pmd.dm.<userId>, never in the save, and another account reads none of it', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.onWorldDm?.('42', QUICK);
            expect(localStorage.getItem(dmHistoryKey(7))).not.toBeNull();
            expect(JSON.stringify(h.settings())).not.toContain('context.wait');
            h.user.set({ id: 8, email: 'other@example.test' });
            expect(h.service.conversation(42)).toEqual([]);
            h.user.set({ id: 7, email: 'me@example.test' });
            expect(h.service.conversation(42)).toHaveLength(1);
        });

        it('has nothing for a guest', async () => {
            const h = harness({ signedIn: false });
            await h.settle();
            h.session.onWorldDm?.('42', QUICK);
            expect(h.service.conversation(42)).toEqual([]);
            expect(() => h.service.clearAll()).not.toThrow();
            expect(localStorage.length).toBe(0);
        });

        it('clears one conversation or all of them, moving revision each time', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.onWorldDm?.('42', QUICK);
            h.session.onWorldDm?.('43', QUICK);
            const before = h.service.revision();
            h.service.clearConversation(42);
            expect(h.service.conversation(42)).toEqual([]);
            expect(h.service.conversation(43)).toHaveLength(1);
            h.service.clearAll();
            expect(h.service.conversation(43)).toEqual([]);
            expect(h.service.revision()).toBe(before + 2);
        });

        it('drops a friend’s conversation when the list is read without them, and never on an unknown list', async () => {
            const h = harness({ enabled: true });
            await h.settle();
            h.session.onWorldDm?.('42', QUICK);
            h.session.onWorldDm?.('43', QUICK);
            h.list.set(null);
            await h.settle();
            expect(h.service.conversation(42)).toHaveLength(1);
            h.list.set([friend(43)]);
            await h.settle();
            expect(h.service.conversation(42)).toEqual([]);
            expect(h.service.conversation(43)).toHaveLength(1);
        });
    });
});

/** Whether a profile holding `settings` reads as on (a one-off harness, torn down at once). */
function harnessEnabled(settings: Record<string, string | number | boolean>): boolean {
    const profiles = new Subject<PmdProfile>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: { worldState: signal({ state: 'off' }), worldFriendsOnline: signal([]) } },
            { provide: FriendsService, useValue: { friends: signal(null), friendIds: signal(null), parted: NEVER } },
            { provide: PmdAuthService, useValue: { user: signal(null), isSignedIn: signal(false), accountVersion: 1 } },
            { provide: SaveService, useValue: { profileChanges: () => profiles } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const service = TestBed.inject(FriendMessagesService);
    service.start();
    profiles.next({ settings } as unknown as PmdProfile);
    return service.enabled();
}
