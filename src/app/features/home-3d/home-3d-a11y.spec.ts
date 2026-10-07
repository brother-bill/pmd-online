import { Component, inject } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../core/services/asset.service';
import { FurnitureTransferRecovery } from '../../core/services/home/furniture-transfer.recovery';
import { HOME_3D_DEVICE } from '../../core/services/home/home-3d-capability';
import { Home3dOverlayService } from '../../core/services/home/home-3d-overlay.service';
import { HomeEditorStore } from '../../core/services/home/home-editor.store';
import { HOME_RENDERER_STORAGE_KEY } from '../../core/services/home/home-renderer-preference.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { SyncService } from '../../core/services/sync/sync.service';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from '../../shared/components/overlays/home-3d/home-3d-overlay.component';
import { HomeEditorComponent } from '../../shared/components/overlays/home-editor/home-editor.component';
import { SheetLoaderService } from '../../shared/lib/dungeon/sheets/sheet-loader.service';
import { skipDeferredMetadata } from '../../../testing/deferred-metadata';
import { FakeEditorPad, FakeHomeSave } from '../../../testing/home-editor-fakes';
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
 * - **Focus return**: Escape goes back to 2D, the editor still open, and
 *   focus lands on the "3D view" button it left from.
 *
 * jsdom has no WebGL, so the view mounts into its "interrupted" state; the
 * canvas, its name and the camera buttons are drawn regardless, which is
 * the point — they are what a reader meets first.
 */

/** Keys back, with their params, so a name's ingredients can be read. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
};

async function configure() {
    // A player who chose 2D: these start in the 2D editor and switch by its
    // toggle. With nothing stored the editor would open straight into 3D.
    localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '2d');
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
            { provide: TranslationService, useValue: transStub },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: HOME_3D_DEVICE, useValue: () => null },
        ],
    }).compileComponents();
    const store = TestBed.inject(HomeEditorStore);
    const home3d = TestBed.inject(Home3dOverlayService);
    home3d.setForced(true);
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
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });

    describe('names', () => {
        async function view() {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const ui = await configure();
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
            const { store, fixture, canvas } = await view();
            const before = canvas.getAttribute('aria-label');
            fixture.componentInstance.controls.press('turnLeft');
            fixture.detectChanges();
            expect(canvas.getAttribute('aria-label')).toBe(before);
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
            // The camera's own actions: Z / X, minus / equals, C by default.
            for (const key of ['Z', 'X', '-', '=', 'C']) expect(keys).toContain(key);
            // Q/E are the panes and R turns the piece: not the canvas's.
            for (const key of ['Q', 'E', 'R']) expect(keys).not.toContain(key);
        });

        it('a remap re-labels the shortcuts and the description', async () => {
            const { fixture, el, canvas } = await view();
            const bindings = TestBed.inject(InputBindingsService);
            bindings.setBinding(INPUT_ACTIONS.HOME_CAMERA_LEFT, { keys: ['k'] });
            bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, { keys: ['p'] });
            fixture.detectChanges();
            const keys = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
            expect(keys).toContain('K');
            expect(keys).not.toContain('Z');
            expect(el.querySelector('#home3d-controls')?.textContent).toContain('"place":"P"');
        });

        it('every camera button has a name of its own, in a named group', async () => {
            const { el } = await view();
            const group = el.querySelector('.stage-tools')!;
            expect(group.getAttribute('role')).toBe('group');
            expect(group.getAttribute('aria-label')).toBe('story.home.view3d.camera.label');
            const buttons = Array.from(group.querySelectorAll('button'));
            expect(buttons.length).toBe(7);
            const names = buttons.map(button => button.getAttribute('aria-label') ?? button.textContent!.trim());
            for (const name of names) expect(name).toMatch(/^story\.home\.view3d\./);
            expect(new Set(names).size).toBe(names.length);
            for (const button of buttons) expect(button.type).toBe('button');
        });

        it('a renderer that cannot start says so as an alert, with the way back', async () => {
            const { el } = await view();
            const alert = el.querySelector('[role="alert"]');
            expect(alert?.textContent).toContain('story.home.view3d.interrupted');
            expect(alert?.querySelector('button')?.textContent?.trim()).toBe('story.home.view3d.to-2d');
        });
    });

    describe('the live region and focus return', () => {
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
            expect(await ui.store.pickUp()).toBe(true);
            expect(said()).toContain('story.home.editor.picked-up');
        });

        it('Escape goes back to 2D with the editor open, and focus returns to the "3D view" button', async () => {
            const ui = await both();
            const toggle = ui.flatEl.querySelector<HTMLButtonElement>('.view-3d')!;
            expect(toggle).not.toBeNull();
            toggle.focus();
            const surfaceEl = await open3d(ui);
            expect(surfaceEl.contains(document.activeElement)).toBe(true);
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            expect(ui.home3d.isOpen()).toBe(false);
            // The host's @if takes the surface down on the next check, as the app's does.
            ui.fixture.detectChanges();
            expect(ui.surfaceEl()).toBeNull();
            expect(document.activeElement).toBe(toggle);
            expect(ui.store.open()).toBe(true);
        });
    });
});
