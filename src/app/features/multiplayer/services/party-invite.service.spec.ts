import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, NEVER } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import type { joinRoom } from '../lib/room-transport';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { BALANCE } from '../../../shared/config/balance.config';
import { WorldRoom } from '../lib/world-room';
import { PartyInviteDialogComponent } from '../ui/dialog/party-invite-dialog/party-invite-dialog.component';
import { ChatService } from './chat.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PartyInviteService } from './party-invite.service';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { TableSessionService } from './table-session.service';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * Party invites in Zosma (doc 50 §7a.2, §10.3), both ends, over the real
 * `PartySessionService`: the world is a real `WorldRoom` on a
 * `FakeWorldSocket`, so every assertion about what was sent reads the frames
 * that would have left the browser — and `afterEach` holds every invite
 * frame of every test to carrying a `to`. The party room is a recording
 * `JOIN_ROOM` fake the test delivers into; the prompt is a fake dialog the
 * test answers.
 */

interface PartyAction {
    send: (payload: unknown, options?: { target?: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakePrompt {
    component: unknown;
    config: { data: unknown; role?: string };
    options: unknown;
    closed: Subject<unknown>;
    close: (result?: unknown) => void;
}

const ME: WorldRosterEntry = { id: 'w-me', alias: 'Quiet Eevee #0001', room: 'hub' };
const EVE: WorldRosterEntry = { id: 'w-eve', alias: 'Calm Oddish #0007', room: 'hub' };
const BOB: WorldRosterEntry = { id: 'w-bob', alias: 'Brave Charizard #4821', room: 'north' };

/** A party heartbeat, as a party-mate's session sends it. */
const presenceOf = (wid: string) => ({
    name: 'Team Bolt', species: 'Pikachu', badge: '⚪', floor: 0, hp: 20, maxHp: 20,
    x: 100, y: 80, location: 'hub', wid,
});

let sockets: FakeWorldSocket[] = [];

function harness() {
    sockets = [];
    const opened: string[] = [];
    const openWorld = (world: string): WorldRoom =>
        new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => Promise.resolve('ticket-1'),
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });

    const party = {
        actions: new Map<string, PartyAction>(),
        linked: {} as Record<string, unknown>,
        room: null as null | { onPeerJoin?: (peerId: string) => void },
    };
    const fakeJoin: typeof joinRoom = ((_config: unknown, roomId: string) => {
        opened.push(roomId.replace(/^party-/, ''));
        party.actions.clear();
        party.linked = {};
        const room = {
            onPeerJoin: undefined as ((peerId: string) => void) | undefined,
            makeAction: (name: string) => {
                const action: PartyAction = { send: () => Promise.resolve() };
                party.actions.set(name, action);
                return action;
            },
            getPeers: () => party.linked,
            leave: () => Promise.resolve(),
        };
        party.room = room;
        return room;
    }) as unknown as typeof joinRoom;
    /** A party-mate's link comes up and their message lands. */
    const deliver = (name: string, payload: unknown, peerId: string) => {
        if (!(peerId in party.linked)) {
            party.linked[peerId] = {};
            party.room?.onPeerJoin?.(peerId);
        }
        party.actions.get(name)?.onMessage?.(payload, { peerId });
    };

    const busy = {
        run: signal(false),
        sparring: signal<object | null>(null),
        table: signal(false),
        kitchen: false,
    };
    const muted = new Set<string>();
    const prompts: FakePrompt[] = [];
    const dialogs = {
        open: vi.fn((component: unknown, config: FakePrompt['config'], options?: unknown) => {
            const closed = new Subject<unknown>();
            const prompt: FakePrompt = {
                component,
                config,
                options,
                closed,
                close: (result?: unknown) => {
                    closed.next(result);
                    closed.complete();
                },
            };
            prompts.push(prompt);
            return prompt;
        }),
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: TurnCredentialsService, useValue: NO_TURN },
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee' }),
                },
            },
            {
                provide: DungeonRunService,
                useValue: {
                    describeForParty: () => null,
                    dungeon: () => null,
                    notePartyPresence: () => undefined,
                    isActive: busy.run,
                    sparring: busy.sparring,
                },
            },
            { provide: TableSessionService, useValue: { isOpen: busy.table } },
            {
                provide: RestaurantSessionService,
                useValue: {
                    get active() {
                        return busy.kitchen;
                    },
                },
            },
            { provide: ChatService, useValue: { isMuted: (name: string) => muted.has(name) } },
            { provide: DialogService, useValue: dialogs },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, connectivityBreadcrumb: () => undefined, countPairedOutcome: () => undefined } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: WORLD_ROOM, useValue: openWorld },
            { provide: JOIN_ROOM, useValue: fakeJoin },
        ],
    });
    const session = TestBed.inject(PartySessionService);
    const invites = TestBed.inject(PartyInviteService);
    invites.start();
    const socket = (): FakeWorldSocket => sockets.at(-1)!;

    /** In Zosma as `w-me`, with `roster` in the world. */
    async function enterWorld(roster: WorldRosterEntry[] = [ME, EVE, BOB]) {
        session.updateLocalStatus({ location: 'hub' });
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame({
            t: 'welcome',
            self: 'w-me',
            world: { id: 'zosma', name: 'Zosma', capacity: 50 },
            resume: 'r.tok',
        });
        socket().frame({ t: 'roster', full: 1, set: roster, drop: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    /** A world peer's frame of one of the invite pair, as the relay delivers it. */
    const inviteFrom = (from: string, code: string) =>
        socket().frame({ t: 'msg', a: 'pInvite', d: { c: code, v: 1 }, from });
    const replyFrom = (from: string, r: string) => socket().frame({ t: 'msg', a: 'pInviteRe', d: { r }, from });

    /** Every invite frame we sent, across reconnects. */
    const inviteFrames = () =>
        sockets.flatMap(s => s.sent).filter(f => f['a'] === 'pInvite' || f['a'] === 'pInviteRe');
    const repliesSent = () => inviteFrames().filter(f => f['a'] === 'pInviteRe');

    /** Let the join watch's effect see what the session now says. */
    const settle = async () => {
        await vi.advanceTimersByTimeAsync(0);
        TestBed.tick();
    };

    return {
        session, invites, opened, deliver, busy, muted, prompts, dialogs,
        enterWorld, inviteFrom, replyFrom, inviteFrames, repliesSent, settle, socket,
    };
}

describe('PartyInviteService (doc 50 §7a.2)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(async () => {
        // Every send, in every test: targeted, never a broadcast.
        for (const frame of sockets.flatMap(s => s.sent)) {
            if (frame['a'] === 'pInvite' || frame['a'] === 'pInviteRe') {
                expect(typeof frame['to'], JSON.stringify(frame)).toBe('string');
                expect(frame['to']).not.toBe('');
            }
        }
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    describe('sending', () => {
        it('creates a party when we have none, and sends its code to the one peer only', async () => {
            const h = harness();
            await h.enterWorld();
            expect(h.session.isActive()).toBe(false);
            await h.invites.invite('w-eve');
            const code = h.session.shareCode()!;
            expect(code).not.toBeNull();
            expect(h.opened).toEqual([code]);
            expect(h.inviteFrames()).toEqual([{ t: 'msg', a: 'pInvite', d: { c: code, v: 1 }, to: 'w-eve' }]);
            // The code rides that one frame and nothing else the world carried.
            const carriers = h.socket().sent.filter(f => JSON.stringify(f).includes(code));
            expect(carriers).toEqual(h.inviteFrames());
            expect(h.invites.outcomes().get('w-eve')).toBe('pending');
        });

        it('invites into the party we are in, and ignores a second press while one is out', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            await h.invites.invite('w-eve');
            await h.invites.invite('w-eve');
            await h.invites.invite('w-bob');
            expect(h.opened).toEqual(['ABCDEF']);
            expect(h.inviteFrames()).toEqual([
                { t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, to: 'w-eve' },
                { t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, to: 'w-bob' },
            ]);
        });

        it('sends nothing to ourselves, and nothing outside a world', async () => {
            const h = harness();
            await h.invites.invite('w-eve');
            expect(h.session.isActive()).toBe(false);
            await h.enterWorld();
            await h.invites.invite('w-me');
            expect(h.inviteFrames()).toEqual([]);
            expect(h.invites.outcomes().size).toBe(0);
        });

        it('reads each answer onto the row it was sent to, and ignores one nobody asked for', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([ME, EVE, BOB, { id: 'w-cal', alias: 'Shy Pichu #0003', room: 'hub' }, { id: 'w-dot', alias: 'Odd Natu #0009', room: 'hub' }]);
            for (const id of ['w-eve', 'w-bob', 'w-cal', 'w-dot']) await h.invites.invite(id);
            h.replyFrom('w-eve', 'accept');
            h.replyFrom('w-bob', 'decline');
            h.replyFrom('w-cal', 'busy');
            h.replyFrom('w-dot', 'full');
            h.replyFrom('w-zed', 'accept');
            expect([...h.invites.outcomes()]).toEqual([
                ['w-eve', 'joined'],
                ['w-bob', 'declined'],
                ['w-cal', 'busy'],
                ['w-dot', 'full'],
            ]);
        });

        it('reads "no answer" after the timeout, and lets a late answer replace it', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            await h.invites.invite('w-eve');
            await vi.advanceTimersByTimeAsync(BALANCE.partyInviteTimeoutMs - 1);
            expect(h.invites.outcomes().get('w-eve')).toBe('pending');
            await vi.advanceTimersByTimeAsync(1);
            expect(h.invites.outcomes().get('w-eve')).toBe('no-answer');
            h.replyFrom('w-eve', 'accept');
            expect(h.invites.outcomes().get('w-eve')).toBe('joined');
        });

        it('lets an answer that came in time stop the clock', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            await h.invites.invite('w-eve');
            h.replyFrom('w-eve', 'decline');
            await vi.advanceTimersByTimeAsync(BALANCE.partyInviteTimeoutMs);
            expect(h.invites.outcomes().get('w-eve')).toBe('declined');
        });
    });

    describe('answering without a prompt', () => {
        it('declines a muted pseudonym silently', async () => {
            const h = harness();
            await h.enterWorld();
            h.muted.add(EVE.alias);
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toEqual([]);
            expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'decline' }, to: 'w-eve' }]);
        });

        const busyCases: [string, (h: ReturnType<typeof harness>) => void][] = [
            ['in a dungeon', h => h.busy.run.set(true)],
            ['in a spar', h => h.busy.sparring.set({})],
            ['at a table', h => h.busy.table.set(true)],
            ['on a kitchen shift', h => {
                h.busy.kitchen = true;
            }],
            // A prompt would open over the cutscene (doc 54 §11.5, #6465).
            ['watching a cutscene', h => h.session.updateLocalStatus({ inCutscene: 1 })],
        ];
        for (const [where, makeBusy] of busyCases) {
            it(`answers busy ${where}`, async () => {
                const h = harness();
                await h.enterWorld();
                makeBusy(h);
                h.inviteFrom('w-eve', 'QK7PW3');
                expect(h.prompts).toEqual([]);
                expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'busy' }, to: 'w-eve' }]);
                expect(h.opened).toEqual([]);
            });
        }

        it('answers busy while the world has us away', async () => {
            const h = harness();
            await h.enterWorld([{ ...ME, room: null, away: 'tiny-woods' }, EVE]);
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toEqual([]);
            expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'busy' }, to: 'w-eve' }]);
        });

        it('prompts again once the cutscene is over', async () => {
            const h = harness();
            await h.enterWorld();
            h.session.updateLocalStatus({ inCutscene: 1 });
            h.session.updateLocalStatus({ inCutscene: 0 });
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toHaveLength(1);
            expect(h.repliesSent()).toEqual([]);
        });

        it('checks the mute before busy: a muted inviter never learns we are busy', async () => {
            const h = harness();
            await h.enterWorld();
            h.muted.add(EVE.alias);
            h.busy.run.set(true);
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.repliesSent().map(f => f['d'])).toEqual([{ r: 'decline' }]);
        });

        it('accepts an invite into the party we are already in, without asking', async () => {
            const h = harness();
            await h.session.joinParty('QK7PW3');
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toEqual([]);
            expect(h.repliesSent().map(f => f['d'])).toEqual([{ r: 'accept' }]);
        });

        it('ignores an inviter the roster cannot name', async () => {
            const h = harness();
            await h.enterWorld([ME]);
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toEqual([]);
            expect(h.repliesSent()).toEqual([]);
        });
    });

    describe('the prompt', () => {
        it('names the inviter by pseudonym, as a prompt with a typed answer', async () => {
            const h = harness();
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toHaveLength(1);
            const [prompt] = h.prompts;
            expect(prompt.component).toBe(PartyInviteDialogComponent);
            expect(prompt.config).toMatchObject({
                role: 'alertdialog',
                data: { kind: 'ask', inviter: EVE.alias, leavesParty: false },
            });
            expect(prompt.options).toEqual({ prompt: true });
            expect(h.repliesSent()).toEqual([]);
        });

        it('starts fetching the TURN set while the prompt is up, so an accept joins with a relay', async () => {
            const h = harness();
            const prefetch = vi.spyOn(TestBed.inject(TurnCredentialsService), 'prefetch');
            await h.enterWorld();
            expect(prefetch).not.toHaveBeenCalled();
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toHaveLength(1);
            expect(prefetch).toHaveBeenCalledTimes(1);
            // …and only for a prompt: an invite answered without one asks for nothing.
            h.muted.add(BOB.alias);
            h.inviteFrom('w-bob', 'ZZ9ZZ9');
            expect(prefetch).toHaveBeenCalledTimes(1);
        });

        it("warns that accepting leaves the party we are in", async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts[0].config.data).toMatchObject({ leavesParty: true });
        });

        it('replaces the open prompt when the same inviter asks again, and answers only the newer one', async () => {
            const h = harness();
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            h.inviteFrom('w-bob', 'ZZ9ZZ9');
            h.inviteFrom('w-eve', 'QK7PW3');
            expect(h.prompts).toHaveLength(3);
            // Eve's first prompt was closed, unanswered: no reply for it.
            expect(h.prompts[0].closed.isStopped).toBe(true);
            expect(h.prompts[1].closed.isStopped).toBe(false);
            expect(h.repliesSent()).toEqual([]);
            h.prompts[2].close('decline');
            expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'decline' }, to: 'w-eve' }]);
        });

        it('reads a prompt closed without an answer (ESC, B, a scene handoff) as a decline', async () => {
            const h = harness();
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            h.prompts[0].close();
            expect(h.repliesSent().map(f => f['d'])).toEqual([{ r: 'decline' }]);
            expect(h.opened).toEqual([]);
        });

        it('accept joins the code, and answers once the inviter is there', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            h.prompts[0].close('accept');
            await h.settle();
            expect(h.opened).toEqual(['ABCDEF', 'QK7PW3']);
            expect(h.session.shareCode()).toBe('QK7PW3');
            // Not yet: the party has not shown whether it has room for us.
            expect(h.repliesSent()).toEqual([]);
            h.deliver('presence', presenceOf('w-eve'), 'p-eve');
            await h.settle();
            expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'accept' }, to: 'w-eve' }]);
            // Once.
            h.deliver('presence', presenceOf('w-eve'), 'p-eve');
            await h.settle();
            expect(h.repliesSent()).toHaveLength(1);
        });

        it('answers full when the party refuses us, and says so on screen', async () => {
            const h = harness();
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            h.prompts[0].close('accept');
            await h.settle();
            expect(h.opened).toEqual(['QK7PW3']);
            h.deliver('partyFull', {}, 'p-eve');
            await h.settle();
            expect(h.session.refusedFull()).toBe('QK7PW3');
            expect(h.repliesSent()).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'full' }, to: 'w-eve' }]);
            expect(h.prompts).toHaveLength(2);
            expect(h.prompts[1].config.data).toEqual({
                kind: 'full',
                message: `story.party.full {"code":"QK7PW3","max":${h.session.maxPlayers}}`,
            });
        });

        it('sends nothing when the party never shows itself', async () => {
            const h = harness();
            await h.enterWorld();
            h.inviteFrom('w-eve', 'QK7PW3');
            h.prompts[0].close('accept');
            await h.settle();
            await vi.advanceTimersByTimeAsync(BALANCE.partyFullRefusalWindowMs);
            // The watch is over: a late arrival is not an answer any more.
            h.deliver('presence', presenceOf('w-eve'), 'p-eve');
            await h.settle();
            expect(h.repliesSent()).toEqual([]);
        });
    });
});
