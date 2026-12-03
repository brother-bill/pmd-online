vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { MockInstance } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import type { EntityAction, EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import {
    type CoopClient,
    FIGHT,
    GUEST,
    HOST,
    type Policy,
    SPAWNS,
    coopClient,
    waitUntilRound,
} from '../../../../testing/coop-client.harness';

/**
 * Owner playtest 2026-10-06: two players, healthy network, the screens went
 * out of sync and the HOST could not move at all. The host had been slowed
 * and immobilized shortly before.
 *
 * Two real clients on one fake wire, each with a real turn engine wired to
 * its FloorSync exactly the way `DungeonScene` wires them (turn gate, mirror
 * of committed actions, world ticks, rebase, desync). The host carries the
 * statuses; the guest acts normally. Every case drives several rounds and
 * then asserts the one thing the owner lost: both clients agree on the round,
 * every engine ran exactly one world tick per round, and the host can act.
 */

describe('co-op rounds while the host carries a turn-skipping status (owner playtest 2026-10-06)', () => {
    let net: FakeNet;
    let clients: CoopClient[];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
    });

    async function settle(passes = 6): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    function pair(
        rounds: number,
        hostPolicy: Policy = waitUntilRound(rounds),
        floor?: { spawns: typeof SPAWNS; fight: typeof FIGHT },
    ) {
        const host = coopClient(net, HOST, GUEST, hostPolicy, floor);
        const guest = coopClient(net, GUEST, HOST, waitUntilRound(rounds), floor);
        clients.push(host, guest);
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        return { host, guest };
    }

    /** The invariant the owner lost, asserted after every scenario. */
    function expectInLockstep(host: CoopClient, guest: CoopClient): void {
        expect(host.sync.desync()).toBeNull();
        expect(guest.sync.desync()).toBeNull();
        expect(host.tickErrors).toEqual([]);
        expect(guest.tickErrors).toEqual([]);
        expect(guest.sync.round()).toBe(host.sync.round());
        expect(host.ticks()).toBe(host.sync.round());
        expect(guest.ticks()).toBe(guest.sync.round());
    }

    it('baseline: both waiting, rounds advance in lockstep', async () => {
        const { host, guest } = pair(4);
        await settle();
        expect(host.sync.round()).toBe(4);
        expectInLockstep(host, guest);
    });

    it('host slowed to half speed for several rounds', async () => {
        const { host, guest } = pair(6);
        host.player.stats.travelSpeed = 0.5;
        await settle(12);
        expect(host.sync.round()).toBe(6);
        expectInLockstep(host, guest);
    });

    it('host immobilized for several rounds, then free again', async () => {
        const { host, guest } = pair(6);
        host.player.statuses.push({ type: 'immobilized', turnsLeft: 4 });
        await settle(12);
        expect(host.player.statuses).toEqual([]);
        expect(host.sync.round()).toBe(6);
        expectInLockstep(host, guest);
    });

    it('host asleep for several rounds', async () => {
        const { host, guest } = pair(6);
        host.player.statuses.push({ type: 'sleep', turnsLeft: 4 });
        await settle(12);
        expect(host.player.statuses).toEqual([]);
        expect(host.sync.round()).toBe(6);
        expectInLockstep(host, guest);
    });

    it('host slowed AND immobilized at once', async () => {
        const { host, guest } = pair(8);
        host.player.stats.travelSpeed = 0.5;
        host.player.statuses.push({ type: 'immobilized', turnsLeft: 3 });
        await settle(14);
        expect(host.player.statuses).toEqual([]);
        expect(host.sync.round()).toBe(8);
        expectInLockstep(host, guest);
    });

    it('a status expiring on the round a world tick arrives, with the host at its prompt', async () => {
        // The host never answers its prompt by itself: the world tick that
        // ends its sleep lands while its input is up.
        let hostNext: EntityAction | null = null;
        const { host, guest } = pair(5, () => {
            const next = hostNext;
            hostNext = null;
            return next;
        });
        await settle(1);
        expect(host.prompting()).toBe(true);
        // Put to sleep at its prompt (an enemy's Hypnosis on the world tick).
        host.player.statuses.push({ type: 'sleep', turnsLeft: 2 });
        host.engine['playerAdapter'].tickIdleWait();
        await settle(8);
        expect(host.player.statuses).toEqual([]);
        expect(host.prompting()).toBe(true);
        expectInLockstep(host, guest);
        const before = host.sync.round();
        hostNext = { type: 'wait' };
        // Close the open prompt; the engine re-prompts and takes `hostNext`.
        host.engine['playerAdapter'].tickIdleWait();
        await settle(4);
        expect(host.sync.round()).toBe(before + 1);
        expectInLockstep(host, guest);
    });

    /** The guest fights across the floor; the host is out of danger (free roam). */
    const APART = {
        spawns: [
            { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: GUEST, pos: { x: 30, y: 30 }, roomIndex: 1 },
        ],
        fight: { ...FIGHT, pos: { x: 31, y: 30 } },
    };

    it('host immobilized in free roam while the guest fights', async () => {
        const { host, guest } = pair(6, undefined, APART);
        host.player.statuses.push({ type: 'immobilized', turnsLeft: 4 });
        await settle(12);
        expect(host.player.statuses).toEqual([]);
        expectInLockstep(host, guest);
    });

    it('host slowed and asleep in free roam while the guest fights', async () => {
        const { host, guest } = pair(6, undefined, APART);
        host.player.stats.travelSpeed = 0.5;
        host.player.statuses.push({ type: 'sleep', turnsLeft: 3 });
        await settle(12);
        expect(host.player.statuses).toEqual([]);
        expectInLockstep(host, guest);
    });
});

describe('a co-op desync is never a silent freeze (owner playtest 2026-10-06)', () => {
    let net: FakeNet;
    let clients: CoopClient[];
    /** Both clients wait at every prompt until the floor reaches this round. */
    let target: number;
    const policy: Policy = now => (now < target ? { type: 'wait' } : null);
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
        vi.useFakeTimers();
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        net = new FakeNet();
        clients = [];
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
        consoleError.mockRestore();
    });

    async function settle(passes = 6): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    /** Play to round 3, both clients at their prompts. */
    async function pairAtRound3() {
        target = 3;
        const host = coopClient(net, HOST, GUEST, policy);
        const guest = coopClient(net, GUEST, HOST, policy);
        clients.push(host, guest);
        await settle();
        expect(host.sync.round()).toBe(3);
        expect(guest.sync.round()).toBe(3);
        return { host, guest };
    }

    /** Let both clients play on to `round`. */
    async function playTo(round: number, ...players: CoopClient[]): Promise<void> {
        target = round;
        for (const client of players) client.engine['playerAdapter'].tickIdleWait();
        await settle(14);
    }

    it('a guest engine one round behind its floor resyncs from the host and plays on', async () => {
        const { host, guest } = await pairAtRound3();
        // The suspect from the playtest: the engine's ledger one round off
        // the floor's. The next roundAdvanced (4) reads as "expected 3".
        guest.engine.rebaseExternalRound(2);
        await playTo(6, host, guest);

        expect(guest.desyncs).toHaveLength(1);
        expect(guest.desyncs[0]).toContain('World round gap: expected 3, received 4');
        expect(guest.resyncs).toEqual([true]);
        expect(guest.rejoinOffered()).toBe(false);
        expect(guest.sync.desync()).toBeNull();
        expect(guest.engine.roundDiagnostics().roundGap).toBeNull();
        expect(host.sync.round()).toBe(6);
        expect(guest.sync.round()).toBe(6);
        expect(host.desyncs).toEqual([]);
        // The game half of the co-op report says what happened.
        expect(guest.sync.roundDiagnostics()).toMatchObject({
            hostId: HOST,
            hosting: false,
            round: 6,
            desync: null,
            lastDesync: expect.stringContaining('World round gap'),
            resyncing: false,
            engine: { state: 'running', lastProcessedRound: 6, roundGap: null },
        });
    });

    it('a HOST engine one round behind its own floor re-anchors and keeps the floor moving', async () => {
        const { host, guest } = await pairAtRound3();
        host.engine.rebaseExternalRound(2);
        await playTo(6, host, guest);

        expect(host.desyncs).toHaveLength(1);
        expect(host.desyncs[0]).toContain('World round gap');
        expect(host.resyncs).toEqual([true]);
        expect(host.rejoinOffered()).toBe(false);
        expect(host.sync.desync()).toBeNull();
        expect(host.sync.round()).toBe(6);
        expect(guest.sync.round()).toBe(6);
        expect(guest.desyncs).toEqual([]);
        expect(host.sync.roundDiagnostics()).toMatchObject({
            hostId: HOST,
            hosting: true,
            engine: { lastProcessedRound: 6, roundGap: null },
        });
    });

    it('a resync the host never answers times out into the Rejoin offer', async () => {
        const { host, guest } = await pairAtRound3();
        host.session.onSnapshotRequest = undefined;
        guest.sync['failDesync']('scene-replay', 'forged for the spec');
        await vi.advanceTimersByTimeAsync(0);

        expect(guest.sync.desync()).toBeNull();
        expect(guest.sync.roundDiagnostics()?.resyncing).toBe(true);
        expect(guest.sync.myTurn()).toBe(false);

        await vi.advanceTimersByTimeAsync(BALANCE.floorResyncTimeoutMs);
        net.flush();
        expect(guest.resyncs).toEqual([false]);
        expect(guest.sync.desync()).toContain('did not arrive in time');
        expect(guest.rejoinOffered()).toBe(true);
        expect(guest.sync.myTurn()).toBe(false);
    });

    it('a second desync on the same floor offers the rejoin instead of resyncing again', async () => {
        const { host, guest } = await pairAtRound3();
        guest.engine.rebaseExternalRound(2);
        await playTo(5, host, guest);
        expect(guest.resyncs).toEqual([true]);

        guest.engine.rebaseExternalRound(3);
        await playTo(7, host, guest);
        expect(guest.desyncs).toHaveLength(2);
        expect(guest.resyncs).toEqual([true]);
        expect(guest.rejoinOffered()).toBe(true);
        expect(guest.sync.roundDiagnostics()?.desync).toContain('World round gap');
    });
});

/**
 * Reported on PR #670 (ticket #1567): on a non-host screen an enemy's
 * status was applied but never ran out. Only the floor host ticks enemy
 * statuses (a puppet's tick would drift host-owned HP), so the sleep, the
 * hold, the paralysis stayed on the guest's copy — badge and all — long
 * after the host's had worn off. The host now sends what came off at its
 * round end (`enemyEffectSet.ended`), and the guest drops exactly that.
 */
describe('co-op: an enemy status wears off on every screen, not just the host\'s', () => {
    let net: FakeNet;
    let clients: CoopClient[];
    let target: number;
    const policy: Policy = now => (now < target ? { type: 'wait' } : null);

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
    });

    async function settle(passes = 6): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    /** Host and guest at round 1, each with its own copy of the enemy. */
    async function pairWithEnemy() {
        target = 1;
        const floor = { spawns: SPAWNS, fight: FIGHT };
        const host = coopClient(net, HOST, GUEST, policy, floor, { enemy: true });
        const guest = coopClient(net, GUEST, HOST, policy, floor, { enemy: true });
        clients.push(host, guest);
        await settle();
        expect(host.sync.isHosting()).toBe(true);
        expect(host.sync.round()).toBe(1);
        return { host, guest };
    }

    async function playTo(round: number, ...players: CoopClient[]): Promise<void> {
        target = round;
        for (const client of players) client.engine['playerAdapter'].tickIdleWait();
        await settle(14);
    }

    /** Lay the same status on both copies, the way a replicated Hypnosis does. */
    function inflict(host: CoopClient, guest: CoopClient, status: EntityStatus): void {
        host.enemy!.statuses = [{ ...status }];
        guest.enemy!.statuses = [{ ...status }];
    }

    const types = (client: CoopClient) => (client.enemy!.statuses ?? []).map(s => s.type);
    const logged = (client: CoopClient, key: string) =>
        client.log.mock.calls.filter(call => JSON.stringify(call).includes(key)).length;

    it('a sleep that runs out on the host is gone from the guest\'s copy too', async () => {
        const { host, guest } = await pairWithEnemy();
        inflict(host, guest, { type: 'sleep', turnsLeft: 3 });

        // Two ticks in: still asleep everywhere, and the guest never counted.
        await playTo(3, host, guest);
        expect(types(host)).toEqual(['sleep']);
        expect(types(guest)).toEqual(['sleep']);
        expect(guest.enemy!.statuses![0].turnsLeft).toBe(3);

        await playTo(6, host, guest);
        expect(types(host)).toEqual([]);
        expect(types(guest)).toEqual([]);
        // The host sent it once, as its own report; the guest said so once.
        const ended = host.session.sent.filter(
            event => event.body.kind === 'enemyEffectSet' && event.body.ended,
        );
        expect(ended.map(event => event.body)).toEqual([
            { kind: 'enemyEffectSet', enemyId: FIGHT.enemyId, byPeerId: HOST, ended: ['sleep'] },
        ]);
        expect(logged(guest, 'dungeon.log.status.sleep.expired')).toBe(1);
        expect(logged(host, 'dungeon.log.status.sleep.expired')).toBe(1);
        expect(guest.enemy!.updateStatusIndicator).toHaveBeenLastCalledWith([]);
        expect(host.sync.desync()).toBeNull();
        expect(guest.sync.desync()).toBeNull();
    });

    it('a hold and a paralysis end on the guest the round they end on the host', async () => {
        const { host, guest } = await pairWithEnemy();
        host.enemy!.statuses = [
            { type: 'immobilized', turnsLeft: 2 },
            { type: 'paralysis', turnsLeft: 4 },
        ];
        guest.enemy!.statuses = host.enemy!.statuses.map(s => ({ ...s }));

        await playTo(3, host, guest);
        expect(types(host)).toEqual(['paralysis']);
        expect(types(guest)).toEqual(['paralysis']);

        await playTo(5, host, guest);
        expect(types(host)).toEqual([]);
        expect(types(guest)).toEqual([]);
    });

    it('a status that came off and went back on within the round is not sent', async () => {
        const { host, guest } = await pairWithEnemy();
        inflict(host, guest, { type: 'sleep', turnsLeft: 9 });
        // Woken by a hit and put straight back to sleep before the round ends.
        host.engine.statusEngine.cure(host.enemy!, 'sleep');
        host.enemy!.statuses!.push({ type: 'sleep', turnsLeft: 9 });

        await playTo(2, host, guest);
        expect(types(host)).toEqual(['sleep']);
        expect(types(guest)).toEqual(['sleep']);
        expect(host.session.sent.some(e => e.body.kind === 'enemyEffectSet')).toBe(false);
    });

    it('the guest never reports an expiry of its own', async () => {
        const { host, guest } = await pairWithEnemy();
        inflict(host, guest, { type: 'sleep', turnsLeft: 2 });
        // A cure on the guest's copy (a puppet) is not the host's to hear about.
        guest.engine.statusEngine.cure(guest.enemy!, 'sleep');

        await playTo(4, host, guest);
        expect(guest.session.sent.some(e => e.body.kind === 'enemyEffectSet')).toBe(false);
        expect(guest.session.intentsSent.some(e => e.intent.kind === 'enemyEffect')).toBe(false);
        expect(types(host)).toEqual([]);
    });
});
