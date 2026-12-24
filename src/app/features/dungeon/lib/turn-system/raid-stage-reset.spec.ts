import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { EnemyAI } from './enemy-ai';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { HAZE_MOVE } from './move-support';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { pushLog } from '../../../../../testing/log-text';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * Raid bosses' answer to stacked boosts (owner 2026-12-03,
 * `EnemyAI.raidStageReset`): a raid boss casts Haze's effect when a foe it
 * reaches carries `BALANCE.raidBossResetStageThreshold` positive Attack plus
 * Sp. Atk stages, waits out a cooldown after, and no other boss does it.
 */

type Kind = 'raid' | 'story' | 'wild';

function makeBoss(kind: Kind): DungeonEntity {
    return {
        id: 'boss',
        speciesName: 'Articuno',
        pokemonId: '0144',
        position: { x: 5, y: 5 },
        direction: 'right',
        stats: createEntityStats('Articuno', 60),
        // A kit with no Haze in it: the reset is the raid's behavior, not a move.
        moves: ['Ice Beam', 'Peck'],
        isPlayer: false,
        isAlly: false,
        isBoss: kind !== 'wild',
        isRaidBoss: kind === 'raid',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

function makePlayer(id: string, pos: GridPosition, isPlayer = true): DungeonEntity {
    return {
        id,
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { ...pos },
        direction: 'left',
        stats: createEntityStats('Pikachu', 30),
        moves: ['Thunderbolt'],
        isPlayer,
        isAlly: !isPlayer,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** One open room, a clock the test winds, and a log rendered through en.json. */
function makeArena(entities: DungeonEntity[]) {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const messages: string[] = [];
    const clock = { turn: 1 };
    const context = {
        isWalkable: (pos: GridPosition) => pos.x >= 0 && pos.x < 12 && pos.y >= 0 && pos.y < 12,
        isWalkableFor: () => true,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        getAllAllies: () => entities.filter(e => e.isAlly && e.stats.hp > 0),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly && e.stats.hp > 0),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getDungeonLevel: () => 60,
        getTurnNumber: () => clock.turn,
        getPhase: () => 'enemy',
        getWeather: () => null,
        getRoomIndex: specRooms(0),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            const occ = grid.getAt(pos);
            return !occ || occ.id === entity.id;
        },
        canEntityUseMove: () => true,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
    } as unknown as TurnEngineContext;
    return { context, messages, clock };
}

/** The boss two tiles from a teammate stacked to `atk` / `spAtk` PMD stages. */
function standoff(kind: Kind, atk: number, spAtk = 10) {
    const boss = makeBoss(kind);
    const striker = makePlayer('player', { x: 7, y: 5 });
    striker.stats.statStages.atk = atk;
    striker.stats.statStages.spAtk = spAtk;
    return { boss, striker, ...makeArena([boss, striker]) };
}

const neutral = 10;
const threshold = BALANCE.raidBossResetStageThreshold;

describe('raid boss stat reset (Haze counterplay)', () => {
    // Every other roll in the boss's turn (its approach chance) is pinned.
    beforeEach(() => setGameplayRng(() => 0.99));
    afterEach(() => resetGameplayRng());

    it('is tuned in balance.config: about three mainline stages, with a cooldown', () => {
        expect(threshold).toBeGreaterThanOrEqual(4);
        expect(threshold).toBeLessThanOrEqual(8);
        expect(BALANCE.raidBossResetCooldownTurns).toBeGreaterThan(1);
    });

    it('resets a teammate stacked to the threshold, naming the boss and who was cleared', () => {
        const { boss, striker, context, messages } = standoff('raid', neutral + threshold - 2, neutral + 2);
        const action = EnemyAI.decide(boss, context);
        expect(action).toMatchObject({ type: 'attack', moveName: HAZE_MOVE });

        // The resolver's one Haze path does the clearing.
        const results = CombatResolver.resolve(boss, action, context);
        expect(striker.stats.statStages.atk).toBe(neutral);
        expect(striker.stats.statStages.spAtk).toBe(neutral);
        expect(results.find(r => r.targetId === striker.id)?.boostDeltas).toEqual({
            atk: -(threshold - 2),
            spAtk: -2,
        });
        expect(messages.some(line => line.includes('Articuno used Haze!'))).toBe(true);
        expect(messages).toContain("Pikachu's stat changes were removed!");
    });

    it('answers a stacked teammate who is not the nearest foe', () => {
        const boss = makeBoss('raid');
        const near = makePlayer('player', { x: 6, y: 5 });
        const stacked = makePlayer('ally-1', { x: 9, y: 7 }, false);
        stacked.stats.statStages.spAtk = neutral + threshold;
        const { context } = makeArena([boss, near, stacked]);
        expect(EnemyAI.decide(boss, context).moveName).toBe(HAZE_MOVE);
    });

    it('does nothing below the threshold', () => {
        const { boss, context } = standoff('raid', neutral + threshold - 1);
        const action = EnemyAI.decide(boss, context);
        expect(action.moveName).not.toBe(HAZE_MOVE);
        expect(boss.stats.stageResetTurn).toBeUndefined();
    });

    it('never fires when nobody is boosted, and a lowered stat does not count', () => {
        const calm = standoff('raid', neutral);
        expect(EnemyAI.decide(calm.boss, calm.context).moveName).not.toBe(HAZE_MOVE);

        // A debuffed Attack does not hide a Sp. Atk just under the line, nor add to it.
        const mixed = standoff('raid', neutral - 4, neutral + threshold - 1);
        expect(EnemyAI.decide(mixed.boss, mixed.context).moveName).not.toBe(HAZE_MOVE);
    });

    it('ignores its own side: a boosted boss is not a reason to reset', () => {
        const { boss, context } = standoff('raid', neutral);
        boss.stats.statStages.atk = neutral + threshold + 2;
        expect(EnemyAI.decide(boss, context).moveName).not.toBe(HAZE_MOVE);
    });

    it('respects the cooldown, then resets again once it has passed', () => {
        const { boss, striker, context, clock } = standoff('raid', neutral + threshold);
        clock.turn = 10;
        expect(EnemyAI.decide(boss, context).moveName).toBe(HAZE_MOVE);
        expect(boss.stats.stageResetTurn).toBe(10);

        // The team re-stacks at once: still on cooldown, the boss fights instead.
        striker.stats.statStages.atk = neutral + threshold;
        clock.turn = 10 + BALANCE.raidBossResetCooldownTurns - 1;
        expect(EnemyAI.decide(boss, context).moveName).not.toBe(HAZE_MOVE);
        expect(boss.stats.stageResetTurn).toBe(10);

        clock.turn = 10 + BALANCE.raidBossResetCooldownTurns;
        expect(EnemyAI.decide(boss, context).moveName).toBe(HAZE_MOVE);
        expect(boss.stats.stageResetTurn).toBe(clock.turn);
    });

    it('is shut by a Taunt like any status move', () => {
        const { boss, context } = standoff('raid', neutral + threshold + 4);
        context.canEntityUseMove = (_id, move) => move !== HAZE_MOVE;
        expect(EnemyAI.decide(boss, context).moveName).not.toBe(HAZE_MOVE);
        expect(boss.stats.stageResetTurn).toBeUndefined();
    });

    it.each<Kind>(['story', 'wild'])('a %s boss never does it, however stacked the team', kind => {
        const { boss, striker, context } = standoff(kind, 20, 20);
        for (let turn = 1; turn <= 3; turn++) {
            const action = EnemyAI.decide(boss, context);
            expect(action.moveName).not.toBe(HAZE_MOVE);
        }
        expect(striker.stats.statStages.atk).toBe(20);
        expect(boss.stats.stageResetTurn).toBeUndefined();
    });
});
