import { booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { MOVE_RANK_MAX, MOVE_RANK_POINTS_CAP, moveRankAria, type MoveRankProgress } from '../../lib/pokemon-data';

/**
 * A move's rank in its row (doc 87 §7, the owner's requirement of
 * 2026-12-12): a short chip, `R3`, and a thin exp bar filled from this
 * rank's threshold toward the next. At rank 5 the bar is full and reads
 * "Max". ONE component for every move list: the dungeon ground menu's Moves
 * and teammate Moves pages, the town menu's Moves page and the Team box's
 * move list, and doc 85's `app-move-row` (BM-1) hosts this same one when it
 * lands. The dungeon's own quick paths to a move, the bottom bar's move
 * cards and the quick-move wheel, host it too, `compact` (player request
 * 2026-12-18, owner 2026-12-19).
 *
 * The numbers come from `moveRankProgress` / `moveRankProgressFor`
 * (`shared/lib/pokemon-data/move-rank-progress.ts`), and the host hands the
 * progress in: a move that does not rank gets no meter at all, and its
 * detail says "Doesn't rank" in words.
 *
 * ## What a screen reader hears
 *
 * The chip, the bar and "Max" are drawn for the eye only (`aria-hidden`).
 * The words, "Rank 3 of 5, 32 of 50 points", go one of two ways, so they are
 * heard once:
 *
 * - **In a row that is itself the focused control** (a menu option, a
 *   button), the default: the words are a visually hidden span inside the
 *   meter, so they join the row's name when the row takes its name from
 *   its content. A row with its own `aria-label` (the ground menu's) puts
 *   the same words in that label (`moveRankAria`), which overrides content.
 * - **`meter`**: where the row is NOT the focused control (the Team box's
 *   list items), the meter is a `role="meter"` named by `label`, with the
 *   points as its value and the same words as its `aria-valuetext`.
 *
 * ## Compact
 *
 * `compact` is the same chip and bar for a surface read in a glance, under
 * time pressure, beside a move's other facts (the move cards, the wheel's
 * spokes): a shorter bar, no "Max" word (rank 5 is still the chip's `R5`
 * over a full bar, and the words still say "Max"), and no auto margin, so
 * it sits where its host puts it, centered in a wheel spoke's column too.
 *
 * ## Look
 *
 * Every length is in em off the row's own font size, so the meter follows
 * the row in design space (the menus, `--ui-font-scale`) and in a zoomed
 * dialog pane (the Team box) alike, and fits a 44px row on a portrait phone
 * (`ui-scale-probe`). The track is the panel's own navy inside a
 * `--pmd-info` edge, the fill `--pmd-gold`: each 3:1 or more against the
 * row and its cursor wash (WCAG 1.4.11; `move-rank-meter.component.spec.ts`
 * holds the arithmetic). No focus or hover style: the row has those.
 */
/** What gives a blank meter its size: a rank with nothing earned. */
const UNRANKED: MoveRankProgress = { rank: 1, points: 0, floor: 0, next: 1, fill: 0 };

@Component({
    selector: 'app-move-rank-meter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.blank]': 'blank()',
        class: 'move-rank-meter',
        '[class.max]': 'isMax()',
        '[class.compact]': 'compact()',
        '[attr.data-rank]': 'progress()?.rank ?? null',
    },
    template: `
        <!-- The meter role sits on this span, beside the hidden words'
             span, so the host stays a plain layout box. -->
        <span
            class="body"
            [attr.role]="meter() ? 'meter' : null"
            [attr.aria-label]="meter() ? label() || null : null"
            [attr.aria-valuemin]="meter() ? valueMin() : null"
            [attr.aria-valuemax]="meter() ? valueMax() : null"
            [attr.aria-valuenow]="meter() ? shown().points : null"
            [attr.aria-valuetext]="meter() ? ariaText() : null">
            <span class="chip pmd-col" aria-hidden="true">{{ t('story.moveRank.chip', { rank: shown().rank }) }}</span>
            <span class="track" aria-hidden="true"><span class="fill" [style.width.%]="fillPercent()"></span></span>
            @if (!compact()) {
            <!-- Empty below rank 5, and still as wide as the word in a list
                 with a move that has it (appMoveColumns). -->
            <span class="max-col pmd-col" aria-hidden="true">@if (isMax()) {<span class="max-word">{{ t('story.moveRank.max') }}</span>}</span>
            }
        </span>
        @if (!meter() && !blank()) {
        <span class="sr-only">, {{ ariaText() }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                flex: none;
                /* Beside the row's name, before its right-hand fact: in a
                   space-between row the auto margin takes the free space. */
                margin-left: auto;
                font-size: 0.8em;
                line-height: 1;
                white-space: nowrap;
            }

            .body {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
            }

            .chip {
                color: var(--pmd-gold);
                --pmd-col-widest: var(--move-col-rank, none);
            }

            .max-col {
                --pmd-col-widest: var(--move-col-rank-max, none);
            }

            /* Nothing to show, and the column's room kept. */
            :host(.blank) {
                visibility: hidden;
            }

            /* The bar: a navy well with a light edge, the gold fill inside.
               At least 3px tall whatever the scale, so it never thins to a
               hairline. */
            .track {
                position: relative;
                display: inline-block;
                box-sizing: border-box;
                /* A host short of room (app-move-row, whose three columns
                   share the row) may shorten the bar; it stays a bar. */
                width: var(--move-rank-track-width, 3.2em);
                height: max(3px, 0.45em);
                border: max(1px, 0.08em) solid var(--pmd-info);
                border-radius: 0.25em;
                background: var(--pmd-panel-bg);
                overflow: hidden;
            }

            .fill {
                position: absolute;
                inset: 0 auto 0 0;
                background: var(--pmd-gold);
            }

            .max-word {
                color: var(--pmd-gold);
            }

            /* Compact: the move cards and the wheel's spokes. */
            :host(.compact) {
                margin-left: 0;
                gap: 0.25em;
            }

            :host(.compact) .body {
                gap: 0.25em;
            }

            :host(.compact) .track {
                width: 2.2em;
            }
        `,
    ],
})
export class MoveRankMeterComponent {
    private readonly trans = inject(TranslationService);
    /**
     * The move's rank and points (`moveRankProgress`). Null for a move that
     * does not rank in a list where others do: the meter's room, with nothing
     * in it, so the row's columns stay in line.
     */
    readonly progress = input.required<MoveRankProgress | null>();
    protected readonly blank = computed(() => this.progress() === null);
    protected readonly shown = computed(() => this.progress() ?? UNRANKED);
    /** A `role="meter"` of its own, for a row that is not the focused control. */
    readonly meter = input(false);
    /** The move cards' and the wheel's size: a shorter bar and no "Max" word (the words still say it). */
    readonly compact = input(false, { transform: booleanAttribute });
    /** The meter's name in `meter` mode ("Thunderbolt rank", `story.moveRank.meter_label`). */
    readonly label = input('');

    protected readonly isMax = computed(() => this.shown().rank === MOVE_RANK_MAX);
    protected readonly fillPercent = computed(() => Math.round(this.shown().fill * 1000) / 10);
    private readonly aria = computed(() => moveRankAria(this.shown()));

    /** The words for the bar ("Rank 2 of 5, 32 of 50 points"), read at render like the move lists' own text. */
    protected ariaText(): string {
        const { key, params } = this.aria();
        return this.t(key, params);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }
    /** The meter spans this rank's points; at rank 5 it is the whole way, full. */
    protected readonly valueMin = computed(() => (this.isMax() ? 0 : this.shown().floor));
    protected readonly valueMax = computed(() => this.shown().next ?? MOVE_RANK_POINTS_CAP);
}
