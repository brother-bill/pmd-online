import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import {
    destroyCamp3dView,
    EDITOR_YARD,
    editorYardSource,
    renderCamp3dView,
    type Camp3dViewRig,
} from '../../../../../testing/camp-3d-view-harness';
import { enTranslation, keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { home3dEditorCursorState, home3dEditorNamedPiece, home3dEditorToolbarAnchor } from '../home/home-3d-editor-surface';

/**
 * The camp view's editor mode (doc 77 §2.2 A5's view half, §2.3, #4403):
 * handed the docked editor's yard camp, the view draws it with no walk side
 * effects, feeds the scene the room editor's cursor, highlight and name chip,
 * carries the editor's pointer, keeps the editor's keys out of the camera,
 * takes focus through ngx-ui's stage, is named for the yard, frames it clear
 * of the docked palette and widens its probe. The walk is
 * `camp-3d-view.component.spec.ts`'s and `camp-3d-a11y.spec.ts`'s.
 */

const pointer = (type: string, id: number, pointerType: string, x: number, y: number, buttons = 0) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons });
    Object.defineProperty(event, 'pointerId', { value: id });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    return event;
};

const key = (keyName: string, code: string) => new KeyboardEvent('keydown', { key: keyName, code, bubbles: true, cancelable: true });

describe('Camp3dViewComponent editor mode (doc 77 §2.2, §2.3)', () => {
    let rig: Camp3dViewRig | undefined;

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class {
            observe = vi.fn();
            disconnect = vi.fn();
        });
    });

    afterEach(() => {
        destroyCamp3dView(rig);
        rig = undefined;
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        localStorage.removeItem('pmd:input-bindings');
        delete (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi;
    });

    async function editing(translation = keyEchoTranslation()): Promise<Camp3dViewRig & { source: ReturnType<typeof editorYardSource> }> {
        const source = editorYardSource();
        rig = await renderCamp3dView({ translation, editorSource: source });
        await rig.settle();
        return Object.assign(rig, { source });
    }

    describe('no walk side effects', () => {
        it('never attaches to the walk, holds a first frame, reports a yaw or hands it a tap — not even on the way out', async () => {
            const r = await editing();
            expect(r.createScene).toHaveBeenCalledOnce();
            // No walk's pointing hand over the editor's yard (`Camp3dSceneOptions.pointsAt`).
            expect(r.scene().options.pointsAt).toBeUndefined();
            expect(r.attach).not.toHaveBeenCalled();
            expect(r.holdFirstFrame).not.toHaveBeenCalled();
            r.draw();
            r.draw();
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'mouse', 25, 15));
            canvas.dispatchEvent(pointer('pointerup', 1, 'mouse', 25, 15));
            expect(r.tap).not.toHaveBeenCalled();
            destroyCamp3dView(r);
            rig = undefined;
            expect(r.reportCamera).not.toHaveBeenCalled();
            expect(r.detach).not.toHaveBeenCalled();
        });

        it('builds the scene on the editor source: its facts once, its null frame, and its garden for the restage', async () => {
            const r = await editing();
            expect(r.source.facts).toHaveBeenCalledOnce();
            const options = r.scene().options;
            expect(options.source.facts()).toBe(r.source.facts.mock.results[0]?.value);
            expect(options.source.frame()).toBeNull();
            expect(options.source.garden?.()).toEqual({ yard: EDITOR_YARD, day: null });
            // Still the camp's own build: its heightmap, Phaser simulating behind a hidden canvas.
            expect(r.loadField).toHaveBeenCalledWith('forest');
            expect(r.game.canvas.style.visibility).toBe('hidden');
            expect(r.scene().start).toHaveBeenCalledOnce();
        });
    });

    describe("the room editor's rules", () => {
        it('feeds the scene the cursor state and highlight from the store, from the first frame and on every change', async () => {
            const r = await editing();
            const scene = r.scene();
            expect(scene.setCursor).toHaveBeenCalled();
            expect(scene.setCursor.mock.invocationCallOrder[0]).toBeLessThan(scene.start.mock.invocationCallOrder[0]);
            const lookup = () => undefined;
            // No pointer has put the cursor anywhere yet, so the camera follows it.
            expect(scene.setCursor.mock.lastCall?.[0]).toEqual(home3dEditorCursorState(r.editor as never, lookup));
            expect(scene.setCursor.mock.lastCall?.[1] ?? false).toBe(false);
            // Empty-handed on the crate: the crate is lit.
            expect(scene.setHighlight).toHaveBeenLastCalledWith('crate-1');
            r.editor.cursor.set({ x: 4, y: 3 });
            TestBed.tick();
            expect(scene.setCursor.mock.lastCall?.[0]?.cells).toMatchObject({ x: 4, y: 3 });
            expect(scene.setHighlight).toHaveBeenLastCalledWith(null);
        });

        it("names the piece under the cursor in an aria-hidden chip over its top, and drops it with a piece in hand", async () => {
            const r = await editing();
            r.draw();
            const chip = r.el.querySelector<HTMLElement>('app-view-3d-label.name-chip')!;
            expect(chip).not.toBeNull();
            expect(chip.getAttribute('aria-hidden')).toBe('true');
            expect(chip.classList.contains('in-pane')).toBe(true);
            const named = home3dEditorNamedPiece(r.editor as never)!;
            expect(chip.textContent).toContain(named.nameKey);
            expect(r.scene().yardToCanvas).toHaveBeenCalledWith(named.top, expect.any(Number), expect.any(Number));
            expect(chip.style.left).toBe(`${Math.round(named.top.x * 10 + 100.4)}px`);
            r.editor.heldDef.set(getFurnitureDef('crate'));
            r.draw();
            expect(r.el.querySelector('.name-chip')).toBeNull();
        });
    });

    describe('the piece toolbar (#4474, doc 77 §2.4: both surfaces)', () => {
        /** The canvas drawn at twice its layout size, 10 px in and 20 down: the full view's zoom. */
        function zoomed(r: Camp3dViewRig): void {
            const canvas = r.el.querySelector('canvas')!;
            Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 400 });
            Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 300 });
            vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20, width: 800, height: 600 } as DOMRect);
        }
        /** The client-px box over these corners, as the fake lens projects each (canvas 400x300 drawn at x2, 10 in, 20 down). */
        const clientBox = (r: Camp3dViewRig, corners: readonly { x: number; y: number; z: number }[]) => {
            const at = corners.map(c => r.scene().yardToCanvas.getMockImplementation()!(c)!);
            return {
                left: 10 + Math.round(Math.min(...at.map(p => p.x)) * 2),
                top: 20 + Math.round(Math.min(...at.map(p => p.y)) * 2),
                right: 10 + Math.round(Math.max(...at.map(p => p.x)) * 2),
                bottom: 20 + Math.round(Math.max(...at.map(p => p.y)) * 2),
            };
        };

        it("publishes the bar's anchor, the piece's box in client px, every corner through yardToCanvas, and hides the name chip under it", async () => {
            const r = await editing();
            zoomed(r);
            // No bar: nothing published, and the name chip names the piece.
            r.draw();
            expect(r.toolbar.anchor()).toBeNull();
            expect(r.el.querySelector('.name-chip')).not.toBeNull();

            // The menu opens on the crate: the bar stands on its whole box.
            r.toolbar.mode.set('selected');
            const yardToCanvas = r.scene().yardToCanvas;
            yardToCanvas.mockClear();
            r.draw();
            const corners = home3dEditorToolbarAnchor(r.editor as never, 'selected')!;
            expect(corners.length).toBeGreaterThanOrEqual(4);
            for (const corner of corners) expect(yardToCanvas).toHaveBeenCalledWith(corner, 400, 300);
            // The chip's spot (the piece's top) is inside the box the corners span.
            const top = home3dEditorNamedPiece(r.editor as never)!.top;
            expect(Math.min(...corners.map(c => c.y))).toBeLessThanOrEqual(top.y);
            expect(Math.max(...corners.map(c => c.y))).toBeCloseTo(top.y);
            expect(r.toolbar.anchor()).toEqual(clientBox(r, corners));
            expect(r.el.querySelector('.name-chip')).toBeNull();
            // Its model drawn: the bar stands on what is drawn (the model's own top), not the corners.
            const selected = r.editor.itemUnderCursor()!.instanceId;
            r.scene().pieceScreenBox.mockReturnValue({ left: 30.2, top: 40.4, right: 60, bottom: 90 });
            r.draw();
            expect(r.scene().pieceScreenBox).toHaveBeenLastCalledWith(selected, 400, 300);
            expect(r.toolbar.anchor()).toEqual({ left: 10 + 60, top: 20 + 81, right: 10 + 120, bottom: 20 + 180 });
            r.scene().pieceScreenBox.mockClear();

            // Carrying: over the ghost at the cursor.
            r.editor.heldDef.set(getFurnitureDef('crate'));
            r.toolbar.mode.set('carrying');
            r.editor.cursor.set({ x: 4, y: 3 });
            r.draw();
            const ghost = home3dEditorToolbarAnchor(r.editor as never, 'carrying')!;
            expect(ghost).not.toEqual(corners);
            // The ghost is no placed piece: its corners, whatever a piece draws.
            expect(r.scene().pieceScreenBox).not.toHaveBeenCalled();
            expect(r.toolbar.anchor()).toEqual(clientBox(r, ghost));
            r.scene().pieceScreenBox.mockReturnValue(null);

            // Behind the lens: no anchor, and back on the next frame.
            const lens = yardToCanvas.getMockImplementation()!;
            yardToCanvas.mockImplementation(() => null);
            r.draw();
            expect(r.toolbar.setAnchor).toHaveBeenLastCalledWith(null);
            yardToCanvas.mockImplementation(lens);
            r.draw();
            expect(r.toolbar.anchor()).not.toBeNull();

            // The bar goes: the view takes its box down, and the chip is back over the crate.
            r.editor.heldDef.set(undefined);
            r.editor.cursor.set({ x: 1, y: 1 });
            r.toolbar.mode.set(null);
            r.draw();
            expect(r.toolbar.setAnchor).toHaveBeenLastCalledWith(null);
            expect(r.el.querySelector('.name-chip')).not.toBeNull();
        });

        it('takes the anchor down as the view goes', async () => {
            const r = await editing();
            r.toolbar.mode.set('selected');
            r.draw();
            expect(r.toolbar.anchor()).not.toBeNull();
            destroyCamp3dView(r);
            rig = undefined;
            expect(r.toolbar.setAnchor).toHaveBeenLastCalledWith(null);
            expect(r.toolbar.anchor()).toBeNull();
        });

        it("never publishes one walking, not even on the way out", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.toolbar.mode.set('selected');
            rig.draw();
            rig.draw();
            const { toolbar } = rig;
            destroyCamp3dView(rig);
            rig = undefined;
            expect(toolbar.setAnchor).not.toHaveBeenCalled();
        });
    });

    describe('the pointer', () => {
        it("a click aims the cursor empty-handed, and places the piece in hand where it lands", async () => {
            const r = await editing();
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'mouse', 35, 25));
            canvas.dispatchEvent(pointer('pointerup', 1, 'mouse', 35, 25));
            expect(r.editor.setCursor).toHaveBeenCalledWith({ x: 3, y: 2 });
            r.editor.heldDef.set(getFurnitureDef('crate'));
            canvas.dispatchEvent(pointer('pointerdown', 2, 'touch', 45, 15));
            canvas.dispatchEvent(pointer('pointerup', 2, 'touch', 45, 15));
            expect(r.editor.placeAt).toHaveBeenCalledWith({ x: 4, y: 1 });
        });

        it('a hover previews the piece in hand, or lights the piece pointed at; leaving lets it go', async () => {
            const r = await editing();
            const canvas = r.el.querySelector('canvas')!;
            r.editor.cursor.set({ x: 5, y: 4 });
            r.scene().pieceAt = { cell: { x: 1, y: 1 }, instanceId: 'crate-1' };
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 15, 15));
            TestBed.tick();
            expect(r.scene().setHighlight).toHaveBeenLastCalledWith('crate-1');
            canvas.dispatchEvent(pointer('pointerleave', 1, 'mouse', 15, 15));
            TestBed.tick();
            expect(r.scene().setHighlight).toHaveBeenLastCalledWith(null);
            r.editor.heldDef.set(getFurnitureDef('crate'));
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 25, 35));
            expect(r.editor.previewAt).toHaveBeenCalledWith({ x: 2, y: 3 });
        });

        it("a hover's cursor holds the camera, and a cursor a key moves gives it its follow back", async () => {
            const r = await editing();
            const scene = r.scene();
            r.editor.heldDef.set(getFurnitureDef('crate'));
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 35, 45));
            TestBed.tick();
            expect(scene.setCursor.mock.lastCall?.[0]?.cells).toMatchObject({ x: 3, y: 4 });
            expect(scene.setCursor.mock.lastCall?.[1]).toBe(true);
            r.editor.cursor.set({ x: 0, y: 4 });
            TestBed.tick();
            expect(scene.setCursor.mock.lastCall?.[0]?.cells).toMatchObject({ x: 0, y: 4 });
            expect(scene.setCursor.mock.lastCall?.[1]).toBe(false);
        });

        it('the ghost tracks a resting pointer as the yard moves under it, and the click lands on the ghost', async () => {
            const r = await editing();
            const scene = r.scene();
            r.editor.heldDef.set(getFurnitureDef('crate'));
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 35, 45));
            expect(r.editor.cursor()).toEqual({ x: 3, y: 4 });
            // A still camera writes nothing to the store, frame after frame.
            const ghost = r.editor.cursor();
            r.draw();
            r.draw();
            expect(r.editor.cursor()).toBe(ghost);
            // A turn or a zoom moves the yard a cell under the pointer: the
            // next drawn frame previews the cell now under it, with no pointermove.
            scene.pick.mockImplementation((rect, x, y) => ({ x: Math.floor((x - rect.left) / 10) + 1, y: Math.floor((y - rect.top) / 10) }));
            r.draw();
            expect(r.editor.cursor()).toEqual({ x: 4, y: 4 });
            canvas.dispatchEvent(pointer('pointerdown', 1, 'mouse', 35, 45, 1));
            canvas.dispatchEvent(pointer('pointerup', 1, 'mouse', 35, 45));
            expect(r.editor.placeAt).toHaveBeenCalledExactlyOnceWith({ x: 4, y: 4 });
        });

        it("never pulls a key's cursor back under a resting pointer, and stops tracking once the pointer leaves or presses", async () => {
            const r = await editing();
            const scene = r.scene();
            r.editor.heldDef.set(getFurnitureDef('crate'));
            const canvas = r.el.querySelector('canvas')!;
            const shift = (by: number) => scene.pick.mockImplementation((rect, x, y) => ({ x: Math.floor((x - rect.left) / 10) + by, y: Math.floor((y - rect.top) / 10) }));
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 35, 45));
            r.editor.cursor.set({ x: 1, y: 4 });
            shift(1);
            r.draw();
            expect(r.editor.cursor()).toEqual({ x: 1, y: 4 });

            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 25, 45));
            expect(r.editor.cursor()).toEqual({ x: 3, y: 4 });
            canvas.dispatchEvent(pointer('pointerleave', 1, 'mouse', 25, 45));
            shift(2);
            r.draw();
            expect(r.editor.cursor()).toEqual({ x: 3, y: 4 });

            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 25, 45));
            expect(r.editor.cursor()).toEqual({ x: 4, y: 4 });
            // A right press: its drag slides the camera under a moving pointer.
            const right = new MouseEvent('pointerdown', { bubbles: true, clientX: 25, clientY: 45, button: 2, buttons: 2 });
            Object.defineProperty(right, 'pointerId', { value: 2 });
            Object.defineProperty(right, 'pointerType', { value: 'mouse' });
            canvas.dispatchEvent(right);
            shift(3);
            r.draw();
            expect(r.editor.cursor()).toEqual({ x: 4, y: 4 });
        });

        it("Free placement drags the piece in hand and drops it where it is let go", async () => {
            const r = await editing();
            r.editor.heldDef.set(getFurnitureDef('crate'));
            r.editor.fineSteps.set(true);
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'mouse', 10, 10, 1));
            canvas.dispatchEvent(pointer('pointermove', 1, 'mouse', 25, 35, 1));
            expect(r.editor.previewAt).toHaveBeenLastCalledWith({ x: 2.5, y: 3.5 });
            canvas.dispatchEvent(pointer('pointerup', 1, 'mouse', 40, 20));
            expect(r.editor.placeAt).toHaveBeenCalledExactlyOnceWith({ x: 4, y: 2 });
        });

        it('does nothing while the docked editor is not driving input (a prompt over it)', async () => {
            const r = await editing();
            r.drivesInput.set(false);
            const canvas = r.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'mouse', 35, 25));
            canvas.dispatchEvent(pointer('pointerup', 1, 'mouse', 35, 25));
            expect(r.editor.setCursor).not.toHaveBeenCalled();
        });
    });

    describe('keys', () => {
        it("leaves the editor's keys to the docked editor and takes the camera's", async () => {
            const r = await editing();
            const camera = r.scene().stageCamera;
            const arrow = key('ArrowRight', 'ArrowRight');
            document.body.dispatchEvent(arrow);
            expect(arrow.defaultPrevented).toBe(false);
            const confirm = key('Enter', 'Enter');
            document.body.dispatchEvent(confirm);
            expect(confirm.defaultPrevented).toBe(false);
            const stop = camera.stop;
            const turn = key('.', 'Period');
            document.body.dispatchEvent(turn);
            expect(turn.defaultPrevented).toBe(true);
            expect(camera.stop).not.toBe(stop);
        });

        it('a camera key remapped onto an editor action stays the editor\'s', async () => {
            const r = await editing();
            r.bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, { keys: ['r'] });
            const stop = r.scene().stageCamera.stop;
            const rotate = key('r', 'KeyR');
            document.body.dispatchEvent(rotate);
            expect(rotate.defaultPrevented).toBe(false);
            expect(r.scene().stageCamera.stop).toBe(stop);
        });

        it('takes no key while the docked editor is not driving input', async () => {
            const r = await editing();
            r.drivesInput.set(false);
            const turn = key('.', 'Period');
            document.body.dispatchEvent(turn);
            expect(turn.defaultPrevented).toBe(false);
        });
    });

    describe('focus, names and framing (WCAG 2.2 AA)', () => {
        it("the canvas is ngx-ui's stage on its frame, in the tab order, and takes focus once the camp is up", async () => {
            const r = await editing();
            const canvas = r.el.querySelector('canvas')!;
            expect(canvas.classList.contains('lib-game-stage')).toBe(true);
            expect(canvas.parentElement!.classList.contains('lib-game-stage-frame')).toBe(true);
            expect(canvas.tabIndex).toBe(0);
            expect(document.activeElement).toBe(canvas);
            expect(r.el.classList.contains('editing')).toBe(true);
        });

        it('is named for the yard as it stands, and the name follows a placement', async () => {
            const r = await editing(enTranslation());
            const canvas = r.el.querySelector('canvas')!;
            const named = canvas.getAttribute('aria-label')!;
            // …then where the cursor is and what stands there (#4474 part 3:
            // the Cursor pane's last two lines are the canvas's name now).
            expect(named).toMatch(/^Yard in three dimensions, 6 by 5 squares\. Furniture: .+\. Residents: none\. Cursor at column \d+, row \d+\. Under the cursor: .+\.$/);
            r.editor.room.set({ ...EDITOR_YARD, placed: [] });
            r.fixture.detectChanges();
            const empty = 'Yard in three dimensions, 6 by 5 squares. Furniture: none. Residents: none. Cursor at column 2, row 2. Under the cursor: bare floor.';
            expect(canvas.getAttribute('aria-label')).toBe(empty);
            // A camera turn changes nothing the name says.
            r.el.querySelector<HTMLButtonElement>('button[aria-label="Turn camera right"]')!.click();
            r.draw();
            expect(canvas.getAttribute('aria-label')).toBe(empty);
        });

        it("a deed's lot is named by its sign, as the room editor view names it", async () => {
            const source = editorYardSource();
            rig = await renderCamp3dView({ translation: enTranslation(), editorSource: source });
            rig.editor.plotMode.set(true);
            rig.sceneLot.set({ slot: 1, sold: true, holder: 'Team Spark' });
            await rig.settle();
            expect(rig.el.querySelector('canvas')!.getAttribute('aria-label')).toMatch(/^Plot 2 in three dimensions, 6 by 5 squares\. Its sign reads “.*Team Spark.*”\./);
        });

        it("describes the editor's keys and the turns, and lists them in aria-keyshortcuts, from the bindings", async () => {
            const r = await editing(enTranslation());
            const canvas = r.el.querySelector('canvas')!;
            const description = r.el.querySelector(`#${canvas.getAttribute('aria-describedby')}`)!;
            expect(description.hasAttribute('hidden')).toBe(true);
            expect(description.textContent).toContain('Comma and Full stop turn the camera.');
            expect(description.textContent).toMatch(/^Aim with .+ or W A S D; Enter places\./);
            const shortcuts = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
            for (const token of ['ArrowUp', 'W', 'Enter', ',', '.', '=', '-', 'C', '?']) expect(shortcuts).toContain(token);
            // Editing, the walk's interact and 2D toggle are not this canvas's.
            expect(shortcuts).not.toContain('E');
            expect(shortcuts).not.toContain('J');
            r.bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { keys: ['['] });
            r.fixture.detectChanges();
            expect(canvas.getAttribute('aria-keyshortcuts')!.split(' ')).toContain('[');
            expect(description.textContent).toContain('[ and Full stop turn the camera.');
        });

        it('keeps every camera button on a desktop and the two turns on touch', async () => {
            const r = await editing(enTranslation());
            const names = () => [...r.el.querySelectorAll<HTMLButtonElement>('.stage-tools .tools button')].map(b => b.getAttribute('aria-label') ?? b.textContent?.trim());
            expect(names()).toEqual(['Turn camera left', 'Turn camera right', 'Zoom in', 'Zoom out', 'Recenter camera']);
            destroyCamp3dView(r);
            TestBed.resetTestingModule();
            rig = await renderCamp3dView({ translation: enTranslation(), editorSource: editorYardSource(), touch: true });
            await rig.settle();
            const touch = [...rig.el.querySelectorAll<HTMLButtonElement>('.stage-tools .tools button')].map(b => b.getAttribute('aria-label'));
            expect(touch).toEqual(['Turn camera left', 'Turn camera right']);
        });

        it("frames the yard in what the docked palette leaves (the .frame-area probe)", async () => {
            const source = editorYardSource();
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), editorSource: source });
            const rect = (width: number) => ({ width, height: 400, left: 0, top: 0, right: width, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
            vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(1000));
            vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLDivElement) {
                return rect(this.classList.contains('frame-area') ? 600 : 1000);
            });
            await rig.settle();
            expect(rig.el.querySelector('.frame-area')?.getAttribute('aria-hidden')).toBe('true');
            expect(rig.scene().setFrameInset).toHaveBeenLastCalledWith(expect.closeTo(0.4, 6));
            vi.restoreAllMocks();
        });
    });

    describe('the probe', () => {
        it('gains the editor state and cellToClient editing, and stays null walking', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            const r = await editing(enTranslation());
            r.draw();
            // The probe is its own chunk (`camp-3d-probe.ts`): it stands once that lands.
            await vi.waitFor(() => expect(api['camp3d']).toBeDefined());
            const probe = api['camp3d'] as {
                state(): { editing: boolean; editor: { drawn: unknown; cursor: unknown; pointed: unknown; name: string | null; toolbar: unknown } | null };
                cellToClient(x: number, y: number): { x: number; y: number } | null;
            };
            const state = probe.state();
            expect(state.editing).toBe(true);
            expect(state.editor).toMatchObject({ cursor: { x: 1, y: 1 }, pointed: null, drawn: { cursor: true } });
            expect(state.editor?.name).toBeTruthy();
            expect(state.editor?.toolbar).toBeNull();
            // The piece toolbar's anchor, once a bar stands (#4474).
            r.toolbar.mode.set('selected');
            r.draw();
            expect(probe.state().editor?.toolbar).toEqual(r.toolbar.anchor());
            expect(probe.state().editor?.toolbar).not.toBeNull();
            expect(probe.cellToClient(2, 3)).toEqual({ x: 25, y: 35 });
            expect(r.scene().cellToClient).toHaveBeenCalledWith(expect.anything(), { x: 2, y: 3 });
        });

        it('walking, its editor state and cellToClient are null', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            // The probe is its own chunk (`camp-3d-probe.ts`): it stands once that lands.
            await vi.waitFor(() => expect(api['camp3d']).toBeDefined());
            const probe = api['camp3d'] as { state(): { editing: boolean; editor: unknown }; cellToClient(x: number, y: number): unknown };
            expect(probe.state()).toMatchObject({ editing: false, editor: null });
            expect(probe.cellToClient(0, 0)).toBeNull();
            expect(rig.scene().setCursor).not.toHaveBeenCalled();
            expect(rig.scene().setHighlight).not.toHaveBeenCalled();
        });
    });

    it("Reduce Motion reaches the camp live, as it does walking (the camp's snaps)", async () => {
        const r = await editing();
        expect(r.scene().options.reducedMotion).toBe(false);
        (TestBed.inject(UiSettingsService).reduceMotion as WritableSignal<boolean>).set(true);
        TestBed.tick();
        expect(r.scene().setReducedMotion).toHaveBeenLastCalledWith(true);
    });
});
