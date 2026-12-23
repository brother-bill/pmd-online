import { Component, inject } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { FurnitureTransferRecovery } from '../../services/furniture-transfer.recovery';
import { HOME_3D_DEVICE } from '../../services/home-3d-capability';
import { Home3dOverlayService, type Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomeRendererPreferenceService } from '../../services/home-renderer-preference.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from '../../ui/home-3d/home-3d-overlay.component';
import { HomeEditorComponent } from '../../ui/home-editor/home-editor.component';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { FakeEditorPad, FakeHomeSave } from '../../../../../testing/home-editor-fakes';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { bindHome3dInput, home3dCameraKeyGate } from './home-3d-input';
import { HOME_3D_WORLD_PER_PX } from './home-3d-layout';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { home3dVisibleHalfWidth } from './home-3d-frame';
import { Home3dViewComponent } from './home-3d-view.component';

/**
 * The home in 3D, accessibility (ticket #1583, step 3): what a screen
 * reader and a keyboard player get from the room they now edit in.
 *
 * - **Names**: the canvas is an `img` named by the ROOM (and renamed as the
 *   room changes, never as the camera moves), described by the controls,
 *   with its keys in `aria-keyshortcuts`; every camera button has a name of
 *   its own, in a named group.
 * - **The live region**: placing, picking up and every refusal are spoken
 *   by ONE polite region, the docked editor's — the 2D copy under the
 *   surface goes quiet, or every line would be read twice.
 * - **The way out**: Escape steps out a layer at a time and then closes the
 *   editor; when a failure takes the surface down instead, focus lands on
 *   the 2D editor's "3D view" button.
 *
 * jsdom has no WebGL, so the view mounts into its "interrupted" state; the
 * canvas, its name and the camera buttons are drawn regardless, which is
 * the point — they are what a reader meets first.
 */

/** Keys back, with their params, so a name's ingredients can be read. */
async function configure() {
    const save = new FakeHomeSave();
    save.storage.push({ itemId: 'table', qty: 2, lockedQty: 0 });
    await TestBed.configureTestingModule({
        imports: [EditorHost, Home3dViewComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
            { provide: LibGamepadService, useValue: new FakeEditorPad() },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path, getBaseOverride: () => null } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: HOME_3D_DEVICE, useValue: () => null },
        ],
    }).compileComponents();
    const store = TestBed.inject(HomeEditorStore);
    const home3d = TestBed.inject(Home3dOverlayService);
    home3d.setForced(true);
    // Pinned: these start in the 2D editor and go up from there.
    TestBed.inject(HomeRendererPreferenceService).setRenderer('2d');
    await store.openEditor();
    return { store, home3d };
}

/**
 * The 2D editor and, while it is up, the surface with its docked copy — the
 * app's own arrangement (`base-ui-overlay` and `phaser-game.component.html`)
 * in one fixture, because TestBed clears an earlier fixture's root from the
 * document when it creates the next.
 */
@Component({
    standalone: true,
    imports: [HomeEditorComponent, Home3dOverlayComponent],
    template: `
        <app-home-editor class="flat" />
        @if (home3d.isOpen()) {
            <app-home-3d-overlay />
        }
    `,
})
class EditorHost {
    protected readonly home3d = inject(Home3dOverlayService);
}

describe('The home in 3D — accessibility', () => {
    let restoreDeferredMetadata: () => void;
    beforeAll(() => (restoreDeferredMetadata = skipDeferredMetadata(Home3dOverlayComponent)));
    afterAll(() => restoreDeferredMetadata());
    afterEach(() => TestBed.resetTestingModule());

    describe('names', () => {
        async function view() {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const ui = await configure();
            // The owner's room scene, which walk mode draws from: at home it
            // draws the editor's room (`PlotScene.viewRoom()`).
            ui.home3d.attachScene({ room: () => ui.store.room(), facts: () => ({ style: 'house', residents: [] }), frame: () => null });
            const fixture = TestBed.createComponent(Home3dViewComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            return { ...ui, fixture, el, canvas: el.querySelector('canvas')! };
        }

        afterEach(() => vi.restoreAllMocks());

        it('the canvas is a focusable img named for the room, with a SHORT description for a reader only', async () => {
            const { el, canvas } = await view();
            expect(canvas.getAttribute('role')).toBe('img');
            expect(canvas.tabIndex).toBe(0);
            expect(canvas.getAttribute('aria-label')).toContain('story.home.view3d.description');
            expect(canvas.getAttribute('aria-label')).toContain('story.home.room.');
            const described = canvas.getAttribute('aria-describedby')!;
            const description = el.querySelector(`#${described}`)!;
            expect(description.textContent?.trim()).toContain('story.home.view3d.controls-short');
            // Owner playtest 2026-10-07: the long controls sentence is the
            // Controls dialog's now, and nothing about them is on screen here.
            expect((description as HTMLElement).hidden).toBe(true);
            expect(description.textContent).toContain('"controls":"?"');
            expect(canvas.getAttribute('aria-keyshortcuts')!.split(' ')).toContain('?');
        });

        it("its name follows the room — a placed piece is in it — and never the camera", async () => {
            const { store, fixture, el, canvas } = await view();
            const before = canvas.getAttribute('aria-label');
            const described = () => el.querySelector('#home3d-controls')!.textContent;
            const description = described();
            // A zoom each way, a recentre and a slide: neither the name nor
            // the description moves with the camera.
            for (const command of ['zoomIn', 'zoomOut', 'zoomOut', 'recentre'] as const) {
                fixture.componentInstance.controls.press(command);
                fixture.detectChanges();
                expect(canvas.getAttribute('aria-label'), command).toBe(before);
                expect(described(), command).toBe(description);
            }
            fixture.componentInstance.camera.slide(0.5);
            fixture.detectChanges();
            expect(canvas.getAttribute('aria-label')).toBe(before);
            expect(described()).toBe(description);
            store.select('table');
            await store.placeAt({ x: 2, y: 2 });
            fixture.detectChanges();
            expect(canvas.getAttribute('aria-label')).not.toBe(before);
            expect(canvas.getAttribute('aria-label')).toContain('story.home.furniture.table');
        });

        it('lists the cursor and camera keys it answers to, and none of the editor\'s', async () => {
            const { canvas } = await view();
            const keys = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
            for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'W', 'A', 'S', 'D', 'Enter']) {
                expect(keys).toContain(key);
            }
            // The camera's own actions: minus / equals and C by default.
            for (const key of ['-', '=', 'C']) expect(keys).toContain(key);
            // Q/E are the panes and R turns the piece: not the canvas's. Z / X
            // looked left and right before the camera stopped turning.
            for (const key of ['Q', 'E', 'R', 'Z', 'X']) expect(keys).not.toContain(key);
        });

        it('a remap re-labels the shortcuts and the description', async () => {
            const { fixture, el, canvas } = await view();
            const bindings = TestBed.inject(InputBindingsService);
            bindings.setBinding(INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { keys: ['k'] });
            bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, { keys: ['p'] });
            fixture.detectChanges();
            const keys = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
            expect(keys).toContain('K');
            expect(keys).not.toContain('C');
            expect(el.querySelector('#home3d-controls')?.textContent).toContain('"place":"P"');
        });

        it('walk mode names the leader and prompt without a second announcement or a camera-dependent name', async () => {
            const { fixture, el, canvas } = await view();
            fixture.componentRef.setInput('walk', true);
            const component = fixture.componentInstance as unknown as {
                updateWalkFrame(frame: Home3dRoomFrame | null): void;
                scene: { cameraState(): { x: number; y: number; z: number }; dispose(): void; setCursor(): void } | null;
                cameraFrame(dt: number): unknown;
                aspect: number;
            };
            const leader = { species: 'Pikachu', variant: {}, x: 32, y: 48, dir: 'down' as const, moving: false, running: false, sitting: false };
            const frame: Home3dRoomFrame = { roomId: 'main', leader, residents: [], ghosts: [], prompt: { text: '[E] Crafting Table', x: 48, y: 48 } };
            // A camera boundary, without requiring WebGL in jsdom.
            component.scene = { cameraState: () => ({ x: 0, y: 4, z: 5 }), dispose: vi.fn(), setCursor: vi.fn() };
            Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 800 });
            Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 600 });
            component.updateWalkFrame(frame);
            fixture.detectChanges();
            const name = canvas.getAttribute('aria-label');
            expect(name).toContain('"x":3,"y":4');
            expect(name).toContain('[E] Crafting Table');
            const chip = el.querySelector<HTMLElement>('.prompt-chip')!;
            // The words without the bracket; the key is its own glyph (a key cap on keys).
            expect(chip.querySelector('.words')?.textContent).toBe('Crafting Table');
            expect(chip.querySelector('lib-game-glyph')?.textContent?.trim()).toBe('E');
            expect(chip.getAttribute('aria-hidden')).toBe('true');
            expect(chip.hasAttribute('aria-live')).toBe(false);
            expect(chip.hasAttribute('role')).toBe(false);
            expect(canvas.tabIndex).toBe(-1);
            const left = chip.style.left;
            component.scene = { cameraState: () => ({ x: 2, y: 4, z: 5 }), dispose: vi.fn(), setCursor: vi.fn() };
            component.updateWalkFrame(frame);
            fixture.detectChanges();
            expect(chip.style.left).not.toBe(left);
            expect(canvas.getAttribute('aria-label')).toBe(name);
            component.updateWalkFrame({ ...frame, prompt: null });
            fixture.detectChanges();
            expect(el.querySelector('.prompt-chip')).toBeNull();
            expect(canvas.getAttribute('aria-label')).not.toContain('[E] Crafting Table');
            component.updateWalkFrame(null);
            fixture.detectChanges();
            expect(canvas.getAttribute('aria-label')).not.toContain('walk-position');
            component.scene = null;
        });

        it('the name chip over the piece under the cursor is aria-hidden, and nothing new is announced', async () => {
            const { store, fixture, el, canvas } = await view();
            const component = fixture.componentInstance as unknown as {
                updateNameChip(): void;
                scene: { toCanvas(): { x: number; y: number }; dispose(): void; setCursor(): void; setHighlight(): void; showRoom(): void } | null;
            };
            // A camera boundary, without requiring WebGL in jsdom.
            component.scene = { toCanvas: () => ({ x: 120, y: 80 }), dispose: vi.fn(), setCursor: vi.fn(), setHighlight: vi.fn(), showRoom: vi.fn() };
            const speaking = () => Array.from(el.querySelectorAll('[aria-live], [role="status"], [role="log"], [role="alert"]'));
            const before = speaking();
            store.select('table');
            expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
            store.cancelHeld();
            fixture.detectChanges();
            const said = store.announcement();
            const name = canvas.getAttribute('aria-label');
            // Empty hands, on the table: the chip names it.
            store.setCursor({ x: 3, y: 3 });
            component.updateNameChip();
            fixture.detectChanges();
            const chip = el.querySelector<HTMLElement>('.name-chip')!;
            expect(chip.textContent?.trim()).toBe('story.home.furniture.table');
            expect(chip.getAttribute('aria-hidden')).toBe('true');
            expect(chip.hasAttribute('aria-live')).toBe(false);
            expect(chip.hasAttribute('role')).toBe(false);
            // The canvas's name says it already (#4474 part 3: "Under the
            // cursor"); nothing here speaks, and the chip is its twin.
            expect(speaking()).toEqual(before);
            expect(store.announcement()).toBe(said);
            expect(canvas.getAttribute('aria-label')).not.toBe(name);
            expect(canvas.getAttribute('aria-label')).toContain('story.home.editor.under-cursor');
            // Off the piece, the chip goes, and still nothing is said.
            store.setCursor({ x: 6, y: 4 });
            component.updateNameChip();
            fixture.detectChanges();
            expect(el.querySelector('.name-chip')).toBeNull();
            expect(store.announcement()).toBe(said);
            expect(canvas.getAttribute('aria-label')).toContain('story.home.editor.under-cursor-empty');
            component.scene = null;
        });

        it('walk movement keys reach window and Tab keeps its browser action', async () => {
            const { fixture, canvas } = await view();
            fixture.componentRef.setInput('walk', true);
            fixture.detectChanges();
            const bindings = TestBed.inject(InputBindingsService);
            const unbind = bindHome3dInput(canvas, fixture.componentInstance.controls, home3dCameraKeyGate(bindings, () => true));
            const received = vi.fn();
            window.addEventListener('keydown', received);
            try {
                for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'Tab']) {
                    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                    canvas.dispatchEvent(event);
                    expect(event.defaultPrevented).toBe(false);
                    expect(received).toHaveBeenLastCalledWith(event);
                }
            } finally {
                window.removeEventListener('keydown', received);
                unbind();
            }
        });

        it('the view wires reduced motion to a snapping walk follow', async () => {
            const { fixture, store } = await view();
            fixture.componentRef.setInput('walk', true);
            TestBed.inject(UiSettingsService).setReduceMotion(true);
            fixture.detectChanges();
            const frame = { leader: { x: 10000 } } as Home3dRoomFrame;
            const component = fixture.componentInstance as unknown as { cameraFrame(dt: number, frame: Home3dRoomFrame | null): { dist: number }; frameAspect: number };
            component.frameAspect = 0.1;
            const pose = component.cameraFrame(0.01, frame);
            const halfWidth = store.room()!.w * HOME_3D.cellWorld / 2;
            const visible = home3dVisibleHalfWidth(pose.dist, component.frameAspect);
            expect(fixture.componentInstance.camera.followX).toBeCloseTo(halfWidth - visible, 12);
            expect(frame.leader.x * HOME_3D_WORLD_PER_PX).toBeGreaterThan(halfWidth);
        });

        it('walk mode has the same camera: zoom and recentre buttons, and Z / X are not its shortcuts', async () => {
            const { fixture, el, canvas } = await view();
            fixture.componentRef.setInput('walk', true);
            fixture.detectChanges();
            const names = Array.from(el.querySelectorAll('.stage-tools button')).map(button => button.getAttribute('aria-label') ?? button.textContent!.trim());
            expect(names).toEqual([
                'story.home.view3d.camera.zoom-in',
                'story.home.view3d.camera.zoom-out',
                'story.home.view3d.recentre',
            ]);
            const keys = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
            for (const key of ['-', '=', 'C']) expect(keys).toContain(key);
            for (const key of ['Z', 'X']) expect(keys).not.toContain(key);
        });

        it('every camera button has a name of its own, in a named group', async () => {
            const { el } = await view();
            const group = el.querySelector('.stage-tools')!;
            expect(group.getAttribute('role')).toBe('group');
            expect(group.getAttribute('aria-label')).toBe('story.home.view3d.camera.label');
            const buttons = Array.from(group.querySelectorAll('button'));
            const names = buttons.map(button => button.getAttribute('aria-label') ?? button.textContent!.trim());
            // Zoom and recentre only: no look, no Plan or Stage view (owner playtest 2026-10-27).
            expect(names).toEqual([
                'story.home.view3d.camera.zoom-in',
                'story.home.view3d.camera.zoom-out',
                'story.home.view3d.recentre',
            ]);
            for (const name of names) expect(name).toMatch(/^story\.home\.view3d\./);
            expect(new Set(names).size).toBe(names.length);
            for (const button of buttons) expect(button.type).toBe('button');
        });

        it('a renderer that cannot start says so as an alert, with one button', async () => {
            const { el } = await view();
            const alert = el.querySelector('[role="alert"]');
            expect(alert?.textContent).toContain('story.home.view3d.fallback');
            expect(alert?.querySelector('button')?.textContent?.trim()).toBe('story.home.view3d.fallback-dismiss');
        });
    });

    describe('the live region and the way out', () => {
        async function both() {
            const ui = await configure();
            const fixture = TestBed.createComponent(EditorHost);
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            return {
                ...ui,
                fixture,
                /** The 2D copy, over the canvas. */
                flatEl: el.querySelector<HTMLElement>('.flat')!,
                /** The surface, while it is up. */
                surfaceEl: () => el.querySelector<HTMLElement>('app-home-3d-overlay'),
            };
        }

        async function open3d(ui: Awaited<ReturnType<typeof both>>) {
            void ui.home3d.show3d();
            ui.fixture.detectChanges();
            await ui.fixture.whenStable();
            ui.fixture.detectChanges();
            return ui.surfaceEl()!;
        }

        /** The editor's own line — what it did or refused (the list's page counter is another region). */
        const live = (root: HTMLElement) => Array.from(root.querySelectorAll('.announce'));

        it('one polite region speaks while the 3D view is up: the docked one', async () => {
            const ui = await both();
            expect(live(ui.flatEl).map(region => region.getAttribute('aria-live'))).toEqual(['polite']);
            const surfaceEl = await open3d(ui);
            const docked = live(surfaceEl);
            expect(docked.map(region => region.getAttribute('aria-live'))).toEqual(['polite']);
            expect(docked[0].getAttribute('role')).toBe('status');
            expect(live(ui.flatEl).map(region => region.getAttribute('aria-live'))).toEqual(['off']);
            expect(live(ui.flatEl)[0].getAttribute('role')).toBeNull();
        });

        it('a placement, a pick-up and a refusal are each spoken there', async () => {
            const ui = await both();
            const surfaceEl = await open3d(ui);
            const said = () => {
                ui.fixture.detectChanges();
                return live(surfaceEl)[0].textContent!.trim();
            };
            ui.store.select('table');
            expect(await ui.store.placeAt({ x: 2, y: 2 })).toBe(true);
            expect(said()).toContain('story.home.editor.placed');
            expect(await ui.store.placeAt({ x: 40, y: 2 })).toBe(false);
            expect(said()).toContain('story.home.editor.blocked.');
            expect(ui.store.announcement()?.tone).toBe('refusal');
            ui.store.setCursor({ x: 2, y: 2 });
            expect(await ui.store.putAway()).toBe(true);
            expect(said()).toContain('story.home.editor.picked-up');
        });

        it('Escape puts the piece in hand back, then closes the editor and the surface with it', async () => {
            const ui = await both();
            const surfaceEl = await open3d(ui);
            expect(surfaceEl.contains(document.activeElement)).toBe(true);
            ui.store.select('table');
            const escape = () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            escape();
            expect(ui.store.heldFurnitureId()).toBeNull();
            expect(ui.store.open()).toBe(true);
            escape();
            expect(ui.store.open()).toBe(false);
            ui.fixture.detectChanges();
            await ui.fixture.whenStable();
            ui.fixture.detectChanges();
            expect(ui.surfaceEl()).toBeNull();
        });

        it('a failure that takes the surface down returns focus to the 2D editor\'s "3D view" button', async () => {
            const ui = await both();
            const button = ui.flatEl.querySelector<HTMLButtonElement>('.view-3d')!;
            button.focus();
            const surfaceEl = await open3d(ui);
            expect(surfaceEl.contains(document.activeElement)).toBe(true);
            void ui.home3d.close();
            ui.fixture.detectChanges();
            expect(ui.surfaceEl()).toBeNull();
            expect(document.activeElement).toBe(button);
            expect(ui.store.open()).toBe(true);
        });
    });
});
