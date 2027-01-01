vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FLOOR_SWEEP_INTERVAL_MS, SWEEP_STRIKES_GONE } from '../lib/protocol';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { SILENT_MP_EVENT_LOG } from '../../../../testing/mp-event-log.fake';
import { type CoopClient, GUEST, HOST, coopClient } from '../../../../testing/coop-client.harness';

/**
 * Launch day, 2026-12-02 (live build 2026.12.02+8dbffa2): two players on the
 * first story dungeon's boss floor, the link dropping again and again on
 * pings of 3.5 s. After a drop and the automatic rejoin the host's turn
 * banner read "Round 44 · waiting for The Team…" for good, while the guest
 * played on at turn 51 somewhere else on the floor, and the boss the host
 * saw faint never ended the floor.
 *
 * Two real clients (FloorSync plus a real turn engine each,
 * `coop-client.harness.ts`) on one fake wire whose link can be cut. A drop
 * long enough for presence to lose the teammate leaves each side hosting a
 * floor of its own: the guest elects itself and plays on alone, the host
 * sweeps the guest out and plays on alone. The link returns. What has to
 * hold after it: one floor host, one round number, every player on the same
 * tile on both screens, no desync, and rounds that go on advancing with
 * both players in them.
 */

describe('a co-op link that drops mid-round and comes back (launch day 2026-12-02)', () => {
    let net: FakeNet;
    let clients: CoopClient[];
    /** The round each client's player waits up to; raised to let a side play on. */
    const caps = new Map<string, number>();

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
        caps.clear();
        inIntro.clear();
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
    });

    /** Clients whose scene is in a boss intro or cutscene: `syncFloorProtocol` skips `reevaluateHost` for them. */
    const inIntro = new Set<string>();

    /** Each pass is one presence tick of the scene's: `reevaluateHost`, as `syncFloorProtocol` calls it. */
    async function settle(passes = 6, stepMs = BALANCE.turnGateWakeBoundMs + 400): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            for (const client of clients) if (!inIntro.has(client.id)) client.sync.reevaluateHost();
            net.flush();
            await vi.advanceTimersByTimeAsync(stepMs);
        }
        net.flush();
    }

    function pair(upTo: number): { host: CoopClient; guest: CoopClient } {
        caps.set(HOST, upTo);
        caps.set(GUEST, upTo);
        // A player answers a prompt at once, but only a few times a round: a
        // gate that never closes (a guest the host no longer seats) would
        // otherwise spin the engine forever instead of failing the case.
        const policy = (id: string) => {
            const answered = new Map<number, number>();
            return (round: number) => {
                if (round >= (caps.get(id) ?? 0)) return null;
                const times = (answered.get(round) ?? 0) + 1;
                answered.set(round, times);
                return times <= 4 ? { type: 'wait' as const } : null;
            };
        };
        const host = coopClient(net, HOST, GUEST, policy(HOST));
        const guest = coopClient(net, GUEST, HOST, policy(GUEST));
        clients.push(host, guest);
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        return { host, guest };
    }

    /** Lose the link and, after Trystero's leave, each other's presence. */
    function drop(host: CoopClient, guest: CoopClient): void {
        net.cut(HOST, GUEST);
        host.session.presence = [];
        guest.session.presence = [];
    }

    function restore(host: CoopClient, guest: CoopClient): void {
        net.heal(HOST, GUEST);
        host.session.presence = [dungeonPresence(GUEST, 1)];
        guest.session.presence = [dungeonPresence(HOST, 1)];
    }

    /** The player answers their open prompt with a wait (or the turn engine's next prompt does). */
    function letPlay(id: string, upTo: number): void {
        caps.set(id, upTo);
        const client = clients.find(c => c.id === id)!;
        // An open prompt was asked before the cap moved: close it, and the
        // engine re-prompts under the new cap.
        if (client.prompting()) client.engine['playerAdapter'].tickIdleWait();
    }

    function expectOneFloor(host: CoopClient, guest: CoopClient): void {
        expect(host.sync.desync()).toBeNull();
        expect(guest.sync.desync()).toBeNull();
        expect(host.sync.isHosting()).toBe(true);
        expect(guest.sync.isHosting()).toBe(false);
        expect(guest.sync.currentHostId()).toBe(HOST);
        expect(guest.sync.round()).toBe(host.sync.round());
        for (const id of [HOST, GUEST]) {
            const onHost = id === HOST ? host.sync.selfSharedPos() : host.sync.peerSharedPos(id);
            const onGuest = id === GUEST ? guest.sync.selfSharedPos() : guest.sync.peerSharedPos(id);
            expect(onGuest, `${id} stands on the same tile on both screens`).toEqual(onHost);
        }
        const seated = (client: CoopClient) => client.sync.roundPeers().map(peer => peer.peerId).sort();
        expect(seated(host)).toEqual([HOST, GUEST]);
        expect(seated(guest)).toEqual([HOST, GUEST]);
    }

    it('a drop long enough to lose presence: both sides play on alone, and the rejoin puts them on the floor that went further', async () => {
        const { host, guest } = pair(3);
        await settle();
        expect(host.sync.round()).toBe(3);

        drop(host, guest);
        letPlay(HOST, 6);
        letPlay(GUEST, 9);
        // Long enough for the host's presence sweep to let the guest go.
        await settle(SWEEP_STRIKES_GONE + 4, FLOOR_SWEEP_INTERVAL_MS);
        expect(guest.sync.isHosting()).toBe(true);
        expect(host.sync.round()).not.toBe(guest.sync.round());

        const furthest = Math.max(host.sync.round(), guest.sync.round());
        restore(host, guest);
        await settle(8);
        expectOneFloor(host, guest);
        expect(host.sync.round()).toBeGreaterThanOrEqual(furthest);

        // …and the round goes on with both players in it: the host is not
        // left waiting on a guest whose turns no longer reach it.
        const resumed = host.sync.round();
        letPlay(HOST, resumed + 3);
        letPlay(GUEST, resumed + 3);
        await settle(10);
        expect(host.sync.round()).toBe(resumed + 3);
        expectOneFloor(host, guest);
    });

    it('the same drop while the guest watches the boss intro: the floor heals without the scene\'s presence tick', async () => {
        const { host, guest } = pair(3);
        await settle();

        drop(host, guest);
        letPlay(HOST, 6);
        letPlay(GUEST, 9);
        await settle(SWEEP_STRIKES_GONE + 4, FLOOR_SWEEP_INTERVAL_MS);
        expect(guest.sync.isHosting()).toBe(true);

        // The intro starts as the link comes back: the guest's scene stops
        // re-running the election (`syncFloorProtocol` returns early).
        inIntro.add(GUEST);
        restore(host, guest);
        await settle(4, FLOOR_SWEEP_INTERVAL_MS);
        inIntro.delete(GUEST);
        expectOneFloor(host, guest);
    });

    it('the screenshots\' case: a short drop the guest promotes on, back during the boss intro, and the host does not wait forever', async () => {
        const { host, guest } = pair(3);
        await settle();

        // Trystero's leave reaches the guest, which elects itself at once; the
        // host's sweep needs two strikes, and the link is back before them.
        net.cut(HOST, GUEST);
        guest.session.presence = [];
        letPlay(GUEST, 6);
        await settle(2, 500);
        expect(guest.sync.isHosting()).toBe(true);
        expect(host.sync.roundPeers().map(peer => peer.peerId)).toContain(GUEST);

        // Back while the guest's scene plays the boss intro: no presence-tick
        // election there, and its presence says it is in a cutscene.
        inIntro.add(GUEST);
        net.heal(HOST, GUEST);
        guest.session.presence = [dungeonPresence(HOST, 1)];
        host.session.presence = [{ ...dungeonPresence(GUEST, 1), inCutscene: 1 }];
        letPlay(HOST, 4);
        await settle(4, FLOOR_SWEEP_INTERVAL_MS);
        expect(guest.sync.isHosting()).toBe(false);
        expect(guest.sync.round()).toBe(host.sync.round());

        // The intro never ends on the guest's side: the host's round still moves.
        const before = host.sync.round();
        letPlay(HOST, before + 1);
        // One-second steps: the fake wire delivers between steps, and a longer
        // one would let a resync's own timeout run before its answer lands.
        await settle((BALANCE.coopTurnTimeoutMs + BALANCE.partySceneWait.readerHoldMs) / 1000 + 10, 1000);
        expect(host.sync.round()).toBeGreaterThan(before);
        expect(guest.sync.round()).toBe(host.sync.round());
        expectOneFloor(host, guest);
    });

    it('a drop short enough that presence never notices: the lost events are caught up, not skipped', async () => {
        const { host, guest } = pair(3);
        await settle();

        net.cut(HOST, GUEST);
        letPlay(HOST, 5);
        letPlay(GUEST, 5);
        await settle(2, 500);
        net.heal(HOST, GUEST);
        await settle(12);
        expectOneFloor(host, guest);
        expect(host.sync.round()).toBe(5);
    });
});

describe('the trace a desync leaves (2026-12-02)', () => {
    afterEach(() => vi.useRealTimers());

    it('a hash that disagrees reports both round numbers to the event log, which breadcrumbs them', async () => {
        vi.useFakeTimers();
        const net = new FakeNet();
        const noted: unknown[][] = [];
        const log = SILENT_MP_EVENT_LOG as { useValue: { noteFloorDesync: (...args: unknown[]) => void } };
        const spy = vi.spyOn(log.useValue, 'noteFloorDesync').mockImplementation((...args) => void noted.push(args));
        const host = coopClient(net, HOST, GUEST, () => null);
        const guest = coopClient(net, GUEST, HOST, () => null);
        net.flush();
        // The guest's copy goes wrong without an event to say so.
        (guest.sync as unknown as { state: { round: number } }).state.round = 7;
        await vi.advanceTimersByTimeAsync(BALANCE.floorHashIntervalMs);
        net.flush();
        expect(noted).toContainEqual(['hash-mismatch', 7, 0]);
        spy.mockRestore();
        await host.stop();
        await guest.stop();
    });
});
