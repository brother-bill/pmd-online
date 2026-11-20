import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { footprintSize, type Cell, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { home3dFurnitureArt, type Home3dSheetLookup } from './home-3d-art';
import {
    home3dEditorCursorState,
    home3dEditorHighlight,
    home3dEditorNamedPiece,
    home3dEditorToolbarAnchor,
    home3dOutlineTarget,
    type Home3dEditorReads,
} from './home-3d-editor-surface';
import { home3dCursorRect, home3dEmptyHandCursor, home3dPiece, home3dPieceTop } from './home-3d-layout';

/**
 * The editor surface's derivations (doc 77 §2.2, A1), moved out of
 * `Home3dViewComponent` so the camp's editor view reads the same rules.
 */

function firstDef(match: (def: FurnitureDef) => boolean): FurnitureDef {
    const def = Object.values(FURNITURE_REGISTRY).find(match);
    if (!def) throw new Error('no registry row matches');
    return def;
}

const TABLE = firstDef(d => d.layer === 'object' && d.footprint.w === 2 && d.footprint.h === 1 && d.rotations === 4 && !d.yardOnly);
const placedTable: PlacedItem = { instanceId: 'table-1', furnitureId: TABLE.id, x: 2, y: 2, rot: 0, layer: TABLE.layer };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [placedTable] };
const NO_SHEETS: Home3dSheetLookup = () => undefined;

function reads(over: Partial<{
    room: RoomLayout | undefined;
    cursor: Cell;
    heldDef: FurnitureDef | undefined;
    rot: number;
    validity: { ok: boolean } | null;
    itemUnderCursor: PlacedItem | undefined;
}> = {}): { readonly [K in keyof Home3dEditorReads]: Mock<Home3dEditorReads[K]> } {
    const values = {
        room: ROOM as RoomLayout | undefined,
        cursor: { x: 0, y: 0 } as Cell,
        heldDef: undefined as FurnitureDef | undefined,
        rot: 0,
        validity: null as { ok: boolean } | null,
        itemUnderCursor: undefined as PlacedItem | undefined,
        ...over,
    };
    return {
        room: vi.fn(() => values.room),
        cursor: vi.fn(() => values.cursor),
        heldDef: vi.fn(() => values.heldDef),
        rot: vi.fn(() => values.rot),
        validity: vi.fn(() => values.validity),
        itemUnderCursor: vi.fn(() => values.itemUnderCursor),
    };
}

describe('home3dEditorCursorState', () => {
    it('is null with no room', () => {
        expect(home3dEditorCursorState(reads({ room: undefined }), NO_SHEETS)).toBeNull();
    });

    it('with empty hands outlines the whole footprint of the piece under the cell a Free point is in (doc 73 §6)', () => {
        const editor = reads({ cursor: { x: 3.75, y: 2.4 } });
        const state = home3dEditorCursorState(editor, NO_SHEETS);
        const pointer = home3dEmptyHandCursor(ROOM, { x: 3, y: 2 });
        expect(pointer.instanceId).toBe('table-1');
        expect(state).toEqual({ rect: pointer.rect, cells: pointer.cells, target: 'table-1', valid: true, ghost: null });
        // An empty hand has no turn and no verdict to read.
        expect(editor.rot).not.toHaveBeenCalled();
        expect(editor.validity).not.toHaveBeenCalled();
    });

    it('with empty hands over the floor outlines the one cell and targets nothing', () => {
        const state = home3dEditorCursorState(reads({ cursor: { x: 6, y: 4 } }), NO_SHEETS);
        expect(state?.target).toBeNull();
        expect(state?.cells).toEqual({ x: 6, y: 4, w: 1, h: 1 });
        expect(state?.ghost).toBeNull();
    });

    it('with a piece in hand draws the turned footprint at a float cell, the verdict and the ghost (doc 73 H3)', () => {
        const cell = { x: 1.5, y: 3.25 };
        const sheets = vi.fn<Home3dSheetLookup>(() => undefined);
        const state = home3dEditorCursorState(reads({ cursor: cell, heldDef: TABLE, rot: 1, validity: { ok: false } }), sheets);
        const candidate: PlacedItem = { instanceId: 'home-3d-ghost', furnitureId: TABLE.id, x: cell.x, y: cell.y, rot: 1, layer: TABLE.layer };
        const size = footprintSize(TABLE, candidate);
        expect(size).toEqual({ w: 1, h: 2 });
        const piece = home3dPiece(ROOM, candidate)!;
        expect(state).toEqual({
            rect: home3dCursorRect(ROOM, cell, 1, 2),
            cells: { ...cell, w: 1, h: 2 },
            valid: false,
            ghost: { piece, art: home3dFurnitureArt(piece.sheet, piece.animated, sheets) },
        });
        expect(state?.target).toBeUndefined();
    });

    it('reads no verdict as a fit', () => {
        expect(home3dEditorCursorState(reads({ heldDef: TABLE, validity: null }), NO_SHEETS)?.valid).toBe(true);
        expect(home3dEditorCursorState(reads({ heldDef: TABLE, validity: { ok: true } }), NO_SHEETS)?.valid).toBe(true);
    });
});

describe('home3dEditorHighlight', () => {
    it('lights the pointed piece first, else the one under the cursor', () => {
        expect(home3dEditorHighlight(reads({ itemUnderCursor: placedTable }), 'other-1')).toBe('other-1');
        expect(home3dEditorHighlight(reads({ itemUnderCursor: placedTable }), null)).toBe('table-1');
        expect(home3dEditorHighlight(reads(), null)).toBeNull();
    });

    it('lights nothing with a piece in hand', () => {
        expect(home3dEditorHighlight(reads({ heldDef: TABLE, itemUnderCursor: placedTable }), 'table-1')).toBeNull();
    });
});

describe('home3dOutlineTarget', () => {
    it('outlines the highlight\'s piece while editing, never the walk\'s prompt', () => {
        const prompt = { target: { kind: 'house' } } as const;
        expect(home3dOutlineTarget(true, 'bench-1', prompt)).toEqual({ kind: 'piece', instanceId: 'bench-1' });
        expect(home3dOutlineTarget(true, null, prompt)).toBeNull();
    });

    it('outlines the walk-up prompt\'s target while walking, never a highlight left from the editor', () => {
        expect(home3dOutlineTarget(false, 'bench-1', { target: { kind: 'sign' } })).toEqual({ kind: 'sign' });
        expect(home3dOutlineTarget(false, 'bench-1', {})).toBeNull();
        expect(home3dOutlineTarget(false, null, null)).toBeNull();
    });
});

describe('home3dEditorNamedPiece', () => {
    it('names the piece under the cursor with empty hands, at its top as drawn', () => {
        const named = home3dEditorNamedPiece(reads({ itemUnderCursor: placedTable }));
        expect(named).toEqual({ nameKey: getFurnitureDef(TABLE.id)!.nameKey, top: home3dPieceTop(home3dPiece(ROOM, placedTable)!) });
    });

    it('names nothing with a piece in hand, with no room, or for an id the registry does not know', () => {
        expect(home3dEditorNamedPiece(reads({ heldDef: TABLE, itemUnderCursor: placedTable }))).toBeNull();
        expect(home3dEditorNamedPiece(reads({ room: undefined, itemUnderCursor: placedTable }))).toBeNull();
        expect(home3dEditorNamedPiece(reads({ itemUnderCursor: { ...placedTable, furnitureId: 'no-such-piece' } }))).toBeNull();
        expect(home3dEditorNamedPiece(reads())).toBeNull();
    });
});

describe('home3dEditorToolbarAnchor (#4474)', () => {
    it('stands over the top of the selected piece with empty hands, where the name chip would', () => {
        expect(home3dEditorToolbarAnchor(reads({ itemUnderCursor: placedTable }), 'selected'))
            .toEqual(home3dPieceTop(home3dPiece(ROOM, placedTable)!));
    });

    it('stands over the ghost while carrying: the piece in hand, turned, at the cursor', () => {
        const editor = reads({ cursor: { x: 4, y: 3 }, heldDef: TABLE, rot: 1, itemUnderCursor: placedTable });
        const ghost: PlacedItem = { instanceId: 'home-3d-ghost', furnitureId: TABLE.id, x: 4, y: 3, rot: 1, layer: TABLE.layer };
        expect(home3dEditorToolbarAnchor(editor, 'carrying')).toEqual(home3dPieceTop(home3dPiece(ROOM, ghost)!));
        // Not the placed piece under it.
        expect(home3dEditorToolbarAnchor(editor, 'carrying')).not.toEqual(home3dPieceTop(home3dPiece(ROOM, placedTable)!));
    });

    it('is nowhere with no bar, no room, or nothing the room can draw', () => {
        const editor = reads({ itemUnderCursor: placedTable });
        expect(home3dEditorToolbarAnchor(editor, null)).toBeNull();
        // With no bar it reads nothing, so a frame with no bar tracks nothing.
        expect(editor.room).not.toHaveBeenCalled();
        expect(editor.itemUnderCursor).not.toHaveBeenCalled();
        expect(home3dEditorToolbarAnchor(reads({ room: undefined, itemUnderCursor: placedTable }), 'selected')).toBeNull();
        expect(home3dEditorToolbarAnchor(reads(), 'selected')).toBeNull();
        expect(home3dEditorToolbarAnchor(reads({ itemUnderCursor: { ...placedTable, furnitureId: 'no-such-piece' } }), 'selected')).toBeNull();
        expect(home3dEditorToolbarAnchor(reads(), 'carrying')).toBeNull();
    });
});

describe('the editor surface module', () => {
    it('imports no three.js at run time, so a view can read it without the renderer', () => {
        const appRoot = ['.', 'apps/pmd-online']
            .map(path => join(process.cwd(), path))
            .find(root => existsSync(join(root, 'src/app/features/home/view-3d/home')))!;
        const source = readFileSync(join(appRoot, 'src/app/features/home/view-3d/home/home-3d-editor-surface.ts'), 'utf8');
        const valueImports = source.split('\n').filter(line => /^import (?!type )/.test(line));
        expect(valueImports.some(line => /from '(three|.*home-3d-(cursor|room|scene))'/.test(line))).toBe(false);
    });
});
