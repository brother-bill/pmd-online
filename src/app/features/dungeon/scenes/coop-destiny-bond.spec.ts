import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import {
    type CoopClient,
    FIGHT,
    GUEST,
    HOST,
    SPAWNS,
    coopClient,
    waitUntilRound,
} from '../../../../testing/coop-client.harness';
import { FLOOR_SEED, SHEET } from '../../../../testing/party-strike.harness';
import type { CombatSheet, FloorEventBody, ResolvedStrike } from '../../multiplayer/lib/protocol';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { EntityGrid } from '../lib/turn-system/entity-grid';
import { RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import { resolveHostedStrike } from './host-strike';

/**
 * A guest with Destiny Bond up hurts itself with its own recoil, and the
 * foe it linked takes the same damage (#7741's follow-up). The guest's strike
 * resolves on the host, whose outcome named only the bodies the strike
 * itself HIT: a foe felled by the shared damage sat at 0 HP on the host with
 * no `enemyDefeated`, so the floor's shared roster kept it for good.
 *
 * Two real clients on one fake wire (`coop-client.harness.ts`), with the
 * scene's strike halves wired in: the host resolves the guest's `strike`
 * on its own engine (`resolveHostedStrike`), and the guest writes each hit's
 * `hpAfter` onto its own copy (`landStrikeHit`).
 */

const BONDED = { ...FIGHT, enemyId: 'enemy-1', pos: { x: 8, y: 8 } };

/** On its last HP, so Take Down's recoil fells it. */
const DYING: CombatSheet = { ...SHEET, hp: 1 };

describe("a foe sharing a guest's Destiny Bond", () => {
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

    async function settle(passes: number): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    function pair() {
        const floor = { spawns: SPAWNS, fight: FIGHT };
        const opts = { enemy: true, others: [BONDED] };
        const host = coopClient(net, HOST, GUEST, waitUntilRound(4), floor, opts);
        const guest = coopClient(net, GUEST, HOST, waitUntilRound(4), floor, opts);
        clients.push(host, guest);

        const grid = (host.engine as unknown as { entityGrid: EntityGrid }).entityGrid;
        const mirror = new RemotePeerEntity(GUEST, 'Pikachu', 12, { ...SPAWNS[1].pos });
        grid.add(mirror);
        Object.assign(host.store, { addDamageTrace: vi.fn() });
        vi.spyOn(host.engine, 'isWalkable').mockReturnValue(true);
        host.sync.onStrikeIntent = (peerId, seq, intent) =>
            resolveHostedStrike(
                {
                    engine: host.engine,
                    floorSeed: FLOOR_SEED,
                    localPeerId: HOST,
                    runCap: undefined,
                    sharedPos: id => host.sync.peerSharedPos(id),
                    mirrorAt: () => mirror,
                    bystanders: () => [host.player as unknown as DungeonEntity],
                    note: () => undefined,
                },
                peerId,
                seq,
                intent,
            );

        const strikes: ResolvedStrike[] = [];
        const logged: string[] = [];
        guest.sync.onOwnStrikeResolved = (event: Extract<FloorEventBody, { kind: 'strikeResolved' }>) => {
            strikes.push(...event.strikes);
            logged.push(...event.log.map(line => line.key));
            for (const hit of event.strikes.flatMap(strike => strike.hits)) {
                if (hit.targetEnemyId === undefined || hit.hpAfter === undefined) continue;
                guest.engine.setReplicatedEnemyHp(hit.targetEnemyId, hit.hpAfter);
            }
        };
        net.flush();
        // The foe in front shrugs the blow off; only the bond can fell one.
        for (const { enemy } of [host, guest]) enemy!.stats.hp = enemy!.stats.maxHp = 500;
        return { host, guest, mirror, strikes, logged };
    }

    /** The guest's Destiny Bond on both copies, as its cast would have left it. */
    function bond(mirror: RemotePeerEntity, copies: readonly DungeonEntity[], hp: number): void {
        for (const foe of copies) {
            foe.stats.hp = hp;
            foe.statuses!.push({
                type: 'destinyBond',
                turnsLeft: BALANCE.destinyBondTurns,
                data: { sourceId: mirror.id },
            });
        }
    }

    function takeDown(guest: CoopClient, sheet: CombatSheet = DYING): void {
        const seq = guest.sync.submitStrike({
            kind: 'strike',
            moveName: 'Take Down',
            direction: 'right',
            spd: 1,
            sheet,
            hitDelayMs: 0,
            animMs: 0,
        });
        expect(seq).not.toBeNull();
        net.flush();
    }

    /** Off both boards and the shared roster, by one defeat nobody is paid for. */
    function expectFelled(host: CoopClient, guest: CoopClient, enemyId: string): void {
        expect(host.engine.findEnemyBody(enemyId)).toBeUndefined();
        expect(guest.engine.findEnemyBody(enemyId)).toBeUndefined();
        expect(host.sync.isEnemyDefeatedShared(enemyId)).toBe(true);
        expect(guest.sync.isEnemyDefeatedShared(enemyId)).toBe(true);
        const defeat = [{ enemyId, byPeerId: GUEST, participants: [] }];
        expect(host.defeats).toEqual(defeat);
        expect(guest.defeats).toEqual(defeat);
        for (const { sync, tickErrors } of [host, guest]) {
            expect(sync.desync()).toBeNull();
            expect(tickErrors).toEqual([]);
        }
    }

    it('goes down with the guest its own recoil fells, on both boards', async () => {
        const { host, guest, mirror, strikes, logged } = pair();
        bond(mirror, [host.others[0], guest.others[0]], 1);
        takeDown(guest);
        expect(mirror.stats.hp).toBe(0);
        expect(logged).toContain('dungeon.log.status.destinyBond.shared');
        expect(strikes[0].hits.at(-1)).toMatchObject({ targetEnemyId: BONDED.enemyId, hpAfter: 0, fainted: true });
        await settle(8);
        expectFelled(host, guest, BONDED.enemyId);
        // The foe the blow landed on is untouched by all this.
        expect(guest.engine.findEnemyBody(FIGHT.enemyId)).toBeDefined();
    });

    it('goes down when it is the very foe the guest struck', async () => {
        const { host, guest, mirror, strikes } = pair();
        // A wall the blow itself takes 1 HP off; the recoil is 50.
        bond(mirror, [host.enemy!, guest.enemy!], 12);
        for (const { enemy } of [host, guest]) enemy!.stats.def = 9999;
        takeDown(guest, { ...DYING, maxHp: 400 });
        expect(strikes[0].hits.map(hit => [hit.targetEnemyId, hit.fainted === true])).toEqual([
            [FIGHT.enemyId, false],
            [FIGHT.enemyId, true],
        ]);
        await settle(8);
        expectFelled(host, guest, FIGHT.enemyId);
    });

    it('that lives through it stands at the same HP on both boards, unreported', async () => {
        const { host, guest, mirror } = pair();
        const [foe, copy] = [host.others[0], guest.others[0]];
        foe.stats.maxHp = copy.stats.maxHp = 100;
        bond(mirror, [foe, copy], 100);
        takeDown(guest);
        expect(foe.stats.hp).toBeLessThan(100);
        expect(copy.stats.hp).toBe(foe.stats.hp);
        await settle(8);
        expect(host.sync.isEnemyDefeatedShared(BONDED.enemyId)).toBe(false);
        expect(guest.defeats).toEqual([]);
    });
});
