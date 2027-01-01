vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FLOOR_SWEEP_INTERVAL_MS, SWEEP_STRIKES_OTHER_FLOOR } from '../lib/protocol';
import type { FloorSyncService } from './floor-sync.service';

/**
 * One party, two dungeons (player report 2026-12-31: "can't move while
 * another player is in combat", with "waiting for…" and no countdown).
 *
 * A member may set out alone while the party is underground (doc 50 §7a.5).
 * Presence finds a floor by its number, so floor sync seated that member on
 * every floor the others built and elected them host of it. They never
 * answered: an action was held for the arrival grace (30s) and then the
 * sweep, with no clock, because a clock needs two players on the floor.
 */
describe('FloorSyncService: a teammate out in another dungeon', () => {
    const LOW = 'aaa';
    const HIGH = 'bbb';
    const OURS = 'far-amp-plains';
    const THEIRS = 'tiny-woods';
    const FLOOR = 20;
    const SEATS = [
        { peerId: LOW, pos: { x: 5, y: 5 }, roomIndex: 0 },
        { peerId: HIGH, pos: { x: 6, y: 5 }, roomIndex: 0 },
    ];
    /** In combat range of both seats: the round waits for everyone on the roster. */
    const FIGHT = [{ enemyId: 'enemy-0', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }];

    type Client = ReturnType<FakeNet['client']>;
    let net: FakeNet;
    let clients: FloorSyncService[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(() => {
        for (const sync of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    const at = (peerId: string, floor: number, dungeonId?: string) =>
        ({ ...dungeonPresence(peerId, floor), ...(dungeonId === undefined ? {} : { dungeonId }) });

    /** Build `floor` the way the scene does: everyone underground has a seat. */
    function build(client: Client, floor: number, dungeonId: string): void {
        clients.push(client.sync);
        client.sync.startFloor(floor, undefined, { dungeonId });
        client.sync.seedExpectedPeers(SEATS);
        client.sync.seedFloorEnemies(FIGHT);
    }

    async function pass(ms: number): Promise<void> {
        for (let left = ms; left > 0; left -= 1_000) {
            await vi.advanceTimersByTimeAsync(Math.min(left, 1_000));
            net.flush();
            for (const sync of clients) sync.reevaluateHost();
            net.flush();
        }
    }

    // The teammate's id sorts below ours, then above: as the lower one they
    // were our floor's host, as the higher one only a seat in its round.
    for (const [me, mate] of [[HIGH, LOW], [LOW, HIGH]] as const) {
        for (const theirFloor of [FLOOR + 1, FLOOR]) {
            const where = theirFloor === FLOOR ? 'the same floor number' : 'another floor';
            it(`${me} plays on while ${mate} is on ${where} of another dungeon`, async () => {
                const mine = net.client(me);
                const theirs = net.client(mate);
                mine.session.presence = [at(mate, theirFloor, THEIRS)];
                theirs.session.presence = [at(me, FLOOR, OURS)];
                build(mine, FLOOR, OURS);
                build(theirs, theirFloor, THEIRS);
                net.flush();

                for (const { sync } of [mine, theirs]) {
                    expect(sync.isHosting()).toBe(true);
                    expect(sync.roundPeers()).toHaveLength(1);
                }
                for (let round = 1; round <= 3; round++) {
                    mine.sync.submitIntent({ kind: 'wait' });
                    net.flush();
                    expect(mine.sync.round(), 'our round closes on our own action').toBe(round);
                    expect(mine.sync.myTurn()).toBe(true);
                    await pass(1_000);
                }
                // Nothing of ours played into their floor, nor theirs into ours.
                expect(theirs.sync.round()).toBe(0);
                theirs.sync.submitIntent({ kind: 'wait' });
                net.flush();
                expect(theirs.sync.round()).toBe(1);
                expect(mine.sync.round()).toBe(3);
                expect(mine.session.snapshotRequests + theirs.session.snapshotRequests).toBe(0);
            });
        }
    }

    it('a walk sent from another dungeon on our floor number seats nobody', () => {
        const mine = net.client(LOW);
        mine.session.presence = [at(HIGH, FLOOR, THEIRS)];
        build(mine, FLOOR, OURS);
        // A build from before this fix takes us for its host, and tells us its steps.
        mine.session.onFloorIntent!(
            { from: HIGH, intent: { kind: 'move', to: { x: 6, y: 6 }, roomIndex: 0 }, sentAt: 0, seq: 1, floor: FLOOR },
            HIGH,
        );
        expect(mine.sync.roundPeers().map(peer => peer.peerId)).toEqual([LOW]);
    });

    it('takes a teammate off the floor when they turn up in another dungeon on its number', async () => {
        const mine = net.client(LOW);
        mine.session.presence = [at(HIGH, FLOOR, OURS)];
        build(mine, FLOOR, OURS);
        mine.sync.submitIntent({ kind: 'wait' });
        expect(mine.sync.myTurn(), 'a teammate who is here is waited for').toBe(false);

        mine.session.presence = [at(HIGH, FLOOR, THEIRS)];
        await pass(FLOOR_SWEEP_INTERVAL_MS * SWEEP_STRIKES_OTHER_FLOOR);
        expect(mine.sync.roundPeers().map(peer => peer.peerId)).toEqual([LOW]);
        expect(mine.sync.round()).toBe(1);
        expect(mine.sync.myTurn()).toBe(true);
    });

    // The turn rules for a teammate of THIS run are as they were.
    for (const [who, dungeonId] of [['of our own run', OURS], ['whose build names no dungeon', undefined]] as const) {
        it(`still waits for a teammate ${who}, on the floor and on the way to it`, async () => {
            const mine = net.client(HIGH);
            mine.session.presence = [at(LOW, FLOOR - 1, dungeonId)];
            build(mine, FLOOR, OURS);
            expect(mine.sync.hostId(), 'the floor is kept for its host while they load').toBe(LOW);
            await pass(BALANCE.floorArrivalGraceMs - 1_000);
            expect(mine.sync.isHosting()).toBe(false);

            const host = net.client(LOW);
            host.session.presence = [at(HIGH, FLOOR, dungeonId)];
            build(host, FLOOR, OURS);
            host.sync.submitIntent({ kind: 'wait' });
            expect(host.sync.myTurn()).toBe(false);
            expect([...host.sync.turnClocks().keys()], 'with their clock running').toEqual([HIGH]);
        });
    }
});
