import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AssetService } from '../../core/services/asset.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { FurnitureTransferRecovery } from '../../core/services/home/furniture-transfer.recovery';
import { Home3dOverlayService } from '../../core/services/home/home-3d-overlay.service';
import { HomeEditorStore } from '../../core/services/home/home-editor.store';
import { HOME_RENDERER_STORAGE_KEY } from '../../core/services/home/home-renderer-preference.service';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../core/services/input/input-device.service';
import { SaveService } from '../../core/services/save/save.service';
import { SyncService } from '../../core/services/sync/sync.service';
import { HOME_3D_STAGE } from '../../shared/config/home-3d-stage.config';
import {
    DEFAULT_INPUT_BINDINGS,
    HOME_3D_CAMERA_ACTIONS,
    INPUT_ACTIONS,
    findBindingConflict,
} from '../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from '../../shared/components/overlays/home-3d/home-3d-overlay.component';
import type { Cell } from '../../shared/lib/home/placement';
import { skipDeferredMetadata } from '../../../testing/deferred-metadata';
import { FakeEditorPad, FakeHomeSave } from '../../../testing/home-editor-fakes';
import { keyEchoTranslation } from '../../../testing/fakes/translation';
import {
    Home3dControls,
    bindHome3dInput,
    home3dCameraKeyGate,
    home3dCameraRoutes,
    home3dCameraTarget,
    home3dHover,
    home3dTap,
    home3dTriggersFree,
    type Home3dPointerPick,
} from './home-3d-input';
import { Home3dStageCamera } from './home-3d-stage-camera';

/**
 * The 3D view's input matrix (ticket #1583, step 3): every keyboard, pad,
 * touch and mouse route, against the editor docked in the real full view,
 * the real `DialogService` and the real `HomeEditorStore` — so "a key does
 * not collide with the editor's" is an assertion about the screen a player
 * drives, not about a table.
 *
 * What is wired here is what the view wires: `Home3dControls` on a canvas
 * inside the surface, the camera gate (`home3dCameraKeyGate`), a real
 * `Home3dStageCamera` on the editor's stops (`home3dCameraTarget`, as the
 * view builds it), and the pointer routes (`home3dTap`, `home3dHover`). The
 * stand-ins are the pick — a client point (x, y) here is cell (x / 10,
 * y / 10), and a piece's picture is wherever `pictures` says one is drawn;
 * the raycaster has its own spec (`home-3d-pick.spec.ts`) — and a slide's
 * scale, `WORLD_PER_PX`.
 *
 * The camera is the stage (owner, 2026-10-12): nothing orbits. A look or a
 * pad flick is ONE stop per press however long it is held, and a drag
 * slides the stage along x.
 */

/** A slide's stand-in scale: world units per CSS px. */
const WORLD_PER_PX = 0.01;
const [LOOK_RIGHT, STRAIGHT, LOOK_LEFT] = HOME_3D_STAGE.editor.yawStops;

/** The stand-in pick: 10 client px a cell. */
const cellAt = (x: number, y: number): Cell => ({ x: Math.floor(x / 10), y: Math.floor(y / 10) });
const at = (cell: Cell) => ({ x: cell.x * 10 + 5, y: cell.y * 10 + 5 });

/** A pad state for the camera's own poll: sticks and analog triggers. */
function padState(opts: { left?: [number, number]; right?: [number, number]; lt?: number } = {}): Gamepad {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    if (opts.lt) buttons[LibGamepadButton.LT] = { pressed: true, touched: true, value: opts.lt };
    const [lx, ly] = opts.left ?? [0, 0];
    const [rx, ry] = opts.right ?? [0, 0];
    return { axes: [lx, ly, rx, ry], buttons } as unknown as Gamepad;
}

function pointer(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointerleave', init: { id?: number; type?: string; button?: number; buttons?: number; x: number; y: number }): Event {
    // jsdom has no PointerEvent; a MouseEvent carrying the fields the controls read is one.
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x, clientY: init.y, button: init.button ?? 0, buttons: init.buttons ?? 0 });
    Object.defineProperty(event, 'pointerId', { value: init.id ?? 1 });
    Object.defineProperty(event, 'pointerType', { value: init.type ?? 'mouse' });
    return event;
}

describe('The home in 3D — input matrix (keyboard, pad, touch, mouse)', () => {
    let restoreDeferredMetadata: () => void;
    beforeAll(() => (restoreDeferredMetadata = skipDeferredMetadata(Home3dOverlayComponent)));
    afterAll(() => restoreDeferredMetadata());

    let unbind = (): void => undefined;
    let canvas: HTMLCanvasElement | null = null;

    afterEach(() => {
        unbind();
        canvas?.remove();
        TestBed.resetTestingModule();
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
        localStorage.removeItem('pmd:input-bindings');
    });

    async function setup(opts: { remap?: (bindings: InputBindingsService) => void } = {}) {
        const save = new FakeHomeSave();
        save.storage.push({ itemId: 'table', qty: 2, lockedQty: 0 }, { itemId: 'chair_wood', qty: 1, lockedQty: 0 });
        const pad = new FakeEditorPad();
        await TestBed.configureTestingModule({
            imports: [Home3dOverlayComponent],
            deferBlockBehavior: DeferBlockBehavior.Manual,
            providers: [
                HomeEditorStore,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
                { provide: LibGamepadService, useValue: pad },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: keyEchoTranslation() },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            ],
        }).compileComponents();
        const bindings = TestBed.inject(InputBindingsService);
        opts.remap?.(bindings);
        const store = TestBed.inject(HomeEditorStore);
        const dialogs = TestBed.inject(DialogService);
        const home3d = TestBed.inject(Home3dOverlayService);
        await store.openEditor();
        void home3d.show3d();
        const fixture = TestBed.createComponent(Home3dOverlayComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.full-view')!;

        // The view's own wiring, on a canvas inside the surface.
        canvas = document.createElement('canvas');
        canvas.tabIndex = 0;
        root.querySelector('.room')!.appendChild(canvas);
        const camera = new Home3dStageCamera({ reducedMotion: true, mode: 'editor' });
        /** Client cell "x,y" → the instance whose picture is drawn there (a tall card's top over the cells behind it). */
        const pictures = new Map<string, string>();
        /** The view-local pointed piece, as the view keeps it. */
        let pointed: string | null = null;
        const pickAt = (x: number, y: number): Home3dPointerPick => aim => {
            const cell = cellAt(x, y);
            const id = aim === 'piece' ? pictures.get(`${cell.x},${cell.y}`) : undefined;
            const placed = id ? store.room()?.placed.find(item => item.instanceId === id) : undefined;
            return placed ? { cell: { x: placed.x, y: placed.y }, instanceId: placed.instanceId } : { cell, instanceId: null };
        };
        const controls = new Home3dControls(
            home3dCameraTarget(camera, () => WORLD_PER_PX),
            {
                hover: (x, y) => home3dHover(store, pickAt(x, y), id => { pointed = id; }),
                tap: (x, y) => home3dTap(store, pickAt(x, y), error => { throw error; }),
                leave: () => { pointed = null; },
            },
            home3dCameraRoutes(bindings),
        );
        const surface = canvas;
        unbind = bindHome3dInput(canvas, controls, home3dCameraKeyGate(bindings, () => dialogs.drivesInput(surface)));
        canvas.focus();

        /**
         * Where the camera stands, and the stage along x (a slide moves it).
         * The GOAL: under reduced motion the pose snaps to it, and reading it
         * steps nothing — a step with no pad would re-arm the stick's flick.
         */
        const pose = () => ({ ...camera.goal, x: camera.followX });
        const start = pose();
        return {
            fixture,
            store,
            home3d,
            pad,
            camera,
            controls,
            root,
            canvas,
            pose,
            start,
            /** One frame of the view's camera loop, with a pad state. */
            frame(dt: number, state: Gamepad | null = null) {
                controls.step(dt, state, home3dTriggersFree(document.activeElement));
                camera.step(dt, state);
            },
            /** A key going down, again and again, as an auto-repeat sends it. */
            repeat(key: string, times: number) {
                const target = document.activeElement ?? document.body;
                for (let i = 0; i < times; i++) target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat: true, bubbles: true, cancelable: true }));
            },
            press(key: string, init: KeyboardEventInit = {}) {
                const target = (document.activeElement as HTMLElement | null) ?? document.body;
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
                target.dispatchEvent(event);
                target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
                fixture.detectChanges();
                return event;
            },
            hold(key: string) {
                (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            },
            /** Take the first palette row into hand, by keys — the editor's own route. */
            take() {
                this.press('ArrowDown');
                this.press('Enter');
                fixture.detectChanges();
            },
            pane: () => root.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
            bindings,
            pictures,
            pointed: () => pointed,
            /**
             * Put the first palette row (a table) down at `cell` by keys, and
             * empty the hands; its picture also covers the cell BEHIND it, as
             * a tall card's top does. Returns its instance id.
             */
            async furnish(cell: Cell): Promise<string> {
                this.take();
                store.setCursor(cell);
                this.press('Enter');
                await expect.poll(() => store.room()!.placed.length).toBe(1);
                if (store.heldFurnitureId()) store.cancelHeld();
                fixture.detectChanges();
                const id = store.room()!.placed[0].instanceId;
                pictures.set(`${cell.x},${cell.y}`, id);
                pictures.set(`${cell.x},${cell.y - 1}`, id);
                return id;
            },
        };
    }

    describe('keyboard', () => {
        it('arrows and W/A/S/D move the cursor, and only the cursor', async () => {
            const ui = await setup();
            ui.take();
            const from = ui.store.cursor();
            ui.press('ArrowRight');
            expect(ui.store.cursor()).toEqual({ x: from.x + 1, y: from.y });
            ui.press('d');
            expect(ui.store.cursor()).toEqual({ x: from.x + 2, y: from.y });
            ui.press('s');
            expect(ui.store.cursor()).toEqual({ x: from.x + 2, y: from.y + 1 });
            ui.press('a');
            ui.press('w');
            expect(ui.store.cursor()).toEqual({ x: from.x + 1, y: from.y });
            ui.frame(1);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('Enter places the piece in hand at the cursor', async () => {
            const ui = await setup();
            ui.take();
            ui.press('ArrowRight');
            const cell = ui.store.cursor();
            ui.press('Enter');
            await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
            expect(ui.store.room()!.placed[0]).toMatchObject({ furnitureId: 'table', ...cell });
        });

        it('Z and X step one look stop per press and never orbit; minus and equals zoom; C recentres', async () => {
            const ui = await setup();
            expect(ui.start.az).toBe(STRAIGHT);
            ui.press('z');
            ui.frame(1);
            expect(ui.pose().az).toBe(LOOK_LEFT);
            ui.hold('x');
            ui.frame(1);
            expect(ui.pose().az).toBe(STRAIGHT);
            // Held: the auto-repeat steps nothing, and a second of frames turns nothing.
            ui.repeat('x', 5);
            ui.frame(1);
            expect(ui.pose().az).toBe(STRAIGHT);
            ui.press('x');
            expect(ui.pose().az).toBe(LOOK_RIGHT);
            // The ends clamp: a fourth stop does not exist.
            ui.press('x');
            expect(ui.pose().az).toBe(LOOK_RIGHT);
            ui.hold('=');
            ui.frame(0.2);
            expect(ui.pose().dist).toBeLessThan(ui.start.dist);
            ui.press('=');
            ui.press('c');
            ui.frame(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('a held zoom key lets go on a Shift-modified keyup: the release is the physical key, not the character', async () => {
            const ui = await setup();
            const target = document.activeElement ?? document.body;
            target.dispatchEvent(new KeyboardEvent('keydown', { key: '=', code: 'Equal', bubbles: true, cancelable: true }));
            ui.frame(0.05);
            const zoomed = ui.pose().dist;
            expect(zoomed).toBeLessThan(ui.start.dist);
            // Shift (sprint) goes down mid-hold, so the release reports '+'.
            target.dispatchEvent(new KeyboardEvent('keyup', { key: '+', code: 'Equal', shiftKey: true, bubbles: true }));
            ui.frame(0.05);
            expect(ui.pose().dist).toBe(zoomed);
        });

        it('Q/E stay the editor\'s pane tabs and R stays its rotate: the camera never takes an editor key', async () => {
            const ui = await setup();
            const pane = ui.pane();
            ui.press('e');
            expect(ui.pane()).not.toBe(pane);
            ui.press('q');
            expect(ui.pane()).toBe(pane);
            ui.take();
            ui.press('r');
            expect(ui.store.rot()).not.toBe(0);
            ui.frame(1);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('a remap wins over the camera table: Z bound to rotate rotates the piece and does not look', async () => {
            const ui = await setup({ remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['z'] }) });
            ui.take();
            ui.hold('z');
            ui.frame(0.5);
            expect(ui.store.rot()).not.toBe(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('the camera keys are remappable actions: K bound to look left looks, and Z no longer does', async () => {
            const ui = await setup({ remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_CAMERA_LEFT, { keys: ['k'] }) });
            ui.hold('z');
            ui.frame(0.3);
            expect(ui.pose()).toEqual(ui.start);
            ui.press('z');
            ui.hold('k');
            ui.frame(0.3);
            expect(ui.pose().az).toBe(LOOK_LEFT);
            ui.press('k');
            ui.press('c');
            ui.frame(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('a remap that would make one key do two things is refused, both ways', () => {
            const map = DEFAULT_INPUT_BINDINGS;
            // The brief's keys: Q/E are the pane tabs and R turns the piece.
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_LEFT, { key: 'q' })?.action).toBe(INPUT_ACTIONS.DIALOG_TAB_PREV);
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RIGHT, { key: 'e' })?.action).toBe(INPUT_ACTIONS.DIALOG_TAB_NEXT);
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { key: 'r' })?.action).toBe(INPUT_ACTIONS.HOME_ROTATE);
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_ROTATE, { key: 'z' })?.action).toBe(INPUT_ACTIONS.HOME_CAMERA_LEFT);
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { button: LibGamepadButton.L3 })?.action).toBe(
                INPUT_ACTIONS.HOME_VIEW_3D,
            );
            // The shipped defaults have no such overlap (the triggers' paging is a deliberate one).
            for (const action of HOME_3D_CAMERA_ACTIONS) {
                for (const key of map[action].keys) expect(findBindingConflict(map, action, { key }), `${action} ${key}`).toBeNull();
                for (const button of map[action].buttons) expect(findBindingConflict(map, action, { button }), `${action} pad ${button}`).toBeNull();
            }
        });

        it('Escape goes back to 2D with the editor still open and the piece still in hand', async () => {
            const ui = await setup();
            ui.take();
            ui.press('Escape');
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.store.open()).toBe(true);
            expect(ui.store.heldFurnitureId()).toBe('table');
        });
    });

    describe('pad', () => {
        it('the d-pad moves the cursor exactly one cell, and focus stays put (no second walk)', async () => {
            const ui = await setup();
            ui.take();
            const focused = document.activeElement;
            const from = ui.store.cursor();
            ui.pad.press(LibGamepadButton.DPAD_RIGHT);
            ui.fixture.detectChanges();
            expect(ui.store.cursor()).toEqual({ x: from.x + 1, y: from.y });
            expect(document.activeElement).toBe(focused);
        });

        it('A takes a row and then places; X rotates', async () => {
            const ui = await setup();
            ui.pad.press(LibGamepadButton.DPAD_DOWN);
            ui.fixture.detectChanges();
            ui.pad.press(LibGamepadButton.A);
            ui.fixture.detectChanges();
            expect(ui.store.heldFurnitureId()).toBe('table');
            ui.pad.press(LibGamepadButton.X);
            expect(ui.store.rot()).not.toBe(0);
            ui.pad.press(LibGamepadButton.DPAD_DOWN);
            ui.pad.press(LibGamepadButton.A);
            await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
        });

        it('B goes back to 2D, the editor still open', async () => {
            const ui = await setup();
            ui.pad.press(LibGamepadButton.B);
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.store.open()).toBe(true);
        });

        it('a right-stick flick steps one look stop, and a stick held out steps no more; the left stick does nothing', async () => {
            const ui = await setup();
            ui.frame(0.5, padState({ left: [1, 0] }));
            expect(ui.pose()).toEqual(ui.start);
            ui.frame(1 / 60, padState({ right: [1, 0] }));
            expect(ui.pose().az).toBe(LOOK_RIGHT);
            ui.frame(1 / 60, null);
            ui.frame(1 / 60, padState({ right: [-1, 0] }));
            expect(ui.pose().az).toBe(STRAIGHT);
            // Held for two seconds: still one stop, never a slow orbit.
            for (let i = 0; i < 120; i++) ui.frame(1 / 60, padState({ right: [-1, 0] }));
            expect(ui.pose().az).toBe(STRAIGHT);
        });

        it('a vertical flick steps between Stage and Plan, as the buttons do', async () => {
            const ui = await setup();
            const [plan, stage] = HOME_3D_STAGE.editor.pitchStops;
            expect(ui.start.polar).toBe(stage);
            ui.frame(1 / 60, null); // the stick is at rest: the flick arms
            ui.frame(1 / 60, padState({ right: [0, 1] }));
            expect(ui.pose().polar).toBe(plan);
            ui.frame(1 / 60, null);
            ui.frame(1 / 60, padState({ right: [0, -1] }));
            expect(ui.pose().polar).toBe(stage);
            expect(ui.pose().az).toBe(ui.start.az);
        });

        it('a look bound to a pad button steps once per press', async () => {
            const ui = await setup({ remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_CAMERA_LEFT, { keys: ['z'], buttons: [LibGamepadButton.L3] }) });
            const l3 = padState();
            (l3.buttons as unknown as { pressed: boolean; value: number }[])[LibGamepadButton.L3] = { pressed: true, value: 1 } as never;
            ui.frame(1 / 60, null); // the press that opened the view is up
            for (let i = 0; i < 30; i++) ui.frame(1 / 60, l3);
            expect(ui.pose().az).toBe(LOOK_LEFT);
            ui.controls.press('recentre');
            for (let i = 0; i < 30; i++) ui.frame(1 / 60, l3);
            expect(ui.pose().az).toBe(STRAIGHT);
        });

        it('R3 recentres — the recentre binding\'s pad route — once per press', async () => {
            const ui = await setup();
            const r3 = padState();
            (r3.buttons as unknown as { pressed: boolean; value: number }[])[LibGamepadButton.R3] = { pressed: true, value: 1 } as never;
            ui.frame(0.016, null); // the press that opened the view is up
            ui.controls.press('turnLeft');
            ui.frame(0, r3);
            expect(ui.pose()).toEqual(ui.start);
            ui.controls.press('turnLeft');
            ui.frame(0, r3);
            expect(ui.pose().az).not.toBe(ui.start.az);
        });

        it('the triggers zoom over the room, and leave the palette list to page', async () => {
            const ui = await setup();
            const row = ui.root.querySelector<HTMLElement>('.row-button')!;
            row.focus();
            ui.frame(0.5, padState({ lt: 1 }));
            expect(ui.pose().dist).toBe(ui.start.dist);
            ui.canvas.focus();
            ui.frame(0.5, padState({ lt: 1 }));
            expect(ui.pose().dist).toBeGreaterThan(ui.start.dist);
        });
    });

    describe('touch', () => {
        it('a one-finger tap places the piece in hand where it lands', async () => {
            const ui = await setup();
            ui.take();
            // Clear of the door's approach, which a table would block.
            const target = { x: 2, y: 2 };
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at(target) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at(target) }));
            await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
            expect(ui.store.room()!.placed[0]).toMatchObject({ furnitureId: 'table', ...target });
        });

        it('a tap with empty hands aims the cursor, and outside the room does nothing', async () => {
            const ui = await setup();
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at({ x: 2, y: 3 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at({ x: 2, y: 3 }) }));
            expect(ui.store.cursor()).toEqual({ x: 2, y: 3 });
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at({ x: 40, y: 3 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at({ x: 40, y: 3 }) }));
            expect(ui.store.cursor()).toEqual({ x: 2, y: 3 });
        });

        it('a one-finger drag neither places nor moves the camera', async () => {
            const ui = await setup();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', x: 20, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { type: 'touch', x: 60, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', x: 60, y: 20 }));
            ui.frame(0);
            expect(ui.store.room()!.placed).toHaveLength(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('two fingers slide the stage along x by dragging and zoom by pinching; nothing turns, nothing is placed', async () => {
            const ui = await setup();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 1, type: 'touch', x: 20, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 2, type: 'touch', x: 60, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 1, type: 'touch', x: 50, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 2, type: 'touch', x: 90, y: 20 }));
            ui.frame(0);
            // The midpoint went 30 px right: the stage went with it, so the camera went left.
            expect(ui.pose().x).toBeCloseTo(-30 * WORLD_PER_PX, 12);
            expect(ui.pose().az).toBe(ui.start.az);
            expect(ui.pose().polar).toBe(ui.start.polar);
            // Up and down is not a gesture: there is no orbit to tilt, and
            // the midpoint did not move along x.
            const slid = ui.pose();
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 1, type: 'touch', x: 50, y: 80 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 2, type: 'touch', x: 90, y: 80 }));
            ui.frame(0);
            expect([ui.pose().az, ui.pose().polar, ui.pose().x]).toEqual([slid.az, slid.polar, slid.x]);
            const dist = ui.pose().dist;
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 2, type: 'touch', x: 130, y: 20 }));
            ui.frame(0);
            expect(ui.pose().dist).toBeLessThan(dist);
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 2, type: 'touch', x: 130, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 1, type: 'touch', x: 50, y: 20 }));
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('the docked legend lists the camera beside the editor: its keys, then the pad\'s stick and buttons', async () => {
            const ui = await setup();
            const legend = () => {
                ui.fixture.detectChanges();
                return Array.from(ui.root.querySelectorAll('.legend-entry')).map(entry => entry.textContent!.replace(/\s+/g, ' ').trim());
            };
            TestBed.inject(InputDeviceService).use('keyboard');
            expect(legend()).toEqual(expect.arrayContaining([
                'Z/X story.home.editor.legend.orbit',
                '-/= story.home.editor.legend.zoom',
                'C story.home.editor.legend.recentre',
            ]));
            TestBed.inject(InputDeviceService).use('gamepad');
            expect(legend()).toEqual(expect.arrayContaining([
                'RS story.home.editor.legend.orbit',
                'LT/RT story.home.editor.legend.zoom',
                'R3 story.home.editor.legend.recentre',
            ]));
        });

        it('the touch d-pad stays, and moves the cursor', async () => {
            const ui = await setup();
            TestBed.inject(InputDeviceService).use('touch');
            ui.fixture.detectChanges();
            const from = ui.store.cursor();
            const right = ui.root.querySelector<HTMLButtonElement>('.touch-dpad .pad.right')!;
            expect(right.getAttribute('aria-label')).toBe('story.home.editor.move-right');
            right.click();
            expect(ui.store.cursor()).toEqual({ x: from.x + 1, y: from.y });
        });

        it('every gesture has a camera button twin (WCAG 2.5.7), and each press steps once', async () => {
            const ui = await setup();
            const [plan, stage] = HOME_3D_STAGE.editor.pitchStops;
            for (const [command, check] of [
                ['turnLeft', () => ui.pose().az === LOOK_LEFT],
                ['turnRight', () => ui.pose().az === LOOK_RIGHT],
                ['plan', () => ui.pose().polar === plan],
                ['zoomIn', () => ui.pose().dist < ui.start.dist],
                ['zoomOut', () => ui.pose().dist > ui.start.dist],
            ] as const) {
                ui.controls.press('recentre');
                ui.controls.press(command);
                expect(check(), command).toBe(true);
            }
            ui.controls.press('plan');
            ui.controls.press('stage');
            expect(ui.pose().polar).toBe(stage);
            ui.controls.press('recentre');
            expect(ui.pose()).toEqual(ui.start);
        });
    });

    describe('mouse', () => {
        it('hovering previews the piece in hand, and a click places it there', async () => {
            const ui = await setup();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at({ x: 5, y: 2 }) }));
            expect(ui.store.cursor()).toEqual({ x: 5, y: 2 });
            ui.canvas.dispatchEvent(pointer('pointerdown', { buttons: 1, ...at({ x: 5, y: 2 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { ...at({ x: 5, y: 2 }) }));
            await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
        });

        it('a click outside the room is refused out loud, not dropped and not snapped', async () => {
            const ui = await setup();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointerdown', { buttons: 1, ...at({ x: 30, y: 2 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { ...at({ x: 30, y: 2 }) }));
            expect(ui.store.announcement()?.tone).toBe('refusal');
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('a right-button drag slides the stage and places nothing; a left drag moves no camera', async () => {
            const ui = await setup();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointerdown', { button: 0, buttons: 1, x: 20, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { buttons: 1, x: 80, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { x: 80, y: 20 }));
            ui.frame(0);
            expect(ui.pose()).toEqual(ui.start);
            expect(ui.store.room()!.placed).toHaveLength(0);

            const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
            ui.canvas.dispatchEvent(menu);
            expect(menu.defaultPrevented).toBe(true);
            ui.canvas.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2, x: 20, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { buttons: 2, x: 10, y: 60 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { button: 2, x: 10, y: 60 }));
            ui.frame(0);
            // Ten px left: the stage follows the hand, the camera goes right; the 40 px down turn nothing.
            expect(ui.pose()).toEqual({ ...ui.start, x: 10 * WORLD_PER_PX });
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('the wheel zooms', async () => {
            const ui = await setup();
            const wheel = new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true });
            ui.canvas.dispatchEvent(wheel);
            ui.frame(0);
            expect(wheel.defaultPrevented).toBe(true);
            expect(ui.pose().dist).toBeGreaterThan(ui.start.dist);
        });
    });
    describe('pointing at a piece', () => {
        // The table is 2x2: anchored at (2, 3) it covers (2..3, 3..4), and its
        // picture is drawn over (2, 2) too, the cell behind it.
        const ANCHOR = { x: 2, y: 3 };
        const BEHIND = { x: 2, y: 2 };

        it('an empty-handed tap on the picture over the cell behind aims the cursor at the piece\'s anchor, and Enter lifts THAT piece', async () => {
            const ui = await setup();
            const id = await ui.furnish(ANCHOR);
            for (const type of ['mouse', 'touch']) {
                ui.store.setCursor({ x: 6, y: 5 });
                ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons: 1, ...at(BEHIND) }));
                ui.canvas.dispatchEvent(pointer('pointerup', { type, ...at(BEHIND) }));
                expect(ui.store.cursor(), type).toEqual(ANCHOR);
            }
            expect(ui.store.itemUnderCursor()?.instanceId).toBe(id);
            ui.press('Enter');
            expect(ui.store.heldFurnitureId()).toBe('table');
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('an empty-handed tap where no picture is drawn aims at the floor cell, as before', async () => {
            const ui = await setup();
            await ui.furnish(ANCHOR);
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at({ x: 5, y: 2 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at({ x: 5, y: 2 }) }));
            expect(ui.store.cursor()).toEqual({ x: 5, y: 2 });
        });

        it('with a piece in hand, a tap over a picture places on the floor cell under the pointer, never at the piece', async () => {
            const ui = await setup();
            await ui.furnish(ANCHOR);
            ui.store.select('chair_wood');
            expect(ui.store.heldFurnitureId()).toBe('chair_wood');
            for (const type of ['mouse', 'touch']) {
                ui.canvas.dispatchEvent(pointer('pointermove', { type, ...at(BEHIND) }));
            }
            expect(ui.store.cursor()).toEqual(BEHIND);
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at(BEHIND) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at(BEHIND) }));
            await expect.poll(() => ui.store.room()!.placed.length).toBe(2);
            expect(ui.store.room()!.placed.find(item => item.furnitureId === 'chair_wood')).toMatchObject(BEHIND);
        });

        it('a mouse hovering with empty hands points at the piece and moves no cursor; the floor and leaving the canvas point at nothing', async () => {
            const ui = await setup();
            const id = await ui.furnish(ANCHOR);
            ui.store.setCursor({ x: 6, y: 5 });
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at(BEHIND) }));
            expect(ui.pointed()).toBe(id);
            expect(ui.store.cursor()).toEqual({ x: 6, y: 5 });
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at({ x: 5, y: 1 }) }));
            expect(ui.pointed()).toBeNull();
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at(ANCHOR) }));
            expect(ui.pointed()).toBe(id);
            ui.canvas.dispatchEvent(pointer('pointerleave', { ...at(ANCHOR) }));
            expect(ui.pointed()).toBeNull();
            expect(ui.store.cursor()).toEqual({ x: 6, y: 5 });
        });

        it('a mouse hovering with a piece in hand points at nothing: it previews the floor cell under it', async () => {
            const ui = await setup();
            await ui.furnish(ANCHOR);
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at(BEHIND) }));
            expect(ui.pointed()).not.toBeNull();
            ui.take();
            ui.canvas.dispatchEvent(pointer('pointermove', { ...at(BEHIND) }));
            expect(ui.pointed()).toBeNull();
            expect(ui.store.cursor()).toEqual(BEHIND);
        });

        it('a finger never hovers, so it points at nothing', async () => {
            const ui = await setup();
            await ui.furnish(ANCHOR);
            ui.canvas.dispatchEvent(pointer('pointermove', { type: 'touch', ...at(BEHIND) }));
            expect(ui.pointed()).toBeNull();
        });
    });

    describe('walk mode', () => {
        /** The controls as walk mode builds them, with the bindings' routes and no editor behind them. */
        async function walk() {
            await TestBed.configureTestingModule({
                providers: [
                    { provide: TranslationService, useValue: keyEchoTranslation() },
                    { provide: LibGamepadService, useValue: new FakeEditorPad() },
                ],
            }).compileComponents();
            const bindings = TestBed.inject(InputBindingsService);
            const camera = new Home3dStageCamera({ reducedMotion: true, mode: 'walk' });
            const controls = new Home3dControls(
                home3dCameraTarget(camera, () => WORLD_PER_PX),
                { hover: () => undefined, tap: () => undefined },
                home3dCameraRoutes(bindings),
                { walk: true },
            );
            const pose = () => ({ ...camera.goal, x: camera.followX });
            return { camera, controls, pose, start: pose() };
        }

        it('the yaw is fixed: Z and X are not the camera\'s, and no stick, button or drag turns or slides it', async () => {
            const ui = await walk();
            for (const key of ['z', 'x']) {
                expect(ui.controls.keyDown(new KeyboardEvent('keydown', { key })), key).toBe(false);
            }
            ui.controls.press('turnLeft');
            ui.controls.press('plan');
            ui.camera.step(1 / 60, null);
            for (const stick of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
                ui.camera.step(1 / 60, padState({ right: [...stick] }));
                ui.camera.step(1 / 60, null);
            }
            const mouse = { pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2, clientX: 20, clientY: 20 };
            ui.controls.pointerDown(mouse);
            ui.controls.pointerMove({ ...mouse, clientX: 90 });
            ui.controls.pointerUp({ ...mouse, clientX: 90 });
            expect(ui.pose()).toEqual(ui.start);
            expect(ui.start.az).toBe(0);
            expect(ui.start.polar).toBe(HOME_3D_STAGE.walk.startPitch);
        });

        it('zoom and recentre stay', async () => {
            const ui = await walk();
            expect(ui.controls.keyDown(new KeyboardEvent('keydown', { key: '=' }))).toBe(true);
            ui.controls.step(0.2, null, true);
            expect(ui.pose().dist).toBeLessThan(ui.start.dist);
            ui.controls.keyUp({ key: '=', code: '' });
            expect(ui.controls.keyDown(new KeyboardEvent('keydown', { key: 'c' }))).toBe(true);
            expect(ui.pose()).toEqual(ui.start);
        });
    });
});
