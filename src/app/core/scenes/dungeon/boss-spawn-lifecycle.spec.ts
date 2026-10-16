import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { EnemyEntity } from '../../../shared/lib/dungeon/turn-system/enemy-entity';

/** `spawnBosses` on the stand-in's boss floor — a real controller over its fields. */
const spawn = (scene: object): Promise<EnemyEntity[]> =>
    (scene as unknown as { bossFloor: BossFloor }).bossFloor.spawnBosses();
function harness(count: number) {
    const grid = new EntityGrid();
    const bodies: { destroy: ReturnType<typeof vi.fn> }[] = [];
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => {
        const sprite = { scene: {}, destroy: vi.fn() };
        const shadow = { scene: {}, destroy: vi.fn() };
        bodies.push(sprite);
        return { sprite, shadow } as unknown as ReturnType<PMDAnimationDriver['initSprites']>;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => {});
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => {});
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        player: {}, entityGrid: grid,
        bossArena: { bossSpawns: Array.from({ length: count }, (_, i) => ({ x: i + 1, y: 1 })) },
        run: {
            dungeon: () => ({ boss: { species: 'Bidoof', dexNo: 399, count } }),
            runInstanceId: () => 'original-run', runSeed: () => 42,
            bossLevel: () => 5, dl: () => 5, isRaid: () => false, isPit: () => false, isActive: () => true,
        },
        dungeonTurnStore: { floorNumber: () => 3 },
        session: { isActive: () => false },
        pokemonLoader: { loadPokemon: vi.fn() },
    });
    return { scene, grid, bodies };
}
describe('combat boss spawn visit ownership', () => {
    afterEach(() => vi.restoreAllMocks());
    it('stops before sprite loading if the run changes during asynchronous move lookup', async () => {
        const h = harness(1);
        const pending = spawn(h.scene);
        Object.assign(h.scene.run, { runInstanceId: () => 'next-run' });
        expect(await pending).toEqual([]);
        expect(h.scene.pokemonLoader.loadPokemon).not.toHaveBeenCalled();
        expect(h.bodies).toHaveLength(0);
    });
    it('does not construct or insert an old boss into a new visit when its loader resolves late', async () => {
        const h = harness(1);
        let finish!: (manager: object) => void;
        h.scene.pokemonLoader.loadPokemon.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const pending = spawn(h.scene);
        await vi.waitFor(() => expect(h.scene.pokemonLoader.loadPokemon).toHaveBeenCalledOnce());
        const nextGrid = new EntityGrid();
        Object.assign(h.scene, { entityGrid: nextGrid, player: {} });
        finish({});
        expect(await pending).toEqual([]);
        expect(nextGrid.getAllEnemies()).toEqual([]);
        expect(h.grid.getAllEnemies()).toEqual([]);
        expect(h.bodies).toHaveLength(0);
    });
    it('disposes the bodies it already owns when a later swarm load crosses into a new visit', async () => {
        const h = harness(2);
        let finish!: (manager: object) => void;
        h.scene.pokemonLoader.loadPokemon.mockResolvedValueOnce({})
            .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        const pending = spawn(h.scene);
        await vi.waitFor(() => expect(h.scene.pokemonLoader.loadPokemon).toHaveBeenCalledTimes(2));
        expect(h.grid.getAllEnemies()).toHaveLength(1);
        const nextGrid = new EntityGrid();
        Object.assign(h.scene, { entityGrid: nextGrid });
        finish({});
        expect(await pending).toEqual([]);
        expect(h.grid.getAllEnemies()).toEqual([]);
        expect(nextGrid.getAllEnemies()).toEqual([]);
        expect(h.bodies).toHaveLength(1);
        expect(h.bodies[0].destroy).toHaveBeenCalledOnce();
    });
});
