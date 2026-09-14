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
import type { MinigameArt, MinigameCell, MinigameView } from '../../../lib/minigames/minigame-def';

/** Stable key for an art hint — the lookup into the resolved-URL map. */
export function artKey(art: MinigameArt): string {
    return art.kind === 'item' ? `item:${art.texture}` : `${art.kind}:${art.dexNo}`;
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
 * - Cells are ≥44×44 CSS px (WCAG 2.2 target size) and take a plain tap.
 */
@Component({
    selector: 'app-board-grid',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            #grid
            class="grid"
            role="grid"
            [attr.aria-label]="gridLabel()"
            [attr.aria-disabled]="interactive() ? null : 'true'"
            [style.--cols]="view().cols"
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
                            (click)="activate(cell.index, cell.data)">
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
            :host {
                display: block;
            }

            .grid {
                display: flex;
                flex-direction: column;
                gap: 2px;
                width: max-content;
                max-width: 100%;
                margin: 0 auto;
            }

            .row {
                display: grid;
                grid-template-columns: repeat(var(--cols, 8), minmax(44px, 1fr));
                gap: 2px;
            }

            .cell {
                /* WCAG 2.2 target size — also the smallest a thumb can hit. */
                min-width: 44px;
                min-height: 44px;
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                /* --pmd-ring-clearance (styles.scss): the inset focus ring
                   lands 3-5px inside the border edge, which is exactly where
                   a 32px .art sat in an unpadded 44px cell. */
                padding: 6px;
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

            /* The hint is a SHAPE with a light border; colour is decoration. */
            .hint-dot {
                position: absolute;
                right: 3px;
                bottom: 3px;
                width: 9px;
                height: 9px;
                border-radius: 50%;
                border: 2px solid rgba(255, 255, 255, 0.92);
                background: var(--pmd-gold-bright, #ffd54f);
            }

            .art {
                width: 32px;
                height: 32px;
                object-fit: contain;
                pointer-events: none;
            }

            .shape {
                position: absolute;
                left: 2px;
                top: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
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
    /** Row-major index of the cell the player activated. */
    readonly cellActivated = output<number>();

    private readonly gridEl = viewChild<ElementRef<HTMLElement>>('grid');
    protected readonly focused = signal(0);

    protected readonly rows = computed(() => {
        const view = this.view();
        const rows: {
            index: number;
            cells: { index: number; column: number; data: MinigameCell }[];
        }[] = [];
        for (let row = 0; row < view.rows; row++) {
            rows.push({
                index: row,
                cells: view.cells
                    .slice(row * view.cols, (row + 1) * view.cols)
                    // `index` is row-major (focus, activation); `column` is
                    // carried alongside it because the checkerboard parity
                    // needs the COLUMN — (row + rowMajorIndex) reduces to
                    // column-only stripes on any odd column count.
                    .map((data, column) => ({
                        index: row * view.cols + column,
                        column,
                        data,
                    })),
            });
        }
        return rows;
    });

    protected gridLabel(): string {
        return this.text(this.view().labelKey, this.view().labelParams);
    }

    /**
     * The cell's whole meaning as one string. A legal destination says so in
     * words — a screen-reader user must not have to infer it from the dot.
     */
    protected label(cell: MinigameCell): string {
        const base = this.text(cell.labelKey, cell.labelParams);
        const marks: string[] = [];
        if (cell.selected) marks.push(this.text('story.yard.board.selected'));
        if (cell.hint) marks.push(this.text('story.yard.board.legal'));
        return marks.length > 0 ? `${base}, ${marks.join(', ')}` : base;
    }

    /** Null for face-down cards — the def omits their art, so none leaks here. */
    protected artFor(cell: MinigameCell): string | null {
        if (!cell.art || cell.faceDown) return null;
        return this.artUrls()[artKey(cell.art)] ?? null;
    }

    protected activate(index: number, cell: MinigameCell): void {
        this.focused.set(index);
        if (!this.interactive() || !cell.selectable) return;
        this.cellActivated.emit(index);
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
