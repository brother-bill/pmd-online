import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { MOVE_BOX_SIZE, type MoveBoxSize } from '../../config/list-rows.config';
import { moveDetails, moveRankDetail } from '../../lib/pokemon-data';
import { MoveDetailsComponent } from '../move-details/move-details.component';
import type { MoveRowPp } from '../move-row/move-row-label';
import { TypeChipComponent } from '../type-chip/type-chip.component';
import { moveBoxValues, type MoveBoxValues } from './move-box-values';

/** The full panel's ids, one per box. */
let nextDetailsId = 0;

/**
 * The box's height in lines of the info line's type, per size (the panel's
 * `.menu-info.move-box` rule in `pmd-menu-panel.scss` reads it as
 * `--move-box-lines`, which `move-box.component.spec.ts` holds to this).
 *
 * The compact box is five, one more than the four-line info line it
 * replaces: a line for the type chip
 * and category, one for the four values, and three for the rank line and
 * the effect, which the info line ran together into four. The full panel
 * (owner question Q3's alternative) needs the taller slot the Q3 preview
 * measured. Every move gets its size's one height: the cursor swaps what
 * is in the box, never its size.
 */
export const MOVE_BOX_LINES: Readonly<Record<MoveBoxSize, number>> = { compact: 5, full: 12 };

/**
 * The move under the cursor, in detail (doc 85 §3, mockup
 * `01-dungeon-moves.svg`), display only. The compact box, in order:
 *
 * 1. the type chip and the category word (`story.moveDetails.category.*`),
 *    after the move's name in a `compare` box;
 * 2. Power, Range, PP and Accuracy as four labeled values, the labels
 *    `story.moveDetails.label.*` and the range the move card's own short
 *    word (`moveRangeShortKey`, "Line 10 tiles"), so no raw range id such as
 *    `front-1` ever reaches the screen;
 * 3. the move's rank line (doc 87 §7, `moveRankDetail`), when the list
 *    shows ranks;
 * 4. the effect, registry English, `lang="en"`;
 * 5. the host's page hint, when it has one (a partner's On / Off rule).
 *
 * The rank line and the effect share whole lines of what the other lines
 * leave (`textLines`), the rank first, so a long effect never pushes the
 * rank out and the box never clips a line in half.
 *
 * `size` is owner question Q3 (`MOVE_BOX_SIZE` in `list-rows.config.ts`):
 * `'full'` draws the whole `app-move-details` panel, with the rank line and
 * the hint under it, in its taller slot.
 *
 * ## The host pattern
 *
 * It takes the info line's place under a move list (`class="menu-info
 * move-box"`, so the panel's inset, rule and colors are the info line's and
 * its fixed height is `.move-box`'s) and follows the list's cursor exactly as
 * the info line did, never hover alone. The host gives it an `id` and points
 * the list's cursor row at it with `aria-describedby` (a `lib-game-menu`
 * through `activeDescribedBy`).
 *
 * ## Boxes to compare
 *
 * `compare` is the box drawn on its own, several to a screen (the
 * move-replace dialog's five): it starts with the move's name, takes the
 * height it needs, wraps every line and shows the effect whole. Each part is
 * a column of the boxes' list, which carries `[appMoveColumns]`
 * (`MoveColumnsDirective`): the type chips are one width with their word
 * centered, every category, label and range starts at the same place in every
 * box, and the numbers end at the same place. The four values stand beside
 * the name where the box is wide enough and under it where it is not, in
 * every box alike.
 *
 * ## Under an item's description
 *
 * A TM's text says what its move does (owner 2026-12-29), through this box
 * and never a sentence of its own. `whole` is the box in a pane that scrolls
 * or grows (the item shelf, a dialog's footer): the height it needs, every
 * line wrapped and the effect whole. Inside the item box, whose height is
 * fixed, the host says how many lines are its share (`share`): the chip, the
 * category and the four values then fill two lines together, so a long range
 * or "Never misses" takes the room a short type leaves and nothing is cut.
 */
@Component({
    selector: 'app-move-box',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MoveDetailsComponent, TypeChipComponent],
    host: {
        '[attr.data-move]': 'details().name',
        '[attr.data-size]': 'size()',
        '[class.compare]': 'compare()',
        '[class.whole]': 'whole()',
        '[class.shared]': 'share() !== null',
        '[style.--move-box-lines]': 'lines()',
    },
    template: `
        @let m = details();
        @if (size() === 'full') {
        <app-move-details class="details" [id]="detailsId" [move]="move()" />
        } @else {
        <!-- Real spaces between the parts (&ngsp;, which the compiler
             keeps), so the words read apart on screen and in the list
             row's description: "Power 40", never "Power40". -->
        <span class="line head"
            >@if (compare()) {<span class="name pmd-col" lang="en">{{ m.name }}</span>&ngsp;}<app-type-chip lang="en" [class.pmd-col]="compare()" [type]="m.type" />&ngsp;<span class="category" [class.pmd-col]="compare()">{{ values().category }}</span></span
        >
        <span class="line stats"
            ><span class="stat" data-stat="power"
                ><span class="label">{{ t('story.moveDetails.label.power') }}</span>&ngsp;<span class="value" [class.pmd-col]="compare()" [class.end]="compare()">{{
                    values().power
                }}</span></span
            >&ngsp;<span class="stat range" data-stat="range"
                ><span class="label">{{ t('story.moveDetails.label.range') }}</span>&ngsp;<span class="value" [class.pmd-col]="compare()">{{
                    values().range
                }}</span></span
            >&ngsp;<span class="stat" data-stat="pp"
                ><span class="label">{{ t('story.moveDetails.label.pp') }}</span>&ngsp;<span class="value" [class.pmd-col]="compare()" [class.end]="compare()">{{
                    values().pp
                }}</span></span
            >&ngsp;<span class="stat" data-stat="accuracy"
                ><span class="label">{{ t('story.moveDetails.label.accuracy') }}</span>&ngsp;<span class="value" [class.pmd-col]="compare()">{{
                    values().accuracy
                }}</span></span
            ></span
        >
        }
        @if (textLines() > 0) {
        <span class="text" [style.--move-box-text-lines]="textLines()"
            >@if (rankLine()) {<span class="rank">{{ rankLine() }}</span><br />}@if (size() === 'compact' && m.description) {<span
                class="desc"
                lang="en"
                >{{ m.description }}</span
            >}</span
        >
        }
        @if (hint()) {
        <span class="line hint">{{ hint() }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                overflow: hidden;
                min-width: 0;
            }

            .line {
                display: block;
                flex: none;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: var(--move-box-white-space, nowrap);
            }

            .name {
                margin-right: 0.35em;
                font-size: 1.2em;
                color: white;
            }

            .category {
                margin-left: 0.15em;
                color: white;
            }

            /* The four values on one line, the range word the one that gives
               way (an ellipsis) when a long word meets a large text size. A
               host whose box scrolls (the dungeon menu's sheet) wraps them,
               and shows the text and the hint whole, through the three
               --move-box-* properties here. */
            .stats {
                display: flex;
                flex-wrap: var(--move-box-stats-wrap, nowrap);
                gap: 0 0.8em;
            }

            .stat {
                flex: none;
                white-space: nowrap;
            }

            .stat.range {
                flex: 0 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .label {
                color: var(--pmd-gold);
            }

            .value {
                color: white;
            }

            /* The rank line, then the effect: whole lines of what the other
               lines leave (textLines), with an ellipsis on the last. */
            .text {
                display: -webkit-box;
                flex: none;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--move-box-clamp, var(--move-box-text-lines, 1));
                line-clamp: var(--move-box-clamp, var(--move-box-text-lines, 1));
                max-height: var(--move-box-text-max, calc(var(--move-box-text-lines, 1) * 1lh));
                overflow: hidden;
            }

            .rank {
                color: var(--pmd-gold-bright);
            }

            .hint {
                color: var(--pmd-ok);
            }

            .details {
                flex: none;
            }

            :host(.whole),
            :host(.compare) {
                --move-box-white-space: normal;
                --move-box-stats-wrap: wrap;
                --move-box-clamp: none;
                --move-box-text-max: none;
            }

            /* Two lines for the chip, the category and the values together:
               each is one unbroken piece, and the text starts a line. The
               short PP goes before the range, which is what makes them fit
               (tm-item-box.fit.spec.ts). */
            :host(.shared) {
                flex-flow: row wrap;
                align-content: flex-start;
                align-items: baseline;
                column-gap: 0.5em;
            }

            :host(.shared) .head,
            :host(.shared) .stats {
                display: contents;
            }

            :host(.shared) .category {
                margin-left: 0;
                white-space: nowrap;
            }

            :host(.shared) [data-stat='range'],
            :host(.shared) [data-stat='accuracy'] {
                order: 1;
            }

            :host(.shared) .text {
                order: 2;
                width: 100%;
            }

            :host(.compare) {
                flex-flow: row wrap;
                align-items: baseline;
                column-gap: 0.8em;
            }

            :host(.compare) .head {
                display: flex;
                flex: none;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0.2em 0.6em;
                max-width: 100%;
                font-size: 1.1em;
            }

            /* One size for the three, so they share a baseline and a middle:
               at three sizes the chip and the category hung below the name. */
            :host(.compare) .name,
            :host(.compare) .category,
            :host(.compare) app-type-chip {
                margin: 0;
                font-size: 1em;
            }

            :host(.compare) .name {
                --pmd-col-widest: var(--move-col-name, none);
            }

            :host(.compare) app-type-chip {
                display: inline-grid;
                justify-items: center;
                --pmd-col-widest: var(--move-col-type, none);
            }

            :host(.compare) .category {
                --pmd-col-widest: var(--move-col-category, none);
            }

            :host(.compare) .stats {
                flex: 0 1 auto;
                align-items: baseline;
            }

            :host(.compare) .stat {
                display: flex;
                align-items: baseline;
                gap: 0.3em;
                overflow: visible;
            }

            :host(.compare) [data-stat='power'] .value {
                --pmd-col-widest: var(--move-col-power-word, none);
            }

            :host(.compare) [data-stat='accuracy'] .value {
                --pmd-col-widest: var(--move-col-accuracy, none);
            }

            :host(.compare) [data-stat='range'] .value {
                --pmd-col-widest: var(--move-col-range, none);
            }

            :host(.compare) [data-stat='pp'] .value {
                --pmd-col-widest: var(--move-col-pp, none);
            }

            :host(.compare) .text {
                width: 100%;
            }
        `,
    ],
})
export class MoveBoxComponent {
    /** The move, by registry name. */
    readonly move = input.required<string>();
    /** The slot's PP left and max; null where the list has none (the hub's Moves page), which shows the move's own max. */
    readonly pp = input<MoveRowPp | null>(null);
    /**
     * The team's rank points on this move (doc 87), or undefined where the
     * list shows no rank (a story guest's moves, the restore picker): no rank
     * line then.
     */
    readonly rankPoints = input<number | undefined>(undefined);
    /** The host page's own line, translated, or '' for none. */
    readonly hint = input('');
    /** One of several boxes to weigh against each other: see "Boxes to compare". */
    readonly compare = input(false);
    /** The height it needs, nothing cut: see "Under an item's description". */
    readonly whole = input(false);
    /** The lines a host's own fixed box gives it, or null for its size's own (`MOVE_BOX_LINES`). */
    readonly share = input<number | null>(null);
    /** Owner question Q3: the compact box, or the full details panel. */
    readonly size = input<MoveBoxSize>(MOVE_BOX_SIZE);
    private readonly trans = inject(TranslationService);

    protected readonly details = computed(() => moveDetails(this.move()));
    protected readonly lines = computed(() => this.share() ?? MOVE_BOX_LINES[this.size()]);
    /** The inner details panel's own id (it requires one); nothing points at it, the box is what a list names. */
    protected readonly detailsId = `move-box-details-${nextDetailsId++}`;
    /** The words and figures of the first two lines, in the player's language. */
    protected values(): MoveBoxValues {
        return moveBoxValues(this.move(), this.pp(), (key, params) => this.t(key, params));
    }

    /** The rank line (doc 87 §7), or '' where the list shows no rank. */
    protected readonly rankLine = computed(() =>
        moveRankDetail(this.move(), this.rankPoints(), (key, params) => this.t(key, params)),
    );

    /** The rank line's and the effect's share: whatever lines the other lines leave. */
    protected readonly textLines = computed(() => {
        if (this.size() === 'full') return this.rankLine() ? 2 : 0;
        const used = 2 + (this.hint() ? 1 : 0);
        return Math.max(1, this.lines() - used);
    });

    /** The game's one translator, as every menu around the box reads it. */
    protected t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}
