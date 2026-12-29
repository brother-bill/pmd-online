import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { storyBossShiny } from '../lib/boss/boss-variant';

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
            runInstanceId: () => 'original-run', runSeed: () => 42, contentsRunSeed: () => 42,
            bossLevel: () => 5, guardianStrength: () => undefined, dl: () => 5, isRaid: () => false, isPit: () => false, isActive: () => true,
        },
        dungeonTurnStore: { floorNumber: () => 3 },
        session: { isActive: () => false },
        pokemonLoader: { loadPokemon: vi.fn() },
        battleSfx: { preload: vi.fn() },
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

describe('the members of a group boss that may ask to join are the ones that sparkle (doc 03 §2)', () => {
    afterEach(() => vi.restoreAllMocks());

    /** A contents seed whose boss floor (3) draws exactly these of the two slots shiny. */
    const seedFor = (slots: readonly number[]): number => {
        for (let seed = 1; ; seed++) if ([0, 1].every(i => storyBossShiny(seed, 3, i) === slots.includes(i))) return seed;
    };
    const arena = (slots: readonly number[]) => {
        const h = harness(2);
        const seed = seedFor(slots);
        Object.assign(h.scene.run, { contentsRunSeed: () => seed });
        h.scene.pokemonLoader.loadPokemon.mockResolvedValue({});
        return { ...h, floor: (h.scene as unknown as { bossFloor: BossFloor }).bossFloor };
    };

    it.each([[[]], [[0]], [[1]], [[0, 1]]])('shiny slots %j', async slots => {
        const { floor } = arena(slots);
        const bodies = await floor.spawnBosses();
        expect(bodies.map(body => body.isShiny)).toEqual([0, 1].map(i => slots.includes(i)));
        expect(floor.shinySlots).toEqual(slots);
        expect(floor.guardianShiny).toBe(slots.length > 0);
    });

    it('a shiny member already beaten when the floor is rebuilt still counts', async () => {
        const { floor } = arena([0]);
        const bodies = await floor.spawnBosses([{ id: 'boss-1', position: { x: 2, y: 1 }, hp: 3 }]);
        expect(bodies.map(body => body.id)).toEqual(['boss-1']);
        expect(floor.shinySlots).toEqual([0]);
    });

    it('a story crew of several is not the dungeon\'s boss: none of it asks', async () => {
        const { floor, scene } = arena([0, 1]);
        Object.assign(scene.run, { storyRun: () => ({ crew: [{ species: 'Bidoof', dexNo: 399 }, { species: 'Bidoof', dexNo: 399 }] }) });
        expect((await floor.spawnBosses()).map(body => body.isShiny)).toEqual([true, true]);
        expect(floor.shinySlots).toEqual([]);
    });
});

describe('the crowd a boss is scaled to (`bossCrowd`)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('the wall is the team\'s it began with: a member gone since does not lower it on a rebuild', async () => {
        const { scene, grid } = harness(1);
        scene.pokemonLoader.loadPokemon.mockResolvedValue({});
        const { bossFloor: floor } = scene as unknown as { bossFloor: BossFloor };
        const partner = { id: 'mate', isAlly: true, position: { x: 8, y: 8 }, stats: { hp: 9 } };
        grid.add(partner as never);
        const [first] = await floor.spawnBosses();
        for (const body of grid.getAllEnemies()) grid.remove(body);
        grid.remove(partner as never);
        const carry = [{ id: 'boss-0', position: { x: 1, y: 1 }, hp: first.stats.hp }];
        const [again] = await floor.spawnBosses(carry);
        expect(again.stats).toMatchObject({ hp: first.stats.hp, maxHp: first.stats.maxHp });
        // Gone before the fight, it is not counted: a lower wall
        for (const body of grid.getAllEnemies()) grid.remove(body);
        expect((await floor.spawnBosses())[0].stats.maxHp).toBeLessThan(first.stats.maxHp);
    });
});
