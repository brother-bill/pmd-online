vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import type { EntityAction } from '../../dungeon/lib/turn-system/entity-types';
import { PlayerEntityAdapter } from '../../dungeon/lib/turn-system/player-entity-adapter';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, SPAWNS, coopClient, waitUntilRound } from '../../../../testing/coop-client.harness';

/**
 * A guest far behind its host (player report 2026-12-22, build
 * 2026.12.22+51242ad): "I cann't move my ingame character". The report's log
 * had the guest 92 events behind on a healthy link, `catchingUp` true, and a
 * replayed round landing every 2.0 s: the bound of `awaitAnimation`, once a
 * round, on an animation that never reported its end. The host played faster
 * than that, so the backlog never drained and the guest's turn never opened.
 *
 * A second report (#7363, build 2026.12.19) had the same 2.0 s rounds, 542
 * entries behind, with no rejoin and no desync: a sped-up guest (two actions a
 * round) that fell behind in ordinary play.
 */
describe('a co-op guest many rounds behind, whose animations never complete', () => {
    /** Rounds the host plays while the guest's link is down. */
    const BACKLOG = 18;
    /** The guest stands a room away from the fight, so the host's rounds do not wait for its turns. */
    const FLOOR = {
        spawns: [SPAWNS[0], { peerId: GUEST, pos: { x: 40, y: 40 }, roomIndex: 1 }],
        fight: FIGHT,
    };
    const NEVER = () => new Promise<void>(() => undefined);
    let net: FakeNet;
    let clients: CoopClient[];
    let hostCap: number;

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
        hostCap = 0;
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
    });

    async function pass(ms: number): Promise<void> {
        for (let at = 0; at < ms; at += 50) {
            net.flush();
            await vi.advanceTimersByTimeAsync(50);
        }
        net.flush();
    }

    /** The guest's leader on its real adapter; `press` commits a turn whose animation never ends. */
    function leader() {
        const body = {
            currentGridPosition: { x: 1, y: 1 },
            direction: 'down',
            turnLocked: false,
            releaseStaleActionLock: () => false,
            face: () => undefined,
        } as { onTurnActionDecided?: (action: EntityAction) => void };
        return {
            adapter: new PlayerEntityAdapter(body as never, 'Pikachu', '0025', 10),
            press: () => body.onTurnActionDecided?.({ type: 'wait' }),
        };
    }

    /** Both clients on one floor, the guest at its prompt, a wild swinging once a round. */
    async function pair(guestSpeed = 1) {
        const guestLeader = leader();
        const host = coopClient(net, HOST, GUEST, round => waitUntilRound(hostCap)(round), FLOOR, { enemy: true });
        const guest = coopClient(net, GUEST, HOST, () => null, FLOOR, { enemy: true, leader: guestLeader.adapter });
        clients.push(host, guest);
        // `DungeonScene`'s wiring of a wild's action, and one swing a round.
        guest.sync.onEnemyActed = act =>
            act.action === 'attack'
                ? guest.engine.applyReplicatedEnemyAttack(act.enemyId, 'down', act.moveName, act.hits)
                : undefined;
        host.engine.onRoundCompleted = () =>
            host.sync.hostAnnounceEnemyAction(FIGHT.enemyId, 'attack', 'down', undefined, 'Tackle', FIGHT.pos, []);
        guest.player.stats.travelSpeed = guestSpeed;
        await pass(200);
        expect(guest.prompting()).toBe(true);
        return { host, guest, press: guestLeader.press };
    }

    /** Let the host play up to `round`. Its open prompt was asked under the old cap: closed, the engine asks again. */
    function hostPlaysTo(host: CoopClient, round: number): void {
        hostCap = round;
        host.engine['playerAdapter'].tickIdleWait?.();
    }

    /** The guest takes one turn, loses its link, and gets it back `BACKLOG` rounds later. */
    async function fallBehind() {
        const { host, guest, press } = await pair();
        guest.enemy!.executeAction = NEVER;
        press();
        await pass(200);
        net.cut(HOST, GUEST);
        hostPlaysTo(host, BACKLOG);
        await pass(1_000);
        expect(host.sync.round()).toBe(BACKLOG);
        expect(guest.sync.round()).toBeLessThan(2);
        net.heal(HOST, GUEST);
        return { host, guest };
    }

    /** Fake milliseconds until the guest holds the host's round and an open prompt. */
    async function catchUpMs(host: CoopClient, guest: CoopClient, limitMs: number): Promise<number> {
        // Any event of the host's tells the guest it is behind.
        host.sync.hostAnnounceEnemyAction(FIGHT.enemyId, 'attack', 'down', undefined, 'Tackle', FIGHT.pos, []);
        for (let ms = 0; ms < limitMs; ms += 50) {
            if (guest.sync.round() === host.sync.round() && guest.prompting() && guest.sync.myTurn()) return ms;
            await pass(50);
        }
        return Infinity;
    }

    it('catches up and is offered its turn, without paying the bound for every round', async () => {
        const { host, guest } = await fallBehind();
        const bound = guest.engine.getPacingReport().boundMs;
        const ticksBefore = guest.ticks();
        const missed = host.sync.round() - guest.sync.round();

        const ms = await catchUpMs(host, guest, 2 * BACKLOG * bound);

        // Only the last rounds, played at their own pace again, may still wait
        // on this guest's dead animations.
        expect(ms).toBeLessThanOrEqual((BALANCE.coopReplayFarBehindRounds + 2) * bound);
        // Nothing was skipped but the waiting: one world tick a missed round.
        expect(guest.ticks() - ticksBefore).toBe(missed);
        expect(guest.sync.desync()).toBeNull();
        expect(guest.tickErrors).toEqual([]);
        expect(guest.sync.stateFingerprint()?.hash).toBe(host.sync.stateFingerprint()?.hash);
        expect(guest.sync.isFarBehind()).toBe(false);
    });

    it.each([
        { lost: 'only its own swing', wilds: false, maxLag: 3 },
        { lost: 'every animation on the floor', wilds: true, maxLag: BALANCE.coopReplayFarBehindRounds + 4 },
    ])('a sped-up guest keeps up in ordinary play, no rejoin, with $lost lost (#7363)', async ({ wilds, maxLag }) => {
        const { host, guest, press } = await pair(2);
        const bound = guest.engine.getPacingReport().boundMs;
        if (wilds) guest.enemy!.executeAction = NEVER;
        // Both of its actions this round, each with an animation that never ends.
        press();
        await pass(bound + 200);
        expect(guest.sync.roundDiagnostics()?.turn.allowance).toBe(2);
        press();

        // The host plays a round every 700ms, on a link that never drops.
        let lag = 0;
        const from = host.sync.round();
        for (let round = 1; round <= 30; round++) {
            hostPlaysTo(host, from + round);
            await pass(700);
            lag = Math.max(lag, host.sync.round() - guest.sync.round());
        }
        expect(host.sync.round()).toBe(from + 30);
        expect(guest.session.historyRequests).toEqual([]);

        expect(lag).toBeLessThanOrEqual(maxLag);
        expect(await catchUpMs(host, guest, 30 * bound)).toBeLessThanOrEqual(maxLag * bound);
        expect(guest.sync.desync()).toBeNull();
        expect(guest.ticks()).toBe(host.ticks());
    });

    it('stands a body on its last tile instead of walking the whole backlog', async () => {
        const host = coopClient(net, HOST, GUEST, () => null, undefined, { enemy: true });
        const guest = coopClient(net, GUEST, HOST, () => null, undefined, { enemy: true });
        clients.push(host, guest);
        const walked: unknown[] = [];
        const warped: unknown[] = [];
        let land!: () => void;
        guest.enemy!.executeAction = action => {
            walked.push(action.targetPosition);
            return new Promise<void>(resolve => { land = resolve; });
        };
        guest.enemy!.warpTo = pos => void warped.push(pos);
        let behind = false;
        guest.engine.replayFarBehind = () => behind;

        guest.engine.applyReplicatedEnemyMove(FIGHT.enemyId, { x: 7, y: 6 }, 'down');
        guest.engine.applyReplicatedEnemyMove(FIGHT.enemyId, { x: 7, y: 7 }, 'down');
        behind = true;
        guest.engine.applyReplicatedEnemyMove(FIGHT.enemyId, { x: 7, y: 8 }, 'down');
        land();
        await pass(50);

        // The step queued behind the first walk is not walked back to.
        expect(walked).toEqual([{ x: 7, y: 6 }]);
        expect(warped).toEqual([{ x: 7, y: 8 }]);
        expect(guest.enemy!.position).toEqual({ x: 7, y: 8 });
    });

    it('is never the floor host, however much it has queued', async () => {
        const { host } = await fallBehind();
        expect(host.sync.isFarBehind()).toBe(false);
    });
});
