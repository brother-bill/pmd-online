import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { bossFormeChange } from '../config/boss-encounters.config';

/**
 * Deoxys at Meteor Cave is three formes in a row (owner R82): each fall with
 * a forme to come stands the next one up on its tile, built the way
 * `spawnBosses` builds a boss, and only the last fall ends the fight. Driven
 * over a stand-in `DungeonScene`, as `boss-spawn-lifecycle.spec.ts` drives
 * the spawn, with a fake engine standing in for the board.
 */

type Floor = BossFloor & Record<string, unknown>;

function harness(opts: { variantId?: string } = {}) {
    const grid = new EntityGrid();
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => {
        const sprite = { scene: {}, destroy: vi.fn(), setTint: vi.fn() };
        const shadow = { scene: {}, destroy: vi.fn() };
        return { sprite, shadow } as unknown as ReturnType<PMDAnimationDriver['initSprites']>;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => {});
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => {});
    const dressed: string[] = [];
    vi.spyOn(EnemyEntity.prototype, 'dressAsForme').mockImplementation(function (this: EnemyEntity) {
        dressed.push(this.speciesName);
    });
    const board: EnemyEntity[] = [];
    const engine = {
        getAllEnemies: () => [...board],
        addReplicatedEnemy: vi.fn((enemy: EnemyEntity) => {
            board.push(enemy);
            return true;
        }),
        replaceEnemy: vi.fn((previous: EnemyEntity, next: EnemyEntity) => {
            board.splice(board.indexOf(previous), 1, next);
            return true;
        }),
        isLive: () => true,
        addMessage: vi.fn(),
        recheckAnnihilation: vi.fn(),
    };
    const fall = (enemy: EnemyEntity) => board.splice(board.indexOf(enemy), 1);
    const def = getDungeonById('meteor-cave')!;
    const say = vi.fn().mockResolvedValue({});
    const errors: unknown[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        player: {},
        entityGrid: grid,
        turnEngine: engine,
        playerAdapter: { holdPrompt: () => vi.fn() },
        bossArena: { bossSpawns: [{ x: 9, y: 4 }] },
        run: {
            dungeon: () => def,
            runInstanceId: () => 'run-1',
            runSeed: () => 42,
            bossLevel: () => 30,
            dl: () => 5,
            isRaid: () => false,
            isPit: () => false,
            isActive: () => true,
        },
        dungeonTurnStore: { floorNumber: () => 6, setCutsceneActive: vi.fn() },
        session: { isActive: () => false },
        pokemonLoader: {
            loadPokemon: vi.fn(async () => ({ getCurrentVariantId: () => opts.variantId ?? '0000' })),
        },
        crashReports: { reportRejection: () => (error: unknown) => errors.push(error) },
        storySay: { say, close: vi.fn() },
        buildDungeonStoryScript: async () => ({
            as: (speaker: object) => (key: string, emotion: string) => ({ text: key, speaker: { ...speaker, emotion } }),
            hero: (key: string) => ({ text: key }),
            partner: (key: string) => ({ text: key }),
            narrator: (key: string) => ({ text: key }),
        }),
        floorEncounterStage: () => null,
        seedFloorSyncEnemies: vi.fn(),
        // The class field a real scene starts with; the stand-in skips field initializers.
        _cutsceneActive: false,
    });
    const floor = (scene as unknown as { bossFloor: Floor }).bossFloor;
    return { scene, floor, grid, board, engine, fall, say, errors, dressed };
}

/** Let the forme change in flight finish (its loads and its line). */
async function settle(floor: BossFloor): Promise<void> {
    await vi.waitFor(() => expect(floor.formeSnapshot()?.changing).toBe(false));
}

describe('Deoxys\'s three formes (owner R82)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('opens the fight on Deoxys-Defense under the first boss id, in its own form', async () => {
        const h = harness();
        const [boss] = await h.floor.spawnBosses();
        expect(boss.id).toBe('boss-0');
        expect(boss.speciesName).toBe('Deoxys-Defense');
        expect(boss.isBoss).toBe(true);
        const call = h.scene.pokemonLoader.loadPokemon.mock.calls[0] as unknown[];
        expect(call[1]).toBe('0386');
        expect(call[3]).toMatchObject({ form: '0002' });
        expect(h.floor.formeSnapshot()).toMatchObject({ index: 0, standing: 0, changing: false });
    });

    it('stands Attack, then Speed, on the fallen forme\'s tile at full HP, and lets only the last fall end it', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        defense.position = { x: 7, y: 5 };
        const defenseMax = defense.stats.maxHp;

        h.fall(defense);
        expect(h.floor.holdForNextForme()).toBe(true);
        // Asked again while the forme loads: still held, and nothing doubles.
        expect(h.floor.holdForNextForme()).toBe(true);
        await settle(h.floor);
        const attack = h.board[0];
        expect(attack.id).toBe('boss-0-forme-1');
        expect(attack.speciesName).toBe('Deoxys-Attack');
        expect(attack.position).toEqual({ x: 7, y: 5 });
        expect(attack.stats.hp).toBe(attack.stats.maxHp);
        // Same HP formula: every Deoxys forme has base 50 HP.
        expect(attack.stats.maxHp).toBe(defenseMax);
        expect(attack.isBoss).toBe(true);
        expect(h.engine.addReplicatedEnemy).toHaveBeenCalledTimes(1);
        expect(h.scene.seedFloorSyncEnemies).toHaveBeenCalledTimes(1);
        expect(h.engine.addMessage).toHaveBeenCalledWith('dungeon.log.boss.forme-change', { name: 'Deoxys-Attack' });

        h.fall(attack);
        expect(h.floor.holdForNextForme()).toBe(true);
        await settle(h.floor);
        expect(h.board.map(e => [e.id, e.speciesName])).toEqual([['boss-0-forme-2', 'Deoxys-Speed']]);

        h.fall(h.board[0]);
        expect(h.floor.holdForNextForme()).toBe(false);
        expect(h.errors).toEqual([]);
    });

    it('says one line per change, in the new forme\'s face, and holds the input while it is up', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        h.fall(defense);
        h.floor.holdForNextForme();
        await settle(h.floor);
        expect(h.say).toHaveBeenCalledTimes(1);
        const [lines] = h.say.mock.calls[0] as [{ text: string; speaker: Record<string, unknown> }[]];
        expect(lines.map(line => line.text)).toEqual(['story.keeper.deoxys.forme.attack']);
        expect(lines[0].speaker).toMatchObject({ species: 'Deoxys-Attack', dexNo: 386, name: 'Deoxys', variant: { variantId: '0001' } });
        expect(h.scene.dungeonTurnStore.setCutsceneActive).toHaveBeenCalledWith(true);
        expect(h.scene.dungeonTurnStore.setCutsceneActive).toHaveBeenLastCalledWith(false);
        expect(h.scene.storySay.close).toHaveBeenCalled();
        // Both changes have a line; the opening forme has none of its own.
        expect(bossFormeChange('meteor-cave', 'Deoxys-Attack')).not.toBeNull();
        expect(bossFormeChange('meteor-cave', 'Deoxys-Speed')).not.toBeNull();
        expect(bossFormeChange('meteor-cave', 'Deoxys-Defense')).toBeNull();
    });

    it('tints and names a forme the CDN drew as the base sprite, and leaves one in its own art alone', async () => {
        const fallback = harness({ variantId: '0000' });
        await fallback.floor.spawnBosses();
        expect(fallback.dressed).toEqual(['Deoxys-Defense']);
        vi.restoreAllMocks();
        const own = harness({ variantId: '0002' });
        await own.floor.spawnBosses();
        expect(own.dressed).toEqual([]);
    });

    it('restores the carried forme and its HP on a same-floor rebuild', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        h.fall(defense);
        h.floor.holdForNextForme();
        await settle(h.floor);
        const attack = h.board[0];
        const [rebuilt] = await h.floor.spawnBosses([{ id: attack.id, position: { x: 3, y: 2 }, hp: 11 }]);
        expect(rebuilt.id).toBe('boss-0-forme-1');
        expect(rebuilt.speciesName).toBe('Deoxys-Attack');
        expect(rebuilt.stats.hp).toBe(11);
        expect(rebuilt.position).toEqual({ x: 3, y: 2 });
        expect(h.floor.formeSnapshot()).toMatchObject({ index: 1, standing: 1 });
    });

    it('stands the forme that was still loading when the floor was rebuilt, on the fallen one\'s tile', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        defense.position = { x: 6, y: 6 };
        h.fall(defense);
        // The change starts, and the floor is rebuilt (a new engine) before it lands.
        h.floor.holdForNextForme();
        Object.assign(h.scene, { turnEngine: { ...h.engine, recheckAnnihilation: vi.fn() } });
        const [rebuilt] = await h.floor.spawnBosses([]);
        expect(rebuilt.id).toBe('boss-0-forme-1');
        expect(rebuilt.speciesName).toBe('Deoxys-Attack');
        expect(rebuilt.stats.hp).toBe(rebuilt.stats.maxHp);
        expect(rebuilt.position).toEqual({ x: 6, y: 6 });
    });

    it('replaces a plain copy the roster repair stood under the forme\'s id, keeping its HP', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        h.fall(defense);
        const copy = { id: 'boss-0-forme-1', speciesName: 'Deoxys-Attack', stats: { hp: 5 } } as unknown as EnemyEntity;
        h.board.push(copy);
        h.floor.holdForNextForme();
        await settle(h.floor);
        expect(h.engine.replaceEnemy).toHaveBeenCalledWith(copy, expect.objectContaining({ id: 'boss-0-forme-1' }));
        expect(h.board[0]).not.toBe(copy);
        expect(h.board[0].isBoss).toBe(true);
        expect(h.board[0].stats.hp).toBe(5);
    });

    it('stands nothing on a loop that stopped under the load, and asks the gate again', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        h.fall(defense);
        Object.assign(h.engine, { isLive: () => false });
        h.floor.holdForNextForme();
        await settle(h.floor);
        expect(h.board).toEqual([]);
        expect(h.engine.recheckAnnihilation).toHaveBeenCalledOnce();
    });

    it('a boss fought as itself never holds the fight', async () => {
        const h = harness();
        Object.assign(h.scene.run, { dungeon: () => getDungeonById('tiny-woods') });
        expect(h.floor.holdForNextForme()).toBe(false);
        expect(h.floor.formeSnapshot()).toBeNull();
    });
});
