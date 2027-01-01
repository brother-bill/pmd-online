import { EventEmitter } from 'node:events';
import type { GameObjects, Scene } from 'phaser';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { BossArenaBackdrop } from '../lib/boss/boss-arena-backdrop';
import { buildBossArena } from '../lib/boss/boss-arena-builder';
import { BOSS_ARENAS } from '../../../shared/config/maps/boss-arenas.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { AppEvents } from '../../../shared/events';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A boss arena's painting stays up from the last hit until the scene leaves
 * (owner playtest 2026-11-29: after Zapdos fell, "Dungeon cleared!" opened
 * over the arena's tile map, the "old map", because the run's settlement
 * retired the painting before it opened the results).
 *
 * Each case runs the scene's REAL settlement (`returnToHub`, the
 * `RETURN_TO_HUB` handler the clear fires) and its REAL `cleanupTurnSystem`
 * over a REAL `BossArenaBackdrop`, with the floor's tile containers, the save
 * and the dialog as doubles. The boss is beaten the way every route beats it
 * (a landed blow, the party host's ordered defeat, Dev tools → "Defeat every
 * enemy"): the engine's annihilation hook plays the outro, then commits the
 * clear, and the clear is this settlement. The outro itself never tears the
 * floor down; the browser half is `e2e/tests/boss-encounters.spec.ts`.
 */

const url = (key: string) => `https://cdn.test/${key}`;

/** A Phaser stage with one floor renderer's tiles: a floor, a wall and an animated tile. */
function stage() {
    const sprite = {
        width: 536, height: 480, x: 0, y: 0, scaleX: 1, scaleY: 1, depth: 0, visible: true, name: 'boss painting',
        setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(), setScale: vi.fn().mockReturnThis(),
        setPosition: vi.fn().mockReturnThis(), setVisible: vi.fn().mockReturnThis(), setCrop: vi.fn().mockReturnThis(),
        stop: vi.fn().mockReturnThis(), setFrame: vi.fn().mockReturnThis(), play: vi.fn(), destroy: vi.fn(),
        anims: { create: vi.fn() },
    };
    const tile = () => ({ visible: true, scene: {},
        setVisible: vi.fn(function (this: { visible: boolean }, visible: boolean) { this.visible = visible; return this; }) });
    const tiles = [tile(), tile(), tile()];
    const events = new EventEmitter();
    const loader = Object.assign(new EventEmitter(), { image: vi.fn(), spritesheet: vi.fn(), isLoading: () => false, start: vi.fn() });
    const scene = {
        events, load: loader, children: { list: [] },
        textures: { exists: () => true, remove: vi.fn() },
        add: { sprite: vi.fn(() => sprite) },
    } as unknown as Scene;
    const backdrop = new BossArenaBackdrop(scene, {
        sheets: { initFromCache: vi.fn(), get: () => undefined, ensureLoaded: async () => false, frameNames: () => [] },
    });
    return { scene, events, sprite, tiles, roots: [{ list: tiles }] as unknown as GameObjects.GameObject[], backdrop };
}

/** The scene, as much of it as the settlement and the teardown read. */
function settlingScene(dungeonId: string, h: ReturnType<typeof stage>, endReason: 'clear' | 'defeat' = 'clear') {
    const def = getDungeonById(dungeonId)!;
    const closed = new Subject<void>();
    const registerBossArenaAmbienceReader = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        bossBackdrop: h.backdrop,
        run: {
            dungeon: () => def, runSeed: () => 42, partyRun: () => false, dl: () => 5, floorsWalked: (floor: number) => floor, floorsSkipped: () => 0, isActive: () => true,
            sparring: () => false, dojoBout: () => null, isDojo: () => false,
            isRaid: () => false, isPit: () => false, endRun: vi.fn(),
        },
        progress: { isCleared: () => true },
        progression: { recordClear: vi.fn(async () => undefined) },
        townRecords: { recordFoodRestock: vi.fn(async () => undefined), recordDungeonClear: async () => undefined },
        storyDirector: { recordFullClear: vi.fn(async () => undefined) }, auth: { accountVersion: 0 },
        persistLeader: vi.fn(async () => undefined),
        // A collapse's SOS is its own dialog, before this one: answered "no".
        maybePostRescue: vi.fn(async () => false),
        applyCollapsePenalty: vi.fn(async () => 0),
        collectPartySummary: () => [],
        crashReports: { reportRejection: () => () => undefined },
        dungeonTurnStore: { belly: () => 100,
            endReason: () => endReason, endCause: () => null, inventory: () => [], floorNumber: () => 99,
            shopTheftValue: () => 0, runMoney: () => 0, unpaidItems: () => [], endDungeon: vi.fn(), cleanseStickyItems: () => 0,
            floorArrivalItems: () => null,
        },
        grants: { grant: vi.fn(async () => undefined) },
        crafting: { load: vi.fn(async () => new Set<string>()), learn: vi.fn(async () => []) },
        activeMissions: [], foundMissionItems: new Set(), missionClientSprites: new Map(),
        saveService: {
            claimStoryReward: vi.fn(async () => ({ claimed: true, crossed: [] })), getMissions: vi.fn(async () => []),
            settleRunBag: vi.fn(async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 })),
            bankToStorage: vi.fn(async () => undefined),
            settleParkedHands: vi.fn(async () => undefined),
            unstickAll: vi.fn(async () => 0),
        },
        db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn(), pushSuspendedRun: vi.fn() },
        quicksaveRun: vi.fn(async () => undefined),
        dialogService: { open: vi.fn(() => ({ closed })) },
        changeScene: vi.fn(),
        // What `cleanupTurnSystem` reaches on a floor with nothing else left on it.
        closeSparResult: vi.fn(), clearStairsVote: vi.fn(), floorSync: { stopFloor: vi.fn(), takeUnsentItems: () => [] },
        destroyGhosts: vi.fn(), enemies: [], clearShopCarpet: vi.fn(), clearBazaarStallSprites: vi.fn(),
        clearFloorMissionStaging: vi.fn(),
        testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader },
    });
    Object.assign((scene as unknown as { bossFloor: object }).bossFloor, {
        bossPassedWithoutFight: false, maybeRecruitBoss: vi.fn(async () => undefined),
    });
    return { scene, closed, registerBossArenaAmbienceReader, def };
}

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
const call = <T>(scene: object, method: string, ...args: unknown[]) => proto[method].call(scene, ...args) as T;

/** The scene as it shuts down: `onShutdown`'s teardown, and Phaser's event. */
function shutDown(scene: object, h: ReturnType<typeof stage>): void {
    call(scene, 'cleanupTurnSystem');
    h.events.emit('shutdown');
}

/** The painting is up and the floor's tiles are hidden under it. */
function expectArenaStanding(scene: object, h: ReturnType<typeof stage>, registerReader: ReturnType<typeof vi.fn>) {
    expect((scene as { bossBackdrop?: BossArenaBackdrop }).bossBackdrop, 'the scene still holds the arena').toBe(h.backdrop);
    const observed = h.backdrop.observation();
    expect(observed.state).not.toBe('destroyed');
    expect(observed.painted, 'the painting still frames the camera').not.toBeNull();
    expect(observed.objects[0], 'the painting').toMatchObject({ name: 'boss painting', visible: true });
    expect(h.sprite.destroy).not.toHaveBeenCalled();
    expect(observed.visibleTiles).toBe(0);
    expect(h.tiles.map(tile => tile.visible), 'no tile of the floor is drawn').toEqual([false, false, false]);
    expect(registerReader, 'the test API still reads the arena').not.toHaveBeenCalledWith(undefined);
}

afterEach(() => { vi.unstubAllGlobals(); resetGameplayRng(); });

describe('a boss arena after the fight', () => {
    it.each(Object.entries(BOSS_ARENAS))(
        '%s keeps the %s painting behind "Dungeon cleared!" and through the fade, until the scene shuts down',
        async dungeonId => {
            vi.stubGlobal('fetch', vi.fn(() => new Promise(() => { /* ambience sidecar: decoration only */ })));
            setGameplayRng(() => 0.5);
            const h = stage();
            const def = getDungeonById(dungeonId)!;
            await h.backdrop.show(dungeonId, buildBossArena(def.boss.count ?? 1), h.roots, url, false);
            const { scene, closed, registerBossArenaAmbienceReader } = settlingScene(dungeonId, h);
            expectArenaStanding(scene, h, registerBossArenaAmbienceReader);

            // The boss fell and the outro committed the clear: the settlement
            // runs and opens the results.
            const settled = call<Promise<void>>(scene, 'returnToHub');
            const open = (scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService.open;
            await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
            expect(open.mock.calls[0][1]).toMatchObject({ data: { outcome: 'clear' } });
            expectArenaStanding(scene, h, registerBossArenaAmbienceReader);

            // Return to town: the fade out starts from the arena.
            closed.next();
            closed.complete();
            await settled;
            expect((scene as unknown as { changeScene: ReturnType<typeof vi.fn> }).changeScene).toHaveBeenCalledOnce();
            expectArenaStanding(scene, h, registerBossArenaAmbienceReader);

            // Only the scene's shutdown retires it.
            shutDown(scene, h);
            expect(h.backdrop.observation().state).toBe('destroyed');
            expect(h.sprite.destroy).toHaveBeenCalledOnce();
            expect((scene as { bossBackdrop?: BossArenaBackdrop }).bossBackdrop).toBeUndefined();
            expect(registerBossArenaAmbienceReader).toHaveBeenLastCalledWith(undefined);
        },
    );

    it('keeps the arena behind the results of a collapse on it too', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => { /* decoration only */ })));
        const h = stage();
        await h.backdrop.show('mt-thunder', buildBossArena(), h.roots, url, false);
        const { scene, closed, registerBossArenaAmbienceReader } = settlingScene('mt-thunder', h, 'defeat');
        const settled = call<Promise<void>>(scene, 'returnToHub');
        const open = (scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService.open;
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        expect(open.mock.calls[0][1]).toMatchObject({ data: { outcome: 'collapse' } });
        expectArenaStanding(scene, h, registerBossArenaAmbienceReader);
        closed.next();
        closed.complete();
        await settled;
        shutDown(scene, h);
        expect(h.backdrop.observation().state).toBe('destroyed');
    });

    it('fades a Rest on the arena out from the painting', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => { /* decoration only */ })));
        const h = stage();
        await h.backdrop.show('mt-blaze', buildBossArena(), h.roots, url, false);
        const { scene, registerBossArenaAmbienceReader } = settlingScene('mt-blaze', h);
        const handlers = new Map<string, () => Promise<void>>();
        Object.assign(scene, {
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
        });
        call(scene, 'setupEventHandlers');
        await handlers.get(AppEvents.SUSPEND_RUN)!();
        expect((scene as unknown as { changeScene: ReturnType<typeof vi.fn> }).changeScene).toHaveBeenCalledOnce();
        expectArenaStanding(scene, h, registerBossArenaAmbienceReader);
        shutDown(scene, h);
        expect(h.backdrop.observation().state).toBe('destroyed');
        expect(h.tiles.every(tile => tile.visible), 'retiring puts the tiles back for a scene that is gone').toBe(true);
    });

    it('leaves a boss floor with no painting on its own tiles, as before', async () => {
        const dungeonId = 'tiny-woods';
        expect(BOSS_ARENAS[dungeonId]).toBeUndefined();
        const h = stage();
        await h.backdrop.show(dungeonId, buildBossArena(), h.roots, url, false);
        expect(h.backdrop.observation()).toMatchObject({ state: 'absent', painted: null });
        setGameplayRng(() => 0.5);
        const { scene, closed } = settlingScene(dungeonId, h);
        const settled = call<Promise<void>>(scene, 'returnToHub');
        const open = (scene as unknown as { dialogService: { open: ReturnType<typeof vi.fn> } }).dialogService.open;
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        expect(h.tiles.every(tile => tile.visible), 'the floor is the tiles, all drawn').toBe(true);
        expect(h.sprite.destroy).not.toHaveBeenCalled();
        closed.next();
        closed.complete();
        await settled;
        shutDown(scene, h);
        expect(h.tiles.every(tile => tile.visible)).toBe(true);
        expect(h.tiles.every(tile => tile.setVisible.mock.calls.length === 0)).toBe(true);
    });
});
