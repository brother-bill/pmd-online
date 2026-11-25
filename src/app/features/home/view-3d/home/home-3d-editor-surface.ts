import { getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { footprintSize, perchedPlacement, type Cell, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { home3dFurnitureArt, type Home3dSheetLookup } from './home-3d-art';
import type { WalkPromptFrame, WalkPromptTarget } from '../../services/walk-frame';
import type { PieceToolbarMode } from '../../config/piece-toolbar.config';
import type { Home3dCursorState } from './home-3d-cursor';
import { home3dCursorRect, home3dEmptyHandCursor, home3dPiece, home3dPieceCorners, home3dPieceTop, type Home3dPoint } from './home-3d-layout';

/**
 * What an editor surface reads from `HomeEditorStore`, as zero-argument
 * reads (the store's own signals fit it as they stand). Reads rather than
 * values, so each derivation below reads only what its branch needs, and a
 * signal-backed caller's `computed` tracks exactly that: an empty hand never
 * reads the turn or the verdict.
 */
export interface Home3dEditorReads {
    readonly room: () => RoomLayout | undefined;
    readonly cursor: () => Cell;
    readonly heldDef: () => FurnitureDef | undefined;
    readonly rot: () => number;
    /** The store's verdict on the piece in hand here; null with empty hands. */
    readonly validity: () => { readonly ok: boolean } | null;
    readonly itemUnderCursor: () => PlacedItem | undefined;
    /**
     * The placed piece in hand when it was LIFTED (a move), or null for a
     * take from the bag: the ghost keeps its own state (a bed's flower and
     * stage), so it is drawn as the piece that was lifted. Absent: none.
     */
    readonly liftedItem?: () => PlacedItem | null;
    /** The held piece's heading in whole degrees (doc 73), or null: the ghost turns by it. Absent: its quarter-turn. */
    readonly heldHeading?: () => number | null;
}

/** The piece the name chip names, and the top of it as drawn, world units. */
export interface Home3dNamedPiece {
    readonly nameKey: string;
    readonly top: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * The editor surface's derivations (doc 77 §2.2, A1): the 3D cursor, the
 * selection highlight, the outline's subject and the name chip, from the
 * editor store, for every 3D view that edits (the room's
 * `Home3dViewComponent`, and the camp's editor view after it). Pure and
 * THREE-free, so the views cannot carry two copies of the cursor's rules. A
 * view not editing (walk mode) draws no cursor, highlight or chip; the one
 * derivation it shares is the outline's (`home3dOutlineTarget`), whose
 * subject there is the walk-up prompt's.
 */

/**
 * The editor's cursor, footprint, verdict and piece in hand, as
 * `Home3dCursor` draws them; null with no room.
 *
 * - **Empty hands**: a pointer, outlining the whole footprint of the piece it
 *   is on (2D's), from the whole cell a Free cursor's point is in (doc 73 §6).
 * - **A piece in hand**: the turned footprint box where it would land, at a
 *   float cell and heading as at a whole one (doc 73 H3), the store's verdict,
 *   and the ghost with its art.
 */
export function home3dEditorCursorState(editor: Home3dEditorReads, sheets: Home3dSheetLookup): Home3dCursorState | null {
    const room = editor.room();
    if (!room) return null;
    const cell = editor.cursor();
    const def = editor.heldDef();
    if (!def) {
        const { rect, cells, instanceId } = home3dEmptyHandCursor(room, { x: Math.floor(cell.x), y: Math.floor(cell.y) });
        return { rect, cells, target: instanceId, valid: true, ghost: null };
    }
    const candidate = ghostItem(editor, def, room);
    const size = footprintSize(def, candidate);
    const piece = home3dPiece(room, candidate);
    return {
        rect: home3dCursorRect(room, cell, size.w, size.h),
        cells: { x: cell.x, y: cell.y, w: size.w, h: size.h },
        valid: editor.validity()?.ok !== false,
        ghost: piece ? { piece, art: home3dFurnitureArt(piece.sheet, piece.animated, sheets), item: candidate } : null,
    };
}

/**
 * The piece in hand as the room would hold it at the cursor: the ghost's
 * placement, at the hand's turn and heading, carrying a lifted piece's own
 * state (`liftedItem`) as the store's moved candidate does, and on a host's
 * top when it is a `perch` row aimed at one (`perchedPlacement`, #4859).
 */
function ghostItem(editor: Home3dEditorReads, def: FurnitureDef, room: RoomLayout): PlacedItem {
    const cell = editor.cursor();
    const rot = editor.rot() as PlacedItem['rot'];
    const lifted = editor.liftedItem?.();
    const heading = editor.heldHeading?.() ?? rot * 90;
    const item: PlacedItem = {
        ...(lifted?.furnitureId === def.id ? lifted : {}),
        instanceId: 'home-3d-ghost', furnitureId: def.id, x: cell.x, y: cell.y, rot, layer: def.layer, heading,
    };
    // A quarter-turn writes no heading, as the store's candidate (`turnPose`).
    if (heading === rot * 90) delete item.heading;
    return perchedPlacement(room, item, lifted?.instanceId);
}

/**
 * Where the piece toolbar stands (#4474), world units: the corners of the
 * piece the bar is for (`home3dPieceCorners`), which the view projects each
 * frame into the piece's box on screen (`home3dScreenBox`). `'selected'`
 * (the piece menu, empty hands) is the piece under the cursor, which the
 * store holds the menu's piece to be; `'carrying'` is the ghost, where the
 * piece in hand would land. Null with no bar (`mode` null), no room, or a
 * piece the room cannot draw.
 */
export function home3dEditorToolbarAnchor(
    editor: Home3dEditorReads,
    mode: PieceToolbarMode | null,
): readonly Home3dPoint[] | null {
    const room = mode ? editor.room() : undefined;
    if (!room) return null;
    const def = mode === 'carrying' ? editor.heldDef() : undefined;
    const item = def ? ghostItem(editor, def, room) : mode === 'selected' ? editor.itemUnderCursor() : undefined;
    const piece = item ? home3dPiece(room, item) : null;
    return piece ? home3dPieceCorners(piece) : null;
}

/**
 * The placed piece the piece toolbar is for, by instance id, when the view
 * can measure it as drawn (`Home3dScene.pieceScreenBox`): the piece under
 * the cursor in `'selected'`. Null carrying (the ghost is not a placed
 * piece: `home3dEditorToolbarAnchor`'s corners are what is drawn of it) and
 * with no bar.
 */
export function home3dEditorToolbarSubject(editor: Pick<Home3dEditorReads, 'itemUnderCursor'>, mode: PieceToolbarMode | null): string | null {
    return mode === 'selected' ? editor.itemUnderCursor()?.instanceId ?? null : null;
}

/** A box on screen, in the px of whatever `project` returns. */
export interface Home3dScreenBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * The screen box around `corners`, each through `project` (a scene's
 * `toCanvas`, null for a point behind the lens): the min and max of the
 * corners that land. Null when none does.
 */
export function home3dScreenBox(
    corners: readonly Home3dPoint[],
    project: (point: Home3dPoint) => { readonly x: number; readonly y: number } | null,
): Home3dScreenBox | null {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const corner of corners) {
        const at = project(corner);
        if (!at) continue;
        left = Math.min(left, at.x);
        right = Math.max(right, at.x);
        top = Math.min(top, at.y);
        bottom = Math.max(bottom, at.y);
    }
    return left <= right ? { left, top, right, bottom } : null;
}

/**
 * A canvas-px box in client px, whole: `rect` is the canvas's client rect
 * and `k` its zoom (the rect's width over its layout width), so a canvas in
 * a zoomed surface lands where it is drawn.
 */
export function home3dClientBox(box: Home3dScreenBox, rect: { readonly left: number; readonly top: number }, k: number): Home3dScreenBox {
    return {
        left: Math.round(rect.left + box.left * k),
        top: Math.round(rect.top + box.top * k),
        right: Math.round(rect.left + box.right * k),
        bottom: Math.round(rect.top + box.bottom * k),
    };
}

/**
 * The selection highlight: what a click or Lift would take — the piece the
 * pointer is on (`pointed`, view-local: it moves nothing in the store), else
 * the one under the editor's cursor. Empty hands only: with a piece in hand
 * the ghost and the outline say where it goes.
 */
export function home3dEditorHighlight(editor: Home3dEditorReads, pointed: string | null): string | null {
    if (editor.heldDef()) return null;
    return pointed ?? editor.itemUnderCursor()?.instanceId ?? null;
}

/**
 * What a 3D view outlines (`ObjectOutline`, owner 2026-11-20: "a nice
 * outline hover effect over objects that are interactive"), in the camp and
 * the room alike: editing, the selection highlight's piece
 * (`home3dEditorHighlight`); walking, what the walk-up prompt is about
 * (`WalkPromptTarget`: the piece, the house's door, a sign, a pickup),
 * while the prompt is shown. Null for nothing. `editing` is the view's
 * mode, so a highlight left from the editor never rings a piece on the walk.
 */
export function home3dOutlineTarget(
    editing: boolean,
    highlight: string | null,
    prompt: Pick<WalkPromptFrame, 'target'> | null | undefined,
): WalkPromptTarget | null {
    if (editing) return highlight ? { kind: 'piece', instanceId: highlight } : null;
    return prompt?.target ?? null;
}

/**
 * What the name chip names: the piece under the editor's cursor, with empty
 * hands — the one the outline snapped to and the docked editor's "On:" line
 * names — and its top; null with a piece in hand, no room, or an id the
 * registry does not know.
 */
export function home3dEditorNamedPiece(editor: Home3dEditorReads): Home3dNamedPiece | null {
    const room = editor.room();
    const item = !room || editor.heldDef() ? undefined : editor.itemUnderCursor();
    const def = item ? getFurnitureDef(item.furnitureId) : undefined;
    const piece = room && item && def ? home3dPiece(room, item) : null;
    return piece && def ? { nameKey: def.nameKey, top: home3dPieceTop(piece) } : null;
}

/**
 * A room's pieces by name for an editor canvas's accessible name, a repeated
 * one counted once: "Table (2), Lamp", or the "none" word. `t` is the view's
 * translate. Both 3D editor views name what stands this way, so the room and
 * the yard over the camp read alike.
 */
export function home3dPieceList(room: Pick<RoomLayout, 'placed'>, t: (key: string, params?: Record<string, string | number>) => string): string {
    const names = new Map<string, number>();
    for (const item of room.placed) {
        const def = getFurnitureDef(item.furnitureId);
        if (!def) continue;
        const name = t(def.nameKey);
        names.set(name, (names.get(name) ?? 0) + 1);
    }
    const pieces = [...names].map(([item, count]) => (count > 1 ? t('story.home.view3d.several', { item, count }) : item));
    return pieces.length ? pieces.join(', ') : t('story.home.view3d.none');
}
