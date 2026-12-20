import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as THREE from 'three';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { Home3dOverlayService, type Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomePieceToolbarService, type PieceToolbarAnchor } from '../../services/home-piece-toolbar.service';
import type { PieceToolbarMode } from '../../config/piece-toolbar.config';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { home3dCursorRect, home3dPiece, home3dPieceCorners, home3dPieceTop } from './home-3d-layout';
import { Home3dScene } from './home-3d-scene';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { View3dHandoverService } from '../../services/view-3d-handover.service';
import type { Home3dStageCameraState } from './home-3d-stage-camera';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { home3dFrameDistance } from './home-3d-frame';
import { home3dShell, home3dYardShell } from './home-3d-layout';
import { home3dYardDistance, Home3dViewComponent } from './home-3d-view.component';
import { fakeDialogService } from '../../../../../testing/fakes/dialog';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';

// Angular and scene construction are real; replace only the GPU boundary
// and the animation-loop start, as the headless scene specs do.
const renderer = {
    create: vi.fn(), start: vi.fn(), dispose: vi.fn(), resize: vi.fn(),
};

describe('Home3dViewComponent mount notification', () => {
    const room = signal<RoomLayout | undefined>({ id: 'main', w: 8, h: 6, placed: [] });
    /** The room the scene draws when it is not the editor's: a visitor's view of the host's. */
    const hostRoom = signal<RoomLayout | undefined>(undefined);
    const heldDef = signal<FurnitureDef | null>(null);
    const itemUnderCursor = signal<PlacedItem | undefined>(undefined);
    const cursor = signal({ x: 0, y: 0 });
    const previewAt = vi.fn();
    const sceneTap = vi.fn();
    const observe = vi.fn();
    const disconnect = vi.fn();
    const originalStep = vi.fn();
    const reported = vi.fn();
    const crashReports = { reportRejection: vi.fn((where: string) => (error: unknown) => reported(where, error)) };
    const translate = keyEchoTranslation();
    /** The piece toolbar's state, as the view reads it: which bar, and the anchor it publishes. */
    const toolbarMode = signal<PieceToolbarMode | null>(null);
    const toolbarAnchor = signal<PieceToolbarAnchor | null>(null);
    const setAnchor = vi.fn((anchor: PieceToolbarAnchor | null) => toolbarAnchor.set(anchor));
    /** Views up that draw the bar (`attachView`): Enter and A open it while one is. */
    let toolbarViews = 0;
    const attachView = vi.fn(() => {
        toolbarViews += 1;
        return () => {
            toolbarViews -= 1;
        };
    });
    const game = {
        canvas: document.createElement('canvas'),
        loop: { callback: originalStep },
        headlessStep: vi.fn(),
    };

    beforeEach(async () => {
        vi.resetAllMocks();
        vi.spyOn(Home3dScene.prototype as unknown as { createRenderer(): THREE.WebGLRenderer }, 'createRenderer')
            .mockImplementation(() => {
                renderer.create();
                return {
                    dispose: renderer.dispose,
                    forceContextLoss: () => undefined,
                    renderLists: { dispose: () => undefined },
                } as unknown as THREE.WebGLRenderer;
            });
        vi.spyOn(Home3dScene.prototype, 'start').mockImplementation(() => renderer.start());
        vi.spyOn(Home3dScene.prototype, 'resize').mockImplementation(() => renderer.resize());
        room.set({ id: 'main', w: 8, h: 6, placed: [] });
        hostRoom.set(undefined);
        heldDef.set(null);
        itemUnderCursor.set(undefined);
        cursor.set({ x: 0, y: 0 });
        toolbarMode.set(null);
        toolbarAnchor.set(null);
        setAnchor.mockImplementation((anchor: PieceToolbarAnchor | null) => toolbarAnchor.set(anchor));
        toolbarViews = 0;
        attachView.mockClear();
        translate.instant.mockReset();
        game.loop.callback = originalStep;
        game.canvas.style.visibility = 'visible';
        vi.stubGlobal('ResizeObserver', class {
            observe = observe;
            disconnect = disconnect;
        });
        await TestBed.configureTestingModule({
            imports: [Home3dViewComponent],
            providers: [
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => path, getBaseOverride: () => null } },
                { provide: CrashReportService, useValue: crashReports },
                { provide: DialogService, useValue: fakeDialogService({ drivesInput: vi.fn(() => true) }) },
                {
                    provide: HomeEditorStore,
                    useValue: {
                        room,
                        cursor,
                        heldDef,
                        heldFurnitureId: computed(() => heldDef()?.id ?? null),
                        fineSteps: signal(false),
                        itemUnderCursor,
                        plotMode: signal(false),
                        rot: signal(0),
                        validity: signal(null),
                        previewAt,
                    },
                },
                {
                    provide: Home3dOverlayService,
                    useValue: { sceneFacts: () => null, roomFrame: () => null, sceneRoom: computed(() => hostRoom() ?? room()), sceneLot: signal(null), sceneTap },
                },
                InputBindingsService,
                { provide: HomePieceToolbarService, useValue: { mode: toolbarMode, anchor: toolbarAnchor, setAnchor, attachView } },
                { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
                { provide: SheetLoaderService, useValue: { get: () => undefined } },
                { provide: TranslationService, useValue: translate },
                { provide: UiSettingsService, useValue: { reduceMotion: signal(false), scale: signal(1) } },
                { provide: TownLightingService, useValue: { now: () => new Date('2026-10-16T16:00:00Z'), profile: () => ({ alwaysDaytime: true }) } },
            ],
        }).compileComponents();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function view(walk = true) {
        const fixture = TestBed.createComponent(Home3dViewComponent);
        fixture.componentRef.setInput('walk', walk);
        const offerHint = vi.fn();
        fixture.componentInstance.ready.subscribe(offerHint);
        const lost = vi.fn();
        fixture.componentInstance.lostContext.subscribe(lost);
        return { fixture, offerHint, lost };
    }

    async function render(fixture: ReturnType<typeof view>['fixture']) {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    for (const walk of [false, true]) {
        it(`offers the hint once after renderer and input setup (${walk ? 'walk' : 'editor'})`, async () => {
            const { fixture, offerHint } = view(walk);
            expect(offerHint).not.toHaveBeenCalled();
            renderer.start.mockImplementation(() => expect(offerHint).not.toHaveBeenCalled());
            observe.mockImplementation(() => expect(offerHint).not.toHaveBeenCalled());
            fixture.componentInstance.ready.subscribe(() => {
                expect(renderer.start).toHaveBeenCalledOnce();
                expect(renderer.resize).toHaveBeenCalledOnce();
                const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
                expect(observe).toHaveBeenCalledWith(canvas);
                // A real listener must already answer at the moment ready fires.
                const wheel = new WheelEvent('wheel', { deltaY: 1, cancelable: true });
                canvas.dispatchEvent(wheel);
                expect(wheel.defaultPrevented).toBe(true);
                expect(canvas.tabIndex).toBe(walk ? -1 : 0);
                if (!walk) expect(document.activeElement).toBe(canvas);
                // Both modes: Phaser steps headless behind a hidden canvas,
                // never a second renderer drawing every frame.
                expect(game.canvas.style.visibility).toBe('hidden');
                expect(game.loop.callback).not.toBe(originalStep);
                game.loop.callback(16, 16);
                expect(game.headlessStep).toHaveBeenCalledWith(16, 16);
                expect(originalStep).not.toHaveBeenCalled();
            });
            await render(fixture);
            await render(fixture);
            room.set({ ...room()!, placed: [] });
            await render(fixture);
            expect(renderer.create).toHaveBeenCalledOnce();
            expect(offerHint).toHaveBeenCalledOnce();
            fixture.destroy();
            expect(game.canvas.style.visibility).toBe('visible');
            expect(game.loop.callback).toBe(originalStep);
        });

        it(`a throwing frame is reported and takes the lost-context way back (${walk ? 'walk' : 'editor'})`, async () => {
            const failure = new Error('frame threw');
            vi.mocked(Home3dScene.prototype.start).mockImplementation(function (this: Home3dScene) {
                (this as unknown as { options: { onFrameError(error: unknown): void } }).options.onFrameError(failure);
            });
            const { fixture, offerHint, lost } = view(walk);
            await render(fixture);
            expect(crashReports.reportRejection).toHaveBeenCalledExactlyOnceWith('home-3d/frame');
            expect(reported).toHaveBeenCalledExactlyOnceWith('home-3d/frame', failure);
            expect(renderer.dispose).toHaveBeenCalledOnce();
            expect(offerHint).not.toHaveBeenCalled();
            // Both modes tell the host, which falls back to 2D (owner 2026-11-19).
            expect(lost).toHaveBeenCalledOnce();
            expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
            expect(game.canvas.style.visibility).toBe('visible');
            expect(game.loop.callback).toBe(originalStep);
        });
    }

    it('an identical walk frame changes no signal: the chip keeps its identity and the position is not re-worded', async () => {
        const { fixture } = view(true);
        await render(fixture);
        const component = fixture.componentInstance as unknown as {
            updateWalkFrame(frame: Home3dRoomFrame | null): void;
            promptChip(): unknown;
            walkPosition(): string;
            scene: { cameraState(): { x: number; y: number; z: number } } | null;
        };
        component.scene!.cameraState = () => ({ x: 0, y: 4, z: 5 });
        const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
        Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 800 });
        Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 600 });
        const leader = { species: 'Pikachu', variant: {}, x: 32, y: 48, dir: 'down' as const, moving: false, running: false, sitting: false };
        const frame = (): Home3dRoomFrame => ({ roomId: 'main', leader: { ...leader }, residents: [], ghosts: [], prompt: { text: '[E] Bed', x: 48, y: 48 } });
        component.updateWalkFrame(frame());
        const chip = component.promptChip();
        const position = component.walkPosition();
        expect(chip).toMatchObject({ text: '[E] Bed' });
        const worded = translate.instant.mock.calls.length;
        for (let i = 0; i < 5; i++) component.updateWalkFrame(frame());
        expect(component.promptChip()).toBe(chip);
        expect(component.walkPosition()).toBe(position);
        expect(translate.instant.mock.calls.length).toBe(worded);
        // A step into the next cell is news, and so is a new prompt.
        component.updateWalkFrame({ ...frame(), leader: { ...leader, x: 32 + 16 * 2 } });
        expect(translate.instant.mock.calls.length).toBeGreaterThan(worded);
        component.updateWalkFrame({ ...frame(), prompt: { text: '[E] Chest', x: 48, y: 48 } });
        expect(component.promptChip()).toMatchObject({ text: '[E] Chest' });
    });

    it("walking, a draw with no room frame keeps the camera's black: a door out never shows the room again", async () => {
        const { fixture } = view(true);
        await render(fixture);
        const component = fixture.componentInstance as unknown as { updateWalkFrame(frame: Home3dRoomFrame | null): void };
        const shade = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.screen-shade')!;
        const leader = { species: 'Pikachu', variant: {}, x: 32, y: 48, dir: 'down' as const, moving: false, running: false, sitting: false };
        const clear: Home3dRoomFrame = { roomId: 'main', leader, residents: [], ghosts: [], prompt: null };
        component.updateWalkFrame({ ...clear, shade: { alpha: 1, color: 'rgb(0, 0, 0)' } });
        expect(shade.style.opacity).toBe('1');
        component.updateWalkFrame(null);
        expect(shade.style.opacity).toBe('1');
        component.updateWalkFrame(clear);
        expect(shade.style.opacity).toBe('0');
    });

    it('applies Settings → Video live: a new preset, Custom row or cap reaches the room while it is up', async () => {
        const graphics = TestBed.inject(GraphicsSettingsService);
        graphics.setMode('high');
        const setGraphics = vi.spyOn(Home3dScene.prototype, 'setGraphics');
        const setLimits = vi.spyOn(Home3dScene.prototype, 'setLimits');
        const { fixture } = view(true);
        await render(fixture);
        const scene = () => (fixture.componentInstance as unknown as { scene: Home3dScene | null }).scene!;
        // Opened at the store's row: High's desktop models and its shadow map.
        expect(scene().graphicsState()).toMatchObject({ quality: 'full', modelTier: 'desktop', shadowMapSize: graphicsPreset('high').shadowMapSize });
        setGraphics.mockClear();
        setLimits.mockClear();

        graphics.setMode('low');
        fixture.detectChanges();
        expect(setGraphics).toHaveBeenLastCalledWith(graphicsPreset('low'));
        expect(scene().graphicsState()).toMatchObject({ quality: 'light', modelTier: 'phone', shadowMapSize: 0 });

        graphics.setControl('shadowMapSize', 4096);
        fixture.detectChanges();
        expect(scene().graphicsState()).toMatchObject({ modelTier: 'phone', shadowMapSize: 4096 });

        graphics.setLimit('devicePixelRatioCap', 1);
        fixture.detectChanges();
        expect(setLimits).toHaveBeenLastCalledWith(expect.objectContaining({ devicePixelRatioCap: 1 }));
        expect(scene().graphicsState().devicePixelRatioCap).toBe(1);
        // The same scene throughout: nothing was rebuilt.
        expect(renderer.create).toHaveBeenCalledOnce();
        fixture.destroy();
    });

    it("tells Auto the context's GPU before the room draws: a software rasterizer opens at the software row", async () => {
        vi.mocked((Home3dScene.prototype as unknown as { createRenderer(): THREE.WebGLRenderer }).createRenderer).mockImplementation(() => ({
            dispose: renderer.dispose,
            forceContextLoss: () => undefined,
            renderLists: { dispose: () => undefined },
            getContext: () => ({
                getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
                getParameter: () => 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
            }),
        }) as unknown as THREE.WebGLRenderer);
        const graphics = TestBed.inject(GraphicsSettingsService);
        expect(graphics.mode()).toBe('auto');
        const { fixture } = view(true);
        await render(fixture);
        expect(graphics.preset()).toBe('software');
        expect(graphics.autoVerdict()).toEqual({ preset: 'software', probed: true });
        const scene = (fixture.componentInstance as unknown as { scene: Home3dScene | null }).scene!;
        expect(scene.currentGraphics).toEqual(graphicsPreset('software'));
        expect(scene.graphicsState()).toMatchObject({ quality: 'light', modelTier: 'phone', shadowMapSize: 0 });
        fixture.destroy();
    });

    it('walk mode draws the room the scene draws — a visitor\'s is the host\'s — and the editor draws its own', async () => {
        const table = getFurnitureDef('table')!;
        const mine: PlacedItem = { instanceId: 'mine-table', furnitureId: 'table', x: 0, y: 0, rot: 0, layer: table.layer };
        const theirs: PlacedItem = { instanceId: 'host-table', furnitureId: 'table', x: 1, y: 1, rot: 0, layer: table.layer };
        room.set({ id: 'main', w: 8, h: 6, placed: [mine] });
        hostRoom.set({ id: 'study', w: 5, h: 4, placed: [theirs] });
        translate.instant.mockImplementation(((key: string, params?: Record<string, unknown>) =>
            params?.['room'] ? `${String(params['room'])} ${String(params['w'])}x${String(params['h'])}` : key) as (key: string) => string);
        interface Probe { scene: { drawn(): { instanceIds: readonly string[] } } | null; description(): string }

        const walk = view(true);
        await render(walk.fixture);
        const walking = walk.fixture.componentInstance as unknown as Probe;
        expect(walking.scene!.drawn().instanceIds).toEqual(['host-table']);
        expect(walking.description()).toContain('story.home.room.study 5x4');
        // The host's door to another of their rooms: the view follows the scene.
        hostRoom.set({ id: 'main', w: 6, h: 6, placed: [] });
        walk.fixture.detectChanges();
        expect(walking.scene!.drawn().instanceIds).toEqual([]);
        expect(walking.description()).toContain('story.home.room.main 6x6');
        walk.fixture.destroy();

        const editor = view(false);
        await render(editor.fixture);
        const editing = editor.fixture.componentInstance as unknown as Probe;
        expect(editing.scene!.drawn().instanceIds).toEqual(['mine-table']);
        expect(editing.description()).toContain('story.home.room.main 8x6');
        editor.fixture.destroy();
    });

    it("walk mode hands what a tap landed on to the scene (doc 77 §6, W2; owner 2026-11-21); a pinch, a drag and the editor hand nothing", async () => {
        const pick = vi.spyOn(Home3dScene.prototype, 'pick').mockReturnValue({ x: 4.25, y: 2.5 });
        const pickPiece = vi.spyOn(Home3dScene.prototype, 'pickPiece').mockReturnValue({ cell: { x: 4, y: 2 }, instanceId: null });
        const { fixture } = view(true);
        await render(fixture);
        const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
        const pointer = (type: string, pointerId: number, pointerType: string, clientX: number, clientY = 10) => {
            const event = new MouseEvent(type, { clientX, clientY, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
            Object.defineProperty(event, 'pointerId', { value: pointerId });
            Object.defineProperty(event, 'pointerType', { value: pointerType });
            canvas.dispatchEvent(event);
        };
        // A click, and a one-finger tap.
        pointer('pointerdown', 1, 'mouse', 10);
        pointer('pointerup', 1, 'mouse', 10);
        expect(pick).toHaveBeenLastCalledWith(expect.anything(), 10, 10, 'free');
        expect(pickPiece).toHaveBeenLastCalledWith(expect.anything(), 10, 10);
        expect(sceneTap).toHaveBeenCalledExactlyOnceWith({ cell: { x: 4, y: 2 }, point: { x: 4.25, y: 2.5 }, piece: null });
        pick.mockReturnValueOnce(null);
        pickPiece.mockReturnValueOnce(null);
        pointer('pointerdown', 2, 'touch', 30);
        pointer('pointerup', 2, 'touch', 30);
        // Off the room: still a tap (it stands a sitter up), with no cell.
        expect(sceneTap).toHaveBeenLastCalledWith(null);
        expect(sceneTap).toHaveBeenCalledTimes(2);

        // A pinch is the camera's, from either finger; a drag is nothing.
        pointer('pointerdown', 3, 'touch', 100);
        pointer('pointerdown', 4, 'touch', 200);
        pointer('pointermove', 4, 'touch', 260);
        pointer('pointerup', 4, 'touch', 260);
        pointer('pointerup', 3, 'touch', 100);
        pointer('pointerdown', 5, 'touch', 100);
        pointer('pointermove', 5, 'touch', 100 + HOME_3D.input.tapSlopPx + 20);
        pointer('pointerup', 5, 'touch', 100 + HOME_3D.input.tapSlopPx + 20);
        expect(sceneTap).toHaveBeenCalledTimes(2);
        fixture.destroy();
        // The walk's stand-in picks go with it: the editor below picks as it always has.
        pick.mockRestore();
        pickPiece.mockRestore();

        // The editor's taps are the editor's.
        const editor = view(false);
        await render(editor.fixture);
        const editorCanvas = (editor.fixture.nativeElement as HTMLElement).querySelector('canvas')!;
        for (const type of ['pointerdown', 'pointerup']) {
            const event = new MouseEvent(type, { clientX: 10, clientY: 10, button: 0 });
            Object.defineProperty(event, 'pointerId', { value: 6 });
            Object.defineProperty(event, 'pointerType', { value: 'mouse' });
            editorCanvas.dispatchEvent(event);
        }
        expect(sceneTap).toHaveBeenCalledTimes(2);
        editor.fixture.destroy();
    });

    it('lights the pointed piece, else the piece under the cursor — never with a piece in hand, and never in walk mode', async () => {
        const rug: PlacedItem = { instanceId: 'rug-1', furnitureId: 'rug', x: 0, y: 0, rot: 0, layer: 'rug' };
        itemUnderCursor.set(rug);
        const setHighlight = vi.spyOn(Home3dScene.prototype, 'setHighlight');
        const pickPiece = vi.spyOn(Home3dScene.prototype, 'pickPiece').mockReturnValue({ cell: { x: 2, y: 3 }, instanceId: 'table-1' });
        const pick = vi.spyOn(Home3dScene.prototype, 'pick').mockReturnValue({ x: 5, y: 2 });
        const { fixture } = view(false);
        await render(fixture);
        const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
        const mouse = (type: string) => {
            const event = new MouseEvent(type, { clientX: 10, clientY: 10, buttons: 0 });
            Object.defineProperty(event, 'pointerId', { value: 1 });
            Object.defineProperty(event, 'pointerType', { value: 'mouse' });
            canvas.dispatchEvent(event);
            fixture.detectChanges();
        };
        expect(setHighlight).toHaveBeenLastCalledWith('rug-1');
        mouse('pointermove');
        expect(pickPiece).toHaveBeenCalled();
        expect(setHighlight).toHaveBeenLastCalledWith('table-1');
        // A hover moves no cursor: the store heard nothing.
        expect(previewAt).not.toHaveBeenCalled();
        mouse('pointerleave');
        expect(setHighlight).toHaveBeenLastCalledWith('rug-1');
        mouse('pointermove');
        expect(setHighlight).toHaveBeenLastCalledWith('table-1');
        // Any change to the room forgets what the pointer was over.
        room.set({ ...room()!, placed: [] });
        fixture.detectChanges();
        expect(setHighlight).toHaveBeenLastCalledWith('rug-1');

        // A piece in hand: nothing lit, and a hover previews the floor cell.
        heldDef.set(getFurnitureDef('table')!);
        fixture.detectChanges();
        expect(setHighlight).toHaveBeenLastCalledWith(null);
        pickPiece.mockClear();
        mouse('pointermove');
        expect(pickPiece).not.toHaveBeenCalled();
        expect(pick).toHaveBeenCalled();
        expect(previewAt).toHaveBeenCalledWith({ x: 5, y: 2 });
        expect(setHighlight).toHaveBeenLastCalledWith(null);
        fixture.destroy();

        heldDef.set(null);
        setHighlight.mockClear();
        const walk = view(true);
        await render(walk.fixture);
        expect(setHighlight).toHaveBeenCalled();
        expect(setHighlight).not.toHaveBeenCalledWith('rug-1');
        walk.fixture.destroy();
    });

    it('empty-handed, snaps the cursor to the piece under it and names it over its top; never in walk mode', async () => {
        const table: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' };
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [table] };
        room.set(layout);
        cursor.set({ x: 3, y: 3 });
        itemUnderCursor.set(table);
        const setCursor = vi.spyOn(Home3dScene.prototype, 'setCursor');
        const toCanvas = vi.spyOn(Home3dScene.prototype, 'toCanvas').mockReturnValue({ x: 120.4, y: 80.6 });
        const { fixture } = view(false);
        await render(fixture);
        const el = fixture.nativeElement as HTMLElement;
        const component = fixture.componentInstance as unknown as { updateNameChip(): void };
        // The table's whole 2 x 2 footprint, from its anchor, not the cursor's cell.
        expect(setCursor.mock.lastCall![0]).toEqual({
            rect: home3dCursorRect(layout, table, 2, 2),
            cells: { x: 2, y: 2, w: 2, h: 2 },
            target: 'table-1',
            valid: true,
            ghost: null,
        });
        component.updateNameChip();
        fixture.detectChanges();
        expect(toCanvas.mock.lastCall![0]).toEqual(home3dPieceTop(home3dPiece(layout, table)!));
        const chip = el.querySelector<HTMLElement>('.name-chip')!;
        expect(chip.textContent?.trim()).toBe(getFurnitureDef('table')!.nameKey);
        expect(chip.getAttribute('aria-hidden')).toBe('true');
        expect([chip.style.left, chip.style.top]).toEqual(['120px', '81px']);
        // A still frame words nothing again.
        const worded = translate.instant.mock.calls.length;
        component.updateNameChip();
        expect(translate.instant.mock.calls.length).toBe(worded);
        // Behind the lens: no chip.
        toCanvas.mockReturnValueOnce(null);
        component.updateNameChip();
        fixture.detectChanges();
        expect(el.querySelector('.name-chip')).toBeNull();

        // A piece in hand: its own footprint at the cursor, no piece named.
        heldDef.set(getFurnitureDef('table')!);
        fixture.detectChanges();
        component.updateNameChip();
        fixture.detectChanges();
        expect(setCursor.mock.lastCall![0]).toMatchObject({ cells: { x: 3, y: 3, w: 2, h: 2 } });
        expect(setCursor.mock.lastCall![0]?.target).toBeUndefined();
        expect(el.querySelector('.name-chip')).toBeNull();
        fixture.destroy();

        // Walk mode: no cursor, so nothing goes see-through, and no name chip.
        heldDef.set(null);
        const walk = view(true);
        await render(walk.fixture);
        expect(setCursor).toHaveBeenLastCalledWith(null);
        (walk.fixture.componentInstance as unknown as { updateNameChip(): void }).updateNameChip();
        walk.fixture.detectChanges();
        expect((walk.fixture.nativeElement as HTMLElement).querySelector('.name-chip')).toBeNull();
        walk.fixture.destroy();
    });

    it('publishes the piece toolbar\'s anchor, the piece\'s projected box in client px, hides the name chip under it, and takes it down as it goes (#4474)', async () => {
        const table: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' };
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [table] };
        room.set(layout);
        cursor.set({ x: 2, y: 2 });
        itemUnderCursor.set(table);
        // A stand-in lens: x right, y up the screen, z down it a little.
        const project = (point: { x: number; y: number; z: number }) => ({ x: 120.4 + point.x * 10, y: 80.6 - point.y * 10 + point.z * 2 });
        const toCanvas = vi.spyOn(Home3dScene.prototype, 'toCanvas').mockImplementation(point => project(point as { x: number; y: number; z: number }));
        const { fixture } = view(false);
        await render(fixture);
        const el = fixture.nativeElement as HTMLElement;
        const canvas = el.querySelector('canvas')!;
        Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 400 });
        Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 300 });
        // Drawn at twice its layout size, 10 px in and 20 down.
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20, width: 800, height: 600 } as DOMRect);
        const component = fixture.componentInstance as unknown as { updateNameChip(): void; updateToolbarAnchor(): void };
        const frame = () => {
            component.updateNameChip();
            component.updateToolbarAnchor();
            fixture.detectChanges();
        };
        /** The box the bar should stand on: every corner through the lens, then canvas to client px. */
        const expected = (item: PlacedItem) => {
            const corners = home3dPieceCorners(home3dPiece(layout, item)!);
            const xs = corners.map(c => project(c).x);
            const ys = corners.map(c => project(c).y);
            return {
                left: 10 + Math.round(Math.min(...xs) * 2),
                top: 20 + Math.round(Math.min(...ys) * 2),
                right: 10 + Math.round(Math.max(...xs) * 2),
                bottom: 20 + Math.round(Math.max(...ys) * 2),
            };
        };

        // No bar: nothing published, and the name chip names the piece.
        frame();
        expect(toolbarAnchor()).toBeNull();
        expect(el.querySelector('.name-chip')).not.toBeNull();

        // The menu opens: the bar stands on the piece's whole box, in client px.
        toolbarMode.set('selected');
        toCanvas.mockClear();
        frame();
        const corners = home3dPieceCorners(home3dPiece(layout, table)!);
        for (const corner of corners) expect(toCanvas).toHaveBeenCalledWith(corner, 400, 300);
        const box = expected(table);
        expect(toolbarAnchor()).toEqual(box);
        expect(box.right - box.left).toBeGreaterThan(0);
        expect(box.bottom - box.top).toBeGreaterThan(0);
        expect(el.querySelector('.name-chip')).toBeNull();
        // A still frame publishes the same box (the service drops a repeat).
        setAnchor.mockClear();
        frame();
        expect(setAnchor).toHaveBeenCalledWith(box);
        // Its model drawn: the bar stands on what is drawn (the model's own top), not the picture's corners.
        const drawn = vi.spyOn(Home3dScene.prototype, 'pieceScreenBox').mockReturnValue({ left: 30.2, top: 40.4, right: 60, bottom: 90 });
        frame();
        expect(drawn).toHaveBeenLastCalledWith('table-1', 400, 300);
        expect(toolbarAnchor()).toEqual({ left: 10 + 60, top: 20 + 81, right: 10 + 120, bottom: 20 + 180 });
        drawn.mockClear();

        // Carrying: over the ghost at the cursor.
        heldDef.set(getFurnitureDef('table')!);
        toolbarMode.set('carrying');
        cursor.set({ x: 4, y: 3 });
        frame();
        const ghost: PlacedItem = { instanceId: 'home-3d-ghost', furnitureId: 'table', x: 4, y: 3, rot: 0, layer: 'object' };
        // The ghost is no placed piece: its corners, whatever a piece draws.
        expect(drawn).not.toHaveBeenCalled();
        expect(toolbarAnchor()).toEqual(expected(ghost));
        drawn.mockRestore();

        // Behind the lens, or the bar gone: no anchor.
        toCanvas.mockReturnValue(null);
        frame();
        expect(toolbarAnchor()).toBeNull();
        toCanvas.mockImplementation(point => project(point as { x: number; y: number; z: number }));
        frame();
        expect(toolbarAnchor()).not.toBeNull();
        toolbarMode.set(null);
        frame();
        expect(toolbarAnchor()).toBeNull();

        toolbarMode.set('carrying');
        frame();
        expect(toolbarAnchor()).not.toBeNull();
        // While it is up the view says it draws a bar, so Enter and A open
        // one (#4474); as it goes it says so too.
        expect(toolbarViews).toBe(1);
        fixture.destroy();
        expect(toolbarAnchor()).toBeNull();
        expect(toolbarViews).toBe(0);
    });

    it('never publishes a toolbar anchor in walk mode', async () => {
        toolbarMode.set('selected');
        itemUnderCursor.set({ instanceId: 'table-1', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' });
        vi.spyOn(Home3dScene.prototype, 'toCanvas').mockReturnValue({ x: 10, y: 10 });
        const { fixture } = view(true);
        await render(fixture);
        (fixture.componentInstance as unknown as { updateToolbarAnchor(): void }).updateToolbarAnchor();
        expect(toolbarAnchor()).toBeNull();
        fixture.destroy();
    });

    it('does not offer a hint when the renderer fails to mount', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        renderer.create.mockImplementation(() => { throw new Error('No WebGL context'); });
        const { fixture, offerHint, lost } = view();
        await render(fixture);
        expect(offerHint).not.toHaveBeenCalled();
        expect(renderer.start).not.toHaveBeenCalled();
        expect(observe).not.toHaveBeenCalled();
        expect(lost).toHaveBeenCalledOnce();
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
        expect(game.canvas.style.visibility).toBe('visible');
        expect(game.loop.callback).toBe(originalStep);
    });

    it('does not offer a hint without a room, and tells the host it cannot draw (its way back to 2D)', async () => {
        room.set(undefined);
        const { fixture, offerHint, lost } = view();
        await render(fixture);
        expect(renderer.create).not.toHaveBeenCalled();
        expect(offerHint).not.toHaveBeenCalled();
        expect(lost).toHaveBeenCalledOnce();
        expect(game.loop.callback).toBe(originalStep);
    });

    it('does not mount or offer a hint for a destroyed pending view', async () => {
        const { fixture, offerHint } = view();
        fixture.destroy();
        await TestBed.inject(ApplicationRef).whenStable();
        TestBed.tick();
        expect(renderer.create).not.toHaveBeenCalled();
        expect(offerHint).not.toHaveBeenCalled();
    });

    it('an asynchronous replacement offers only the current view\'s hint', async () => {
        const stale = view();
        const current = await Promise.resolve().then(() => {
            stale.fixture.destroy();
            return view();
        });
        await render(current.fixture);
        expect(stale.offerHint).not.toHaveBeenCalled();
        expect(current.offerHint).toHaveBeenCalledOnce();
        expect(renderer.create).toHaveBeenCalledOnce();
    });

    it('context loss during start never offers a ready hint', async () => {
        const { fixture, offerHint, lost } = view();
        renderer.start.mockImplementation(() => {
            const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
            canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        });
        await render(fixture);
        expect(offerHint).not.toHaveBeenCalled();
        expect(lost).toHaveBeenCalledOnce();
        expect(game.loop.callback).toBe(originalStep);
        expect(game.canvas.style.visibility).toBe('visible');
    });

    it('disposal removes input, disconnects sizing and restores Phaser without another hint', async () => {
        const { fixture, offerHint } = view();
        await render(fixture);
        const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
        const keyDown = vi.spyOn(fixture.componentInstance.controls, 'keyDown');
        fixture.destroy();
        expect(renderer.dispose).toHaveBeenCalledOnce();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(game.canvas.style.visibility).toBe('visible');
        expect(game.loop.callback).toBe(originalStep);
        const wheel = new WheelEvent('wheel', { cancelable: true });
        canvas.dispatchEvent(wheel);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
        expect(wheel.defaultPrevented).toBe(false);
        expect(keyDown).not.toHaveBeenCalled();
        expect(offerHint).toHaveBeenCalledOnce();
    });
    it.each([true, false])('holds ready until required scene art resolves %s', async success => {
        let resolve!: (success: boolean) => void;
        const pending = new Promise<boolean>(done => { resolve = done; });
        vi.spyOn(Home3dScene.prototype, 'whenReady').mockReturnValue(pending);
        const { fixture, offerHint, lost } = view();
        await render(fixture);
        expect(offerHint).not.toHaveBeenCalled();
        resolve(success); await render(fixture);
        expect(offerHint).toHaveBeenCalledTimes(success ? 1 : 0);
        expect(lost).toHaveBeenCalledTimes(success ? 0 : 1);
        if (!success) expect(game.canvas.style.visibility).toBe('visible');
        fixture.destroy();
    });
    it('retired pending scene cannot emit ready for another visit', async () => {
        let resolve!: (success: boolean) => void;
        vi.spyOn(Home3dScene.prototype, 'whenReady').mockReturnValue(new Promise(done => { resolve = done; }));
        const { fixture, offerHint } = view();
        await render(fixture); fixture.destroy(); resolve(true);
        await Promise.resolve(); expect(offerHint).not.toHaveBeenCalled();
    });

    it('required art failure leaves the editor 3D host and restores 2D automatically', async () => {
        vi.spyOn(Home3dScene.prototype, 'whenReady').mockResolvedValue(false);
        const { fixture, offerHint } = view(false), leave = vi.fn();
        fixture.componentInstance.leave.subscribe(leave);
        await render(fixture);
        expect(offerHint).not.toHaveBeenCalled(); expect(leave).toHaveBeenCalledOnce();
        expect(game.canvas.style.visibility).toBe('visible'); fixture.destroy();
    });

    it("a Decorate swap's first frame is the pose and follow the last view drew; from 2D it is the view's own (owner 2026-12-19)", async () => {
        // The swap's hold, as `View3dHandoverService` raises it around the two views.
        const holding = signal(false);
        TestBed.overrideProvider(View3dHandoverService, { useValue: { holding, addHost: () => undefined, registerView: () => () => undefined } });
        room.set({ id: 'main', w: 30, h: 6, placed: [] });
        interface CameraView {
            camera: { readonly state: Home3dStageCameraState; zoom(delta: number): void };
            cameraFrame(dt: number, frame: Home3dRoomFrame | null): { az: number; polar: number; dist: number };
        }
        const leader = { species: 'Pikachu', variant: {}, x: 440, y: 48, dir: 'down' as const, moving: false, running: false, sitting: false };
        const walkFrame: Home3dRoomFrame = { roomId: 'main', leader, residents: [], ghosts: [], prompt: null };

        // Walk mode, some way into a visit: zoomed in, the camera following
        // the leader towards the right wall.
        const walking = view(true);
        await render(walking.fixture);
        const before = walking.fixture.componentInstance as unknown as CameraView;
        before.camera.zoom(-1.5);
        for (let i = 0; i < 90; i++) before.cameraFrame(1 / 60, walkFrame);
        const last = before.camera.state;
        expect(last.followX).toBeGreaterThan(1);
        expect(last.pose.polar).toBe(HOME_3D_STAGE.pitch);
        expect(last.pose.dist).toBeLessThan(HOME_3D_STAGE.startDistance);

        // Decorate: the hold goes up, walk mode goes, the docked editor's view mounts.
        holding.set(true);
        walking.fixture.destroy();
        const editing = view(false);
        await render(editing.fixture);
        const after = editing.fixture.componentInstance as unknown as CameraView;
        const first = { ...after.cameraFrame(0.1, null) };
        expect(first).toEqual(last.pose);
        expect(after.camera.state.followX).toBe(last.followX);
        // Then it eases on to its own framing from there.
        const next = after.cameraFrame(1 / 60, null);
        expect(next.dist).toBeGreaterThan(last.pose.dist);
        expect(next.polar).toBe(HOME_3D_STAGE.pitch);

        // Done: back to walk mode the same way, with no swing from overhead.
        const edited = after.camera.state;
        editing.fixture.destroy();
        const back = view(true);
        await render(back.fixture);
        const walkingAgain = back.fixture.componentInstance as unknown as CameraView;
        expect({ ...walkingAgain.cameraFrame(0.1, walkFrame) }).toEqual(edited.pose);
        expect(walkingAgain.camera.state.followX).toBe(edited.followX);
        back.fixture.destroy();

        // From 2D (no hold) a view is never handed an old swap's camera: it
        // stands on its own fit, at the room's center until its leader is read.
        holding.set(false);
        const fresh = view(false);
        await render(fresh.fixture);
        const opened = fresh.fixture.componentInstance as unknown as CameraView;
        expect({ ...opened.cameraFrame(0.1, null) }).toEqual({ az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance });
        fresh.fixture.destroy();
    });

});


describe('native yard framing (a slot view)', () => {
    // Actual tier-one native house size and unchanged yard/door coordinates.
    const room = { id: 'yard', w: 5, h: 5, placed: [] };
    const shell = home3dShell(room);
    const yard = home3dYardShell(room, null, { w: 112, h: 112, door: { x: 40, y: 40 } });
    for (const aspect of [390 / 310, 626 / 260, 1060 / 760]) {
        it(`keeps native facade corners inside the stage view at available aspect ${aspect}`, () => {
            const before = JSON.stringify({ shell, yard });
            const distance = home3dYardDistance(shell, yard, aspect);
            const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
            const house = yard.house!;
            placeOrbitCamera(camera, new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z), { az: 0, polar: HOME_3D_STAGE.pitch, dist: distance });
            for (const x of [house.x - house.w / 2, house.x + house.w / 2]) for (const y of [0, house.h]) {
                const point = new THREE.Vector3(x, y, house.z).project(camera);
                expect(Math.abs(point.x)).toBeLessThanOrEqual(1 - HOME_3D.frameMargin + 1e-8);
                expect(Math.abs(point.y)).toBeLessThanOrEqual(1 - HOME_3D.frameMargin + 1e-8);
                expect(point.z).toBeGreaterThan(-1); expect(point.z).toBeLessThan(1);
            }
            expect(JSON.stringify({ shell, yard })).toBe(before);
            expect(distance).toBeLessThan(HOME_3D_STAGE.maxDistance);
        });
    }
    it('includes the roof omitted by fitting the zero-height outdoor room alone', () => {
        const aspect = 1.2;
        const old = home3dFrameDistance(shell, { aspect, pitches: [HOME_3D_STAGE.pitch], fitWidth: true });
        const current = home3dYardDistance(shell, yard, aspect);
        expect(current).toBeGreaterThan(old);
        const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
        placeOrbitCamera(camera, new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z), { az: 0, polar: HOME_3D_STAGE.pitch, dist: old });
        expect(new THREE.Vector3(yard.house!.x, yard.house!.h, yard.house!.z).project(camera).y).toBeGreaterThan(1);
    });
});
