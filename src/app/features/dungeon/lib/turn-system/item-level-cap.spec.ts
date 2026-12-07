import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { StatusEngine } from './status-engine';
import { TurnEngine } from './turn-engine';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { applyLevelUps } from '../progression/level-up';

/**
 * A level never passes `MAX_LEVEL` (Discord report, relayed by the owner
 * 2026-12-07: a Golden Seed eaten at level 100 raised the level further, with
 * no limit). A Golden Seed at 98 gives 100; at 100 a Golden or Joy Seed
 * raises nothing, is still eaten, and the log says so.
 */

function body(level: number, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Tentacool', level);
    stats.xp = xpForLevel(level);
    return {
        id: 'player',
        speciesName: 'Tentacool',
        pokemonId: '0072',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats,
        moves: ['Poison Sting', 'Supersonic', 'Constrict', 'Acid'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

function engineFor(entity: DungeonEntity) {
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        entity as never,
        {} as never,
    );
    (engine as unknown as { running: boolean }).running = true;
    // Never asked here (a full moveset at these levels learns nothing new
    // that a prompt would decline), but a prompt must not hang the spec.
    engine.onMoveReplacePrompt = () => Promise.resolve(null);
    return { engine, store };
}

function seedHandler(itemKey: string) {
    const removed: string[] = [];
    const store = {
        inventory: () => [{ itemKey, count: 1 }],
        downedTeammates: () => [],
        removeFromInventory: (key: string) => void removed.push(key),
        restoreBelly: () => 0,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    return { handler: new ItemUseHandler(store, undefined, new StatusEngine(() => 0.5)), removed };
}

async function eat(itemKey: string, entity: DungeonEntity) {
    const { engine, store } = engineFor(entity);
    const { handler, removed } = seedHandler(itemKey);
    const used = await handler.useItem(itemKey, entity, engine);
    return { used, removed, messages: store.addMessage.mock.calls.map(([key]) => key as string), store };
}

describe('applyLevelUps stops at MAX_LEVEL', () => {
    it('reads a target above the cap as the cap', () => {
        const stats = createEntityStats('Tentacool', 98);
        const result = applyLevelUps(stats, 'Tentacool', 103);
        expect(result).toEqual(expect.objectContaining({ levelsGained: 2, newLevel: MAX_LEVEL }));
        expect(stats.level).toBe(MAX_LEVEL);
        // The stats are the cap's, not level 103's.
        expect(stats.maxHp).toBe(createEntityStats('Tentacool', MAX_LEVEL).maxHp);
    });

    it('changes nothing at the cap', () => {
        const stats = createEntityStats('Tentacool', MAX_LEVEL);
        const before = { ...stats };
        expect(applyLevelUps(stats, 'Tentacool', MAX_LEVEL + 5).levelsGained).toBe(0);
        expect(stats).toEqual(before);
    });

    it('stops the unknown-species curve at the cap too', () => {
        const stats = createEntityStats('Tentacool', 99);
        applyLevelUps(stats, 'NotAPokemon', 120);
        expect(stats.level).toBe(MAX_LEVEL);
    });
});

describe('a level-raising seed at the cap', () => {
    it('Golden Seed at 98 gives 100, with the XP of level 100', async () => {
        const entity = body(98);
        const { used, removed, store } = await eat('golden_seed', entity);

        expect(used).toBe(true);
        expect(removed).toEqual(['golden_seed']);
        expect(entity.stats.level).toBe(MAX_LEVEL);
        expect(entity.stats.xp).toBe(xpForLevel(MAX_LEVEL));
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.item.level-up',
            expect.objectContaining({ level: MAX_LEVEL }),
        );
    });

    it('Golden Seed at 100 raises nothing, is eaten, and says so', async () => {
        const entity = body(MAX_LEVEL);
        const before = { ...entity.stats };
        const { used, removed, messages, store } = await eat('golden_seed', entity);

        expect(used).toBe(true);
        expect(removed).toEqual(['golden_seed']);
        expect(entity.stats).toEqual(before);
        expect(messages).not.toContain('dungeon.log.item.level-up');
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.item.level-max',
            expect.objectContaining({ item: 'Golden Seed', level: MAX_LEVEL }),
        );
    });

    it('Joy Seed at 100 raises nothing, is eaten, and says so', async () => {
        const entity = body(MAX_LEVEL);
        const before = { ...entity.stats };
        const { used, removed, messages, store } = await eat('joy_seed', entity);

        expect(used).toBe(true);
        expect(removed).toEqual(['joy_seed']);
        expect(entity.stats).toEqual(before);
        expect(messages).not.toContain('dungeon.log.item.level-up');
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.item.level-max',
            expect.objectContaining({ item: 'Joy Seed', level: MAX_LEVEL }),
        );
    });

    it('a first-clear-capped body whose REAL level is 100 is told the same, its banked XP untouched', async () => {
        const entity = body(70);
        entity.stats.levelCap = 70;
        entity.stats.xp = xpForLevel(MAX_LEVEL) + 1234;
        const { used, store } = await eat('golden_seed', entity);

        expect(used).toBe(true);
        expect(entity.stats.level).toBe(70);
        expect(entity.stats.xp).toBe(xpForLevel(MAX_LEVEL) + 1234);
        expect(store.addMessage).toHaveBeenCalledWith('dungeon.log.item.level-max', expect.anything());
        expect(store.addMessage).not.toHaveBeenCalledWith('dungeon.log.item.level-up-banked', expect.anything());
    });

    it('a Doom Seed at 100 still lowers the level', async () => {
        const entity = body(MAX_LEVEL);
        await eat('doom_seed', entity);
        expect(entity.stats.level).toBe(MAX_LEVEL - 1);
    });
});
