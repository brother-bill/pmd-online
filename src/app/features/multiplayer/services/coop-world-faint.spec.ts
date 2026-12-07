vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../shared/events';
import type { DungeonEntity, EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import { UNCREDITED_DEFEAT } from '../../dungeon/lib/turn-system/turn-engine';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import {
    type CoopClient,
    FIGHT,
    GUEST,
    HOST,
    coopClient,
    waitUntilRound,
} from '../../../../testing/coop-client.harness';

/**
 * An enemy felled by the floor's own clock, on two clients (report
 * 2026-12-07). Perish Song laid on both copies of an enemy, five rounds: the
 * host's copy fainted and left, the guest's stood at 18 HP still singing.
 * The host's world tick (`processSharedWorldPhase`) removed it without a
 * defeat report, and a guest ticks no enemy status, so nothing ever told
 * it. Poison, burn and the weather's chip had the same shape, and so did an
 * Aftermath blast's splash (left at 0 HP for the dead-sweep, which reports
 * nothing either).
 *
 * Two real clients on one fake wire (`coop-client.harness.ts`), with the
 * scene's two halves of an enemy KO wired in: the host's `ENTITY_DEFEATED`
 * becomes `reportEnemyDefeated(id, byPlayer)` (`DungeonScene`'s bus
 * handler, `byPlayer` from `wasPlayerKill`), and the ordered `enemyDefeated`
 * takes the guest's copy off the board (`takeTeammateKill`). Every case
 * asserts both boards agree, the roster that would pay is EMPTY (none of
 * these pays a solo player either: `world-faint-report.spec.ts`), and the
 * rounds stayed in lockstep.
 */

const SECOND = { ...FIGHT, enemyId: 'enemy-1', pos: { x: 8, y: 5 } };

describe('an enemy the world tick fells reaches every guest', () => {
    let net: FakeNet;
    let clients: CoopClient[];
    let reported: { entityId: string; defeatedBy: string }[];
    let unsubscribe: (() => void) | undefined;

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
        reported = [];
    });

    afterEach(async () => {
        unsubscribe?.();
        unsubscribe = undefined;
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

    /**
     * Host and guest, each with its own copy of the enemy (and of `others`),
     * waiting until round `rounds`. The bus is the process's one EventBus,
     * so the host's sync takes every report: only the floor host ticks an
     * enemy, and `reported` would show a second, guest-side one as a
     * duplicate.
     */
    function pair(rounds: number, others: (typeof FIGHT)[] = []) {
        const floor = undefined;
        const host = coopClient(net, HOST, GUEST, waitUntilRound(rounds), floor, { enemy: true, others });
        const guest = coopClient(net, GUEST, HOST, waitUntilRound(rounds), floor, { enemy: true, others });
        clients.push(host, guest);
        const onDefeated = (data: { entityId: string; defeatedBy: string }) => {
            reported.push({ ...data });
            // `DungeonScene.wasPlayerKill`: the leader's id, or an ally's.
            host.sync.reportEnemyDefeated(data.entityId, data.defeatedBy === 'player');
        };
        EventBus.on(AppEvents.ENTITY_DEFEATED, onDefeated);
        unsubscribe = () => EventBus.off(AppEvents.ENTITY_DEFEATED, onDefeated);
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        return { host, guest };
    }

    function onBothCopies(host: CoopClient, guest: CoopClient, set: (enemy: DungeonEntity) => void): void {
        set(host.enemy!);
        set(guest.enemy!);
    }

    const status = (type: EntityStatus['type'], turnsLeft = 0): EntityStatus => ({ type, turnsLeft });

    /** Gone from both boards, by one report nobody is paid for, and still in lockstep. */
    function expectFaintedEverywhere(
        host: CoopClient,
        guest: CoopClient,
        enemyId: string,
        defeatedBy: string,
    ): void {
        expect(host.engine.findEnemyBody(enemyId)).toBeUndefined();
        expect(guest.engine.findEnemyBody(enemyId)).toBeUndefined();
        expect(reported.filter(r => r.entityId === enemyId)).toEqual([{ entityId: enemyId, defeatedBy }]);
        // The host settled it itself; the guest by the ordered event, which
        // carries the EMPTY roster that pays nobody.
        expect(host.defeats).toEqual([]);
        expect(guest.defeats).toEqual([{ enemyId, byPeerId: HOST, participants: [] }]);
        expect(host.sync.isEnemyDefeatedShared(enemyId)).toBe(true);
        expect(guest.sync.isEnemyDefeatedShared(enemyId)).toBe(true);
        expect(host.sync.desync()).toBeNull();
        expect(guest.sync.desync()).toBeNull();
        expect(host.tickErrors).toEqual([]);
        expect(guest.tickErrors).toEqual([]);
        // One world tick per round on each, and the same round: the kill
        // ended the danger, so the host may close the round it fell in
        // (`roundShouldAdvance`), as a blow's kill does.
        expect(guest.sync.round()).toBe(host.sync.round());
        expect(host.ticks()).toBe(host.sync.round());
        expect(guest.ticks()).toBe(guest.sync.round());
    }

    it("Perish Song's zero (the report's own case: 3 turns, 5 rounds)", async () => {
        const { host, guest } = pair(5);
        onBothCopies(host, guest, enemy => enemy.statuses!.push(status('perishSong', BALANCE.perishSongTurns)));
        const xpBefore = host.player.stats.xp;
        await settle(12);
        expect(host.sync.round()).toBeGreaterThanOrEqual(BALANCE.perishSongTurns);
        expectFaintedEverywhere(host, guest, FIGHT.enemyId, UNCREDITED_DEFEAT.status);
        expect(host.log).toHaveBeenCalledWith(
            expect.objectContaining({ key: 'dungeon.log.combat.fainted' }),
            undefined,
        );
        // Nobody's kill: no EXP on the host's team either.
        expect(host.player.stats.xp).toBe(xpBefore);
    });

    it('poison', async () => {
        const { host, guest } = pair(3);
        onBothCopies(host, guest, enemy => {
            enemy.stats.hp = 1;
            enemy.statuses!.push(status('poison'));
        });
        await settle(10);
        expectFaintedEverywhere(host, guest, FIGHT.enemyId, UNCREDITED_DEFEAT.status);
    });

    it('burn', async () => {
        const { host, guest } = pair(5);
        onBothCopies(host, guest, enemy => {
            enemy.stats.hp = 1;
            enemy.statuses!.push(status('burn'));
        });
        await settle(12);
        expectFaintedEverywhere(host, guest, FIGHT.enemyId, UNCREDITED_DEFEAT.status);
    });

    it("the weather's chip", async () => {
        const { host, guest } = pair(3);
        // The floor's sandstorm, on both clients' clocks; only the host chips.
        for (const client of [host, guest]) client.store.tickWeather.mockReturnValue('sandstorm');
        onBothCopies(host, guest, enemy => { enemy.stats.hp = BALANCE.damagingWeatherDamage; });
        await settle(10);
        expectFaintedEverywhere(host, guest, FIGHT.enemyId, UNCREDITED_DEFEAT.weather);
        expect(host.log).toHaveBeenCalledWith(
            expect.objectContaining({ key: 'dungeon.log.weather.fainted' }),
            undefined,
        );
    });

    it("an Aftermath blast's splash (left for the dead-sweep, which reports nothing)", async () => {
        const { host, guest } = pair(4, [SECOND]);
        // The holder goes down on the host and blasts its neighbor, at 1 HP
        // on both copies. The sweep takes the neighbor off the host's board
        // next enemy phase; the report is what reaches the guest.
        onBothCopies(host, guest, enemy => { enemy.stats.ability = 'Aftermath'; });
        host.others[0].stats.hp = 1;
        guest.others[0].stats.hp = 1;
        await settle(1);
        expect(host.engine.applyAftermath(host.enemy!)).toBeGreaterThan(0);
        await settle(10);
        expectFaintedEverywhere(host, guest, SECOND.enemyId, UNCREDITED_DEFEAT.aftermath);
        // The holder itself was not felled here, and stands on both.
        expect(host.engine.findEnemyBody(FIGHT.enemyId)).toBeDefined();
        expect(guest.engine.findEnemyBody(FIGHT.enemyId)).toBeDefined();
    });

    it('an enemy that survives its tick is not reported', async () => {
        const { host, guest } = pair(3);
        onBothCopies(host, guest, enemy => enemy.statuses!.push(status('perishSong', 10)));
        await settle(10);
        expect(reported).toEqual([]);
        expect(host.engine.findEnemyBody(FIGHT.enemyId)).toBeDefined();
        expect(guest.engine.findEnemyBody(FIGHT.enemyId)).toBeDefined();
    });
});
