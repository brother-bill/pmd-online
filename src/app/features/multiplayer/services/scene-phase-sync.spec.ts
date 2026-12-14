import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { floorStateHash, initialFloorState } from '../lib/floor-state';
import type { FloorSimState } from '../lib/floor-state';
import { parseFloorEvent, parseFloorSnapshot } from '../lib/parse';
import type { FloorEvent } from '../lib/protocol';
import { bossSceneId, type FloorSceneState } from '../lib/scene-sync';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';

/**
 * The party's story scene rides the floor's ordered stream (owner report
 * 2026-11-28, `scene-sync.ts`): only the floor host moves it, every client
 * applies it in order, it is in the state hash, and a client that missed it
 * resyncs from the host's snapshot instead of carrying on in another phase.
 *
 * The transport is faked as in `floor-rejoin.spec.ts`: the sender id is an
 * argument the transport supplies, never a field inside the payload.
 */

const SELF = 'mmm-self';
const LOW = 'aaa-low';
const HIGH = 'zzz-high';
const SCENE = bossSceneId(1);

interface FakePresence {
    peerId: string;
    floor: number;
    location: 'dungeon' | 'hub';
    hp: number;
    maxHp: number;
    /** The ordered-scene capability; absent is a build from before it. */
    ssv?: number;
    /** A Hiding floor's `hiding` phase capability; absent is a build from before it. */
    hsv?: number;
}

class FakeSession {
    readonly selfId = SELF;
    presence: FakePresence[] = [];
    sent: FloorEvent[] = [];
    snapshotRequests = 0;

    peers = () => this.presence;
    peersOnFloor = (floor: number) =>
        this.presence.filter(p => p.location === 'dungeon' && p.floor === floor);
    broadcastFloorEvents = (events: FloorEvent[]) => void this.sent.push(...events);
    sendFloorIntent = () => undefined;
    requestSnapshot = () => void (this.snapshotRequests += 1);
    snapshots: FloorSimState[] = [];
    sendSnapshot = (state: FloorSimState) => void this.snapshots.push(JSON.parse(JSON.stringify(state)) as FloorSimState);
    requestFloorHistory = () => undefined;
    sendFloorHistoryPage = () => undefined;

    onFloorIntent?: (envelope: unknown, from: string) => void;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
    onSnapshot?: (state: FloorSimState, from: string) => void;
    onSnapshotRequest?: (from: string) => void;
    onSparArenaState = vi.fn();
}

/** `scene`: a build with the ordered scene and without a Hiding floor's phase. */
const presence = (peerId: string, build: 'new' | 'scene' | 'old' = 'new'): FakePresence => ({
    peerId, floor: 1, location: 'dungeon', hp: 20, maxHp: 20,
    ...(build === 'old' ? {} : { ssv: 1 }),
    ...(build === 'new' ? { hsv: 1 } : {}),
});
/** What a build from before the ordered scene keeps of a snapshot: no `scene`. */
const oldBuildParse = (state: FloorSimState): FloorSimState => {
    const kept = { ...state };
    delete kept.scene;
    return kept;
};
const scene = (phase: FloorSceneState['phase'], step = 0): FloorSceneState => ({ sceneId: SCENE, phase, step });
const sceneEvent = (seq: number, phase: FloorSceneState['phase'], step = 0): FloorEvent => ({
    seq, floor: 1, body: { kind: 'scenePhase', sceneId: SCENE, phase, step },
});

describe('the party scene on the floor stream (scene-sync.ts)', () => {
    describe('the reducer, the hash and the wire', () => {
        it('keeps the scene out of the hash until a host orders one, then holds every client to it', () => {
            const floor = initialFloorState(1, LOW);
            const intro = { ...floor, scene: scene('intro', 2) };
            const battle = { ...floor, scene: scene('battle') };
            // No scene: the same bytes as before the field existed.
            expect(floorStateHash({ ...floor })).toBe(floorStateHash(initialFloorState(1, LOW)));
            // A guest that built the fight while the host is still reading
            // fails the fingerprint, which is what pulls the snapshot.
            expect(floorStateHash(intro)).not.toBe(floorStateHash(battle));
            expect(floorStateHash(intro)).not.toBe(floorStateHash({ ...floor, scene: scene('intro', 3) }));
        });

        it('parses the event and the snapshot field, and refuses a phase it does not know', () => {
            expect(parseFloorEvent(sceneEvent(4, 'battle'))).toEqual(sceneEvent(4, 'battle'));
            // A Hiding floor's walk (doc 71 §15 item 7): the peeks reached ride `step`.
            expect(parseFloorEvent(sceneEvent(4, 'hiding', 2))).toEqual(sceneEvent(4, 'hiding', 2));
            expect(parseFloorSnapshot(JSON.parse(JSON.stringify({ ...initialFloorState(1, LOW), scene: scene('hiding', 1) })))?.scene)
                .toEqual(scene('hiding', 1));
            expect(parseFloorEvent({ seq: 4, floor: 1, body: { kind: 'scenePhase', sceneId: SCENE, phase: 'victory', step: 0 } }))
                .toBeNull();
            expect(parseFloorEvent({ seq: 4, floor: 1, body: { kind: 'scenePhase', sceneId: SCENE, phase: 'intro', step: -1 } }))
                .toBeNull();
            const snapshot = { ...initialFloorState(1, LOW), scene: scene('outro', 1) };
            expect(parseFloorSnapshot(JSON.parse(JSON.stringify(snapshot)))?.scene).toEqual(scene('outro', 1));
            expect(parseFloorSnapshot(JSON.parse(JSON.stringify(initialFloorState(1, LOW))))?.scene).toBeUndefined();
            expect(parseFloorSnapshot({ ...JSON.parse(JSON.stringify(snapshot)), scene: { sceneId: SCENE, phase: 'nope', step: 0 } }))
                .toBeNull();
        });
    });

    describe('FloorSyncService', () => {
        let sync: FloorSyncService;
        let session: FakeSession;

        beforeEach(() => {
            vi.useFakeTimers();
            TestBed.configureTestingModule({
                providers: [{ provide: PartySessionService, useClass: FakeSession }],
            });
            sync = TestBed.inject(FloorSyncService);
            session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        });

        afterEach(() => {
            sync.stopFloor();
            vi.useRealTimers();
        });

        function startFloor(other: string, build: 'new' | 'old' = 'new'): void {
            session.presence = [presence(other, build)];
            sync.startFloor(1);
            sync.seedExpectedPeers([
                { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
                { peerId: other, pos: { x: 6, y: 5 }, roomIndex: 0 },
            ]);
            session.sent = [];
        }

        it('lets the floor host order the scene, once per move', () => {
            startFloor(HIGH);
            expect(sync.isHosting()).toBe(true);
            const moved = vi.fn();
            sync.onScenePhase = moved;

            expect(sync.hostAnnounceScenePhase(SCENE, 'intro')).toBe(true);
            expect(sync.hostAnnounceScenePhase(SCENE, 'intro', 1)).toBe(true);
            // A repeat, or a step back, is not a move.
            expect(sync.hostAnnounceScenePhase(SCENE, 'intro', 1)).toBe(false);
            expect(sync.hostAnnounceScenePhase(SCENE, 'intro', 0)).toBe(false);
            expect(sync.hostAnnounceScenePhase(SCENE, 'battle')).toBe(true);

            expect(session.sent.map(event => event.body)).toEqual([
                { kind: 'scenePhase', sceneId: SCENE, phase: 'intro', step: 0 },
                { kind: 'scenePhase', sceneId: SCENE, phase: 'intro', step: 1 },
                { kind: 'scenePhase', sceneId: SCENE, phase: 'battle', step: 0 },
            ]);
            expect(sync.scene()).toEqual(scene('battle'));
            expect(moved.mock.calls.map(([s]) => (s as FloorSceneState).phase)).toEqual(['intro', 'intro', 'battle']);
        });

        it('never lets a guest move the scene: skipping the lines changes nothing on the stream', () => {
            startFloor(LOW);
            expect(sync.isHosting()).toBe(false);
            expect(sync.hostAnnounceScenePhase(SCENE, 'battle')).toBe(false);
            expect(session.sent).toEqual([]);
            expect(sync.scene()).toBeNull();
        });

        it('moves a guest only on the host’s ordered events, in order', () => {
            startFloor(LOW);
            const moved = vi.fn();
            sync.onScenePhase = moved;
            session.onFloorEvent!(sceneEvent(1, 'intro'), LOW);
            session.onFloorEvent!(sceneEvent(2, 'intro', 1), LOW);
            expect(sync.scene()).toEqual(scene('intro', 1));
            session.onFloorEvent!(sceneEvent(3, 'battle'), LOW);
            expect(sync.scene()).toEqual(scene('battle'));
            expect(moved).toHaveBeenCalledTimes(3);
        });

        it('heals a guest that missed the host’s order from the host’s snapshot (the resync)', async () => {
            startFloor(LOW);
            const moved = vi.fn();
            sync.onScenePhase = moved;
            session.onFloorEvent!(sceneEvent(1, 'intro'), LOW);
            moved.mockClear();

            // The guest's phase check found it out of step: it resyncs.
            const healed = sync.resync();
            expect(session.snapshotRequests).toBe(1);
            session.onSnapshot!({ ...initialFloorState(1, LOW), seq: 6, scene: scene('battle') }, LOW);

            await expect(healed).resolves.toBe(true);
            expect(sync.scene()).toEqual(scene('battle'));
            // The scene hears the phase the snapshot carried, as it would the event.
            expect(moved).toHaveBeenCalledWith(scene('battle'));
        });

        describe('two builds in one party (presence `ssv`)', () => {
            /** The host's floor as it answers a joiner's snapshot request. */
            const hostState = (asker = HIGH): FloorSimState => {
                session.onSnapshotRequest!(asker);
                return session.snapshots[session.snapshots.length - 1];
            };
            const hashesSent = () => session.sent.flatMap(event =>
                event.body.kind === 'stateHash' ? [{ seq: event.seq, hash: event.body.hash }] : []);

            it('new host, old guest: the host orders no scene, and hashes the floor the old build hashes', () => {
                startFloor(HIGH, 'old');
                expect(sync.isHosting()).toBe(true);
                expect(sync.partySpeaksScene()).toBe(false);
                // Nothing an older decoder would drop goes out, so it never sees a gap.
                expect(sync.hostAnnounceScenePhase(SCENE, 'intro')).toBe(false);
                expect(session.sent).toEqual([]);
                expect(sync.scene()).toBeNull();

                vi.advanceTimersByTime(BALANCE.floorHashIntervalMs);
                const [sent] = hashesSent();
                expect(sent).toBeDefined();
                // The old guest's own fingerprint of the same floor (it has never
                // heard of `scene`) agrees, so it pulls no snapshot.
                const state = hostState();
                expect(sent.hash).toBe(floorStateHash(oldBuildParse(state)));
            });

            it('an older member joining after the scene was ordered: the host stops ordering and drops the scene from its hash', () => {
                startFloor(HIGH);
                expect(sync.hostAnnounceScenePhase(SCENE, 'intro')).toBe(true);
                session.sent = [];
                // An older build joins the party (its presence has no `ssv`).
                session.presence = [presence(HIGH), presence('yyy-old', 'old')];
                expect(sync.hostAnnounceScenePhase(SCENE, 'battle')).toBe(false);

                vi.advanceTimersByTime(BALANCE.floorHashIntervalMs);
                const [sent] = hashesSent();
                const state = hostState();
                expect(state.scene).toEqual(scene('intro'));
                // The joiner adopts a snapshot without the field and agrees with this hash.
                expect(sent.hash).toBe(floorStateHash(oldBuildParse(state)));
            });

            it('old host, new guest: no order ever comes, the guest’s hash agrees, and nothing more is pulled', async () => {
                startFloor(LOW, 'old');
                expect(sync.isHosting()).toBe(false);
                expect(sync.partySpeaksScene()).toBe(false);
                // The old host's floor, taken whole (its snapshot has no `scene`).
                const floor: FloorSimState = { ...initialFloorState(1, LOW), seq: 5 };
                const healed = sync.resync();
                session.onSnapshot!(floor, LOW);
                await expect(healed).resolves.toBe(true);
                const asked = session.snapshotRequests;
                // The old host's own fingerprint of that floor.
                session.onFloorEvent!({ seq: 5, floor: 1, body: { kind: 'stateHash', hash: floorStateHash(floor) } }, LOW);
                expect(session.snapshotRequests).toBe(asked);
                expect(sync.desync()).toBeNull();
                expect(sync.scene()).toBeNull();
            });

            it('plays a Hiding floor only while every member speaks its phase (presence `hsv`)', () => {
                startFloor(HIGH);
                expect(sync.partySpeaksHiding()).toBe(true);
                expect(sync.hostAnnounceScenePhase(SCENE, 'hiding', 1)).toBe(true);
                // A build with the ordered scene but not the phase joins: the party
                // says no, so no client opens the floor on it.
                session.presence = [presence(HIGH), presence('yyy-scene', 'scene')];
                expect(sync.partySpeaksScene()).toBe(true);
                expect(sync.partySpeaksHiding()).toBe(false);
                session.presence = [presence(HIGH), presence('yyy-old', 'old')];
                expect(sync.partySpeaksHiding()).toBe(false);
            });

            it('two new builds still hold each other to the scene', async () => {
                startFloor(LOW);
                const floor: FloorSimState = { ...initialFloorState(1, LOW), seq: 5, scene: scene('battle') };
                const healed = sync.resync();
                session.onSnapshot!(floor, LOW);
                await healed;
                const asked = session.snapshotRequests;
                // The host is still in the intro: a guest in the battle is a split.
                const hostFloor = { ...floor, scene: scene('intro', 4) };
                session.onFloorEvent!({ seq: 5, floor: 1, body: { kind: 'stateHash', hash: floorStateHash(hostFloor) } }, LOW);
                expect(session.snapshotRequests).toBe(asked + 1);
            });
        });
    });
});
