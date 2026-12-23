import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { CELL_PX } from './interior-set';
import { PlotScene } from './plot.scene';

/**
 * The piece toolbar over the 2D room (#4474 part 3). The footer's verb row
 * is gone, so the 2D room draws the same bar the 3D views do: while the
 * editor is open here, the plot scene is a view that draws it
 * (`HomePieceToolbarService.attachView`, which is also what makes Enter and
 * A select), and it publishes the anchor in client px, which the bar
 * centres on: over a placed piece its art as drawn (`pieceToolbarBox2d`),
 * carrying the cursor's outline and its words. Under the 3D view, for a
 * visitor, or with the editor closed, it draws none, and takes down only
 * its own anchor. The gap itself is pinned in `piece-toolbar-gap.spec.ts`.
 */
/** The anchor: a box, client px. */
interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface Toolbar {
    mode: ReturnType<typeof signal<'selected' | 'carrying' | null>>;
    anchor: ReturnType<typeof signal<Box | null>>;
    views: number;
    attachView(): () => void;
    setAnchor(anchor: Box | null): void;
}

/** A placed piece's sprite: drawn at (196, 80)-(236, 116) world px, its frame unreadable here (jsdom), so whole. */
const SPRITE = {
    visible: true,
    getBounds: () => ({ left: 196, top: 80, right: 236, bottom: 116 }),
    frame: { source: { image: null }, cutX: 0, cutY: 0, cutWidth: 40, cutHeight: 36, realHeight: 36, trimmed: false },
};

function setup(opts: { editorOpen?: boolean; home3d?: boolean; readOnly?: boolean; label?: boolean; sprite?: boolean } = {}) {
    const toolbar: Toolbar = {
        mode: signal<'selected' | 'carrying' | null>('selected'),
        anchor: signal<Box | null>(null),
        views: 0,
        attachView: vi.fn(() => {
            toolbar.views++;
            return () => { toolbar.views--; };
        }),
        setAnchor: vi.fn((anchor: Box | null) => toolbar.anchor.set(anchor)),
    };
    const editorOpen = signal(opts.editorOpen ?? true);
    const home3dOpen = signal(opts.home3d ?? false);
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => false, room: () => false },
        interiorOpen: true,
        houseSet: {},
        cursorRect: { visible: true, x: 200, y: 100, width: 32, height: 16 },
        cursorLabel: { visible: opts.label ?? false, getBounds: () => ({ left: 204, top: 90, right: 228, bottom: 98 }) },
        editor: { open: () => editorOpen(), itemUnderCursor: () => ({ instanceId: 'table-1' }) },
        children: { getByName: (name: string) => (opts.sprite && name === 'placed:table-1' ? SPRITE : null) },
        home3d: { isOpen: () => home3dOpen() },
        visits: { readOnly: () => opts.readOnly ?? false },
        pieceToolbar: { ...toolbar, mode: () => toolbar.mode(), anchor: () => toolbar.anchor() },
        undrawPieceToolbar: null,
        publishedToolbarAnchor: null,
        cameras: { main: { worldView: { x: 0, y: 0, width: 400, height: 225 }, x: 0, y: 0, width: 1600, height: 900 } },
        scale: { width: 1600, height: 900 },
        game: { canvas: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 800, height: 450 }) } },
    });
    const sync = () => (PlotScene.prototype as unknown as { syncPieceToolbar(): void }).syncPieceToolbar.call(scene);
    return { scene: scene as Record<string, unknown>, toolbar, sync, editorOpen, home3dOpen };
}

describe('PlotScene: the piece toolbar over the 2D room (#4474 part 3)', () => {
    it('draws the bar while the editor is open, anchored on the cursor\'s box in client px', () => {
        const { toolbar, sync } = setup();
        sync();
        expect(toolbar.views).toBe(1);
        // (200, 100)-(232, 116) in a 400x225 world view over an 800x450 canvas at (10, 20).
        expect(toolbar.anchor()).toEqual({ left: 410, top: 220, right: 474, bottom: 252 });
        sync();
        expect(toolbar.views, 'one view, however many frames').toBe(1);
    });

    it('carrying, stands over the "fits" words drawn over the outline', () => {
        const { toolbar, sync } = setup({ label: true });
        toolbar.mode.set('carrying');
        sync();
        // Its top is the label's; the base is still the outline's.
        expect(toolbar.anchor()).toEqual({ left: 410, top: 200, right: 474, bottom: 252 });
    });

    it('over a placed piece, stands on its art as drawn, not the floor outline nor the name label (the bar names it)', () => {
        const { toolbar, sync } = setup({ label: true, sprite: true });
        sync();
        // The sprite's (196, 80)-(236, 116), with the outline's base, 116: x2 world to client, plus the canvas's (10, 20).
        expect(toolbar.anchor()).toEqual({ left: 402, top: 180, right: 482, bottom: 252 });
    });

    it('publishes no anchor while there is no bar to stand there', () => {
        const { toolbar, sync } = setup();
        toolbar.mode.set(null);
        sync();
        expect(toolbar.views).toBe(1);
        expect(toolbar.anchor()).toBeNull();
    });

    it('stops drawing it under the 3D view, taking down its own anchor and never another view\'s', () => {
        const { toolbar, sync, home3dOpen } = setup();
        sync();
        home3dOpen.set(true);
        // The 3D view has published its own by now.
        toolbar.anchor.set({ left: 5, top: 6, right: 7, bottom: 8 });
        sync();
        expect(toolbar.views).toBe(0);
        expect(toolbar.anchor()).toEqual({ left: 5, top: 6, right: 7, bottom: 8 });
    });

    it('takes its anchor down when the editor closes', () => {
        const { toolbar, sync, editorOpen } = setup();
        sync();
        editorOpen.set(false);
        sync();
        expect(toolbar.views).toBe(0);
        expect(toolbar.anchor()).toBeNull();
    });

    it('draws none for a visitor (MP-1: a visitor renders, never writes)', () => {
        const { toolbar, sync } = setup({ readOnly: true });
        sync();
        expect(toolbar.views).toBe(0);
        expect(toolbar.attachView).not.toHaveBeenCalled();
    });
});

/**
 * A tap on the 2D room (`onRoomPointerDown`): with empty hands it moves the
 * cursor, and on a piece it also opens that piece's toolbar, as a tap does
 * in 3D (`home3dTap`). Only where a bar is drawn: with none, the tap stays
 * a plain cursor move.
 */
function tapSetup(opts: { drawable?: boolean; underCursor?: boolean; held?: string | null; readOnly?: boolean } = {}) {
    const editor = {
        open: () => true,
        fineSteps: () => false,
        heldFurnitureId: () => opts.held ?? null,
        itemUnderCursor: () => (opts.underCursor ?? true ? { furnitureId: 'chair' } : null),
        setCursor: vi.fn(),
        openPieceMenu: vi.fn(() => true),
        placeAt: vi.fn(() => Promise.resolve(true)),
        previewAt: vi.fn(),
    };
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => false, room: () => false },
        interiorOpen: true,
        houseSet: {},
        sitting: null,
        freeDragArmed: false,
        houseOrigin: { x: 0, y: 0 },
        visitCursor: null,
        editor,
        visits: { readOnly: () => opts.readOnly ?? false, snapshot: () => null },
        lotView: () => null,
        pieceToolbar: { drawable: () => opts.drawable ?? true },
        crashReports: { reportRejection: () => () => undefined },
    });
    const tap = (cellX: number, cellY: number) => (PlotScene.prototype as unknown as {
        onRoomPointerDown(pointer: { worldX: number; worldY: number }): void;
    }).onRoomPointerDown.call(scene, { worldX: cellX * CELL_PX + 1, worldY: cellY * CELL_PX + 1 });
    return { scene: scene as Record<string, unknown>, editor, tap };
}

describe('PlotScene: a tap on a piece in the 2D room opens its toolbar (#4474 part 2)', () => {
    const room = { id: 'main', w: 6, h: 5 };

    it('moves the cursor there and opens the piece menu', () => {
        const { editor, tap } = tapSetup();
        Object.assign(editor, { room: () => room });
        tap(2, 3);
        expect(editor.setCursor).toHaveBeenCalledWith({ x: 2, y: 3 });
        expect(editor.openPieceMenu).toHaveBeenCalledTimes(1);
    });

    it('only moves the cursor on an empty cell', () => {
        const { editor, tap } = tapSetup({ underCursor: false });
        Object.assign(editor, { room: () => room });
        tap(2, 3);
        expect(editor.setCursor).toHaveBeenCalledWith({ x: 2, y: 3 });
        expect(editor.openPieceMenu).not.toHaveBeenCalled();
    });

    it('opens no menu where no view draws the bar', () => {
        const { editor, tap } = tapSetup({ drawable: false });
        Object.assign(editor, { room: () => room });
        tap(2, 3);
        expect(editor.setCursor).toHaveBeenCalled();
        expect(editor.openPieceMenu).not.toHaveBeenCalled();
    });

    it('puts a piece in hand down rather than opening a menu', () => {
        const { editor, tap } = tapSetup({ held: 'chair' });
        Object.assign(editor, { room: () => room });
        tap(2, 3);
        expect(editor.placeAt).toHaveBeenCalledWith({ x: 2, y: 3 });
        expect(editor.openPieceMenu).not.toHaveBeenCalled();
    });

    it('opens nothing outside the room, or for a visitor', () => {
        const outside = tapSetup();
        Object.assign(outside.editor, { room: () => room });
        outside.tap(9, 9);
        expect(outside.editor.setCursor).not.toHaveBeenCalled();
        expect(outside.editor.openPieceMenu).not.toHaveBeenCalled();

        const visitor = tapSetup({ readOnly: true });
        Object.assign(visitor.editor, { room: () => room });
        visitor.tap(2, 3);
        expect(visitor.scene['visitCursor']).toEqual({ x: 2, y: 3 });
        expect(visitor.editor.openPieceMenu).not.toHaveBeenCalled();
    });
});
