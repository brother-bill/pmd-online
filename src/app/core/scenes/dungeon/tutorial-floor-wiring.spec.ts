import { of, Subject } from 'rxjs';
import { AppEvents } from '../../../shared/events';
import { SimpleDungeonRenderer } from '../../../shared/lib/dungeon/dungeon-renderer/simple-dungeon-renderer';
import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { DungeonStateManager } from '../../../shared/lib/dungeon/dungeon-state';
import { DungeonGenerator } from '../../../shared/lib/dungeon/dungeon-generator/dungeon-generator';
import { EnemySpawner } from '../../../shared/lib/dungeon/turn-system/enemy-spawner';
import type { EnemyEntity } from '../../../shared/lib/dungeon/turn-system/enemy-entity';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';
import { BALANCE } from '../../../shared/config/balance.config';
import { TUTORIAL_FLOOR } from '../../../shared/config/tutorial.config';
import { TUTORIAL_TIPS } from '../../../shared/config/tutorial-lines';
import type { TutorialFloorPlan } from '../../../shared/lib/dungeon/tutorial/tutorial-floor';

// Exercise scene branches with real generation/state/coach; Phaser rendering
// and CDN sprite loading are the seams replaced by these stand-ins.

const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function fixture() {
    vi.spyOn(SimpleDungeonRenderer.prototype, 'renderTiles').mockImplementation(() => undefined);
    vi.spyOn(SimpleDungeonRenderer.prototype, 'destroy').mockImplementation(() => undefined);
    const handlers = new Map<string, ((data: { x: number; y: number; itemKey: string; count: number }) => unknown)[]>();
    const state = new DungeonStateManager();
    let turn = 0;
    let phase = 'player';
    let active = true;
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        onBus: (event: string, handler: (data: { x: number; y: number; itemKey: string; count: number }) => unknown) => {
            handlers.set(event, [...handlers.get(event) ?? [], handler]);
        },
        input: { keyboard: { on: vi.fn() } },
        add: { container: () => ({}) },
        textures: { exists: () => false },
        run: {
            isTutorial: () => true, isActive: () => active, isDojo: () => false,
            isPit: () => false, isRaid: () => false, dl: () => 3,
            floorSeed: () => 42, stairsLeadToBoss: vi.fn(() => false),
            endRun: vi.fn(),
        },
        dungeonLoader: { load: async () => true, atlasKey: () => 'test', unloadAllExcept: vi.fn(), unload: vi.fn() },
        dungeonState: state,
        logger: { info: vi.fn() },
        last: (values: unknown[]) => values.at(-1),
        clearBazaarStalls: vi.fn(),
        stockKecleonShop: vi.fn(), placeSealedStairs: vi.fn(),
        placeStairSprites: vi.fn(), drawVisibleTraps: vi.fn(),
        entityGrid: new EntityGrid(), pokemonLoader: {}, enemies: [],
        turnEngine: { setSpawnerContext: vi.fn(), setExperienceYieldLevel: vi.fn() },
        dungeonTurnStore: {
            turnNumber: () => turn, phase: () => phase,
            groundMenuOpen: () => false, moveWheelOpen: () => false,
            belly: () => 100, maxBelly: () => 100, floorNumber: () => 1,
            endDungeon: vi.fn(), setCutsceneActive: vi.fn(),
        },
        playerAdapter: { position: { x: 0, y: 0 }, stats: { level: 5, hp: 20, maxHp: 20 } },
        roomIndexAt: () => 1,
        buildDungeonStoryScript: async () => ({ partner: (key: string) => ({ key }) }),
        dialogService: { open: vi.fn(() => ({ closed: of(undefined), close: vi.fn() })), hasOpenDialogs: () => false },
        chat: { inputCaptured: () => false },
        setGraypatch: vi.fn(),
        session: { updateLocalStatus: vi.fn() },
        db: { saveRunState: vi.fn() },
        cleanupTurnSystem: vi.fn(), changeScene: vi.fn(),
        floorEntry: { begin: vi.fn(), clear: vi.fn(), card: () => null },
        storyDirector: { moment: vi.fn() },
    }) as DungeonScene;
    return { scene, state, handlers, nextTurn: () => turn++, setPhase: (value: string) => phase = value, setActive: (value: boolean) => active = value };
}

describe('DungeonScene scripted tutorial floor', () => {
    it('builds only authored loot and spawns only the planned encounters at their exact tiles', async () => {
        const { scene, state } = fixture();
        const generation = vi.spyOn(DungeonGenerator, 'generateReachableFloor');
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const plan = scene.tutorialState().plan!;
        expect(plan.items.map(item => item.itemId)).toEqual(TUTORIAL_FLOOR.items);
        expect(plan.enemies.map(({ species, level }) => ({ species, level }))).toEqual(TUTORIAL_FLOOR.enemies);
        expect(state.getItemLocations().map(item => item.itemKey).sort()).toEqual([...TUTORIAL_FLOOR.items].sort());
        expect(state.getTrapLocations()).toEqual([]);
        expect(state.getStairLocations()).toHaveLength(1);
        expect(generation.mock.calls[0][0].hiddenStairs).toBe(false);
        expect(generation.mock.calls[0][0].floorProperties?.enemy_density).toBe(0);
        const owned = scene as unknown as {
            dungeonGenerationResult: ReturnType<typeof DungeonGenerator.generateReachableFloor>['result'];
            stockKecleonShop: () => void; placeSealedStairs: () => void;
        };
        expect(owned.stockKecleonShop).not.toHaveBeenCalled();
        expect(owned.placeSealedStairs).not.toHaveBeenCalled();
        const spawn = vi.spyOn(EnemySpawner, 'spawnEnemyNear').mockImplementation(async (...args) => ({
            id: `tutorial-${args[7]}`, speciesName: args[4][0].name,
            position: { ...args[5] }, stats: { level: args[8]!.levelMin },
        }) as EnemyEntity);
        const reinforcements = vi.spyOn(EnemySpawner, 'spawnEnemies');
        const tiles = owned.dungeonGenerationResult.generationSteps.at(-1)!.dungeon_data.list_tiles;
        const enemies = await call(scene, 'spawnTutorialEnemies', tiles) as EnemyEntity[];
        expect(enemies.map(enemy => ({ species: enemy.speciesName, pos: enemy.position, level: enemy.stats.level })))
            .toEqual(plan.enemies);
        const gridOwner = scene as unknown as { entityGrid: EntityGrid; turnEngine: { setSpawnerContext: () => void; setExperienceYieldLevel: (level: number) => void } };
        for (const enemy of enemies) expect(gridOwner.entityGrid.getAt(enemy.position)).toBe(enemy);
        expect(gridOwner.turnEngine.setSpawnerContext).not.toHaveBeenCalled();
        expect(gridOwner.turnEngine.setExperienceYieldLevel).toHaveBeenCalledWith(BALANCE.tutorialExperienceLevel);
        expect(spawn.mock.calls.map(args => ({
            species: args[4][0].name, pos: args[5], radius: args[6], level: args[8]?.levelMin,
        }))).toEqual(plan.enemies.map(enemy => ({ ...enemy, radius: 0 })));
        expect(reinforcements).not.toHaveBeenCalled();
    });

    it('never writes a quicksave, arms graypatch, or announces a normal floor card', async () => {
        const { scene } = fixture();
        await call(scene, 'quicksaveRun');
        await call(scene, 'maybeArmGraypatch', false, { x: 0, y: 0 });
        call(scene, 'beginFloorEntry', 1);
        const owned = scene as unknown as {
            db: { saveRunState: () => void }; floorEntry: { begin: () => void };
            storyDirector: { moment: () => void };
        };
        expect(owned.db.saveRunState).not.toHaveBeenCalled();
        expect(owned.floorEntry.begin).not.toHaveBeenCalled();
        expect(owned.storyDirector.moment).not.toHaveBeenCalled();
    });

    it('speaks once per completed turn, with pickup tips queued behind the first partner line', async () => {
        const { scene, nextTurn, setPhase, handlers } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const owned = scene as unknown as {
            tutorialCoach: { pickedUp: (key: string) => void };
            dialogService: { open: ReturnType<typeof vi.fn> };
            tutorialPlan: TutorialFloorPlan;
        };
        call(scene, 'setupEventHandlers');
        handlers.get(AppEvents.ITEM_PICKED_UP)![0]({ x: 0, y: 0, itemKey: 'oran_berry', count: 1 });
        await call(scene, 'pollTutorialCoach');
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns']);
        nextTurn();
        setPhase('enemy');
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns']);
        setPhase('player');
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'oran']);
        expect(owned.dialogService.open.mock.calls.map(args => args[1].data.lines)).toEqual([
            [{ key: TUTORIAL_TIPS.turns }], [{ key: TUTORIAL_TIPS.oran }],
        ]);
    });

    it('ends the tutorial at its stairs without a clear or a parked save', async () => {
        const { scene } = fixture();
        await call(scene, 'performFloorAdvance');
        const owned = scene as unknown as {
            run: { endRun: () => void }; cleanupTurnSystem: () => void;
            changeScene: () => void; db: { saveRunState: () => void };
        };
        expect(owned.run.endRun).toHaveBeenCalledOnce();
        expect(owned.cleanupTurnSystem).toHaveBeenCalledOnce();
        expect(owned.changeScene).toHaveBeenCalledOnce();
        expect(owned.db.saveRunState).not.toHaveBeenCalled();
    });
});


describe('tutorial coach visit lifetime', () => {
    const prepare = async () => {
        const h = fixture();
        await call(h.scene, 'buildDungeon', 'DeepDuskForest1', 1);
        return h;
    };
    const owned = (scene: DungeonScene) => scene as unknown as {
        buildDungeonStoryScript: () => Promise<{ partner: (key: string) => { key: string } }>;
        dialogService: { open: ReturnType<typeof vi.fn>; hasOpenDialogs: () => boolean };
        dungeonRenderer: { destroy: () => void };
    };

    it('holds input while preparing a tip, then declines an orphaned dialog after shutdown', async () => {
        const { scene } = await prepare();
        let resolve!: (script: { partner: (key: string) => { key: string } }) => void;
        owned(scene).buildDungeonStoryScript = () => new Promise(done => { resolve = done; });
        const speaking = call(scene, 'pollTutorialCoach');
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        owned(scene).dungeonRenderer = { destroy: vi.fn() };
        call(scene, 'onShutdown');
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
        resolve({ partner: key => ({ key }) });
        await speaking;
        expect(owned(scene).dialogService.open).not.toHaveBeenCalled();
    });

    it('does not open a delayed tip after the run ends before scene shutdown', async () => {
        const { scene, setActive } = await prepare();
        let resolve!: (script: { partner: (key: string) => { key: string } }) => void;
        owned(scene).buildDungeonStoryScript = () => new Promise(done => { resolve = done; });
        const speaking = call(scene, 'pollTutorialCoach');
        setActive(false);
        resolve({ partner: key => ({ key }) });
        await speaking;
        expect(owned(scene).dialogService.open).not.toHaveBeenCalled();
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
    });

    it('closes only its owned open dialog on shutdown and releases the input hold', async () => {
        const { scene } = await prepare();
        const closed = new Subject<undefined>();
        const close = vi.fn(() => { closed.next(undefined); closed.complete(); });
        owned(scene).dialogService.open.mockReturnValue({ closed, close });
        const speaking = call(scene, 'pollTutorialCoach');
        await Promise.resolve();
        expect(owned(scene).dialogService.open).toHaveBeenCalledOnce();
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        owned(scene).dungeonRenderer = { destroy: vi.fn() };
        call(scene, 'onShutdown');
        await speaking;
        expect(close).toHaveBeenCalledOnce();
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
        owned(scene).dialogService.hasOpenDialogs = () => true;
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
    });

    it('cannot open an old tip or unlock the new visit while its script resolves', async () => {
        const { scene } = await prepare();
        const pending: ((script: { partner: (key: string) => { key: string } }) => void)[] = [];
        owned(scene).buildDungeonStoryScript = () => new Promise(resolve => pending.push(resolve));
        const oldTip = call(scene, 'pollTutorialCoach');
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const newTip = call(scene, 'pollTutorialCoach');
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        pending[0]({ partner: key => ({ key }) });
        await oldTip;
        expect(owned(scene).dialogService.open).not.toHaveBeenCalled();
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        pending[1]({ partner: key => ({ key }) });
        await newTip;
        expect(owned(scene).dialogService.open).toHaveBeenCalledOnce();
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
    });

    it('clears authored-floor loot without creating pickup tombstones', async () => {
        const { scene, state } = await prepare();
        state.setItemAt(0, 0, 'apple_red');
        const plan = scene.tutorialState().plan!;
        const original = state.getLootedTiles();
        const tiles = (scene as unknown as {
            dungeonGenerationResult: ReturnType<typeof DungeonGenerator.generateReachableFloor>['result'];
        }).dungeonGenerationResult.generationSteps.at(-1)!.dungeon_data.list_tiles;
        await call(scene, 'applyTutorialFloor', tiles, plan.items[0].pos, 42);
        expect(state.getLootedTiles()).toEqual(original);
        expect(state.getItemLocations().map(item => item.itemKey).sort()).toEqual([...TUTORIAL_FLOOR.items].sort());
    });
});
