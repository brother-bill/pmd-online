import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import { pushLog } from '../../../../../testing/log-text';
import { describeStatus } from '../status/describe-status';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * A raise and a drop on the same stat move ONE signed counter, as in EoS.
 *
 * Player report (Discord, 2026-12): "raising a lowered stat adds a separate
 * modifier instead of moving the stage toward 0". The engine has kept each
 * stat as a single number on the 0–20 table (neutral 10, i.e. −10..+10)
 * for as long as `statStages` has existed, and every writer goes through it
 * (a move's boosts, `applyStatStageDeltas` for items, traps and replication,
 * Practice Swinger). These cases pin that, so a second modifier channel
 * cannot come in later without going red here.
 *
 * Speed is not in this file on purpose: it is a travel LEVEL with one timed
 * counter per change (EoS's speed up/down counters, `travel-speed.ts`), and
 * its level is already their net sum (`travel-speed.spec.ts`).
 */

const NEUTRAL = DEFAULT_PMD_STAT_STAGES.atk;
const PER_MAINLINE = BALANCE.pmdStagesPerMainlineStage;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeContext(entities: DungeonEntity[]): TurnEngineContext {
    const messages: string[] = [];
    return {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
    };
}

function pair() {
    const player = makeEntity({
        id: 'player',
        speciesName: 'Pikachu',
        position: { x: 1, y: 1 },
        direction: 'right',
        isPlayer: true,
    });
    const enemy = makeEntity({
        id: 'enemy-1',
        speciesName: 'Rattata',
        position: { x: 2, y: 1 },
        direction: 'left',
    });
    return { player, enemy, context: makeContext([player, enemy]) };
}

describe('stat stages: one signed counter per stat', () => {
    beforeEach(() => setGameplayRng(() => 0.5));

    it('a raise after a drop moves the same counter back toward neutral (moves)', () => {
        const { player, enemy, context } = pair();

        // Growl: Attack −1 mainline = −2 PMD.
        CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Growl' }, context);
        expect(player.stats.statStages.atk).toBe(NEUTRAL - PER_MAINLINE);

        // Swords Dance: Attack +2 mainline = +4 PMD, net +2.
        CombatResolver.resolve(player, { type: 'attack', moveName: 'Swords Dance' }, context);
        expect(player.stats.statStages.atk).toBe(NEUTRAL - PER_MAINLINE + 2 * PER_MAINLINE);
        expect(Object.keys(player.stats.statStages).sort()).toEqual(
            Object.keys(DEFAULT_PMD_STAT_STAGES).sort(),
        );
    });

    it('a drop after a raise moves the same counter back toward neutral (moves)', () => {
        const { player, enemy, context } = pair();

        CombatResolver.resolve(player, { type: 'attack', moveName: 'Swords Dance' }, context);
        CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Growl' }, context);
        CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Growl' }, context);

        // +4 then −2 −2: back to exactly neutral, nothing left over.
        expect(player.stats.statStages.atk).toBe(NEUTRAL);
        const atkRow = describeStatus(player).stages.find(row => row.stat === 'atk');
        expect(atkRow).toMatchObject({ stage: 0, neutral: true });
    });

    it('an item, a trap or a replicated change writes the same counter', () => {
        const { enemy } = pair();
        const messages: LogLine[] = [];

        // Vile Seed's drop, then a Guard Drink's +1: one Defense, net −3.
        CombatResolver.applyStatStageDeltas(enemy, { def: -4 }, messages);
        const applied = CombatResolver.applyStatStageDeltas(enemy, { def: 1 }, messages);

        expect(applied).toEqual({ def: 1 });
        expect(enemy.stats.statStages.def).toBe(NEUTRAL - 3);
    });

    it('clamps to the EoS range, with no hidden overflow past either end', () => {
        const { enemy } = pair();
        const messages: LogLine[] = [];

        // Far past +10, then one drop: it comes off +10, not off +30.
        CombatResolver.applyStatStageDeltas(enemy, { spAtk: 30 }, messages);
        expect(enemy.stats.statStages.spAtk).toBe(20);
        CombatResolver.applyStatStageDeltas(enemy, { spAtk: -2 }, messages);
        expect(enemy.stats.statStages.spAtk).toBe(18);

        // Far past −10, then one raise: it comes off −10.
        CombatResolver.applyStatStageDeltas(enemy, { spDef: -30 }, messages);
        expect(enemy.stats.statStages.spDef).toBe(0);
        CombatResolver.applyStatStageDeltas(enemy, { spDef: 2 }, messages);
        expect(enemy.stats.statStages.spDef).toBe(2);
    });

    it('the status panel shows one net row per stat', () => {
        const { player, enemy, context } = pair();

        CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Growl' }, context);
        CombatResolver.resolve(player, { type: 'attack', moveName: 'Swords Dance' }, context);

        const report = describeStatus(player);
        const atkRows = report.stages.filter(row => row.stat === 'atk');
        expect(atkRows).toHaveLength(1);
        expect(atkRows[0]).toMatchObject({ stage: PER_MAINLINE, neutral: false });
        // No stage ever shows up as a separate modifier row beside the table.
        expect(report.modifiers.filter(row => row.source === 'status')).toEqual([]);
    });
});
