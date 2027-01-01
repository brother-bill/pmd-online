vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { SILENT_MP_EVENT_LOG } from '../../../../testing/mp-event-log.fake';
import { type CoopClient, FIGHT, GUEST, HOST, SPAWNS, coopClient } from '../../../../testing/coop-client.harness';
import type { FloorDesyncFacts } from '../lib/floor-desync';

/**
 * Party floors stopped and resynced over and over in production (error
 * reports of build 2026.12.27: 12 of 24 party sessions, one of them 13 times
 * in 26 minutes). Each case here is a way an ordinary party reached
 * `FloorSyncService.failDesync`, or played on out of step without reaching
 * it, reproduced on real clients (FloorSync and a turn engine each) on one
 * fake wire. Each failed before its fix (the swept guest by playing on alone
 * without end), but for the last, which holds an older build's messages.
 */

const THIRD = 'ccc-third';
const ALL_SPAWNS = [...SPAWNS, { peerId: THIRD, pos: { x: 7, y: 6 }, roomIndex: 0 }];

describe('what an ordinary party used to lose its floor over', () => {
    let net: FakeNet;
    let clients: CoopClient[];
    /** The round each player waits up to. */
    const caps = new Map<string, number>();
    let noted: (FloorDesyncFacts & { round: unknown })[];
    let resynced: unknown[][];

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const log = (SILENT_MP_EVENT_LOG as { useValue: Record<'noteFloorDesync' | 'noteFloorResync', (...args: never[]) => void> }).useValue;
        noted = [];
        resynced = [];
        vi.spyOn(log, 'noteFloorDesync').mockImplementation(((_kind: string, round: number, _host: unknown, why: FloorDesyncFacts) => {
            if (why) noted.push({ ...why, round });
        }) as never);
        vi.spyOn(log, 'noteFloorResync').mockImplementation(((...args: unknown[]) => void resynced.push(args)) as never);
        net = new FakeNet();
        clients = [];
        caps.clear();
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    const on = (...ids: string[]) => ids.map(id => dungeonPresence(id, 1));

    /** `seconds` of play: each second the wire delivers and the scene's presence tick runs the election. */
    async function run(seconds: number, stepMs = 1_000): Promise<void> {
        for (let passed = 0; passed < seconds * 1_000; passed += stepMs) {
            net.flush();
            for (const client of clients) client.sync.reevaluateHost();
            net.flush();
            await vi.advanceTimersByTimeAsync(stepMs);
        }
        net.flush();
    }

    async function party(ids: string[], upTo = 3): Promise<CoopClient[]> {
        const spawns = ALL_SPAWNS.filter(spawn => ids.includes(spawn.peerId));
        for (const id of ids) {
            caps.set(id, upTo);
            const client = coopClient(net, id, ids.find(other => other !== id)!,
                round => (round < caps.get(id)! ? { type: 'wait' } : null), { spawns, fight: FIGHT });
            client.session.presence = on(...ids.filter(other => other !== id));
            clients.push(client);
        }
        await run(6, 500);
        expect(clients.map(client => client.sync.round())).toEqual(ids.map(() => upTo));
        return clients;
    }

    /** These players answer their prompts until the floor reaches `round`. */
    function play(round: number, ...players: CoopClient[]): void {
        for (const player of players) {
            caps.set(player.id, round);
            if (player.prompting()) player.engine['playerAdapter'].tickIdleWait();
        }
    }

    /** The client's next world round stands behind an open prompt until the returned call. */
    function holdRound(client: CoopClient): () => void {
        const advance = client.sync.onRoundAdvanced!;
        let release!: () => void;
        const read = new Promise<void>(resolve => { release = resolve; });
        client.sync.onRoundAdvanced = async (round, ages) => {
            await read;
            await advance(round, ages);
        };
        return release;
    }

    function expectInStep(...players: CoopClient[]): void {
        const [first, ...rest] = players;
        for (const player of players) {
            expect(player.desyncs, `${player.id} never stopped`).toEqual([]);
            expect(player.sync.desync()).toBeNull();
            expect(player.sync.roundPeers().map(peer => peer.peerId).sort()).toEqual(players.map(p => p.id).sort());
        }
        expect(players.filter(player => player.sync.isHosting())).toHaveLength(1);
        for (const other of rest) expect(other.sync.stateFingerprint()).toEqual(first.sync.stateFingerprint());
    }

    it('a guest who reads a prompt for over a minute: the host\'s word on its action is in its queue, not missing', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        const read = holdRound(guest);
        play(4, host, guest);
        await run(80);
        expect(guest.desyncs).toEqual([]);
        // Nothing was sent again either: the host had it all along.
        expect(guest.sync.intentDeliveryStats()).toMatchObject({ resends: 0, giveUps: 0 });
        read();
        await run(3);
        const round = host.sync.round();
        play(round + 2, host, guest);
        await run(10);
        expect(host.sync.round()).toBe(round + 2);
        expectInStep(host, guest);
    });

    it('an action lost for good while a prompt is open: the host\'s answer waits its turn, and the action goes again', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        const read = holdRound(guest);
        play(4, host, guest);
        await run(2);
        // Sent from behind the prompt, and every copy of it is lost.
        const send = guest.session.sendFloorIntent;
        guest.session.sendFloorIntent = () => true;
        guest.sync.reportStairsWait(true);
        await run(34);
        expect(guest.sync.intentRecovering()).toBe(true);
        guest.session.sendFloorIntent = send;
        await run(40);
        expect(guest.desyncs).toEqual([]);
        read();
        await run(8);
        expect(guest.sync.intentRecovering()).toBe(false);
        expect(host.sync.isAtStairsShared(GUEST)).toBe(true);
        expectInStep(host, guest);
    });

    it('a link that is mute for half a minute: the give-up ends with the history that heals it', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        net.cut(HOST, GUEST);
        play(4, guest);
        await run(33);
        expect(guest.sync.intentRecovering()).toBe(true);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 8);
        net.heal(HOST, GUEST);
        await run(30);
        expect(guest.sync.intentRecovering()).toBe(false);
        play(6, host, guest);
        await run(10);
        expect(host.sync.round()).toBe(6);
        expectInStep(host, guest);
    });

    it('a history request lost on the way is asked again before the wait is up', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        const ask = guest.session.requestFloorHistory;
        let asked = 0;
        guest.session.requestFloorHistory = (request, to) => { if (asked++ > 0) ask(request, to); };
        net.cut(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 9);
        net.heal(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 8);
        net.flush();
        expect(guest.sync.recovering()).toBe(true);
        await run(BALANCE.floorEventReplayTimeoutMs / 1_000);
        expect(asked).toBe(2);
        expect(guest.sync.recovering()).toBe(false);
        expectInStep(host, guest);
    });

    it('a tab put to sleep mid-recovery takes the answer it wakes up to', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        let answered = false;
        const answer = host.session.sendFloorHistoryPage;
        host.session.sendFloorHistoryPage = (page, to) => { if (answered) answer(page, to); };
        net.cut(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 9);
        net.heal(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 8);
        net.flush();
        expect(guest.sync.recovering()).toBe(true);
        // A minute passes with no timer run; then every overdue one fires.
        vi.setSystemTime(Date.now() + 60_000);
        await vi.advanceTimersByTimeAsync(BALANCE.floorEventReplayTimeoutMs);
        expect(guest.desyncs).toEqual([]);
        answered = true;
        await run(5);
        expect(guest.sync.recovering()).toBe(false);
        expectInStep(host, guest);
    });

    it('two hosts after a dropped link: the rightful host\'s events are not a gap in our own', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        net.cut(HOST, GUEST);
        host.session.presence = [];
        guest.session.presence = [];
        play(9, host);
        play(5, guest);
        await run(16);
        expect(guest.sync.isHosting()).toBe(true);
        expect(host.sync.appliedSeq()).toBeGreaterThan(guest.sync.appliedSeq() + 1);

        net.heal(HOST, GUEST);
        host.session.presence = on(GUEST);
        guest.session.presence = on(HOST);
        // The host's next events land before the guest's own presence tick.
        play(11, host);
        await vi.advanceTimersByTimeAsync(0);
        net.flush();
        await run(8);
        const round = host.sync.round();
        play(round + 2, host, guest);
        await run(12);
        expect(host.sync.round()).toBe(round + 2);
        expectInStep(host, guest);
    });

    it.each([
        ['', false],
        [', its announcement heard before the old host left our presence', true],
    ])('a new host one round behind a survivor%s: they take its floor, and their next action counts', async (_, early) => {
        const [host, second, third] = await party([HOST, GUEST, THIRD]);
        // The host's last broadcasts reach the third player only.
        net.cut(HOST, GUEST);
        const post = net.post.bind(net);
        net.post = (to, from, deliver) => {
            // …while the second player's answer still reaches the host.
            if (from === GUEST) net.heal(HOST, GUEST);
            post(to, from, deliver);
        };
        const broadcast = host.session.broadcastFloorEvents;
        host.session.broadcastFloorEvents = events => {
            for (const event of events) post(THIRD, HOST, peer => peer.onFloorEvent?.(structuredClone(event), HOST));
        };
        play(4, host, second, third);
        await run(0.5, 100);
        expect(third.sync.round()).toBe(4);
        expect(second.sync.round()).toBe(3);

        host.session.broadcastFloorEvents = broadcast;
        net.post = post;
        net.cut(HOST, GUEST);
        net.cut(HOST, THIRD);
        clients = [second, third];
        second.session.presence = on(THIRD);
        if (early) {
            // Not our host yet, so its `hostChanged` is refused.
            second.sync.reevaluateHost();
            net.flush();
            expect(third.sync.currentHostId()).toBe(HOST);
        }
        third.session.presence = on(GUEST);
        await run(8);
        play(7, second, third);
        await run(20);
        expect(second.sync.round()).toBe(7);
        expectInStep(second, third);
        await host.stop();
    });

    it('the host leaves while the guest waits on its history: the guest leads the floor it has', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        host.session.sendFloorHistoryPage = () => undefined;
        net.cut(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 9);
        net.heal(HOST, GUEST);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 8);
        net.flush();
        expect(guest.sync.recovering()).toBe(true);
        net.cut(HOST, GUEST);
        guest.session.presence = [];
        play(6, guest);
        await run(30);
        expect(guest.sync.round()).toBe(6);
        expect(guest.sync.recovering()).toBe(false);
        clients = [guest];
        expectInStep(guest);
        await host.stop();
    });

    it('the host leaves while the guest resyncs from it: our own floor is the one that is left', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        net.cut(HOST, GUEST);
        guest.sync['failDesync']('scene-replay', 'forged for the spec');
        await vi.advanceTimersByTimeAsync(0);
        guest.session.presence = [];
        play(5, guest);
        await run(20);
        expect(guest.resyncs).toEqual([true]);
        expect(guest.rejoinOffered()).toBe(false);
        expect(guest.sync.isHosting()).toBe(true);
        expect(guest.sync.round()).toBe(5);
        // It is on record: the cause, and how its resync ended.
        expect(noted).toEqual([{ cause: 'scene-replay', floor: 1, round: 3, stopped: true }]);
        expect(resynced).toEqual([['yes', expect.any(Number)]]);
        clients = [guest];
        await host.stop();
    });

    it('the host we hand our floor to leaves before it answers: we keep the floor at once, with no desync', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        net.cut(HOST, GUEST);
        guest.sync['beginHandover'](HOST);
        expect(guest.sync.isCatchingUp()).toBe(true);
        guest.session.presence = [];
        // The scene's presence tick asks nobody while the floor catches up
        // (`syncPartyPresence`): only the floor's own sweep can see this.
        await vi.advanceTimersByTimeAsync(3_000);
        expect(guest.sync.isHosting()).toBe(true);
        expect(guest.sync.isCatchingUp()).toBe(false);
        expect(noted).toEqual([]);
        clients = [guest];
        await host.stop();
    });

    it('a guest swept off the floor while its link was down takes its seat back, and is heard again', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        // Only the host notices: the guest's tab was asleep.
        net.cut(HOST, GUEST);
        host.session.presence = [];
        await run(8);
        expect(host.sync.roundPeers().map(peer => peer.peerId)).toEqual([HOST]);
        // Sent on the old count before the guest has heard any of this.
        net.heal(HOST, GUEST);
        host.session.presence = on(GUEST);
        play(4, guest);
        await run(10);
        play(host.sync.round() + 3, host, guest);
        const round = host.sync.round();
        await run(20);
        expect(host.sync.round()).toBe(round + 3);
        expect(guest.sync.intentDeliveryStats().pending).toBe(0);
        expectInStep(host, guest);
    });

    it('a host whose history does not reach back: its floor is taken without stopping ours, and it is on record', async () => {
        const [host, second, third] = await party([HOST, GUEST, THIRD]);
        net.cut(HOST, THIRD);
        net.cut(GUEST, THIRD);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 8);
        net.flush();
        // The second player resyncs, which starts its journal over, and then leads.
        second.sync['failDesync']('scene-replay', 'forged for the spec');
        await run(1, 200);
        noted.length = resynced.length = second.desyncs.length = 0;
        net.cut(HOST, GUEST);
        net.heal(GUEST, THIRD);
        clients = [second, third];
        second.session.presence = on(THIRD);
        third.session.presence = on(GUEST);
        const recovering = vi.fn();
        third.sync.onRecoveryChanged = recovering;
        await run(8);
        expect(noted).toEqual([{ cause: 'history-gone', floor: 1, round: 3, stopped: false }]);
        expect(resynced).toEqual([['yes', expect.any(Number)]]);
        expect(recovering.mock.calls).toEqual([[true], [false]]);
        play(6, second, third);
        await run(12);
        expect(second.sync.round()).toBe(6);
        expectInStep(second, third);
        await host.stop();
    });

    it('the floor\'s host drops out of a party of three: back, it takes the floor the other two went on with', async () => {
        const [host, second, third] = await party([HOST, GUEST, THIRD]);
        for (const other of [GUEST, THIRD]) net.cut(HOST, other);
        host.session.presence = [];
        second.session.presence = on(THIRD);
        third.session.presence = on(GUEST);
        play(8, second, third);
        await run(20);
        expect([second, third].map(client => client.sync.round())).toEqual([8, 8]);
        expect(host.sync.round()).toBe(3);

        for (const other of [GUEST, THIRD]) net.heal(HOST, other);
        host.session.presence = on(GUEST, THIRD);
        second.session.presence = on(HOST, THIRD);
        third.session.presence = on(HOST, GUEST);
        await run(15);
        for (const client of clients) expect(client.sync.round(), client.id).toBe(8);
        play(10, host, second, third);
        await run(10);
        expect(host.sync.round()).toBe(10);
        expect(host.sync.isHosting()).toBe(true);
        expectInStep(host, second, third);
    });

    it('a guest who reaches a detour room first is not given the floor the host is still on', async () => {
        const [host, guest] = await party([HOST, GUEST], 6);
        const room = { ...FIGHT, enemyId: 'enemy-7' };
        const enter = (client: CoopClient) => {
            const { onRoundAdvanced, onDesync, onRoundRebased, engineDiagnostics, onReplayPending } = client.sync;
            client.sync.stopFloor(true);
            client.sync.startFloor(1, undefined, { place: 1 });
            client.sync.seedExpectedPeers(SPAWNS);
            client.sync.seedFloorEnemies([room]);
            Object.assign(client.sync, { onRoundAdvanced, onDesync, onRoundRebased, engineDiagnostics, onReplayPending });
            client.engine.rebaseExternalRound(0);
        };
        const ticks = guest.ticks();
        enter(guest);
        guest.sync.reportMove({ x: 6, y: 5 }, 0);
        await run(6);
        // None of the old floor's six rounds was played out in the room.
        expect(guest.ticks()).toBe(ticks);
        expect(guest.sync.round()).toBe(0);
        expect(Object.keys(guest.sync.enemyStates())).toEqual(['enemy-7']);

        enter(host);
        play(3, host, guest);
        await run(12);
        expect(host.sync.round()).toBe(3);
        expectInStep(host, guest);
    });

    it('a player who rejoins while the party is in a detour room is let onto its floor', async () => {
        const host = coopClient(net, HOST, GUEST, () => null);
        host.session.presence = on(GUEST);
        clients.push(host);
        host.sync.startFloor(1, undefined, { place: 2 });
        host.sync.seedFloorEnemies([FIGHT]);
        host.sync.hostSetEnemyHp(FIGHT.enemyId, 5);
        const { session, sync } = net.client(GUEST);
        session.presence = on(HOST);
        // What a rejoin builds: the floor itself, never the room.
        sync.startFloor(1, undefined, { joiningInProgress: true });
        net.flush();
        expect(sync.isCatchingUp()).toBe(false);
        expect(sync.enemyStates()[FIGHT.enemyId]?.hp).toBe(5);
        sync.reportMove({ x: 4, y: 4 }, 0);
        net.flush();
        expect(host.sync.peerSharedPos(GUEST)).toEqual({ x: 4, y: 4 });
        expect(sync.peerSharedPos(GUEST)).toEqual({ x: 4, y: 4 });
        sync.stopFloor();
    });

    it('a build that does not say which part of the floor it is on is still heard', async () => {
        const [host, guest] = await party([HOST, GUEST]);
        host.session.floorPlace = undefined as never;
        guest.session.floorPlace = undefined as never;
        play(5, host, guest);
        await run(8);
        expect(guest.sync.round()).toBe(5);
        expectInStep(host, guest);
    });
});
