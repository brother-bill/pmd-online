vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { FloorAdoption } from '../../multiplayer/services/floor-sync.service';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';
import type { JobEvidence } from '../lib/missions/job-evidence';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonScene } from './dungeon.scene';

/**
 * A job of ours that the party says is done (doc 100 §4.8), over two or three
 * real `FloorSyncService`s on one fake wire: the owner's scene settles it only
 * when its own floor shows it, a teammate's honest finish always counts, and
 * one it could not confirm can still be finished. The rules themselves are
 * `lib/missions/job-evidence.spec.ts`.
 */

const FLOOR = 3;
const MATE = 'aaa-mate';
const OWNER = 'bbb-owner';
const THIRD = 'ccc-third';
const CLIENT = { x: 12, y: 12 };
const BESIDE = { x: 11, y: 12 };

const job = (over: Partial<Mission>): Mission => ({
    id: 'job', kind: 'daily', type: 'rescue', dungeonId: 'not-a-registry-dungeon', targetFloor: FLOOR,
    client: 'Pichu', target: 'Pichu', difficulty: 1, reward: { money: 100, rp: 10 }, ...over,
});
const OUTLAW = { enemyId: 'outlaw-job', pos: { x: 8, y: 8 }, dir: 'down', species: 'Zubat', level: 12, shiny: false };

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);
const jobsOf = (scene: object) =>
    (DungeonScene as unknown as { jobs(scene: object): JobEvidence }).jobs(scene);

let started: FloorSyncService[] = [];

/** A party on the job's floor; `OWNER` is the client under test, and `MATE` hosts. */
function party(mission: Mission, ids: string[] = [MATE, OWNER]) {
    const net = new FakeNet();
    const clients = new Map(ids.map(id => [id, net.client(id)]));
    const begin = (id: string, joining = false) => {
        const { session, sync } = clients.get(id)!;
        session.presence = ids.filter(other => other !== id).map(other => dungeonPresence(other, FLOOR));
        sync.startFloor(FLOOR, undefined, { missionIds: [mission.id], joiningInProgress: joining });
        started.push(sync);
        if (id === OWNER) wire();
        if (joining) return;
        sync.seedExpectedPeers(ids.map((peerId, i) => ({ peerId, pos: { x: 1 + i, y: 1 }, roomIndex: 0 })));
        if (mission.type === 'defeat-outlaw' || mission.variant === 'bodyguard') sync.seedFloorEnemies([OUTLAW]);
    };

    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.jumpToFloor(FLOOR);
    const completeMission = vi.fn().mockResolvedValue(true);
    const clearMissionClient = vi.fn();
    const queue = vi.fn();
    const sync = clients.get(OWNER)!.sync;
    const hasClient = mission.type === 'rescue' || mission.type === 'deliver-item';
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        activeMissions: [{ mission, doc: { id: mission.id, status: 'accepted', progress: {} } }],
        sharedMissionsDone: new Set<string>(),
        missionClientTiles: new Map(hasClient ? [[mission.id, { ...CLIENT }]] : []),
        missionClientSprites: new Map(),
        settledMissionItemClaims: new Map<string, object>(),
        entityGrid: { getAllAllies: () => [] },
        turnEngine: {
            getAllEnemies: () => [], findEnemyBody: () => undefined,
            afterHitLands: (fn: () => void) => fn(), sendEscortHome: () => undefined,
        },
        dungeonState: { clearMissionClient }, dungeonTurnStore: store,
        run: { hasUnaskedRecruits: () => false, runSeed: () => 1 },
        time: { now: 0 }, afterMs: (_ms: number, fn: () => void) => fn(),
        session: { selfId: OWNER, isActive: () => true, peers: () => [] },
        floorSync: sync, saveService: { completeMission },
        reconcileReplicatedEscorts: async () => undefined, stepOffOccupiedSpawn: () => undefined,
        takeRememberedSpot: () => undefined,
        trans: { instant: (key: string) => key },
    });
    Object.defineProperty(scene, 'requestLeave', { value: { queue } });
    /** `startMultiplayerFloor`'s wiring: `startFloor` clears what an earlier floor set. */
    const wire = () => {
        sync.onMissionCompleted = (missionId, by) => void call(scene, 'partySaysJobDone', missionId, by);
        sync.onPeerStepped = (_peer, to) => jobsOf(scene).memberStepped(to, [mission.id]);
        sync.onFloorAdopted = (state: FloorSimState, reason: FloorAdoption) =>
            void call(scene, 'adoptSharedFloor', state, reason);
    };
    const at = (id: string) => clients.get(id)!.sync;
    return {
        net, clients, scene, sync, begin, at, completeMission, clearMissionClient, queue,
        start: () => { for (const id of ids) begin(id); net.flush(); },
        walk: (id: string, to: { x: number; y: number }) => { at(id).reportMove(to, 0, 1); net.flush(); },
        report: (id: string) => { at(id).reportMissionCompleted(mission.id); net.flush(); },
        /** The scene's per-frame look at what it could not confirm. */
        frame: () => call(scene, 'settleDoubtedJobs'),
        /** Our own leader satisfies the client. */
        reach: () => { jobsOf(scene).clientReached(mission.id); sync.reportMissionCompleted(mission.id); net.flush(); },
        status: () => (scene as unknown as { activeMissions: { doc: { status: string } }[] }).activeMissions[0].doc.status,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const sync of started) sync.stopFloor();
    started = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('a teammate finishes our job', () => {
    it.each(['rescue', 'deliver-item'] as const)('%s: they reach the client, and it is ours to be paid for', type => {
        const h = party(job({ type }));
        h.start();
        h.walk(MATE, BESIDE);
        h.report(MATE);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
        expect(h.clearMissionClient).toHaveBeenCalledWith(CLIENT.x, CLIENT.y);
        expect(h.queue).toHaveBeenCalledWith('done', 'job');
        expect(h.status()).toBe('completed');
    });

    it('defeat-outlaw: their knockout counts', () => {
        const h = party(job({ type: 'defeat-outlaw', target: 'Zubat' }));
        h.start();
        h.at(MATE).reportEnemyDefeated(OUTLAW.enemyId);
        h.report(MATE);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { defeated: true });
    });

    it('escort: the client we walked here with has arrived, whoever says so first', () => {
        const h = party(job({ type: 'escort', target: undefined }));
        h.start();
        jobsOf(h.scene).escortArrived('job');
        h.report(MATE);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { escorted: true });
    });

    it('bodyguard: they beat the attacker', () => {
        const h = party(job({ type: 'escort', variant: 'bodyguard', target: 'Zubat' }));
        h.start();
        h.at(MATE).reportEnemyDefeated(OUTLAW.enemyId);
        h.report(MATE);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { escorted: true });
    });

    it('treasure hunt: they carried out the box the floor gave them', () => {
        const h = party(job({ type: 'find-item', variant: 'treasure-hunt', target: 'deluxe_box' }));
        h.start();
        (h.scene as { settledMissionItemClaims: Map<string, object> }).settledMissionItemClaims
            .set('job', { recipientPeerId: MATE });
        h.report(MATE);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { found: true });
    });
});

describe('a job reported done that our floor does not show', () => {
    it.each([
        ['rescue', { type: 'rescue' }],
        ['deliver-item', { type: 'deliver-item', target: 'oran_berry' }],
        ['escort', { type: 'escort', target: undefined }],
        ['find-item', { type: 'find-item', target: 'oran_berry' }],
        ['treasure hunt', { type: 'find-item', variant: 'treasure-hunt', target: 'deluxe_box' }],
    ] as [string, Partial<Mission>][])('%s: nothing is written and the job stays open', (_name, over) => {
        const h = party(job(over));
        h.start();
        h.report(MATE);
        h.frame();
        expect(h.sync.isHosting()).toBe(false);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.clearMissionClient).not.toHaveBeenCalled();
        expect(h.queue).not.toHaveBeenCalled();
        expect(h.status()).toBe('accepted');
    });

    it('defeat-outlaw: the host does not order it while the outlaw stands', () => {
        const h = party(job({ type: 'defeat-outlaw', target: 'Zubat' }));
        h.start();
        const said = vi.fn();
        h.sync.onMissionCompleted = said;
        h.report(OWNER);
        expect(said).not.toHaveBeenCalled();
        expect(h.completeMission).not.toHaveBeenCalled();
        h.at(MATE).reportEnemyDefeated(OUTLAW.enemyId);
        h.report(MATE);
        expect(said).toHaveBeenCalledTimes(1);
    });

    it('can still be finished by our own leader, though the host orders a job only once', () => {
        const h = party(job({}));
        h.start();
        h.report(MATE);
        h.reach();
        h.frame();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
        h.frame();
        expect(h.completeMission).toHaveBeenCalledTimes(1);
    });

    it('can still be finished by a teammate who walks up to the client', () => {
        const h = party(job({}));
        h.start();
        h.report(MATE);
        h.walk(MATE, BESIDE);
        h.frame();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });

    it("a teammate's own job is only ticked off, as before", () => {
        const h = party(job({}));
        Object.assign(h.scene, { activeMissions: [{ mission: job({}), doc: null }] });
        h.start();
        h.report(MATE);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect((h.scene as { sharedMissionsDone: Set<string> }).sharedMissionsDone.has('job')).toBe(true);
    });
});

describe('a late joiner whose job is already done on the floor it adopts', () => {
    function joined(mission: Mission, play: (h: ReturnType<typeof party>) => void) {
        const h = party(mission);
        h.begin(MATE);
        play(h);
        h.begin(OWNER, true);
        h.net.flush();
        return h;
    }

    it('an outlaw the shared floor has down counts, and asks nobody to leave', () => {
        const h = joined(job({ type: 'defeat-outlaw', target: 'Zubat' }), p => {
            p.at(MATE).reportEnemyDefeated(OUTLAW.enemyId);
            p.report(MATE);
        });
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { defeated: true });
        expect(h.queue).not.toHaveBeenCalled();
    });

    it('a rescue it never saw stays open, with its client standing, and can be finished', () => {
        const h = joined(job({}), p => {
            p.walk(MATE, BESIDE);
            p.report(MATE);
            p.walk(MATE, { x: 30, y: 30 });
        });
        h.frame();
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.clearMissionClient).not.toHaveBeenCalled();
        h.reach();
        h.frame();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });

    it('a rescue whose rescuer still stands at the client counts', () => {
        const h = joined(job({}), p => {
            p.walk(MATE, BESIDE);
            p.report(MATE);
        });
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });
});

describe('the host changes mid-floor', () => {
    /** `MATE` is gone; `OWNER` has the lowest id left and takes the floor. */
    function hostLeaves(h: ReturnType<typeof party>) {
        for (const id of [OWNER, THIRD]) {
            const client = h.clients.get(id)!;
            client.session.presence = client.session.presence.filter(peer => peer.peerId !== MATE);
        }
        h.at(OWNER).reevaluateHost();
        h.net.flush();
        h.at(THIRD).reevaluateHost();
        h.net.flush();
        expect(h.at(OWNER).isHosting()).toBe(true);
    }

    it('a teammate finishing our job under the new host counts', () => {
        const h = party(job({}), [MATE, OWNER, THIRD]);
        h.start();
        hostLeaves(h);
        h.walk(THIRD, BESIDE);
        h.report(THIRD);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });

    it('what we saw under the old host still counts under the new one', () => {
        const h = party(job({}), [MATE, OWNER, THIRD]);
        h.start();
        h.walk(THIRD, BESIDE);
        h.walk(THIRD, { x: 30, y: 30 });
        hostLeaves(h);
        h.report(THIRD);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });

    it('a job the old host left unconfirmed can still be finished', () => {
        const h = party(job({}), [MATE, OWNER, THIRD]);
        h.start();
        h.report(MATE);
        hostLeaves(h);
        h.frame();
        expect(h.completeMission).not.toHaveBeenCalled();
        h.walk(THIRD, BESIDE);
        h.frame();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith('job', { reached: true });
    });
});
