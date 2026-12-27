import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GUILD_CHAT_SETTING, type WorldGuildMate } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';
import { guildmate } from '../../../../testing/fake-guild-messages';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { FriendMessagesService } from './friend-messages.service';
import { FriendsService, type FriendsParting } from './friends.service';
import { GuildMessagesService, type ReceivedGuildMessage } from './guild-messages.service';
import { GUILD_ROSTER, type GuildRoster, type GuildRosterMember } from './guild-roster';
import { PartySessionService } from './party-session.service';

/**
 * `GuildMessagesService` (doc 102 §4, idea 3) over stand-ins for the session
 * (which is the relay here), the Guild's roster, the account and the save.
 */

const TEXT: ChatPayload = { k: 't', p: '', t: 'raid tonight?', ts: 1, seq: 1 };
const QUICK: ChatPayload = { k: 'q', p: 'context.wait', t: '', ts: 2, seq: 2 };
const NOOR = guildmate(42, 'Brave Totodile #0042');
const KIT = guildmate(43, 'Calm Umbreon #0043');

type Guild = { id: number; members: GuildRosterMember[] } | null;

function harness(options: { signedIn?: boolean; enabled?: boolean; guild?: Guild | 'offline' } = {}) {
    const user = signal<{ id: number } | null>({ id: 7 });
    const inWorld = signal(true);
    const around = signal<readonly WorldGuildMate[] | null>(null);
    const said: ChatPayload[] = [];
    const session = {
        inWorld,
        worldGuildAround: around,
        sendWorldGuild: vi.fn((payload: ChatPayload) => {
            if (around() === null) return false;
            said.push(payload);
            return true;
        }),
        onWorldGuild: undefined as ((from: string, payload: unknown) => void) | undefined,
        onWorldGuildUnheard: undefined as (() => void) | undefined,
    };
    /** What api-time would answer now; `known` is what the last read brought. */
    const server = { guild: options.guild === undefined ? { id: 5, members: [NOOR] } : options.guild };
    const known = signal<Guild | undefined>(undefined);
    const roster = {
        guild: known,
        read: vi.fn(async () => {
            await Promise.resolve();
            if (server.guild === 'offline') return false;
            known.set(server.guild && { ...server.guild });
            return true;
        }),
    } satisfies GuildRoster;
    const friendMessages = { guildSwitch: signal(false), refreshToken: vi.fn() };
    const parted = new Subject<FriendsParting>();
    let settings: Record<string, string | number | boolean> = { teamTalk: true, ...(options.enabled === false ? {} : { [GUILD_CHAT_SETTING]: true }) };
    const profiles = new Subject<PmdProfile>();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FriendMessagesService, useValue: friendMessages },
            { provide: FriendsService, useValue: { parted } },
            { provide: GUILD_ROSTER, useValue: roster },
            { provide: PmdAuthService, useValue: { user, isSignedIn: computed(() => options.signedIn !== false && user() !== null) } },
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => profiles,
                    mutateProfile: async (fn: (current: { settings: typeof settings }) => { patch: { settings: typeof settings } }) => {
                        settings = fn({ settings }).patch.settings;
                        profiles.next({ settings } as unknown as PmdProfile);
                    },
                },
            },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
        ],
    });
    const service = TestBed.inject(GuildMessagesService);
    service.start();
    profiles.next({ settings } as unknown as PmdProfile);
    const heard: ReceivedGuildMessage[] = [];
    service.received.subscribe(message => heard.push(message));
    const cleared: (number | 'all')[] = [];

    async function settle(ms = 0): Promise<void> {
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(0);
    }

    /** The relay says who is around. */
    async function relaySays(...mates: WorldGuildMate[]): Promise<void> {
        around.set(mates);
        await settle();
    }

    return {
        service, session, said, server, roster, friendMessages, parted, user, inWorld, around, cleared, heard, settle, relaySays,
        settings: () => settings,
        /** Listen for what is cleared from here on (the first account counts as a change). */
        watchCleared: () => service.cleared.subscribe(which => cleared.push(which)),
        lines: () => heard.map(({ from, line }) => [from.name, line.t || line.p]),
    };
}

describe('GuildMessagesService (doc 102 §4, idea 3)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    describe('the switch', () => {
        it('is off until it is turned on, is saved beside the other settings, and rides the friends frame', async () => {
            const h = harness({ enabled: false });
            await h.relaySays({ id: '42', at: 'square' });
            expect([h.service.enabled(), h.service.available(), h.service.around().size]).toEqual([false, false, 0]);
            expect(h.roster.read, 'nothing is read for a channel that is off').not.toHaveBeenCalled();
            await h.service.setEnabled(true);
            await h.settle();
            expect(h.settings()).toEqual({ teamTalk: true, [GUILD_CHAT_SETTING]: true });
            expect([h.friendMessages.guildSwitch(), h.service.available()]).toEqual([true, true]);
            await h.service.setEnabled(false);
            expect([h.friendMessages.guildSwitch(), h.service.available(), h.service.around().size]).toEqual([false, false, 0]);
        });

        it('is inert for a guest', async () => {
            const h = harness({ signedIn: false });
            await h.relaySays({ id: '42', at: 'square' });
            await expect(h.service.setEnabled(true)).resolves.toBe(false);
            h.session.onWorldGuild?.('42', TEXT);
            expect([h.service.available(), h.service.send(TEXT), h.heard]).toEqual([false, false, []]);
        });
    });

    describe('whether there is a channel', () => {
        it('needs a relay that has it and a Guild, and holds through a dropped socket but not a left world', async () => {
            const h = harness();
            await h.settle();
            expect(h.service.available(), 'the relay has said nothing').toBe(false);
            await h.relaySays();
            expect(h.service.available(), 'nobody around is still a channel').toBe(true);
            h.around.set(null);
            await h.settle();
            expect([h.service.available(), h.service.send(TEXT)], 'the socket dropped').toEqual([true, false]);
            h.inWorld.set(false);
            await h.settle();
            h.inWorld.set(true);
            await h.settle();
            expect(h.service.available(), 'another world has not answered yet').toBe(false);

            TestBed.resetTestingModule();
            const alone = harness({ guild: null });
            await alone.relaySays();
            expect([alone.service.available(), alone.service.send(TEXT)], 'in no Guild').toEqual([false, false]);
        });

        it('asks for the roster again in a while when the first read got no answer, not on every frame', async () => {
            const h = harness({ guild: 'offline' });
            await h.relaySays({ id: '42', at: 'square' });
            await h.relaySays({ id: '42', at: 'out' });
            expect(h.roster.read).toHaveBeenCalledTimes(1);
            h.server.guild = { id: 5, members: [NOOR] };
            await h.settle(BALANCE.guildChat.rosterRetryMs);
            expect(h.service.available()).toBe(true);
        });
    });

    it('says where each guildmate is, by account', async () => {
        const h = harness();
        await h.relaySays({ id: '42', at: 'out' }, { id: 'not an account', at: 'square' });
        expect([...h.service.around()]).toEqual([[42, 'out']]);
    });

    it('sends Quick Chat and free text, with no channel marker, and passes on that nobody heard', async () => {
        const h = harness();
        await h.relaySays();
        expect(h.service.send({ ...TEXT, c: 'p' })).toBe(true);
        expect(h.service.send(QUICK)).toBe(true);
        expect(h.service.send({ ...TEXT, k: 'e', p: 'anim.nap' })).toBe(false);
        expect(h.said).toEqual([TEXT, QUICK]);
        let unheard = 0;
        h.service.unheard.subscribe(() => unheard++);
        h.session.onWorldGuildUnheard?.();
        expect(unheard).toBe(1);
    });

    describe('hearing', () => {
        it('names the sender from the roster, and drops what is no line', async () => {
            const h = harness();
            await h.relaySays({ id: '42', at: 'square' });
            h.session.onWorldGuild?.('42', { ...TEXT, t: ' what a shit move ' });
            h.session.onWorldGuild?.('42', QUICK);
            h.session.onWorldGuild?.('42', { ...QUICK, p: 'a.phrase.of.a.later.build' });
            h.session.onWorldGuild?.('42', { nonsense: true });
            h.service.acceptsFreeText = () => false;
            h.session.onWorldGuild?.('42', TEXT);
            expect(h.lines()).toEqual([[NOOR.name, 'what a ♪♪♪ move'], [NOOR.name, 'context.wait']]);
        });

        it('reads the roster again for a sender it does not know, and then hears them', async () => {
            const h = harness();
            await h.relaySays();
            h.server.guild = { id: 5, members: [NOOR, KIT] };
            h.session.onWorldGuild?.('43', TEXT);
            h.session.onWorldGuild?.('43', QUICK);
            expect(h.heard, 'held for the answer').toEqual([]);
            await h.settle();
            expect(h.lines()).toEqual([[KIT.name, TEXT.t], [KIT.name, QUICK.p]]);
            expect(h.roster.read).toHaveBeenCalledTimes(2);
        });

        it('does not hear somebody who is not in the Guild, and looks them up only now and then', async () => {
            const h = harness();
            await h.relaySays({ id: '99', at: 'square' });
            const reads = h.roster.read.mock.calls.length;
            h.session.onWorldGuild?.('99', TEXT);
            await h.relaySays({ id: '99', at: 'town' });
            expect([h.heard, h.roster.read.mock.calls.length]).toEqual([[], reads]);
            await h.settle(BALANCE.guildChat.lookUpAgainMs);
            h.session.onWorldGuild?.('99', TEXT);
            await h.settle();
            expect([h.heard, h.roster.read.mock.calls.length]).toEqual([[], reads + 1]);
        });

        it('asks once more when a stranger speaks while a read is out, since that read may predate them', async () => {
            const h = harness();
            await h.relaySays();
            let answer!: () => void;
            h.roster.read.mockImplementationOnce(() => new Promise(resolve => (answer = () => resolve(true))));
            h.session.onWorldGuild?.('98', TEXT);
            h.server.guild = { id: 5, members: [NOOR, KIT] };
            h.session.onWorldGuild?.('43', TEXT);
            answer();
            await h.settle();
            expect(h.lines()).toEqual([[KIT.name, TEXT.t]]);
        });

        it('stops hearing a player blocked here at once, and drops their lines; an unblock lets them back', async () => {
            const h = harness();
            await h.relaySays({ id: '42', at: 'square' });
            h.watchCleared();
            h.parted.next({ userId: 42, kind: 'blocked' });
            h.session.onWorldGuild?.('42', TEXT);
            expect([h.heard, h.cleared]).toEqual([[], [42]]);
            h.parted.next({ userId: 42, kind: 'unblocked' });
            h.session.onWorldGuild?.('42', TEXT);
            expect(h.heard).toHaveLength(1);
        });
    });

    describe('another Guild', () => {
        it('drops the lines and asks for a new token when the player joins, leaves or changes Guild', async () => {
            const h = harness();
            await h.relaySays();
            expect(h.friendMessages.refreshToken, 'the first read says nothing new').not.toHaveBeenCalled();
            h.watchCleared();
            for (const guild of [null, { id: 6, members: [KIT] }, { id: 6, members: [KIT, NOOR] }]) {
                h.server.guild = guild;
                await h.roster.read();
                await h.settle();
            }
            expect(h.cleared).toEqual(['all', 'all']);
            expect(h.friendMessages.refreshToken).toHaveBeenCalledTimes(2);
        });

        it('forgets everything with the account', async () => {
            const h = harness();
            await h.relaySays({ id: '42', at: 'square' });
            h.parted.next({ userId: 42, kind: 'blocked' });
            h.watchCleared();
            h.user.set({ id: 8 });
            await h.settle();
            expect(h.cleared).toEqual(['all']);
            h.session.onWorldGuild?.('42', TEXT);
            expect(h.heard, 'the last account\'s block is not this one\'s').toHaveLength(1);
        });
    });
});
