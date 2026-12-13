import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FurnitureTransferRecovery } from '../../services/furniture-transfer.recovery';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { HOME_RENDERER_STORAGE_KEY } from '../../services/home-renderer-preference.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import {
    DEFAULT_INPUT_BINDINGS,
    HOME_3D_CAMERA_ACTIONS,
    INPUT_ACTIONS,
    findBindingConflict,
} from '../../../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from '../../ui/home-3d/home-3d-overlay.component';
import type { Cell } from '../../../../shared/lib/home-layout/placement';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { FakeEditorPad, FakeHomeSave } from '../../../../../testing/home-editor-fakes';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import {
    Home3dControls,
    bindHome3dInput,
    home3dCameraKeyGate,
    home3dCameraRoutes,
    home3dCameraTarget,
    home3dDrag,
    home3dDrop,
    home3dHover,
    home3dPress,
    home3dTap,
    home3dTriggersFree,
    type Home3dPointerPick,
} from './home-3d-input';
import { home3dFreePoint } from './home-3d-layout';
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
 * `Home3dStageCamera` (`home3dCameraTarget`, as the
 * view builds it), and the pointer routes (`home3dTap`, `home3dHover`, and
 * Free placement's `home3dPress` / `home3dDrag` / `home3dDrop`). The
 * stand-ins are the pick — a client point (x, y) here is cell (x / 10,
 * y / 10), its Free point (x / 10, y / 10) through the real
 * `home3dFreePoint`, and a piece's picture is wherever `pictures` says one is drawn;
 * the raycaster has its own spec (`home-3d-pick.spec.ts`) — and a slide's
 * scale, `WORLD_PER_PX`.
 *
 * The camera is the stage (owner, 2026-10-12), and nothing turns it (owner
 * playtest 2026-10-27: "Only allow zooming in/out"): no key, stick, button,
 * drag or pinch moves its yaw or pitch. Zoom is held or pinched, a press
 * recentres, and a drag slides the stage along x.
 */

/** A slide's stand-in scale: world units per CSS px. */
const WORLD_PER_PX = 0.01;

/** The stand-in pick: 10 client px a cell. */
const cellAt = (x: number, y: number): Cell => ({ x: Math.floor(x / 10), y: Math.floor(y / 10) });
const at = (cell: Cell) => ({ x: cell.x * 10 + 5, y: cell.y * 10 + 5 });
/** Where a Free pick aims a piece at `point`: half a tile up and left of the pointer, so the client point is (point + 0.5) x 10. */
const atPoint = (point: Cell) => ({ x: (point.x + 0.5) * 10, y: (point.y + 0.5) * 10 });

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
        const camera = new Home3dStageCamera({ reducedMotion: true });
        /** Client cell "x,y" → the instance whose picture is drawn there (a tall card's top over the cells behind it). */
        const pictures = new Map<string, string>();
        /** The view-local pointed piece, as the view keeps it. */
        let pointed: string | null = null;
        const pickAt = (x: number, y: number): Home3dPointerPick => aim => {
            if (aim === 'free') return { cell: home3dFreePoint(store.room()!, { x: x / 10, y: y / 10 }), instanceId: null };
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
                press: (x, y) => home3dPress(store, pickAt(x, y)),
                drag: (x, y) => home3dDrag(store, pickAt(x, y)),
                drop: (x, y) => home3dDrop(store, pickAt(x, y), error => { throw error; }),
            },
            home3dCameraRoutes(bindings),
        );
        const surface = canvas;
        unbind = bindHome3dInput(canvas, controls, home3dCameraKeyGate(bindings, () => dialogs.drivesInput(surface)));
        canvas.focus();

        /**
         * Where the camera stands, and the stage along x (a slide moves it).
         * The GOAL: under reduced motion the pose snaps to it, and reading it
         * steps nothing.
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
                camera.step(dt);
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
             * empty the hands with the Bag shut (a piece put back opens it,
             * #4474 part 3), so the room is what the keys steer; its picture
             * also covers the cell BEHIND it, as a tall card's top does.
             * Returns its instance id.
             */
            async furnish(cell: Cell): Promise<string> {
                this.take();
                store.setCursor(cell);
                this.press('Enter');
                await expect.poll(() => store.room()!.placed.length).toBe(1);
                if (store.heldFurnitureId()) store.cancelHeld();
                store.closeBag();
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

        it('no key turns the camera: Z and X, the old looks, are not the camera\'s; minus and equals zoom; C recentres', async () => {
            const ui = await setup();
            expect(ui.start.az).toBe(0);
            expect(ui.start.polar).toBe(HOME_3D_STAGE.pitch);
            for (const key of ['z', 'x']) {
                expect(ui.press(key).defaultPrevented, key).toBe(false);
                ui.hold(key);
                ui.repeat(key, 5);
                ui.frame(1);
                expect(ui.pose(), key).toEqual(ui.start);
            }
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

        it('a remap wins over the camera table: Z bound to rotate rotates the piece and moves no camera', async () => {
            const ui = await setup({ remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['z'] }) });
            ui.take();
            ui.hold('z');
            ui.frame(0.5);
            expect(ui.store.rot()).not.toBe(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('the camera keys are remappable actions: K bound to zoom in zooms, and equals no longer does', async () => {
            const ui = await setup({ remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN, { keys: ['k'] }) });
            ui.hold('=');
            ui.frame(0.3);
            expect(ui.pose()).toEqual(ui.start);
            ui.press('=');
            ui.hold('k');
            ui.frame(0.3);
            expect(ui.pose().dist).toBeLessThan(ui.start.dist);
            expect([ui.pose().az, ui.pose().polar]).toEqual([ui.start.az, ui.start.polar]);
            ui.press('k');
            ui.press('c');
            ui.frame(0);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('a remap that would make one key do two things is refused, both ways', () => {
            const map = DEFAULT_INPUT_BINDINGS;
            // The brief's keys: Q/E are the pane tabs and R turns the piece.
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN, { key: 'q' })).toMatchObject({ action: INPUT_ACTIONS.DIALOG_TAB_PREV });
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT, { key: 'e' })).toMatchObject({ action: INPUT_ACTIONS.DIALOG_TAB_NEXT });
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { key: 'r' })).toMatchObject({ action: INPUT_ACTIONS.HOME_ROTATE });
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_ROTATE, { key: '=' })).toMatchObject({ action: INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN });
            expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { button: LibGamepadButton.L3 })).toMatchObject({ action: INPUT_ACTIONS.HOME_VIEW_3D });
            // The shipped defaults have no such overlap (the triggers' paging is a deliberate one).
            for (const action of HOME_3D_CAMERA_ACTIONS) {
                for (const key of map[action].keys) expect(findBindingConflict(map, action, { key }), `${action} ${key}`).toBeNull();
                for (const button of map[action].buttons) expect(findBindingConflict(map, action, { button }), `${action} pad ${button}`).toBeNull();
            }
        });

        it('Escape puts the piece in hand back first, then goes back to 2D with the editor still open (#4474)', async () => {
            const ui = await setup();
            ui.take();
            ui.press('Escape');
            expect(ui.home3d.isOpen(), 'the first Escape is the piece in hand').toBe(true);
            expect(ui.store.heldFurnitureId()).toBeNull();
            ui.press('Escape');
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.store.open()).toBe(true);
        });
    });

    /**
     * The piece's toolbar (#4474, the parity half): Enter and A select a
     * placed piece, which opens its bar with focus on Move, and the docked
     * editor stays the one input owner while it is up. The view's part is
     * stood in for: it says it draws a bar (`attachView`) and where.
     */
    describe('the piece toolbar', () => {
        async function withBar() {
            const ui = await setup();
            const toolbar = TestBed.inject(HomePieceToolbarService);
            const undraw = toolbar.attachView();
            toolbar.setAnchor({ left: 30, top: 40, right: 50, bottom: 70 });
            const cell = { x: 2, y: 2 };
            await ui.furnish(cell);
            ui.store.setCursor(cell);
            ui.canvas.focus();
            ui.fixture.detectChanges();
            const settle = async () => {
                for (let i = 0; i < 3; i++) {
                    ui.fixture.detectChanges();
                    await ui.fixture.whenStable();
                }
                ui.fixture.detectChanges();
            };
            const item = (id: string) => ui.root.querySelector<HTMLButtonElement>(`app-home-piece-toolbar button[data-item="${id}"]`);
            const legend = () => [...ui.root.querySelectorAll('.legend-entry')].map(entry => entry.textContent?.replace(/\s+/g, ' ').trim() ?? '');
            return { ...ui, toolbar, undraw, cell, settle, item, legend };
        }

        it('Enter over a placed piece opens its bar with focus on Move; a second Enter is Move\'s own (it lifts)', async () => {
            const ui = await withBar();
            const open = ui.press('Enter');
            await ui.settle();
            expect(open.defaultPrevented).toBe(true);
            expect(ui.store.pieceMenu()).not.toBeNull();
            expect(ui.store.lifting(), 'selecting is not lifting').toBe(false);
            expect(document.activeElement).toBe(ui.item('move'));
            // Enter on the focused item is the button's: the editor leaves
            // it alone, and the browser's click (jsdom sends none) is Move.
            const second = ui.press('Enter');
            expect(second.defaultPrevented).toBe(false);
            expect(ui.store.lifting()).toBe(false);
            ui.item('move')!.click();
            await vi.waitFor(() => expect(ui.store.lifting()).toBe(true));
            ui.undraw();
        });

        it('Enter on an empty cell keeps Lift\'s refusal and opens nothing', async () => {
            const ui = await withBar();
            ui.store.setCursor({ x: 5, y: 4 });
            ui.press('Enter');
            await ui.settle();
            expect(ui.store.pieceMenu()).toBeNull();
            expect(ui.store.lifting()).toBe(false);
            expect(ui.store.announcement()?.key).toBe('story.home.editor.nothing-here');
            expect(ui.item('move')).toBeNull();
            ui.undraw();
        });

        it('with no view drawing a bar, Enter lifts directly as before', async () => {
            const ui = await withBar();
            ui.undraw();
            ui.press('Enter');
            await vi.waitFor(() => expect(ui.store.lifting()).toBe(true));
            expect(ui.store.pieceMenu()).toBeNull();
        });

        it('pad: A opens the bar on Move, left/right step it, A presses the focused item, and B closes it before anything else', async () => {
            const ui = await withBar();
            ui.pad.press(LibGamepadButton.A);
            await ui.settle();
            expect(document.activeElement).toBe(ui.item('move'));
            ui.pad.press(LibGamepadButton.DPAD_RIGHT);
            expect(document.activeElement).toBe(ui.item('rotate'));
            expect(ui.store.cursor(), 'the bar steps, the cursor stays').toEqual(ui.cell);
            ui.pad.press(LibGamepadButton.DPAD_LEFT);
            expect(document.activeElement).toBe(ui.item('move'));
            // B: the bar closes, the room keeps the 3D view and focus.
            ui.pad.press(LibGamepadButton.B);
            await ui.settle();
            expect(ui.store.pieceMenu()).toBeNull();
            expect(ui.home3d.isOpen()).toBe(true);
            expect(document.activeElement).toBe(ui.canvas);
            // Again, and A on Move lifts; B then puts it back; B then opens
            // the shut Bag (#4474 part 3); B then leaves 3D.
            ui.pad.press(LibGamepadButton.A);
            await ui.settle();
            ui.pad.press(LibGamepadButton.A);
            await vi.waitFor(() => expect(ui.store.lifting()).toBe(true));
            ui.pad.press(LibGamepadButton.B);
            expect(ui.store.heldFurnitureId()).toBeNull();
            expect(ui.store.room()!.placed[0]).toMatchObject(ui.cell);
            expect(ui.home3d.isOpen()).toBe(true);
            ui.pad.press(LibGamepadButton.B);
            expect(ui.store.bagOpen()).toBe(true);
            expect(ui.home3d.isOpen()).toBe(true);
            ui.pad.press(LibGamepadButton.B);
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.store.open()).toBe(true);
            ui.undraw();
        });

        it('keyboard arrows inside the bar are its own; up/down close it and move the cursor', async () => {
            const ui = await withBar();
            ui.press('Enter');
            await ui.settle();
            expect(document.activeElement).toBe(ui.item('move'));
            const right = ui.press('ArrowRight');
            expect(right.defaultPrevented, 'the roving toolbar took it').toBe(true);
            expect(document.activeElement).toBe(ui.item('rotate'));
            expect(ui.store.cursor()).toEqual(ui.cell);
            ui.press('ArrowDown');
            await ui.settle();
            expect(ui.store.pieceMenu()).toBeNull();
            expect(ui.store.cursor()).toEqual({ x: ui.cell.x, y: ui.cell.y + 1 });
            ui.undraw();
        });

        it('Escape closes the bar, then opens the shut Bag, then the surface: one layer a press', async () => {
            const ui = await withBar();
            ui.press('Enter');
            await ui.settle();
            ui.canvas.focus();
            ui.press('Escape');
            expect(ui.store.pieceMenu()).toBeNull();
            expect(ui.home3d.isOpen()).toBe(true);
            ui.canvas.focus();
            ui.press('Escape');
            expect(ui.store.bagOpen()).toBe(true);
            expect(ui.home3d.isOpen()).toBe(true);
            ui.canvas.focus();
            ui.press('Escape');
            expect(ui.home3d.isOpen()).toBe(false);
            ui.undraw();
        });

        it('R and Delete still act directly with the bar up', async () => {
            const ui = await withBar();
            ui.press('Enter');
            await ui.settle();
            ui.canvas.focus();
            // R is the editor's rotate, as before the bar (with empty hands
            // the store says there is nothing held); the bar's Rotate is the
            // placed piece's.
            const rotate = vi.spyOn(ui.store, 'rotate');
            expect(ui.press('r').defaultPrevented).toBe(true);
            expect(rotate).toHaveBeenCalledOnce();
            ui.press('Delete');
            await vi.waitFor(() => expect(ui.store.room()!.placed).toEqual([]));
            ui.undraw();
        });

        it('the reader\'s legend says Select / Place, and that back closes the bar first', async () => {
            const ui = await withBar();
            expect(ui.legend().some(line => line.endsWith('story.controls.action.homeSelectPlace'))).toBe(true);
            expect(ui.legend().some(line => line.endsWith('story.home.editor.action.lift'))).toBe(false);
            ui.press('Enter');
            await ui.settle();
            expect(ui.legend().some(line => line.endsWith('story.home.editor.legend.close'))).toBe(true);
            ui.undraw();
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

        it('neither stick turns the camera: a right-stick flick or hold, any way, and the left stick leave it standing', async () => {
            const ui = await setup();
            ui.frame(0.5, padState({ left: [1, 0] }));
            expect(ui.pose()).toEqual(ui.start);
            for (const right of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                ui.frame(1 / 60, null);
                ui.frame(1 / 60, padState({ right: [...right] }));
                for (let i = 0; i < 120; i++) ui.frame(1 / 60, padState({ right: [...right] }));
                expect(ui.pose(), `right stick ${right}`).toEqual(ui.start);
            }
        });

        it('R3 recentres — the recentre binding\'s pad route — once per press', async () => {
            const ui = await setup();
            const r3 = padState();
            (r3.buttons as unknown as { pressed: boolean; value: number }[])[LibGamepadButton.R3] = { pressed: true, value: 1 } as never;
            ui.frame(0.016, null); // the press that opened the view is up
            ui.controls.press('zoomIn');
            ui.frame(0, r3);
            expect(ui.pose()).toEqual(ui.start);
            ui.controls.press('zoomIn');
            ui.frame(0, r3);
            expect(ui.pose().dist).toBeLessThan(ui.start.dist);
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

        it('the docked legend lists the camera\'s zoom and recentre beside the editor, keys then pad, and no look', async () => {
            const ui = await setup();
            const legend = () => {
                ui.fixture.detectChanges();
                return Array.from(ui.root.querySelectorAll('.legend-entry')).map(entry => entry.textContent!.replace(/\s+/g, ' ').trim());
            };
            TestBed.inject(InputDeviceService).use('keyboard');
            expect(legend()).toEqual(expect.arrayContaining([
                '-/= story.home.editor.legend.zoom',
                'C story.home.editor.legend.recentre',
            ]));
            expect(legend().filter(entry => entry.includes('orbit'))).toEqual([]);
            TestBed.inject(InputDeviceService).use('gamepad');
            expect(legend()).toEqual(expect.arrayContaining([
                'LT/RT story.home.editor.legend.zoom',
                'R3 story.home.editor.legend.recentre',
            ]));
            expect(legend().filter(entry => entry.includes('orbit') || entry.startsWith('RS '))).toEqual([]);
        });

        it('draws no touch d-pad (#4474 part 3): a tap on the room aims the cursor there', async () => {
            const ui = await setup();
            TestBed.inject(InputDeviceService).use('touch');
            ui.fixture.detectChanges();
            expect(ui.root.querySelector('.touch-dpad')).toBeNull();
            const target = { x: 3, y: 2 };
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at(target) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at(target) }));
            expect(ui.store.cursor()).toEqual(target);
        });

        it('every gesture has a camera button twin (WCAG 2.5.7): each press zooms one step and turns nothing', async () => {
            const ui = await setup();
            for (const [command, check] of [
                ['zoomIn', () => ui.pose().dist < ui.start.dist],
                ['zoomOut', () => ui.pose().dist > ui.start.dist],
            ] as const) {
                ui.controls.press('recentre');
                ui.controls.press(command);
                expect(check(), command).toBe(true);
                expect([ui.pose().az, ui.pose().polar], command).toEqual([ui.start.az, ui.start.polar]);
            }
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
    describe('Free placement drags (doc 73 §6, doc 77 §4 C2)', () => {
        // A table is 2x2; every point here keeps it clear of the door's approach and inside the room.
        const FROM = { x: 2.25, y: 2.5 };
        const TO = { x: 4.75, y: 2.0625 };
        const POINTERS = [
            { type: 'mouse', buttons: 1 },
            { type: 'pen', buttons: 1 },
            { type: 'touch', buttons: 0 },
        ] as const;

        for (const { type, buttons } of POINTERS) {
            describe(type, () => {
                it('a drag carries the piece and places it at the release point', async () => {
                    const ui = await setup();
                    ui.take();
                    ui.store.toggleFreePlacement();
                    expect(ui.store.fineSteps()).toBe(true);
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, ...atPoint(FROM) }));
                    // The press previews the piece at the point under it, nothing placed yet.
                    expect(ui.store.cursor()).toEqual(FROM);
                    ui.canvas.dispatchEvent(pointer('pointermove', { type, buttons, ...atPoint({ x: 3.5, y: 2.25 }) }));
                    expect(ui.store.cursor()).toEqual({ x: 3.5, y: 2.25 });
                    ui.canvas.dispatchEvent(pointer('pointermove', { type, buttons, ...atPoint(TO) }));
                    expect(ui.store.cursor()).toEqual(TO);
                    expect(ui.store.room()!.placed).toHaveLength(0);
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, ...atPoint(TO) }));
                    await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
                    expect(ui.store.room()!.placed[0]).toMatchObject({ furnitureId: 'table', ...TO });
                    // The drag moved no camera.
                    ui.frame(0);
                    expect(ui.pose()).toEqual(ui.start);
                });

                it('a tap places at the tapped point, not its whole cell', async () => {
                    const ui = await setup();
                    ui.take();
                    ui.store.toggleFreePlacement();
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, ...atPoint(FROM) }));
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, ...atPoint(FROM) }));
                    await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
                    expect(ui.store.room()!.placed[0]).toMatchObject({ furnitureId: 'table', ...FROM });
                });

                it('a drag released a hair off a placed piece lands flush against it, edges aligned (#4859)', async () => {
                    const ui = await setup();
                    await ui.furnish({ x: 2, y: 2 });
                    ui.store.select('table');
                    ui.store.toggleFreePlacement();
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, ...atPoint({ x: 5, y: 3 }) }));
                    // An art px and a bit right of the first table, a sixteenth below its top.
                    const off = { x: 4.1875, y: 2.0625 };
                    ui.canvas.dispatchEvent(pointer('pointermove', { type, buttons, ...atPoint(off) }));
                    // The preview already stands flush: right against the table, tops aligned.
                    expect(ui.store.cursor()).toEqual({ x: 4, y: 2 });
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, ...atPoint(off) }));
                    await expect.poll(() => ui.store.room()!.placed.length).toBe(2);
                    expect(ui.store.room()!.placed[1]).toMatchObject({ furnitureId: 'table', x: 4, y: 2 });
                });

                it('a release outside the room is refused out loud, and places nothing', async () => {
                    const ui = await setup();
                    ui.take();
                    ui.store.toggleFreePlacement();
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, ...atPoint(FROM) }));
                    ui.canvas.dispatchEvent(pointer('pointermove', { type, buttons, ...atPoint({ x: 30, y: 2 }) }));
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, ...atPoint({ x: 30, y: 2 }) }));
                    expect(ui.store.announcement()?.tone).toBe('refusal');
                    expect(ui.store.room()!.placed).toHaveLength(0);
                });

                it('in Snap a tap is unchanged: it places on the whole cell under it, and a drag places nothing', async () => {
                    const ui = await setup();
                    ui.take();
                    expect(ui.store.fineSteps()).toBe(false);
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, x: 20, y: 20 }));
                    ui.canvas.dispatchEvent(pointer('pointermove', { type, buttons, x: 60, y: 20 }));
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, x: 60, y: 20 }));
                    expect(ui.store.room()!.placed).toHaveLength(0);
                    // Off the cell's centre: Snap still lands on the cell.
                    ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons, x: 27, y: 21 }));
                    ui.canvas.dispatchEvent(pointer('pointerup', { type, x: 27, y: 21 }));
                    await expect.poll(() => ui.store.room()!.placed.length).toBe(1);
                    expect(ui.store.room()!.placed[0]).toMatchObject({ furnitureId: 'table', x: 2, y: 2 });
                });
            });
        }

        it('a pinch never places: the second finger disarms the drag', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 1, type: 'touch', ...atPoint(FROM) }));
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 2, type: 'touch', x: 90, y: 25 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 2, type: 'touch', x: 130, y: 25 }));
            ui.frame(0);
            expect(ui.pose().dist).toBeLessThan(ui.start.dist);
            const cursor = ui.store.cursor();
            ui.canvas.dispatchEvent(pointer('pointermove', { id: 1, type: 'touch', ...atPoint(TO) }));
            // The disarmed finger carries the piece no further.
            expect(ui.store.cursor()).toEqual(cursor);
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 2, type: 'touch', x: 130, y: 25 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 1, type: 'touch', ...atPoint(TO) }));
            await Promise.resolve();
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('a pinch whose fingers land together never places either', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 1, type: 'touch', ...atPoint(FROM) }));
            ui.canvas.dispatchEvent(pointer('pointerdown', { id: 2, type: 'touch', ...atPoint(FROM) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 1, type: 'touch', ...atPoint(FROM) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { id: 2, type: 'touch', ...atPoint(FROM) }));
            await Promise.resolve();
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('a right-button drag still slides the stage, and arms nothing', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            ui.canvas.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2, x: 20, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointermove', { buttons: 2, x: 10, y: 20 }));
            ui.canvas.dispatchEvent(pointer('pointerup', { button: 2, x: 10, y: 20 }));
            ui.frame(0);
            expect(ui.pose()).toEqual({ ...ui.start, x: 10 * WORLD_PER_PX });
            await Promise.resolve();
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('a mouse hovering in Free previews the point it will place at', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            ui.canvas.dispatchEvent(pointer('pointermove', { ...atPoint(FROM) }));
            expect(ui.store.cursor()).toEqual(FROM);
        });

        it('a cancelled drag (the browser took the pointer) places nothing', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...atPoint(FROM) }));
            const cancel = pointer('pointerup', { type: 'touch', ...atPoint(TO) });
            ui.controls.pointerCancel(1);
            ui.canvas.dispatchEvent(cancel);
            await Promise.resolve();
            expect(ui.store.room()!.placed).toHaveLength(0);
        });

        it('the arrows still reach a Free point with no pointer at all (WCAG 2.5.7)', async () => {
            const ui = await setup();
            ui.take();
            ui.store.toggleFreePlacement();
            const from = ui.store.cursor();
            ui.press('ArrowRight');
            expect(ui.store.cursor().x).toBeGreaterThan(from.x);
            expect(ui.store.cursor().x).toBeLessThan(from.x + 1);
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

        it('an empty-handed tap on a piece opens its toolbar (#4474); a tap on the floor closes it and aims there', async () => {
            const ui = await setup();
            const toolbar = TestBed.inject(HomePieceToolbarService);
            const id = await ui.furnish(ANCHOR);
            for (const type of ['mouse', 'touch']) {
                ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons: 1, ...at(BEHIND) }));
                ui.canvas.dispatchEvent(pointer('pointerup', { type, ...at(BEHIND) }));
                expect(ui.store.pieceMenu(), type).toBe(id);
                expect(toolbar.mode(), type).toBe('selected');
                ui.canvas.dispatchEvent(pointer('pointerdown', { type, buttons: 1, ...at({ x: 6, y: 5 }) }));
                ui.canvas.dispatchEvent(pointer('pointerup', { type, ...at({ x: 6, y: 5 }) }));
                expect(ui.store.cursor(), type).toEqual({ x: 6, y: 5 });
                expect(ui.store.pieceMenu(), type).toBeNull();
                expect(toolbar.mode(), type).toBeNull();
            }
            // Nothing was refused: a tap on a piece or the floor is no mistake.
            expect(ui.store.announcement()?.tone).not.toBe('refusal');
        });

        it('a tap on another piece moves the toolbar to it', async () => {
            const ui = await setup();
            const table = await ui.furnish(ANCHOR);
            ui.store.select('chair_wood');
            ui.store.setCursor({ x: 6, y: 1 });
            expect(await ui.store.place()).toBe(true);
            if (ui.store.heldFurnitureId()) ui.store.cancelHeld();
            const chair = ui.store.room()!.placed.find(item => item.furnitureId === 'chair_wood')!.instanceId;
            ui.pictures.set('6,1', chair);
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at(ANCHOR) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at(ANCHOR) }));
            expect(ui.store.pieceMenu()).toBe(table);
            ui.canvas.dispatchEvent(pointer('pointerdown', { type: 'touch', ...at({ x: 6, y: 1 }) }));
            ui.canvas.dispatchEvent(pointer('pointerup', { type: 'touch', ...at({ x: 6, y: 1 }) }));
            expect(ui.store.pieceMenu()).toBe(chair);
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
            const camera = new Home3dStageCamera({ reducedMotion: true });
            const tap = vi.fn();
            const face = vi.fn();
            const controls = new Home3dControls(
                home3dCameraTarget(camera, () => WORLD_PER_PX),
                { hover: () => undefined, tap, face },
                home3dCameraRoutes(bindings),
                { walk: true },
            );
            const pose = () => ({ ...camera.goal, x: camera.followX });
            return { camera, controls, pose, start: pose(), tap, face };
        }

        it('a click or a tap walks (owner 2026-11-21): it tells the view where it landed; a drag, even back into the slop, does not', async () => {
            const ui = await walk();
            const slop = HOME_3D.input.tapSlopPx;
            const click = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 40, clientY: 50 };
            ui.controls.pointerDown(click);
            ui.controls.pointerUp(click);
            const finger = { pointerId: 2, pointerType: 'touch', button: 0, buttons: 1, clientX: 70, clientY: 80 };
            ui.controls.pointerDown(finger);
            ui.controls.pointerUp(finger);
            expect(ui.tap.mock.calls).toEqual([[40, 50], [70, 80]]);
            // A press that strayed past the slop is a drag, wherever it is let go.
            ui.controls.pointerDown(click);
            ui.controls.pointerMove({ ...click, clientX: 41 + slop });
            ui.controls.pointerMove(click);
            ui.controls.pointerUp(click);
            expect(ui.tap).toHaveBeenCalledTimes(2);
            expect(ui.pose()).toEqual(ui.start);
        });

        it('the held right button faces the pointer, as in the dungeon: no tap, no camera move', async () => {
            const ui = await walk();
            const mouse = { pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2, clientX: 20, clientY: 20 };
            ui.controls.pointerDown(mouse);
            ui.controls.pointerMove({ ...mouse, clientX: 90 });
            ui.controls.pointerUp({ ...mouse, clientX: 90 });
            expect(ui.face.mock.calls).toEqual([[20, 20], [90, 20]]);
            expect(ui.tap).not.toHaveBeenCalled();
            expect(ui.pose()).toEqual(ui.start);
        });

        it('Z and X are not the camera\'s, and no stick or drag turns or slides it', async () => {
            const ui = await walk();
            for (const key of ['z', 'x']) {
                expect(ui.controls.keyDown(new KeyboardEvent('keydown', { key })), key).toBe(false);
            }
            for (const stick of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
                ui.controls.step(1 / 60, padState({ right: [...stick] }), true);
                ui.camera.step(1 / 60);
                ui.controls.step(1 / 60, null, true);
                ui.camera.step(1 / 60);
            }
            const mouse = { pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2, clientX: 20, clientY: 20 };
            ui.controls.pointerDown(mouse);
            ui.controls.pointerMove({ ...mouse, clientX: 90 });
            ui.controls.pointerUp({ ...mouse, clientX: 90 });
            expect(ui.pose()).toEqual(ui.start);
            expect(ui.start.az).toBe(0);
            expect(ui.start.polar).toBe(HOME_3D_STAGE.pitch);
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
