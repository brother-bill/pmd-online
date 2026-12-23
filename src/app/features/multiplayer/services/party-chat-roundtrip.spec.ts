import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { provideMissionPlanAnswers } from './mission-plan-answer';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import type { Mission } from '@singularity/pmd-contracts';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * Party chat over the wire, both directions (doc 23 §1, doc 10 §2).
 *
 * The bug this file exists for: **a line said before the mesh is up reaches
 * nobody, and says so to no one.** `joinRoom` returns instantly and
 * `isActive()` goes true with it, but the WebRTC connections behind it take
 * seconds — and a Trystero action sends to the peers connected AT THAT
 * MOMENT. So the send resolved, the sender's own log line appeared, and the
 * message was simply gone. Owner, 2026-09-21: "in multiplayer, I am not
 * seeing my party member's chat messages."
 *
 * It read as one-sided, which is what made it hard to believe. It is: the
 * player who has been in the room a while already has a mesh, so THEIR lines
 * land; the one who just joined is the one typing into the window, and the
 * first thing anybody says is the thing they say straight after joining.
 * Reproduced with two real clients before it was fixed here — the joiner's
 * greeting never arrived in 12 seconds of waiting, and everything sent
 * afterwards did.
 *
 * `linkPeers()` below is the whole point of this fake: rooms exist before
 * they are connected, exactly as Trystero's do, and nothing crosses until
 * they are.
 */

interface Action {
    send: (payload: unknown, options?: { target: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    /** Who this room can reach right now — empty until `linkPeers`. */
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
    left: boolean;
}

/**
 * A party bus with a CONNECT step.
 *
 * Provided through `JOIN_ROOM` rather than by module-mocking `trystero`, for
 * the reason `party-session-emote.spec.ts` sets out at length: a `vi.fn()` is
 * one object for every spec in the same vitest worker, and eleven specs here
 * call `vi.restoreAllMocks()`.
 */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`,
            actions: new Map(),
            connected: new Set(),
            left: false,
        };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: (payload: unknown, options?: { target: string }) => {
                        // Trystero sends to the peers connected NOW. Nobody
                        // connected is not an error and not a queue — it is a
                        // no-op, which is the whole bug.
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            other.actions.get(name)?.onMessage?.(payload, {
                                peerId: room.peerId,
                            });
                        }
                        return Promise.resolve();
                    },
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () =>
                Object.fromEntries([...room.connected].map(id => [id, {}])),
            leave: () => {
                room.left = true;
                for (const other of rooms) {
                    if (!room.connected.delete(other.peerId)) continue;
                    other.connected.delete(room.peerId);
                    other.onPeerLeave?.(room.peerId);
                }
                return Promise.resolve();
            },
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });

    /** The handshake completing: each side learns of the other. */
    const linkPeers = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return { rooms, linkPeers };
}

const line = (text: string, seq: number): ChatPayload => ({
    k: 't',
    p: '',
    t: text,
    ts: 1_000 + seq,
    seq,
});

const makeMission = (id: string): Mission => ({
    id,
    kind: 'daily',
    type: 'rescue',
    dungeonId: 'tiny-woods',
    targetFloor: 2,
    client: 'Caterpie',
    target: 'Caterpie',
    difficulty: 1,
    reward: { money: 100, rp: 10 },
});

describe('party chat round trip', () => {
    const sessions: PartySessionService[] = [];
    /**
     * What every GUEST's save says when a starter asks (one root injector
     * serves every session here; the starter's own side is passed in).
     */
    let guestMissions: Mission[];
    let guestClearedIds: string[];
    /** A progress record that never loads: the member cannot answer. */
    let guestSilent: boolean;

    beforeEach(() => {
        guestMissions = [];
        guestClearedIds = [];
        guestSilent = false;
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                // As the app wires it: answers come from this save.
                provideMissionPlanAnswers(),
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                        getMissions: async () =>
                            guestMissions.map(mission => ({
                                status: 'accepted',
                                missionJson: mission,
                            })),
                    },
                },
                {
                    provide: ProgressService,
                    useValue: {
                        whenLoaded: () =>
                            guestSilent ? new Promise<void>(() => undefined) : Promise.resolve(),
                        isCleared: (id: string) => guestClearedIds.includes(id),
                    },
                },
            ],
        });
    });

    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.clearAllMocks();
    });

    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty('ABCDEF');
        return session;
    }

    it('carries a line each way once the room is connected, tagged with the TRANSPORT sender', async () => {
        const { rooms, linkPeers } = partyBus();
        const a = await connect();
        const b = await connect();
        linkPeers(rooms[0], rooms[1]);
        a.onChat = vi.fn();
        b.onChat = vi.fn();

        a.sendChat(line('after you', 0));
        expect(b.onChat).toHaveBeenCalledExactlyOnceWith(line('after you', 0), rooms[0].peerId);
        expect(a.onChat).not.toHaveBeenCalled();

        b.sendChat(line('no, after YOU', 0));
        expect(a.onChat).toHaveBeenCalledExactlyOnceWith(
            line('no, after YOU', 0),
            rooms[1].peerId,
        );
        // A claimed identity on the payload changes nothing: `fromPeerId` is
        // the transport's answer and the only honest one (MP-1).
        expect(b.onChat).toHaveBeenCalledTimes(1);
    });

    it('collects a connected guest’s accepted missions with transport ownership', async () => {
        const { rooms, linkPeers } = partyBus();
        const host = await connect();
        await connect();
        linkPeers(rooms[0], rooms[1]);
        guestMissions = [makeMission('guest-job'), { ...makeMission('elsewhere'), dungeonId: 'other' }];
        guestClearedIds = ['tiny-woods'];

        await expect(host.collectMissionOffers('tiny-woods', [makeMission('host-job')]))
            .resolves.toEqual({
                offers: [
                    { peerId: host.selfId, missions: [makeMission('host-job')] },
                    { peerId: rooms[1].peerId, missions: [makeMission('guest-job')] },
                ],
                membersCleared: true,
            });
    });

    /**
     * The run's ONE first-clear cap (doc 55 §4.7): the same request carries
     * each member's clear record back to the starter.
     */
    describe('the first-clear answer', () => {
        it('a member who has not cleared it says so, and the starter hears "not everyone"', async () => {
            const { rooms, linkPeers } = partyBus();
            const host = await connect();
            await connect();
            linkPeers(rooms[0], rooms[1]);
            guestClearedIds = ['some-other-dungeon'];

            const collected = await host.collectMissionOffers('tiny-woods', []);
            expect(collected.membersCleared).toBe(false);
        });

        it('one uncleared member among veterans is enough', async () => {
            const { rooms, linkPeers } = partyBus();
            const host = await connect();
            await connect();
            await connect();
            linkPeers(rooms[0], rooms[1]);
            linkPeers(rooms[0], rooms[2]);
            // Guest 1 is a veteran (the shared fake answers for both), and
            // guest 2 answers as an older build would: no `cleared` at all.
            guestClearedIds = ['tiny-woods'];
            rooms[2].actions.get('missionReq')!.onMessage = (payload, context) =>
                void rooms[2].actions
                    .get('missionRsp')!
                    .send({ ...(payload as object), missions: [] }, { target: context.peerId });

            const collected = await host.collectMissionOffers('tiny-woods', []);
            // Both answered (in whatever order they landed) — and one "no" is enough.
            expect(collected.offers.map(offer => offer.peerId).sort()).toEqual(
                [host.selfId, rooms[1].peerId, rooms[2].peerId].sort(),
            );
            expect(collected.membersCleared).toBe(false);
        });

        it('a silent member counts as not cleared once the window closes (doc 55 §5.1)', async () => {
            vi.useFakeTimers();
            try {
                const { rooms, linkPeers } = partyBus();
                const host = await connect();
                await connect();
                linkPeers(rooms[0], rooms[1]);
                guestClearedIds = ['tiny-woods'];
                guestSilent = true;

                const pending = host.collectMissionOffers('tiny-woods', [makeMission('host-job')]);
                await vi.advanceTimersByTimeAsync(BALANCE.partyMissionPlanWaitMs);
                await expect(pending).resolves.toEqual({
                    offers: [{ peerId: host.selfId, missions: [makeMission('host-job')] }],
                    membersCleared: false,
                });
            } finally {
                vi.useRealTimers();
            }
        });

        it('a member answers from wherever they stand — no scene registers anything', async () => {
            // The answer used to be `HubWorldScene`'s, so a member in a
            // district never answered and silently capped the party. Nothing
            // here builds a scene: the session answers from the save alone.
            const { rooms, linkPeers } = partyBus();
            const host = await connect();
            await connect();
            linkPeers(rooms[0], rooms[1]);
            guestClearedIds = ['tiny-woods'];

            const collected = await host.collectMissionOffers('tiny-woods', []);
            expect(collected.membersCleared).toBe(true);
        });

        it('alone in the party, there is nobody to ask', async () => {
            partyBus();
            const host = await connect();

            await expect(host.collectMissionOffers('tiny-woods', [])).resolves.toEqual({
                offers: [{ peerId: host.selfId, missions: [] }],
                membersCleared: true,
            });
        });
    });

    it('holds what was said before anyone was reachable, and sends it when they are', async () => {
        const { rooms, linkPeers } = partyBus();
        const joiner = await connect();
        const waiting = await connect();
        waiting.onChat = vi.fn();

        // The window: joined, active, nobody connected yet.
        expect(joiner.isActive()).toBe(true);
        joiner.sendChat(line('hi!', 0));
        joiner.sendChat(line('anyone there?', 1));
        expect(waiting.onChat).not.toHaveBeenCalled();

        linkPeers(rooms[0], rooms[1]);

        expect(waiting.onChat).toHaveBeenCalledTimes(2);
        expect(waiting.onChat).toHaveBeenNthCalledWith(1, line('hi!', 0), rooms[0].peerId);
        expect(waiting.onChat).toHaveBeenNthCalledWith(
            2,
            line('anyone there?', 1),
            rooms[0].peerId,
        );
        // Flushed, not replayed: a second peer arriving does not re-say it.
        const late = await connect();
        late.onChat = vi.fn();
        linkPeers(rooms[0], rooms[2]);
        expect(late.onChat).not.toHaveBeenCalled();
        expect(waiting.onChat).toHaveBeenCalledTimes(2);
    });

    it('drops a held line that went stale rather than delivering a ghost of it', async () => {
        vi.useFakeTimers();
        try {
            const { rooms, linkPeers } = partyBus();
            const joiner = await connect();
            const waiting = await connect();
            waiting.onChat = vi.fn();

            joiner.sendChat(line('still here?', 0));
            // Longer than the hold window — nobody wants a greeting from a
            // minute ago arriving as though it were just said.
            vi.advanceTimersByTime(60_000);
            joiner.sendChat(line('fresh', 1));
            linkPeers(rooms[0], rooms[1]);

            expect(waiting.onChat).toHaveBeenCalledExactlyOnceWith(
                line('fresh', 1),
                rooms[0].peerId,
            );
        } finally {
            vi.useRealTimers();
        }
    });

    it('never carries a held line into the next party', async () => {
        const { rooms, linkPeers } = partyBus();
        const joiner = await connect();
        joiner.sendChat(line('meant for the old party', 0));
        await joiner.leaveParty();

        // Re-joining builds a fresh room; the fake hands out a new one, so
        // rooms[1] is this session's second room, not the other player's.
        await joiner.joinParty('ZYXWVU');
        const other = await connect();
        other.onChat = vi.fn();
        linkPeers(rooms[1], rooms[2]);
        expect(other.onChat).not.toHaveBeenCalled();
    });

    it('keeps the host room usable when its last guest leaves and rejoins', async () => {
        const { rooms, linkPeers } = partyBus();
        const host = await connect();
        const guest = await connect();
        linkPeers(rooms[0], rooms[1]);
        expect(host.hasLivePeers()).toBe(true);

        await guest.leaveParty();
        expect(host.isActive()).toBe(true);
        expect(host.shareCode()).toBe('ABCDEF');
        expect(host.hasLivePeers()).toBe(false);

        const returningGuest = await connect();
        linkPeers(rooms[0], rooms[2]);
        expect(host.hasLivePeers()).toBe(true);
        expect(returningGuest.hasLivePeers()).toBe(true);
    });

    it('ignores delayed messages and leave callbacks from a replaced room', async () => {
        const { rooms, linkPeers } = partyBus();
        const session = await connect();
        const oldPresence = rooms[0].actions.get('presence')!.onMessage!;
        const oldLeave = rooms[0].onPeerLeave!;

        await session.joinParty('ZYXWVU');
        const currentPeer = await connect();
        linkPeers(rooms[1], rooms[2]);
        currentPeer.updateLocalStatus({ location: 'hub' });
        expect(session.peers().map(peer => peer.peerId)).toEqual([rooms[2].peerId]);

        oldPresence(
            { name: 'Old room', species: 'Eevee', accessories: '' },
            { peerId: 'stale-peer' },
        );
        oldLeave(rooms[2].peerId);

        expect(session.shareCode()).toBe('ZYXWVU');
        expect(session.peers().map(peer => peer.peerId)).toEqual([rooms[2].peerId]);
    });
});
