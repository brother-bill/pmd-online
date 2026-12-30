import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import { AppEvents, EventBus } from '../../../../shared/events';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { EnemyEntity } from './enemy-entity';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { TurnEngine } from './turn-engine';
import { pushLog } from '../../../../../testing/log-text';
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonEntity, EntityAction } from './entity-types';

/**
 * Warps keep the board and the screen in step (player reports 2026-12-05
 * and 2026-12-06, #5850).
 *
 * - A warped foe's sprite lands on the tile the grid moved it to. Only the
 *   leader's did: every other body had its `position` set and its sprite
 *   left where it stood, so the foe you could see was not there and the one
 *   hitting you could not be seen.
 * - A move aimed at the tile you warped off misses. Solo, a foe's move is
 *   resolved when it swings, so it finds nobody there. On a shared floor
 *   the floor host resolves the swing against ITS copy of you, which knows
 *   where you landed only from your next presence; the hit it sends is
 *   checked against this board before it lands on your body.
 */

interface StubSprite {
    x: number;
    y: number;
    setPosition(x: number, y: number): void;
    destroy(): void;
}

function stubSprite(x: number, y: number): StubSprite {
    return {
        x,
        y,
        setPosition(nx: number, ny: number) {
            this.x = nx;
            this.y = ny;
        },
        destroy: () => undefined,
    };
}

/** A real `EnemyEntity` over a stub scene, its sprite and shadow handed back. */
function realFoe(at: GridPosition) {
    const sprites: StubSprite[] = [];
    const scene = {
        cameras: { main: undefined },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
        time: { delayedCall: () => ({ remove: vi.fn() }) },
    } as unknown as Scene;
    const driver = {
        initSprites: (x: number, y: number) => {
            const sprite = stubSprite(x, y);
            const shadow = stubSprite(x, y);
            sprites.push(sprite, shadow);
            return { sprite, shadow };
        },
        ensureAnimations: () => undefined,
        setIdle: () => undefined,
        playWalk: vi.fn(),
    } as unknown as IDungeonAnimationDriver;
    const foe = new EnemyEntity('enemy-1', 'Rattata', '0019', { ...at }, scene, driver, createEntityStats('Rattata', 10), ['Tackle']);
    return { foe, sprites };
}

function stubFoe(at: GridPosition): DungeonEntity {
    return {
        id: 'enemy-1',
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { ...at },
        direction: 'left',
        stats: createEntityStats('Rattata', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'attack', direction: 'left', moveName: 'Tackle' }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    };
}

/** The leader at (5,5) and one foe; every tile is plain ground (type 2; 1 is water). */
function fixture(foe: DungeonEntity = stubFoe({ x: 6, y: 5 })) {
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
        phase: () => 'player',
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
    const grid = new EntityGrid();
    grid.add(player as never);
    grid.add(foe);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2 }) } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            isShopTileAt: () => false,
        } as never,
    );
    engine.addEnemy(foe as never);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, player, foe, messages };
}

const drawnAt = (sprite: StubSprite) => ({ x: sprite.x, y: sprite.y });
const worldOf = (at: GridPosition) => ({ x: tileToWorld(at.x), y: tileToWorld(at.y) });

describe("a warped foe's sprite lands with it", () => {
    afterEach(() => vi.restoreAllMocks());

    it('placed on a tile: sprite and shadow stand where the grid has it', () => {
        const { foe, sprites } = realFoe({ x: 6, y: 5 });
        const { engine } = fixture(foe);
        expect(engine.placeEntity(foe, { x: 12, y: 9 })).toBe(true);
        expect(foe.position).toEqual({ x: 12, y: 9 });
        expect(engine.getEntityAt({ x: 12, y: 9 })).toBe(foe);
        for (const sprite of sprites) expect(drawnAt(sprite)).toEqual(worldOf({ x: 12, y: 9 }));
    });

    it('warped (a Warp Seed thrown at it): sprite and shadow stand on the landing tile, not the one it left', () => {
        const { foe, sprites } = realFoe({ x: 6, y: 5 });
        const { engine } = fixture(foe);
        expect(engine.warpEntity(foe)).toBe(true);
        expect(foe.position).not.toEqual({ x: 6, y: 5 });
        expect(engine.getEntityAt(foe.position)).toBe(foe);
        for (const sprite of sprites) expect(drawnAt(sprite)).toEqual(worldOf(foe.position));
    });
});

describe('a move aimed at a tile you warped off misses', () => {
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    it('solo: a foe that chose to strike you swings at the empty tile, and you keep your HP', async () => {
        const { engine, player, messages } = fixture();
        // The warp lands between the foe's choice and its swing.
        vi.spyOn(engine as unknown as { drainTrapSteps(): Promise<void> }, 'drainTrapSteps').mockImplementation(() => {
            engine.placeEntity(player as never, { x: 15, y: 15 });
            return Promise.resolve();
        });
        const hp = player.stats.hp;
        await engine.run();
        expect(player.position).toEqual({ x: 15, y: 15 });
        expect(player.stats.hp).toBe(hp);
        expect(messages).toContain('Lv10 Rattata used Tackle! But it hit nothing.');
    });

    describe('shared floor: a host-resolved hit on us', () => {
        function client() {
            const f = fixture();
            f.engine.localPeerId = () => 'self';
            // Always on target, so only the re-check can make it a miss.
            setGameplayRng(() => 0.01);
            return f;
        }
        const strike = (engine: TurnEngine) =>
            engine.applyReplicatedEnemyAttack('enemy-1', 'left', 'Tackle', [{ targetPeerId: 'self', damage: 9 }]);

        it('lands as a miss when we warped off the tile it was aimed at', async () => {
            const { engine, player } = client();
            const hp = player.stats.hp;
            expect(engine.placeEntity(player as never, { x: 15, y: 15 })).toBe(true);
            await strike(engine);
            expect(player.stats.hp).toBe(hp);
        });

        it('is drawn where the host ended it, never across the floor to where we are now', async () => {
            const { engine, player } = client();
            const shots: { targetWorldX?: number; targetWorldY?: number }[] = [];
            const see = (shot: { targetWorldX?: number; targetWorldY?: number }) => void shots.push(shot);
            EventBus.on(AppEvents.PLAY_PARTICLE, see);
            try {
                engine.placeEntity(player as never, { x: 15, y: 15 });
                // Aimed at us on the tile we left, then one that a wall stopped.
                await engine.applyReplicatedEnemyAttack(
                    'enemy-1', 'left', 'Flamethrower', [{ targetPeerId: 'self', damage: 9 }], { x: 5, y: 5 },
                );
                await engine.applyReplicatedEnemyAttack('enemy-1', 'left', 'Flamethrower', [], { x: 4, y: 5, wall: true });
            } finally {
                EventBus.off(AppEvents.PLAY_PARTICLE, see);
            }
            expect(shots.map(shot => [shot.targetWorldX, shot.targetWorldY])).toEqual([
                [tileToWorld(5), tileToWorld(5)],
                [tileToWorld(3.5), tileToWorld(5)],
            ]);
        });

        it('lands as sent when we have not warped (the host is not second-guessed)', async () => {
            const { engine, player } = client();
            const hp = player.stats.hp;
            await strike(engine);
            expect(player.stats.hp).toBe(hp - 9);
        });

        it('lands as sent after a warp that put us back in its reach', async () => {
            const { engine, player } = client();
            const hp = player.stats.hp;
            expect(engine.placeEntity(player as never, { x: 7, y: 5 })).toBe(true);
            // The foe at (6,5) faces right now, at us beside it.
            await engine.applyReplicatedEnemyAttack('enemy-1', 'right', 'Tackle', [{ targetPeerId: 'self', damage: 9 }]);
            expect(player.stats.hp).toBe(hp - 9);
        });

        it('lands as sent again once we have stepped since the warp', async () => {
            const { engine, player } = client();
            const hp = player.stats.hp;
            expect(engine.placeEntity(player as never, { x: 15, y: 15 })).toBe(true);
            // Our step is the host's to order: from it on, its copy of us is ours.
            await (engine as unknown as { commitPlayerMove(from: GridPosition, to: GridPosition): Promise<void> })
                .commitPlayerMove({ x: 15, y: 15 }, { x: 15, y: 14 });
            await strike(engine);
            expect(player.stats.hp).toBe(hp - 9);
        });
    });
});
