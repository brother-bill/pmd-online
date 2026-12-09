import { InputDeviceService, padGlyph } from '../../../../core/services/input/input-device.service';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Provider } from '@angular/core';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { LibGamepadService, LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeEditorStore } from '../../services/home-editor.store';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { FurnitureTransferRecovery } from '../../services/furniture-transfer.recovery';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { AssetService } from '../../../../core/services/asset.service';
import { HomeEditorComponent } from './home-editor.component';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FURNITURE_SETS } from '../../config/furniture-sets.config';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from '../../services/home-3d-capability';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import type { PlotFacts, PlotSceneSource } from '../../services/camp-3d-walk.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from '../../services/home-renderer-preference.service';
import { FakeHomeSave as FakeSave, FakeEditorPad as FakePad } from '../../../../../testing/home-editor-fakes';
import { CONTROLS_DIALOG } from '../../../../core/dialogs/controls.dialog';
import {
    HOME_EDITOR_CONTROLS_HINT_KEY,
    HomeEditorControlsHintService,
} from '../../services/home-editor-controls-hint.service';
import { enText } from '../../../../../testing/en-pack';
import { startPmdApiServer, type PmdApiAnswer } from '../../../../../testing/pmd-api-testing';
import { Component, signal } from '@angular/core';
import { View3dPhoneService } from '../../services/view-3d-phone.service';
import { NgSwitch, NgSwitchCase } from '@angular/common';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { HomeVisitStore } from '../../services/home-visit.store';
import { home3dTap } from '../../view-3d/home/home-3d-input';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { FRIEND_PLOT_LOT } from '../../config/friend-plots';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';

/**
 * The editor's palette used to have exactly ONE route into
 * `HomeEditorStore.select()` — a `(click)` on the row — while the component
 * swallowed Tab at document level, so a keyboard or pad player could move the
 * cursor, rotate, pick up and undo but could never put anything down
 * (WCAG 2.1.1 Keyboard, 2.1.2 No Keyboard Trap).
 *
 * These are therefore deliberately NOT click tests: a test that clicks proves
 * nothing about that bug. Everything below drives the real component through
 * `document` keydowns and through the gamepad's own event stream.
 *
 * The second half of the file is the input-bindings half: every key and every
 * button the editor answers to comes out of `InputBindingsService`, so a
 * player who remapped one is driving the screen they remapped, not the
 * defaults somebody typed into a `case` label.
 */

/** Echoes the key back, so assertions read the KEY and never English prose. */
const fakeTranslate = { instant: (key: string) => key };

interface SetupOptions {
    /** Remap before the component is built, as a stored preference would. */
    remap?: (bindings: InputBindingsService) => void;
    /** Leave the editor closed — for the "open it by pad" tests. */
    open?: boolean;
    /** The house's tier; 3 is the first with a second room. */
    tier?: number;
    /** Extra providers — the 3D toggle's device gate, say. */
    providers?: Provider[];
}

async function setup(stocked: { itemId: string; qty: number }[] = [], options: SetupOptions = {}) {
    const save = new FakeSave();
    for (const row of stocked) save.storage.push({ ...row, lockedQty: 0 });
    if (options.tier !== undefined) save.home = { ...save.home, tier: options.tier };
    const pad = new FakePad();

    TestBed.configureTestingModule({
        imports: [HomeEditorComponent],
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
            { provide: LibGamepadService, useValue: pad },
            { provide: TranslationService, useValue: fakeTranslate },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), openDialog: vi.fn() } },
            { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            ...(options.providers ?? []),
        ],
    });

    const store = TestBed.inject(HomeEditorStore);
    const bindings = TestBed.inject(InputBindingsService);
    options.remap?.(bindings);
    const fixture = TestBed.createComponent(HomeEditorComponent);
    fixture.detectChanges();
    if (options.open !== false) {
        await store.openEditor();
        fixture.detectChanges();
    }

    const root: HTMLElement = fixture.nativeElement;
    return {
        fixture,
        store,
        save,
        pad,
        bindings,
        rows: () => Array.from(root.querySelectorAll<HTMLButtonElement>('.row-button')),
        /** A keydown the way a browser sends one: at the focused element. */
        press(key: string, options: KeyboardEventInit = {}) {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
                ...options,
            });
            target.dispatchEvent(event);
            fixture.detectChanges();
            return event;
        },
    };
}

/** The HUD dock beside the editor (#3112): the house's Decorate and Residents render in it. */
function mountDock() {
    const dock = TestBed.createComponent(HudDockComponent);
    dock.detectChanges();
    return { root: dock.nativeElement as HTMLElement, sync: () => dock.detectChanges() };
}

/** The footer legend, one normalised "glyph label" string per entry. */
function legendOf(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('.legend-entry')).map(entry =>
        (entry.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
}


/**
 * What the player is looking at (#4474 part 3): the Bag's tab while the
 * drawer is open, or 'cursor' — the room — while it is shut. The Cursor
 * pane is gone; the specs below still name the room that way.
 */
type ViewPane = 'cursor' | 'palette' | 'swatches' | 'sets';

function paneOf(fixture: ComponentFixture<HomeEditorComponent>): ViewPane {
    const store = TestBed.inject(HomeEditorStore);
    return store.bagOpen() ? fixture.componentInstance['activeTab']() : 'cursor';
}

/** Shut the Bag ('cursor'), or open it on a tab, without moving focus on purpose. */
function setPane(fixture: ComponentFixture<HomeEditorComponent>, pane: ViewPane): void {
    const store = TestBed.inject(HomeEditorStore);
    if (pane === 'cursor') {
        store.closeBag();
    } else {
        fixture.componentInstance['activeTab'].set(pane);
        store.openBag();
    }
    fixture.detectChanges();
}

/** As the player gets there: shut the Bag for the room, or open it on a tab with focus in its list. */
function showPane(fixture: ComponentFixture<HomeEditorComponent>, pane: ViewPane): void {
    const store = TestBed.inject(HomeEditorStore);
    if (pane === 'cursor') {
        store.closeBag();
    } else {
        store.openBag();
        fixture.componentInstance['showTab'](pane);
    }
    fixture.detectChanges();
}

/**
 * The piece toolbar over the 2D room (#4474 part 3), as the plot scene
 * draws it: a view attached and an anchor published. Every verb the
 * footer's row used to hold is one of its buttons.
 */
function drawBar(ui: { fixture: ComponentFixture<HomeEditorComponent> }) {
    const bar = TestBed.inject(HomePieceToolbarService);
    bar.attachView();
    bar.setAnchor({ left: 100, top: 80, right: 140, bottom: 120 });
    ui.fixture.detectChanges();
    return bar;
}

/** One of the 2D bar's buttons, by verb. */
function barButton(root: HTMLElement, id: string): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>(`app-home-piece-toolbar.piece-toolbar-2d [data-item="${id}"]`)!;
}

afterEach(() => {
    TestBed.resetTestingModule();
    // A remap is persisted, and specs share a worker: leaving one behind
    // would hand the next spec file somebody else's controls.
    localStorage.removeItem('pmd:input-bindings');
});

describe('HomeEditorComponent — the palette without a mouse (WCAG 2.1.1)', () => {
    it('selects a piece and places it with keys alone', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        expect(ui.store.heldFurnitureId()).toBeNull();

        // Down walks the palette (the open pane) and takes focus with it, so
        // a screen reader reads the row it lands on.
        ui.press('ArrowDown');
        expect(document.activeElement).toBe(ui.rows()[0]);

        // Enter on the highlighted row is the route that did not exist — and
        // it carries the piece to the cursor pane, focus and all.
        ui.press('Enter');
        expect(ui.store.heldFurnitureId()).toBe('table');
        expect(paneOf(ui.fixture)).toBe('cursor');

        // Arrows to aim, Enter to put it down.
        ui.press('ArrowDown');
        ui.press('ArrowRight');
        const cursor = ui.store.cursor();
        expect(cursor).toEqual({ x: 2, y: 2 });

        ui.press('Enter');
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));

        expect(ui.store.room()!.placed).toMatchObject([
            { furnitureId: 'table', x: 2, y: 2 },
        ]);
        expect(await ui.save.getStorage()).toEqual([]);
    });

    it('selects a piece and places it with the gamepad alone', async () => {
        const ui = await setup([{ itemId: 'pot', qty: 1 }]);

        ui.pad.press(LibGamepadButton.DPAD_DOWN); // walk the palette
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.A); // A takes the row…
        expect(ui.store.heldFurnitureId()).toBe('pot');
        ui.fixture.detectChanges();
        // …and carries it to the room: no second button to find first.
        expect(paneOf(ui.fixture)).toBe('cursor');

        ui.pad.press(LibGamepadButton.DPAD_RIGHT);
        ui.pad.press(LibGamepadButton.A); // A now means "place"
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));

        expect(ui.store.room()!.placed).toMatchObject([{ furnitureId: 'pot', x: 2, y: 1 }]);
    });

    it('leaves Tab to the browser instead of trapping it (WCAG 2.1.2)', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const pane = paneOf(ui.fixture);

        const event = ui.press('Tab');

        // Not swallowed, and not repurposed: the browser still gets it.
        expect(event.defaultPrevented).toBe(false);
        expect(paneOf(ui.fixture)).toBe(pane);
    });

    it('keeps one tab stop in the palette and moves it with the arrows', async () => {
        const ui = await setup([
            { itemId: 'table', qty: 1 },
            { itemId: 'bed', qty: 1 },
        ]);
        expect(ui.rows()).toHaveLength(2);
        expect(ui.rows().filter(r => r.getAttribute('tabindex') === '0')).toHaveLength(1);

        // The first press enters the list at the highlighted row rather than
        // skipping it; after that, each press steps.
        ui.press('ArrowDown');
        expect(ui.rows()[0].getAttribute('tabindex')).toBe('0');

        ui.press('ArrowDown');
        expect(ui.rows()[1].getAttribute('tabindex')).toBe('0');
        expect(ui.rows()[0].getAttribute('tabindex')).toBe('-1');

        // …and CLAMPS at the end rather than wrapping (doc 29 §3.2). The
        // palette is a windowed list now, so a wrap would teleport the window
        // with no visual continuity and make "▲ is hidden" and "Up goes to
        // the bottom" true at the same time.
        ui.press('ArrowDown');
        expect(ui.rows()[1].getAttribute('tabindex')).toBe('0');
    });

    /**
     * The retro-list migration (doc 29 §7b). The palette was a
     * free-scrolling list with a roving index of its own; it windows its rows
     * now, with the directive owning the cursor and this overlay still owning
     * the input (it sits over the Phaser canvas and cannot use the dialog
     * walk).
     */
    it('windows the palette: absolute set positions, a rail, no scroller', async () => {
        const ui = await setup([
            { itemId: 'table', qty: 1 },
            { itemId: 'bed', qty: 1 },
        ]);
        const el = ui.fixture.nativeElement as HTMLElement;
        const items = el.querySelectorAll('.rows li');
        expect(items[0].getAttribute('aria-posinset')).toBe('1');
        expect(items[0].getAttribute('aria-setsize')).toBe('2');
        expect(el.querySelector('app-pmd-cursor-rail')).not.toBeNull();
        expect(el.querySelector('.rows')!.getAttribute('role')).toBe('list');
    });

    /**
     * `arrowsOut="pass"`: this list is not in a dialog, so there is no
     * `DialogService.walkFocus` to hand Left/Right to — consuming them would
     * take the placement cursor's controls away rather than give one back.
     */
    it('leaves Left/Right to the overlay, which steers the placement cursor', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.press('ArrowDown'); // enter the list, so focus is on a row
        ui.press('Enter'); // take the piece
        ui.press('ArrowRight');
        expect(ui.store.cursor()).toEqual({ x: 2, y: 1 });
    });

    it('does not double-fire when the player has tabbed to a footer button', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const done = Array.from(
            (ui.fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
                '.action',
            ),
        ).at(-1)!;
        done.focus();

        const event = ui.press('Enter');

        // The focused button owns Enter; the overlay must keep its hands off
        // so the row is not also selected behind the player's back.
        expect(event.defaultPrevented).toBe(false);
        expect(ui.store.heldFurnitureId()).toBeNull();
    });

    it('draws no touch d-pad: a tap aims, places and selects (#4474 part 3)', async () => {
        TestBed.resetTestingModule();
        const save = new FakeSave();
        const pad = new FakePad();
        TestBed.configureTestingModule({
            imports: [HomeEditorComponent],
            providers: [
                HomeEditorStore,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
                { provide: LibGamepadService, useValue: pad },
                { provide: TranslationService, useValue: fakeTranslate },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), openDialog: vi.fn() } },
                { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                { provide: InputDeviceService, useFactory: () => {
                    const input = new InputDeviceService();
                    input.use('touch');
                    return input;
                } },
            ],
        });
        const store = TestBed.inject(HomeEditorStore);
        const fixture = TestBed.createComponent(HomeEditorComponent);
        fixture.detectChanges();
        await store.openEditor();
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        expect(root.querySelector('.touch-dpad')).toBeNull();
        // …and no verb row: Rotate, Free, Place/Lift, Put away and Undo are
        // the piece toolbar's (home-piece-toolbar.component.spec.ts).
        expect(root.querySelector('.actions')).toBeNull();
        for (const verb of ['rotate', 'free', 'place', 'lift', 'put-away', 'undo']) {
            expect(root.textContent, verb).not.toContain(`story.home.editor.action.${verb}`);
        }
    });

    it('never leaves a role="option" owning a button', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const options = (ui.fixture.nativeElement as HTMLElement).querySelectorAll(
            '[role="option"]',
        );
        expect(options).toHaveLength(0);
        // The held piece is a pressed toggle instead, which a button may be
        // (the take shuts the Bag; the Bag button opens it again).
        ui.store.select('table');
        setPane(ui.fixture, 'palette');
        expect(ui.rows()[0].getAttribute('aria-pressed')).toBe('true');
    });
});

/**
 * Playtest 2026-09-12, the owner's own session: "How to decorate? hard to
 * distinguish things".
 *
 * Two separate failures, both fixed in the view rather than the store:
 *
 * - The editor OPENS on the palette, and the only control list lived on the
 *   cursor pane — a pane you reach by pressing a key nothing had told you
 *   about. So "how" was reachable only by already knowing how.
 * - Which row was in hand, and which piece the cursor was standing on, were
 *   carried by a blue tint and by nothing at all respectively. "Pick up"
 *   acted on an object the player could not name.
 *
 * Rendered against the REAL en.json — the key-echoing stub the specs above
 * use would pass with every one of these strings deleted from the file.
 */
const realTranslate = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = enText(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        );
    },
};

async function setupWithEnglish(
    stocked: { itemId: string; qty: number }[] = [],
    home?: Record<string, unknown>,
) {
    const save = new FakeSave();
    for (const row of stocked) save.storage.push({ ...row, lockedQty: 0 });
    if (home) save.home = home;
    TestBed.configureTestingModule({
        imports: [HomeEditorComponent],
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
            { provide: LibGamepadService, useValue: new FakePad() },
            { provide: TranslationService, useValue: realTranslate },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), openDialog: vi.fn() } },
            { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        ],
    });
    const store = TestBed.inject(HomeEditorStore);
    const fixture = TestBed.createComponent(HomeEditorComponent);
    fixture.detectChanges();
    await store.openEditor();
    fixture.detectChanges();
    return {
        fixture,
        store,
        save,
        root: fixture.nativeElement as HTMLElement,
        sync: () => fixture.detectChanges(),
    };
}

describe('HomeEditorComponent — "how to decorate?" (playtest 2026-09-12)', () => {
    it('re-labels the Controls cap and the reader\'s legend at once for pad, keyboard remaps and touch', async () => {
        const ui = await setupWithEnglish();
        const input = TestBed.inject(InputDeviceService);
        const cap = () => ui.root.querySelector('.controls-button .glyph')?.textContent?.trim();
        input.use('gamepad');
        ui.sync();
        expect(legendOf(ui.root)).toContain('Ⓐ Take');
        expect(cap()).toBe(input.binding(INPUT_ACTIONS.HOME_CONTROLS));
        input.use('keyboard');
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.HOME_CONFIRM, { keys: ['k'] });
        ui.sync();
        expect(legendOf(ui.root)).toContain('K Take');
        expect(cap()).toBe('?');
        input.use('touch');
        ui.sync();
        // A finger has no key: the cap is the help mark, the tip says "tap".
        expect(cap()).toBe('?');
        expect(ui.root.querySelector('.controls-hint')?.textContent).toContain(
            enText('story.home.editor.controls-hint-touch'),
        );
        // No d-pad: a tap on the room aims, places and selects (#4474 part 3).
        expect(ui.root.querySelector('.touch-dpad')).toBeNull();
    });

    it('offers one accessible house action row with current shortcuts and a pad route to Residents', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        dock.sync();
        // Two items of the HUD dock (#3112), one per button, not a row in
        // the editor's own box.
        expect((ui.fixture.nativeElement as HTMLElement).querySelector('.dock-button')).toBeNull();
        const items = () => Array.from(dock.root.querySelectorAll('.hud-dock-item'));
        expect(items().map(item => item.querySelectorAll('button').length)).toEqual([1, 1]);
        const buttons = () => Array.from(dock.root.querySelectorAll<HTMLButtonElement>('.dock-button'));
        const labels = () => buttons().map(button => button.textContent?.trim());
        expect(buttons()).toHaveLength(2);
        // The house idiom (boundPrompt): the real key in brackets, then the
        // label; Decorate nearer the corner, so first in the dock's order.
        expect(labels()).toEqual(['[F] story.home.editor.action.decorate', '[G] story.home.residents.title']);
        expect(buttons().every(button => button.tabIndex === 0 && !button.disabled)).toBe(true);
        const input = TestBed.inject(InputDeviceService);
        input.use('gamepad');
        ui.fixture.detectChanges();
        dock.sync();
        expect(labels()).toEqual(['[Ⓨ] story.home.editor.action.decorate', '[Ⓐ] story.home.residents.title']);
        ui.pad.press(LibGamepadButton.A);
        expect(TestBed.inject(DialogService).open).toHaveBeenCalledTimes(1);
        input.use('touch');
        ui.fixture.detectChanges();
        dock.sync();
        expect(labels()).toEqual(['story.home.editor.action.decorate', 'story.home.residents.title']);
    });

    it('boots the dock with no scene, and registers each house item once across a remount and a reload', async () => {
        // No scene: the editor is mounted (the overlay's switch) but nobody
        // is inside a house yet, so the dock is empty and says nothing.
        let ui = await setup([], { open: false });
        let dock = mountDock();
        const hud = () => TestBed.inject(HudDockService);
        expect(hud().items()).toHaveLength(0);
        expect(dock.root.querySelectorAll('.hud-dock-item')).toHaveLength(0);
        expect(dock.root.getAttribute('role')).toBeNull();

        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        dock.sync();
        expect(hud().items().map(item => item.order())).toEqual([20, 21]);

        // A scene change remounts the overlay: the old copy takes its items
        // with it and the new one adds them once, not beside the old pair.
        ui.fixture.destroy();
        dock.sync();
        expect(hud().items()).toHaveLength(0);
        const again = TestBed.createComponent(HomeEditorComponent);
        again.detectChanges();
        dock.sync();
        expect(hud().items().map(item => item.order())).toEqual([20, 21]);
        expect(dock.root.querySelectorAll('.dock-button')).toHaveLength(2);

        // A reload: every service and component built again from nothing.
        TestBed.resetTestingModule();
        ui = await setup([], { open: false });
        dock = mountDock();
        expect(hud().items()).toHaveLength(0);
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        dock.sync();
        expect(Array.from(dock.root.querySelectorAll('.dock-button')).map(button => button.textContent?.trim()))
            .toEqual(['[F] story.home.editor.action.decorate', '[G] story.home.residents.title']);
    });

    it('gives focus back to Decorate when the editor its open destroyed closes', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        dock.sync();
        const decorate = () => dock.root.querySelector<HTMLButtonElement>('.dock-button');
        const opener = decorate()!;
        opener.focus();
        opener.click();
        await vi.waitFor(() => expect(ui.store.open()).toBe(true));
        ui.fixture.detectChanges();
        dock.sync();
        // The open took the button away, and focus with it.
        expect(decorate()).toBeNull();
        expect(opener.isConnected).toBe(false);
        ui.store.close();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        dock.sync();
        expect(decorate()).not.toBe(opener);
        expect(document.activeElement).toBe(decorate());
    });

    it('leaves focus alone after a close the Decorate button did not open', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        dock.sync();
        // The F key with focus on the page, not on the button.
        (document.activeElement as HTMLElement | null)?.blur();
        ui.press('f');
        await vi.waitFor(() => expect(ui.store.open()).toBe(true));
        ui.fixture.detectChanges();
        ui.store.close();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        dock.sync();
        expect(dock.root.querySelector('.dock-button')).not.toBeNull();
        expect(document.activeElement).toBe(document.body);
    });

    /**
     * Owner playtest 2026-10-07: the controls "should be in an options menu
     * and not clog up the space for the UI — the home editor is already
     * overwhelming". The "what for" sentence and the key list are the
     * Controls dialog's now; the editor keeps one labelled button for it,
     * and a reader keeps the legend.
     */
    it('keeps the loop and the key list off the surface, behind one Controls button', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        expect(paneOf(ui.fixture)).toBe('palette');
        expect(ui.root.textContent).not.toContain(enText('story.home.editor.how'));
        expect(ui.root.querySelector('.how')).toBeNull();
        const controls = ui.root.querySelector<HTMLButtonElement>('.controls-button')!;
        expect(controls.closest('.frame-head'), 'the Controls button is in the header').not.toBeNull();
        expect(controls.textContent).toContain(enText('story.home.editor.action.controls'));
        // The legend is a reader's only: hidden, and the Controls button's
        // description (a hidden node aria-describedby names is still read).
        const legend = ui.root.querySelector<HTMLElement>('.legend')!;
        expect(legend.hidden).toBe(true);
        expect(controls.getAttribute('aria-describedby')).toBe(legend.id);
        expect(legendOf(ui.root)).toEqual([
            '↑↓ Choose',
            'Enter Take',
            'Backspace Undo',
            'H Next room',
            'Esc Close',
        ]);
        // The pane switch is labelled where it happens, by the strip's cue.
        expect(ui.root.querySelector('app-pmd-tab-strip')?.textContent).toContain('Q');
        expect(ui.root.querySelector('app-pmd-tab-strip')?.textContent).toContain('E');
    });

    it('keeps a control list on every pane, in that pane\'s own verbs', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        const seen: Record<string, string[]> = {};
        for (const pane of ['palette', 'cursor', 'swatches', 'sets'] as const) {
            setPane(ui.fixture, pane);
            ui.sync();
            seen[pane] = legendOf(ui.root);
        }
        expect(seen['palette']).toContain('Enter Take');
        expect(seen['sets']).toContain('Enter Take');
        expect(seen['swatches']).toContain('Enter Apply');
        expect(seen['cursor']).toEqual([
            '↑↓←→ Move',
            'Enter Lift',
            'G Free placement',
            'Del Put away',
            'Backspace Undo',
            'H Next room',
            'Esc Open the Bag',
        ]);

        // With a piece in hand the same buttons mean place, turn, put back.
        setPane(ui.fixture, 'cursor');
        ui.store.select('table');
        ui.sync();
        expect(legendOf(ui.root)).toEqual([
            '↑↓←→ Move',
            'Enter Place',
            'R Rotate',
            'G Free placement',
            'Del Put away',
            'Backspace Undo',
            'H Next room',
            'Esc Put back',
        ]);
    });

    it('says in words which row is in hand, not only in blue (WCAG 1.4.1)', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        expect(ui.root.querySelector('.row-held')).toBeNull();

        ui.store.select('table');
        // The take shuts the Bag; opened again, the row says it.
        setPane(ui.fixture, 'palette');
        ui.sync();

        const held = ui.root.querySelector('.row-held');
        expect(held?.textContent?.trim()).toBe(enText('story.home.editor.in-hand'));
    });

    it('names the piece the cursor is standing on, and says so when there is none', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        setPane(ui.fixture, 'cursor');
        ui.sync();
        expect(ui.root.textContent).toContain(enText('story.home.editor.under-cursor-empty'));

        ui.store.select('table');
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.sync();

        const name = enText(getFurnitureDef('table')!.nameKey);
        expect(ui.root.textContent).toContain(
            enText('story.home.editor.under-cursor').replace('{{item}}', name),
        );
        // The whole point: the name is the same one Lift and Put away act on.
        expect(ui.store.itemUnderCursor()?.furnitureId).toBe('table');
    });
});

/**
 * The Decorate entry in the dock (decorate-entry.ts; owner playtest
 * 2026-11-20: "sometimes there was no Decorate menu at all" in the base).
 * The button and F / Y read one rule, so they are driven together here.
 */
describe('HomeEditorComponent — the Decorate entry', () => {
    const decorateButton = (dock: { root: HTMLElement }) => dock.root.querySelector<HTMLButtonElement>('.dock-button.decorate');

    it('in my own yard: Decorate walks in by click, F and Y, and the house\'s Residents is not offered', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        const walkIn = vi.fn();
        ui.store.setHouseDoor({ place: 'yard', access: 'open' }, {}, walkIn);
        ui.fixture.detectChanges();
        dock.sync();
        const button = decorateButton(dock)!;
        expect(button.textContent?.trim()).toBe('[F] story.home.editor.action.decorate');
        expect(button.getAttribute('aria-disabled')).toBeNull();
        expect(dock.root.querySelectorAll('.dock-button')).toHaveLength(1);
        button.click();
        (document.activeElement as HTMLElement | null)?.blur();
        ui.press('f');
        ui.pad.press(LibGamepadButton.Y);
        expect(walkIn).toHaveBeenCalledTimes(3);
        expect(ui.store.open()).toBe(false);
    });

    it('in my tent: Decorate stays reachable, aria-disabled, and a press says why beside it instead of nothing', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setHouseDoor({ place: 'room', access: 'tent' }, {});
        ui.fixture.detectChanges();
        dock.sync();
        const button = decorateButton(dock)!;
        // Focusable (not `disabled`), so a keyboard or reader can find it and hear why.
        expect(button.disabled).toBe(false);
        expect(button.tabIndex).toBe(0);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        const reason = dock.root.querySelector(`#${button.getAttribute('aria-describedby')}`);
        expect(reason?.textContent?.trim()).toBe('story.home.editor.no-room');
        expect(dock.root.querySelector('.dock-notice')).toBeNull();
        button.click();
        ui.fixture.detectChanges();
        dock.sync();
        const notice = dock.root.querySelector('.dock-notice');
        expect(notice?.getAttribute('role')).toBe('status');
        expect(notice?.textContent?.trim()).toBe('story.home.editor.no-room');
        // F says the same, and neither opens the editor.
        ui.press('f');
        await ui.fixture.whenStable();
        expect(ui.store.open()).toBe(false);
    });

    it('while the 3D camp\'s touch panel holds Decorate, the dock draws no Decorate, but a refused press\'s line still docks; F still works (owner 2026-11-23)', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        const panel = TestBed.inject(View3dHudPanelService);
        const walkIn = vi.fn();
        ui.store.setHouseDoor({ place: 'yard', access: 'open' }, {}, walkIn);
        panel.hold(true);
        ui.fixture.detectChanges();
        dock.sync();
        expect(decorateButton(dock)).toBeNull();
        expect(dock.root.querySelectorAll('.dock-button')).toHaveLength(0);
        ui.press('f');
        expect(walkIn).toHaveBeenCalledOnce();
        // A refused press (the panel's icon, or F) still says why, in the dock.
        ui.store.setHouseDoor({ place: 'room', access: 'tent' }, {});
        ui.press('f');
        ui.fixture.detectChanges();
        dock.sync();
        expect(decorateButton(dock)).toBeNull();
        expect(dock.root.querySelector('.dock-notice')?.textContent?.trim()).toBe('story.home.editor.no-room');
        // The panel gone, the dock's Decorate is back.
        panel.hold(false);
        ui.fixture.detectChanges();
        dock.sync();
        expect(decorateButton(dock)).not.toBeNull();
    });

    it('on my frozen lot: the reason names the host', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setPlotTarget({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: false });
        ui.store.setHouseDoor({ place: 'room', access: 'frozen' }, {});
        ui.fixture.detectChanges();
        dock.sync();
        ui.pad.press(LibGamepadButton.Y);
        ui.fixture.detectChanges();
        dock.sync();
        expect(ui.store.doorNotice()).toMatchObject({ key: 'story.home.plots.editor.frozen', params: { team: 'Team 328' } });
        expect(dock.root.querySelector('.dock-notice')).not.toBeNull();
    });

    it('on somebody else\'s ground: nothing in the dock, and F does nothing', async () => {
        const ui = await setup([], { open: false });
        const dock = mountDock();
        ui.store.setHouseDoor(null, {});
        ui.fixture.detectChanges();
        dock.sync();
        expect(decorateButton(dock)).toBeNull();
        const event = ui.press('f');
        expect(event.defaultPrevented).toBe(false);
    });

    it('the overlay\'s Plot / room swap keeps the pad\'s Y on Decorate in both copies (room → yard → room)', async () => {
        // `base-ui-overlay.component.html` mounts one copy per scene key, and
        // the incoming copy is built BEFORE the outgoing one is destroyed,
        // whose teardown unregisters the editor's pad actions by name. The
        // incoming copy's registration effect runs after that teardown and
        // registers them again; this pins it, since the yard's Decorate
        // lives in the Plot copy and is reached by Y there.
        @Component({
            imports: [NgSwitch, NgSwitchCase, HomeEditorComponent],
            template: `<ng-container [ngSwitch]="key()"><app-home-editor *ngSwitchCase="'plot'" /><app-home-editor *ngSwitchCase="'room'" /></ng-container>`,
        })
        class OverlaySwitch {
            readonly key = signal<'plot' | 'room'>('room');
        }
        const save = new FakeSave();
        const pad = new FakePad();
        TestBed.configureTestingModule({
            imports: [OverlaySwitch],
            providers: [
                HomeEditorStore,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
                { provide: LibGamepadService, useValue: pad },
                { provide: TranslationService, useValue: fakeTranslate },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), openDialog: vi.fn() } },
                { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            ],
        });
        const store = TestBed.inject(HomeEditorStore);
        const overlay = TestBed.createComponent(OverlaySwitch);
        overlay.detectChanges();
        const room = {}, plot = {};
        const walkIn = vi.fn();
        // Out of the room into the yard: the plot's copy, the yard's door.
        store.setHouseDoor(null, room);
        overlay.componentInstance.key.set('plot');
        overlay.detectChanges();
        store.setHouseDoor({ place: 'yard', access: 'open' }, plot, walkIn);
        expect(pad.registered.get(INPUT_ACTIONS.HOME_EDITOR)).toContain(LibGamepadButton.Y);
        pad.press(LibGamepadButton.Y);
        expect(walkIn).toHaveBeenCalledOnce();
        // …and back into the room: the room's copy opens the editor on Y.
        overlay.componentInstance.key.set('room');
        overlay.detectChanges();
        store.setHouseDoor({ place: 'room', access: 'open' }, room);
        expect(pad.registered.get(INPUT_ACTIONS.HOME_EDITOR)).toContain(LibGamepadButton.Y);
        pad.press(LibGamepadButton.Y);
        await vi.waitFor(() => expect(store.open()).toBe(true));
    });
});

describe('HomeEditorComponent — the pad, and the bindings the player chose', () => {
    it('runs a whole decorating cycle from the pad alone', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const pane = () => paneOf(ui.fixture);

        ui.pad.press(LibGamepadButton.DPAD_DOWN); // into the palette
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.A); // choose the row, and go to the room
        expect(ui.store.heldFurnitureId()).toBe('table');
        ui.fixture.detectChanges();
        expect(pane()).toBe('cursor');

        ui.pad.press(LibGamepadButton.DPAD_RIGHT);
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        expect(ui.store.cursor()).toEqual({ x: 2, y: 2 });

        const before = ui.store.rot();
        ui.pad.press(LibGamepadButton.X); // rotate (a table turns two ways)
        expect(ui.store.rot()).not.toBe(before);

        ui.pad.press(LibGamepadButton.A); // place
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));

        // Undo is SELECT: the shoulders are the tab pair now, as in every
        // dialog (owner, 2026-09-23).
        const undo = vi.spyOn(ui.store, 'undo');
        ui.pad.press(LibGamepadButton.SELECT);
        // The optimistic room changes before undo finishes saving. Await the
        // operation itself before asking the pad to close the editor.
        await undo.mock.results[0].value;
        expect(ui.store.room()!.placed).toHaveLength(0);

        // B with empty hands and the Bag shut opens the Bag (#4474 part 3)…
        ui.pad.press(LibGamepadButton.B);
        ui.fixture.detectChanges();
        expect(pane()).toBe('palette');

        // …and Done, from the pad, is B with empty hands in the open Bag
        // (START is the editor's Controls since 2026-10-07).
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(false);
    });

    it('backs out one step at a time with B: to the palette, then out', async () => {
        // The stove's set (Hearthside Kitchen) comes before the table's (Snug Burrow), so the
        // table is the second row of the palette, which sorts by set.
        const ui = await setup([
            { itemId: 'stove', qty: 1 },
            { itemId: 'table', qty: 1 },
        ]);
        const pane = () => paneOf(ui.fixture);
        const table = ui.store.catalogue().findIndex(r => r.furnitureId === 'table');
        expect(table).toBeGreaterThan(0);

        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();
        for (let i = 0; i < table; i++) {
            ui.pad.press(LibGamepadButton.DPAD_DOWN);
            ui.fixture.detectChanges();
        }
        ui.pad.press(LibGamepadButton.A);
        ui.fixture.detectChanges();
        expect(ui.store.heldFurnitureId()).toBe('table');
        expect(pane()).toBe('cursor');

        // Cancel: the piece goes back, the player is returned to the palette
        // ON that piece's row, and the editor stays up — there was no way
        // to put something down again without placing it somewhere.
        ui.pad.press(LibGamepadButton.B);
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(pane()).toBe('palette');
        expect(ui.store.open()).toBe(true);
        expect(ui.fixture.componentInstance['highlight']()).toBe(table);
        expect(document.activeElement).toBe(ui.rows()[table]);

        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(false);
    });

    it('steps back to the palette from an empty-handed cursor pane before leaving', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        setPane(ui.fixture, 'cursor');
        ui.fixture.detectChanges();
        ui.press('Escape');
        expect(paneOf(ui.fixture)).toBe('palette');
        expect(ui.store.open()).toBe(true);
        ui.press('Escape');
        expect(ui.store.open()).toBe(false);
    });

    /**
     * `LibGamepadService` repeats EVERY held action after 250ms. Once A
     * started carrying the player to the room, a long press on a palette
     * row would take the piece and then place it wherever the cursor was —
     * found by the synthetic-pad probe on its first run.
     */
    it('treats a held A as one press, and a held d-pad as a walk', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();

        const place = vi.spyOn(ui.store, 'place');
        ui.pad.hold(LibGamepadButton.A); // takes, and moves to the room
        ui.fixture.detectChanges();
        ui.pad.hold(LibGamepadButton.A); // the service's auto-repeat
        ui.pad.hold(LibGamepadButton.A);
        expect(ui.store.heldFurnitureId()).toBe('table');
        expect(place).not.toHaveBeenCalled();
        ui.pad.release(LibGamepadButton.A);

        // The cursor, though, is SUPPOSED to walk while the d-pad is held.
        const start = ui.store.cursor();
        ui.pad.hold(LibGamepadButton.DPAD_RIGHT);
        ui.pad.hold(LibGamepadButton.DPAD_RIGHT);
        ui.pad.release(LibGamepadButton.DPAD_RIGHT);
        expect(ui.store.cursor().x).toBe(start.x + 2);

        // A fresh press after the release is a new command, and places.
        ui.pad.press(LibGamepadButton.A);
        expect(place).toHaveBeenCalledTimes(1);
    });

    it('treats a held Enter as one press too', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.press('ArrowDown');
        ui.press('Enter');
        expect(paneOf(ui.fixture)).toBe('cursor');
        const place = vi.spyOn(ui.store, 'place');
        const event = ui.press('Enter', { repeat: true });
        expect(place).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });

    it('does not move to the room when the take is refused', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();
        // Somebody else's session spent the last one: the row is still
        // drawn, the store refuses, and the refusal is read where the row is.
        vi.spyOn(ui.store, 'select').mockImplementation(() => undefined);
        ui.pad.press(LibGamepadButton.A);
        ui.fixture.detectChanges();
        expect(paneOf(ui.fixture)).toBe('palette');
    });

    it('cycles the panes on LB/RB like every tabbed dialog, wrapping at the ends', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const pane = () => paneOf(ui.fixture);
        const shoulder = (button: number) => {
            ui.pad.press(button);
            ui.fixture.detectChanges();
            return pane();
        };
        // The Bag's tabs (#4474 part 3): Furniture, Sets, Wall & floor.
        expect(pane()).toBe('palette');
        expect(shoulder(LibGamepadButton.RB)).toBe('sets');
        expect(shoulder(LibGamepadButton.RB)).toBe('swatches');
        expect(shoulder(LibGamepadButton.RB)).toBe('palette');
        expect(shoulder(LibGamepadButton.LB)).toBe('swatches');

        // RB used to be undo. It is not any more, and nothing else answers it.
        const undo = vi.spyOn(ui.store, 'undo');
        shoulder(LibGamepadButton.RB);
        expect(undo).not.toHaveBeenCalled();
        // The strip's own pair, not a copy of it in the editor.
        expect(ui.pad.registered.get('pmdTabStripNext')).toEqual([LibGamepadButton.RB]);
        expect(ui.pad.registered.get('pmdTabStripPrev')).toEqual([LibGamepadButton.LB]);
    });

    it('cycles the panes on Q/E from the keyboard, and puts focus in the new pane', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const pane = () => paneOf(ui.fixture);
        ui.press('ArrowDown'); // focus on the first row
        ui.press('e');
        await ui.fixture.whenStable();
        expect(pane()).toBe('sets');
        // Focus followed, so Enter here is the new tab's row, not a stale one.
        expect((document.activeElement as HTMLElement).classList).toContain('row-button');
        expect(document.activeElement).toBe(ui.rows()[0]);
        ui.press('q');
        await ui.fixture.whenStable();
        expect(pane()).toBe('palette');
        expect(document.activeElement).toBe(ui.rows()[0]);
    });

    it('undoes on Backspace and on SELECT', async () => {
        const ui = await setup([{ itemId: 'table', qty: 2 }]);
        ui.store.select('table');
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);

        const undo = vi.spyOn(ui.store, 'undo');
        ui.press('Backspace');
        await undo.mock.results[0].value;
        expect(ui.store.room()!.placed).toHaveLength(0);

        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.pad.press(LibGamepadButton.SELECT);
        await undo.mock.results[1].value;
        expect(ui.store.room()!.placed).toHaveLength(0);
    });

    it('walks the rooms on Y (H), which had no pad or key route at all', async () => {
        const ui = await setup([], { tier: 3 }); // house, back room and yard
        const rooms = ui.store.rooms();
        expect(rooms.length).toBeGreaterThan(1);
        expect(ui.store.activeRoomIndex()).toBe(0);

        ui.pad.press(LibGamepadButton.Y);
        ui.fixture.detectChanges();
        expect(ui.store.activeRoomIndex()).toBe(1);
        // Said out loud, by name: the canvas changing is silent to a reader.
        expect(ui.store.announcement()).toMatchObject({
            key: 'story.home.editor.room-shown',
            itemKey: `story.home.room.${rooms[1].id}`,
        });

        for (let i = 1; i < rooms.length; i++) ui.press('h');
        expect(ui.store.activeRoomIndex()).toBe(0); // wraps

        // Only offered when there is somewhere to go.
        TestBed.inject(InputDeviceService).use('gamepad');
        ui.fixture.detectChanges();
        expect(legendOf(ui.fixture.nativeElement)).toContain('Ⓨ story.home.editor.legend.room');
    });

    it('reads the legend off the player\'s bindings, never a typed glyph', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const input = TestBed.inject(InputDeviceService);
        input.use('gamepad');
        ui.fixture.detectChanges();
        const root = ui.fixture.nativeElement as HTMLElement;
        expect(legendOf(root)).toContain('SELECT story.home.editor.action.undo');
        // Done has no pad button by default since 2026-10-07: no blank chip.
        expect(legendOf(root).some(line => line.endsWith('action.done'))).toBe(false);
        ui.bindings.setBinding(INPUT_ACTIONS.HOME_DONE, { buttons: [LibGamepadButton.R3] });
        ui.fixture.detectChanges();
        expect(legendOf(root)).toContain('R3 story.home.editor.action.done');
        ui.bindings.reset(INPUT_ACTIONS.HOME_DONE);

        ui.bindings.setBinding(INPUT_ACTIONS.HOME_UNDO, { buttons: [LibGamepadButton.LT] });
        ui.bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, { buttons: [LibGamepadButton.RT] });
        ui.fixture.detectChanges();
        expect(legendOf(root)).toContain('LT story.home.editor.action.undo');
        expect(legendOf(root)).toContain('RT story.home.editor.legend.take');
        expect(legendOf(root).join(' ')).not.toContain('SELECT');

        // Nothing bound on this device: no blank chip.
        input.use('keyboard');
        ui.fixture.detectChanges();
        expect(legendOf(root).some(line => line.endsWith('action.done'))).toBe(false);
    });

    /**
     * The headline playtest bug. `PlotScene` polled pad button 3 for "toggle
     * the editor" in the Phaser world while this overlay treated the same
     * button as "open / next pane" in the Angular one, so the open press was
     * a race between two handlers and a press INSIDE the editor closed it.
     * The overlay owns that button now; the scene half is gone.
     */
    it('opens from inside the house by pad, and the same button never closes it', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }], { open: false });
        ui.store.setInsideHouse(true); // what the plot scene does indoors
        ui.fixture.detectChanges();

        ui.pad.press(LibGamepadButton.Y);
        await vi.waitFor(() => expect(ui.store.open()).toBe(true));
        ui.fixture.detectChanges();

        // Inside, the same button walks the rooms (house → yard); it never
        // closes the editor and never switches its pane.
        const room = ui.store.activeRoomIndex();
        ui.pad.press(LibGamepadButton.Y);
        ui.fixture.detectChanges();
        expect(ui.store.open()).toBe(true);
        expect(paneOf(ui.fixture)).toBe('palette');
        expect(ui.store.activeRoomIndex()).not.toBe(room);
    });

    it('honours a remapped KEY rather than the one it shipped with', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }], {
            remap: bindings =>
                bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] }),
        });
        ui.press('ArrowDown');
        ui.press('Enter');
        expect(ui.store.heldFurnitureId()).toBe('table');

        // R is not this player's rotate key any more, so it must do nothing.
        const before = ui.store.rot();
        ui.press('r');
        expect(ui.store.rot()).toBe(before);

        ui.press('k');
        expect(ui.store.rot()).not.toBe(before);
    });

    it('honours a remapped BUTTON, and re-registers it without reopening', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();

        // Remapped while the editor is already open: the `effect` rebuilds
        // the registration, so it takes hold on the very next press.
        ui.bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, {
            buttons: [LibGamepadButton.LT],
        });
        ui.fixture.detectChanges();

        ui.pad.press(LibGamepadButton.A);
        expect(ui.store.heldFurnitureId()).toBeNull();

        ui.pad.press(LibGamepadButton.LT);
        expect(ui.store.heldFurnitureId()).toBe('table');
    });

    it('draws the highlight from state, not from :focus-visible (#232)', async () => {
        const ui = await setup([
            { itemId: 'table', qty: 1 },
            { itemId: 'bed', qty: 1 },
        ]);
        const highlighted = () =>
            Array.from(
                (ui.fixture.nativeElement as HTMLElement).querySelectorAll('.row.highlight'),
            );

        // A pad press focuses the row programmatically, which no browser
        // treats as keyboard modality — the outline has to come from the
        // highlight index or the d-pad moves an invisible selection.
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();
        expect(highlighted()).toHaveLength(1);
        expect(highlighted()[0].querySelector('.row-button')).toBe(ui.rows()[0]);

        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();
        expect(highlighted()[0].querySelector('.row-button')).toBe(ui.rows()[1]);
    });

    /**
     * Mobile has no physical pad: `touch-controls.component.ts` impersonates
     * one into BOTH worlds — `setVirtualButton` here, a synthetic Gamepad for
     * the Phaser poll. This test uses the REAL `LibGamepadService` and the
     * exact call the touch deck makes, so "works on a controller" cannot
     * quietly mean "does not work on a phone".
     */
    it('answers the on-screen virtual pad through the real gamepad service', async () => {
        TestBed.resetTestingModule();
        const save = new FakeSave();
        save.storage.push({ itemId: 'table', qty: 1, lockedQty: 0 });
        TestBed.configureTestingModule({
            imports: [HomeEditorComponent],
            providers: [
                HomeEditorStore,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
                { provide: TranslationService, useValue: fakeTranslate },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), openDialog: vi.fn() } },
                { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                { provide: InputDeviceService, useFactory: () => {
                    const input = new InputDeviceService();
                    input.use('touch');
                    return input;
                } },
            ],
        });
        const store = TestBed.inject(HomeEditorStore);
        const gamepad = TestBed.inject(LibGamepadService);
        const fixture = TestBed.createComponent(HomeEditorComponent);
        fixture.detectChanges();
        await store.openEditor();
        fixture.detectChanges();

        const tap = (button: number) => {
            gamepad.setVirtualButton(button, true);
            gamepad.setVirtualButton(button, false); // release: no auto-repeat left running
            fixture.detectChanges();
        };

        tap(LibGamepadButton.DPAD_DOWN);
        tap(LibGamepadButton.A);
        expect(store.heldFurnitureId()).toBe('table');

        // B puts the piece back, and with empty hands on the palette leaves.
        tap(LibGamepadButton.B);
        expect(store.heldFurnitureId()).toBeNull();
        await fixture.whenStable();
        tap(LibGamepadButton.B);
        expect(store.open()).toBe(false);
    });
});

/**
 * W3, owner playtest 2026-09-15 — the four things the palette got wrong at
 * once:
 *
 *   "When decorating your base, the Home Editor doesn't look right at all.
 *    The page 1/1 has horizontal scroll. Text is clipping over each other
 *    'pick a piece from furniture, no furniture yet'." … "Also Wooden Chair
 *    just says 'art' on it."
 *
 * jsdom has no layout, so — the idiom `dialog-scroll-ownership.spec.ts` and
 * `dialog-chrome-budget.spec.ts` already use — the LAYOUT half asserts the
 * structure that makes the measurement come out right, at the source, and
 * `scripts/probe-home-editor.cjs` is what reports the pixels. The rest is
 * rendered DOM, which jsdom does give us.
 */
/**
 * Read an app source file whether the runner's cwd is the app or the repo
 * root — the same two-candidate walk `src/testing/en-pack.ts` does, and for
 * the same reason: the builder does not promise which one it is.
 */
function appSource(relative: string): string {
    const path = [relative, join('apps/pmd-online', relative)]
        .map(candidate => join(process.cwd(), candidate))
        .find(existsSync);
    if (!path) throw new Error(`cannot find ${relative} from ${process.cwd()}`);
    return readFileSync(path, 'utf8');
}

const EDITOR_SOURCE = appSource(
    'src/app/features/home/ui/home-editor/home-editor.component.ts',
);
/** The Bag drawer, the editor's child: its rows, tabs and lists are styled there. */
const BAG_SOURCE = appSource(
    'src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts',
);

/**
 * The one style rule for `selector`, DECLARATIONS only — the comments are
 * stripped, because half of them quote the screen-space idiom they exist to
 * explain away and an assertion about `dvh` would match the prose. Top level
 * only (the sheets' indent): the phone sheets' sizes are nested in an
 * include under the same selectors.
 */
function rule(selector: string): string {
    const found = new RegExp(`\\n {12}${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(
        `${EDITOR_SOURCE}\n${BAG_SOURCE}`,
    );
    expect(found, `no style rule for ${selector}`).not.toBeNull();
    return found![1].replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('HomeEditorComponent — the palette pane layout contract (doc 29)', () => {
    it('gives the panel a DEFINITE height, which is what pageSize="auto" measures', () => {
        // `top` + `bottom` on an absolutely positioned box is a used height
        // with no content in the loop. Without it the panel is content-sized,
        // "how many rows fit" is circular (doc 29 §3.6), and on a portrait
        // phone the list was handed a zero box and rendered no rows at all.
        const panel = rule('.palette-frame');
        expect(panel).toMatch(/position:\s*absolute/);
        // 16 design px under the status bar or the notch (the landscape pass, 2026-11-30).
        expect(panel).toMatch(/top:\s*calc\(16px \+ env\(safe-area-inset-top, 0px\) \/ var\(--ui-scale, 1\)\)/);
        // The value of `bottom` is the HUD dock's business (below); that it
        // is SET at all, to a length, is what makes the height a used one.
        expect(panel).toMatch(/bottom:\s*(\d+px|calc\()/);
    });

    it('lets the list take the space LEFT rather than a fixed share of the box', () => {
        const pane = rule('.pane');
        expect(pane).toMatch(/flex:\s*1\s+1\s+0/);
        expect(pane).toMatch(/min-height:\s*0/);
        // The fixed share is the bug, not a style preference: it asked for
        // more than the capped panel had.
        expect(pane).not.toMatch(/height:\s*calc\(var\(--ui-box-h/);
    });

    it('states every cap in DESIGN-box units, never in dvh/dvw', () => {
        // This component is mounted inside .overlay-wrapper, so dvh measures
        // the real viewport and is then scaled by --ui-scale on top — the
        // frame's own caps are the screen-space (CDK pane) idiom and have to
        // be restated here (CLAUDE.md, "UI magnification").
        const panel = rule('.palette-frame');
        expect(panel).toMatch(/max-width:\s*calc\(var\(--ui-box-w/);
        expect(panel).toMatch(/max-height:\s*calc\(var\(--ui-box-h/);
        expect(panel).toMatch(/--pmd-dialog-chrome-max:\s*calc\(var\(--ui-box-h/);
        expect(panel).not.toMatch(/dvh|dvw/);
    });

    it('declares scroll="none" on the list panes, so no axis can grow a bar', () => {
        // The pair: the frame stops scrolling…
        expect(EDITOR_SOURCE).toMatch(/class="palette-frame"[^>]*\bscroll="none"/);
        // …and the mode's rule in the frame locks BOTH axes. The horizontal
        // one is the bar the owner saw under "Page 1 / 1".
        const frameSource = appSource(
            'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts',
        );
        const noneRule = /:host\(\.scroll-none\)\s+\.frame-body\s*\{([^}]*)\}/.exec(frameSource);
        expect(noneRule).not.toBeNull();
        expect(noneRule![1]).toMatch(/overflow-y:\s*hidden/);
        expect(noneRule![1]).toMatch(/overflow-x:\s*hidden/);
    });

    it('keeps the pager able to shrink, so it cannot be what overflows', () => {
        // The rail is a shared primitive and the palette is its one
        // design-space consumer, where its `em` box is multiplied by 3.
        const railSource = appSource(
            'src/app/shared/components/cursor-list/pmd-cursor-rail.component.ts',
        );
        const counter = /\n\s*\.counter\s*\{([^}]*)\}/.exec(railSource)![1];
        expect(counter).toMatch(/flex:\s*0\s+1\s+8em/);
        expect(counter).toMatch(/min-width:\s*0/);
        // A floor is exactly what made it 74px wider than the pane.
        expect(counter).not.toMatch(/min-width:\s*8em/);
    });

    it('states an explicit line box on every prose line in the panel', () => {
        // The hint lines are what "clipped over each other": their height is
        // part of the arithmetic that decides how many rows the list is
        // given, and `normal` is re-resolved per font and per used size. The
        // hint's separators (·) come from the FALLBACK face, so
        // UI_FONT_LINE_HEIGHT's 0.625 is the wrong number for them.
        for (const selector of ['.title', '.status', '.announce', '.controls-hint', '.action']) {
            expect(rule(selector), `${selector} leaves its line box to normal`).toMatch(
                /line-height:\s*[\d.]+/,
            );
        }
    });

    it('keeps prose OUT of the capped header, so nothing there can clip', async () => {
        // The header is `flex: 0 0 auto` + max-height + overflow: clip, so a
        // sentence that wraps in there is a sentence cut off at whatever line
        // the cap lands on. Since #4474 part 3 it holds ONE row of buttons
        // (Done, the rooms, the 2D/3D toggle, the Bag, Controls) and the
        // off-screen heading; the room/slots line is the Bag's own.
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        const head = ui.root.querySelector('.frame-head')!;
        expect([...head.querySelectorAll('p')]).toEqual([]);
        expect(head.querySelectorAll('.header-row')).toHaveLength(1);
        expect(head.querySelector('h2.title')?.classList).toContain('sr-only');
        expect(ui.root.querySelector('app-home-editor-bag .status')?.textContent).toContain(enText('story.home.room.main'));
        // The first-time tip yields before the buttons do.
        expect(rule('.controls-hint')).toMatch(/flex:\s*0\s+1\s+auto/);
        // …and the header row wraps rather than clips.
        expect(rule('.header-row')).toMatch(/flex-wrap:\s*wrap/);
    });

    it('stays the design box\'s own size container', () => {
        // A media query would read the real viewport; dvh inside
        // .overlay-wrapper is measured and then scaled on top. A container
        // query on .editor-root, which IS the design box, is the way to ask
        // a size question in the units this subtree is authored in.
        expect(rule('.editor-root')).toMatch(/container-type:\s*size/);
        expect(rule('.editor-root')).toMatch(/container-name:\s*pmd-editor-box/);
    });

    it('reserves what the HUD dock says it reaches, not a measured guess', () => {
        // #1189: the short-box rule handed the chat's 96px back on the
        // grounds that the pill docked BELOW a 16:9 strip. The HUD dock is
        // inside the canvas box at every desktop shape, so at 390x844 its
        // Chat pill sat on "3D view" and took the click. The palette now
        // reserves the dock's published reach, screen px over --ui-scale.
        const reserve = /calc\(16px \+ var\(--hud-dock-block-size, 0px\) \/ var\(--ui-scale, 1\)\)/;
        expect(rule('.palette-frame')).toMatch(new RegExp(`bottom:\\s*${reserve.source}`));
        expect(EDITOR_SOURCE).not.toMatch(/bottom:\s*96px/);
        expect(EDITOR_SOURCE).not.toMatch(/@container pmd-editor-box \(max-height: 700px\)/);
        // A touch landscape screen anchors the dock top-right, so the
        // reserve moves to the panel's top there.
        const landscape = /@media \(hover: none\) and \(pointer: coarse\) and \(orientation: landscape\) \{\s*\.palette-frame \{([^}]*)\}/.exec(
            EDITOR_SOURCE,
        );
        expect(landscape, 'no touch landscape rule').not.toBeNull();
        expect(landscape![1]).toMatch(new RegExp(`top:\\s*${reserve.source}`));
        expect(landscape![1]).toMatch(/bottom:\s*calc\(16px \+ env\(safe-area-inset-bottom, 0px\) \/ var\(--ui-scale, 1\)\)/);
    });

    it('lets the dock buttons take the dock root\'s font (owner playtest 2026-10-27)', () => {
        // Screen space in the HUD dock: a design-space font-size (11px times
        // --ui-font-scale) drew them small and off the game face.
        const button = rule('.dock-button');
        expect(button).not.toMatch(/font-size|font-family|--ui-font-scale/);
        expect(button).toMatch(/min-height:\s*44px/);
        expect(EDITOR_SOURCE).not.toContain('.house-dock');
    });

    it('keeps the rows pixel-uniform, which is the consumers half of auto sizing', () => {
        // Every row draws both lines whatever badges it has (doc 29 §3.6
        // wants ONE stride), and nothing in a row may push it wider than the
        // pane — a flex item's min-width is `auto`, i.e. its content.
        expect(rule('.row-button')).toMatch(/min-height:/);
        // One line per name — but no ellipsis: a clipped furniture name is a
        // row you cannot identify, so the name pans instead
        // (`appAutoScrollLine`, shared/directives). The uniform stride is
        // what this assertion is actually about, and `nowrap` is what holds
        // it; the ellipsis was never load-bearing for it.
        expect(rule('.row-name')).toMatch(/white-space:\s*nowrap/);
        expect(rule('.row-name')).not.toMatch(/text-overflow/);
        expect(rule('.row-text')).toMatch(/min-width:\s*0/);
        expect(rule('.row-meta')).toMatch(/min-width:\s*0/);
    });
});

describe('HomeEditorComponent — a piece with no art yet says so (playtest 2026-09-15)', () => {
    /**
     * Every registry row has art since `floor_tiles` got its sheet
     * (2026-11-18; the owner's "Soft Chair", then `rug_long`, then it played
     * this part as doc 22 §8 placeholder rows), so the state is reached the
     * one way left: the CDN 404s the image a row names.
     */
    async function pendingRow() {
        const ui = await setupWithEnglish([{ itemId: 'floor_tiles', qty: 1 }]);
        ui.root.querySelector<HTMLImageElement>('.thumb img')!.dispatchEvent(new Event('error'));
        ui.sync();
        return ui;
    }

    it('badges the row in words instead of stamping ART on the swatch', async () => {
        const ui = await pendingRow();
        const row = ui.root.querySelector('.row-button')!;

        expect(row.textContent).toContain(enText('story.home.furniture.floor_tiles'));
        expect(row.querySelector('.row-pending')?.textContent?.trim()).toBe(
            enText('story.home.editor.art-pending'),
        );
        // The swatch is a colour and nothing else — the word that used to be
        // inside it is what the owner read as the piece's name.
        const swatch = row.querySelector('.thumb.placeholder')!;
        expect(swatch.textContent?.trim()).toBe('');
        expect(swatch.getAttribute('aria-hidden')).toBe('true');
        expect(row.textContent?.toLowerCase()).not.toMatch(/\bart\b(?!\s)/);
    });

    it('puts the same state in the accessible name, which REPLACES the row text', async () => {
        const ui = await pendingRow();
        expect(ui.root.querySelector('.row-button')!.getAttribute('aria-label')).toContain(
            enText('story.home.editor.art-pending'),
        );
    });

    it('leaves a row that HAS art alone', async () => {
        const ui = await setupWithEnglish([{ itemId: 'stump_chair', qty: 1 }]);
        const row = ui.root.querySelector('.row-button')!;
        expect(row.querySelector('.thumb img')).not.toBeNull();
        expect(row.querySelector('.row-pending')).toBeNull();
        expect(row.getAttribute('aria-label')).not.toContain(
            enText('story.home.editor.art-pending'),
        );
    });

    it('falls back to the badge when the CDN 404s a row that claims art', async () => {
        const ui = await setupWithEnglish([{ itemId: 'stump_chair', qty: 1 }]);
        ui.root.querySelector<HTMLImageElement>('.thumb img')!.dispatchEvent(new Event('error'));
        ui.sync();

        const row = ui.root.querySelector('.row-button')!;
        expect(row.querySelector('.thumb img')).toBeNull();
        expect(row.querySelector('.row-pending')).not.toBeNull();
    });
});

describe('HomeEditorComponent — a piece names its set (#4820 part 5)', () => {
    const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('says the set on the meta line and in the accessible name, grouped by set, set pieces first', async () => {
        const ui = await setupWithEnglish([
            { itemId: 'stump_chair', qty: 1 },
            { itemId: 'winter_snowman', qty: 1 },
            { itemId: 'cottage_fern', qty: 2 },
        ]);
        const rows = Array.from(ui.root.querySelectorAll<HTMLElement>('.row-button'));
        expect(rows.map(row => text(row.querySelector('.row-name')!))).toEqual([
            enText('story.home.furniture.cottage_fern'),
            enText('story.home.furniture.winter_snowman'),
            enText('story.home.furniture.stump_chair'),
        ]);

        // Words, never a tint: the set's name is on the row and in its name.
        expect(text(rows[0].querySelector('.row-set')!)).toBe('Woodland Cottage set');
        expect(rows[0].getAttribute('aria-label')).toMatch(
            new RegExp(`^${enText('story.home.furniture.cottage_fern')}, .*, 2 owned, Woodland Cottage set$`),
        );
        expect(text(rows[1].querySelector('.row-set')!)).toBe('Winter Lodge set');
        expect(rows[1].getAttribute('aria-label')).toMatch(/, Winter Lodge set$/);

        // A piece in no set says nothing about sets.
        expect(rows[2].querySelector('.row-set')).toBeNull();
        expect(rows[2].getAttribute('aria-label')).not.toMatch(/ set$/);
    });

    it('keeps one flat cursor list: every row a list item, no heading to land on', async () => {
        const ui = await setupWithEnglish([
            { itemId: 'stump_chair', qty: 1 },
            { itemId: 'cottage_fern', qty: 1 },
        ]);
        const list = ui.root.querySelector('ul.rows')!;
        expect(Array.from(list.children).every(child => child.matches('li.row'))).toBe(true);
        expect(list.querySelectorAll('[role="heading"], h1, h2, h3, h4')).toHaveLength(0);
        expect(list.querySelectorAll('li.row[aria-posinset]')).toHaveLength(2);
    });
});

describe('HomeEditorComponent — a refusal reaches the screen, not only the reader', () => {
    /** The one line that is both the visible feedback and the live region. */
    const announce = (root: HTMLElement) => root.querySelector('.announce')!;

    it('is a live region AND visible, on whichever pane is showing', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        for (const pane of ['palette', 'cursor', 'swatches', 'sets'] as const) {
            setPane(ui.fixture, pane);
            ui.sync();
            const line = announce(ui.root);
            expect(line, `no announcement line on ${pane}`).not.toBeNull();
            expect(line.getAttribute('role')).toBe('status');
            expect(line.getAttribute('aria-live')).toBe('polite');
            // Not hidden from sight the way the old sr-only region was.
            expect(line.className).not.toContain('sr-only');
        }
        // …and the overlay no longer keeps a SECOND, hidden copy of it. (The
        // rail has its own sr-only spans for the page counter, and the tab
        // strip one for its shortcut sentence; those are theirs, not the
        // editor's, and they say something else. So do the heading the
        // region is named by and the 2D room's description, #4474 part 3.)
        expect(
            [...ui.root.querySelectorAll('.sr-only')].filter(
                el => !el.closest('app-pmd-cursor-rail, app-pmd-tab-strip') && !el.matches('h2.title, .room-focus'),
            ),
        ).toEqual([]);
    });

    it('shows and announces a failed save while retaining the held piece', async () => {
        const ui = await setupWithEnglish([{ itemId: 'lamp', qty: 1 }]);
        ui.store.select('lamp');
        vi.spyOn(TestBed.inject(SaveService), 'placeHomeItem')
            .mockRejectedValueOnce(new Error('disk full'));
        expect(await ui.store.placeAt({ x: 2, y: 2 })).toBe(false);
        ui.sync();
        expect(announce(ui.root).textContent).toContain(
            enText('story.home.editor.save-failed')
                .replace('{{item}}', enText('story.home.furniture.lamp')),
        );
        expect(announce(ui.root).classList.contains('bad')).toBe(true);
        expect(announce(ui.root).getAttribute('role')).toBe('status');
        expect(ui.store.heldFurnitureId()).toBe('lamp');
        expect(ui.store.room()!.placed).toEqual([]);
    });

    it('says WHY a placement was refused, in the words the rules chose', async () => {
        // A chest, not a lamp: a lamp is a perch row and would go on the table's top (#4859).
        const ui = await setupWithEnglish([
            { itemId: 'table', qty: 1 },
            { itemId: 'chest', qty: 1 },
        ]);
        ui.store.select('table');
        expect(await ui.store.placeAt({ x: 3, y: 3 })).toBe(true);

        ui.store.select('chest');
        expect(await ui.store.placeAt({ x: 3, y: 3 })).toBe(false);
        ui.sync();

        expect(announce(ui.root).textContent).toContain(
            enText('story.home.editor.blocked.occupied'),
        );
        expect(announce(ui.root).classList.contains('bad')).toBe(true);
    });

    it('marks a result differently from a refusal, without reading the key', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        ui.store.select('table');
        await ui.store.placeAt({ x: 3, y: 3 });
        ui.sync();

        const name = enText(getFurnitureDef('table')!.nameKey);
        expect(announce(ui.root).textContent).toContain(
            enText('story.home.editor.placed').replace('{{item}}', name),
        );
        expect(announce(ui.root).classList.contains('bad')).toBe(false);
    });

    /**
     * The one that is easy to get wrong and impossible to notice: a polite
     * live region speaks on CONTENT CHANGE, so the second identical refusal
     * is silent unless the string differs. Clicking the same blocked cell
     * again is precisely what a player who did not hear the first one does.
     */
    it('re-announces a refusal that repeats itself word for word', async () => {
        const ui = await setupWithEnglish([{ itemId: 'lamp', qty: 1 }]);
        ui.store.select('lamp');
        const outside = { x: ui.store.room()!.w + 2, y: 0 };

        await ui.store.placeAt(outside);
        ui.sync();
        const first = announce(ui.root).textContent!;

        await ui.store.placeAt(outside);
        ui.sync();
        const second = announce(ui.root).textContent!;

        expect(second).not.toBe(first);
        // …and the difference is invisible: the same words, either way.
        expect(second.replace(/\u200B/g, '')).toBe(first.replace(/\u200B/g, ''));
        expect(second).toContain(enText('story.home.editor.blocked.out-of-bounds'));
    });

    /**
     * The line is on SCREEN now, so an English noun dropped into a Japanese
     * sentence is visible rather than merely spoken. The store names the
     * piece by key and this component resolves it with the translator it
     * renders everything else with.
     */
    it('names the piece through i18n, not through the registrys English label', async () => {
        const ui = await setupWithEnglish([{ itemId: 'chair_wood', qty: 1 }]);
        ui.store.select('chair_wood');
        ui.sync();

        const def = getFurnitureDef('chair_wood')!;
        expect(announce(ui.root).textContent).toContain(
            enText('story.home.editor.selected').replace('{{item}}', enText(def.nameKey)),
        );
        // The store must not be handing the view a finished English string.
        expect(ui.store.announcement()!.itemKey).toBe(def.nameKey);
        expect(ui.store.announcement()!.params?.['item']).toBeUndefined();
    });

    it('announces the keyboard/pad route identically to the pointer one', async () => {
        const ui = await setup([{ itemId: 'lamp', qty: 1 }]);
        ui.press('ArrowDown');
        ui.press('Enter'); // take the lamp
        ui.press('p'); // to the cursor pane
        ui.store.setCursor({ x: 2, y: 2 });
        ui.press('Enter'); // place
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));
        ui.fixture.detectChanges();

        const line = (ui.fixture.nativeElement as HTMLElement).querySelector('.announce')!;
        expect(line.textContent).toContain('story.home.editor.placed');
    });
});

/**
 * The 2D/3D toggle (ticket #1583, step 2): a native button in the editor
 * with `aria-pressed`, a translated name and its own bindable action (V /
 * L3), behind `BALANCE.home3dEnabled` and the device gate. The choice is the
 * DEVICE's — localStorage, never the save — and the 3D view's own chrome is
 * `home-3d-overlay.component.spec.ts`'s.
 */
describe('HomeEditorComponent — the 2D/3D toggle', () => {
    const SHIPPED_HOME_3D = BALANCE.home3dEnabled;

    /**
     * `stored` defaults to '2d' — a player who chose 2D, which is where the
     * toggle's own tests start. `null` is a player who never chose, who gets
     * the default (3D, on a device that can).
     */
    async function setup3d(opts: {
        enabled?: boolean;
        block?: Home3dDeviceBlock | null;
        stored?: '2d' | '3d' | null;
        stocked?: { itemId: string; qty: number }[];
    } = {}) {
        const stored = opts.stored === undefined ? '2d' : opts.stored;
        if (stored) localStorage.setItem(HOME_RENDERER_STORAGE_KEY, stored);
        // The flag ships on (step 3); "off" is the balance knob turned down for one test.
        (BALANCE as { home3dEnabled: boolean }).home3dEnabled = opts.enabled ?? true;
        const device = vi.fn(() => opts.block ?? null);
        const ui = await setup(opts.stocked ?? [], {
            open: false,
            providers: [{ provide: HOME_3D_DEVICE, useValue: device }],
        });
        const home3d = TestBed.inject(Home3dOverlayService);
        home3d.setForced(opts.enabled ?? true);
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        const root: HTMLElement = ui.fixture.nativeElement;
        const button = () => root.querySelector<HTMLButtonElement>('.view-3d');
        return { ...ui, home3d, device, root, button };
    }

    afterEach(() => {
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
        (BALANCE as { home3dEnabled: boolean }).home3dEnabled = SHIPPED_HOME_3D;
    });

    it('ships on (ticket #1583, step 3)', () => {
        expect(SHIPPED_HOME_3D).toBe(true);
    });

    it('does not exist while the feature is off', async () => {
        const ui = await setup3d({ enabled: false });
        expect(ui.button()).toBeNull();
        const event = ui.press(ui.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0]);
        expect(event.defaultPrevented).toBe(false);
        expect(ui.home3d.isOpen()).toBe(false);
        expect(legendOf(ui.root).some(entry => entry.includes('story.home.editor.action.view-3d'))).toBe(false);
    });

    // Doc 77 §2.1 (A5, owner 2026-11-20): the flat 3D yard is no editor
    // surface, so a yard with no camp under it is edited in 2D, untoggled.
    it('is not offered on a yard with no camp under it, and comes back on a house room and over a camp', async () => {
        const ui = await setup3d({ stored: '3d' });
        expect(ui.home3d.isOpen()).toBe(true);
        for (let i = 0; i < ui.store.rooms().length && ui.store.room()?.id !== EXTERIOR_ID; i++) ui.store.nextRoom();
        expect(ui.store.room()?.id).toBe(EXTERIOR_ID);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.home3d.dockedView()).toBe('none');
        expect(ui.button()).toBeNull();
        expect(legendOf(ui.root).some(entry => entry.includes('story.home.editor.action.view-3d'))).toBe(false);
        // The key is left alone rather than swallowed.
        expect(ui.press(ui.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0]).defaultPrevented).toBe(false);
        // The device was asked once, as the editor opened: never on a room switch.
        expect(ui.device).toHaveBeenCalledOnce();

        // The camp under the yard lands (the room scene's yard camp): 3D is on offer again.
        const yard = ui.store.room()!;
        const detach = ui.home3d.attachYardCamp({ facts: () => ({}) as PlotFacts, frame: () => null, garden: () => ({ yard, day: null }) });
        ui.fixture.detectChanges();
        expect(ui.button()).not.toBeNull();
        detach();
        ui.fixture.detectChanges();
        expect(ui.button()).toBeNull();
        // A house room has the room view.
        ui.store.nextRoom();
        ui.fixture.detectChanges();
        expect(ui.store.room()?.id).not.toBe(EXTERIOR_ID);
        expect(ui.button()).not.toBeNull();
        expect(ui.device).toHaveBeenCalledOnce();
    });

    it('is a native, named toggle button that is not pressed in the 2D editor', async () => {
        const ui = await setup3d();
        const button = ui.button()!;
        expect(button.tagName).toBe('BUTTON');
        expect(button.type).toBe('button');
        expect(button.getAttribute('aria-pressed')).toBe('false');
        expect(button.disabled).toBe(false);
        expect(button.textContent).toContain('story.home.editor.action.view-3d');
        // The binding is in the legend beside every other verb.
        expect(legendOf(ui.root)).toContain(
            `${ui.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0].toUpperCase()} story.home.editor.action.view-3d`,
        );
    });

    it('switches to 3D by click, remembering the choice on this device and not in the save', async () => {
        const ui = await setup3d();
        const saved = JSON.stringify(ui.save.home);
        ui.button()!.click();
        ui.fixture.detectChanges();
        expect(ui.home3d.isOpen()).toBe(true);
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
        expect(ui.button()!.getAttribute('aria-pressed')).toBe('true');
        expect(JSON.stringify(ui.save.home)).toBe(saved);
    });

    it('switches to 3D by its key and by its pad button — the same action, remappable', async () => {
        const keyed = await setup3d();
        const event = keyed.press(keyed.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0]);
        expect(event.defaultPrevented).toBe(true);
        expect(keyed.home3d.isOpen()).toBe(true);
        await keyed.home3d.show2d();
        TestBed.resetTestingModule();

        const padded = await setup3d();
        padded.pad.press(LibGamepadButton.L3);
        expect(padded.home3d.isOpen()).toBe(true);
        await padded.home3d.show2d();
        TestBed.resetTestingModule();

        const remapped = await setup3d();
        const defaultViewKey = remapped.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        remapped.bindings.setBinding(INPUT_ACTIONS.HOME_VIEW_3D, { keys: ['k'] });
        expect(remapped.press(defaultViewKey).defaultPrevented).toBe(false);
        expect(remapped.press('v').defaultPrevented).toBe(false);
        remapped.press('k');
        expect(remapped.home3d.isOpen()).toBe(true);
    });

    it('is disabled with the reason in words beside it when the device cannot draw 3D', async () => {
        const ui = await setup3d({ block: 'no-webgl' });
        const button = ui.button()!;
        expect(button.disabled).toBe(true);
        const reason = ui.root.querySelector(`#${button.getAttribute('aria-describedby')}`);
        expect(reason?.textContent?.trim()).toBe('story.home.editor.view-3d-off.no-webgl');
        // The key is left alone rather than swallowed by a switch that cannot happen.
        expect(ui.press(ui.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0]).defaultPrevented).toBe(false);
        expect(ui.home3d.isOpen()).toBe(false);
        expect(legendOf(ui.root).some(entry => entry.includes('view-3d'))).toBe(false);
    });

    it('asks the device once per editor visit, not per change detection', async () => {
        const ui = await setup3d();
        ui.fixture.detectChanges();
        ui.press('ArrowDown');
        ui.fixture.detectChanges();
        expect(ui.device).toHaveBeenCalledOnce();
    });

    it('docked, its one 2D/3D toggle is a small "2D view" icon button with a tooltip, first in the header row, and Done is not in the row (owner playtest 2026-11-21)', async () => {
        const ui = await setup3d({ stored: null });
        expect(ui.home3d.isOpen()).toBe(true);
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        // No text "3D view" button, and no reason line: the view is up.
        expect(ui.button()).toBeNull();
        expect(ui.root.querySelector('.view-reason')).toBeNull();
        const row = ui.root.querySelector<HTMLElement>('.header-row')!;
        const to2d = row.querySelector<HTMLButtonElement>('button.to-2d')!;
        expect(to2d, 'the docked toggle').not.toBeNull();
        expect(row.firstElementChild, 'first in the row, the farthest from Done').toBe(to2d);
        expect(to2d.type).toBe('button');
        expect(to2d.classList.contains('lib-game-btn') || to2d.hasAttribute('libgamebtn')).toBe(true);
        expect(to2d.getAttribute('data-variant')).toBe('secondary');
        // An icon, named in words; the words are not drawn.
        expect(to2d.querySelector('lib-icon')?.getAttribute('name')).toBe('2d');
        expect(to2d.textContent?.trim()).toBe('');
        expect(to2d.getAttribute('aria-label')).toBe('story.home.view3d.to-2d');
        const viewKey = ui.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0].toUpperCase();
        expect(to2d.getAttribute('aria-keyshortcuts')).toBe(viewKey);
        // The tooltip is ngx-ui's, its words the key and the name.
        expect(ui.fixture.componentInstance['to2dTooltip']()).toBe(`[${viewKey}] story.home.view3d.to-2d`);
        // Done is the 3D surface's large button, not one of these.
        expect(row.querySelector('.done')).toBeNull();
        // A click is the toggle's route: back to the 2D editor.
        const show2d = vi.spyOn(ui.home3d, 'show2d');
        to2d.click();
        expect(show2d).toHaveBeenCalledOnce();
        // …and so is the key (`dispatch`); the docked copy's keydown needs
        // the real full-view claim, which this module does not mount.
        expect(ui.fixture.componentInstance['toggle3d']()).toBe(true);
        expect(show2d).toHaveBeenCalledTimes(2);
    });

    it('in 2D, keeps Done in its header row and draws no 2D icon', async () => {
        const ui = await setup3d();
        const row = ui.root.querySelector<HTMLElement>('.header-row')!;
        expect(row.querySelector('.done')?.textContent).toContain('story.home.editor.action.done');
        expect(row.querySelector('.to-2d')).toBeNull();
    });

    it('docked, back (B / Escape) steps out one layer a press: the piece in hand goes back, then the 3D view goes down and stores nothing (#4474)', async () => {
        const ui = await setup3d({ stored: null, stocked: [{ itemId: 'table', qty: 1 }] });
        expect(ui.home3d.isOpen()).toBe(true);
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        ui.store.select('table');
        ui.fixture.detectChanges();
        const preference = TestBed.inject(HomeRendererPreferenceService);
        const setRenderer = vi.spyOn(preference, 'setRenderer');
        const close = vi.spyOn(ui.home3d, 'close');
        // B and Escape both reach `back()`; the docked copy's pad route
        // needs the real full-view claim, which this module does not mount.
        const back = () => ui.fixture.componentInstance['back']();
        back();
        expect(close, 'the first press is the piece in hand').not.toHaveBeenCalled();
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.home3d.isOpen()).toBe(true);
        back();
        expect(close).toHaveBeenCalledOnce();
        expect(setRenderer).not.toHaveBeenCalled();
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        expect(ui.home3d.isOpen()).toBe(false);
        expect(ui.store.open()).toBe(true);
    });

    it('after a 3D failure this session, opens in 2D with the choice kept, until its own "3D view" tries again (owner 2026-11-19)', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ui = await setup3d({ stored: '3d' });
        expect(ui.home3d.isOpen()).toBe(true);
        // The full view's failure (`Home3dOverlayComponent.failed`): the room's hold, and down onto the 2D editor.
        const walk = TestBed.inject(Home3dWalkService);
        walk.fail('context-lost');
        await ui.home3d.close();
        ui.store.close();
        ui.fixture.detectChanges();
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        TestBed.tick();
        expect(ui.store.open()).toBe(true);
        expect(ui.home3d.isOpen(), 'no automatic retry').toBe(false);
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY), 'a failure is not a choice').toBe('3d');
        ui.button()!.click();
        ui.fixture.detectChanges();
        expect(walk.held()).toBe(false);
        expect(ui.home3d.isOpen()).toBe(true);
    });

    it('opens in the view the room is in: 3D when this visit carried it through the camp door over a stored 2D, until its own toggle chooses (decorate-entry e2e, 2026-11-21)', async () => {
        const ui = await setup3d({ stored: '2d' });
        expect(ui.home3d.isOpen(), 'a stored 2D, nothing carried').toBe(false);
        ui.store.close();
        ui.fixture.detectChanges();
        const walk = TestBed.inject(Home3dWalkService);
        walk.carryThroughDoor('3d');
        walk.enterRoom();
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        TestBed.tick();
        expect(ui.home3d.isOpen(), 'walking the room in 3D, Decorate opens in 3D').toBe(true);
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY), 'the walk in stored nothing').toBe('2d');
        // The docked surface's toggle is a choice made in the room: it wins
        // over the carry, so walk mode after the editor and the next editor follow it.
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        expect(ui.fixture.componentInstance['toggle3d']()).toBe(true);
        await ui.home3d.close();
        expect(walk.renderer()).toBe('2d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
    });

    it('reopens in 3D for a player who left it in 3D — on a device that can', async () => {
        const remembered = await setup3d({ stored: '3d' });
        expect(remembered.home3d.isOpen()).toBe(true);
        await remembered.home3d.show2d();
        TestBed.resetTestingModule();

        const blocked = await setup3d({ stored: '3d', block: 'no-webgl' });
        expect(blocked.home3d.isOpen()).toBe(false);
    });

    /**
     * The default view (owner playtest 2026-10-07: "the 3D view should be
     * the DEFAULT view"). Three players: one who never chose, one who chose
     * 2D, one whose device cannot draw 3D.
     */
    describe('the default view', () => {
        it('opens in 3D for a player who never chose, without storing a choice for them', async () => {
            const ui = await setup3d({ stored: null });
            expect(ui.home3d.isOpen()).toBe(true);
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
            // 2D is one press away on the same labelled toggle — and THAT
            // press is the choice, remembered from then on.
            expect(ui.button()!.getAttribute('aria-pressed')).toBe('true');
            expect(ui.button()!.disabled).toBe(false);
            ui.fixture.detectChanges();
            // (This copy is the 2D editor UNDER the surface; the route out is
            // the surface's "2D view", which is `show2d`.)
            await ui.home3d.show2d();
            expect(ui.home3d.isOpen()).toBe(false);
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
        });

        it('opens in 2D for a player who chose 2D', async () => {
            const ui = await setup3d({ stored: '2d' });
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.button()!.getAttribute('aria-pressed')).toBe('false');
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
        });

        it('opens in 2D, with the reason shown, on a device with no WebGL 2', async () => {
            const ui = await setup3d({ stored: null, block: 'no-webgl' });
            expect(ui.home3d.isOpen()).toBe(false);
            expect(ui.button()!.disabled).toBe(true);
            expect(ui.root.querySelector('.view-reason')?.textContent?.trim()).toBe(
                'story.home.editor.view-3d-off.no-webgl',
            );
            // Nothing stored: the same player on a device that can gets 3D.
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        });

        it('does not open the 3D view (or fetch its chunk) before the editor opens', async () => {
            const ui = await setup([], {
                open: false,
                providers: [{ provide: HOME_3D_DEVICE, useValue: () => null }],
            });
            ui.store.setInsideHouse(true);
            ui.fixture.detectChanges();
            // The overlay that @defers the chunk mounts only while isOpen().
            expect(TestBed.inject(Home3dOverlayService).isOpen()).toBe(false);
            await ui.store.openEditor();
            ui.fixture.detectChanges();
            expect(TestBed.inject(Home3dOverlayService).isOpen()).toBe(true);
        });
    });

    it('takes the 3D view down with the editor it is a view of', async () => {
        const ui = await setup3d();
        ui.button()!.click();
        expect(ui.home3d.isOpen()).toBe(true);
        ui.store.setInsideHouse(false);
        ui.fixture.detectChanges();
        expect(ui.home3d.isOpen()).toBe(false);
    });
});

/**
 * The Controls entry (owner playtest 2026-10-07: the controls "should be in
 * an options menu and not clog up the space for the UI"). ONE labelled
 * button in the header, `?` and START, all opening the Controls dialog at the
 * home's section; and a one-line tip, once per device.
 */
describe('HomeEditorComponent — the Controls entry', () => {
    const header = (root: HTMLElement) => root.querySelector('.frame-head')!;
    const button = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.controls-button')!;
    const opened = () => vi.mocked(TestBed.inject(DialogService).openDialog);

    afterEach(() => localStorage.removeItem(HOME_EDITOR_CONTROLS_HINT_KEY));

    it('is one native, named button in the header, with a 24 px target and its key exposed', async () => {
        const ui = await setup();
        const root: HTMLElement = ui.fixture.nativeElement;
        expect(header(root).querySelectorAll('.controls-button')).toHaveLength(1);
        const controls = button(root);
        expect(controls.tagName).toBe('BUTTON');
        expect(controls.type).toBe('button');
        expect(controls.disabled).toBe(false);
        // The glyph is decoration; the WORD is the name (2.5.3, 4.1.2).
        expect(controls.querySelector('.glyph')!.getAttribute('aria-hidden')).toBe('true');
        expect(controls.textContent).toContain('story.home.editor.action.controls');
        expect(controls.getAttribute('aria-keyshortcuts')).toBe('?');
        // Design space: 24 CSS px is 24.5 design px over --ui-scale (2.5.8),
        // as the tabs state it; the focus ring is the global .lib-game-btn one.
        const rule = /\n\s*\.controls-button,\s*\n\s*\.hint-dismiss\s*\{([^}]*)\}/.exec(EDITOR_SOURCE)![1];
        expect(rule).toMatch(/min-width:\s*calc\(24\.5px \/ var\(--ui-scale, 1\)\)/);
        expect(rule).toMatch(/min-height:\s*calc\(24\.5px \/ var\(--ui-scale, 1\)\)/);
        expect(controls.classList).toContain('lib-game-btn');
    });

    it('opens the Controls dialog at the "Home editor" section by click, ? and START', async () => {
        const ui = await setup();
        const root: HTMLElement = ui.fixture.nativeElement;
        const expected = [CONTROLS_DIALOG, { data: { section: 'homeEditor' }, autoFocus: false }] as const;

        button(root).click();
        expect(opened()).toHaveBeenLastCalledWith(...expected);

        // `?` as a browser sends it: Shift held, key '?'.
        const event = ui.press('?', { shiftKey: true });
        expect(event.defaultPrevented).toBe(true);
        expect(opened()).toHaveBeenCalledTimes(2);
        expect(opened()).toHaveBeenLastCalledWith(...expected);

        ui.pad.press(LibGamepadButton.START);
        expect(opened()).toHaveBeenCalledTimes(3);
        expect(opened()).toHaveBeenLastCalledWith(...expected);
        // START no longer closes the editor; the editor is still there behind it.
        expect(ui.store.open()).toBe(true);
    });

    it('follows a remap of its key', async () => {
        const ui = await setup([], { remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_CONTROLS, { keys: ['k'] }) });
        expect(ui.press('?', { shiftKey: true }).defaultPrevented).toBe(false);
        ui.press('k');
        expect(opened()).toHaveBeenCalledTimes(1);
        expect(button(ui.fixture.nativeElement).getAttribute('aria-keyshortcuts')).toBe('K');
    });

    it('opens the "Home in 3D" section from the editor docked in the 3D view', async () => {
        const ui = await setup([], { open: false });
        ui.fixture.componentRef.setInput('docked', true);
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        button(ui.fixture.nativeElement).click();
        expect(opened()).toHaveBeenLastCalledWith(CONTROLS_DIALOG, {
            data: { section: 'home3d' },
            autoFocus: false,
        });
    });

    describe('the first-time tip', () => {
        const tip = (root: HTMLElement) => root.querySelector<HTMLElement>('.controls-hint');

        it('is one line, once per device: shown on the first visit, not on the next', async () => {
            const ui = await setup();
            const root: HTMLElement = ui.fixture.nativeElement;
            expect(tip(root)?.textContent).toContain('story.home.editor.controls-hint');
            expect(tip(root)!.querySelectorAll('p, ul, ol')).toHaveLength(0);
            expect(localStorage.getItem(HOME_EDITOR_CONTROLS_HINT_KEY)).not.toBeNull();

            ui.store.close();
            ui.fixture.detectChanges();
            await ui.store.openEditor();
            ui.fixture.detectChanges();
            expect(tip(root)).toBeNull();

            // …and a fresh session on the same device does not show it either.
            TestBed.resetTestingModule();
            const again = await setup();
            expect(tip(again.fixture.nativeElement)).toBeNull();
        });

        it('has a named dismiss button that takes it away', async () => {
            const ui = await setup();
            const root: HTMLElement = ui.fixture.nativeElement;
            const dismiss = tip(root)!.querySelector<HTMLButtonElement>('button')!;
            expect(dismiss.type).toBe('button');
            expect(dismiss.getAttribute('aria-label')).toBe('story.home.editor.controls-hint-dismiss');
            dismiss.click();
            ui.fixture.detectChanges();
            expect(tip(root)).toBeNull();
        });

        it('goes once the player opens Controls — it has done its job', async () => {
            const ui = await setup();
            const root: HTMLElement = ui.fixture.nativeElement;
            expect(tip(root)).not.toBeNull();
            button(root).click();
            ui.fixture.detectChanges();
            expect(tip(root)).toBeNull();
            expect(TestBed.inject(HomeEditorControlsHintService).visible()).toBe(false);
        });
    });
});

/**
 * B with START on Controls (owner, 2026-10-07): B is the pad's way to Done,
 * and it must stay ONE step back — never out of the editor while a piece is
 * in hand, from the room, or while a panel is up over it, including on the
 * very press that closed that panel.
 */
describe('HomeEditorComponent — lift and carry, and Put away', () => {
    /** A table set down at (2,2) with nothing left in storage, the room pane showing. */
    async function withPlacedTable(options: SetupOptions = {}) {
        const ui = await setup([{ itemId: 'table', qty: 1 }], options);
        ui.store.select('table');
        expect(await ui.store.placeAt({ x: 2, y: 2 })).toBe(true);
        showPane(ui.fixture, 'cursor');
        ui.fixture.detectChanges();
        const table = { ...ui.store.room()!.placed[0] };
        return { ...ui, table, root: ui.fixture.nativeElement as HTMLElement };
    }

    const button = barButton;

    it('Enter on a placed piece lifts it, and the next Enter moves it — no storeroom trip', async () => {
        const ui = await withPlacedTable();
        const takeItem = vi.spyOn(ui.save, 'takeHomeItem');
        const placeItem = vi.spyOn(ui.save, 'placeHomeItem');

        ui.press('Enter');
        expect(ui.store.lifting()).toBe(true);
        expect(ui.store.heldFurnitureId()).toBe('table');
        expect(ui.store.room()!.placed).toEqual([]);

        ui.press('ArrowRight');
        ui.press('ArrowRight');
        ui.press('Enter');
        await vi.waitFor(() => expect(ui.store.lifting()).toBe(false));

        expect(ui.store.room()!.placed).toEqual([{ ...ui.table, x: 4 }]);
        expect(takeItem).not.toHaveBeenCalled();
        expect(placeItem).not.toHaveBeenCalled();
        expect(ui.save.storage).toEqual([]);
    });

    it('pad A lifts and places the same way', async () => {
        const ui = await withPlacedTable();
        ui.pad.press(LibGamepadButton.A);
        expect(ui.store.lifting()).toBe(true);
        ui.pad.press(LibGamepadButton.X); // turned in hand
        ui.pad.press(LibGamepadButton.DPAD_RIGHT);
        ui.pad.press(LibGamepadButton.A);
        await vi.waitFor(() => expect(ui.store.lifting()).toBe(false));
        expect(ui.store.room()!.placed).toEqual([{ ...ui.table, x: 3, rot: (ui.table.rot + 1) % 4 }]);
    });

    it('over the 2D room, Enter selects and the bar\'s Move lifts; carrying, it offers Place and Put away', async () => {
        const ui = await withPlacedTable();
        const bar = drawBar(ui);
        // No verb row in the editor any more: the bar is the one place.
        expect(ui.root.querySelector('.actions')).toBeNull();
        ui.press('Enter');
        expect(bar.mode()).toBe('selected');
        expect(ui.store.lifting()).toBe(false);
        ui.fixture.detectChanges();
        button(ui.root, 'move').click();
        await vi.waitFor(() => expect(ui.store.lifting()).toBe(true));
        ui.fixture.detectChanges();
        expect(button(ui.root, 'place')).not.toBeNull();
        expect(button(ui.root, 'put-away')).not.toBeNull();
        expect(button(ui.root, 'rotate')).not.toBeNull();
        expect(button(ui.root, 'free')).not.toBeNull();
    });

    it('draws no bar of its own under the 3D view, which draws the surface\'s', async () => {
        const ui = await withPlacedTable();
        drawBar(ui);
        ui.store.openPieceMenu();
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('app-home-piece-toolbar.piece-toolbar-2d')).not.toBeNull();
        const overlay = TestBed.inject(Home3dOverlayService);
        overlay.setForced(true);
        void overlay.open();
        expect(overlay.isOpen()).toBe(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('app-home-piece-toolbar.piece-toolbar-2d')).toBeNull();
    });

    it('the Put away button stores a lifted piece', async () => {
        const ui = await withPlacedTable();
        drawBar(ui);
        ui.store.lift();
        ui.fixture.detectChanges();
        expect(ui.store.lifting()).toBe(true);

        button(ui.root, 'put-away').click();
        await vi.waitFor(() => expect(ui.store.lifting()).toBe(false));

        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.store.room()!.placed).toEqual([]);
        expect(ui.save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);
    });

    it('the Put away button stores the piece under the cursor with empty hands', async () => {
        const ui = await withPlacedTable();
        drawBar(ui);
        ui.store.setCursor({ x: 3, y: 3 });
        expect(ui.store.openPieceMenu()).toBe(true);
        ui.fixture.detectChanges();
        button(ui.root, 'put-away').click();
        await vi.waitFor(() => expect(ui.store.room()!.placed).toEqual([]));
        expect(ui.save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);
    });

    it('Delete puts away, from either state, and is swallowed as the editor\'s', async () => {
        const ui = await withPlacedTable();
        ui.press('Enter');
        expect(ui.store.lifting()).toBe(true);
        const event = ui.press('Delete');
        expect(event.defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(ui.store.lifting()).toBe(false));
        expect(ui.save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);

        // Undo puts it back; Delete with empty hands stores it again.
        expect(await ui.store.undo()).toBe(true);
        expect(ui.store.room()!.placed).toEqual([ui.table]);
        ui.store.setCursor({ x: 2, y: 2 });
        ui.press('Delete');
        await vi.waitFor(() => expect(ui.store.room()!.placed).toEqual([]));
    });

    it('answers to the key the player bound Put away to, and no longer to Delete', async () => {
        const ui = await withPlacedTable({
            remap: bindings => bindings.setBinding(INPUT_ACTIONS.HOME_PUT_AWAY, { keys: ['p'] }),
        });
        ui.store.setCursor({ x: 2, y: 2 });
        expect(ui.press('Delete').defaultPrevented).toBe(false);
        expect(ui.store.room()!.placed).toEqual([ui.table]);
        ui.press('p');
        await vi.waitFor(() => expect(ui.store.room()!.placed).toEqual([]));
    });

    it('B puts a lifted piece back where it was and stays in the room', async () => {
        const ui = await withPlacedTable();
        ui.pad.press(LibGamepadButton.A);
        ui.pad.press(LibGamepadButton.DPAD_RIGHT);
        expect(ui.store.lifting()).toBe(true);

        ui.pad.press(LibGamepadButton.B);

        expect(ui.store.lifting()).toBe(false);
        expect(ui.store.room()!.placed).toEqual([ui.table]);
        expect(paneOf(ui.fixture)).toBe('cursor');
        expect(ui.store.open()).toBe(true);
    });
});

describe('HomeEditorComponent — B backs out one step, and only then leaves', () => {
    /** A dialog layer whose state the test sets: open or not, and whether it took this press. */
    function dialogLayer() {
        const layer = { open: false, tookPress: false };
        return {
            layer,
            provider: {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => layer.open,
                    handledPadPress: () => layer.tookPress,
                    open: vi.fn(),
                },
            },
        };
    }

    it('puts a held piece back on the palette and stays open', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.store.select('table');
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.store.open()).toBe(true);
    });

    it('from the room, with a piece in hand, goes back to the palette and stays open', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.A);
        ui.fixture.detectChanges();
        expect(paneOf(ui.fixture)).toBe('cursor');
        ui.pad.press(LibGamepadButton.B);
        expect(paneOf(ui.fixture)).toBe('palette');
        expect(ui.store.open()).toBe(true);
    });

    it('from the room with empty hands, goes back to the palette and stays open', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        showPane(ui.fixture, 'cursor');
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.B);
        expect(paneOf(ui.fixture)).toBe('palette');
        expect(ui.store.open()).toBe(true);
    });

    it('does nothing while a panel is open over the editor — nor on the press that closed it', async () => {
        const { layer, provider } = dialogLayer();
        const ui = await setup([{ itemId: 'table', qty: 1 }], { providers: [provider] });
        layer.open = true;
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(true);
        // The B that closed the Controls dialog: the layer is shut by the
        // time the editor hears it, and the layer says it took the press.
        layer.open = false;
        layer.tookPress = true;
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(true);
        // …and the same for the keyboard: CDK closes on Escape and marks it.
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        escape.preventDefault();
        document.body.dispatchEvent(escape);
        expect(ui.store.open()).toBe(true);
        // The next B, aimed at the editor itself, is Done.
        layer.tookPress = false;
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(false);
    });
});

describe('HomeEditorComponent — the first-time tip names the device in hand', () => {
    afterEach(() => localStorage.removeItem(HOME_EDITOR_CONTROLS_HINT_KEY));

    it('says ? on a keyboard, START on a pad, and the button on touch', async () => {
        const ui = await setupWithEnglish();
        const input = TestBed.inject(InputDeviceService);
        const tip = () => ui.root.querySelector('.controls-hint-text')?.textContent?.trim();
        const said = (key: string) => enText('story.home.editor.controls-hint').replace('{{key}}', key);

        input.use('keyboard');
        ui.sync();
        expect(tip()).toBe(said('?'));

        input.use('gamepad');
        ui.sync();
        expect(tip()).toBe(said(padGlyph(LibGamepadButton.START)));

        input.use('touch');
        ui.sync();
        expect(tip()).toBe(enText('story.home.editor.controls-hint-touch'));

        // A remap is the player's button, not START.
        input.use('gamepad');
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.HOME_CONTROLS, { buttons: [LibGamepadButton.R3] });
        ui.sync();
        expect(tip()).toBe(said(padGlyph(LibGamepadButton.R3)));
    });
});

describe('HomeEditorComponent — the Sets pane (doc 58 §4.2.1)', () => {
    /** A cabin with three Woodland Cottage pieces down and the Music Room finished. */
    const HOME = {
        id: 'main',
        tier: 1,
        rooms: [{
            id: 'main', w: 8, h: 6,
            placed: [
                ...['cottage_acorn_lamp', 'cottage_birdhouse', 'cottage_fern'].map((id, i) => (
                    { instanceId: `${id}-${i + 1}`, furnitureId: id, x: 1 + i, y: 2, rot: 0 })),
                ...['music_drum', 'music_gramophone', 'music_guitar', 'music_harp'].map((id, i) => (
                    { instanceId: `${id}-${i + 4}`, furnitureId: id, x: 1 + i, y: 4, rot: 0 })),
            ],
        }],
    };
    const setRows = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('li.row[aria-posinset]'));
    const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('draws one cursor-list row per set: name, progress, and what is missing or what it gives', async () => {
        const ui = await setupWithEnglish([], HOME);
        setPane(ui.fixture, 'sets');
        ui.sync();
        await ui.fixture.whenStable();

        const tab = ui.root.querySelector('[role="tab"][aria-selected="true"]');
        expect(text(tab!)).toContain(enText('story.home.editor.tab.sets'));
        const rows = setRows(ui.root);
        // pageSize="auto" cannot measure in jsdom, so this is the window it
        // drew; the set size is the whole table either way.
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[0].getAttribute('aria-posinset')).toBe('1');
        expect(rows[0].getAttribute('aria-setsize')).toBe(String(FURNITURE_SETS.length));

        const cottage = rows[0];
        expect(text(cottage)).toContain('Woodland Cottage');
        expect(text(cottage.querySelector('.row-count')!)).toBe('3 / 4');
        expect(text(cottage.querySelector('.row-set-detail')!)).toBe('Missing: Honey Pot, Log Stool, Mushroom Stool');
        expect(cottage.classList).not.toContain('complete');
        // The control carries the whole row, because its aria-label replaces
        // what is inside it for a screen reader.
        expect(cottage.querySelector('button')!.getAttribute('aria-label')).toBe(
            'Woodland Cottage, 3 / 4, Missing: Honey Pot, Log Stool, Mushroom Stool',
        );

        const music = rows.find(row => text(row).includes('Music Room'));
        expect(music).toBeDefined();
        // Complete is WORDS, not only the green.
        expect(music!.classList).toContain('complete');
        expect(text(music!.querySelector('.row-count')!)).toBe('4 / 4');
        expect(text(music!.querySelector('.row-set-detail')!)).toBe(
            `Complete: ${enText('story.home.set-effects.music')}`,
        );
    });

    it('keeps one tab stop, takes focus when the pane opens, and moves it with the arrows', async () => {
        const ui = await setup();
        const pane = () => paneOf(ui.fixture);
        // Sets is the Bag's second tab (#4474 part 3): one E from Furniture.
        ui.press('e');
        await ui.fixture.whenStable();
        expect(pane()).toBe('sets');
        const buttons = ui.rows();
        expect(buttons.length).toBeGreaterThan(1);
        expect(buttons.filter(b => b.getAttribute('tabindex') === '0')).toHaveLength(1);
        // Focus followed the switch onto the cursor row …
        expect(document.activeElement).toBe(ui.rows()[0]);
        expect(ui.rows()[0].getAttribute('aria-current')).toBe('true');
        // … and the next one steps, carrying the single tab stop along.
        ui.press('ArrowDown');
        expect(document.activeElement).toBe(ui.rows()[1]);
        expect(ui.rows()[1].getAttribute('tabindex')).toBe('0');
        expect(ui.rows()[0].getAttribute('tabindex')).toBe('-1');
    });

    it('takes a missing piece the player owns on Enter, pad A or a tap, and carries it to the room', async () => {
        const ui = await setup([{ itemId: 'cottage_fern', qty: 1 }, { itemId: 'winter_cocoa', qty: 1 }]);
        const pane = () => paneOf(ui.fixture);
        const toSets = async () => {
            ui.store.cancelHeld();
            showPane(ui.fixture, 'sets');
            ui.fixture.detectChanges();
            await ui.fixture.whenStable();
        };

        await toSets();
        ui.press('Enter'); // keyboard: the cursor row is Woodland Cottage
        expect(ui.store.heldFurnitureId()).toBe('cottage_fern');
        expect(pane()).toBe('cursor');

        await toSets();
        ui.pad.press(LibGamepadButton.A); // pad
        ui.fixture.detectChanges();
        expect(ui.store.heldFurnitureId()).toBe('cottage_fern');
        expect(pane()).toBe('cursor');

        await toSets();
        // Winter Lodge is the sixth set, and a tap needs nothing focused first.
        const winter = (ui.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[aria-posinset="6"] .row-button');
        expect(winter).not.toBeNull();
        winter!.click(); // touch
        ui.fixture.detectChanges();
        expect(ui.store.heldFurnitureId()).toBe('winter_cocoa');
        expect(pane()).toBe('cursor');
    });

    it('stays on the row and says why when there is nothing to take', async () => {
        const ui = await setup();
        showPane(ui.fixture, 'sets');
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        ui.press('Enter');
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(paneOf(ui.fixture)).toBe('sets');
        expect(ui.store.announcement()?.key).toBe('story.home.editor.sets.none-owned');
        expect(document.activeElement).toBe(ui.rows()[0]);
    });

    it('speaks a completion with the set and its effect in the reader\'s language', async () => {
        const ui = await setupWithEnglish(
            [{ itemId: 'cottage_honey_pot', qty: 1 }],
            HOME,
        );
        ui.store.select('cottage_honey_pot');
        expect(await ui.store.placeAt({ x: 5, y: 3 })).toBe(true);
        ui.sync();
        const line = text(ui.root.querySelector('.announce')!).replace(/\u200B/g, '');
        expect(line).toBe(`Set complete: Woodland Cottage (${enText('story.home.set-effects.cottage')})`);
        expect(line).toBe('Set complete: Woodland Cottage (fireflies drift here now)');
    });

    it('names the piece a row will put in hand, on the cursor row only', async () => {
        const ui = await setupWithEnglish([{ itemId: 'cottage_honey_pot', qty: 1 }], HOME);
        showPane(ui.fixture, 'sets');
        ui.sync();
        await ui.fixture.whenStable();
        ui.sync();
        const rows = setRows(ui.root);
        const badges = () => Array.from(ui.root.querySelectorAll('.row-action')).map(text);
        const press = (key: string) => {
            (document.activeElement ?? document.body).dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
            );
            ui.sync();
        };
        // The cottage row is the cursor row, and the Honey Pot is the first
        // missing piece owned: one badge, before anything is pressed.
        expect(badges()).toEqual(['Place Honey Pot']);
        expect(rows[0].querySelector('.row-action')).not.toBeNull();
        // A reader hears it in the row's name, which replaces the badge.
        expect(rows[0].querySelector('button')!.getAttribute('aria-label')).toBe(
            'Woodland Cottage, 3 / 4, Missing: Honey Pot, Log Stool, Mushroom Stool, Place Honey Pot',
        );

        // A row whose "yes" would refuse promises nothing, highlighted or not.
        press('ArrowDown');
        expect(document.activeElement).toBe(rows[1].querySelector('button'));
        expect(badges()).toEqual([]);
        expect(rows[1].querySelector('button')!.getAttribute('aria-label')).not.toContain('Place');

        // And what it named is what the press takes.
        press('ArrowUp');
        ui.fixture.componentInstance['takeSetRow']('cottage');
        expect(ui.store.heldFurnitureId()).toBe('cottage_honey_pot');
    });
});

describe('reconciliation notice', () => {
    it('translates the count with the editor closed, retains it on opening, and only one copy speaks', async () => {
        const ui = await setup([], { open: false, providers: [
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, string>) => key === 'story.home.editor.reconciled'
                    ? `${params?.['count']} pieces went back to storage` : key,
            } },
        ] });
        ui.save.home = { ...ui.save.home, rooms: [{ id: 'main', w: 8, h: 6, placed: [
            { instanceId: 'outside-1', furnitureId: 'lamp', x: 99, y: 2, rot: 0, layer: 'object' },
            { instanceId: 'outside-2', furnitureId: 'lamp', x: 99, y: 2, rot: 0, layer: 'object' },
        ] }] };
        await ui.store.loadForView();
        ui.fixture.detectChanges();
        const root: HTMLElement = ui.fixture.nativeElement;
        const notice = () => root.querySelector<HTMLElement>('.reconciliation-notice')!;
        expect(ui.store.open()).toBe(false);
        expect(notice().textContent).toContain('2 pieces went back to storage');
        expect(notice().getAttribute('role')).toBe('status');
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        expect(notice().textContent).toContain('2 pieces went back to storage');
        expect(ui.store.announcement()?.key).toBe('story.home.editor.opened');
        const docked = TestBed.createComponent(HomeEditorComponent);
        docked.componentRef.setInput('docked', true);
        const home3d = TestBed.inject(Home3dOverlayService);
        void home3d.open();
        ui.fixture.detectChanges(); docked.detectChanges();
        const dockedRoot: HTMLElement = docked.nativeElement;
        const copies = [notice(), dockedRoot.querySelector<HTMLElement>('.reconciliation-notice')!];
        expect(copies.every(copy => copy.textContent?.includes('2 pieces went back to storage'))).toBe(true);
        expect(copies.filter(copy => copy.getAttribute('aria-live') === 'polite')).toHaveLength(1);
        expect(copies.filter(copy => copy.getAttribute('role') === 'status')).toHaveLength(1);
        docked.destroy();
        await home3d.close();
    });
});

describe('HomeEditorComponent — my friend plot by keyboard alone (doc 22 §6.4, WCAG 2.1.1)', () => {
    let stopServer: (() => void) | null = null;
    afterEach(() => {
        stopServer?.();
        stopServer = null;
        TestBed.inject(HttpTestingController).verify();
    });

    it('opens on my deed with the editor key, names whose plot it is, and places with Enter', async () => {
        const puts: unknown[] = [];
        let version = 3;
        let placed: unknown[] = [];
        const row = () => ({
            slot: 1, mayDecorate: true, placed, version, updatedAt: '2026-10-16T00:00:00Z',
            owner: { userId: 5, teamName: 'Team 5', alias: 'Calm Eevee #5', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 2 },
        });
        const respond = (request: HttpRequest<unknown>): PmdApiAnswer => {
            if (request.method === 'PUT') {
                const body = JSON.parse(String(request.serializeBody())) as { placed: unknown[] };
                puts.push(body);
                placed = body.placed;
                version++;
                return { status: 204 };
            }
            if (request.url.endsWith('/plots/mine')) {
                return { body: { deeds: [{ ...row(), host: { ...row().owner, userId: 328 } }], refunds: [] } };
            }
            const empty = (slot: number) => ({ slot, owner: null, mayDecorate: false, placed: [], version: 0, updatedAt: '' });
            return { body: { plots: [empty(0), row(), empty(2)], viewer: { isFriend: true, canBuy: false, ownedSlot: 1 } } };
        };
        const ui = await setup([{ itemId: 'crate', qty: 1 }], {
            open: false,
            providers: [
                { provide: PmdAuthService, useValue: {
                    user: signal({ id: 5 }), isSignedIn: signal(true), accountVersion: 1, renewSession: async () => false,
                } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureException: vi.fn(), captureDegradation: vi.fn() } },
            ],
        });
        stopServer = startPmdApiServer(TestBed.inject(HttpTestingController), respond).stop;
        const root: HTMLElement = ui.fixture.nativeElement;
        const hudDock = mountDock();
        await ui.store.loadForView();
        // The slot view hands over my deed and opens the door.
        ui.store.setPlotTarget({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: true });
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        hudDock.sync();
        const dock = Array.from(hudDock.root.querySelectorAll('.dock-button')).map(button => button.textContent?.trim());
        // Nobody lives on a lot: Decorate is the house's one dock item.
        expect(dock).toEqual(['[F] story.home.editor.action.decorate']);
        expect(hudDock.root.querySelectorAll('.hud-dock-item')).toHaveLength(1);

        ui.press(ui.bindings.keysFor(INPUT_ACTIONS.HOME_EDITOR)[0]);
        await vi.waitFor(() => expect(ui.store.open()).toBe(true));
        ui.fixture.detectChanges();
        expect(ui.store.plotMode()).toBe(true);
        expect(root.querySelector('h2.title')?.textContent).toContain('story.home.plots.editor.title');
        const tabs = Array.from(root.querySelectorAll('[role="tab"]')).map(tab => tab.textContent ?? '');
        expect(tabs.some(text => text.includes('story.home.editor.tab.swatches'))).toBe(false);

        // The same loop as at home: Down to the row, Enter to take it, arrows, Enter.
        ui.press('ArrowDown');
        ui.press('Enter');
        expect(ui.store.heldFurnitureId()).toBe('crate');
        const start = ui.store.cursor();
        ui.press('ArrowDown');
        ui.press('ArrowRight');
        expect(ui.store.cursor()).toEqual({ x: start.x + 1, y: start.y + 1 });
        ui.press('Enter');
        await vi.waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0]).toMatchObject({ baseVersion: 3, placed: [{ furnitureId: 'crate', x: start.x + 1, y: start.y + 1 }] });
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));
        // Nothing left the storeroom: placing on a deed transfers nothing.
        expect(await ui.save.getStorage()).toEqual([{ itemId: 'crate', qty: 1, lockedQty: 0 }]);
    });
});

/**
 * Friend-plot decorating in the docked 3D editor (doc 77 §4, C1; reverses
 * doc 58 §1.6). The toggle is offered on my deed's lot under the same switch
 * and device checks as at home, when the lot has its camp under it: the
 * docked view is the camp view in editor mode over the lot the store is
 * editing (doc 77 §2.1, A5; `camp-3d-editor-mode.spec.ts` shows it drawn).
 * A lot with no camp has no 3D editor surface, so no toggle, and the lot is
 * edited in 2D. A tap on the 3D yard is `home3dTap` over the same store, so
 * it is the plot's layout PUT, never a save write. MP-1 stays the store's: a
 * visitor with no deed of their own on screen has no editor, so no toggle
 * and no view.
 */
describe('HomeEditorComponent — my friend plot in the docked 3D view (doc 77 §4, C1)', () => {
    const SHIPPED_HOME_3D = BALANCE.home3dEnabled;
    let stopServer: (() => void) | null = null;
    afterEach(() => {
        stopServer?.();
        stopServer = null;
        TestBed.inject(HttpTestingController).verify();
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
        (BALANCE as { home3dEnabled: boolean }).home3dEnabled = SHIPPED_HOME_3D;
    });

    async function standInLot(opts: { block?: Home3dDeviceBlock | null; visiting?: boolean; deed?: boolean; camp?: boolean } = {}) {
        (BALANCE as { home3dEnabled: boolean }).home3dEnabled = true;
        const puts: { placed: unknown[]; baseVersion: number }[] = [];
        let version = 3;
        let placed: unknown[] = [];
        const row = () => ({
            slot: 1, mayDecorate: true, placed, version, updatedAt: '2026-10-16T00:00:00Z',
            owner: { userId: 5, teamName: 'Team 5', alias: 'Calm Eevee #5', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 2 },
        });
        const respond = (request: HttpRequest<unknown>): PmdApiAnswer => {
            if (request.method === 'PUT') {
                const body = JSON.parse(String(request.serializeBody())) as { placed: unknown[]; baseVersion: number };
                puts.push(body);
                placed = body.placed;
                version++;
                return { status: 204 };
            }
            const empty = (slot: number) => ({ slot, owner: null, mayDecorate: false, placed: [], version: 0, updatedAt: '' });
            return { body: { plots: [empty(0), row(), empty(2)], viewer: { isFriend: true, canBuy: false, ownedSlot: 1 } } };
        };
        const ui = await setup([{ itemId: 'crate', qty: 1 }], {
            open: false,
            providers: [
                { provide: HOME_3D_DEVICE, useValue: vi.fn(() => opts.block ?? null) },
                { provide: PmdAuthService, useValue: {
                    user: signal({ id: 5 }), isSignedIn: signal(true), accountVersion: 1, renewSession: async () => false,
                } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureException: vi.fn(), captureDegradation: vi.fn() } },
                ...(opts.visiting ? [{ provide: HomeVisitStore, useValue: {
                    readOnly: () => true, notifyHomeChanged: vi.fn(), notifyPlotSaved: vi.fn(),
                } }] : []),
            ],
        });
        stopServer = startPmdApiServer(TestBed.inject(HttpTestingController), respond).stop;
        const home3d = TestBed.inject(Home3dOverlayService);
        home3d.setForced(true);
        // The room scene's camp under the lot (`PlotScene.yardCampSource`), on a camp the 3D view draws.
        if (opts.camp !== false) {
            home3d.attachYardCamp({
                facts: () => ({}) as PlotFacts,
                frame: () => null,
                garden: () => ({ yard: ui.store.room() ?? null, day: null }),
            });
        }
        await ui.store.loadForView();
        // What the slot view hands over: my deed, or (somebody else's slot) nothing.
        ui.store.setPlotTarget(opts.deed === false ? null : { host: 328, hostName: 'Team 328', slot: 1, mayDecorate: true });
        ui.store.setInsideHouse(true);
        ui.fixture.detectChanges();
        const root: HTMLElement = ui.fixture.nativeElement;
        return { ...ui, home3d, root, puts, button: () => root.querySelector<HTMLButtonElement>('.view-3d') };
    }

    it('offers the toggle on my lot and opens the docked view on it, the lot as the room', async () => {
        const ui = await standInLot();
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        expect(ui.store.plotMode()).toBe(true);
        // A player who never chose gets 3D, as at home: the docked view is up.
        expect(ui.home3d.isOpen()).toBe(true);
        expect(ui.button()).not.toBeNull();
        expect(ui.button()!.disabled).toBe(false);
        expect(ui.button()!.getAttribute('aria-pressed')).toBe('true');
        // The docked copy is the editor on the same lot: what the 3D view draws.
        const docked = TestBed.createComponent(HomeEditorComponent);
        docked.componentRef.setInput('docked', true);
        docked.detectChanges();
        const dockedRoot: HTMLElement = docked.nativeElement;
        expect(dockedRoot.querySelector('h2.title')?.textContent).toContain('story.home.plots.editor.title');
        expect(ui.store.room()).toMatchObject({ id: EXTERIOR_ID, ...FRIEND_PLOT_LOT });
        // Its toggle is the small "2D view" icon, not the 2D text button,
        // and the toggle's key leads back to the 2D editor, which stays open
        // on the lot (the key's route, `dispatch`).
        expect(dockedRoot.querySelector('.view-3d')).toBeNull();
        expect(dockedRoot.querySelector('.header-row > .to-2d')).not.toBeNull();
        expect(docked.componentInstance['toggle3d']()).toBe(true);
        await vi.waitFor(() => expect(ui.home3d.isOpen()).toBe(false));
        expect(ui.store.open()).toBe(true);
        expect(ui.store.plotMode()).toBe(true);
        docked.destroy();
    });

    it('a lot with no camp under it offers no 3D: no toggle, and the lot is edited in 2D (doc 77 A5)', async () => {
        const ui = await standInLot({ camp: false });
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        expect(ui.store.plotMode()).toBe(true);
        expect(ui.home3d.dockedView()).toBe('none');
        expect(ui.home3d.isOpen()).toBe(false);
        expect(ui.button()).toBeNull();
        expect(legendOf(ui.root).some(entry => entry.includes('story.home.editor.action.view-3d'))).toBe(false);
        // The player's 3D is still their choice for the next room that has a view.
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).not.toBe('2d');
    });

    it('a tap on the 3D lot places through the plot write, never the save', async () => {
        const ui = await standInLot();
        await ui.store.openEditor();
        ui.store.select('crate');
        const placeHomeItem = vi.spyOn(ui.save, 'placeHomeItem');
        const updateHome = vi.spyOn(ui.save, 'updateHome');
        // The view's tap (`Home3dViewComponent.tap`): the pick under the pointer, then the store.
        home3dTap(ui.store, () => ({ cell: { x: 2, y: 3 }, instanceId: null }), error => { throw error; });
        await vi.waitFor(() => expect(ui.puts).toHaveLength(1));
        expect(ui.puts[0]).toMatchObject({ baseVersion: 3, placed: [{ furnitureId: 'crate', x: 2, y: 3 }] });
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));
        expect(placeHomeItem).not.toHaveBeenCalled();
        expect(updateHome).not.toHaveBeenCalled();
        expect(await ui.save.getStorage()).toEqual([{ itemId: 'crate', qty: 1, lockedQty: 0 }]);
    });

    it('is disabled with its reason on a device that cannot draw 3D, on a lot as at home', async () => {
        const ui = await standInLot({ block: 'no-webgl' });
        await ui.store.openEditor();
        ui.fixture.detectChanges();
        expect(ui.home3d.isOpen()).toBe(false);
        expect(ui.button()!.disabled).toBe(true);
        expect(ui.root.querySelector('.view-reason')?.textContent?.trim()).toBe('story.home.editor.view-3d-off.no-webgl');
    });

    it('a visitor without the deed still gets no editor: no toggle, no 3D view (MP-1)', async () => {
        const ui = await standInLot({ visiting: true, deed: false });
        expect(await ui.store.openEditor()).toBe(false);
        ui.fixture.detectChanges();
        expect(ui.store.announcement()?.key).toBe('story.home.visit.read-only');
        expect(ui.store.open()).toBe(false);
        expect(ui.button()).toBeNull();
        expect(ui.home3d.isOpen()).toBe(false);
        expect(ui.puts).toEqual([]);
    });
});

describe('HomeEditorComponent — Free placement (doc 73 §6, H2)', () => {
    /** The carry bar's Free toggle (#4474 part 3: no footer row any more). */
    const freeButton = (root: HTMLElement) => barButton(root, 'free');

    it('G, R3 and the carry bar\'s toggle all switch it, each said out loud', async () => {
        const ui = await setup([{ itemId: 'crate', qty: 1 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        drawBar(ui);
        ui.store.select('crate');
        ui.fixture.detectChanges();
        expect(ui.store.freePlacement()).toBe(false);
        expect(freeButton(root).getAttribute('aria-pressed')).toBe('false');

        const key = ui.press('g');
        expect(key.defaultPrevented).toBe(true);
        expect(ui.store.freePlacement()).toBe(true);
        expect(ui.store.announcement()?.key).toBe('story.home.editor.free-on');
        expect(freeButton(root).getAttribute('aria-pressed')).toBe('true');

        ui.pad.press(LibGamepadButton.R3);
        ui.fixture.detectChanges();
        expect(ui.store.freePlacement()).toBe(false);
        expect(ui.store.announcement()?.key).toBe('story.home.editor.free-off');

        freeButton(root).click();
        await vi.waitFor(() => expect(ui.store.freePlacement()).toBe(true));
        ui.fixture.detectChanges();
        expect(freeButton(root).getAttribute('aria-pressed')).toBe('true');
    });

    it('is a lib button on the bar, and the reader\'s legend names its key', async () => {
        const ui = await setup([{ itemId: 'crate', qty: 1 }]);
        drawBar(ui);
        ui.store.select('crate');
        ui.fixture.detectChanges();
        const button = freeButton(ui.fixture.nativeElement);
        expect(button.classList).toContain('lib-game-btn');
        expect(button.hasAttribute('aria-pressed')).toBe(true);
        expect(legendOf(ui.fixture.nativeElement)).toContain('G story.home.editor.action.free');
    });

    it('a remap reaches every route', async () => {
        const ui = await setup([], {
            remap: bindings => {
                bindings.setBinding(INPUT_ACTIONS.HOME_FREE, { keys: ['n'], buttons: [LibGamepadButton.L3] });
            },
        });
        setPane(ui.fixture, 'cursor');
        ui.press('g');
        expect(ui.store.freePlacement()).toBe(false);
        ui.press('n');
        expect(ui.store.freePlacement()).toBe(true);
        ui.pad.press(LibGamepadButton.R3);
        expect(ui.store.freePlacement()).toBe(true);
        expect(ui.pad.registered.get(INPUT_ACTIONS.HOME_FREE)).toEqual([LibGamepadButton.L3]);
        expect(legendOf(ui.fixture.nativeElement)).toContain('N story.home.editor.action.free');
    });

    it('nudges with the arrows while a piece is in hand, and says its heading on the live line', async () => {
        const ui = await setup([{ itemId: 'crate', qty: 1 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        ui.press('g');
        ui.store.select('crate');
        ui.store.setCursor({ x: 2, y: 2 });
        ui.fixture.detectChanges();
        expect(paneOf(ui.fixture)).toBe('cursor');
        expect(root.querySelector('.announce .carry-status')?.textContent).toContain('story.home.editor.heading');
        ui.press('ArrowRight');
        expect(ui.store.cursor()).toEqual({ x: 2 + BALANCE.homeFreeNudgeTiles, y: 2 });
        ui.press('r');
        expect(ui.store.heldHeading()).toBe(BALANCE.homeFreeTurnDegrees);
        expect(legendOf(root)).toContain('G story.home.editor.action.free');
        ui.store.cancelHeld();
        ui.fixture.detectChanges();
        expect(root.querySelector('.announce .carry-status')).toBeNull();
    });

    it('docked in 3D, R3 stays the camera recentre and the toggle names only its key there', async () => {
        const ui = await setup();
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        const component = ui.fixture.componentInstance;
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'pad', LibGamepadButton.R3)).toBe(false);
        expect(ui.store.freePlacement()).toBe(false);
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'key')).toBe(true);
        expect(ui.store.freePlacement()).toBe(true);
        TestBed.inject(InputDeviceService).use('gamepad');
        ui.fixture.detectChanges();
        expect(component['freeGlyph']()).toBe('');
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'pad', LibGamepadButton.L3)).toBe(true);
    });
});

/**
 * The yard edited over the 3D camp (doc 77 §2.2, A5's input half; §2.3):
 * the camp's stop turns are live beside the docked editor there, so the
 * reader's legend names them from the player's bindings, and a pad route
 * the turns hold is the camera's, as the recentre's R3 is.
 * `Home3dOverlayService.campYard` is the one rule for "on the camp".
 */
describe('HomeEditorComponent — docked on a yard over the 3D camp (doc 77 §2.3)', () => {
    const turnLine = (input: InputDeviceService) =>
        `${input.binding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT)}/${input.binding(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT)} story.home.editor.legend.turn`;

    async function onTheYard(options: SetupOptions = {}) {
        const ui = await setup([], options);
        const home3d = TestBed.inject(Home3dOverlayService);
        home3d.setForced(true);
        ui.fixture.componentRef.setInput('docked', true);
        for (let i = 0; i < ui.store.rooms().length && ui.store.room()?.id !== EXTERIOR_ID; i++) ui.store.nextRoom();
        expect(ui.store.room()?.id).toBe(EXTERIOR_ID);
        ui.fixture.detectChanges();
        const yard = ui.store.room()!;
        const source = { facts: () => ({}) as PlotFacts, frame: () => null, garden: () => ({ yard, day: null }) };
        const attach = () => home3d.attachYardCamp(source as PlotSceneSource);
        return { ...ui, home3d, attach, input: TestBed.inject(InputDeviceService), root: ui.fixture.nativeElement as HTMLElement };
    }

    it('names the turns in the legend only while the yard is drawn on the camp, keys and pad alike', async () => {
        const ui = await onTheYard();
        expect(ui.home3d.campYard()).toBe(false);
        expect(legendOf(ui.root).some(line => line.endsWith('legend.turn'))).toBe(false);

        const detach = ui.attach();
        ui.fixture.detectChanges();
        expect(ui.home3d.campYard()).toBe(true);
        expect(legendOf(ui.root)).toContain(turnLine(ui.input));
        expect(turnLine(ui.input)).not.toMatch(/^\/| \//);
        // The line sits beside the room camera's, after the recentre.
        const lines = legendOf(ui.root);
        expect(lines.indexOf(turnLine(ui.input))).toBe(lines.findIndex(line => line.endsWith('legend.recentre')) + 1);

        // On a pad it names the player's pad routes; a remap is followed.
        ui.input.use('gamepad');
        ui.fixture.detectChanges();
        expect(legendOf(ui.root)).toContain(turnLine(ui.input));
        ui.input.use('keyboard');
        ui.bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { keys: ['['] });
        ui.fixture.detectChanges();
        expect(legendOf(ui.root)).toContain(`[/${ui.input.binding(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT)} story.home.editor.legend.turn`);

        // An interior room, or the source gone: the flat yard, no turns.
        ui.store.nextRoom();
        ui.fixture.detectChanges();
        expect(ui.home3d.campYard()).toBe(false);
        expect(legendOf(ui.root).some(line => line.endsWith('legend.turn'))).toBe(false);
        detach();
    });

    it("leaves a pad button a turn holds to the camera there, and the Free glyph stops naming it", async () => {
        // A remap saved before the turns were checked against the editor's
        // keys: Free and a turn both on L3.
        const ui = await onTheYard({
            remap: bindings => {
                bindings.setBinding(INPUT_ACTIONS.HOME_FREE, { buttons: [LibGamepadButton.L3] });
                bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { buttons: [LibGamepadButton.L3] });
            },
        });
        const component = ui.fixture.componentInstance;
        ui.input.use('gamepad');
        ui.fixture.detectChanges();
        // The flat yard: L3 is Free's, as before.
        expect(component['freeGlyph']()).not.toBe('');
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'pad', LibGamepadButton.L3)).toBe(true);
        expect(ui.store.freePlacement()).toBe(true);

        const detach = ui.attach();
        ui.fixture.detectChanges();
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'pad', LibGamepadButton.L3)).toBe(false);
        expect(ui.store.freePlacement()).toBe(true);
        expect(component['freeGlyph']()).toBe('');
        // The key is still Free's.
        expect(component['dispatch'](INPUT_ACTIONS.HOME_FREE, 'key')).toBe(true);
        expect(ui.store.freePlacement()).toBe(false);

        detach();
        ui.fixture.detectChanges();
        expect(component['freeGlyph']()).not.toBe('');
    });
});

/**
 * #4474 part 3 (owner: the decorating UI was "cluttered and complex"): one
 * Bag drawer with Furniture, Sets and Wall & floor as its tabs, no Cursor
 * tab, and one header row with Done, the room switch, the 2D/3D toggle, the
 * Bag and Controls. Every verb on a piece is the piece toolbar's.
 */
describe('HomeEditorComponent — one Bag drawer (#4474 part 3)', () => {
    const bagButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.header-row .action.bag')!;

    it('opens on the Bag with empty hands, its tabs Furniture, Sets and Wall & floor', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        expect(ui.store.bagOpen()).toBe(true);
        expect(bagButton(root).getAttribute('aria-expanded')).toBe('true');
        const tabs = Array.from(root.querySelectorAll('[role="tab"]')).map(tab => tab.textContent?.trim());
        expect(tabs).toEqual(['story.home.editor.tab.palette', 'story.home.editor.tab.sets', 'story.home.editor.tab.swatches']);
        expect(root.textContent).not.toContain('story.home.editor.tab.cursor');
    });

    it('shuts when a piece is taken and parks focus on the room, whose description says where the cursor is', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        ui.press('ArrowDown');
        ui.press('Enter');
        await ui.fixture.whenStable();
        expect(ui.store.heldFurnitureId()).toBe('table');
        expect(ui.store.bagOpen()).toBe(false);
        expect(root.querySelector('app-home-editor-bag')).toBeNull();
        expect(bagButton(root).getAttribute('aria-expanded')).toBe('false');
        const room = root.querySelector<HTMLElement>('.room-focus')!;
        expect(document.activeElement).toBe(room);
        // A parking point, not a control: script-focused, no ring, no role.
        expect(room.getAttribute('tabindex')).toBe('-1');
        expect(room.hasAttribute('data-lib-focus-target')).toBe(true);
        expect(room.classList).toContain('sr-only');
        expect(room.textContent).toContain('story.home.editor.cursor-at');
        expect(room.textContent).toContain('story.home.editor.under-cursor-empty');
    });

    it('opens and shuts from the Bag button, leaving focus on it', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        bagButton(root).focus();
        bagButton(root).click();
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.bagOpen()).toBe(false);
        expect(document.activeElement).toBe(bagButton(root));
        bagButton(root).click();
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.bagOpen()).toBe(true);
        expect(document.activeElement).toBe(bagButton(root));
        expect(bagButton(root).getAttribute('aria-label')).toBe('story.home.editor.action.bag');
    });

    it('B opens a shut Bag with empty hands, and only the open Bag\'s B leaves', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        setPane(ui.fixture, 'cursor');
        ui.pad.press(LibGamepadButton.B);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.bagOpen()).toBe(true);
        expect(ui.store.open()).toBe(true);
        expect(document.activeElement).toBe(ui.rows()[0]);
        ui.pad.press(LibGamepadButton.B);
        expect(ui.store.open()).toBe(false);
    });

    it('docked, B from the open Bag leads to the 2D editor, still open', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        const close = vi.spyOn(TestBed.inject(Home3dOverlayService), 'close').mockResolvedValue();
        ui.store.closeBag();
        ui.fixture.componentInstance['back']();
        expect(ui.store.bagOpen()).toBe(true);
        expect(close).not.toHaveBeenCalled();
        ui.fixture.componentInstance['back']();
        expect(close).toHaveBeenCalledTimes(1);
        expect(ui.store.open()).toBe(true);
    });

    it('keeps one header row: Done with its icon and words, the Bag, Controls', async () => {
        const ui = await setup([], { tier: 3 });
        const root: HTMLElement = ui.fixture.nativeElement;
        const row = root.querySelector('.frame-head .header-row')!;
        const done = row.querySelector<HTMLButtonElement>('.action.done')!;
        // ngx-ui glyphs, never CDN art: the Editor_* sheets were never uploaded (404s, 2026-11-28).
        expect(done.querySelector('lib-icon')).not.toBeNull();
        expect(done.querySelector('img')).toBeNull();
        expect(done.textContent).toContain('story.home.editor.action.done');
        expect(row.querySelector('.rooms [aria-pressed="true"]')).not.toBeNull();
        expect(row.querySelector('.controls-button')).not.toBeNull();
        // The Bag is an icon named in words: its label and tooltip.
        const bag = bagButton(root);
        expect(bag.querySelector('lib-icon')).not.toBeNull();
        expect(bag.querySelector('img')).toBeNull();
        expect(bag.getAttribute('aria-label')).toBe('story.home.editor.action.bag');
        done.click();
        expect(ui.store.open()).toBe(false);
    });

    it('says whether the piece in hand fits on the live line, in words and tint', async () => {
        const ui = await setup([{ itemId: 'table', qty: 2 }]);
        const root: HTMLElement = ui.fixture.nativeElement;
        ui.store.select('table');
        ui.store.setCursor({ x: 2, y: 2 });
        ui.fixture.detectChanges();
        const status = () => root.querySelector('.announce .carry-status');
        expect(status()?.textContent).toContain('story.home.editor.fits');
        expect(status()?.classList.contains('bad')).toBe(false);
        expect(await ui.store.place()).toBe(true);
        ui.fixture.detectChanges();
        expect(status()?.textContent).not.toContain('story.home.editor.fits');
        expect(status()?.classList.contains('bad')).toBe(true);
    });
});

/**
 * #4720: "A row that cannot be made right in 3D is hidden from the 3D editor
 * rather than drawn flat." The DOCKED copy's palette leaves out every row
 * `hiddenIn3d` is true for, and one plain line says so; the 2D copy lists
 * them all. `carpet_blossom` (Blossom Mat) is the table's `hidden` row and
 * sorts first; a round rug is drawn flat in 3D and stays.
 */
describe('HomeEditorComponent — the docked palette leaves out what 3D cannot draw (#4720)', () => {
    const NOTE = 'story.home.editor.2d-only';
    const STOCK = [{ itemId: 'carpet_blossom', qty: 1 }, { itemId: 'rug_round', qty: 2 }];

    function dockedCopy() {
        const docked = TestBed.createComponent(HomeEditorComponent);
        docked.componentRef.setInput('docked', true);
        docked.detectChanges();
        const root: HTMLElement = docked.nativeElement;
        return {
            docked,
            root,
            ids: () => docked.componentInstance['paletteRows']().map(row => row.furnitureId),
            items: () => Array.from(root.querySelectorAll<HTMLElement>('.rows li.row:not(.empty)')),
            note: () => root.querySelector<HTMLElement>('.palette-note'),
            liveLine: () => root.querySelector<HTMLElement>('.footer .announce')!,
        };
    }

    it('omits a hidden row and keeps a flat one; the 2D copy keeps both', async () => {
        const ui = await setup(STOCK);
        const root: HTMLElement = ui.fixture.nativeElement;
        expect(ui.fixture.componentInstance['paletteRows']().map(row => row.furnitureId))
            // The round rug is a Snug Burrow piece, so it sorts before the carpet, in no set.
            .toEqual(['rug_round', 'carpet_blossom']);
        expect(root.querySelectorAll('.rows li.row')).toHaveLength(2);

        const copy = dockedCopy();
        expect(copy.ids()).toEqual(['rug_round']);
        // The cursor list's own count follows the filtered list, not the catalogue.
        const items = copy.items();
        expect(items).toHaveLength(1);
        expect(items[0].getAttribute('aria-posinset')).toBe('1');
        expect(items[0].getAttribute('aria-setsize')).toBe('1');
        expect(items[0].querySelector('img')?.getAttribute('src')).toContain(getFurnitureDef('rug_round')!.baseTexture);
        // "Yes" on the cursor's row takes what is shown, not row 0 of the catalogue.
        copy.docked.componentInstance['activate']();
        expect(ui.store.heldFurnitureId()).toBe('rug_round');
        copy.docked.destroy();
    });

    it('draws no line when nothing owned was left out', async () => {
        await setup([{ itemId: 'rug_round', qty: 1 }, { itemId: 'table', qty: 1 }]);
        const copy = dockedCopy();
        expect(copy.ids()).toEqual(['rug_round', 'table'].sort((a, b) =>
            getFurnitureDef(a)!.label.localeCompare(getFurnitureDef(b)!.label)));
        expect(copy.note()).toBeNull();
        copy.docked.destroy();
    });

    it('shows the one line when an owned row was left out, and only in the docked copy', async () => {
        const ui = await setup(STOCK);
        // Never in the 2D copy, which leaves nothing out.
        expect((ui.fixture.nativeElement as HTMLElement).querySelector('.palette-note')).toBeNull();
        const copy = dockedCopy();
        expect(copy.note()?.textContent?.trim()).toBe(NOTE);
        // A plain line: no role, no control, nothing focusable.
        expect(copy.note()!.tagName).toBe('P');
        expect(copy.note()!.hasAttribute('tabindex')).toBe(false);
        // The last copy of the hidden piece leaving the catalogue takes the line with it.
        ui.save.storage = ui.save.storage.filter(row => row.itemId !== 'carpet_blossom');
        await ui.store.refreshCatalogue();
        copy.docked.detectChanges();
        expect(copy.note()).toBeNull();
        copy.docked.destroy();
    });

    it('with only hidden rows owned, says the line rather than "No furniture yet"', async () => {
        await setup([{ itemId: 'carpet_blossom', qty: 1 }]);
        const copy = dockedCopy();
        expect(copy.ids()).toEqual([]);
        expect(copy.note()?.textContent?.trim()).toBe(NOTE);
        expect(copy.root.textContent).not.toContain('story.home.editor.palette-empty');
        copy.docked.destroy();
    });

    it('puts a held hidden row back into the Bag on the switch, and the docked live region says why', async () => {
        const ui = await setup(STOCK);
        ui.store.select('carpet_blossom');
        ui.fixture.detectChanges();
        expect(ui.store.heldFurnitureId()).toBe('carpet_blossom');
        const home3d = TestBed.inject(Home3dOverlayService);
        void home3d.open();

        const copy = dockedCopy();
        TestBed.tick();
        copy.docked.detectChanges();

        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.store.bagOpen()).toBe(true);
        expect(ui.store.announcement()?.key).toBe(NOTE);
        const line = copy.liveLine();
        expect(line.textContent).toContain(NOTE);
        expect(line.getAttribute('role')).toBe('status');
        expect(line.getAttribute('aria-live')).toBe('polite');
        // Still owned: the 2D copy offers it again.
        expect(ui.store.catalogue().some(row => row.furnitureId === 'carpet_blossom')).toBe(true);
        copy.docked.destroy();
        await home3d.close();
    });

    it('leaves a held flat row in hand on the switch', async () => {
        const ui = await setup(STOCK);
        ui.store.select('rug_round');
        const copy = dockedCopy();
        TestBed.tick();
        copy.docked.detectChanges();
        expect(ui.store.heldFurnitureId()).toBe('rug_round');
        expect(ui.store.announcement()?.key).not.toBe(NOTE);
        copy.docked.destroy();
    });
});

/**
 * A docked phone sheet (owner 2026-12-01, an iPhone 13 Pro: "when selecting
 * an item ... it minimizes temporarily while we place the item ... then it
 * comes back"): a piece taken folds the Bag to its header row, and once the
 * hands are empty again it opens by itself on the tab and row it folded
 * from. A desktop's docked palette keeps its Bag shut, as before. The
 * layout of the fold (a bar over the room, full screen where a sheet has no
 * room) is the overlay's CSS, pinned by `home-3d-overlay.component.spec.ts`
 * and measured by `camp-phone-layout.spec.ts`.
 */
describe('HomeEditorComponent — a docked phone sheet folds for a piece and comes back where it was', () => {
    const STOCK = [
        { itemId: 'table', qty: 1 },
        { itemId: 'chair_wood', qty: 1 },
        { itemId: 'lamp', qty: 1 },
        { itemId: 'crate', qty: 1 },
    ];
    async function docked(sheet: boolean) {
        const phone: Provider = { provide: View3dPhoneService, useValue: { isPhone: signal(sheet), sideSheet: signal(false), sheet: signal(sheet) } };
        const ui = await setup(STOCK, { providers: [phone] });
        ui.fixture.componentRef.setInput('docked', true);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        return ui;
    }
    /** Take the row at `index` as a finger does: the press focuses it, then clicks it. */
    async function take(ui: Awaited<ReturnType<typeof docked>>, index: number): Promise<string> {
        const row = ui.rows()[index];
        row.focus();
        row.click();
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        return ui.store.heldFurnitureId()!;
    }
    const cursorOf = (ui: Awaited<ReturnType<typeof docked>>) => ui.fixture.componentInstance['list']()?.cursor();

    it('opens again once the piece is down, on the tab and row it folded from', async () => {
        const ui = await docked(true);
        expect(ui.store.bagOpen()).toBe(true);
        const held = await take(ui, 1);
        expect(held).not.toBeNull();
        expect(ui.store.bagOpen()).toBe(false);
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        // The last copy is down: hands empty, the Bag back on Furniture, the
        // cursor on the same row (the next piece took the placed one's place).
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.store.bagOpen()).toBe(true);
        expect(ui.fixture.componentInstance['activeTab']()).toBe('palette');
        expect(cursorOf(ui)).toBe(1);
        expect(document.activeElement).toBe(ui.rows()[1]);
    });

    it('a piece put back opens the Bag on its own row, as everywhere', async () => {
        const ui = await docked(true);
        const held = await take(ui, 2);
        ui.store.cancelHeld();
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.bagOpen()).toBe(true);
        const rows = ui.fixture.componentInstance['paletteRows']() as readonly { furnitureId: string }[];
        expect(cursorOf(ui)).toBe(rows.findIndex(row => row.furnitureId === held));
        expect(cursorOf(ui)).toBe(2);
    });

    it('a Bag the player shut stays shut: a placed piece lifted and put down does not open it', async () => {
        const ui = await docked(true);
        ui.store.closeBag();
        ui.store.select('table');
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.heldFurnitureId()).toBeNull();
        expect(ui.store.bagOpen()).toBe(false);
    });

    it('a desktop\'s docked palette keeps the Bag shut after a piece is down', async () => {
        const ui = await docked(false);
        await take(ui, 1);
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        expect(ui.store.bagOpen()).toBe(false);
    });

    it('a phone sheet\'s header row holds Done, filled, which closes the editor; a desktop\'s has none', async () => {
        for (const sheet of [true, false]) {
            const ui = await docked(sheet);
            const done = (ui.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.header-row .action.done');
            if (!sheet) {
                expect(done).toBeNull();
                TestBed.resetTestingModule();
                continue;
            }
            expect(done).not.toBeNull();
            expect(done!.getAttribute('data-variant')).toBe('primary');
            expect(done!.getAttribute('aria-keyshortcuts')).toBe('F');
            done!.click();
            expect(ui.store.open()).toBe(false);
            TestBed.resetTestingModule();
        }
    });
});
