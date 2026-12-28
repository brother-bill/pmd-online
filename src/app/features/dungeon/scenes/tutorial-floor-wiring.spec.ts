import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { TutorialMemoryRoom, type TutorialMemoryRoomDeps } from './tutorial-memory-room';
import { GRAYPATCH_REVEAL_SFX } from '../../../shared/config/graypatch-sfx.config';
import { buildMemoryRoom, type MemoryRoom } from '../lib/tutorial/memory-room';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import type { GridPosition } from '../../../shared/types/grid';
import { of, Subject } from 'rxjs';
import { AppEvents } from '../../../shared/events';
import { SimpleDungeonRenderer } from '../lib/dungeon-renderer/simple-dungeon-renderer';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { TUTORIAL_RUN_OPEN_FLAG } from '../../story/config/tutorial.config';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonGenerator } from '../lib/dungeon-generator/dungeon-generator';
import { EnemySpawner } from '../lib/turn-system/enemy-spawner';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { BALANCE } from '../../../shared/config/balance.config';
import { TUTORIAL_FLOOR, tutorialCast } from '../../story/config/tutorial.config';
import { TUTORIAL_TIPS } from '../../story/config/tutorial-lines';
import type { TutorialFloorPlan } from '../lib/tutorial/tutorial-floor';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import type { InputDevice } from '../../../core/services/input/input-device.service';
import { Scenes } from '../../../shared/enums/scenes';
import { TutorialSkipTerminal } from '../../story/services/tutorial-skip-controls.service';

// Exercise scene branches with real generation/state/coach; Phaser rendering
// and CDN sprite loading are the seams replaced by these stand-ins.

const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function fixture() {
    vi.spyOn(SimpleDungeonRenderer.prototype, 'renderTiles').mockImplementation(() => undefined);
    vi.spyOn(SimpleDungeonRenderer.prototype, 'destroy').mockImplementation(() => undefined);
    const handlers = new Map<string, ((data: { x: number; y: number; itemKey: string; count: number }) => unknown)[]>();
    const state = new DungeonStateManager();
    const database = fakeDatabaseService();
    let turn = 0;
    let phase = 'player';
    let active = true;
    let seed = 42;
    let device: InputDevice = 'keyboard';
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        // The developer gate, shut: a player's floor.
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        dungeonActionService: { setInputGate: vi.fn(), setStairsOffer: vi.fn() },
        fishingSpot: { setHere: vi.fn() },
        onBus: (event: string, handler: (data: { x: number; y: number; itemKey: string; count: number }) => unknown) => {
            handlers.set(event, [...handlers.get(event) ?? [], handler]);
        },
        input: { keyboard: { on: vi.fn() } },
        add: { container: () => ({}) },
        textures: { exists: () => false },
        run: {
            isTutorial: () => true, isActive: () => active, isDojo: () => false,
            isPit: () => false, isRaid: () => false, dl: () => 3,
            runSeed: () => seed, floorSeed: () => 42, floorContentsSeed: () => 42, contentsSalt: () => null, stairsLeadToBoss: vi.fn(() => false),
            endRun: vi.fn(), dungeon: () => undefined, floorTileset: () => null,
        },
        dungeonLoader: {
            load: async () => true, loadOrStandIn: async (_scene: unknown, mapName: string) => ({ mapName }),
            loadedNames: () => [], atlasKey: () => 'test', unloadAllExcept: vi.fn(), unload: vi.fn() },
        tutorialSkip: { action: {} },
        tutorialChildFound: false,
        battleSfx: { preload: vi.fn(), play: vi.fn(async () => undefined) },
        dungeonState: state,
        logger: { info: vi.fn() },
        last: (values: unknown[]) => values.at(-1),
        clearBazaarStalls: vi.fn(),
        stockKecleonShop: vi.fn(), placeSealedStairs: vi.fn(),
        placeStairSprites: vi.fn(), drawVisibleTraps: vi.fn(),
        entityGrid: new EntityGrid(), pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined, enemies: [],
        turnEngine: { setSpawnerContext: vi.fn(), setExperienceYieldLevel: vi.fn(), setFloorEntryPickupDisabled: vi.fn(), refreshMinimap: vi.fn(), regenerateOnLeaving: vi.fn() },
        dungeonTurnStore: {
            turnNumber: () => turn, phase: () => phase,
            groundMenuOpen: () => false, moveWheelOpen: () => false, hudFocusActive: () => false, mapWalkRequest: () => null,
            belly: () => 100, maxBelly: () => 100, floorNumber: () => 1,
            endDungeon: vi.fn(), setCutsceneActive: vi.fn(), cutsceneActive: () => false, hudBarCover: () => 0,
        },
        playerAdapter: { position: { x: 0, y: 0 }, direction: 'down', stats: { level: 5, hp: 20, maxHp: 20 } },
        pickupSfx: { pickedUp: vi.fn() },
        inputDevice: { device: () => device, padFamily: () => 'xbox' },
        roomIndexAt: () => 1,
        buildDungeonStoryScript: async () => ({
            partner: (key: string, _emotion?: string, params?: { button?: string }) => ({ key, button: params?.button }),
        }),
        dialogService: { open: vi.fn(() => ({ closed: of(undefined), close: vi.fn() })), hasOpenDialogs: () => false },
        chat: { inputCaptured: () => false },
        storySay: { close: vi.fn() },
        setGraypatch: vi.fn(),
        session: { updateLocalStatus: vi.fn() },
        partyVote: {},
        db: Object.assign(database.service, { saveRunState: vi.fn() }),
        cleanupTurnSystem: vi.fn(), changeScene: vi.fn(), transitionTo: vi.fn(async () => undefined),
        floorEntry: { begin: vi.fn(), clear: vi.fn(), card: () => null },
        cutsceneCue: { clear: vi.fn() },
        storyDirector: { moment: vi.fn() },
    }) as DungeonScene;
    return { scene, state, handlers, nextTurn: () => turn++, setPhase: (value: string) => phase = value, setActive: (value: boolean) => active = value, setSeed: (value: number) => seed = value, setDevice: (value: InputDevice) => device = value };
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
        const gridOwner = scene as unknown as { entityGrid: EntityGrid; turnEngine: {
            setSpawnerContext: () => void; setExperienceYieldLevel: (level: number) => void;
            setFloorEntryPickupDisabled: (disabled: boolean) => void;
        } };
        for (const enemy of enemies) expect(gridOwner.entityGrid.getAt(enemy.position)).toBe(enemy);
        expect(gridOwner.turnEngine.setSpawnerContext).not.toHaveBeenCalled();
        expect(gridOwner.turnEngine.setExperienceYieldLevel).toHaveBeenCalledWith(BALANCE.tutorialExperienceLevel);
        // A Pickup partner (Meowth, Munchlax, Phanpy) took the Apple on entry.
        expect(gridOwner.turnEngine.setFloorEntryPickupDisabled).toHaveBeenCalledWith(true);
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
            pickupSfx: { pickedUp: ReturnType<typeof vi.fn> };
        };
        call(scene, 'setupEventHandlers');
        handlers.get(AppEvents.ITEM_PICKED_UP)![0]({ x: 0, y: 0, itemKey: 'oran_berry', count: 1 });
        // The pickup sound, once for the one pickup (owner 2026-10-27).
        expect(owned.pickupSfx.pickedUp.mock.calls).toEqual([['oran_berry']]);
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

    it.each([
        ['keyboard', 'Z'], ['gamepad', 'Ⓨ'], ['touch', 'Ⓨ'],
    ] as const)('teaches facing on %s, naming %s, once an enemy beside the leader is not the one it faces', async (input, button) => {
        const { scene, nextTurn, setDevice } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const owned = scene as unknown as {
            enemies: { position: { x: number; y: number }; stats: { hp: number } }[];
            playerAdapter: { position: { x: number; y: number }; direction: string };
            dialogService: { open: ReturnType<typeof vi.fn> };
        };
        owned.playerAdapter.position = { x: 5, y: 5 };
        // Out of the stairs room, so the journal tip stays out of the way.
        Object.assign(scene, { roomIndexAt: (pos: unknown) => pos === owned.playerAdapter.position ? 0 : 1 });
        await call(scene, 'pollTutorialCoach');
        // Beside and faced (the leader faces down): enemy-near, but no facing lesson.
        owned.enemies = [{ position: { x: 5, y: 6 }, stats: { hp: 10 } }];
        nextTurn();
        await call(scene, 'pollTutorialCoach');
        nextTurn();
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'enemy-near']);
        // A fainted enemy beside does not count either.
        owned.enemies.push({ position: { x: 6, y: 5 }, stats: { hp: 0 } });
        nextTurn();
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'enemy-near']);
        owned.enemies[1].stats.hp = 10;
        setDevice(input);
        nextTurn();
        await call(scene, 'pollTutorialCoach');
        nextTurn();
        await call(scene, 'pollTutorialCoach');
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'enemy-near', 'facing']);
        expect(owned.dialogService.open.mock.calls.at(-1)![1].data.lines).toEqual([
            { key: TUTORIAL_TIPS.facing[input], button },
        ]);
    });

    it('a due tip holds input as the player phase begins, before the prompt opens', async () => {
        // e2e tutorial-skip.spec.ts:376. The coach used to decide on the
        // first frame update AFTER the prompt opened. A probe (or a player)
        // that read the prompt as free in between pressed into a tip that
        // had not opened yet, and every press of that turn was swallowed.
        const { scene, nextTurn, setPhase } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const crashReports = fakeCrashReports();
        Object.assign(scene, { crashReports });
        setPhase('world');
        let rounds = 0;
        const store = {
            dungeonActive: () => rounds < 1,
            turnNumber: () => (scene as unknown as { dungeonTurnStore: { turnNumber(): number } }).dungeonTurnStore.turnNumber(),
            advanceTurn: () => { rounds++; nextTurn(); },
            setPhase, belly: () => 100, depleteBelly: vi.fn(), currentWeather: () => null,
            tickWeather: vi.fn(() => null), inventory: () => [], setMaxBelly: vi.fn(),
            markExplored: vi.fn(), setMinimapPois: vi.fn(), syncEntities: vi.fn(), addMessage: vi.fn(),
        };
        /** What a keypress (and the e2e's `readStory` probe) meets the moment the prompt opens. */
        const atPrompt: { captured: unknown; tips: string[] }[] = [];
        const leader = {
            id: 'player', speciesName: 'Charmander', pokemonId: '0004', position: { x: 1, y: 1 },
            direction: 'down' as const, stats: createEntityStats('Charmander', 5), moves: ['Scratch'],
            isPlayer: true, isAlly: false, statuses: [], setConfusionRedirect: vi.fn(),
            waitForAction: () => {
                atPrompt.push({ captured: call(scene, 'isDungeonInputCaptured'), tips: [...scene.tutorialState().firedTips] });
                return Promise.resolve({ type: 'wait' as const });
            },
            executeAction: () => Promise.resolve(), tickIdleWait: () => false, lockInput: vi.fn(),
        };
        const engine = new TurnEngine(store as never, new EntityGrid(), { getTileAt: () => null } as never, leader as never, {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never);
        vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
        vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
        // As initTurnSystem binds it. No frame update runs here, as none
        // has yet in the browser when the prompt opens.
        engine.onPlayerPhase = () => call(scene, 'pollTutorialMoments');
        await engine.run();
        expect(atPrompt).toEqual([{ captured: true, tips: ['turns'] }]);
        expect(crashReports.reported).toEqual([]);
    });

    it('turnDiagnostics reports the loop, the input owners, the coach and the game clock in one read', async () => {
        // e2e takeTurn throws this when the leader's prompt stops coming
        // back (tutorial-skip, 2026-10-17), so it must read from a live
        // tutorial floor without throwing.
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const loop = { stage: { label: 'enemy-attack:wild-2', ms: 12_000 }, awaiting: [{ label: 'damage-flash', ms: 11_900 }] };
        Object.assign(scene, {
            turnEngine: { loopDiagnostics: () => loop },
            game: { loop: { actualFps: 3.4, delta: 312.5, inFocus: false } },
            time: { now: 4567.8, timeScale: 1 },
            sys: { isPaused: () => false },
            tweens: { paused: false },
            cutsceneActive: false,
        });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            messages: () => [{ turn: 3, key: 'dungeon.log.combat.hit' }],
        });
        expect(scene.turnDiagnostics()).toMatchObject({
            engine: loop,
            input: { tutorialSpeaking: false, cutscene: false, dialog: false, captured: false },
            walker: null,
            tutorial: { floor: 1, childFound: false },
            clock: { sceneTimeMs: 4568, actualFps: 3, deltaMs: 313, inFocus: false, scenePaused: false, tweensPaused: false },
            log: [{ turn: 3, key: 'dungeon.log.combat.hit' }],
        });
    });

    it('a held round is reported with what holds it, but not while the game waits on the player', () => {
        const { scene } = fixture();
        const loop = {
            stage: { label: 'world-phase', ms: 10_000 },
            awaiting: [{ label: 'world-phase', ms: 10_000 }, { label: 'faint:wild-2', ms: 9_000 }],
            round: {
                ms: 10_000, playerMs: 0, stillMs: 9_000, mostlyIn: 'world-phase > faint',
                steps: [{ path: 'world-phase', count: 1, ms: 10_000 }, { path: 'world-phase > faint', count: 2, ms: 9_250 }],
            },
        };
        const engine = { loopDiagnostics: () => loop };
        const captureDegradation = vi.fn();
        const dialog = { open: true };
        Object.assign(scene, {
            turnEngine: engine, crashReports: { captureDegradation }, cutsceneActive: false,
            dialogService: { hasOpenDialogs: () => dialog.open },
            game: { loop: { actualFps: 0, delta: 16, inFocus: true } },
            time: { now: 900, timeScale: 1 }, sys: { isPaused: () => false }, tweens: { paused: false },
        });
        // The page's own clock (`pageVisibleForMs`): on screen long enough to report.
        let now = performance.now() + BALANCE.roundHoldReportMs;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        call(scene, 'reportHeldRound', engine);
        expect(captureDegradation).not.toHaveBeenCalled();

        dialog.open = false;
        // The last floor's engine has nothing to say about this one.
        call(scene, 'reportHeldRound', { loopDiagnostics: () => loop });
        expect(captureDegradation).not.toHaveBeenCalled();

        // Back from another tab a moment ago: the round stood still because
        // the page did, and the next pass reports it if it is really stuck.
        document.dispatchEvent(new Event('visibilitychange'));
        now += 500;
        call(scene, 'reportHeldRound', engine);
        expect(captureDegradation).not.toHaveBeenCalled();

        now += BALANCE.roundHoldReportMs;
        call(scene, 'reportHeldRound', engine);
        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String), loop);
        expect(captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'dungeon/round-held', 'A dungeon round is held at world-phase > world-phase > faint', {}, 'warning', {
                loop, awaiting: 'world-phase 10000ms > faint:wild-2 9000ms',
                steps: 'world-phase x1 10000ms; world-phase > faint x2 9250ms',
                clock: expect.objectContaining({ sceneTimeMs: 900, actualFps: 0, scenePaused: false }),
            },
        );

        // A step began a moment ago: long, not stuck, and titled by what took the time.
        captureDegradation.mockClear();
        loop.round.stillMs = BALANCE.roundStillMs - 1;
        call(scene, 'reportHeldRound', engine);
        expect(captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'dungeon/round-long', 'A dungeon round is running long, mostly in world-phase > faint', {}, 'warning',
            expect.objectContaining({ steps: 'world-phase x1 10000ms; world-phase > faint x2 9250ms' }),
        );
        // The page was hidden for part of it: that time is not the round's.
        captureDegradation.mockClear();
        loop.round.playerMs = 60_000;
        call(scene, 'reportHeldRound', engine);
        expect(captureDegradation).not.toHaveBeenCalled();
        clock.mockRestore();
        document.dispatchEvent(new Event('visibilitychange'));
        warn.mockRestore();
    });

    it('advances tutorial stairs through the ordinary rebuild instead of the boss or exit', async () => {
        const { scene } = fixture();
        const advance = vi.spyOn(scene as unknown as { advanceFloor(): Promise<void> }, 'advanceFloor').mockResolvedValue();
        await call(scene, 'performFloorAdvance');
        expect(advance).toHaveBeenCalledOnce();
        expect((scene as unknown as { run: { endRun: () => void } }).run.endRun).not.toHaveBeenCalled();
        // Regenerator (#6486, part 7): the team heals as it takes the stairs.
        const engine = (scene as unknown as { turnEngine: { regenerateOnLeaving: ReturnType<typeof vi.fn> } }).turnEngine;
        expect(engine.regenerateOnLeaving).toHaveBeenCalledWith('team');
    });

    it('rebuilds into floor 2 and arms its room through the existing advance path', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        let floor = 1;
        const initTurnSystem = vi.fn().mockResolvedValue(undefined);
        Object.assign(scene, {
            currentMapName: 'DeepDuskForest1', fadeToBlack: async () => true,
            persistLeader: async () => undefined, crashReports: { reportRejection: () => vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn() }, captureCarryOver: vi.fn(),
            spawnLeader: vi.fn(), followLeader: vi.fn(), resolveMpSpawn: (x: number, y: number) => ({ x, y }),
            cutsceneStage: { ensureLoaded: async () => undefined, spawn: async () => null },
            initTurnSystem, playArrivalColumns: vi.fn(),
        });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            floorNumber: () => floor, advanceFloor: () => floor++, resetForNewFloor: vi.fn(),
        });
        Object.assign((scene as unknown as { run: object }).run, { dojoBout: () => null });
        await call(scene, 'performFloorAdvance');
        expect(floor).toBe(2);
        expect(scene.tutorialState().floor).toBe(2);
        const layout = buildMemoryRoom(42);
        expect(initTurnSystem).toHaveBeenCalledWith(layout.spawn.x, layout.spawn.y, false);
        expect((scene as unknown as { tutorialMemoryRoom: unknown }).tutorialMemoryRoom).toBeInstanceOf(TutorialMemoryRoom);
        // The child's room heals with the graypatch reveal cue, fetched ahead
        const sfx = (scene as unknown as { battleSfx: { preload: Mock; play: Mock } }).battleSfx;
        expect(sfx.preload).toHaveBeenCalledWith(GRAYPATCH_REVEAL_SFX.key);
        const room = (scene as unknown as { tutorialMemoryRoom: { deps: TutorialMemoryRoomDeps } }).tutorialMemoryRoom;
        room.deps.revealCue?.();
        expect(sfx.play).toHaveBeenCalledExactlyOnceWith(GRAYPATCH_REVEAL_SFX.key, { volume: GRAYPATCH_REVEAL_SFX.volume });
    });

    it('builds floor 2 as the empty memory room, with no generated enemies or stairs', async () => {
        const { scene, state } = fixture();
        const generation = vi.spyOn(DungeonGenerator, 'generateReachableFloor');
        const spawn = vi.spyOn(EnemySpawner, 'spawnEnemies');
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        expect((scene as unknown as { secretRoom: unknown }).secretRoom).toEqual(buildMemoryRoom(42));
        expect(scene.tutorialState()).toMatchObject({ floor: 2, childFound: false, plan: null });
        expect(state.getStairLocations()).toEqual([]);
        expect(state.getItemLocations()).toEqual([]);
        expect(generation).not.toHaveBeenCalled();
        expect(spawn).not.toHaveBeenCalled();
    });

    it.each(['clear', 'defeat'] as const)('returns the full bag quietly on tutorial %s without expedition writes', async reason => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const returnLootToBag = vi.fn().mockResolvedValue({});
        const earnMoney = vi.fn().mockResolvedValue(undefined);
        const recordClear = vi.fn();
        const clearRunState = vi.fn();
        Object.assign(scene, {
            saveService: { setStoryFlag: vi.fn(async () => undefined), unstickAll: vi.fn(async () => 0), returnLootToBag, earnMoney },
            progression: { recordClear },
            db: { clearRunState },
        });
        Object.assign((scene as unknown as { run: object }).run, { runSeed: () => 42 });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            inventory: () => [{ itemKey: 'oran_berry', count: 3, sticky: false }],
            runMoney: () => 20, endReason: () => reason,
        });
        await call(scene, 'returnToHub');
        expect(returnLootToBag).toHaveBeenCalledWith([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }], 'tutorial:42', expect.any(Function));
        expect(earnMoney).toHaveBeenCalledWith(20, expect.any(Function));
        // The haul is in the save, so the next plea is not told a reload lost it.
        const saved = (scene as unknown as { saveService: { setStoryFlag: ReturnType<typeof vi.fn> } }).saveService;
        expect(saved.setStoryFlag).toHaveBeenCalledExactlyOnceWith(TUTORIAL_RUN_OPEN_FLAG, false);
        expect(earnMoney.mock.invocationCallOrder[0]).toBeLessThan(saved.setStoryFlag.mock.invocationCallOrder[0]);
        expect(recordClear).not.toHaveBeenCalled();
        expect(clearRunState).not.toHaveBeenCalled();
        expect((scene as unknown as { dialogService: { open: () => void } }).dialogService.open).not.toHaveBeenCalled();
    });

    it('persists tutorial-earned levels, EXP and learned moves before a quiet faint return', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const writes: string[] = [];
        const updateRosterEntry = vi.fn(async () => { writes.push('roster'); });
        const returnLootToBag = vi.fn(async () => { writes.push('bag'); });
        Object.assign(scene, {
            leaderEntry: { id: 'hero' },
            playerAdapter: { id: 'hero', stats: { level: 6, xp: 33 }, moves: ['Tackle', 'Growl'] },
            saveService: { setStoryFlag: vi.fn(async () => undefined), updateRosterEntry, returnLootToBag, unstickAll: vi.fn(async () => 0) },
        });
        Object.assign((scene as unknown as { turnEngine: object }).turnEngine, {
            getPpSnapshot: () => undefined, getMoveLinks: () => undefined,
        });
        Object.assign((scene as unknown as { run: object }).run, { runSeed: () => 42 });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            inventory: () => [], runMoney: () => 0, endReason: () => 'defeat',
        });
        await call(scene, 'returnToHub');
        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('hero', {
            level: 6, xp: 33, moves: ['Tackle', 'Growl'],
        }, expect.any(Function));
        expect(writes).toEqual(['roster', 'bag']);
        // Home without the child: back to the beach for the plea, never the
        // square, which first comes up with the rescue found.
        expect((scene as unknown as { changeScene: () => void }).changeScene).not.toHaveBeenCalled();
        expect((scene as unknown as { transitionTo: () => void }).transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro);
    });

    it('sounds an ally’s Pickup once a floor entry, and never a Pokémon trap eating the floor', async () => {
        const { scene, handlers } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        Object.assign(scene, { session: { updateLocalStatus: vi.fn(), isActive: () => false } });
        call(scene, 'setupEventHandlers');
        const consumed = handlers.get(AppEvents.FLOOR_ITEMS_CONSUMED)![0] as (data: unknown) => void;
        const tiles = [
            { x: 1, y: 1, itemKey: 'apple_red', count: 1 },
            { x: 2, y: 1, itemKey: 'oran_berry', count: 1 },
        ];
        consumed({ tiles, cause: 'pickup' });
        consumed({ tiles, cause: 'reinforcement' });
        const { pickupSfx } = scene as unknown as { pickupSfx: { pickedUp: ReturnType<typeof vi.fn> } };
        expect(pickupSfx.pickedUp.mock.calls).toEqual([['apple_red']]);
    });

    it('joins duplicate real return events while the additive bag write is pending', async () => {
        const { scene, handlers, setActive } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        let finish!: () => void;
        const returnLootToBag = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        const earnMoney = vi.fn().mockResolvedValue(undefined);
        Object.assign(scene, { saveService: { setStoryFlag: vi.fn(async () => undefined), unstickAll: vi.fn(async () => 0), returnLootToBag, earnMoney } });
        Object.assign((scene as unknown as { run: object }).run, { runSeed: () => 42 });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            inventory: () => [{ itemKey: 'oran_berry', count: 3 }], runMoney: () => 20, endReason: () => 'defeat',
        });
        let tutorial = true;
        const endRun = vi.fn(() => { tutorial = false; setActive(false); });
        Object.assign((scene as unknown as { run: object }).run, { isTutorial: () => tutorial, endRun });
        call(scene, 'setupEventHandlers');
        const returnEvent = handlers.get(AppEvents.RETURN_TO_HUB)![0];
        const payload = { x: 0, y: 0, itemKey: '', count: 0 };
        const first = returnEvent(payload);
        const duplicate = returnEvent(payload);
        await Promise.resolve();
        expect(returnLootToBag).toHaveBeenCalledOnce();
        finish();
        await Promise.all([first, duplicate]);
        await returnEvent(payload);
        expect(returnLootToBag).toHaveBeenCalledOnce();
        expect(earnMoney).toHaveBeenCalledExactlyOnceWith(20, expect.any(Function));
        expect((scene as unknown as { run: { endRun: () => void } }).run.endRun).toHaveBeenCalledOnce();
        expect((scene as unknown as { transitionTo: () => void }).transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro);
    });

    function foundReturn(grantTutorialPlot: () => Promise<void>, tier: number | undefined) {
        const { scene } = fixture();
        const getHomeIfOwned = vi.fn(async () => ({ tier }));
        Object.assign(scene, {
            tutorialChildFound: true,
            saveService: { setStoryFlag: vi.fn(async () => undefined), unstickAll: vi.fn(async () => 0), returnLootToBag: vi.fn(async () => undefined), getHomeIfOwned },
            homeDeeds: { grantTutorialPlot: vi.fn(grantTutorialPlot) },
            crashReports: fakeCrashReports(),
        });
        Object.assign((scene as unknown as { run: object }).run, { runSeed: () => 42 });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            inventory: () => [], runMoney: () => 0, endReason: () => 'clear',
        });
        const view = scene as unknown as {
            changeScene: () => void; transitionTo: () => void; run: { endRun: () => void };
            homeDeeds: { grantTutorialPlot: ReturnType<typeof vi.fn> };
            crashReports: ReturnType<typeof fakeCrashReports>;
        };
        return { scene, view };
    }

    it('a return with the child found is given its plot and goes straight home, where the family thanks it', async () => {
        const { scene, view } = foundReturn(async () => undefined, 0);
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        await call(scene, 'returnToHub');
        expect(view.homeDeeds.grantTutorialPlot).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
        // Granted while the run still owns the save, before it ends.
        expect(view.homeDeeds.grantTutorialPlot.mock.invocationCallOrder[0])
            .toBeLessThan(vi.mocked(view.run.endRun).mock.invocationCallOrder[0]);
        expect(view.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot);
        expect(view.changeScene).not.toHaveBeenCalled();
    });

    it.each([
        { name: 'a plot grant that failed', grant: async () => { throw new Error('plot unavailable'); }, tier: 0 },
        { name: 'a plot grant that did not land', grant: async () => undefined, tier: undefined },
    ])('a found return after $name goes by the square, which grants it again', async ({ grant, tier }) => {
        const { scene, view } = foundReturn(grant, tier);
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        await call(scene, 'returnToHub');
        expect(view.changeScene).toHaveBeenCalledOnce();
        expect(view.transitionTo).not.toHaveBeenCalled();
        expect(view.crashReports.wheres()).toEqual(tier === undefined ? [] : ['dungeon/tutorial-plot']);
    });

    it('an old pending return cannot pay money or finish a replacement tutorial visit', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        let seed = 42;
        let finish!: () => void;
        const returnLootToBag = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        const earnMoney = vi.fn();
        Object.assign(scene, { saveService: { setStoryFlag: vi.fn(async () => undefined), unstickAll: vi.fn(async () => 0), returnLootToBag, earnMoney } });
        Object.assign((scene as unknown as { run: object }).run, { runSeed: () => seed });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            inventory: () => [], runMoney: () => 20, endReason: () => 'defeat',
        });
        const returning = call(scene, 'returnToHub');
        await Promise.resolve();
        call(scene, 'clearTutorialCoach');
        seed = 43;
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        finish();
        await returning;
        expect(earnMoney).not.toHaveBeenCalled();
        expect((scene as unknown as { run: { endRun: () => void } }).run.endRun).not.toHaveBeenCalled();
        expect((scene as unknown as { dungeonTurnStore: { endDungeon: () => void } }).dungeonTurnStore.endDungeon).not.toHaveBeenCalled();
        expect((scene as unknown as { changeScene: () => void }).changeScene).not.toHaveBeenCalled();
        expect((scene as unknown as { transitionTo: () => void }).transitionTo).not.toHaveBeenCalled();
    });

    it('arms the cast and persists the found marker before ending with a clear', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        const script = { partner: vi.fn(), hero: vi.fn(), as: vi.fn() };
        const stage = { ensureLoaded: vi.fn().mockResolvedValue(undefined), spawn: vi.fn().mockResolvedValue(null) };
        let saved!: () => void;
        const flags: Record<string, boolean> = {};
        const mutateProfile = vi.fn(async (mutate: (profile: { storyFlags: Record<string, boolean> }) => { patch: { storyFlags?: Record<string, boolean> }; result: boolean }) => {
            await new Promise<void>(resolve => { saved = resolve; });
            const outcome = mutate({ storyFlags: flags }); Object.assign(flags, outcome.patch.storyFlags); return outcome.result;
        });
        const end = vi.spyOn(scene as unknown as { returnToHub(): Promise<void> }, 'returnToHub').mockResolvedValue();
        const setEndReason = vi.fn();
        Object.assign(scene, { cutsceneStage: stage, buildDungeonStoryScript: async () => script, saveService: { setStoryFlag: vi.fn(async () => undefined), mutateProfile } });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, { setEndReason });
        let deps!: ConstructorParameters<typeof TutorialMemoryRoom>[0];
        vi.spyOn(TutorialMemoryRoom.prototype, 'start').mockImplementation(function(this: TutorialMemoryRoom) {
            deps = (this as unknown as { deps: typeof deps }).deps;
            return Promise.resolve();
        });
        await call(scene, 'armTutorialMemoryRoom');
        expect(deps.child).toEqual(tutorialCast().child);
        const found = deps.onFound();
        await vi.waitFor(() => expect(mutateProfile).toHaveBeenCalledOnce());
        expect(end).not.toHaveBeenCalled();
        saved();
        await found;
        expect(setEndReason).toHaveBeenCalledWith('clear');
        expect(flags['tutorial-child-found']).toBe(true);
        expect(scene.tutorialState().childFound).toBe(true);
        expect(end).toHaveBeenCalledOnce();
    });

    it('starts the child scene once from the spawn tile and holds input until the room resolves', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        const layout = buildMemoryRoom(42);
        let finish!: () => void;
        const update = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        Object.assign(scene, { tutorialMemoryRoom: { update }, player: { currentGridPosition: layout.spawn } });
        const presenting = call(scene, 'pollTutorialMemoryRoom');
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        await call(scene, 'pollTutorialMemoryRoom');
        expect(update).toHaveBeenCalledOnce();
        finish();
        await presenting;
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
    });

    it('does not arm a room after its visit ends during script loading', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        let resolve!: (script: unknown) => void;
        Object.assign(scene, { buildDungeonStoryScript: () => new Promise(done => { resolve = done; }) });
        const start = vi.spyOn(TutorialMemoryRoom.prototype, 'start');
        const arming = call(scene, 'armTutorialMemoryRoom');
        call(scene, 'clearTutorialCoach');
        resolve({});
        await arming;
        expect(start).not.toHaveBeenCalled();
    });

    it('destroys the room and closes its dialog without marking a child found on shutdown', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        const closed = new Subject<undefined>();
        const close = vi.fn(() => { closed.next(undefined); closed.complete(); });
        const setStoryFlag = vi.fn();
        Object.assign(scene, {
            cutsceneStage: { ensureLoaded: async () => undefined, spawn: async () => null, remove: vi.fn(), destroyAll: vi.fn() },
            buildDungeonStoryScript: async () => ({ partner: (key: string) => ({ key }), hero: (key: string) => ({ key }), as: () => (key: string) => ({ key }) }),
            saveService: { setStoryFlag },
            dungeonRenderer: { destroy: vi.fn() },
            player: { currentGridPosition: buildMemoryRoom(42).approachAt, destroy: vi.fn(), face: vi.fn() },
        });
        (scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService.open.mockReturnValue({ closed, close });
        await call(scene, 'armTutorialMemoryRoom');
        const presenting = call(scene, 'pollTutorialMemoryRoom');
        // update awaits the already loaded child, and the leader's mark,
        // before opening its owned dialog.
        const open = (scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService.open;
        await vi.waitFor(() => expect(open).toHaveBeenCalled());
        expect(close).not.toHaveBeenCalled();
        call(scene, 'onShutdown');
        await presenting;
        expect(close).toHaveBeenCalledOnce();
        expect(setStoryFlag).not.toHaveBeenCalled();
        expect(scene.tutorialState().childFound).toBe(false);
    });

});


/**
 * The black memory room (owner playtest, prod, 2026-10-17): after the B1F
 * stairs the room was built, walkable and on the minimap, under a black
 * screen. `advanceFloor` fades the camera out, and a tutorial floor has no
 * title card, so the card's reveal (which resets that fade) never ran; the
 * no-card branch restored only the camera's alpha. Driven over Phaser's own
 * `Fade` effect, which is the thing that drew the black.
 */
describe('tutorial memory room reveal after the stairs', () => {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const native = (path: string) => require(join(dirname(require.resolve('phaser/package.json')), 'src', path));
    const Fade: typeof Phaser.Cameras.Scene2D.Effects.Fade = native('cameras/2d/effects/Fade.js');
    const EventEmitter: typeof Phaser.Events.EventEmitter = native('events/EventEmitter.js');

    /** A camera whose fade calls are `Camera.js`'s own (both force a restart). */
    function nativeCamera() {
        const camera = Object.assign(new EventEmitter(), {
            alpha: 1,
            setAlpha(value: number) { camera.alpha = value; return camera; },
            fadeOut(ms: number, r = 0, g = 0, b = 0) {
                fade.start(true, ms, r, g, b, true);
                fade.update(0, ms); // the frames the fade-out runs for
                return camera;
            },
            fadeIn(ms: number, r = 0, g = 0, b = 0) { return fade.start(false, ms, r, g, b, true); },
        });
        // `alpha` is real but undeclared, as `dungeon-stage-diagnostics.ts` reads it.
        const fade = new Fade(camera as unknown as Phaser.Cameras.Scene2D.Camera) as
            Phaser.Cameras.Scene2D.Effects.Fade & { readonly alpha: number };
        Object.assign(camera, { fadeEffect: fade });
        /** How opaque the full-screen fade is drawn: 0 is the floor showing. */
        const blackout = () => fade.isRunning || fade.isComplete ? fade.alpha : 0;
        return { camera, fade, blackout };
    }

    it('lifts the stairs fade once the memory room is staged', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const { camera, fade, blackout } = nativeCamera();
        let floor = 1;
        let blackWhileStaging: number | undefined;
        Object.assign(scene, {
            cameras: { main: camera },
            currentMapName: 'DeepDuskForest1',
            persistLeader: async () => undefined, crashReports: { reportRejection: () => vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn() }, captureCarryOver: vi.fn(),
            spawnLeader: vi.fn(), followLeader: vi.fn(), resolveMpSpawn: (x: number, y: number) => ({ x, y }),
            cutsceneStage: { ensureLoaded: async () => undefined, spawn: async () => null },
            // The real one ends its staging by lifting the curtain.
            initTurnSystem: async () => {
                blackWhileStaging = blackout();
                await call(scene, 'revealFloor');
            },
            playArrivalColumns: vi.fn(),
        });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            floorNumber: () => floor, advanceFloor: () => floor++, resetForNewFloor: vi.fn(),
        });
        Object.assign((scene as unknown as { run: object }).run, { dojoBout: () => null });

        await call(scene, 'performFloorAdvance');

        expect(scene.tutorialState().floor).toBe(2);
        expect((scene as unknown as { tutorialMemoryRoom: unknown }).tutorialMemoryRoom).toBeInstanceOf(TutorialMemoryRoom);
        // Black while the room was built (no pop-in), then fading back in.
        expect(blackWhileStaging).toBe(1);
        expect(camera.alpha).toBe(1);
        expect(fade.isRunning).toBe(true);
        expect(fade.direction).toBe(false);
        fade.update(0, BALANCE.floorEntryFadeInMs);
        expect(blackout()).toBe(0);
    });

    it('a titled floor lifts the fade with its card and starts no second one', async () => {
        const { scene } = fixture();
        const { camera, fade, blackout } = nativeCamera();
        camera.fadeOut(BALANCE.floorEntryFadeOutMs);
        camera.setAlpha(0);
        Object.assign(scene, {
            cameras: { main: camera },
            floorEntry: { card: () => ({}), reveal: async (show: () => void) => { show(); return true; } },
        });
        await expect(call(scene, 'revealFloor')).resolves.toBe(true);
        expect(camera.alpha).toBe(1);
        expect(blackout()).toBe(0);
        expect(fade.isRunning).toBe(false);
    });

    it('a first entry, faded by nothing, only restores the alpha', async () => {
        const { scene } = fixture();
        const { camera, fade } = nativeCamera();
        camera.setAlpha(0);
        Object.assign(scene, { cameras: { main: camera } });
        await expect(call(scene, 'revealFloor')).resolves.toBe(true);
        expect(camera.alpha).toBe(1);
        expect(fade.isRunning || fade.isComplete).toBe(false);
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


describe('tutorial Journal hint caller', () => {
    async function prepare() {
        const h = fixture();
        const openJournal = vi.fn().mockResolvedValue(undefined);
        Object.assign(h.scene, { journal: { openJournal }, trans: { instant: (key: string) => key } });
        await call(h.scene, 'buildDungeon', 'DeepDuskForest1', 1);
        await call(h.scene, 'pollTutorialCoach'); // The real coach speaks turns first.
        h.nextTurn();
        const dialog = (h.scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService;
        dialog.open.mockClear();
        return { ...h, openJournal, dialog };
    }
    it('offers Keep going first and opens recruitment only after explicit Read closes the speech', async () => {
        const h = await prepare(), closed = new Subject<Record<string, string>>();
        let finishBook!: () => void;
        h.openJournal.mockImplementation(() => new Promise<void>(resolve => { finishBook = resolve; }));
        h.dialog.open.mockReturnValue({ closed, close: vi.fn() });
        const speaking = call(h.scene, 'pollTutorialCoach');
        await Promise.resolve();
        const line = h.dialog.open.mock.calls[0][1].data.lines[0];
        expect(line.key).toBe(TUTORIAL_TIPS.journal);
        expect(line.choice.options.map((option: { key: string }) => option.key)).toEqual(['keep-going', 'read']);
        expect(h.openJournal).not.toHaveBeenCalled();
        closed.next({ 'tutorial-journal': 'read' }); closed.complete();
        await Promise.resolve(); await Promise.resolve();
        expect(h.openJournal).toHaveBeenCalledExactlyOnceWith('recruitment');
        expect(call(h.scene, 'isDungeonInputCaptured')).toBe(true);
        finishBook(); await speaking;
        expect(call(h.scene, 'isDungeonInputCaptured')).toBe(false);
        expect(h.scene.tutorialState().firedTips).toEqual(['turns', 'journal']);
    });
    it.each([undefined, { 'tutorial-journal': 'keep-going' }])('keeps the original flow when reading is declined %#', async answer => {
        const h = await prepare();
        h.dialog.open.mockReturnValue({ closed: of(answer), close: vi.fn() });
        await call(h.scene, 'pollTutorialCoach');
        expect(h.openJournal).not.toHaveBeenCalled();
        expect(call(h.scene, 'isDungeonInputCaptured')).toBe(false);
    });
    it.each(['run-end', 'new-seed', 'shutdown', 'reentry'])('does not open an old book after held speech and %s', async transition => {
        const h = await prepare(), closed = new Subject<Record<string, string>>();
        h.dialog.open.mockReturnValue({ closed, close: () => { closed.next({}); closed.complete(); } });
        const speaking = call(h.scene, 'pollTutorialCoach'); await Promise.resolve();
        if (transition === 'run-end') h.setActive(false);
        if (transition === 'new-seed') h.setSeed(43);
        if (transition === 'shutdown') {
            Object.assign(h.scene, { dungeonRenderer: { destroy: vi.fn() } }); call(h.scene, 'onShutdown');
        }
        if (transition === 'reentry') await call(h.scene, 'buildDungeon', 'DeepDuskForest1', 1);
        closed.next({ 'tutorial-journal': 'read' }); closed.complete();
        await speaking; expect(h.openJournal).not.toHaveBeenCalled();
        if (transition === 'new-seed') expect(call(h.scene, 'isDungeonInputCaptured')).toBe(true);
        if (transition === 'reentry') {
            h.dialog.open.mockReturnValue({ closed: of(undefined), close: vi.fn() });
            await call(h.scene, 'pollTutorialCoach'); h.nextTurn();
            h.dialog.open.mockReturnValue({ closed: of({ 'tutorial-journal': 'read' }), close: vi.fn() });
            await call(h.scene, 'pollTutorialCoach');
            expect(h.openJournal).toHaveBeenCalledExactlyOnceWith('recruitment');
        }
    });
    it('does not unlock a replacement coach while an old book finishes', async () => {
        const h = await prepare(); let finishBook!: () => void;
        h.openJournal.mockImplementation(() => new Promise<void>(resolve => { finishBook = resolve; }));
        h.dialog.open.mockReturnValue({ closed: of({ 'tutorial-journal': 'read' }), close: vi.fn() });
        const old = call(h.scene, 'pollTutorialCoach'); await Promise.resolve(); await Promise.resolve();
        await call(h.scene, 'buildDungeon', 'DeepDuskForest1', 1); h.setSeed(43);
        const closed = new Subject<Record<string, string>>();
        h.dialog.open.mockReturnValue({ closed, close: vi.fn() });
        const fresh = call(h.scene, 'pollTutorialCoach'); await Promise.resolve();
        finishBook(); await old;
        expect(call(h.scene, 'isDungeonInputCaptured')).toBe(true);
        closed.next({}); closed.complete(); await fresh;
        expect(call(h.scene, 'isDungeonInputCaptured')).toBe(false);
    });
});


describe('tutorial found-child queued ownership', () => {
    it('does not stamp a child found after its actual profile read resumes under a retired visit', async () => {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 2);
        const database = fakeDatabaseService();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: database.service }] });
        const save = TestBed.inject(SaveService); await save.getProfile();
        let active = true, release!: () => void, enter!: () => void;
        const entered = new Promise<void>(resolve => { enter = resolve; });
        const gate = new Promise<void>(resolve => { release = resolve; });
        const collections = database.service.collections.bind(database.service); let hold = true;
        vi.spyOn(database.service, 'collections').mockImplementation(async () => {
            const value = await collections(); if (hold) { hold = false; enter(); await gate; } return value;
        });
        Object.assign(scene, { db: database.service, saveService: save, tutorialVisitActive: () => active,
            cutsceneStage: { spawn: async () => null },
            buildDungeonStoryScript: async () => ({}), returnToHub: vi.fn() });
        let room!: ConstructorParameters<typeof TutorialMemoryRoom>[0];
        vi.spyOn(TutorialMemoryRoom.prototype, 'start').mockImplementation(function(this: TutorialMemoryRoom) {
            room = (this as unknown as { deps: typeof room }).deps; return Promise.resolve();
        });
        await call(scene, 'armTutorialMemoryRoom');
        const found = room.onFound(); await entered;
        active = false; release(); await found;
        expect(await save.getStoryFlag('tutorial-child-found')).toBe(false);
        expect(scene.tutorialState().childFound).toBe(false);
        expect(scene['returnToHub']).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
    });
});

/**
 * The memory room's picture (operator screenshot, tutorial floor 2 at
 * 1280×720, 2026-10-17): the camera followed a leader standing against the
 * west wall, so the left ~520 px were void, and Pikachu stood on the tile
 * below Charmander, its head over Charmander's feet. Driven down the real
 * stairs path onto Phaser's own `Camera`, which does the clamping.
 */
describe('tutorial memory room framing and formation', () => {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const native = (path: string) => require(join(dirname(require.resolve('phaser/package.json')), 'src', path));
    /** Phaser's own `Camera.js`. Loading it probes canvas support, the one jsdom gap supplied here. */
    function loadCamera(): typeof Phaser.Cameras.Scene2D.Camera {
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            fillRect() {}, putImageData() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
        } as unknown as CanvasRenderingContext2D);
        try { return native('cameras/2d/Camera.js'); }
        finally { canvas.mockRestore(); }
    }
    const side = DungeonConfig.TILE.TILE_SIZE;

    /** Floor 1, its stairs, and the memory room, seen by a `width`×`height` camera. */
    async function enterMemoryRoom(width: number, height: number) {
        const { scene } = fixture();
        await call(scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const camera = new (loadCamera())(0, 0, width, height);
        camera.setZoom(BALANCE.dungeonZoom.base);
        const face = vi.fn();
        const partner = { id: 'pikachu', species: 'Pikachu', dexNo: 25, level: 5, xp: 0, partySlot: 1, moves: [] };
        let floor = 1;
        const owned = scene as unknown as { entityGrid: EntityGrid; playerAdapter: { position: GridPosition } };
        Object.assign(scene, {
            cameras: { main: camera },
            currentMapName: 'DeepDuskForest1',
            fadeToBlack: async () => true,
            persistLeader: async () => undefined, crashReports: { reportRejection: () => vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn() }, captureCarryOver: vi.fn(),
            resolveMpSpawn: (x: number, y: number) => ({ x, y }),
            spawnLeader: (x: number, y: number) => Object.assign(scene, {
                player: { sprite: { x: tileToWorld(x), y: tileToWorld(y) }, currentGridPosition: { x, y }, face },
            }),
            cutsceneStage: { ensureLoaded: async () => undefined, spawn: async () => null },
            session: { updateLocalStatus: vi.fn(), isActive: () => false, peers: () => [] },
            saveService: { setStoryFlag: vi.fn(async () => undefined), getParty: async () => [partner] },
            firstClearCap: null, allyRoster: new Map(), allyCarry: new Map(),
            // The leader in the grid, then the party, as the real one does.
            initTurnSystem: async (x: number, y: number) => {
                const leader = { id: 'player', position: { x, y }, isPlayer: true };
                owned.entityGrid = new EntityGrid();
                owned.entityGrid.add(leader as never);
                owned.playerAdapter = leader;
                await call(scene, 'spawnPartyAllies', true);
            },
            spawnAllyEntity: async (entry: { id: string }, position: GridPosition) =>
                owned.entityGrid.add({ id: entry.id, position: { ...position }, isAlly: true } as never),
            revealFloor: async () => true, playArrivalColumns: vi.fn(),
        });
        Object.assign((scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, {
            floorNumber: () => floor, advanceFloor: () => floor++, resetForNewFloor: vi.fn(),
        });
        Object.assign((scene as unknown as { run: object }).run, { dojoBout: () => null, partyRun: () => false });

        await call(scene, 'performFloorAdvance');
        expect(scene.tutorialState().floor).toBe(2);
        const layout = (scene as unknown as { tutorialMemoryLayout: MemoryRoom }).tutorialMemoryLayout;
        const room = { width: layout.width * side, height: layout.height * side };
        camera.preRender();
        return { scene, camera, layout, room, face, grid: owned.entityGrid, leader: owned.playerAdapter.position };
    }

    // The camera is the game's 1920×1080 design canvas on a desktop (what
    // the operator's 1280×720 window showed), and a portrait phone's.
    it.each([[1920, 1080], [720, 1280]])('frames the room at %s×%s with the leader in view', async (width, height) => {
        const { camera, room, leader } = await enterMemoryRoom(width, height);
        const view = camera.worldView;
        // The camera's centre is inside the room…
        expect(camera.midPoint.x).toBeGreaterThan(0);
        expect(camera.midPoint.x).toBeLessThan(room.width);
        expect(camera.midPoint.y).toBeGreaterThan(0);
        expect(camera.midPoint.y).toBeLessThan(room.height);
        for (const [start, size, roomSize] of [[view.x, view.width, room.width], [view.y, view.height, room.height]]) {
            if (size >= roomSize) {
                // …centred where the room is the smaller of the two…
                expect(start + size / 2).toBeCloseTo(roomSize / 2, 0);
            } else {
                // …and filling the view, never showing past a wall, where not.
                expect(start).toBeGreaterThanOrEqual(0);
                expect(start + size).toBeLessThanOrEqual(roomSize);
            }
        }
        expect(view.contains(tileToWorld(leader.x), tileToWorld(leader.y))).toBe(true);
    });

    it('stands the partner on its own tile, one behind the leader, facing the child', async () => {
        const { grid, layout, leader, face } = await enterMemoryRoom(1920, 1080);
        const partner = grid.getAllAllies();
        expect(partner).toHaveLength(1);
        expect(leader).toEqual(layout.spawn);
        expect(partner[0].position).not.toEqual(leader);
        expect(partner[0].position).toEqual({ x: leader.x - 1, y: leader.y });
        expect(face).toHaveBeenCalledWith('right');
        expect(layout.childAt.x).toBeGreaterThan(leader.x);
    });

    it('lifts the bounds once the floor is no detour room', async () => {
        const { scene, camera } = await enterMemoryRoom(1920, 1080);
        expect(camera.useBounds).toBe(true);
        Object.assign(scene, { secretRoom: undefined });
        call(scene, 'frameBoundedRoom');
        expect(camera.useBounds).toBe(false);
    });
});

describe('tutorial coach tips, staged before the box (act1.tutorial)', () => {
    /**
     * A fake floor stage (`FloorStage`) that writes what it is asked to do
     * into one ordered log, beside the dialog's own "box" and "closed".
     */
    async function staged(opts: { partner?: boolean; reducedMotion?: boolean; stuck?: boolean } = {}) {
        const h = fixture();
        await call(h.scene, 'buildDungeon', 'DeepDuskForest1', 1);
        const events: string[] = [];
        const body = (name: string, at: { x: number; y: number }) => ({
            target: () => at, facing: () => 'down' as const,
            face: (direction: string) => events.push(`face:${name}:${direction}`),
            walkTo: vi.fn(async () => undefined), playOnce: vi.fn(async () => undefined),
            preloadAnimations: vi.fn(async () => undefined),
        });
        const leaderAt = { x: 400, y: 300 };
        // A 1920×1080 view at zoom 5 with the HUD bar covering a fifth of
        // it: the follow holds the leader 22 px above center
        // (`hudBarFollowOffsetY`), and has not framed it yet (offset 0).
        const camera = {
            scrollX: 0, scrollY: 0, width: 1920, height: 1080, zoom: 5, originX: 0.5, originY: 0.5,
            useBounds: false, clampX: (x: number) => x, clampY: (y: number) => y,
            followOffset: { x: 0, y: 0 },
            stopFollow: () => events.push('stopFollow'),
            centerOn: (x: number, y: number) => events.push(`centerOn:${x},${y}`),
            shake: vi.fn(),
        };
        const never = () => new Promise<void>(() => undefined);
        const stage = {
            hero: () => body('hero', leaderAt),
            partner: () => (opts.partner === false ? null : body('partner', { x: 376, y: 300 })),
            enemy: () => null,
            director: {
                wait: vi.fn(async () => undefined), flashWhite: vi.fn(async () => undefined),
                emote: vi.fn((_at: unknown, glyph: string) => { events.push(`emote:${glyph}`); return opts.stuck ? never() : Promise.resolve(); }),
                panTo: vi.fn((point: { x: number; y: number }) => { events.push(`pan:${point.x},${point.y}`); return opts.stuck ? never() : Promise.resolve(); }),
            },
            camera: () => camera,
            reducedMotion: () => !!opts.reducedMotion,
            reframe: () => events.push('reframe'),
            // The scene's own answer, over this camera and the HUD bar's cover.
            followCenter: () => call(h.scene, 'leaderFollowCenter'),
            sfx: vi.fn(),
        };
        const closed = new Subject<undefined>();
        const dialog = (h.scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService;
        dialog.open.mockImplementation(() => {
            events.push('box');
            return { closed, close: vi.fn(() => { closed.next(undefined); closed.complete(); }) };
        });
        Object.assign((h.scene as unknown as { dungeonTurnStore: object }).dungeonTurnStore, { hudBarCover: () => 0.2 });
        Object.assign(h.scene, {
            floorEncounterStage: () => stage,
            player: { sprite: { active: true, ...leaderAt } },
            cameras: { main: camera },
            trans: { instant: (key: string) => key },
            journal: { openJournal: vi.fn(async () => undefined) },
        });
        // The first tip is the leader's (turns); spend it with an instant box, then the journal's is next.
        dialog.open.mockImplementationOnce(() => {
            events.push('box');
            return { closed: of(undefined), close: vi.fn() };
        });
        await call(h.scene, 'pollTutorialCoach');
        const stairs = h.state.getStairLocations()[0];
        const stairsAt = { x: tileToWorld(stairs.x), y: tileToWorld(stairs.y) };
        return { ...h, events, closed, dialog, stage, stairsAt, leaderAt, firstEvents: events.splice(0) };
    }

    const closeBox = (closed: Subject<undefined>) => { closed.next(undefined); closed.complete(); };

    it('turns the Partner to the leader before a leader tip, with no pan and no glyph for turns', async () => {
        const { firstEvents, scene } = await staged();
        expect(scene.tutorialState().firedTips).toEqual(['turns']);
        // The Partner stands left of the leader, so it turns right; the camera is on the leader already.
        expect(firstEvents).toEqual(['face:partner:right', 'box']);
    });

    it('faces, gives its glyph and pans to the subject before the box, and brings the camera back after it', async () => {
        const { scene, events, closed, nextTurn, stairsAt, leaderAt } = await staged();
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        const facedPartner = events[0];
        expect(facedPartner).toMatch(/^face:partner:/);
        // Glyph and pan play together, both before the box; nothing comes back while it is up.
        expect(events.slice(1)).toEqual(['emote:?', `pan:${stairsAt.x},${stairsAt.y}`, 'box']);
        expect(call(scene, 'isDungeonInputCaptured')).toBe(true);
        closeBox(closed);
        await speaking;
        // Back onto where the follow will hold the leader (less the HUD bar's
        // offset at this zoom, which the re-armed follow keeps), then the
        // follow itself: no jump when it takes over (owner playtest 2026-11-29).
        expect(events.slice(4)).toEqual([`pan:${leaderAt.x},${leaderAt.y + 22}`, 'reframe']);
        expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'journal']);
    });

    it('points a pickup tip at the tile the item was picked up on', async () => {
        const { scene, events, closed, nextTurn, handlers } = await staged();
        call(scene, 'setupEventHandlers');
        handlers.get(AppEvents.ITEM_PICKED_UP)![0]({ x: 3, y: 4, itemKey: 'apple_red', count: 1 });
        // The belly tip outranks the journal's, which waits behind it.
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'belly']);
        expect(events.slice(1, 3)).toEqual(['emote:…', `pan:${tileToWorld(3)},${tileToWorld(4)}`]);
        closeBox(closed);
        await speaking;
    });

    it('cuts instead of panning under Reduce motion, both ways', async () => {
        const { scene, events, closed, nextTurn, stage, stairsAt } = await staged({ reducedMotion: true });
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        expect(events.slice(1)).toEqual(['emote:?', 'stopFollow', `centerOn:${stairsAt.x},${stairsAt.y}`, 'box']);
        closeBox(closed);
        await speaking;
        expect(events.at(-1)).toBe('reframe');
        expect(stage.director.panTo).not.toHaveBeenCalled();
    });

    it('stages nothing without a Partner ally (a party run): the tip is the bare box it always was', async () => {
        const { scene, events, closed, nextTurn, firstEvents, dialog } = await staged({ partner: false });
        expect(firstEvents).toEqual(['box']);
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        closeBox(closed);
        await speaking;
        expect(events).toEqual(['box']);
        expect(dialog.open.mock.calls.at(-1)![1].data.lines[0].key).toBe(TUTORIAL_TIPS.journal);
        expect(scene.tutorialState().firedTips).toEqual(['turns', 'journal']);
    });

    it('stages nothing while a skip is pending or taken', async () => {
        const { scene, events, closed, nextTurn } = await staged();
        const terminal = new TutorialSkipTerminal();
        expect(terminal.claimSkip()).toBe(true);
        Object.assign(scene, { tutorialTerminal: terminal });
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        expect(events).toEqual(['box']);
        closeBox(closed);
        await speaking;
        expect(events).toEqual(['box']);
    });

    it('a skip taken during the box brings nothing back: the retired visit leaves the camera to the next one', async () => {
        const { scene, events, nextTurn } = await staged();
        nextTurn();
        const speaking = call(scene, 'pollTutorialCoach');
        await vi.waitFor(() => expect(events).toContain('box'));
        const before = events.length;
        // The skip's retire: the coach is cleared, which aborts the visit and closes its box.
        call(scene, 'clearTutorialCoach');
        await speaking;
        expect(events.slice(before)).toEqual([]);
    });

    it('a starved loop never holds the input: each beat gives up at cutsceneBeatDeadlineMs', async () => {
        vi.useFakeTimers();
        try {
            const { scene, events, closed, nextTurn } = await staged({ stuck: true });
            nextTurn();
            const speaking = call(scene, 'pollTutorialCoach');
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs - 1);
            expect(events).not.toContain('box');
            await vi.advanceTimersByTimeAsync(1);
            expect(events.at(-1)).toBe('box');
            closeBox(closed);
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs);
            await speaking;
            expect(events.at(-1)).toBe('reframe');
            expect(call(scene, 'isDungeonInputCaptured')).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});
