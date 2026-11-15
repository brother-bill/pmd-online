import Phaser from 'phaser';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import { CAFE_ATLAS } from '../../../../shared/config/restaurant/cafe-furniture';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { LayoutVerdict } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { ROOM_CELL_PX, roomShape } from '../restaurant-map';
import type { RoomPiece, RoomShape } from '../room/room-art';
import { thresholdRules } from '../room/room-art';
import { drawStationArt } from '../stations/station-art';
import { DRAFT_BAND_ORDER, draftArt, heldArt } from './draft-art';
import type { EditorAction, EditorEcho, HeldPiece, LayoutDraft } from './layout-editor';
import { actionableCells, draftKinds, footprint } from './layout-editor';

export * from './layout-editor';
export * from './draft-art';

/**
 * The PLANNING layer (doc 45 §15.2, R11): the layout editor's half that
 * lives in the scene — the cursor over the real room, the draft drawn over
 * it, the cells a press would act on, the cells `validateLayout` blames, and
 * taps on the room.
 *
 * It reads the draft from the planning seam every frame and draws nothing
 * when nobody is editing, so outside the host's Layout tab it costs a signal
 * read. The palette, the legend and the live region are the panel's
 * (`overlays/restaurant/planning/`); a tap here and a key there both end in
 * the same `dispatch(action)`, so neither route can do what the other can't.
 *
 * The draft is drawn as the whole room re-dressed, not as a diff: while
 * editing, the room as the DRAFT leaves it is drawn over the live one in the
 * café atlas's own pieces (`draftArt`, which is `roomArt`, the list the
 * scene's `drawRoom` mounts), so what the host sees is exactly what *Done*
 * would commit and a piece's shape says what it is. Until the atlas is in,
 * the live room dims and each piece is a block in its colour with its
 * appliance primitive (`station-art.ts`), or its initial where it has none.
 *
 * Over the draft, the cells a press would act on are marked, never by colour
 * alone (WCAG 1.4.1): empty-handed, corner brackets on every piece that can
 * be picked up; holding, a square dot on every cell the held piece can go
 * down on (`actionableCells`, the reducer's own rules). The cursor is a full
 * outline, a blamed cell a red one, and the cursor's verdict is words in the
 * panel.
 */

/** The slice of `RestaurantPlanningService` this layer drives — structural, so a spec can fake it. */
export interface PlanningSeam {
    draft(): LayoutDraft | null;
    verdict(): LayoutVerdict | null;
    echo(): EditorEcho | null;
    dispatch(action: EditorAction): void;
}

/** Above every body and prop in the room, below the world labels. */
const DEPTH = 40;
/** Inside the layer: the draft's bands, its y-sorted props, the marks, the held ghost, the cursor. */
const BAND_STEP = 0.01;
const PROP_BASE = 0.1;
const PROP_ROW_STEP = 0.0001;
const RULES_DEPTH = DEPTH + 0.015;
const MARKS_DEPTH = DEPTH + 0.9;
const GHOST_DEPTH = DEPTH + 0.95;
const CURSOR_DEPTH = DEPTH + 1;
const GHOST_ALPHA = 0.6;

const DIM = { colour: 0x120c08, alpha: 0.45 };
const CURSOR_OK = 0xffd54f;
const CURSOR_BAD = 0xff6b5b;
const ERROR_EDGE = 0xff6b5b;
/** The press-here marks: a light stroke on a dark backing, so they read on the tiles and on the boards. */
const MARK = { light: 0xfff7e0, dark: 0x120c08 } as const;
/** A corner bracket's arm, world px. */
const BRACKET_ARM = 4;
/** The drop dot's half-size, world px (the backing is one px wider each side). */
const DOT_HALF = 1.5;

/**
 * The atlas-less stand-in: a block per movable kind, and the letter it
 * carries where `drawStationArt` has no primitive for it.
 */
const FALLBACK_STYLE: Partial<Record<CellKind, { fill: number; glyph: string }>> = {
    crate: { fill: 0x9a6b3e, glyph: 'C' },
    stove: { fill: 0x3d3f46, glyph: 'S' },
    stoveSlot: { fill: 0x6b5f52, glyph: 's' },
    board: { fill: 0xe0c89a, glyph: 'B' },
    boardSlot: { fill: 0xb8a882, glyph: 'b' },
    counter: { fill: 0xb88a5a, glyph: '' },
    rack: { fill: 0xd7dde2, glyph: 'R' },
    sink: { fill: 0x7fa6c2, glyph: 'K' },
    bin: { fill: 0x55605a, glyph: 'X' },
    press: { fill: 0xe6b64a, glyph: 'J' },
    table: { fill: 0x8d6e4a, glyph: 'T' },
    seat: { fill: 0x7a5536, glyph: '' },
    radio: { fill: 0x8d5a3b, glyph: '♪' },
    hatch: { fill: 0xc9a06a, glyph: 'H' },
    bell: { fill: 0xe8c547, glyph: '!' },
    mop: { fill: 0x6fa0b8, glyph: 'M' },
    partition: { fill: 0x6b5a48, glyph: '#' },
};

export function createPlanningLayer(context: KitchenLayerContext, seam: PlanningSeam): KitchenLayer {
    return new PlanningLayer(context, seam);
}

class PlanningLayer implements KitchenLayer {
    private readonly scene: Phaser.Scene;
    /** The threshold's rules over the draft's floor, or (no atlas) the dim and the blocks. */
    private readonly room: Phaser.GameObjects.Graphics;
    /** The press-here marks and the blamed cells. */
    private readonly marks: Phaser.GameObjects.Graphics;
    private readonly cursor: Phaser.GameObjects.Graphics;
    private pieces: Phaser.GameObjects.Image[] = [];
    private ghost: Phaser.GameObjects.Image[] = [];
    private glyphs: Phaser.GameObjects.Text[] = [];
    private drawnDraft: LayoutDraft | null = null;
    private drawnVerdict: LayoutVerdict | null = null;
    private drawnEcho: EditorEcho | null = null;
    private drawnAtlas = false;
    private destroyed = false;
    private readonly onPointer = (pointer: Phaser.Input.Pointer) => this.tap(pointer);

    constructor(
        private readonly context: KitchenLayerContext,
        private readonly seam: PlanningSeam,
    ) {
        this.scene = context.scene;
        this.room = this.scene.add.graphics().setDepth(RULES_DEPTH).setVisible(false);
        this.marks = this.scene.add.graphics().setDepth(MARKS_DEPTH).setVisible(false);
        this.cursor = this.scene.add.graphics().setDepth(CURSOR_DEPTH).setVisible(false);
        this.scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointer);
    }

    render(state: KitchenState, _prev: KitchenState, _alpha: number): void {
        if (this.destroyed) return;
        const draft = state.phase === 'planning' ? this.seam.draft() : null;
        if (!draft) {
            if (this.drawnDraft) this.hide();
            return;
        }
        const verdict = this.seam.verdict();
        const echo = this.seam.echo();
        const atlas = this.scene.textures.exists(CAFE_ATLAS.key);
        const prev = this.drawnDraft;
        const atlasChanged = atlas !== this.drawnAtlas || !prev;
        if (draft.rows !== prev?.rows || atlasChanged) this.drawRoom(draft, atlas);
        if (draft.rows !== prev?.rows || draft.held !== prev?.held || verdict !== this.drawnVerdict) {
            this.drawMarks(draft, verdict);
        }
        if (draft !== prev || echo !== this.drawnEcho || atlasChanged) this.drawCursor(draft, echo, atlas);
        this.drawnDraft = draft;
        this.drawnVerdict = verdict;
        this.drawnEcho = echo;
        this.drawnAtlas = atlas;
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointer);
        this.clearObjects();
        this.room.destroy();
        this.marks.destroy();
        this.cursor.destroy();
    }

    private hide(): void {
        this.drawnDraft = null;
        this.drawnVerdict = null;
        this.drawnEcho = null;
        this.room.clear().setVisible(false);
        this.marks.clear().setVisible(false);
        this.cursor.clear().setVisible(false);
        this.clearObjects();
    }

    private clearObjects(): void {
        for (const object of [...this.pieces, ...this.ghost, ...this.glyphs]) object.destroy();
        this.pieces = [];
        this.ghost = [];
        this.glyphs = [];
    }

    private shape(kinds: readonly CellKind[]): RoomShape {
        return { ...roomShape(this.context.layout), kinds };
    }

    private drawRoom(draft: LayoutDraft, atlas: boolean): void {
        const kinds = draftKinds(draft, this.context.grid.blueprint);
        for (const object of [...this.pieces, ...this.glyphs]) object.destroy();
        this.pieces = [];
        this.glyphs = [];
        const g = this.room.clear().setVisible(true).setDepth(atlas ? RULES_DEPTH : DEPTH);
        if (!atlas) {
            this.drawFallbackRoom(g, kinds);
            return;
        }
        const shape = this.shape(kinds);
        for (const rule of thresholdRules(shape, kinds)) g.fillStyle(rule.colour, 1).fillRect(rule.x, rule.y, rule.w, rule.h);
        for (const piece of draftArt(shape, kinds)) this.pieces.push(this.addPiece(piece, pieceDepth(piece)));
    }

    /** The café atlas is not in (yet, or ever): dim the live room and block in the draft's pieces. */
    private drawFallbackRoom(g: Phaser.GameObjects.Graphics, kinds: readonly CellKind[]): void {
        const { w, h } = this.context.layout;
        g.fillStyle(DIM.colour, DIM.alpha).fillRect(0, 0, w * ROOM_CELL_PX, h * ROOM_CELL_PX);
        kinds.forEach((kind, c) => {
            const style = FALLBACK_STYLE[kind];
            if (!style) return;
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (kind === 'seat') {
                g.fillStyle(style.fill, 1).fillCircle(x + 8, y + 8, 4.5);
                return;
            }
            g.fillStyle(style.fill, 1).fillRect(x + 1, y + 1, ROOM_CELL_PX - 2, ROOM_CELL_PX - 2);
            g.lineStyle(1, 0x2a1a10, 1).strokeRect(x + 1.5, y + 1.5, ROOM_CELL_PX - 3, ROOM_CELL_PX - 3);
            if (drawStationArt(g, kind, x, y) || !style.glyph) return;
            this.glyphs.push(
                this.context
                    .text(x + ROOM_CELL_PX / 2, y + ROOM_CELL_PX / 2, style.glyph, 8, { color: '#fff7e0' })
                    .setOrigin(0.5)
                    .setDepth(DEPTH + 0.5),
            );
        });
    }

    private addPiece(piece: RoomPiece, depth: number): Phaser.GameObjects.Image {
        return this.scene.add
            .image(piece.x, piece.y, CAFE_ATLAS.key, piece.frame)
            .setOrigin(piece.originX, piece.originY)
            .setDepth(depth);
    }

    /** Where a press would act, and the cells the machine blames (the panel says why in words). */
    private drawMarks(draft: LayoutDraft, verdict: LayoutVerdict | null): void {
        const blueprint = this.context.grid.blueprint;
        const w = blueprint.rows[0].length;
        const g = this.marks.clear().setVisible(true);
        for (const c of actionableCells(draft, blueprint)) {
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (draft.held) drawDropDot(g, x, y);
            else drawCornerBrackets(g, x, y);
        }
        for (const error of verdict?.errors ?? []) {
            if (error.cell === undefined || error.cell < 0) continue;
            const x = (error.cell % w) * ROOM_CELL_PX;
            const y = Math.floor(error.cell / w) * ROOM_CELL_PX;
            g.lineStyle(2, ERROR_EDGE, 1).strokeRect(x + 1, y + 1, ROOM_CELL_PX - 2, ROOM_CELL_PX - 2);
        }
    }

    private drawCursor(draft: LayoutDraft, echo: EditorEcho | null, atlas: boolean): void {
        const blueprint = this.context.grid.blueprint;
        const w = blueprint.rows[0].length;
        const g = this.cursor.clear().setVisible(true);
        for (const image of this.ghost) image.destroy();
        this.ghost = [];
        const colour = echo?.refused && draft === this.drawnDraft ? CURSOR_BAD : CURSOR_OK;
        const held = draft.held;
        if (held && atlas) this.drawGhost(held, draft.cursor);
        const cells = held ? footprint(blueprint, held, draft.cursor) : [draft.cursor];
        cells.forEach((c, i) => {
            if (c < 0) return;
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (held && !atlas) {
                const style = FALLBACK_STYLE[i === 0 ? held.kind : 'seat'];
                if (style) g.fillStyle(style.fill, 0.6).fillRect(x + 2, y + 2, ROOM_CELL_PX - 4, ROOM_CELL_PX - 4);
            }
            g.lineStyle(i === 0 ? 2 : 1, colour, 1).strokeRect(x, y, ROOM_CELL_PX, ROOM_CELL_PX);
        });
    }

    /** The held piece in its own art under the cursor, see-through, as it would stand put down there. */
    private drawGhost(held: HeldPiece, cell: number): void {
        const blueprint = this.context.grid.blueprint;
        for (const piece of heldArt(roomShape(this.context.layout), blueprint, held, cell)) {
            this.ghost.push(this.addPiece(piece, GHOST_DEPTH + (pieceDepth(piece) - DEPTH) * 0.01).setAlpha(GHOST_ALPHA));
        }
    }

    /** A tap on the room while editing: the cursor jumps there and picks up or puts down. */
    private tap(pointer: Phaser.Input.Pointer): void {
        if (this.destroyed || !this.seam.draft()) return;
        const blueprint = this.context.grid.blueprint;
        const w = blueprint.rows[0].length;
        const h = blueprint.rows.length;
        const x = Math.floor(pointer.worldX / ROOM_CELL_PX);
        const y = Math.floor(pointer.worldY / ROOM_CELL_PX);
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        this.seam.dispatch({ kind: 'point', cell: y * w + x, act: true });
    }
}

/** A draft piece's depth inside the layer: its band, or for a prop its feet (the scene's y-sort). */
function pieceDepth(piece: RoomPiece): number {
    if (piece.band !== 'prop') return DEPTH + DRAFT_BAND_ORDER[piece.band] * BAND_STEP;
    const feetY = piece.feetY ?? piece.y;
    // An appliance standing on a counter sorts a hair above the block it stands on.
    return DEPTH + PROP_BASE + feetY * PROP_ROW_STEP + (piece.y < feetY ? PROP_ROW_STEP / 10 : 0);
}

/** Pickable: a bracket in each corner of the cell, light on a dark backing. */
function drawCornerBrackets(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const s = ROOM_CELL_PX;
    const a = BRACKET_ARM;
    const corners: [number, number, number, number][] = [
        [x + 1, y + 1, 1, 1],
        [x + s - 1, y + 1, -1, 1],
        [x + 1, y + s - 1, 1, -1],
        [x + s - 1, y + s - 1, -1, -1],
    ];
    for (const [width, colour] of [
        [3, MARK.dark],
        [1, MARK.light],
    ] as const) {
        g.lineStyle(width, colour, 1);
        for (const [cx, cy, dx, dy] of corners) {
            g.lineBetween(cx, cy, cx + dx * a, cy);
            g.lineBetween(cx, cy, cx, cy + dy * a);
        }
    }
}

/** Droppable: a square dot in the cell's middle, light on a dark backing. */
function drawDropDot(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const cx = x + ROOM_CELL_PX / 2;
    const cy = y + ROOM_CELL_PX / 2;
    g.fillStyle(MARK.dark, 1).fillRect(cx - DOT_HALF - 1, cy - DOT_HALF - 1, DOT_HALF * 2 + 2, DOT_HALF * 2 + 2);
    g.fillStyle(MARK.light, 1).fillRect(cx - DOT_HALF, cy - DOT_HALF, DOT_HALF * 2, DOT_HALF * 2);
}
