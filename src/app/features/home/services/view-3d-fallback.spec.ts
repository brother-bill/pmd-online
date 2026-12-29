import { Component, computed, inject, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import type * as THREE from 'three';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../core/services/asset.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ModelPrefetchService } from '../../../core/services/graphics/model-prefetch.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../core/services/scene-lighting/town-lighting.service';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { roomModelId } from '../../../shared/config/model-registry';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { CAMP_FACTS, FakeCamp3dScene, campFrame } from '../../../../testing/camp-3d-view-harness';
import { campTestField } from '../../../../testing/camp-3d-field';
import { fakeDialogService } from '../../../../testing/fakes/dialog';
import { ManualTimer } from '../../../../testing/fakes/manual-timer';
import { keyEchoTranslation } from '../../../../testing/fakes/translation';
import { Camp3dWalkHostComponent } from '../ui/camp-3d/camp-3d-walk-host.component';
import { Home3dWalkHostComponent } from '../ui/home-3d/home-3d-walk-host.component';
import type { Camp3dScene, Camp3dSceneOptions } from '../view-3d/camp/camp-3d-scene';
import { CAMP_3D_CROWNS, CAMP_3D_HEIGHTFIELD, CAMP_3D_SCENE_FACTORY } from '../view-3d/camp/camp-3d-view.component';
import { CAMP_CROWNS } from '../view-3d/camp/camp-3d-crowns';
import type { CampHeightfield } from '../view-3d/camp/camp-heightfield';
import { home3dPieces, home3dShell } from '../view-3d/home/home-3d-layout';
import { home3dModelSpots } from '../view-3d/home/home-3d-models';
import { Home3dRoom, type Home3dModelSource } from '../view-3d/home/home-3d-room';
import { Home3dScene } from '../view-3d/home/home-3d-scene';
import { CAMP_RENDERER_STORAGE_KEY } from './camp-renderer-preference.service';
import { Camp3dWalkService, type PlotFrame } from './camp-3d-walk.service';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { Home3dWalkService } from './home-3d-walk.service';
import { HomeEditorStore } from './home-editor.store';
import { HOME_RENDERER_STORAGE_KEY } from './home-renderer-preference.service';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline } from './view-3d-fallback';
import { GardenService } from './garden.service';

/**
 * The last resort, end to end (owner 2026-11-19: "if base building doesn't
 * work, we at least want the room to load for players to go to the hub and
 * not get locked out"). Each case forces one way the home room's or the
 * camp's 3D can fail and proves the player ends in a PLAYABLE 2D view:
 *
 *  - the real walk service, the real host (behind its real `@defer`) and
 *    the real view, as `phaser-game.component.html` mounts them; only the
 *    GPU boundary (the renderer, the camp's scene), the heightmap and
 *    Phaser's game are stand-ins;
 *  - "playable 2D" (`expectPlayable2d`): no 3D view in the page, Phaser on
 *    its own loop again (drawing and stepping the 2D scene, whose update
 *    reads the walker's keys and the pad), its canvas shown, the walker's
 *    keys not swallowed, the door's curtain not left waiting, one notice
 *    that takes no focus, and nothing stored;
 *  - and no loop: the next visit stays 2D without asking for 3D again,
 *    until the player's own "3D view" does.
 *
 * The findings table is `records/handoffs/view-3d-fallback.md`.
 *
 * No case waits on the wall clock. Each rig's mount deadline runs on a
 * `ManualTimer` (`VIEW_3D_DEADLINE_TIMER`), and a case that needs the
 * deadline to pass says so with `rig.timer.advance(ms)`. A 20ms real
 * deadline and a 40ms real wait failed under a loaded full run (2026-11-19).
 */

/** Phaser's game as the views reach it (`SceneService.getCurrentScene().game`). */
function fakeGame() {
    const ownStep = vi.fn();
    const game = {
        canvas: document.createElement('canvas'),
        loop: { callback: ownStep as (time: number, delta: number) => void, sleep: vi.fn(), wake: vi.fn() },
        headlessStep: vi.fn(),
    };
    game.canvas.style.visibility = 'visible';
    return { game, ownStep };
}

/**
 * Change detection, effects and the `@defer` chunk's import, a few rounds
 * over. Not `whenStable`: a load that hangs on purpose is a pending task it
 * would wait out.
 */
async function settle(fixture: ComponentFixture<unknown>, rounds = 6): Promise<void> {
    for (let i = 0; i < rounds; i++) {
        TestBed.tick();
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    TestBed.tick();
    fixture.detectChanges();
}

/** One turn of the event loop: a yield for promises already settled, not a wait on time. */
const nextMacrotask = () => new Promise(resolve => setTimeout(resolve, 0));

/** The rigs' mount deadline unless a case names its own; it passes only when a case advances the rig's timer. */
const DEADLINE_MS = 60_000;

interface FallbackRig {
    readonly fixture: ComponentFixture<unknown>;
    readonly el: HTMLElement;
    readonly game: ReturnType<typeof fakeGame>['game'];
    readonly ownStep: ReturnType<typeof vi.fn>;
    readonly walk: Home3dWalkService | Camp3dWalkService;
    /** What the 3D view is in the page as. */
    readonly viewSelector: string;
    readonly reported: ReturnType<typeof vi.fn>;
}

/**
 * The player is in a working 2D view: walk, open the hub menu, leave. The
 * Tab menu's own gate is the scene's and `DialogService.hasOpenDialogs`,
 * which the notice is not part of: it is no dialog and takes no focus.
 */
async function expectPlayable2d(rig: FallbackRig, curtain: Promise<void>): Promise<void> {
    await settle(rig.fixture);
    expect(rig.walk.isOpen(), 'the 3D surface is down').toBe(false);
    expect(rig.el.querySelector(rig.viewSelector), 'no 3D view is left in the page').toBeNull();
    // Phaser draws and steps on its own loop again: the 2D scene's update runs.
    expect(rig.game.loop.callback).toBe(rig.ownStep);
    rig.game.loop.callback(16, 16);
    expect(rig.ownStep).toHaveBeenCalledWith(16, 16);
    expect(rig.game.headlessStep).not.toHaveBeenCalledWith(16, 16);
    expect(rig.game.canvas.style.visibility).toBe('visible');
    // The walker's keys are Phaser's, on the window: nothing left behind eats them.
    const key = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true, bubbles: true });
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    // The door's curtain held for a first 3D frame lifts onto the 2D picture.
    await expect(curtain).resolves.toBeUndefined();
    // One short notice, which takes no focus.
    const notices = rig.el.querySelectorAll('app-view-3d-fallback-notice [role="alert"]');
    expect(notices).toHaveLength(1);
    expect(notices[0].textContent).toContain('story.home.view3d.only-2d.');
    expect(rig.el.contains(document.activeElement)).toBe(false);
}

// ---------------------------------------------------------------------------
// The home room
// ---------------------------------------------------------------------------

/** The shell's mount of the room's walk host (`phaser-game.component.html`). */
@Component({
    selector: 'app-room-stage',
    imports: [Home3dWalkHostComponent],
    template: `@if (walk.isOpen() || walk.interrupted()) { <app-home-3d-walk-host /> }`,
})
class RoomStageComponent {
    readonly walk = inject(Home3dWalkService);
}

/** The camp's mount (`phaser-game.component.html`). */
@Component({
    selector: 'app-camp-stage',
    imports: [Camp3dWalkHostComponent],
    template: `@if (walk.isOpen() || walk.interrupted() || walk.offered()) { <app-camp-3d-walk-host /> }`,
})
class CampStageComponent {
    readonly walk = inject(Camp3dWalkService);
}

/**
 * A furniture row standing on the floor, picked from the registry now: with a
 * model slot, or without one. Every standing row has a slot since 2026-11-20,
 * so the row without one is null until a new row lands ahead of its model.
 */
function objectRow(withModel: true): FurnitureDef;
function objectRow(withModel: false): FurnitureDef | null;
function objectRow(withModel: boolean): FurnitureDef | null {
    const row = Object.values(FURNITURE_REGISTRY).find(def =>
        def.layer === 'object' && (roomModelId(def.id) !== null) === withModel);
    if (!row && withModel) throw new Error('no floor-standing furniture row with a model slot');
    return row ?? null;
}

/** A row with a model slot and, when the registry has one, a row without, placed apart. */
function standingItems(): PlacedItem[] {
    return [objectRow(true), objectRow(false)]
        .filter((def): def is FurnitureDef => def !== null)
        .map((def, index) => placed(def, 1 + index * 3));
}

function placed(def: FurnitureDef, x: number): PlacedItem {
    return { instanceId: `${def.id}-1`, furnitureId: def.id, x, y: 1, rot: 0, layer: 'object' };
}

interface RoomRigOptions {
    readonly defer?: DeferBlockBehavior;
    readonly device?: Home3dDeviceBlock | null;
    readonly deadlineMs?: number;
    readonly placed?: readonly PlacedItem[];
}

async function roomRig(options: RoomRigOptions = {}) {
    const { game, ownStep } = fakeGame();
    const reported = vi.fn();
    const editorRoom = signal<RoomLayout | undefined>({ id: 'main', w: 8, h: 6, placed: [...(options.placed ?? [])] });
    const heldDef = signal<FurnitureDef | null>(null);
    const device = vi.fn(() => options.device ?? null);
    const timer = new ManualTimer();
    await TestBed.configureTestingModule({
        imports: [RoomStageComponent],
        deferBlockBehavior: options.defer ?? DeferBlockBehavior.Playthrough,
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path, getBaseOverride: () => null } },
            { provide: CrashReportService, useValue: { reportRejection: vi.fn((where: string) => (error: unknown) => reported(where, error)) } },
            { provide: DialogService, useValue: fakeDialogService({ drivesInput: vi.fn(() => true) }) },
            {
                provide: HomeEditorStore,
                useValue: {
                    open: signal(false),
                    room: editorRoom,
                    cursor: signal({ x: 0, y: 0 }),
                    heldDef,
                    heldFurnitureId: computed(() => heldDef()?.id ?? null),
                    fineSteps: signal(false),
                    itemUnderCursor: signal(undefined),
                    rot: signal(0),
                    validity: signal(null),
                    previewAt: vi.fn(),
                },
            },
            { provide: HOME_3D_DEVICE, useValue: device },
            { provide: VIEW_3D_MOUNT_DEADLINE_MS, useValue: options.deadlineMs ?? DEADLINE_MS },
            { provide: VIEW_3D_DEADLINE_TIMER, useValue: timer },
            InputBindingsService,
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: UiSettingsService, useValue: { reduceMotion: signal(false) } },
            { provide: TownLightingService, useValue: { now: () => new Date('2026-10-16T16:00:00Z'), profile: () => ({ alwaysDaytime: true }) } },
        ],
    }).compileComponents();
    const overlay = TestBed.inject(Home3dOverlayService);
    overlay.setForced(true);
    overlay.attachScene({ room: editorRoom, facts: () => ({ style: 'house', residents: [] }), frame: () => null });
    const walk = TestBed.inject(Home3dWalkService);
    const fixture = TestBed.createComponent(RoomStageComponent) as ComponentFixture<unknown>;
    const el: HTMLElement = fixture.nativeElement;
    document.body.append(el);
    const rig: FallbackRig & { readonly walk: Home3dWalkService; readonly device: typeof device } = {
        fixture, el, game, ownStep, walk, viewSelector: 'app-home-3d-view', reported, device,
    };
    /** The room scene's door: into walk mode, the curtain held for a first 3D frame (`PlotScene.enterWalk`). */
    const enter = async (): Promise<{ readonly curtain: Promise<void> }> => {
        walk.enterRoom();
        const curtain = walk.willShow() ? walk.whenDrawn() : Promise.resolve();
        await settle(fixture);
        return { curtain };
    };
    return { ...rig, enter, timer };
}

/** Is the walk service's mount deadline still running? (`View3dMountDeadline.armed`) */
function deadlineArmed(walk: Home3dWalkService | Camp3dWalkService): boolean {
    return (walk as unknown as { deadline: View3dMountDeadline }).deadline.armed;
}

/**
 * No loop: out of the house and back in stays 2D, and asks for no 3D; the
 * player's own "3D view" tries again. `heal` takes the forced failure away
 * first, so the retry can be seen to work.
 */
async function expectRoomHeldUntilTo3d(
    rig: Awaited<ReturnType<typeof roomRig>>, renderers: () => number, heal: () => void = () => undefined,
): Promise<void> {
    const made = renderers();
    await rig.walk.leaveRoom(true);
    await settle(rig.fixture);
    expect(rig.el.querySelector('app-view-3d-fallback-notice'), 'the notice goes with the room').toBeNull();
    await rig.enter();
    expect(rig.walk.isOpen()).toBe(false);
    expect(rig.walk.held()).toBe(true);
    // 2D-only mode (owner 2026-12-21): the room is the default one, and the
    // notice says so once on this visit too, "Try 3D again" beside it.
    expect(rig.walk.interrupted(), 'the notice again, once for this visit').toBe(true);
    await settle(rig.fixture);
    expect(rig.el.querySelectorAll('app-view-3d-fallback-notice'), 'one notice').toHaveLength(1);
    expect(rig.el.querySelector('app-view-3d-fallback-notice [data-command="retry"]'), 'with its retry').not.toBeNull();
    expect(renderers(), 'no 3D was asked for again').toBe(made);
    expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY), 'a failure is not a choice').toBeNull();
    heal();
    rig.walk.to3d();
    await settle(rig.fixture);
    expect(rig.walk.held()).toBe(false);
    expect(rig.walk.isOpen()).toBe(true);
}

describe('the home room falls back to a playable 2D room (owner 2026-11-19)', () => {
    const createRenderer = vi.fn();

    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.stubGlobal('ResizeObserver', class {
            observe = vi.fn();
            disconnect = vi.fn();
        });
        // The GPU boundary and the loop's first frame, as the view's own spec replaces them.
        createRenderer.mockReset().mockImplementation(() => ({
            dispose: () => undefined,
            forceContextLoss: () => undefined,
            renderLists: { dispose: () => undefined },
        }) as unknown as THREE.WebGLRenderer);
        vi.spyOn(Home3dScene.prototype as unknown as { createRenderer(): THREE.WebGLRenderer }, 'createRenderer')
            .mockImplementation(() => createRenderer());
        vi.spyOn(Home3dScene.prototype, 'start').mockImplementation(() => undefined);
        vi.spyOn(Home3dScene.prototype, 'resize').mockImplementation(() => undefined);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    it('walks in 3D when nothing fails: the view mounts, meets its deadline and raises no notice', async () => {
        const rig = await roomRig();
        await rig.enter();
        expect(rig.walk.isOpen()).toBe(true);
        expect(rig.el.querySelector('app-home-3d-view')).not.toBeNull();
        expect(rig.game.loop.callback, 'Phaser steps headless behind the 3D room').not.toBe(rig.ownStep);
        expect(deadlineArmed(rig.walk), 'the view said it was ready: the deadline is met').toBe(false);
        expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
    });

    it('the lazy 3D chunk does not download (offline, a stale deploy, a 404)', async () => {
        const rig = await roomRig({ defer: DeferBlockBehavior.Manual });
        const { curtain } = await rig.enter();
        const [block] = await rig.fixture.getDeferBlocks();
        await block.render(DeferBlockState.Error);
        await expectPlayable2d(rig, curtain);
        expect(rig.walk.held()).toBe(true);
        await expectRoomHeldUntilTo3d(rig, () => createRenderer.mock.calls.length);
    });

    it('the lazy 3D chunk never arrives: the mount deadline takes it down', async () => {
        const rig = await roomRig({ defer: DeferBlockBehavior.Manual, deadlineMs: 20 });
        const { curtain } = await rig.enter();
        const [block] = await rig.fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        // While it loads, Phaser was never handed over: the 2D room is live underneath.
        expect(rig.game.loop.callback).toBe(rig.ownStep);
        rig.timer.advance(19);
        await settle(rig.fixture);
        expect(rig.walk.isOpen(), 'not before its time').toBe(true);
        rig.timer.advance(1);
        await expectPlayable2d(rig, curtain);
        await expectRoomHeldUntilTo3d(rig, () => createRenderer.mock.calls.length);
    });

    it('three.js cannot create the renderer (no WebGL context)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const working = createRenderer.getMockImplementation()!;
        createRenderer.mockImplementation(() => { throw new Error('Error creating WebGL context.'); });
        const rig = await roomRig();
        const { curtain } = await rig.enter();
        await expectPlayable2d(rig, curtain);
        await expectRoomHeldUntilTo3d(rig, () => createRenderer.mock.calls.length, () => createRenderer.mockImplementation(working));
    });

    it('the context is lost during play and never restored', async () => {
        const rig = await roomRig();
        const { curtain } = await rig.enter();
        expect(rig.walk.isOpen()).toBe(true);
        const canvas = rig.el.querySelector<HTMLCanvasElement>('app-home-3d-view canvas')!;
        const lost = new Event('webglcontextlost', { cancelable: true });
        canvas.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        await expectPlayable2d(rig, curtain);
        // Never restored: nothing waits on a `webglcontextrestored`, and nothing
        // builds another renderer, not even once the mount deadline's time is up.
        rig.timer.advance(DEADLINE_MS);
        await settle(rig.fixture);
        expect(rig.walk.isOpen()).toBe(false);
        expect(createRenderer).toHaveBeenCalledOnce();
        await expectRoomHeldUntilTo3d(rig, () => createRenderer.mock.calls.length);
    });

    it("the scene's build throws once the renderer exists", async () => {
        const failure = new Error('build threw');
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(Home3dScene.prototype, 'setCursor').mockImplementation(() => { throw failure; });
        const rig = await roomRig();
        const { curtain } = await rig.enter();
        expect(logged).toHaveBeenCalledWith('[Home3D] renderer could not start', failure);
        await expectPlayable2d(rig, curtain);
    });

    it('the frame loop throws', async () => {
        const failure = new Error('frame threw');
        vi.mocked(Home3dScene.prototype.start).mockImplementation(function (this: Home3dScene) {
            (this as unknown as { options: { onFrameError(error: unknown): void } }).options.onFrameError(failure);
        });
        const rig = await roomRig();
        const { curtain } = await rig.enter();
        expect(rig.reported).toHaveBeenCalledWith('home-3d/frame', failure);
        await expectPlayable2d(rig, curtain);
        await expectRoomHeldUntilTo3d(rig, () => createRenderer.mock.calls.length,
            () => vi.mocked(Home3dScene.prototype.start).mockImplementation(() => undefined));
    });

    for (const network of ['reject', 'hang'] as const) {
        it(`models and pictures that ${network} still let the view mount and meet its deadline, with no notice`, async () => {
            // Every request the library or the manifest makes ${network}s; jsdom's images never load at all.
            vi.stubGlobal('fetch', vi.fn(() => network === 'reject'
                ? Promise.reject(new TypeError('Failed to fetch'))
                : new Promise<Response>(() => undefined)));
            const rig = await roomRig({ placed: standingItems() });
            await rig.enter();
            expect(rig.walk.isOpen()).toBe(true);
            expect(deadlineArmed(rig.walk), 'the view said it was ready with its models still out').toBe(false);
            expect(rig.el.querySelector('app-home-3d-view')).not.toBeNull();
            expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
        });
    }

    it("a device that cannot draw 3D: the 2D room, and no renderer asked for", async () => {
        const rig = await roomRig({ device: 'no-webgl' });
        await rig.enter();
        expect(rig.walk.isOpen()).toBe(false);
        expect(createRenderer).not.toHaveBeenCalled();
        expect(rig.game.loop.callback).toBe(rig.ownStep);
        expect(rig.game.canvas.style.visibility).toBe('visible');
        // The device's gate, not a failure: no notice.
        expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
        // "3D view" is inert there: nothing can switch it to a renderer it does not have.
        rig.walk.to3d();
        await settle(rig.fixture);
        expect(rig.walk.isOpen()).toBe(false);
    });

    it('a second failure report (the deadline after the view) raises no second notice', async () => {
        const rig = await roomRig({ defer: DeferBlockBehavior.Manual });
        await rig.enter();
        rig.walk.fail('context-lost');
        rig.walk.fail('timeout');
        await settle(rig.fixture);
        expect(rig.el.querySelectorAll('app-view-3d-fallback-notice')).toHaveLength(1);
        expect(console.warn).toHaveBeenCalledOnce();
    });
});

// ---------------------------------------------------------------------------
// Missing and failing models (the view must still mount)
// ---------------------------------------------------------------------------

describe('furniture whose model is missing, rejects or hangs stands as its flat picture', () => {
    const sources: Readonly<Record<string, Home3dModelSource>> = {
        'no model': { load: () => Promise.resolve(null) },
        'a rejected load': { load: () => Promise.reject(new Error('404')) },
        'a load that never answers': { load: () => new Promise<THREE.Object3D | null>(() => undefined) },
    };

    for (const [name, source] of Object.entries(sources)) {
        it(`with ${name}, for a row with a model slot and any row without (picked from the registry)`, async () => {
            const items = standingItems();
            const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: items };
            const room = new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
                floor: { art: null, repeatY: 1 },
                wall: { art: null, repeatY: 1 },
                trim: 0,
                furniture: () => null,
            }, { load: () => new Promise(() => undefined) });
            room.syncModels(home3dModelSpots(layout), source);
            await nextMacrotask();
            await expect(room.ready).resolves.toBe(true);
            expect(room.modelled()).toEqual([]);
            for (const item of items) {
                const picture = room.standingPieces().get(item.instanceId);
                expect(picture, `${item.furnitureId} stands`).toBeDefined();
                expect((picture!.material as THREE.Material).visible, `${item.furnitureId} shows its picture`).toBe(true);
            }
            room.dispose();
        });
    }
});

// ---------------------------------------------------------------------------
// The camp
// ---------------------------------------------------------------------------

interface CampRigOptions {
    readonly defer?: DeferBlockBehavior;
    readonly device?: Home3dDeviceBlock | null;
    readonly deadlineMs?: number;
    readonly field?: () => Promise<CampHeightfield>;
    readonly createScene?: (canvas: HTMLCanvasElement, options: Camp3dSceneOptions) => FakeCamp3dScene;
}

async function campRig(options: CampRigOptions = {}) {
    const { game, ownStep } = fakeGame();
    const reported = vi.fn();
    let made: FakeCamp3dScene | null = null;
    const createScene = vi.fn((canvas: HTMLCanvasElement, sceneOptions: Camp3dSceneOptions) => {
        made = options.createScene ? options.createScene(canvas, sceneOptions) : new FakeCamp3dScene(canvas, sceneOptions);
        return made as unknown as Camp3dScene;
    });
    const frame = signal<PlotFrame | null>(campFrame());
    const timer = new ManualTimer();
    await TestBed.configureTestingModule({
        imports: [CampStageComponent],
        deferBlockBehavior: options.defer ?? DeferBlockBehavior.Playthrough,
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path, getBaseOverride: () => null } },
            { provide: CrashReportService, useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) } },
            { provide: DialogService, useValue: fakeDialogService() },
            { provide: HomeEditorStore, useValue: { open: signal(false), room: signal(undefined), entry: signal({ kind: 'hidden' }), door: signal(null) } },
            { provide: HOME_3D_DEVICE, useValue: () => options.device ?? null },
            { provide: VIEW_3D_MOUNT_DEADLINE_MS, useValue: options.deadlineMs ?? DEADLINE_MS },
            { provide: VIEW_3D_DEADLINE_TIMER, useValue: timer },
            { provide: GardenService, useValue: { today: () => Promise.resolve('2026-11-02') } },
            { provide: ModelPrefetchService, useValue: { prefetch: vi.fn(async () => undefined), manifest: async () => null, take: () => null } },
            InputBindingsService,
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: UiSettingsService, useValue: { reduceMotion: signal(false) } },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(false) } },
            { provide: TownLightingService, useValue: { now: () => new Date(Date.UTC(2026, 10, 2, 17, 0)), profile: () => ({}) } },
            { provide: CAMP_3D_SCENE_FACTORY, useValue: createScene },
            { provide: CAMP_3D_HEIGHTFIELD, useValue: vi.fn(options.field ?? (() => Promise.resolve(campTestField()))) },
            { provide: CAMP_3D_CROWNS, useValue: () => Promise.resolve(CAMP_CROWNS) },
        ],
    }).compileComponents();
    TestBed.inject(Home3dOverlayService).setForced(true);
    const walk = TestBed.inject(Camp3dWalkService);
    const fixture = TestBed.createComponent(CampStageComponent) as ComponentFixture<unknown>;
    const el: HTMLElement = fixture.nativeElement;
    document.body.append(el);
    const source = { facts: () => CAMP_FACTS, frame: () => frame() };
    /** The plot arriving on its camp (`PlotScene.attachCamp3d`), the curtain held for a first 3D frame. */
    const arrive = async (): Promise<{ readonly curtain: Promise<void> }> => {
        walk.attachSource(source);
        const curtain = walk.willShow() ? walk.whenDrawn() : Promise.resolve();
        await settle(fixture, 8);
        return { curtain };
    };
    const rig: FallbackRig & { readonly walk: Camp3dWalkService } = {
        fixture, el, game, ownStep, walk, viewSelector: 'app-camp-3d-view', reported,
    };
    return { ...rig, arrive, createScene, scene: () => made, timer };
}

/** No loop: back onto the camp stays 2D, and builds nothing; the dock's "3D view" tries again (after `heal`). */
async function expectCampHeldUntilToggle(rig: Awaited<ReturnType<typeof campRig>>, heal: () => void = () => undefined): Promise<void> {
    const made = rig.createScene.mock.calls.length;
    // The camp's 2D walks grid-aligned again: no camera azimuth turns its keys.
    expect(rig.walk.inputYaw()).toBe(0);
    await rig.walk.leavePlot();
    await settle(rig.fixture);
    expect(rig.el.querySelector('app-view-3d-fallback-notice'), 'the notice goes with the plot').toBeNull();
    await rig.arrive();
    expect(rig.walk.isOpen()).toBe(false);
    expect(rig.walk.held()).toBe(true);
    expect(rig.walk.offered(), 'the way back to 3D is still on offer').toBe(true);
    // 2D-only mode (owner 2026-12-21): the camp is the default one, and the
    // notice says so once on this visit too, "Try 3D again" beside it.
    expect(rig.walk.interrupted(), 'the notice again, once for this visit').toBe(true);
    await settle(rig.fixture);
    expect(rig.el.querySelectorAll('app-view-3d-fallback-notice'), 'one notice').toHaveLength(1);
    expect(rig.el.querySelector('app-view-3d-fallback-notice [data-command="retry"]'), 'with its retry').not.toBeNull();
    expect(rig.createScene.mock.calls.length, 'no 3D was built again').toBe(made);
    expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY), 'a failure is not a choice').toBeNull();
    heal();
    rig.walk.to3d();
    await settle(rig.fixture);
    expect(rig.walk.held()).toBe(false);
    expect(rig.walk.isOpen()).toBe(true);
}

describe('the camp falls back to a playable 2D camp (owner 2026-11-19)', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.stubGlobal('ResizeObserver', class {
            observe = vi.fn();
            disconnect = vi.fn();
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    it('walks in 3D when nothing fails: the camp builds, meets its deadline and raises no notice', async () => {
        const rig = await campRig();
        await rig.arrive();
        expect(rig.walk.isOpen()).toBe(true);
        expect(rig.createScene).toHaveBeenCalledOnce();
        expect(rig.game.loop.callback).not.toBe(rig.ownStep);
        expect(deadlineArmed(rig.walk), 'the view said it was ready: the deadline is met').toBe(false);
        expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
    });

    it('the lazy 3D chunk does not download (offline, a stale deploy, a 404)', async () => {
        const rig = await campRig({ defer: DeferBlockBehavior.Manual });
        const { curtain } = await rig.arrive();
        const [block] = await rig.fixture.getDeferBlocks();
        await block.render(DeferBlockState.Error);
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig);
    });

    it('the lazy 3D chunk never arrives: the mount deadline takes it down', async () => {
        const rig = await campRig({ defer: DeferBlockBehavior.Manual, deadlineMs: 20 });
        const { curtain } = await rig.arrive();
        const [block] = await rig.fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(rig.game.loop.callback, 'the 2D camp is live underneath while it loads').toBe(rig.ownStep);
        rig.timer.advance(19);
        await settle(rig.fixture);
        expect(rig.walk.isOpen(), 'not before its time').toBe(true);
        rig.timer.advance(1);
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig);
    });

    it('the renderer cannot be created (the scene throws as it builds)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        let broken = true;
        const rig = await campRig({
            createScene: (canvas, options) => {
                if (broken) throw new Error('Error creating WebGL context.');
                return new FakeCamp3dScene(canvas, options);
            },
        });
        const { curtain } = await rig.arrive();
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig, () => { broken = false; });
    });

    it('the context is lost during play and never restored', async () => {
        const rig = await campRig();
        const { curtain } = await rig.arrive();
        expect(rig.walk.isOpen()).toBe(true);
        rig.scene()!.options.onContextLost();
        await expectPlayable2d(rig, curtain);
        rig.timer.advance(DEADLINE_MS);
        await settle(rig.fixture);
        expect(rig.walk.isOpen()).toBe(false);
        expect(rig.createScene).toHaveBeenCalledOnce();
        await expectCampHeldUntilToggle(rig);
    });

    it("the scene's start throws once Phaser is handed over", async () => {
        const failure = new Error('start threw');
        const rig = await campRig({
            createScene: (canvas, options) => {
                const scene = new FakeCamp3dScene(canvas, options);
                scene.start.mockImplementation(() => { throw failure; });
                return scene;
            },
        });
        const { curtain } = await rig.arrive();
        expect(rig.reported).toHaveBeenCalledWith('camp-3d/build', failure);
        await expectPlayable2d(rig, curtain);
    });

    it('the frame loop throws', async () => {
        const failure = new Error('frame threw');
        const rig = await campRig();
        const { curtain } = await rig.arrive();
        rig.scene()!.options.onFrameError(failure);
        expect(rig.reported).toHaveBeenCalledWith('camp-3d/frame', failure);
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig);
    });

    it('the heightmap will not load', async () => {
        let broken = true;
        const rig = await campRig({
            field: () => broken ? Promise.reject(new Error('heightmap: HTTP 404')) : Promise.resolve(campTestField()),
        });
        const { curtain } = await rig.arrive();
        expect(rig.createScene).not.toHaveBeenCalled();
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig, () => { broken = false; });
    });

    it('the heightmap never answers: the camp says it is building over a live 2D camp, then the deadline takes it down', async () => {
        const rig = await campRig({ field: () => new Promise<CampHeightfield>(() => undefined), deadlineMs: 250 });
        const { curtain } = await rig.arrive();
        expect(rig.walk.isOpen()).toBe(true);
        expect(rig.el.querySelector('app-camp-3d-view [role="status"]')?.textContent).toContain('story.home.view3d.camp.loading');
        expect(rig.game.loop.callback, 'Phaser is not handed over before the camp is built').toBe(rig.ownStep);
        rig.timer.advance(249);
        await settle(rig.fixture);
        expect(rig.walk.isOpen(), 'not before its time').toBe(true);
        rig.timer.advance(1);
        await expectPlayable2d(rig, curtain);
        await expectCampHeldUntilToggle(rig);
    });

    it("models that never land still let the camp mount and meet its deadline, with no notice", async () => {
        const rig = await campRig({
            createScene: (canvas, options) => {
                const scene = new FakeCamp3dScene(canvas, options);
                scene.propsSettled.mockImplementation(() => new Promise<void>(() => undefined));
                return scene;
            },
        });
        await rig.arrive();
        expect(rig.walk.isOpen()).toBe(true);
        expect(deadlineArmed(rig.walk), 'the view said it was ready with its models still out').toBe(false);
        expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
    });

    it('a device that cannot draw 3D: the 2D camp, and nothing built', async () => {
        const rig = await campRig({ device: 'no-webgl' });
        await rig.arrive();
        expect(rig.walk.isOpen()).toBe(false);
        expect(rig.walk.offered()).toBe(false);
        expect(rig.createScene).not.toHaveBeenCalled();
        expect(rig.game.loop.callback).toBe(rig.ownStep);
        expect(rig.el.querySelector('app-view-3d-fallback-notice')).toBeNull();
    });

    it('a room failure holds the room only: the camp still walks in 3D', async () => {
        const rig = await campRig();
        TestBed.inject(Home3dWalkService).fail('context-lost');
        await rig.arrive();
        expect(rig.walk.isOpen()).toBe(true);
    });
});

describe('View3dMountDeadline', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('fires once after its time, never once disarmed, and restarts when armed again (on the app\'s own setTimeout)', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const fired = vi.fn();
        const deadline = new View3dMountDeadline(10, fired);
        deadline.arm();
        expect(deadline.armed).toBe(true);
        vi.advanceTimersByTime(9);
        expect(fired).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fired).toHaveBeenCalledOnce();
        expect(deadline.armed).toBe(false);
        deadline.arm();
        vi.advanceTimersByTime(5);
        deadline.arm();
        vi.advanceTimersByTime(5);
        expect(fired, 'arming again restarts the time').toHaveBeenCalledOnce();
        deadline.disarm();
        vi.advanceTimersByTime(25);
        expect(fired).toHaveBeenCalledOnce();
    });

    it('runs on the scheduler it is given', () => {
        const timer = new ManualTimer();
        const fired = vi.fn();
        const deadline = new View3dMountDeadline(10, fired, timer);
        deadline.arm();
        expect(timer.pending).toBe(1);
        timer.advance(10);
        expect(fired).toHaveBeenCalledOnce();
        expect(deadline.armed).toBe(false);
        deadline.arm();
        deadline.disarm();
        expect(timer.pending).toBe(0);
    });
});
