import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../../core/services/asset.service';
import { getFurnitureDef } from '../../../../../shared/config/furniture-registry';
import { enInstant } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { PIECE_TOOLBAR_ITEMS } from '../../../config/piece-toolbar.config';
import { HomeEditorStore } from '../../../services/home-editor.store';
import { HomePieceToolbarService } from '../../../services/home-piece-toolbar.service';
import { HomePieceToolbarComponent, pieceToolbarLocalPoint } from './home-piece-toolbar.component';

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
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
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

/** Over a placed bench, its menu open, the bar standing at (120, 80). */
function selected(ui: ReturnType<typeof setup>) {
    ui.store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
    ui.store.pieceMenu.set('bench-1');
    ui.toolbar.setAnchor({ x: 120, y: 80 });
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

    it('is a named toolbar of the service\'s items, in its order, each named by its words and drawn by its CDN icon', async () => {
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
            const img = button.querySelector('img')!;
            expect(img.getAttribute('src')).toBe(`https://cdn.test/${def.iconKey}`);
            expect(img.getAttribute('alt')).toBe('');
        }
    });

    it('stands at the published anchor, in its own box\'s px', async () => {
        const ui = setup();
        vi.spyOn(ui.el, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30, width: 400, height: 300 } as DOMRect);
        Object.defineProperty(ui.el, 'clientWidth', { configurable: true, value: 400 });
        selected(ui);
        await ui.render();
        // The bar centres itself above (100, 50): jsdom measures it 0x0, so
        // its corner is that point less the gap.
        expect(ui.bar()!.style.left).toBe('100px');
        expect(ui.bar()!.style.top).toBe('42px');
        ui.toolbar.setAnchor({ x: 220, y: 130 });
        await ui.render();
        expect(ui.bar()!.style.left).toBe('200px');
    });

    it('shows an item\'s words when its icon fails to load, never a broken image', async () => {
        const ui = setup();
        selected(ui);
        await ui.render();
        ui.button('rotate').querySelector('img')!.dispatchEvent(new Event('error'));
        await ui.render();
        const rotate = ui.button('rotate');
        expect(rotate.querySelector('img')).toBeNull();
        expect(rotate.textContent?.trim()).toBe(enInstant('story.home.editor.action.rotate'));
        expect(rotate.classList).toContain('text-only');
        // Its name is unchanged, and the others keep their icons.
        expect(rotate.getAttribute('aria-label')).toBe(enInstant('story.home.editor.action.rotate'));
        expect(ui.button('move').querySelector('img')).not.toBeNull();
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
        ui.toolbar.setAnchor({ x: 50, y: 50 });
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
        ui.toolbar.setAnchor({ x: 50, y: 50 });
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

describe('pieceToolbarLocalPoint', () => {
    it('is the client point less the box\'s corner, in the box\'s own px under a zoom', () => {
        expect(pieceToolbarLocalPoint({ x: 120, y: 80 }, { left: 20, top: 30, width: 400 }, 400)).toEqual({ x: 100, y: 50 });
        // Drawn at twice its layout size: half the client distance.
        expect(pieceToolbarLocalPoint({ x: 220, y: 130 }, { left: 20, top: 30, width: 800 }, 400)).toEqual({ x: 100, y: 50 });
        // A box with no size yet reads as unzoomed.
        expect(pieceToolbarLocalPoint({ x: 10, y: 10 }, { left: 0, top: 0, width: 0 }, 0)).toEqual({ x: 10, y: 10 });
    });
});
