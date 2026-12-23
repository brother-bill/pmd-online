import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { itemNameFromEnglish } from '../../../../../shared/lib/items/item-name';
import type { MinigameArt, MinigameCell, MinigameView } from '../../../../../shared/lib/minigames/minigame-def';

/** Stable key for an art hint — the lookup into the resolved-URL map. */
export function artKey(art: MinigameArt): string {
    return art.kind === 'item' ? `item:${art.texture}` : `${art.kind}:${art.dexNo}`;
}

/** One drawn square: where it is on screen, and which `cells` entry it shows. */
export interface BoardGridCell {
    /** Row-major DRAWN position: focus, tab order and arrow keys run on it. */
    index: number;
    /** Drawn column, for the checkerboard parity (see `boardRows`). */
    column: number;
    /** Index into `view.cells`: what activation emits, so a def never sees a drawn position. */
    square: number;
    data: MinigameCell;
}

/**
 * The view's cells laid out as drawn, top row first. A `flipped` view is
 * turned half a turn: drawn position `i` shows `cells[n - 1 - i]`, which
 * reverses ranks AND files together (the board seen from the other chair,
 * never a mirror image). On an even-sided board that also keeps every
 * square's shade, since (rows - 1 - r) + (cols - 1 - c) has the parity of
 * r + c.
 */
export function boardRows(view: MinigameView): { index: number; cells: BoardGridCell[] }[] {
    const last = view.rows * view.cols - 1;
    const rows: { index: number; cells: BoardGridCell[] }[] = [];
    for (let row = 0; row < view.rows; row++) {
        const cells: BoardGridCell[] = [];
        for (let column = 0; column < view.cols; column++) {
            // `index` is row-major (focus); `column` is carried alongside it
            // because the checkerboard parity needs the COLUMN, and
            // (row + rowMajorIndex) reduces to column-only stripes on any odd
            // column count.
            const index = row * view.cols + column;
            const square = view.flipped ? last - index : index;
            cells.push({ index, column, square, data: view.cells[square] });
        }
        rows.push({ index: row, cells });
    }
    return rows;
}

/**
 * The one board renderer for every Play Yard game (design doc 26 §5).
 *
 * It knows nothing about chess, connect-four or memory — it renders a
 * `MinigameView` and emits the index of the cell the player activated. That
 * is what makes "add a seventh game" a data change.
 *
 * Accessibility is the design here, not a pass afterwards:
 * - A real ARIA `grid` / `row` / `gridcell` tree with cells as `<button>`s,
 *   so position is announced without being spelled out in every label.
 * - **Roving tabindex with two-dimensional arrow keys.** One cell is in the
 *   tab order; arrows move focus, Home/End and PageUp/PageDown jump to the
 *   edges, Enter/Space activate. `DialogService` forwards the gamepad d-pad
 *   in as real key events, so pad and keyboard are one code path.
 * - **Unplayable cells stay focusable** (`aria-disabled`, not `disabled`).
 *   Reading the board is not the same as playing it, and a chess board where
 *   only your own legal moves could be focused would be unreadable to
 *   exactly the players who most need to read it.
 * - **Legal moves are marked in text and shape, never colour alone** — the
 *   hint dot has a border and the accessible name says "legal move".
 * - Cells are ≥44×44 CSS px **as rendered** (WCAG 2.2 target size) and take
 *   a plain tap. Inside a dialog pane that is `44px x --ui-dialog-zoom-inv`
 *   authored, because the pane's `zoom` multiplies what reaches the screen —
 *   see `--cell-min` in the styles below.
 *
 * It also SIZES itself: the board squares up to whatever width and height
 * the dialog gives it (`container-type: size` + `100cqw`/`100cqh`), down to
 * that floor and no further. A board that ignored the space was the whole of
 * the "can't see the chess board without scrolling" report — it rendered at
 * its natural 366px in a dialog of any size, because `width: max-content`
 * over `minmax(44px, 1fr)` tracks can only ever be the minimum.
 */
@Component({
    selector: 'app-board-grid',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    // Both board dimensions live on the HOST, not on the grid div: the
    // host's own floor (min-width/min-height below) needs them too, and a
    // custom property set there inherits down to the grid anyway. `--rows`
    // is new — the grid never needed the row count in CSS while it was a
    // stack of content-sized rows.
    host: {
        '[style.--cols]': 'view().cols',
        '[style.--rows]': 'view().rows',
    },
    template: `
        <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- a grid composite: keydown is delegated from its focused cells -->
        <div
            #grid
            class="grid"
            role="grid"
            [attr.aria-label]="gridLabel()"
            [attr.aria-disabled]="interactive() ? null : 'true'"
            (keydown)="onKeydown($event)">
            @for (row of rows(); track row.index) {
                <div class="row" role="row">
                    @for (cell of row.cells; track cell.index) {
                        <button
                            type="button"
                            class="cell"
                            role="gridcell"
                            [class.is-hint]="cell.data.hint"
                            [class.is-selected]="cell.data.selected"
                            [class.is-dark]="(row.index + cell.column) % 2 === 1"
                            [class.is-playable]="interactive() && cell.data.selectable"
                            [attr.tabindex]="cell.index === focused() ? 0 : -1"
                            [attr.aria-label]="label(cell.data)"
                            [attr.aria-selected]="cell.data.selected ? 'true' : null"
                            [attr.aria-disabled]="
                                interactive() && cell.data.selectable ? null : 'true'
                            "
                            (focus)="focused.set(cell.index)"
                            (click)="activate(cell.index, cell.square, cell.data)">
                            @if (artFor(cell.data); as art) {
                                <img class="art" [src]="art" alt="" aria-hidden="true" />
                            }
                            @if (cell.data.shape) {
                                <span class="shape" aria-hidden="true">{{ cell.data.shape }}</span>
                            }
                            @if (cell.data.hint) {
                                <span class="hint-dot" aria-hidden="true"></span>
                            }
                        </button>
                    }
                </div>
            }
        </div>
    `,
    styles: [
        `
            /* The board takes the space it is GIVEN and squares itself to
               it. Three pieces, and all three are needed — a board that
               grows into a bigger dialog without the floor below would
               eventually be unhittable, and a floor without the growth is
               what shipped (a 366px board in a dialog of any size).

               1. container-type: size makes this element a query
                  container, so 100cqw/100cqh inside it mean "the width
                  and height the dialog handed this board". Reading its own
                  content would be circular, which is exactly what size
                  containment rules out — and the consequence to keep in
                  mind is that the host contributes NOTHING to its own
                  height, so the min-height below is what it measures when
                  no flex line stretches it.
               2. flex: 1 1 auto claims the leftover when the board sits
                  in a flex line (the frame body is a flex column, and
                  table-dialog's board row is a flex row); inert elsewhere.
               3. The floor is a size, not a min() — the host may not
                  shrink under a whole board of minimum cells, so when the
                  space really is too small the board overflows and the
                  frame body pans/scrolls to it (today's behaviour, and the
                  right one: cells never shrink under target size). */
            :host {
                display: grid;
                place-content: center;
                container-type: size;
                flex: 1 1 auto;
                --gap: 2px;
                /* WCAG 2.2 target size (2.5.8, and 2.5.5 AAA's 44), written
                   so it survives the pane zoom.

                   A dialog pane carries zoom: var(--ui-magnification)
                   (shared/config/ui-scale.config.ts), so a length authored
                   in here is multiplied before it reaches the screen: a
                   plain 44px cell RENDERS at 132 CSS px on a desktop at
                   magnification 3, and at 57 on a phone at the 1.3
                   legibility floor. That is the same mistake a plain 92vh
                   makes inside a pane, and it takes the same correction —
                   x --ui-dialog-zoom-inv — so that what lands on the
                   screen is 44 CSS px at EVERY magnification rather than at
                   magnification 1 only.

                   It is not a relaxation of the target: 44 rendered px is
                   still AAA, and the uncorrected value was not a stricter
                   reading of the rule but an accident of authoring inside a
                   zoomed box. It is also what makes the board fit at all —
                   the frame's own cap is 92dvh, which at magnification 3 is
                   331 authored px, and an 8x8 board of 44 authored px cells
                   is 366. Under the uncorrected floor a full-screen chess
                   board is arithmetically impossible on every 16:9 display
                   (the cap works out to the same ~331px at 720p and at 4K),
                   and every cell would sit ON the floor, which is to say
                   nothing below would ever do anything.

                   Fallback 1, not 0.3333: outside a pane there is no zoom
                   to undo, and the conservative answer there is the literal
                   44px. */
                --cell-min: calc(44px * var(--ui-dialog-zoom-inv, 1));
                min-width: calc(
                    var(--cols, 8) * var(--cell-min) + (var(--cols, 8) - 1) * var(--gap)
                );
                min-height: calc(
                    var(--rows, 8) * var(--cell-min) + (var(--rows, 8) - 1) * var(--gap)
                );
            }

            .grid {
                /* The largest SQUARE cell that fits both axes, never under
                   the floor. min() of the two axes is what keeps the board
                   square (and the cells square with it) without an
                   aspect-ratio that would have to know about the gaps. */
                --cell: max(
                    var(--cell-min),
                    min(
                        calc((100cqw - (var(--cols, 8) - 1) * var(--gap)) / var(--cols, 8)),
                        calc((100cqh - (var(--rows, 8) - 1) * var(--gap)) / var(--rows, 8))
                    )
                );
                display: flex;
                flex-direction: column;
                gap: var(--gap);
                /* Sized by its tracks now, so max-content is exact; the
                   host's min-width above is what keeps it reachable when
                   the floor wins (it can never be wider than its host). */
                width: max-content;
            }

            .row {
                display: grid;
                grid-template-columns: repeat(var(--cols, 8), var(--cell));
                gap: var(--gap);
            }

            .cell {
                /* Square, and never under the target-size floor — the same
                   one --cell is clamped to, so there is a single number
                   deciding it rather than two that can disagree. */
                width: var(--cell);
                height: var(--cell);
                min-width: var(--cell-min);
                min-height: var(--cell-min);
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                /* --lib-game-ring-clearance (styles.scss): the inset focus ring
                   lands 3-5px inside the border edge, which is exactly where
                   a 32px .art sat in an unpadded 44px cell. It stays an
                   absolute length while the cell around it resizes, because
                   the RING is absolute — it is the same 2px gold outline at
                   every board size, so the room it needs cannot be a
                   fraction of the square. The art scales inside it instead
                   (.art below fills this padding box), which is why that
                   rule is a percentage and this one is not. */
                padding: var(--lib-game-ring-clearance);
                border: 1px solid rgba(255, 255, 255, 0.28);
                border-radius: 3px;
                background: rgba(255, 255, 255, 0.06);
                color: inherit;
                font: inherit;
                cursor: default;
                image-rendering: pixelated;
            }

            .cell.is-dark {
                background: rgba(0, 0, 0, 0.3);
            }

            .cell.is-playable {
                cursor: pointer;
            }

            /* Focus must be visible against BOTH square shades — and is, from
               the one rule in styles.scss: both shades are translucent over
               the dark panel (white 0.06 / black 0.3), so --pmd-gold clears
               3:1 on either. This component's copy is gone so the canonical
               rule is not fighting it for specificity; it was already inset,
               which is now the rule everywhere. */

            .cell.is-selected {
                box-shadow: inset 0 0 0 3px var(--pmd-gold, #e0b83c);
            }

            /* The hint is a SHAPE with a light border; colour is decoration.
               Every length is a ratio of the cell (the constants are the
               old px over 44) so the mark keeps its proportions on a board
               that grew into a full-screen dialog or shrank to the floor. */
            .hint-dot {
                position: absolute;
                right: calc(var(--cell) * 0.07);
                bottom: calc(var(--cell) * 0.07);
                width: calc(var(--cell) * 0.2);
                height: calc(var(--cell) * 0.2);
                border-radius: 50%;
                border: max(1px, calc(var(--cell) * 0.045)) solid rgba(255, 255, 255, 0.92);
                background: var(--pmd-gold-bright, #ffd54f);
            }

            /* Fills the padding box, which IS the ring clearance above — so
               the piece is as big as the cell allows at every board size
               (30px in the 44px cell this used to hard-code 32px for) and
               never under the focus ring, whatever the board is scaled to. */
            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
                pointer-events: none;
            }

            /* Also a ratio of the cell rather than of the font scale: this
               glyph labels a SQUARE, so it tracks the square. (In a pane
               --ui-font-scale is 1 by construction — see
               shared/config/ui-scale.config.ts — so 15px was 15px, and
               0.34 x 44 is the same 15.) */
            .shape {
                position: absolute;
                left: calc(var(--cell) * 0.045);
                top: 0;
                font-size: calc(var(--cell) * 0.34);
                line-height: 1.1;
                text-shadow:
                    0 0 3px #000,
                    0 0 3px #000;
                pointer-events: none;
            }
        `,
    ],
})
export class BoardGridComponent {
    private readonly trans = inject(TranslationService);

    readonly view = input.required<MinigameView>();
    /** False for spectators and while it isn't your turn — board stays readable. */
    readonly interactive = input(true);
    /**
     * Resolved art URLs by `artKey`. Art is asynchronous (portrait manifests)
     * and entirely optional: a missing entry costs decoration, never meaning.
     */
    readonly artUrls = input<Readonly<Record<string, string>>>({});
    /** Index into `view().cells` of the cell the player activated (never a drawn position). */
    readonly cellActivated = output<number>();

    private readonly gridEl = viewChild<ElementRef<HTMLElement>>('grid');
    protected readonly focused = signal(0);

    protected readonly rows = computed(() => boardRows(this.view()));

    protected gridLabel(): string {
        return this.text(this.view().labelKey, this.view().labelParams);
    }

    /**
     * The cell's whole meaning as one string. A legal destination says so in
     * words — a screen-reader user must not have to infer it from the dot.
     */
    protected label(cell: MinigameCell): string {
        const base = this.text(cell.labelKey, this.labelParams(cell));
        const marks: string[] = [];
        if (cell.selected) marks.push(this.text('story.yard.board.selected'));
        if (cell.hint) marks.push(this.text('story.yard.board.legal'));
        return marks.length > 0 ? `${base}, ${marks.join(', ')}` : base;
    }

    /** Gummi Drop's view names its gummi in English (the game state is shared); every other param is shown as it is. */
    private labelParams(cell: MinigameCell): MinigameCell['labelParams'] {
        const gummi = cell.labelParams?.['gummi'];
        if (typeof gummi !== 'string') return cell.labelParams;
        return { ...cell.labelParams, gummi: itemNameFromEnglish(gummi, (key, params) => this.text(key, params)) };
    }

    /** Null for face-down cards — the def omits their art, so none leaks here. */
    protected artFor(cell: MinigameCell): string | null {
        if (!cell.art || cell.faceDown) return null;
        return this.artUrls()[artKey(cell.art)] ?? null;
    }

    protected activate(index: number, square: number, cell: MinigameCell): void {
        this.focused.set(index);
        if (!this.interactive() || !cell.selectable) return;
        this.cellActivated.emit(square);
    }

    /**
     * Two-dimensional keyboard navigation. Movement is CLAMPED, not wrapped:
     * "up" from the top rank landing on the bottom rank is disorienting for a
     * sighted player and actively misleading for one navigating by
     * announcement.
     */
    protected onKeydown(event: KeyboardEvent): void {
        const view = this.view();
        const current = this.focused();
        const row = Math.floor(current / view.cols);
        const column = current % view.cols;
        let nextRow = row;
        let nextColumn = column;

        switch (event.key) {
            case 'ArrowUp':
                nextRow = Math.max(0, row - 1);
                break;
            case 'ArrowDown':
                nextRow = Math.min(view.rows - 1, row + 1);
                break;
            case 'ArrowLeft':
                nextColumn = Math.max(0, column - 1);
                break;
            case 'ArrowRight':
                nextColumn = Math.min(view.cols - 1, column + 1);
                break;
            case 'Home':
                nextColumn = 0;
                break;
            case 'End':
                nextColumn = view.cols - 1;
                break;
            case 'PageUp':
                nextRow = 0;
                break;
            case 'PageDown':
                nextRow = view.rows - 1;
                break;
            default:
                // Enter/Space belong to the focused button — intercepting
                // them here would double-fire the activation.
                return;
        }

        event.preventDefault();
        event.stopPropagation();
        this.focus(nextRow * view.cols + nextColumn);
    }

    private focus(index: number): void {
        this.focused.set(index);
        const cells = this.gridEl()?.nativeElement.querySelectorAll<HTMLElement>('.cell');
        cells?.[index]?.focus();
    }

    private text(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
