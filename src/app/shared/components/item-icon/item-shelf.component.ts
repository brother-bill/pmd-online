import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';
import { PmdScrollShellComponent } from '../scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { AutoScrollOverflowDirective } from '../../directives/auto-scroll-overflow.directive';
import { PmdPointerMediaService } from '../hover-detail/pmd-pointer-media.service';
import { describeExclusiveEffectOnly } from '../../config/exclusive-items/exclusive-effect-text';
import { getItemDef } from '../../config/item-registry';
import { bagTmFacts } from '../bag-row/bag-row-label';
import { MoveBoxComponent } from '../move-box/move-box.component';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { exclusiveWhoLine } from '../../lib/items/exclusive-item-who';
import { EXCLUSIVE_BAG_KEYS } from '../../lib/items/exclusive-team-helps';
import { mintId } from '../../lib/util/mint-id';

/** The words of the detail pane: the cursor's pile, as the shelf shows it. */
export interface ItemShelfDetail {
    /** The pane's name for a screen reader ("What to do with Oran Berry"). */
    readonly label: string;
    /** The item's name, the pane's heading. */
    readonly title: string;
    /** The facts under the name: the price or count, and any reason. */
    readonly sub: string;
    /** What the item does. Said here and nowhere else in the dialog. */
    readonly description: string;
    /** `'en'` for a registry description (`describeItem`), which is English on every page (WCAG 3.1.2). */
    readonly descriptionLang?: 'en';
    /**
     * The registry item the pane describes, when it is one. For an
     * exclusive item the pane says that it works from the bag and what it
     * does, in place of `description`, and who can use it, one line
     * (`exclusiveWhoLine`, owner 2026-12-22). For a TM it says what the
     * move does under `description` (`app-move-box`, owner 2026-12-29).
     * Absent changes nothing.
     */
    readonly itemId?: string | null;
    /**
     * Which row the pane is showing, where two rows can be of one item or
     * share a name (two listings, two Pikachu). The pane's buttons are the
     * same buttons for every row, so a press held on one must be able to
     * tell that the row under it has changed (`HOLD_SUBJECT_ATTR`). Absent:
     * the item, or the pane's name, tells rows apart.
     */
    readonly rowKey?: string | number;
    /** A sentence in the page's own language that ends the description (a TM's pane, after its move and `note`). Absent draws nothing. */
    readonly descriptionEnd?: string;
    /**
     * What KIND of thing it is ("Emote", "Furniture", "Cosmetic"), drawn
     * above the name: a shelf that mixes kinds (the Wares counter) says
     * which one the cursor is on. Absent draws nothing.
     */
    readonly kind?: string;
    /** The description is only for a screen reader: a sighted player sees it in the preview. */
    readonly quiet?: boolean;
    /**
     * One more line under the description, for a fact about the player
     * rather than the item (a TM: which of your Pokémon can learn it).
     * Absent draws nothing.
     */
    readonly note?: string;
}

/**
 * ONE layout for a shelf of item tiles and its detail pane: the Kecleon
 * counters (and Sudowoodo's Wares) and Kangaskhan Storage's two item tabs.
 *
 * The shop's layout first (owner playtest 2026-11-13: "we should keep the
 * details in the Buy panel"), then storage's (owner playtest 2026-11-20:
 * "Kangaskhan storage should look like the Kecleon shop"). Sharing the TILE
 * (`PmdItemTileComponent`, PR 1595) was not enough: on a 2560x1440 screen the
 * shop showed three columns of tiles with this pane beside them, while
 * storage stretched one tile across the whole dialog, put the description in
 * a footer line and opened a separate menu for its moves (operator,
 * 2026-11-21). So the layout is shared too, and the two cannot drift again:
 *
 * - the shelf (the consumer's `appPmdIconGrid` + `appPmdItemTileFit` grid and
 *   its rail, projected as the default content) takes what the pane leaves,
 *   so both lists measure the same box and `itemTileFit` gives them the same
 *   columns and the same tile width;
 * - the pane beside it (UNDER it on a tall, narrow screen,
 *   `PmdPointerMediaService.portraitDetail`) shows the CURSOR's pile: a large
 *   icon (`[pmdShelfArt]`), the kind and the name, the facts, an optional
 *   larger preview in the icon's place (`[pmdShelfPreview]`, the Wares
 *   counter's emote stage and its wardrobe piece on your Pokémon),
 *   the description, and the consumer's buttons (`[pmdShelfActions]`) with
 *   the key hint on its own line after them, never in their row (it comes
 *   and goes with the device, and must not move a button as it does);
 * - on a short screen (a phone held sideways, `shortScreen`) the pane drops
 *   its thumbnail and puts the buttons beside the name.
 *
 * ```html
 * <app-pmd-item-shelf [detail]="detail()" [shortcutAction]="primaryLabel()" (back)="returnToShelf()">
 *   <ul ngGrid … [appPmdIconGrid]="rows()" [appPmdItemTileFit]="rows().length">…</ul>
 *   <app-pmd-cursor-rail [list]="grid" />
 *   <app-item-icon pmdShelfArt class="art" [itemId]="…" />
 *   <ng-container ngProjectAs="[pmdShelfActions]">
 *     <button type="button" libGameBtn variant="secondary" class="action" …>Buy</button>
 *   </ng-container>
 * </app-pmd-item-shelf>
 * ```
 *
 * Projected nodes are styled by the consumer (emulated encapsulation does not
 * reach them), so the art's `.art` fill and the buttons' `.action` size stay
 * in the consumer's styles. The slot elements must be at the top of the
 * component's content, never inside an `@if`: a node inside a control-flow
 * block cannot reach a named slot. Put the condition inside the slot element.
 *
 * The pane's one prose region (doc 29 §8) is a long description on a short
 * screen: it scrolls inside the pane, through a scroll shell, as the marked
 * auto-overflow region the pad and the keyboard reach.
 *
 * Escape (and the pad's B) inside the pane emits `back` rather than closing
 * the dialog: the consumer puts focus back on the cursor's cell, so every
 * consumer binds it. Escape is stopped at the pane; a pad press has no target
 * to stop, so B is an input claim held while the player is in the pane
 * (`onFocusIn`).
 *
 * The press that moves focus between the shelf and the pane does nothing
 * where it lands: A, Enter and Space have to be let go and pressed again
 * (owner 2026-12-29). It is the shelf's own rule, so no consumer arms it.
 * A press held on one of the pane's buttons goes on for copies of the same
 * row and stops when the pane shows another (`HOLD_SUBJECT_ATTR`).
 */
@Component({
    selector: 'app-pmd-item-shelf',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MoveBoxComponent, PmdScrollShellComponent, PmdDialogScrollDirective, AutoScrollOverflowDirective],
    host: {
        class: 'pmd-item-shelf',
        '[class.stacked]': 'stacked()',
        '[class.under]': 'under()',
        '(document:focusin)': 'onFocusIn($event)',
    },
    template: `
        <div class="shelf">
            <ng-content />
        </div>

        @if (detail(); as row) {
        <!-- Not a live region: the focused cell's label already says the
             name and the facts, and the pane is read by moving into it. -->
        <app-pmd-scroll-shell
            class="panel"
            thin
            [class.compact]="compact()"
            [class.pictured]="under() && preview()"
            [attr.data-pmd-hold-subject]="row.rowKey ?? row.itemId ?? row.label"
            (keydown)="onPanelKeydown($event)">
            <!-- Named by reference: appPmdDialogScroll owns this host's role
                 and label (a region only while it overflows) and reads its
                 name from here. -->
            <div
                class="panel-body"
                [attr.aria-labelledby]="panelLabelId"
                appAutoScrollOverflow
                autoScrollAxis="y"
                appPmdDialogScroll>
                <span class="sr-only" [id]="panelLabelId">{{ row.label }}</span>
                <div class="panel-head">
                    <!-- A larger preview below is the picture: no thumb then. -->
                    @if (!preview()) {
                    <span class="thumb large" aria-hidden="true">
                        <ng-content select="[pmdShelfArt]" />
                    </span>
                    }
                    <div class="panel-lines">
                        @if (row.kind) {
                        <p class="panel-kind">{{ row.kind }}</p>
                        }
                        <h3 class="panel-title">{{ row.title }}</h3>
                        <p class="panel-sub">{{ row.sub }}</p>
                    </div>
                </div>
                @if (preview()) {
                <div class="panel-preview"><ng-content select="[pmdShelfPreview]" /></div>
                }
                @if (exclusiveEffect(); as effect) {
                <!-- The line under it says whom it helps, so the text here is
                     where it works and what it does: said twice, the pane
                     scrolled its buttons away at 1280x720. -->
                <p class="panel-desc">{{ worksFromBag() }} · <span lang="en">{{ effect }}</span></p>
                <p class="panel-who">{{ whoCanUse(row.itemId!) }}</p>
                } @else if (row.description) {
                <p class="panel-desc" [class.sr-only]="row.quiet">@if (row.descriptionLang) {<span [attr.lang]="row.descriptionLang">{{ row.description }}</span>} @else {{{ row.description }}}@if (row.descriptionEnd && !taughtMove()) { {{ row.descriptionEnd }}}</p>
                }
                @if (taughtMove(); as move) {
                <app-move-box class="panel-move" size="compact" [move]="move" [whole]="true" />
                }
                @if (row.note) {
                <p class="panel-note">{{ row.note }}</p>
                }
                @if (row.descriptionEnd && taughtMove()) {
                <!-- Under a TM, last: what THIS disc does and who can learn
                     it come before the line about discs in general. -->
                <p class="panel-desc panel-end">{{ row.descriptionEnd }}</p>
                }
                <div class="panel-foot">
                <div class="panel-actions">
                    <ng-content select="[pmdShelfActions]" />
                </div>
                <!-- The key hint: its own line after the buttons, never in
                     their row. It follows the device, and the device turns
                     to touch on the pointerdown of the very tap that is
                     pressing a button, so a hint sharing the buttons' row
                     moved them under the finger (Buy jumped 178 px at
                     844x390, the deploy runner's "landed elsewhere",
                     2026-12-01). The line keeps its height with no hint,
                     on a shelf that has a shortcut at all. -->
                @if (shortcutAction() !== null) {
                @let text = hint();
                <p class="panel-hint-line" [class.empty]="!text" aria-hidden="true">
                    @if (text) {
                    <span class="panel-hint">{{ text }}</span>
                    }
                </p>
                }
                </div>
            </div>
        </app-pmd-scroll-shell>
        }
    `,
    styles: [
        `
            /* The shelf and the pane, side by side. */
            :host {
                display: flex;
                flex-direction: row;
                gap: var(--ui-space-4);
                flex: 1;
                min-width: 0;
                min-height: 0;
            }

            /* Tall and narrow: the pane goes under the shelf, a thumb's
               reach from it, rather than squeezing it to one column. */
            :host(.stacked) {
                flex-direction: column;
            }

            /* The grid's box: whatever the pane leaves. The grid inside
               takes it all (PmdIconGridDirective host-binds flex: 1 1 0),
               so the window is measured against this, never the cells. */
            .shelf {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-width: 0;
                min-height: 0;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }

            /* A fixed share of the row beside the shelf, so moving the
               cursor changes its words and never its width (a pane sized to
               each description would re-measure the grid on every arrow
               press, doc 29 §6.1). It scrolls when a long description
               outgrows a short screen, through its scroll shell's bar. A
               consumer with a longer row of buttons states its own width
               (--pmd-shelf-panel-w). */
            .panel {
                /* The frame hands its padding to a scroll shell as bleed so
                   a body's bar sits on its border; this shell is inside the
                   dialog's body, and bleeding would push its border off it. */
                --pmd-scroll-shell-bleed: 0px;
                flex: 0 0 var(--pmd-shelf-panel-w, clamp(180px, 36%, 280px));
                min-height: 0;
                box-sizing: border-box;
                padding: var(--ui-space-4) calc(10px * var(--ui-chrome, 1));
                background: rgba(12, 18, 38, 0.98);
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: calc(6px * var(--ui-chrome, 1));
            }

            /* The scroll region (its overflow is appAutoScrollOverflow's). */
            .panel-body {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-4);
                height: 100%;
                min-height: 0;
            }

            /* Under the shelf: its own height, with a floor that holds the
               usual description, so most cursor moves do not resize the
               shelf above it; a cap keeps the shelf a shelf. A consumer
               with more to press states its own (--pmd-shelf-panel-max). */
            :host(.stacked) .panel {
                flex: 0 0 auto;
                min-height: 128px;
                max-height: var(--pmd-shelf-panel-max, 50%);
            }

            /* In a panel the shelf is what is short of room. */
            :host(.stacked.under) .panel {
                max-height: 40%;
            }

            /* Short: name and buttons on one row, the description under
               them, and no thumbnail (the cursor's tile already shows the
               icon). A row that WRAPS rather than a two-column grid: a
               grid's auto column of buttons wider than the pane took the
               whole row and drew the name a letter a line, its buttons off
               the screen's edge (storage at 844x390, a quantity picker and
               two moves in a 240 px pane, ticket 5245). The name keeps 8em
               of the row; buttons that do not fit beside it go under it,
               and wrap there. Visual order by order: the buttons stay
               beside the name, the description under both. */
            .panel.compact .panel-body {
                display: flex;
                flex-direction: row;
                flex-wrap: wrap;
                align-content: flex-start;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-4);
            }

            .panel.compact .panel-head {
                flex: 1 1 8em;
                min-width: 0;
                order: 0;
            }

            .panel.compact .panel-actions {
                flex: 0 1 auto;
                min-width: 0;
                order: 1;
            }

            .panel.compact .panel-desc,
            .panel.compact .panel-who,
            .panel.compact .panel-move,
            .panel.compact .panel-note {
                flex: 1 0 100%;
                order: 3;
            }

            /* The hint's line, last of all: nothing comes after it in the
               wrapped rows, which pack to the top, so with no hint it can
               go without moving a button. */
            .panel.compact .panel-hint-line {
                flex: 1 0 100%;
                order: 4;
            }

            .panel.compact .panel-hint-line.empty {
                display: none;
            }

            /* In a panel, with a large picture: the picture on the left and
               all there is to read and press on its right, so nothing of it
               has to be scrolled to (owner 2026-12-26). */
            :host(.stacked.under) .panel.pictured {
                min-height: 0;
                /* What it needs, once there is a row of wares and its pager. */
                max-height: calc(100% - 74px);
                padding: var(--ui-space-3);
            }

            .panel.pictured .panel-body {
                display: grid;
                grid-template-columns: minmax(0, 52%) minmax(0, 1fr);
                grid-template-rows: auto auto auto 1fr;
                align-items: start;
                gap: var(--ui-space-1) var(--ui-space-4);
            }

            .panel.pictured .panel-body > * {
                grid-column: 2;
            }

            .panel.pictured .panel-body > .panel-preview {
                grid-column: 1;
                grid-row: 1 / span 4;
                align-self: stretch;
            }

            .panel.pictured .panel-foot {
                display: flex;
                grid-row: 4;
                align-self: end;
            }

            /* A narrow panel (its line is dragged): a column beside the
               picture is too thin to read in, so only the name and the
               buttons stay there, and the words go under both. */
            :host(.stacked.under) {
                container-type: inline-size;
            }

            @container (max-width: 400px) {
                :host(.stacked.under) .panel.pictured .panel-body {
                    grid-template-rows: auto 1fr;
                }

                :host(.stacked.under) .panel.pictured .panel-body > * {
                    grid-column: 1 / -1;
                    grid-row: auto;
                }

                :host(.stacked.under) .panel.pictured .panel-body > .panel-preview {
                    grid-column: 1;
                    grid-row: 1 / span 2;
                }

                :host(.stacked.under) .panel.pictured .panel-body > .panel-head {
                    grid-column: 2;
                    grid-row: 1;
                }

                :host(.stacked.under) .panel.pictured .panel-body > .panel-foot {
                    display: flex;
                    flex-flow: row wrap;
                    align-items: center;
                    grid-column: 2;
                    grid-row: 2;
                    align-self: start;
                    margin: 0;
                    padding: 0;
                }

                /* What the piece is matters more than which key also buys it. */
                :host(.stacked.under) .panel.pictured .panel-hint-line {
                    display: none;
                }
            }

            /* A phone held sideways: the pane is a column beside the shelf,
               and the picture has what the words and the button leave. */
            :host(.under:not(.stacked)) .panel.pictured {
                padding: var(--ui-space-2);
            }

            :host(.under:not(.stacked)) .panel.pictured .panel-body {
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-rows: minmax(48px, 1fr) auto auto;
            }

            :host(.under:not(.stacked)) .panel.pictured .panel-body > * {
                grid-column: 1 / -1;
                grid-row: auto;
            }

            :host(.under:not(.stacked)) .panel.pictured .panel-body > .panel-head {
                grid-column: 1;
                grid-row: 2;
            }

            :host(.under:not(.stacked)) .panel.pictured .panel-body > .panel-foot {
                grid-column: 2;
                grid-row: 2;
            }

            :host(.under:not(.stacked)) .panel.pictured .panel-body > .panel-preview {
                grid-row: 1;
                min-height: 0;
                height: 100%;
            }

            /* The full width of a compact pane, under its name row. */
            .panel.compact .panel-preview {
                flex: 1 0 100%;
                order: 2;
            }

            .panel.compact .thumb {
                display: none;
            }

            .panel-head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
            }

            .thumb.large {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                flex: 0 0 auto;
                width: calc(40px * var(--ui-font-scale, 1));
                height: calc(40px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1;
                image-rendering: pixelated;
            }

            .panel-lines {
                min-width: 0;
            }

            /* The preview, when the consumer asks for one (preview). */
            .panel-preview {
                display: flex;
                flex: 0 0 auto;
            }

            .panel-preview:empty {
                display: none;
            }

            /* The kind, a small label over the name: words, so a shelf
               of mixed kinds never relies on the icon alone to say which. */
            .panel-kind {
                margin: 0 0 var(--ui-space-1);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                letter-spacing: 0.04em;
                text-transform: uppercase;
                color: var(--pmd-gold);
            }

            .panel-title {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.1;
                overflow-wrap: anywhere;
            }

            .panel-sub {
                margin: var(--ui-space-1) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .panel-desc {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.85;
            }

            /* Who can use an exclusive item. */
            .panel-who {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-info);
            }

            /* What a TM's move does. */
            .panel-move {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            /* A fact about the player, not the item: the good-news color,
               which the words carry on their own as well. */
            .panel-note {
                margin: var(--ui-space-2) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-ok);
            }

            /* The buttons, always in sight at the pane's foot: what is over
               them scrolls under (owner 2026-12-22: Buy had to be scrolled
               to when the picture was tall). */
            .panel-foot {
                position: sticky;
                bottom: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
                margin-top: auto;
                padding-top: var(--ui-space-2);
                background: rgb(12, 18, 38);
            }

            /* The compact pane places the two rows itself. */
            .panel.compact .panel-foot {
                display: contents;
            }

            .panel-actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3);
            }

            /* The largest text on a phone held upright, for a consumer with
               several buttons that asks for it (class="words-last"): they
               come straight after the name and the facts, as on a short
               screen, and the description under them. Pinned to the foot
               they covered the name of an item with a long description. */
            :host(.words-last.stacked) {
                container-type: inline-size;
            }

            @container (max-width: 240px) {
                :host(.words-last.stacked) .panel-foot {
                    position: static;
                    margin-top: 0;
                    padding-top: 0;
                }

                :host(.words-last.stacked) :is(.panel-desc, .panel-who, .panel-move, .panel-note) {
                    order: 1;
                }

                :host(.words-last.stacked) .thumb {
                    display: none;
                }
            }

            /* Under the buttons, one line high whether or not there is a
               hint in it: the buttons sit at the pane's foot (above), so a
               line that came and went with the device would move them. */
            .panel-hint-line {
                margin: 0;
                min-height: 1.2em;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class PmdItemShelfComponent {
    private readonly media = inject(PmdPointerMediaService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslateService);
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    /** Gives B back to the dialog; null while the player is not in the pane. */
    private releaseBack: (() => void) | null = null;
    /** Which half of the layout focus is in; null while it is in neither. */
    private focusedPart: 'shelf' | 'pane' | null = null;

    /** The cursor's pile, or null for an empty shelf (no pane at all). */
    readonly detail = input<ItemShelfDetail | null>(null);
    /**
     * What the F / Y shortcut on a focused cell does to the cursor's pile
     * ("Buy", "Deposit ×1"), for the hint after the buttons. Empty when the
     * move is refused: there is no shortcut to name then. Null (unbound) for
     * a shelf with no shortcut at all, which draws no hint line.
     */
    readonly shortcutAction = input<string | null>(null);
    /**
     * Whether the cursor's pile has a larger preview to show
     * (`[pmdShelfPreview]`, the Wares counter's emote stage). Off, the pane
     * draws no preview box at all, so a shelf that never previews (the
     * Trade Post, the bag) keeps exactly the markup it had.
     */
    readonly preview = input(false);
    /** The shelf is in a narrow panel: the pane goes under it, as on a tall screen. */
    readonly under = input(false);
    /** Escape or B inside the pane: put focus back on the cursor's cell. */
    readonly back = output<void>();

    /** What the cursor's exclusive item does, or null for anything else. */
    protected readonly exclusiveEffect = computed(() => {
        const facts = getItemDef(this.detail()?.itemId ?? '')?.exclusive;
        return facts ? describeExclusiveEffectOnly(facts) : null;
    });

    /** The move the cursor's TM teaches, or null for anything else. */
    protected readonly taughtMove = computed(() => bagTmFacts(this.detail()?.itemId ?? '')?.move ?? null);

    /** A phone held sideways, or a panel: the pane's compact row. */
    protected readonly compact = computed(() => this.media.shortScreen() || this.under());
    /** Tall and narrow: the pane goes under the shelf. */
    protected readonly stacked = computed(() => this.media.portraitDetail() || (this.under() && !this.media.shortScreen()));

    /** The pane's name, for its scroll region to read by reference. */
    protected readonly panelLabelId = `item-shelf-panel-${mintId()}`;

    /**
     * "F on the shelf: Buy", in the current device's words; nothing on
     * touch, which has no shortcut to name. Without it nothing would say
     * the shortcut exists. A method, not a computed: the words follow the
     * active language pack, which no signal reports.
     */
    protected hint(): string {
        const action = this.shortcutAction();
        if (!action) return '';
        const key = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY);
        return key ? (this.trans.instant('story.shop.grid.shortcut', { key, action }) as string) : '';
    }

    /** A method, as `hint` is: the words follow the active language pack. */
    protected worksFromBag(): string {
        return this.trans.instant(EXCLUSIVE_BAG_KEYS.marker) as string;
    }

    protected whoCanUse(itemId: string): string {
        return exclusiveWhoLine(itemId, (key, params) => this.trans.instant(key, params) as string, this.language());
    }

    constructor() {
        // An emptied shelf draws no pane, so there is nothing to step back from.
        effect(() => {
            if (!this.detail()) this.dropBackClaim();
        });
        inject(DestroyRef).onDestroy(() => this.dropBackClaim());
    }

    /**
     * Focus in the pane takes B for one step back (`DialogService.claimInput`);
     * focus anywhere else in the dialog gives it back. Focus that leaves the
     * dialog changes nothing: a pressed button that went with its item drops
     * focus on the page, and the touch deck's own B can take it, and in both
     * cases B still means "back to the item".
     *
     * The claim is on the whole dialog, not the pane, so the d-pad, the tab
     * strip and the page buttons reach everything they did without it.
     *
     * Focus that arrives in either half drops a press still held from before
     * it (`DialogService.ignoreHeldConfirm`). A held A repeats, so it would
     * otherwise deposit or buy the item it only opened, and open the next
     * one after a move that sent focus back to the shelf. Focus that stays in
     * one half drops nothing: a fresh press held on Deposit goes on
     * depositing.
     */
    protected onFocusIn(event: FocusEvent): void {
        const target = event.target;
        const part = this.partOf(target);
        if (part && part !== this.focusedPart) this.dialogs.ignoreHeldConfirm();
        this.focusedPart = part;
        const dialog = this.host.nativeElement.closest<HTMLElement>('cdk-dialog-container');
        if (!(target instanceof Node) || !dialog?.contains(target)) return;
        if (part !== 'pane') {
            this.dropBackClaim();
            return;
        }
        this.releaseBack ??= this.dialogs.claimInput({ element: dialog, cancel: () => this.back.emit() });
    }

    private partOf(target: EventTarget | null): 'shelf' | 'pane' | null {
        if (!(target instanceof Node) || !this.host.nativeElement.contains(target)) return null;
        return this.host.nativeElement.querySelector('.panel')?.contains(target) ? 'pane' : 'shelf';
    }

    private dropBackClaim(): void {
        this.releaseBack?.();
        this.releaseBack = null;
    }

    /**
     * Stopped rather than only prevented: the CDK overlay listens for
     * Escape on the document, and a player leaving the pane does not expect
     * the dialog to close too.
     */
    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.back.emit();
    }
}
