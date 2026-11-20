import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HomeEditorStore } from './home-editor.store';
import { HomePieceToolbarService, samePieceToolbarAnchor } from './home-piece-toolbar.service';
import type { PieceToolbarItemId } from '../config/piece-toolbar.config';

/**
 * The toolbar over a stand-in store: which bar, which buttons, and that a
 * press reaches the one store verb it names. The verbs themselves are the
 * store's specs (`home-editor.store.spec.ts`, "piece verbs").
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
        closePieceMenu: vi.fn(),
        lift: vi.fn(() => true),
        rotate: vi.fn(),
        rotatePlaced: vi.fn(async () => true),
        putAway: vi.fn(async () => true),
        placeAnother: vi.fn(() => true),
        undo: vi.fn(async () => true),
        place: vi.fn(async () => true),
        toggleFreePlacement: vi.fn(),
        cancelHeld: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: HomeEditorStore, useValue: store }] });
    return { store, toolbar: TestBed.inject(HomePieceToolbarService) };
}

/** Over a placed bench, its menu open. */
function selected(store: ReturnType<typeof setup>['store']) {
    store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
    store.pieceMenu.set('bench-1');
}

const ids = (toolbar: HomePieceToolbarService) => toolbar.items().map(item => item.id);

afterEach(() => TestBed.resetTestingModule());

describe('HomePieceToolbarService (#4474)', () => {
    it('has no bar with nothing selected or carried, or with the editor closed', () => {
        const { store, toolbar } = setup();
        expect(toolbar.mode()).toBeNull();
        expect(toolbar.items()).toEqual([]);
        expect(toolbar.name()).toBeNull();
        selected(store);
        store.open.set(false);
        expect(toolbar.mode()).toBeNull();
        store.heldFurnitureId.set('bench');
        expect(toolbar.mode()).toBeNull();
    });

    it("'selected' over a piece: move, rotate, put away, place another when there is one, undo, close", () => {
        const { store, toolbar } = setup();
        selected(store);
        expect(toolbar.mode()).toBe('selected');
        expect(toolbar.name()).toEqual({ key: 'story.home.editor.toolbar.selected', itemKey: 'story.home.furniture.bench' });
        expect(ids(toolbar)).toEqual(['move', 'rotate', 'put-away', 'undo', 'close']);
        expect(toolbar.items().find(item => item.id === 'undo')?.disabled).toBe(true);

        store.canPlaceAnother.set(true);
        store.canUndo.set(true);
        expect(ids(toolbar)).toEqual(['move', 'rotate', 'put-away', 'place-another', 'undo', 'close']);
        expect(toolbar.items().every(item => !item.disabled)).toBe(true);
        expect(toolbar.items()[0]).toEqual({
            id: 'move', labelKey: 'story.home.editor.action.lift', icon: 'open_with', disabled: false,
        });
    });

    it("'carrying' a piece: place, rotate, free (pressed with Free on), put back, and put away only when lifted", () => {
        const { store, toolbar } = setup();
        store.heldFurnitureId.set('crate');
        expect(toolbar.mode()).toBe('carrying');
        expect(toolbar.name()).toEqual({ key: 'story.home.editor.toolbar.carrying', itemKey: 'story.home.furniture.crate' });
        expect(ids(toolbar)).toEqual(['place', 'rotate', 'free', 'put-back']);
        expect(toolbar.items().find(item => item.id === 'free')?.pressed).toBe(false);
        expect(toolbar.items().find(item => item.id === 'place')).not.toHaveProperty('pressed');

        store.freePlacement.set(true);
        store.lifting.set(true);
        expect(ids(toolbar)).toEqual(['place', 'rotate', 'free', 'put-back', 'put-away']);
        expect(toolbar.items().find(item => item.id === 'free')?.pressed).toBe(true);
    });

    it('each press calls its one store verb', async () => {
        const { store, toolbar } = setup();
        selected(store);
        store.canPlaceAnother.set(true);
        store.canUndo.set(true);
        const pressSelected: [PieceToolbarItemId, keyof typeof store][] = [
            ['rotate', 'rotatePlaced'], ['put-away', 'putAway'], ['place-another', 'placeAnother'],
            ['undo', 'undo'], ['close', 'closePieceMenu'], ['move', 'lift'],
        ];
        for (const [id, verb] of pressSelected) {
            expect(await toolbar.run(id)).toBe(true);
            expect(store[verb]).toHaveBeenCalledTimes(1);
        }
        expect(store.rotate).not.toHaveBeenCalled();

        store.heldFurnitureId.set('crate');
        store.lifting.set(true);
        const pressCarrying: [PieceToolbarItemId, keyof typeof store][] = [
            ['place', 'place'], ['rotate', 'rotate'], ['free', 'toggleFreePlacement'], ['put-back', 'cancelHeld'],
        ];
        for (const [id, verb] of pressCarrying) {
            expect(await toolbar.run(id)).toBe(true);
            expect(store[verb]).toHaveBeenCalledTimes(1);
        }
        expect(await toolbar.run('put-away')).toBe(true);
        expect(store.putAway).toHaveBeenCalledTimes(2);
        expect(store.rotatePlaced).toHaveBeenCalledTimes(1);
    });

    it('a press the bar does not offer, or a disabled one, does nothing', async () => {
        const { store, toolbar } = setup();
        expect(await toolbar.run('move')).toBe(false);
        selected(store);
        expect(await toolbar.run('undo')).toBe(false);
        expect(await toolbar.run('place-another')).toBe(false);
        expect(await toolbar.run('place')).toBe(false);
        expect(store.undo).not.toHaveBeenCalled();
        expect(store.placeAnother).not.toHaveBeenCalled();
        expect(store.place).not.toHaveBeenCalled();
    });

    it('asks for focus on open and after a press that leaves a bar up, never when the bar went', async () => {
        const { store, toolbar } = setup();
        store.itemUnderCursor.set({ furnitureId: 'bench', instanceId: 'bench-1' });
        store.openPieceMenu.mockImplementation(() => { store.pieceMenu.set('bench-1'); return true; });
        const before = toolbar.focusRequest();
        expect(toolbar.open()).toBe(true);
        expect(toolbar.focusRequest()).toBe(before + 1);

        store.lift.mockImplementation(() => { store.heldFurnitureId.set('bench'); store.pieceMenu.set(null); return true; });
        await toolbar.run('move');
        expect(toolbar.mode()).toBe('carrying');
        expect(toolbar.focusRequest()).toBe(before + 2);

        store.cancelHeld.mockImplementation(() => store.heldFurnitureId.set(null));
        await toolbar.run('put-back');
        expect(toolbar.mode()).toBeNull();
        expect(toolbar.focusRequest()).toBe(before + 2);

        store.openPieceMenu.mockReturnValueOnce(false);
        expect(toolbar.open()).toBe(false);
        expect(toolbar.focusRequest()).toBe(before + 2);
    });

    it('publishes the anchor box the views hand in, only while there is a bar', () => {
        const { store, toolbar } = setup();
        const box = { left: 100, top: 48, right: 140, bottom: 96 };
        toolbar.setAnchor(box);
        expect(toolbar.anchor()).toBeNull();
        selected(store);
        expect(toolbar.anchor()).toEqual(box);
        toolbar.setAnchor(null);
        expect(toolbar.anchor()).toBeNull();
    });

    it('keeps the anchor it has when a view publishes the same box again (no signal churn per frame)', () => {
        const { store, toolbar } = setup();
        selected(store);
        toolbar.setAnchor({ left: 1, top: 2, right: 3, bottom: 4 });
        const first = toolbar.anchor();
        toolbar.setAnchor({ left: 1, top: 2, right: 3, bottom: 4 });
        expect(toolbar.anchor()).toBe(first);
        toolbar.setAnchor({ left: 1, top: 2, right: 3, bottom: 5 });
        expect(toolbar.anchor()).not.toBe(first);
        expect(samePieceToolbarAnchor(null, null)).toBe(true);
        expect(samePieceToolbarAnchor(first, null)).toBe(false);
    });

    it('is drawable while a view that draws it is up, and the menu is shown only then', () => {
        const { store, toolbar } = setup();
        selected(store);
        expect(toolbar.drawable()).toBe(false);
        expect(toolbar.menuShown(), 'an open menu nobody draws is not shown').toBe(false);
        const undraw = toolbar.attachView();
        const second = toolbar.attachView();
        expect(toolbar.drawable()).toBe(true);
        expect(toolbar.menuShown()).toBe(true);
        undraw();
        undraw();
        expect(toolbar.drawable(), 'a second detach of the same view counts once').toBe(true);
        second();
        expect(toolbar.drawable()).toBe(false);
        const again = toolbar.attachView();
        store.pieceMenu.set(null);
        store.heldFurnitureId.set('bench');
        expect(toolbar.menuShown(), 'carrying is not the menu').toBe(false);
        again();
    });

    it('reaches the drawn bar\'s host for the pad, and nothing once it went', () => {
        const { toolbar } = setup();
        expect(toolbar.step(1)).toBe(false);
        expect(toolbar.activate()).toBe(false);
        const host = { step: vi.fn(() => true), activate: vi.fn(() => true) };
        const detach = toolbar.attachHost(host);
        expect(toolbar.step(-1)).toBe(true);
        expect(host.step).toHaveBeenCalledWith(-1);
        expect(toolbar.activate()).toBe(true);
        expect(host.activate).toHaveBeenCalledOnce();
        // A newer bar took over: the older one's detach leaves it alone.
        const newer = { step: vi.fn(() => true), activate: vi.fn(() => true) };
        const detachNewer = toolbar.attachHost(newer);
        detach();
        expect(toolbar.step(1)).toBe(true);
        expect(newer.step).toHaveBeenCalledWith(1);
        detachNewer();
        expect(toolbar.step(1)).toBe(false);
    });

    it('backs out one layer a press: the shown menu, then the piece in hand, then nothing', () => {
        const { store, toolbar } = setup();
        const undraw = toolbar.attachView();
        expect(toolbar.backOut()).toBe(false);
        selected(store);
        expect(toolbar.backOut()).toBe(true);
        expect(store.closePieceMenu).toHaveBeenCalledOnce();
        expect(store.cancelHeld).not.toHaveBeenCalled();
        store.pieceMenu.set(null);
        store.heldFurnitureId.set('bench');
        expect(toolbar.backOut()).toBe(true);
        expect(store.cancelHeld).toHaveBeenCalledOnce();
        // A menu nobody draws (no view up) is not a layer to step out of.
        store.heldFurnitureId.set(null);
        selected(store);
        undraw();
        expect(toolbar.backOut()).toBe(false);
        expect(store.closePieceMenu).toHaveBeenCalledOnce();
    });
});
