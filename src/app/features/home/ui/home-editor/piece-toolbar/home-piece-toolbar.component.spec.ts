import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getFurnitureDef } from '../../../../../shared/config/furniture-registry';
import { enInstant } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { PIECE_TOOLBAR_ITEMS } from '../../../config/piece-toolbar.config';
import { HomeEditorStore } from '../../../services/home-editor.store';
import { HomePieceToolbarService } from '../../../services/home-piece-toolbar.service';
import {
    HomePieceToolbarComponent,
    PIECE_TOOLBAR_GAP_PX,
    pieceToolbarLocalBox,
    pieceToolbarZoom,
} from './home-piece-toolbar.component';

/**
 * The piece toolbar's drawing (#4474, the pointer and rendering half): the
 * real `HomePieceToolbarService` over a stand-in store, so what is asserted
 * is what the bar shows and which store verb a press reaches. The service's
 * own rules are `home-piece-toolbar.service.spec.ts`'s.
 */
function setup() {
    const store = {
        open: signal(true),
        heldFurnitureId: signal<string | null>(null),
        pieceMenu: signal<string | null>(null),
        itemUnderCursor: signal<{ furnitureId: string; instanceId: string } | undefined>(undefined),
        canUndo: signal(false),
        canPlaceAnother: signal(false),
        lifting: signal(false),
        freePlacement: signal(false),
        openPieceMenu: vi.fn(() => true),
        closePieceMenu: vi.fn(() => store.pieceMenu.set(null)),
        lift: vi.fn(() => true),
        rotate: vi.fn(),
        rotatePlaced: vi.fn(async () => true),
        putAway: vi.fn(async () => true),
        placeAnother: vi.fn(() => true),
        undo: vi.fn(async () => true),
        place: vi.fn(async () => true),
        toggleFreePlacement: vi.fn(),
        cancelHeld: vi.fn(() => store.heldFurnitureId.set(null)),
    };
    TestBed.configureTestingModule({
        imports: [HomePieceToolbarComponent],
        providers: [
            { provide: HomeEditorStore, useValue: store },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const toolbar = TestBed.inject(HomePieceToolbarService);
    const fixture = TestBed.createComponent(HomePieceToolbarComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const left = vi.fn();
    fixture.componentInstance.left.subscribe(left);
    const render = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return {
        store,
        toolbar,
        fixture,
        el,
        left,
        render,
        bar: () => el.querySelector<HTMLElement>('lib-game-action-bar'),
        buttons: () => [...el.querySelectorAll<HTMLButtonElement>('button[data-item]')],
        button: (id: string) => el.querySelector<HTMLButtonElement>(`button[data-item="${id}"]`)!,
    };
}

/** A piece's box on screen, client px: 40 wide, centred on x 120, from y 80 down to its base at 120. */
const BENCH_BOX = { left: 100, top: 80, right: 140, bottom: 120 };

/** Over a placed bench, its menu open, the bar standing over `BENCH_BOX`. */
function selected(ui: ReturnType<typeof setup>) {
    ui.store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
    ui.store.pieceMenu.set('bench-1');
    ui.toolbar.setAnchor(BENCH_BOX);
}

const benchName = () => enInstant(getFurnitureDef('bench')!.nameKey);

afterEach(() => {
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
});

describe('HomePieceToolbarComponent (#4474)', () => {
    it('draws nothing with no bar, and nothing with a bar but no anchor to stand on', async () => {
        const ui = setup();
        await ui.render();
        expect(ui.bar()).toBeNull();
        ui.store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
        ui.store.pieceMenu.set('bench-1');
        await ui.render();
        expect(ui.toolbar.mode()).toBe('selected');
        expect(ui.bar()).toBeNull();
    });

    it('is a named toolbar of the service\'s items, in its order, each an icon named by its words (no CDN art, no text)', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        const bar = ui.bar()!;
        expect(bar.getAttribute('role')).toBe('toolbar');
        expect(bar.getAttribute('aria-label')).toBe(enInstant('story.home.editor.toolbar.selected', { item: benchName() }));
        const ids = ui.toolbar.items().map(item => item.id);
        expect(ui.buttons().map(button => button.dataset['item'])).toEqual(ids);
        for (const button of ui.buttons()) {
            const def = PIECE_TOOLBAR_ITEMS[button.dataset['item'] as keyof typeof PIECE_TOOLBAR_ITEMS];
            expect(button.getAttribute('aria-label')).toBe(enInstant(def.labelKey));
            const icons = button.querySelectorAll('lib-icon');
            expect(icons).toHaveLength(1);
            expect(icons[0]!.getAttribute('data-icon')).toBe(def.icon);
            // Decorative: the button's label names it.
            expect(icons[0]!.getAttribute('aria-hidden')).toBe('true');
            expect(button.querySelector('img')).toBeNull();
            expect(button.textContent?.trim()).toBe('');
            expect(button.classList).toContain('pmd-hud-btn');
        }
    });

    it('centres on the piece\'s box, a small gap over its top, in its own box\'s px', async () => {
        const ui = setup();
        vi.spyOn(ui.el, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30, width: 400, height: 300 } as DOMRect);
        Object.defineProperty(ui.el, 'clientWidth', { configurable: true, value: 400 });
        selected(ui);
        await ui.render();
        // The box is (80, 50)-(120, 90) here. jsdom measures the bar 0x0,
        // so its corner is the box's middle, the gap over its top.
        expect(ui.bar()!.style.left).toBe('100px');
        expect(ui.bar()!.style.top).toBe(`${50 - PIECE_TOOLBAR_GAP_PX}px`);
        expect(ui.bar()!.dataset['side']).toBe('above');
        // The camera moved: the bar follows the box the view publishes.
        ui.toolbar.setAnchor({ left: 200, top: 130, right: 280, bottom: 200 });
        await ui.render();
        // (180, 100)-(260, 170) here: centred on 220.
        expect(ui.bar()!.style.left).toBe('220px');
        expect(ui.bar()!.style.top).toBe(`${100 - PIECE_TOOLBAR_GAP_PX}px`);
    });

    it('flips below the piece\'s BASE when there is no room over its top', async () => {
        const ui = setup();
        vi.spyOn(ui.el, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
        Object.defineProperty(ui.el, 'clientWidth', { configurable: true, value: 400 });
        selected(ui);
        ui.toolbar.setAnchor({ left: 100, top: 2, right: 140, bottom: 60 });
        await ui.render();
        expect(ui.bar()!.dataset['side']).toBe('below');
        expect(ui.bar()!.style.top).toBe(`${60 + PIECE_TOOLBAR_GAP_PX}px`);
        expect(ui.bar()!.style.left).toBe('120px');
    });

    it('under the full view\'s zoom, lands on the piece and keeps the gap small in REAL px', async () => {
        const ui = setup();
        // Drawn at twice its layout size.
        vi.spyOn(ui.el, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30, width: 800, height: 600 } as DOMRect);
        Object.defineProperty(ui.el, 'clientWidth', { configurable: true, value: 400 });
        selected(ui);
        ui.toolbar.setAnchor({ left: 100, top: 130, right: 180, bottom: 230 });
        await ui.render();
        // (40, 50)-(80, 100) in the box's own px; the gap is halved too.
        expect(ui.bar()!.style.left).toBe('60px');
        expect(ui.bar()!.style.top).toBe(`${50 - PIECE_TOOLBAR_GAP_PX / 2}px`);
    });

    it('is sized as the camera strip: one font size, 1.6em buttons, 1.2em icons, a 44 REAL px floor, in either space', () => {
        const source = readFileSync('src/app/features/home/ui/home-editor/piece-toolbar/home-piece-toolbar.component.ts', 'utf8');
        const host = /:host \{([^}]*)\}/.exec(source)?.[1] ?? '';
        const rule = /\.piece-toolbar \{([^}]*)\}/.exec(source)?.[1] ?? '';
        // The bar reads its two host tokens, and em off the one font.
        expect(rule).toContain('font-size: var(--piece-toolbar-font)');
        expect(rule).toContain('--lib-game-action-bar-item-min: var(--piece-toolbar-tap)');
        expect(rule).toContain('--lib-game-action-bar-item-size: 1.6em');
        expect(rule).toContain('--lib-game-action-bar-icon-size: 1.2em');
        // The 3D surface's (the defaults): screen space through the full view's zoom.
        expect(host).toContain('--piece-toolbar-font: calc(max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333))');
        expect(host).toContain('--piece-toolbar-tap: calc(44px * var(--ui-dialog-zoom-inv, 0.3333))');
        // The 2D room's (design space, inside the wrapper's scale).
        const editor = readFileSync('src/app/features/home/ui/home-editor/home-editor.component.ts', 'utf8');
        const twoD = /\.piece-toolbar-2d \{([^}]*)\}/.exec(editor)?.[1] ?? '';
        expect(twoD).toContain('--piece-toolbar-font: max(calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)), calc(12px * var(--ui-font-scale, 1)))');
        expect(twoD).toContain('--piece-toolbar-tap: calc(44px / var(--ui-scale, 1))');
        expect(twoD).not.toContain('--lib-game-action-bar-item-size');
        // The strip's own numbers, so the two cannot drift apart unseen.
        const strip = readFileSync('src/app/features/home/ui/view-3d-hint/view-3d-camera-tools.component.ts', 'utf8');
        expect(strip).toContain('min-width: max(var(--view3d-tool-min, 44px), 1.6em)');
        expect(strip).toContain('.tool lib-icon { font-size: 1.2em;');
    });

    it('a press is the service\'s run: Move lifts the piece', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        ui.button('move').click();
        await ui.render();
        expect(ui.store.lift).toHaveBeenCalledTimes(1);
    });

    it('a disabled item stays readable and does nothing', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        const undo = ui.button('undo');
        expect(undo.getAttribute('aria-disabled')).toBe('true');
        undo.click();
        await ui.render();
        expect(ui.store.undo).not.toHaveBeenCalled();
    });

    it('a toggle says whether it is on', async () => {
        const ui = setup();
        ui.store.heldFurnitureId.set('bench');
        ui.store.freePlacement.set(true);
        ui.toolbar.setAnchor({ left: 40, top: 50, right: 60, bottom: 90 });
        await ui.render();
        expect(ui.bar()!.getAttribute('aria-label')).toBe(enInstant('story.home.editor.toolbar.carrying', { item: benchName() }));
        expect(ui.button('free').getAttribute('aria-pressed')).toBe('true');
        expect(ui.button('place').getAttribute('aria-pressed')).toBeNull();
    });

    it('focuses its first item on the service\'s focus request, and not before', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        expect(ui.el.contains(document.activeElement)).toBe(false);
        ui.toolbar.requestFocus();
        await ui.render();
        await ui.render();
        expect(document.activeElement).toBe(ui.button('move'));
    });

    describe('asked for focus before the view\'s next frame has placed it (a slow computer)', () => {
        /** The piece menu opens and asks for focus; the frame with its anchor is `renders` renders away. */
        async function askedEarly(renders = 20) {
            const ui = setup();
            await ui.render();
            ui.store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
            ui.store.pieceMenu.set('bench-1');
            ui.toolbar.requestFocus();
            for (let i = 0; i < renders; i++) await ui.render();
            expect(ui.bar()).toBeNull();
            return ui;
        }
        const place = async (ui: ReturnType<typeof setup>) => {
            ui.toolbar.setAnchor(BENCH_BOX);
            await ui.render();
            await ui.render();
        };

        it('takes focus when it is drawn, however many renders that took', async () => {
            const ui = await askedEarly();
            await place(ui);
            expect(document.activeElement).toBe(ui.button('move'));
        });

        it('leaves focus on a control the player has moved to since', async () => {
            const ui = await askedEarly();
            const other = document.body.appendChild(document.createElement('button'));
            other.focus();
            await place(ui);
            expect(ui.bar()).not.toBeNull();
            expect(document.activeElement).toBe(other);
        });

        it('still takes it from the room, which takes focus back as the Bag shuts', async () => {
            const ui = await askedEarly();
            const room = document.body.appendChild(document.createElement('canvas'));
            room.tabIndex = 0;
            room.focus();
            await place(ui);
            expect(document.activeElement).toBe(ui.button('move'));
        });

        it('drops the request with the menu: a bar opened later without one takes nothing', async () => {
            const ui = await askedEarly();
            ui.store.pieceMenu.set(null);
            await ui.render();
            ui.store.pieceMenu.set('bench-1');
            await place(ui);
            expect(ui.bar()).not.toBeNull();
            expect(ui.el.contains(document.activeElement)).toBe(false);
        });
    });

    it('hands its host to the service while drawn, so the editor\'s pad steps and presses it; nothing once it goes', async () => {
        const ui = setup();
        expect(ui.toolbar.step(1), 'no bar drawn').toBe(false);
        selected(ui);
        await ui.render();
        ui.toolbar.requestFocus();
        await ui.render();
        await ui.render();
        expect(document.activeElement).toBe(ui.button('move'));
        // Right one item, wrapping back round from the last; left again.
        expect(ui.toolbar.step(1)).toBe(true);
        expect(document.activeElement).toBe(ui.button('rotate'));
        expect(ui.toolbar.step(-1)).toBe(true);
        expect(ui.toolbar.step(-1)).toBe(true);
        expect(document.activeElement).toBe(ui.buttons().at(-1));
        expect(ui.toolbar.step(1)).toBe(true);
        expect(document.activeElement).toBe(ui.button('move'));
        // A presses the focused item: Move's one store verb.
        expect(ui.toolbar.activate()).toBe(true);
        await ui.render();
        expect(ui.store.lift).toHaveBeenCalledOnce();
        // The bar goes: the host goes with it.
        ui.store.pieceMenu.set(null);
        await ui.render();
        expect(ui.bar()).toBeNull();
        expect(ui.toolbar.step(1)).toBe(false);
        expect(ui.toolbar.activate()).toBe(false);
    });

    it('Escape closes the menu over a piece and is the bar\'s alone; the room takes focus back', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        ui.button('move').focus();
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        ui.button('move').dispatchEvent(escape);
        await ui.render();
        await ui.render();
        expect(escape.defaultPrevented).toBe(true);
        expect(ui.store.closePieceMenu).toHaveBeenCalledTimes(1);
        expect(ui.bar()).toBeNull();
        expect(ui.left).toHaveBeenCalledTimes(1);
    });

    it('Escape with a piece in hand puts it back', async () => {
        const ui = setup();
        ui.store.heldFurnitureId.set('bench');
        ui.toolbar.setAnchor({ left: 40, top: 50, right: 60, bottom: 90 });
        await ui.render();
        ui.button('place').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await ui.render();
        expect(ui.store.cancelHeld).toHaveBeenCalledTimes(1);
    });

    it('a bar that goes without focus in it leaves focus where it is', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        ui.store.pieceMenu.set(null);
        await ui.render();
        await ui.render();
        expect(ui.bar()).toBeNull();
        expect(ui.left).not.toHaveBeenCalled();
    });
});

describe('pieceToolbarZoom / pieceToolbarLocalBox', () => {
    it('is the client box less the box\'s corner, in the box\'s own px under a zoom', () => {
        const anchor = { left: 120, top: 80, right: 160, bottom: 130 };
        expect(pieceToolbarLocalBox(anchor, { left: 20, top: 30 }, 1)).toEqual({ left: 100, top: 50, right: 140, bottom: 100 });
        // Drawn at twice its layout size: half the client distance.
        expect(pieceToolbarZoom({ width: 800 }, 400)).toBe(2);
        expect(pieceToolbarLocalBox(anchor, { left: 20, top: 30 }, 2)).toEqual({ left: 50, top: 25, right: 70, bottom: 50 });
        // A box with no size yet reads as unzoomed.
        expect(pieceToolbarZoom({ width: 0 }, 0)).toBe(1);
        expect(pieceToolbarZoom({ width: 400 }, 0)).toBe(1);
    });
});
