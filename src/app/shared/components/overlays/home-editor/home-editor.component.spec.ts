import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeEditorStore } from '../../../../core/services/home/home-editor.store';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { AssetService } from '../../../../core/services/asset.service';
import { HomeEditorComponent } from './home-editor.component';
import { getFurnitureDef } from '../../../config/furniture-registry';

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
 */

/** The same in-memory save layer shape the store spec uses. */
class FakeSave {
    home: Record<string, unknown> = { id: 'main', tier: 1 };
    storage: { itemId: string; qty: number; lockedQty: number }[] = [];
    bag: { itemId: string; qty: number }[] = [];

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async getStorage() {
        return this.storage.map(e => ({ ...e }));
    }

    async getBag() {
        return this.bag.map(e => ({ ...e }));
    }

    async consumeFromStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0 && row.lockedQty === 0) {
            this.storage = this.storage.filter(e => e !== row);
        }
        return true;
    }

    async removeFromBag(itemId: string, qty = 1) {
        const row = this.bag.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0) this.bag = this.bag.filter(e => e !== row);
        return true;
    }

    async bankToStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (row) row.qty += qty;
        else this.storage.push({ itemId, qty, lockedQty: 0 });
    }
}

/** A pad we can press: the same `buttonEvents()` stream the real one emits. */
class FakePad {
    readonly events = new Subject<{ type: string; action: string }>();
    readonly registered = new Map<string, number[]>();

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] } }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
    }

    unregisterAction(action: string): void {
        this.registered.delete(action);
    }

    buttonEvents() {
        return this.events.asObservable();
    }

    /** Press the button that is bound to `button`, as hardware would. */
    press(button: number): void {
        for (const [action, buttons] of this.registered) {
            if (buttons.includes(button)) this.events.next({ type: 'down', action });
        }
    }
}

/** Echoes the key back, so assertions read the KEY and never English prose. */
const fakeTranslate = { instant: (key: string) => key };

async function setup(stocked: { itemId: string; qty: number }[] = []) {
    const save = new FakeSave();
    for (const row of stocked) save.storage.push({ ...row, lockedQty: 0 });
    const pad = new FakePad();

    TestBed.configureTestingModule({
        imports: [HomeEditorComponent],
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: LibGamepadService, useValue: pad },
            { provide: TranslationService, useValue: fakeTranslate },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(false) } },
        ],
    });

    const store = TestBed.inject(HomeEditorStore);
    const fixture = TestBed.createComponent(HomeEditorComponent);
    fixture.detectChanges();
    await store.openEditor();
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    return {
        fixture,
        store,
        save,
        pad,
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

afterEach(() => TestBed.resetTestingModule());

describe('HomeEditorComponent — the palette without a mouse (WCAG 2.1.1)', () => {
    it('selects a piece and places it with keys alone', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        expect(ui.store.heldFurnitureId()).toBeNull();

        // Down walks the palette (the open pane) and takes focus with it, so
        // a screen reader reads the row it lands on.
        ui.press('ArrowDown');
        expect(document.activeElement).toBe(ui.rows()[0]);

        // Enter on the highlighted row is the route that did not exist.
        ui.press('Enter');
        expect(ui.store.heldFurnitureId()).toBe('table');

        // P to the cursor pane, arrows to aim, Enter to put it down.
        ui.press('p');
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
        ui.pad.press(LibGamepadButton.A); // A takes the row
        expect(ui.store.heldFurnitureId()).toBe('pot');

        ui.pad.press(LibGamepadButton.Y); // Y cycles to the cursor pane
        ui.fixture.detectChanges();
        ui.pad.press(LibGamepadButton.DPAD_RIGHT);
        ui.pad.press(LibGamepadButton.A); // A now means "place"
        await vi.waitFor(() => expect(ui.store.room()!.placed).toHaveLength(1));

        expect(ui.store.room()!.placed).toMatchObject([{ furnitureId: 'pot', x: 2, y: 1 }]);
    });

    it('leaves Tab to the browser instead of trapping it (WCAG 2.1.2)', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const pane = ui.fixture.componentInstance['activePane']();

        const event = ui.press('Tab');

        // Not swallowed, and not repurposed: the browser still gets it.
        expect(event.defaultPrevented).toBe(false);
        expect(ui.fixture.componentInstance['activePane']()).toBe(pane);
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

        // Wraps, like the hub menu's list.
        ui.press('ArrowDown');
        expect(ui.rows()[0].getAttribute('tabindex')).toBe('0');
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

    it('names every d-pad button, not just the group (WCAG 4.1.2)', async () => {
        TestBed.resetTestingModule();
        const save = new FakeSave();
        const pad = new FakePad();
        TestBed.configureTestingModule({
            imports: [HomeEditorComponent],
            providers: [
                HomeEditorStore,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: LibGamepadService, useValue: pad },
                { provide: TranslationService, useValue: fakeTranslate },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
                { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: signal(true) } },
            ],
        });
        const store = TestBed.inject(HomeEditorStore);
        const fixture = TestBed.createComponent(HomeEditorComponent);
        fixture.detectChanges();
        await store.openEditor();
        fixture.detectChanges();

        const pads = Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.touch-dpad .pad'),
        );
        expect(pads).toHaveLength(4);
        expect(pads.map(p => p.getAttribute('aria-label'))).toEqual([
            'story.home.editor.move-up',
            'story.home.editor.move-left',
            'story.home.editor.move-right',
            'story.home.editor.move-down',
        ]);
    });

    it('never leaves a role="option" owning a button', async () => {
        const ui = await setup([{ itemId: 'table', qty: 1 }]);
        const options = (ui.fixture.nativeElement as HTMLElement).querySelectorAll(
            '[role="option"]',
        );
        expect(options).toHaveLength(0);
        // The held piece is a pressed toggle instead, which a button may be.
        ui.press('ArrowDown');
        ui.press('Enter');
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
const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookupEn(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const realTranslate = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = lookupEn(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        );
    },
};

async function setupWithEnglish(stocked: { itemId: string; qty: number }[] = []) {
    const save = new FakeSave();
    for (const row of stocked) save.storage.push({ ...row, lockedQty: 0 });
    TestBed.configureTestingModule({
        imports: [HomeEditorComponent],
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: LibGamepadService, useValue: new FakePad() },
            { provide: TranslationService, useValue: realTranslate },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: AssetService, useValue: { getAssetUrl: (p: string) => p } },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(false) } },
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
        root: fixture.nativeElement as HTMLElement,
        sync: () => fixture.detectChanges(),
    };
}

describe('HomeEditorComponent — "how to decorate?" (playtest 2026-09-12)', () => {
    it('explains the loop and the controls on the pane the editor opens on', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        // Palette is the opening pane…
        expect(ui.fixture.componentInstance['activePane']()).toBe('palette');
        // …and both the "what for" line and the key list are legible from it.
        expect(ui.root.textContent).toContain(lookupEn('story.home.editor.how'));
        expect(ui.root.textContent).toContain(lookupEn('story.home.editor.hint.keyboard'));
    });

    it('keeps the control list visible on every pane, not just the cursor one', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        for (const pane of ['palette', 'cursor', 'swatches'] as const) {
            ui.fixture.componentInstance['activePane'].set(pane);
            ui.sync();
            expect(ui.root.querySelector('.hint')?.textContent, `hint missing on ${pane}`).toContain(
                lookupEn('story.home.editor.hint.keyboard'),
            );
        }
    });

    it('says in words which row is in hand, not only in blue (WCAG 1.4.1)', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        expect(ui.root.querySelector('.row-held')).toBeNull();

        ui.store.select('table');
        ui.sync();

        const held = ui.root.querySelector('.row-held');
        expect(held?.textContent?.trim()).toBe(lookupEn('story.home.editor.in-hand'));
    });

    it('names the piece the cursor is standing on, and says so when there is none', async () => {
        const ui = await setupWithEnglish([{ itemId: 'table', qty: 1 }]);
        ui.fixture.componentInstance['activePane'].set('cursor');
        ui.sync();
        expect(ui.root.textContent).toContain(lookupEn('story.home.editor.under-cursor-empty'));

        ui.store.select('table');
        ui.store.setCursor({ x: 2, y: 2 });
        expect(await ui.store.place()).toBe(true);
        ui.sync();

        const name = lookupEn(getFurnitureDef('table')!.nameKey);
        expect(ui.root.textContent).toContain(
            lookupEn('story.home.editor.under-cursor').replace('{{item}}', name),
        );
        // The whole point: the name is the same one "Pick up" would act on.
        expect(ui.store.itemUnderCursor()?.furnitureId).toBe('table');
    });
});
