import Phaser from 'phaser';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { LayoutVerdict } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { ROOM_CELL_PX } from '../restaurant-map';
import type { EditorAction, EditorEcho, LayoutDraft } from './layout-editor';
import { draftKinds, footprint } from './layout-editor';

export * from './layout-editor';

/**
 * The PLANNING layer (doc 45 §15.2, R11): the layout editor's half that
 * lives in the scene — the cursor over the real room, the draft drawn over
 * it, the cells `validateLayout` blames, and taps on the room.
 *
 * It reads the draft from the planning seam every frame and draws nothing
 * when nobody is editing, so outside the host's Layout tab it costs a signal
 * read. The palette, the legend and the live region are the panel's
 * (`overlays/restaurant/planning/`); a tap here and a key there both end in
 * the same `dispatch(action)`, so neither route can do what the other can't.
 *
 * The draft is drawn as the whole room re-dressed, not as a diff: while
 * editing the room dims and every piece in the DRAFT is drawn as a block with
 * its initial, so what the host sees is exactly what *Done* would commit.
 * Colour is never the only signal — every block carries a letter, and the
 * cursor's verdict is words in the panel (WCAG 1.4.1).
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
const DIM = { colour: 0x120c08, alpha: 0.45 };
const CURSOR_OK = 0xffd54f;
const CURSOR_BAD = 0xff6b5b;
const ERROR_EDGE = 0xff6b5b;

/** A block per movable kind, and the letter it carries. */
const PIECE_STYLE: Partial<Record<CellKind, { fill: number; glyph: string }>> = {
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
    private readonly room: Phaser.GameObjects.Graphics;
    private readonly cursor: Phaser.GameObjects.Graphics;
    private glyphs: Phaser.GameObjects.Text[] = [];
    private drawnDraft: LayoutDraft | null = null;
    private drawnVerdict: LayoutVerdict | null = null;
    private drawnEcho: EditorEcho | null = null;
    private destroyed = false;
    private readonly onPointer = (pointer: Phaser.Input.Pointer) => this.tap(pointer);

    constructor(
        private readonly context: KitchenLayerContext,
        private readonly seam: PlanningSeam,
    ) {
        this.scene = context.scene;
        this.room = this.scene.add.graphics().setDepth(DEPTH).setVisible(false);
        this.cursor = this.scene.add.graphics().setDepth(DEPTH + 1).setVisible(false);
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
        if (draft.rows !== this.drawnDraft?.rows || verdict !== this.drawnVerdict) this.drawRoom(draft, verdict);
        if (draft !== this.drawnDraft || echo !== this.drawnEcho) this.drawCursor(draft, echo);
        this.drawnDraft = draft;
        this.drawnVerdict = verdict;
        this.drawnEcho = echo;
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointer);
        this.room.destroy();
        this.cursor.destroy();
        for (const glyph of this.glyphs) glyph.destroy();
        this.glyphs = [];
    }

    private hide(): void {
        this.drawnDraft = null;
        this.drawnVerdict = null;
        this.drawnEcho = null;
        this.room.clear().setVisible(false);
        this.cursor.clear().setVisible(false);
        for (const glyph of this.glyphs) glyph.destroy();
        this.glyphs = [];
    }

    private drawRoom(draft: LayoutDraft, verdict: LayoutVerdict | null): void {
        const blueprint = this.context.grid.blueprint;
        const w = blueprint.rows[0].length;
        const h = blueprint.rows.length;
        const kinds = draftKinds(draft, blueprint);
        const g = this.room.clear().setVisible(true);
        g.fillStyle(DIM.colour, DIM.alpha).fillRect(0, 0, w * ROOM_CELL_PX, h * ROOM_CELL_PX);
        for (const glyph of this.glyphs) glyph.destroy();
        this.glyphs = [];
        kinds.forEach((kind, c) => {
            const style = PIECE_STYLE[kind];
            if (!style) return;
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (kind === 'seat') {
                g.fillStyle(style.fill, 1).fillCircle(x + 8, y + 8, 4.5);
                return;
            }
            g.fillStyle(style.fill, 1).fillRect(x + 1, y + 1, ROOM_CELL_PX - 2, ROOM_CELL_PX - 2);
            g.lineStyle(1, 0x2a1a10, 1).strokeRect(x + 1.5, y + 1.5, ROOM_CELL_PX - 3, ROOM_CELL_PX - 3);
            if (style.glyph) {
                this.glyphs.push(
                    this.context
                        .text(x + ROOM_CELL_PX / 2, y + ROOM_CELL_PX / 2, style.glyph, 8, { color: '#fff7e0' })
                        .setOrigin(0.5)
                        .setDepth(DEPTH + 0.5),
                );
            }
        });
        // The cells the machine blames, outlined — the panel says why in words.
        for (const error of verdict?.errors ?? []) {
            if (error.cell === undefined || error.cell < 0) continue;
            const x = (error.cell % w) * ROOM_CELL_PX;
            const y = Math.floor(error.cell / w) * ROOM_CELL_PX;
            g.lineStyle(2, ERROR_EDGE, 1).strokeRect(x + 1, y + 1, ROOM_CELL_PX - 2, ROOM_CELL_PX - 2);
        }
    }

    private drawCursor(draft: LayoutDraft, echo: EditorEcho | null): void {
        const blueprint = this.context.grid.blueprint;
        const w = blueprint.rows[0].length;
        const g = this.cursor.clear().setVisible(true);
        const colour = echo?.refused && draft === this.drawnDraft ? CURSOR_BAD : CURSOR_OK;
        const cells = draft.held ? footprint(blueprint, draft.held, draft.cursor) : [draft.cursor];
        cells.forEach((c, i) => {
            if (c < 0) return;
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (draft.held) {
                const style = PIECE_STYLE[i === 0 ? draft.held.kind : 'seat'];
                if (style) g.fillStyle(style.fill, 0.6).fillRect(x + 2, y + 2, ROOM_CELL_PX - 4, ROOM_CELL_PX - 4);
            }
            g.lineStyle(i === 0 ? 2 : 1, colour, 1).strokeRect(x, y, ROOM_CELL_PX, ROOM_CELL_PX);
        });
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
