import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver, type CombatResult } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { replicatedHitsFromResults } from './replicated-hits';
import { resolvePartyStrike } from './party-strike-resolver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { FLOOR_SEED, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Doc 83 §3.10's stage riders (`stageRider`, move-rules/stat-stages.ts):
 * Clear Smog resets a survivor's stages, Spectral Thief takes the target's
 * raised stages before the damage, Fell Stinger raises the user's Attack on
 * a knockout. Every roll is pinned low, so each strike lands.
 */

function makeEntity(overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** The leader at (2, 2) facing right and a foe beside it facing left, in one room. */
function duel() {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' });
    const entities = [leader, foe];
    const messages: string[] = [];
    const foeBoosts: { id: string; boosts: Record<string, number> }[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        reportEnemyBoosts: (id, boosts) => foeBoosts.push({ id, boosts }),
    };
    return { leader, foe, context, messages, foeBoosts };
}

/** A body that no hit here can knock out. */
function sturdy(body: DungeonEntity): void {
    body.stats.maxHp = 999;
    body.stats.hp = 999;
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext): CombatResult[] {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

function on(results: CombatResult[], id: string): CombatResult {
    const result = results.find(r => r.targetId === id);
    if (!result) throw new Error(`no result on ${id}`);
    return result;
}

/** What the leader's owner receives for a hit on the leader. */
function replicatedOnLeader(results: CombatResult[], bodies: DungeonEntity[]) {
    return replicatedHitsFromResults(results, {
        entityById: id => bodies.find(e => e.id === id),
        localPeerId: 'me',
    }).find(hit => hit.targetPeerId === 'me');
}

beforeEach(() => setGameplayRng(() => 0.01));
afterEach(() => resetGameplayRng());

describe('Clear Smog: the survivor’s stages back to neutral', () => {
    it('resets every stage the foe had moved, both ways, and carries the deltas to the other copies', () => {
        const { leader, foe, context, messages } = duel();
        sturdy(foe);
        foe.stats.statStages.atk = 14;
        foe.stats.statStages.evasion = 8;
        foe.stats.travelSpeed = 2;

        const result = on(cast(leader, 'Clear Smog', context), 'foe');

        expect(result.hit).toBe(true);
        expect(result.damage).toBeGreaterThan(0);
        expect(foe.stats.statStages.atk).toBe(10);
        expect(foe.stats.statStages.evasion).toBe(10);
        expect(foe.stats.travelSpeed).toBe(2); // a travel level, never a stage
        expect(result.boostDeltas).toEqual({ atk: -4, evasion: 2 });
        expect(messages.some(line => line.includes('stat changes were removed'))).toBe(true);
    });

    it('a party target’s reset rides its replicated hit to its owner', () => {
        const { leader, foe, context } = duel();
        sturdy(leader);
        leader.stats.statStages.def = 13;

        const results = cast(foe, 'Clear Smog', context);

        expect(leader.stats.statStages.def).toBe(10);
        expect(replicatedOnLeader(results, [leader, foe])?.boosts).toEqual({ def: -3 });
    });

    it('says nothing about stats on a target whose stages were neutral', () => {
        const { leader, foe, context, messages } = duel();
        sturdy(foe);
        const result = on(cast(leader, 'Clear Smog', context), 'foe');
        expect(result.boostDeltas).toEqual({});
        expect(messages.some(line => line.includes('stat changes were removed'))).toBe(false);
    });
});

describe('Spectral Thief: the target’s raised stages change hands before the damage', () => {
    it('takes only the raised stages, held to the top of the scale, and leaves the lowered ones', () => {
        const { leader, foe, context, messages, foeBoosts } = duel();
        sturdy(leader);
        leader.stats.statStages.atk = 14;
        leader.stats.statStages.def = 12;
        leader.stats.statStages.evasion = 8;
        foe.stats.statStages.def = 19;

        const results = cast(foe, 'Spectral Thief', context);

        expect(leader.stats.statStages).toMatchObject({ atk: 10, def: 10, evasion: 8 });
        expect(foe.stats.statStages.atk).toBe(14);
        expect(foe.stats.statStages.def).toBe(20);
        expect(on(results, 'leader').boostDeltas).toEqual({ atk: -4, def: -2 });
        // The leader is a party body: its owner gets the theft on the hit.
        expect(replicatedOnLeader(results, [leader, foe])?.boosts).toEqual({ atk: -4, def: -2 });
        // The wild user's own gain goes out as a foe's stage change.
        expect(foeBoosts).toEqual([{ id: 'foe', boosts: { atk: 4, def: 1 } }]);
        expect(messages.some(line => line.includes('stole'))).toBe(true);
    });

    it('the stolen Attack counts in the same hit', () => {
        const plain = duel();
        sturdy(plain.leader);
        const baseline = on(cast(plain.foe, 'Spectral Thief', plain.context), 'leader').damage;

        resetGameplayRng();
        setGameplayRng(() => 0.01);
        const boosted = duel();
        sturdy(boosted.leader);
        boosted.leader.stats.statStages.atk = 16;
        const robbed = on(cast(boosted.foe, 'Spectral Thief', boosted.context), 'leader').damage;

        expect(robbed).toBeGreaterThan(baseline);
    });

    it('takes nothing from a target with no raised stage', () => {
        const { leader, foe, context, messages, foeBoosts } = duel();
        sturdy(leader);
        leader.stats.statStages.atk = 7;
        const result = on(cast(foe, 'Spectral Thief', context), 'leader');
        expect(result.boostDeltas).toEqual({});
        expect(leader.stats.statStages.atk).toBe(7);
        expect(foeBoosts).toEqual([]);
        expect(messages.some(line => line.includes('stole'))).toBe(false);
    });
});

describe('Fell Stinger: a knockout raises the user’s Attack by two steps', () => {
    it('raises it on a knockout and not on a hit the target survives', () => {
        const { leader, foe, context } = duel();
        foe.stats.hp = 1;
        const [result] = cast(leader, 'Fell Stinger', context);
        expect(result.targetDefeated).toBe(true);
        expect(leader.stats.statStages.atk).toBe(12);

        const second = duel();
        sturdy(second.foe);
        cast(second.leader, 'Fell Stinger', second.context);
        expect(second.leader.stats.statStages.atk).toBe(10);
    });

    it('a wild user’s rise goes out as a foe’s stage change', () => {
        const { leader, foe, context, foeBoosts } = duel();
        leader.stats.hp = 1;
        cast(foe, 'Fell Stinger', context);
        expect(foe.stats.statStages.atk).toBe(12);
        expect(foeBoosts).toEqual([{ id: 'foe', boosts: { atk: 2 } }]);
    });

    it('a party member’s rise reaches its owner in the strike’s self', () => {
        const world = partyStrikeWorld();
        world.enemies[0].stats.hp = 1;
        const resolution = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Fell Stinger', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
        );
        expect(resolution.defeats).toContain('enemy-0');
        expect(resolution.self.boosts).toEqual({ atk: 2 });
    });
});
