import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { GridPosition } from '../../../shared/types/grid';
import { resolvePartyStrike } from '../lib/turn-system/party-strike-resolver';
import type { CombatSheet, ReplicatedHit } from '../../multiplayer/lib/protocol';
import {
    FLOOR_SEED,
    PEER_ID,
    SHEET,
    partyStrikeWorld,
    type PartyStrikeWorld,
} from '../../../../testing/party-strike.harness';
import { resolveHostedStrike, type HostedStrikeWorld, type StrikeIntent } from './host-strike';

/**
 * The floor host's half of a teammate's strike (doc 55 §4.3, ticket 6), on
 * the real resolver: the sheet clamped to the run's cap (and the clamp on the
 * mp log), the refusals, and the bodies a teammate's strike may not write.
 */

const HOST_ID = 'aaa-host';

function strike(over: Partial<StrikeIntent> = {}): StrikeIntent {
    return { kind: 'strike', direction: 'right', sheet: SHEET, hitDelayMs: 300, animMs: 700, ...over };
}

function hosted(
    world: PartyStrikeWorld,
    over: Partial<HostedStrikeWorld> = {},
): { host: HostedStrikeWorld; notes: string[] } {
    const notes: string[] = [];
    const host: HostedStrikeWorld = {
        engine: world.ctx,
        floorSeed: FLOOR_SEED,
        localPeerId: HOST_ID,
        runCap: undefined,
        sharedPos: () => ({ ...world.mirror.position }),
        mirrorAt: () => world.mirror,
        bystanders: () => [],
        note: message => void notes.push(message),
        ...over,
    };
    return { host, notes };
}

function leaderAt(position: GridPosition): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Cyndaquil',
        pokemonId: '0155',
        position,
        direction: 'left',
        // A roster body always carries its gender (an unset one is rolled on
        // first read, which would be a write of its own).
        stats: { ...createEntityStats('Cyndaquil', 8), gender: 'M' },
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

describe('resolveHostedStrike (doc 55 ticket 6)', () => {
    it('is the resolver on the action’s own sub-stream, framed for the wire', () => {
        const world = partyStrikeWorld();
        const { host } = hosted(world);
        const outcome = resolveHostedStrike(host, PEER_ID, 3, strike());
        const direct = partyStrikeWorld();
        const expected = resolvePartyStrike(direct.ctx, direct.mirror, { direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 3 });
        expect(outcome).toEqual({
            moveName: 'Tackle',
            regular: true,
            direction: expected.direction,
            at: { x: 2, y: 2 },
            spd: undefined,
            strikes: expected.strikes,
            self: expected.self,
            log: expected.log,
            defeats: expected.defeats,
            hitDelayMs: 300,
            animMs: 700,
        });
        // Nothing reached the host's own log.
        expect(world.hostLog).toEqual([]);
    });

    it('calls a move, and Struggle sent as the regular attack, not regular (regular-only EXP)', () => {
        const move = resolveHostedStrike(hosted(partyStrikeWorld()).host, PEER_ID, 1, strike({ moveName: 'Ember' }));
        const struggle = resolveHostedStrike(hosted(partyStrikeWorld()).host, PEER_ID, 1, strike({ struggle: true }));
        expect(typeof move !== 'string' && move.regular).toBe(false);
        expect(typeof struggle !== 'string' && struggle.regular).toBe(false);
        expect(typeof struggle !== 'string' && struggle.moveName).toBe('Tackle');
    });

    it('resolves at the sheet’s move ranks, and names the moves that hurt a foe for the attacker to earn from (doc 87 §6)', () => {
        const ranked: CombatSheet = { ...SHEET, moveRanks: [5, 1, 1, 1] };
        const plain = resolveHostedStrike(hosted(partyStrikeWorld()).host, PEER_ID, 2, strike({ moveName: 'Thunder Shock' }));
        const world = partyStrikeWorld(ranked);
        const up = resolveHostedStrike(hosted(world).host, PEER_ID, 2, strike({ moveName: 'Thunder Shock', sheet: ranked }));
        if (typeof plain === 'string' || typeof up === 'string') throw new Error('refused');
        // Thunder Shock 40 → 44 at rank 5, on the same draws.
        expect(up.strikes[0].hits[0].damage).toBeGreaterThan(plain.strikes[0].hits[0].damage);
        expect(world.mirror.moveRanks).toEqual({ thundershock: 5 });
        // It heads a link to Quick Attack, and each move that hurt a foe is named once.
        const hurtBy = up.foeHurtBy ?? [];
        expect(hurtBy[0]).toBe('Thunder Shock');
        expect(hurtBy.every(move => ['Thunder Shock', 'Quick Attack'].includes(move))).toBe(true);
        expect(new Set(hurtBy).size).toBe(hurtBy.length);
    });

    it('resolves an uncapped sheet at the run cap, and says so on the mp log', () => {
        const capped: CombatSheet = { ...SHEET, level: 60 };
        const world = partyStrikeWorld(capped);
        const { host, notes } = hosted(world, { runCap: 5 });
        resolveHostedStrike(host, PEER_ID, 1, strike({ sheet: capped }));
        expect(world.mirror.stats.level).toBe(5);
        expect(notes).toEqual([`strike #1 from ${PEER_ID.slice(0, 6)}: Lv 60 resolved at the cap, Lv 5`]);

        // The same sheet without a run cap is the level it says.
        const free = partyStrikeWorld(capped);
        const quiet = hosted(free);
        resolveHostedStrike(quiet.host, PEER_ID, 1, strike({ sheet: capped }));
        expect(free.mirror.stats.level).toBe(60);
        expect(quiet.notes).toEqual([]);
    });

    it('refuses a species this build does not know, and an attacker with no tile or no body', () => {
        const world = partyStrikeWorld();
        expect(resolveHostedStrike(hosted(world).host, PEER_ID, 1, strike({ sheet: { species: 'Notamon' } }))).toBe('sheet');
        expect(resolveHostedStrike(hosted(world, { sharedPos: () => null }).host, PEER_ID, 1, strike())).toBe('sheet');
        expect(resolveHostedStrike(hosted(world, { mirrorAt: () => undefined }).host, PEER_ID, 1, strike())).toBe('sheet');
        for (const enemy of world.enemies) expect(enemy.stats.hp).toBe(enemy.stats.maxHp);
    });

    it("puts our leader back as it was: a teammate's hit on it is ours to take, from the event", () => {
        const world = partyStrikeWorld();
        // Our leader stands where the strike lands, in place of the Rattata.
        const leader = leaderAt({ ...world.enemies[0].position });
        world.enemies[0].position = { x: 9, y: 9 };
        const getEntityAt = world.ctx.getEntityAt;
        world.ctx.getEntityAt = pos =>
            leader.position.x === pos.x && leader.position.y === pos.y ? leader : getEntityAt(pos);
        const getEntitiesById = world.ctx.getEntitiesById;
        world.ctx.getEntitiesById = id => (id === leader.id ? leader : getEntitiesById?.(id));
        const before = structuredClone({ stats: leader.stats, statuses: leader.statuses });

        // A flailing teammate aiming away (confused: its seq's roll) hits
        // whoever stands where the flail lands, side or no side.
        const sheet: CombatSheet = { ...SHEET, statuses: ['confusion'] };
        const hits: ReplicatedHit[] = [];
        for (let seq = 1; seq <= 40 && hits.length === 0; seq++) {
            world.mirror.direction = 'left';
            const outcome = resolveHostedStrike(
                hosted(world, { bystanders: () => [leader] }).host,
                PEER_ID,
                seq,
                strike({ sheet, direction: 'left' }),
            );
            if (typeof outcome === 'string') throw new Error(outcome);
            hits.push(...outcome.strikes.flatMap(s => s.hits).filter(hit => hit.targetPeerId === HOST_ID && !hit.miss));
        }
        expect(hits.length).toBeGreaterThan(0);
        expect(hits[0].damage).toBeGreaterThan(0);
        expect({ stats: leader.stats, statuses: leader.statuses }).toEqual(before);
    });
});
