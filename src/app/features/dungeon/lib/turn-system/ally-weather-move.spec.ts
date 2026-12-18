import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { WeatherType } from './dungeon-turn.store';
import type { FloorConditionType } from './move-support';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * A partner's weather and floor-condition moves take effect (#6988: a
 * Frosmoth partner's Hail spent PP and the sky never turned, so its Aurora
 * Veil always failed). The partner's strike path (`processEntity` →
 * `performLinkedEntityAttack` → `performEntityAttack`) paid PP and resolved
 * the strike but never flipped the floor, as every other cast path does
 * (`checkWeatherMove`). These drive that real path, with the floor's
 * weather and conditions held in a small store of their own.
 */

function body(
    id: string,
    at: { x: number; y: number },
    overrides: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: at,
        direction: 'right',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
        ...overrides,
    } as DungeonEntity;
}

function harness(partnerMoves = ['Hail', 'Aurora Veil', 'Gravity', 'Tackle']) {
    let weather: { type: WeatherType; turns: number } | null = null;
    let conditions: { type: FloorConditionType; remainingTurns: number }[] = [];
    const store = {
        inventory: () => [],
        currentWeather: () => weather?.type ?? null,
        floorConditions: () => conditions,
        setWeather: vi.fn((type: WeatherType, turns: number) => {
            weather = { type, turns };
        }),
        clearWeather: vi.fn(() => {
            weather = null;
        }),
        setFloorCondition: vi.fn((type: FloorConditionType, turns: number, replaces: readonly FloorConditionType[] = []) => {
            conditions = [
                ...conditions.filter(c => c.type !== type && !replaces.includes(c.type)),
                { type, remainingTurns: turns },
            ];
        }),
        clearFloorCondition: vi.fn((type: FloorConditionType) => {
            conditions = conditions.filter(c => c.type !== type);
        }),
        turnNumber: () => 1,
        phase: () => 'ally',
        belly: () => 100,
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isMpPuppet: () => false,
        isAllyMoveOff: () => false,
        allyTacticFor: () => 'together',
    };
    const grid = new EntityGrid();
    const leader = body('Pikachu', { x: 0, y: 1 }, { isPlayer: true });
    let next: EntityAction = { type: 'wait' };
    const partner = body('Frosmoth', { x: 1, y: 1 }, {
        isAlly: true,
        moves: partnerMoves,
        stats: createEntityStats('Frosmoth', 30),
        waitForAction: () => Promise.resolve(next),
    });
    const enemy = body('Rattata', { x: 2, y: 1 }, { direction: 'left' });
    enemy.stats = { ...createEntityStats('Rattata', 50) };
    grid.add(leader);
    grid.add(partner);
    grid.add(enemy);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {} as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(
        pos => pos.x >= 0 && pos.x < 5 && pos.y >= 0 && pos.y < 5,
    );
    engine.setEnemies([enemy]);
    (engine as never as { running: boolean }).running = true;
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        processEntity(entity: DungeonEntity): Promise<void>;
    };
    internal.ppTracker.initEntity(partner.id, partner.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);
    const pp = (moveName: string) =>
        internal.ppTracker.getMoveSlotsForEntity(partner.id)!.find(s => s.name === moveName)!.currentPp;
    /** The partner's turn, deciding `action` (its AI's pick, scripted). */
    const turn = (action: EntityAction) => {
        next = action;
        return internal.processEntity(partner);
    };
    const logged = () => store.addMessage.mock.calls.map(([key]) => key as string);
    const hasState = (entity: DungeonEntity, type: string) => (entity.statuses ?? []).some(s => s.type === type);
    return { engine, internal, store, leader, partner, enemy, pp, turn, logged, hasState };
}

const cast = (moveName: string): EntityAction => ({ type: 'attack', direction: 'right', moveName });

afterEach(() => resetGameplayRng());

describe('a partner\'s weather move changes the weather (#6988)', () => {
    it('Hail turns the floor to Hail for 10 turns, says so and costs one PP', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const hail = h.pp('Hail');

        await h.turn(cast('Hail'));

        expect(h.store.setWeather).toHaveBeenCalledExactlyOnceWith('hail', 10);
        expect(h.engine.getWeather()).toBe('hail');
        expect(h.store.addMessage).toHaveBeenCalledWith('dungeon.log.weather.changed', { weather: 'hail' });
        expect(h.pp('Hail')).toBe(hail - 1);
    });

    it('its Aurora Veil after that lays Reflect and Light Screen', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();

        await h.turn(cast('Hail'));
        await h.turn(cast('Aurora Veil'));

        expect(h.hasState(h.partner, 'reflect')).toBe(true);
        expect(h.hasState(h.partner, 'lightScreen')).toBe(true);
    });

    it('its Aurora Veil with no Hail up still fails (the control)', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();

        await h.turn(cast('Aurora Veil'));

        expect(h.hasState(h.partner, 'reflect')).toBe(false);
        expect(h.hasState(h.partner, 'lightScreen')).toBe(false);
    });

    it('a floor-condition move lays its condition (Gravity)', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const gravity = h.pp('Gravity');

        await h.turn(cast('Gravity'));

        expect(h.engine.getFloorConditions()).toEqual(['gravity']);
        expect(h.logged()).toContain('dungeon.log.weather.condition.began');
        expect(h.pp('Gravity')).toBe(gravity - 1);
    });

    it('a Hail gone dry before the swing is the regular attack and flips nothing', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.internal.ppTracker.drainPP(h.partner.id, 'Hail');

        await h.turn(cast('Hail'));

        expect(h.store.setWeather).not.toHaveBeenCalled();
        expect(h.engine.getWeather()).toBeNull();
        expect(h.logged()).not.toContain('dungeon.log.weather.changed');
    });

    it('a partner that must Struggle flips nothing', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        for (const moveName of h.partner.moves) h.internal.ppTracker.drainPP(h.partner.id, moveName);

        await h.turn(cast('Hail'));

        expect(h.logged()).toContain('dungeon.log.move.struggle');
        expect(h.store.setWeather).not.toHaveBeenCalled();
        expect(h.engine.getWeather()).toBeNull();
    });

    it('its AI stops picking Hail once Hail is up, so it stops burning PP on it', async () => {
        const h = harness(['Hail', 'Bug Buzz']);
        const picks = () =>
            Array.from({ length: 40 }, (_, seed) => {
                setGameplayRng(() => (seed + 0.5) / 40);
                return EnemyAI.decide(h.partner, h.engine);
            });

        // The control: under a clear sky, Hail is among what it reaches for.
        expect(picks().some(action => action.moveName === 'Hail')).toBe(true);

        setGameplayRng(() => 0.5);
        await h.turn(cast('Hail'));
        expect(h.engine.getWeather()).toBe('hail');
        for (const action of picks()) expect(action.moveName).not.toBe('Hail');
    });
});
