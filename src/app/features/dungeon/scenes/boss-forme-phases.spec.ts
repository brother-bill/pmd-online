import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { BALANCE } from '../../../shared/config/balance.config';
import { DEOXYS_BOSS_KIT, getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { bossFormeChange } from '../config/boss-encounters.config';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { AppEvents, EventBus } from '../../../shared/events';

/**
 * Deoxys at Meteor Cave is three formes in a row (owner R82): each fall with
 * a forme to come stands the next one up on its tile, built the way
 * `spawnBosses` builds a boss, and only the last fall ends the fight. Driven
 * over a stand-in `DungeonScene`, as `boss-spawn-lifecycle.spec.ts` drives
 * the spawn, with a fake engine standing in for the board.
 */

type Floor = BossFloor & Record<string, unknown>;

function harness(opts: { variantId?: string; def?: DungeonDef } = {}) {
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
    const def = opts.def ?? getDungeonById('meteor-cave')!;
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
            contentsRunSeed: () => 42,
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
        // Each forme fights with the row's two attacks, past the boss power cap (owner 2026-12-24).
        for (const forme of [defense, attack]) expect(forme).toMatchObject({ moves: [...DEOXYS_BOSS_KIT], ignoresPowerCap: true });
        // Each forme's hits are eased by its own row.
        expect(attack.bossDamageScale).toBe(BALANCE.attackKitDamageScale['Deoxys-Attack']);
        expect(defense.bossDamageScale).toBe(BALANCE.attackKitDamageScale['Deoxys-Defense']);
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
        expect(h.board[0]).toMatchObject({ moves: [...DEOXYS_BOSS_KIT], ignoresPowerCap: true, bossDamageScale: BALANCE.attackKitDamageScale['Deoxys-Speed'] });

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

/**
 * A boss fought in phases as a real `TurnEngine` fights it: the engine's
 * annihilation gate asks the boss floor first, as `DungeonScene` wires it,
 * and the win is the engine's own hook. The board is the engine's.
 */
function realFight(h: ReturnType<typeof harness>) {
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 30),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
        holdPrompt: vi.fn(() => release),
    };
    const release = vi.fn();
    const engine = new TurnEngine(store as never, h.grid, { getTileAt: () => ({ type: 2 }) } as never, playerAdapter as never, {} as never);
    (engine as unknown as { running: boolean }).running = true;
    engine.setAnnihilationVictory(true);
    engine.setAnnihilationGate(() => !h.floor.holdForNextForme());
    const won = vi.fn(() => {
        // What the outro is handed: the board as the last fall left it.
        wins.push(engine.getAllEnemies().map(e => e.id));
    });
    const wins: string[][] = [];
    engine.onAnnihilationVictory = won;
    Object.assign(h.scene, { turnEngine: engine });
    vi.spyOn(EnemyEntity.prototype, 'playFaint').mockResolvedValue(undefined);
    const fallen: string[] = [];
    const onDefeat = (data: { entityId: string }) => fallen.push(data.entityId);
    EventBus.on(AppEvents.ENTITY_DEFEATED, onDefeat);
    const off = () => EventBus.off(AppEvents.ENTITY_DEFEATED, onDefeat);
    return { engine, store, won, wins, fallen, release, off };
}

/** A made-up boss fought in three phases: nothing here is Deoxys's. */
function threePhaseDungeon(): DungeonDef {
    const base = getDungeonById('tiny-woods')!;
    return {
        ...base,
        id: 'fake-three-phase-cave',
        boss: { species: 'Bulbasaur', dexNo: 1, script: 'phases', phases: ['Bulbasaur', 'Ivysaur', 'Venusaur'] },
    };
}

describe('Dev tools\' Defeat every enemy on a boss fought in phases (owner playtest 2026-11-29)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('a made-up three-phase boss: every phase falls in turn through the real defeat, and the fight is won once, on the last', async () => {
        const h = harness({ def: threePhaseDungeon() });
        const fight = realFight(h);
        try {
            const [first] = await h.floor.spawnBosses();
            fight.engine.setEnemies([first]);

            const felled = await h.floor.resolveWholeFightForDev(false, next => fight.engine.debugDefeatAllEnemies({ next }));

            expect(felled).toBe(3);
            expect(fight.fallen).toEqual(['boss-0', 'boss-0-forme-1', 'boss-0-forme-2']);
            expect(h.engine.addMessage).not.toHaveBeenCalled();
            expect(h.floor.formeSnapshot()).toMatchObject({ formes: ['Bulbasaur', 'Ivysaur', 'Venusaur'], index: 2, standing: 2, changing: false });
            // The win's hook ran once, after the last phase, with the board empty.
            expect(fight.won).toHaveBeenCalledOnce();
            expect(fight.wins).toEqual([[]]);
            expect(fight.engine.isLive()).toBe(false);
            // The prompt was held across every phase and handed back once.
            expect(fight.release).toHaveBeenCalledOnce();
            expect(h.errors).toEqual([]);
        } finally {
            fight.off();
        }
    });

    it('Deoxys: the formes rise without their lines while the Boss phase scenes switch is off, and say them while it is on', async () => {
        for (const phaseScenes of [false, true]) {
            const h = harness();
            const fight = realFight(h);
            try {
                const [defense] = await h.floor.spawnBosses();
                fight.engine.setEnemies([defense]);
                await h.floor.resolveWholeFightForDev(phaseScenes, next => fight.engine.debugDefeatAllEnemies({ next }));
                expect(fight.fallen).toEqual(['boss-0', 'boss-0-forme-1', 'boss-0-forme-2']);
                expect(fight.won).toHaveBeenCalledOnce();
                const said = h.say.mock.calls.map(([lines]) => (lines as { text: string }[]).map(line => line.text));
                expect(said, `phase scenes ${phaseScenes}`).toEqual(
                    phaseScenes ? [['story.keeper.deoxys.forme.attack'], ['story.keeper.deoxys.forme.speed']] : [],
                );
            } finally {
                fight.off();
                vi.restoreAllMocks();
            }
        }
    });

    it('a fall in play after the press says its line again: the mute lasts the press', async () => {
        const h = harness();
        const [defense] = await h.floor.spawnBosses();
        h.board.push(defense);
        await h.floor.resolveWholeFightForDev(false, async () => undefined);
        h.fall(defense);
        h.floor.holdForNextForme();
        await settle(h.floor);
        expect(h.say).toHaveBeenCalledOnce();
    });

    it('a boss fought as itself just falls: nothing is waited for', async () => {
        const h = harness({ def: getDungeonById('tiny-woods')! });
        const fight = realFight(h);
        try {
            const [boss] = await h.floor.spawnBosses();
            fight.engine.setEnemies([boss]);
            expect(await h.floor.resolveWholeFightForDev(false, next => fight.engine.debugDefeatAllEnemies({ next }))).toBe(1);
            expect(fight.won).toHaveBeenCalledOnce();
        } finally {
            fight.off();
        }
    });
});
