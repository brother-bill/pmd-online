import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { pushLogKeys } from '../../../../../testing/log-text';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { EnemySpawner, captureEnemyCarry, spawnArtDeadline } from './enemy-spawner';
import type { EnemyEntity } from './enemy-entity';
import { EntityGrid } from './entity-grid';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import { TurnEngine } from './turn-engine';

/**
 * A slow sprite download held one turn for five minutes (Discord
 * 2026-12-24): every free tile a mid-floor spawn tried asked for the same
 * art again, with no limit over the lot. Owner's answer: ask up to three
 * times, then stand the Pokémon in as the Substitute, and never hold the
 * turn past a few seconds.
 */

const POOL = [{ id: '0019', name: 'Rattata' }];
const LEVEL = { levelMin: 7, levelMax: 7 };
const HOLD = BALANCE.spawnSpriteHoldMs;

function openFloor(size = 30): Tile[][] {
    return Array.from({ length: size }, () =>
        Array.from({ length: size }, () => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            return tile;
        }),
    );
}

const stalled = () => new Promise<never>(() => undefined);

/** Resolve `work` while the fake clock runs, and say how long it took on it. */
async function timed<T>(work: Promise<T>, limitMs = 60_000): Promise<{ value: T; ms: number }> {
    const start = performance.now();
    let out: { value: T; ms: number } | undefined;
    void work.then(value => (out = { value, ms: performance.now() - start }));
    for (let spent = 0; !out && spent <= limitMs; spent += 50) await vi.advanceTimersByTimeAsync(50);
    if (!out) throw new Error(`still waiting after ${limitMs} ms`);
    return out;
}

describe('a mid-floor spawn whose sprite does not come', () => {
    let standIn: ReturnType<typeof vi.spyOn>;
    let scene: never;

    beforeEach(async () => {
        // The dex is an import(): in before the clock is faked.
        await getDefaultMoveset('Rattata', 7);
        vi.useFakeTimers();
        scene = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { id: '0000', name: 'Substitute' })).scene as never;
        standIn = vi.spyOn(PMDAnimationDriver, 'standIn');
    });

    afterEach(() => {
        standIn.mockRestore();
        vi.useRealTimers();
    });

    const reinforce = (loadPokemon: () => Promise<unknown>) =>
        EnemySpawner.spawnSingleEnemy(
            scene, openFloor(), new EntityGrid(), { loadPokemon } as never, POOL, { x: 0, y: 0 }, 0, LEVEL,
        );

    const summon = (loadPokemon: () => Promise<unknown>, artBy?: number) =>
        EnemySpawner.spawnEnemyNear(
            scene, openFloor(), new EntityGrid(), { loadPokemon } as never, POOL, { x: 5, y: 5 }, 2, 0, LEVEL,
            undefined, artBy,
        );

    const art = () => new PokemonSpriteManager(scene, '0019');

    /** Its own species, level and moves, in the Substitute's art. */
    function expectStandIn(enemy: EnemyEntity | null): void {
        expect(enemy).toMatchObject({ speciesName: 'Rattata', pokemonId: '0019', stats: { level: 7 } });
        expect(enemy!.moves.length).toBeGreaterThan(0);
        expect(enemy!.moves).toContain('Tackle');
        expect(standIn).toHaveBeenCalledExactlyOnceWith(scene, '0019');
    }

    for (const [name, spawn] of [['a reinforcement', reinforce], ['a trap summon', summon]] as const) {
        it(`${name}: a stalled load holds the turn for the bound, once, then stands in`, async () => {
            const load = vi.fn(stalled);
            const { value, ms } = await timed(spawn(load));
            expect(ms).toBeGreaterThanOrEqual(HOLD);
            expect(ms).toBeLessThanOrEqual(HOLD + 50);
            // Still the same request: the loader would only hand it back.
            expect(load).toHaveBeenCalledTimes(1);
            expectStandIn(value);
        });

        it(`${name}: a failing load is asked for three times, not once a tile`, async () => {
            const load = vi.fn(() => Promise.resolve(undefined));
            const { value, ms } = await timed(spawn(load));
            expect(load).toHaveBeenCalledTimes(BALANCE.spawnSpriteTries);
            expect(ms).toBeLessThan(HOLD);
            expectStandIn(value);
        });

        it(`${name}: a second ask that works wears its own art`, async () => {
            const load = vi.fn<() => Promise<unknown>>()
                .mockRejectedValueOnce(new Error('503'))
                .mockResolvedValue(art());
            const { value } = await timed(spawn(load));
            expect(value?.speciesName).toBe('Rattata');
            expect(load).toHaveBeenCalledTimes(2);
            expect(standIn).not.toHaveBeenCalled();
        });
    }

    it('bodies that share a deadline share the wait, and art already in is still worn past it', async () => {
        const artBy = spawnArtDeadline();
        await timed(summon(stalled, artBy));
        expect((await timed(summon(stalled, artBy))).ms).toBeLessThanOrEqual(50);
        standIn.mockClear();
        await timed(summon(() => Promise.resolve(art()), artBy));
        expect(standIn).not.toHaveBeenCalled();
    });

    it('a scene that shut down gets no body', async () => {
        (scene as { sys?: unknown }).sys = { settings: { status: 8 } };
        expect((await timed(reinforce(() => Promise.resolve(undefined)))).value).toBeNull();
        expect(standIn).not.toHaveBeenCalled();
    });

    it('a stand-in survives a rebuild of the floor (a leader switch) whose art still will not come', async () => {
        const { value } = await timed(reinforce(stalled));
        const carry = captureEnemyCarry([value!]);
        const { value: rebuilt, ms } = await timed(
            EnemySpawner.respawnCarried(scene, new EntityGrid(), { loadPokemon: stalled } as never, carry),
        );
        expect(rebuilt.map(enemy => enemy.id)).toEqual([value!.id]);
        expect(ms).toBeLessThanOrEqual(HOLD + 50);
    });

    // ── The engine's own calls ──

    function engineOn(loadPokemon: () => Promise<unknown>) {
        const log: string[] = [];
        const engine = new TurnEngine(
            {
                belly: () => 100, depleteBelly: () => undefined, phase: () => 'world', tickWeather: () => null, turnNumber: () => 1,
                currentWeather: () => null, inventory: () => [], dungeonActive: () => true,
                addMessage: pushLogKeys(log), syncEntities: () => undefined,
            } as never,
            new EntityGrid(),
            { getTileAt: () => null } as never,
            {
                id: 'player', speciesName: 'Pikachu', pokemonId: '0025', position: { x: 0, y: 0 }, direction: 'down',
                stats: createEntityStats('Pikachu', 10), moves: ['Tackle'], isPlayer: true, isAlly: false,
                statuses: [], lockInput: () => undefined,
            } as never,
            { getTrapLocations: () => [], getItemLocations: () => [] } as never,
        );
        const inside = engine as unknown as {
            running: boolean;
            processWorldPhase(scope: string): Promise<boolean>;
            summonFromTrap(pos: { x: number; y: number }, summon: { count: number }): Promise<void>;
            hasTrapAt(pos: { x: number; y: number }): boolean;
        };
        inside.running = true;
        inside.hasTrapAt = () => false;
        engine.setSpawnerContext(scene, openFloor(), { loadPokemon } as never, POOL, LEVEL);
        engine.setFloorTurnLimit(0);
        return { engine, inside, log };
    }

    it('the world phase ends at the bound with the reinforcement on the floor, and names it while it waits', async () => {
        const { engine, inside, log } = engineOn(stalled);
        engine.setTurnsOnFloor(BALANCE.reinforcementIntervalTurns - 1);
        const phase = inside.processWorldPhase('shared');
        await vi.advanceTimersByTimeAsync(HOLD / 2);
        expect(engine.loopDiagnostics().awaiting.map(entry => entry.label)).toEqual(['reinforcement']);
        expect((await timed(phase)).ms).toBeLessThanOrEqual(HOLD / 2 + 50);
        expect(engine.getAllEnemies().map(enemy => enemy.speciesName)).toEqual(['Rattata']);
        expect(log).toContain('dungeon.log.floor.reinforcement');
    });

    it('a floor that ended during the wait takes no late body', async () => {
        const { engine, inside, log } = engineOn(stalled);
        const announced = vi.fn();
        engine.onReinforcementSpawned = announced;
        engine.setTurnsOnFloor(BALANCE.reinforcementIntervalTurns - 1);
        const phase = inside.processWorldPhase('shared');
        await vi.advanceTimersByTimeAsync(HOLD / 2);
        engine.halt();
        await timed(phase);
        expect(engine.getAllEnemies()).toEqual([]);
        expect(announced).not.toHaveBeenCalled();
        expect(log).not.toContain('dungeon.log.floor.reinforcement');
    });

    it('a trap that summons several is held once, not once a body', async () => {
        const { engine, inside } = engineOn(stalled);
        const { ms } = await timed(inside.summonFromTrap({ x: 5, y: 5 }, { count: 3 }));
        expect(ms).toBeLessThanOrEqual(HOLD + 150);
        expect(engine.getAllEnemies()).toHaveLength(3);
    });
});
