import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction, GridPosition } from './entity-types';

function fixture() {
    let turns = 0;
    const messages: string[] = [];
    const store = {
        dungeonActive: () => turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        setOnShopCarpet: vi.fn(),
        addMessage: pushLog(messages),
        addDamageTrace: vi.fn(),
    };
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'right' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        warpTo(this: DungeonEntity, to: GridPosition) {
            this.position = { ...to };
        },
    };
    const enemy = {
        id: 'enemy-1',
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 6, y: 5 },
        direction: 'left' as const,
        stats: createEntityStats('Rattata', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'attack', direction: 'left', moveName: 'Tackle' }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(player as never);
    grid.add(enemy as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1 }) } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            isShopTileAt: () => false,
        } as never,
    );
    engine.addEnemy(enemy as never);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, player, enemy, messages };
}

describe('experiment', () => {
    it('player warped after enemy decided', async () => {
        const { engine, player, messages } = fixture();
        const drain = engine as unknown as { drainTrapSteps(): Promise<void> };
        vi.spyOn(drain, 'drainTrapSteps').mockImplementation(() => {
            (engine as unknown as { relocateEntity(e: unknown, p: GridPosition, q: boolean): void }).relocateEntity(player, { x: 15, y: 15 }, true);
            return Promise.resolve();
        });
        const hp = player.stats.hp;
        await engine.run();
        console.log(messages, player.position, hp, player.stats.hp);
    });
});
