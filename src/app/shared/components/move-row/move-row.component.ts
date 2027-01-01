import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MOVE_ROW_TINT } from '../../config/list-rows.config';
import { typeTint } from '../../config/type-colours.config';
import { DHUD_PANEL_BG } from '../../config/ui-colours.config';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { MoveCategoryIconComponent, type MoveCategory } from './move-category-icon.component';
import { MOVE_ROW_POWER_DASH, moveRowPower, type MoveRowPp } from './move-row-label';

/**
 * One move as a list row (doc 85 §3), display only. Left to right: a 4px
 * edge in the type's accent (`typeTint().accent`, the move card's own edge),
 * the type badge, the name (registry English, `lang="en"`), a state word
 * when there is one, the host's trailing marks, then three right-aligned
 * columns: the category glyph, the power (a dash for Status) and PP as
 * `now/max`, drawn as empty at 0.
 *
 * ## The host pattern
 *
 * The row goes INSIDE the list's own row: a `lib-game-menu`'s
 * `<ng-template [libGameMenuRow]>`, a `libGameBtn` (with `appMovePreview`
 * on the Team box), or a dialog's button. That control keeps its focus, its
 * handlers and its name; the row only owns how it looks, and never holds an
 * interactive element of its own (§2). The control's `aria-label` is
 * `moveRowAriaLabel` (`move-row-label.ts`), which says in words what the
 * badge, the glyph and the edge draw.
 *
 * Inputs are plain values, so every host can feed it: `moveRowFacts(name, user)`
 * gives the type, category and power; PP is `{ now, max }`, or null where
 * the host has none; the state word ("No PP", "Sealed", "Taunted", "Off")
 * comes translated from the host, with `stateAlert` for one that says the
 * move cannot be used as it stands. Whatever else a host draws after the
 * name (a rank meter, the ground menu's "Hits allies" tag) is projected
 * content. A link bracket stays OUTSIDE the row, where its list draws it.
 *
 * ## Columns
 *
 * The list's element carries `[appMoveColumns]` with every move of the list
 * (`MoveColumnsDirective`), and each part of the row is then as wide as the
 * widest of its kind in the whole list: the names, state words, powers and
 * PP of all rows start, and the numbers end, at the same place. What a host
 * projects into the marks keeps the same promise itself: a row without the
 * mark still holds its room (`MoveRankMeterComponent` with no rank).
 *
 * ## Look
 *
 * Every length is in `em` off the row's font, so it fits design space (the
 * dungeon menu, `--ui-font-scale`) and a zoomed dialog pane alike. A host
 * whose rows have a line box shorter than the badge sets
 * `--move-row-overhang` (a negative length); the badge and the glyph are
 * centered on the text and overhang into the row's own padding by it, so the
 * row is no taller than a row without them. Whole-row tint
 * is `MOVE_ROW_TINT` (owner question Q4, off). No focus or hover style:
 * the host control has those.
 */
@Component({
    selector: 'app-move-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TypeIconComponent, MoveCategoryIconComponent],
    host: {
        class: 'move-row',
        '[attr.data-move]': 'name()',
        '[attr.data-type]': 'type()',
        '[style.background]': 'body()',
    },
    template: `
        <span class="edge" aria-hidden="true" [style.background]="edge()"></span>
        <app-type-icon class="badge" [type]="type()" />
        <span class="name-col pmd-col"><span class="name" lang="en">{{ name() }}</span></span>
        <!-- Always there: a row with no state word keeps its list's column. -->
        <span class="state-col pmd-col">@if (state()) {<span class="state" [class.alert]="stateAlert()">{{ state() }}</span>}</span>
        <span class="marks"><ng-content /></span>
        <span class="cols">
            <span class="col cat" aria-hidden="true"><app-move-category-icon [category]="category()" /></span>
            <span class="col power pmd-col end" [class.none]="shownPower() === null">{{ powerText() }}</span>
            <span class="col pp pmd-col end" [class.empty]="ppEmpty()">{{ ppText() }}</span>
        </span>
    `,
    styles: [
        `
            :host {
                display: flex;
                align-items: center;
                gap: 0.2em;
                flex: 1 1 auto;
                min-width: 0;
                /* A host in a narrow sheet lets a row that does not fit take
                   a second line (--move-row-wrap: wrap) instead of cutting
                   the name down to nothing. */
                flex-wrap: var(--move-row-wrap, nowrap);
                row-gap: 0.4em;
                /* The badge and the edge are as tall as the row's own text
                   box allows, with the row's padding to spare, so neither
                   touches the next row's. */
                --type-icon-size: 0.8em;
                --type-icon-pixel-size: 0.8em;
                --move-category-icon-size: 0.7em;
                /* A rank meter in the marks keeps its chip and a shorter
                   bar, which leaves the name its room beside three columns. */
                --move-rank-track-width: 1.6em;
            }

            .edge,
            .badge,
            .marks,
            .cols {
                margin-block: var(--move-row-overhang, 0);
            }

            .edge {
                flex: none;
                align-self: center;
                width: 4px;
                height: 0.8em;
                border-radius: 2px;
            }

            /* The one part that gives way when a row is tight (a long name
               beside a rank meter): it ends in an ellipsis, and the full
               name is in the row's accessible name. The columns and the
               host's marks keep their width. */
            .name-col {
                flex: 0 1 auto;
                --pmd-col-widest: var(--move-col-name, none);
            }

            .name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                /* A list that is not paged by its rows' height may let a name
                   wider than its narrow row take a second line. */
                white-space: var(--move-row-name-space, nowrap);
            }

            .state-col {
                flex: none;
                max-width: 100%;
                font-size: 0.86em;
                white-space: var(--move-row-name-space, nowrap);
                --pmd-col-widest: var(--move-col-state, none);
            }

            /* A word, never color alone (WCAG 1.4.1): the red is the
               second signal, the shared out-of-PP token every move list
               reads (4.5:1 on the menu rows, menu-panel.layout.spec). */
            .state.alert {
                color: var(--dhud-pp-out);
            }

            .marks {
                display: inline-flex;
                align-items: center;
                gap: 0.2em;
                flex: 1 0 auto;
            }

            /* The three columns stay together, at the row's end, on the
               second line of a row that wraps too. */
            .cols {
                display: inline-flex;
                align-items: center;
                gap: 0.2em;
                flex: none;
                margin-inline-start: auto;
            }

            .col {
                flex: none;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            /* Each column as wide as its list's widest value (appMoveColumns),
               and never narrower than this, so a short list reads as a table
               too. */
            .cat {
                display: inline-flex;
                justify-content: center;
                width: 0.8em;
            }

            .power {
                min-width: 1.5em;
                --pmd-col-widest: var(--move-col-power, none);
            }

            .pp {
                min-width: 2.4em;
                font-size: 0.86em;
                --pmd-col-widest: var(--move-col-pp, none);
                opacity: 0.7;
            }

            .pp.empty {
                color: var(--dhud-pp-out);
                opacity: 1;
            }
        `,
    ],
})
export class MoveRowComponent {
    /** The move's name, registry English. */
    readonly name = input.required<string>();
    /** Its type, registry English ("Fire"). */
    readonly type = input.required<string>();
    readonly category = input.required<MoveCategory>();
    /** Its base power; the row prints a dash for Status or no power. */
    readonly power = input.required<number>();
    /** PP now and max, or null where the host shows none. */
    readonly pp = input<MoveRowPp | null>(null);
    /** The state word, already translated, or '' for none. */
    readonly state = input('');
    /** The state says the move cannot be used as it stands (No PP, Sealed, a lock, Off). */
    readonly stateAlert = input(false);

    /** The type's accent, the move card's left edge (held to 3:1 by type-colours.config.spec). */
    protected readonly edge = computed(() => typeTint(this.type(), DHUD_PANEL_BG).accent);
    /** The card's body tint behind the whole row, only if the owner says yes to Q4. */
    protected readonly body = computed(() => (MOVE_ROW_TINT ? typeTint(this.type(), DHUD_PANEL_BG).body : null));
    protected readonly shownPower = computed(() => moveRowPower(this.category(), this.power()));
    protected readonly powerText = computed(() => String(this.shownPower() ?? MOVE_ROW_POWER_DASH));
    protected readonly ppText = computed(() => {
        const pp = this.pp();
        return pp ? `${pp.now}/${pp.max}` : '';
    });
    protected readonly ppEmpty = computed(() => {
        const pp = this.pp();
        return !!pp && pp.now <= 0;
    });
}
