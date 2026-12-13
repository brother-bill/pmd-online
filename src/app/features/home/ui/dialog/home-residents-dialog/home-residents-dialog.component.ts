import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import {
    HomeResidentsService,
    residentRefusalKey,
} from '../../../services/home-residents.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import type {
    PmdHoverDetail,
    PmdHoverDetailAction,
} from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { entryFormeSpecies, getPMDSpecies } from '../../../../../shared/lib/pokemon-data';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** Which list a cell came from — the action it offers is the difference. */
type ResidentSide = 'here' | 'waiting';

/**
 * Who lives here (design doc 22 §7). Chansey's Form 9-C, change of address.
 *
 * Only storage-slot roster members can move in — party members are on
 * expedition by definition — and residents are PURELY cosmetic, so this is
 * never a stat decision, just a "who do you want to come home to" one.
 *
 * ## Two tabs and an icon grid (doc 29 §6c), 2026-09-20
 *
 * It was two stacked cursor lists, and the owner's report was that the
 * bottom one — "could move in", the side that can run to a thousand
 * entries — showed one or two Pokémon:
 *
 * > "the residents dialog … has the same issue as other dialogs with two
 * > sections splitting it in half. the could move in list doesn't have
 * > enough space to show more than 1 or 2 pokemon in the list."
 *
 * Both halves of the fix were needed, and neither alone would have done it.
 * **Tabs** give each list the WHOLE body instead of half of it — two
 * sections splitting the dialog in half is the complaint, and a tab strip is
 * two lines of header rather than a second list's worth of rows. **The icon
 * grid** then spends that body on icons instead of lines: a row that is a
 * name, a level and a button is one Pokémon per line of dialog, where the
 * same box holds seven to nine icons per row and four rows of them.
 *
 * The pattern is §7a's grid case, not a third one: a row of icons is N
 * controls, so the arrows, the roving tabindex and the single tab stop are
 * `@angular/aria`'s, exactly as in the register. `appPmdIconGrid` adds the
 * measured window and the page turn (doc 29 §6c).
 *
 * ## Name and details are not hover
 *
 * An icon alone says which Pokémon only to someone who knows the sprite, so
 * the name has to come from somewhere. It comes from three places that all
 * follow the CURSOR rather than the pointer: every cell's `aria-label`
 * (announced on focus, so a screen reader and a gamepad get it), the info
 * line under the grid (written by `(focus)` and by a mouse hover alike), and
 * the action panel a cell opens. Hover is the only one of the three a
 * keyboard cannot reach, which is why it is the only one that is not
 * load-bearing.
 *
 * ## Pressing a cell opens the actions
 *
 * The owner's model is the register's Info/Lead/Give/Feed row, and the
 * register's own lesson (doc 29 §6b) is that those belong in a SUB-PANEL
 * over the list rather than inside the row: a measured window over rows that
 * change height clips rows with nothing to scroll to. So a cell is one
 * control that opens a panel, the panel is prose (`scroll="body"`), and the
 * grid is untouched underneath — which is also what lets one measured stride
 * speak for every cell.
 */
@Component({
    selector: 'app-home-residents-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdCursorRailComponent,
        PmdHoverDetailDirective,
        PmdIconGridDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdTabStripComponent,
    ],
    template: `
        <app-pmd-dialog-frame
            ngTabs
            [label]="t('story.home.residents.title')"
            size="full"
            scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.residents.title') }}</h2>
            <p class="count" role="status" pmdDialogHeader>
                {{ t('story.home.residents.count', countParams()) }}
            </p>

            <!-- Tabs, not two stacked lists: each side gets the whole body. -->
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="side()"
                (selectedChange)="selectSide($event)"
                [ariaLabel]="t('story.home.residents.tabs')" />

            <!-- One panel at a time, and REBUILT per side: the loop plus the
                 test is what destroys the old block and creates a new one,
                 where a bare @if on the side value would keep the same block
                 (and the same grid) alive. ngGrid owns its own active cell
                 and exposes no way to move it, so a grid that survived the
                 switch would keep its roving tabindex on the other side's
                 cell. -->
            @for (tab of sides; track tab) { @if (side() === tab) {
            <div
                class="pane"
                role="tabpanel"
                [id]="strip.panelId(tab)"
                [attr.aria-labelledby]="strip.tabId(tab)">
                    <!-- Portrait, narrow: the same pane, ABOVE the grid,
                         because the footer is a phone's length away down
                         there (owner, 2026-09-22). One instance at a time —
                         it carries role="note", and a second copy would be a
                         second thing to read. Storage and the shop make the
                         identical move. -->
                    @if (nearDetail()) {
                    <p class="info info-top" role="note">{{ infoText() }}</p>
                    }
                    <ul
                        class="grid"
                        [class.here]="tab === 'here'"
                        [class.waiting]="tab === 'waiting'"
                        ngGrid
                        focusMode="roving"
                        rowWrap="nowrap"
                        colWrap="continuous"
                        #grid="appPmdIconGrid"
                        [appPmdIconGrid]="entries()"
                        [appPmdHoverDetail]="hoverDetail()"
                        [hoverDetailDisabled]="panelEntry() !== null"
                        [ariaLabel]="t(tabKey(tab))">
                        @for (row of grid.rows(); track row.index) {
                        <li class="grid-row" ngGridRow [rowIndex]="row.index">
                            @for (slot of row.cells; track slot.item.id) {
                            <span class="cell" ngGridCell [colIndex]="slot.column">
                                <button
                                    type="button"
                                    class="icon"
                                    ngGridCellWidget
                                    [class.pmd-cursor-active]="slot.active"
                                    [attr.aria-label]="cellLabel(slot.item)"
                                    (pointerenter)="hoverCell($event, grid, slot.index)"
                                    (focus)="point(slot.index)"
                                    (click)="openPanel(slot.item, slot.index)">
                                    @if (portraitUrl(slot.item); as url) {
                                    <img class="art" [src]="url" alt="" />
                                    } @else {
                                    <span class="art placeholder" aria-hidden="true">?</span>
                                    }
                                    <span class="level" aria-hidden="true">{{
                                        slot.item.level
                                    }}</span>
                                </button>
                            </span>
                            }
                        </li>
                        } @empty {
                        <li class="grid-row" ngGridRow>
                            <span class="cell empty" ngGridCell>{{ emptyMessage() }}</span>
                        </li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="grid" />

                    @if (panelEntry(); as entry) {
                    <!-- The action menu, OVER the grid rather than instead of
                         it (owner, 2026-09-20: "it should open a panel
                         instead of showing a new page we back from"). Two
                         things follow from that. The grid stays mounted, so
                         closing the menu is not a re-measure and the cursor
                         is still where it was; and it is absolutely
                         positioned, so opening it does not shrink the box the
                         window was measured against. It also cannot live
                         inside a CELL — that would make the cell's height
                         depend on its state, and one taller cell
                         desynchronises the measured window (doc 29 §6.1). -->
                    <div
                        class="panel"
                        role="group"
                        [attr.aria-label]="panelLabel(entry)"
                        (keydown)="onPanelKeydown($event)">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="panel-close"
                            [attr.aria-label]="t('story.home.residents.back')"
                            (click)="closePanel()">
                            <span aria-hidden="true">×</span>
                        </button>
                        <div class="panel-head">
                            <span class="portrait large" aria-hidden="true">
                                @if (portraitUrl(entry); as url) {
                                <img class="art" [src]="url" alt="" />
                                } @else { ? }
                            </span>
                            <div class="panel-lines">
                                <h3 class="panel-title">{{ nameOf(entry) }}</h3>
                                <p class="panel-sub">{{ summary(entry) }}</p>
                            </div>
                        </div>
                        <div class="panel-actions">
                            @if (side() === 'here') {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [attr.aria-label]="
                                    t('story.home.residents.move-out-label', { item: nameOf(entry) })
                                "
                                (click)="moveOut(entry)">
                                {{ t('story.home.residents.move-out') }}
                            </button>
                            } @else {
                            <!-- aria-disabled, never [disabled]: a full house
                                 must not take the control out of the walk
                                 (doc 29 §3.2), and "why can I not move anyone
                                 in" is answered by pressing it. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.blocked]="full()"
                                [attr.aria-disabled]="full() ? 'true' : null"
                                [attr.aria-label]="
                                    t('story.home.residents.move-in-label', { item: nameOf(entry) })
                                "
                                (click)="moveIn(entry)">
                                {{ t('story.home.residents.move-in') }}
                            </button>
                            }
                        </div>
                    </div>
                    }
            </div>
            } }

            <div class="footer" pmdDialogFooter>
                <!-- The cursor's name and details, in words. role="note",
                     not a live region: position is carried by the focused
                     cell's own label, and a region that spoke on every
                     arrow press would be a torrent (doc 29 §4). Every
                     authored pixel of chrome is a pixel of grid, so the row
                     is only the preview line: closing is the frame's X, and
                     in portrait the line moves above the grid and the row
                     goes with it. -->
                @if (!nearDetail()) {
                <div class="foot-row">
                    <p class="info" role="note">{{ infoText() }}</p>
                </div>
                }
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* One cell size for the whole dialog, so the arithmetic below and
               the directive's measurement cannot drift apart. --ui-font-scale
               is 1 in a CDK pane (screen space) and 3 in design space; stating
               it keeps the cell the same PHYSICAL size if this dialog is ever
               mounted in the overlay. */
            app-pmd-dialog-frame {
                --pmd-icon-cell: var(--ui-icon-grid-min, 44px);
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* size="full", unconditionally: a grid of icons is a WORKSPACE
               in pmd-dialog-frame's sense — its content has a shape of its
               own and wants every pixel the viewport can spare — and that is
               not a nicety here, it is the difference between a grid and a
               strip. Measured at 1920x1080, where the pane zoom is 3 and a
               dialog therefore has only ~306 authored px of height to spend:
               a 440px frame left the body 127 of them, EIGHT icons in one
               row. Full gives it 96dvw x 92dvh and trims the frame padding,
               and the same body holds three rows of twelve.

               Unconditional, and NOT bound per state the way table-dialog
               binds it, because the action menu is a card over the grid
               rather than a second state of the dialog (see .panel below).
               Nothing here sizes the frame itself, so there is no
               :not(.size-full) rule to keep in step with the modifier. */

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .count {
                margin: var(--ui-space-1) 0 var(--ui-space-3);
                color: var(--pmd-gold-bright);
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
                margin-bottom: var(--ui-space-3);
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
                /* The positioning context for the action menu below, so
                   opening it does not take height from the grid. */
                position: relative;
            }

            .pane[inert] {
                display: none;
            }

            /* The grid host. No flex or overflow here: the directive
               host-binds flex: 1 1 0, min-height: 0 and
               overflow: hidden, so the measured box is what the pane had
               left rather than what the cells add up to. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            /* Uniform by arithmetic, and it must NEVER wrap: a wrapped row is
               a row of a different height, and one of those desynchronises
               the measured window from what it measured (doc 29 §6.1). The
               overflow is the grid host's, so a row that is one cell too wide
               for a hair of rounding clips rather than reflowing. */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                /* Centred once the cells stopped growing (appPmdIconGrid). */
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* A box the grid sizes: the column count is taken off its
               minimum, never off the width the row shares out to it, so
               the two cannot feed each other (appPmdIconGrid's contract). */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                /* At least the minimum, and the row shared out once measured
                   (--pmd-icon-fill, appPmdIconGrid): the column count is taken
                   off min-width, so the filled width cannot feed back into it. */
                min-width: var(--pmd-icon-cell);
                width: var(--pmd-icon-fill, var(--pmd-icon-cell));
                height: var(--pmd-icon-fill, var(--pmd-icon-cell));
                /* Stated, and it has to be: a gridcell carries tabindex="-1",
                   which styles.scss's zero-specificity ring-clearance floor
                   matches — 6px of padding inside a fixed 44px box, twice
                   over (cell and button), would leave 14px of art. The cell
                   never takes the ring itself while it holds a widget (it
                   delegates its tab stop), so the clearance belongs to the
                   button inside it, which takes the floor untouched. */
                padding: 0;
            }

            /* …except the EMPTY cell, which holds no widget and therefore IS
               the focus target. It keeps the floor. */
            .cell.empty {
                width: auto;
                min-width: 0;
                height: auto;
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            /* 40 authored px against WCAG 2.2 AA's 24 CSS-px minimum (2.5.8),
               and a CDK pane's zoom only enlarges it from there. */
            .icon {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                /* No padding of its own: styles.scss's --lib-game-ring-clearance
                   floor is the one that applies, so the inset focus ring has
                   the band it needs and the audit has nothing to argue with. */
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
                cursor: pointer;
                image-rendering: pixelated;
            }

            .icon:hover {
                background: rgba(255, 255, 255, 0.18);
            }

            /* The cursor cell, so the window's position is visible at a
               glance — alongside the focus ring, never instead of it. */
            .icon.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.22);
                border-color: rgba(128, 216, 255, 0.65);
            }

            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .art.placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                opacity: 0.45;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* The level rides the icon rather than taking a line of its own:
               it is the one number that decides between two of the same
               species, and the name is one focus away in the info line. */
            .level {
                position: absolute;
                right: 1px;
                bottom: 0;
                padding: 0 1px;
                background: rgba(0, 0, 0, 0.65);
                border-radius: calc(2px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                color: #ffe082;
            }

            /* A card over the grid's lower edge, not a page that replaces
               it. Absolute, because a flow sibling would shrink the box the
               window was measured against and re-page the grid underneath
               every time the menu opened. */
            .panel {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 0;
                z-index: 2;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-4);
                box-sizing: border-box;
                padding: var(--ui-space-4) calc(10px * var(--ui-chrome, 1));
                background: rgba(12, 18, 38, 0.98);
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: calc(6px * var(--ui-chrome, 1));
            }

            /* Top-right, out of the content's way, and a real named button:
               the glyph is aria-hidden and the name is the i18n one. */
            .panel-close {
                position: absolute;
                top: 4px;
                right: 4px;
                min-width: var(--ui-target-min, 24px);
                min-height: var(--ui-target-min, 24px);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .panel-head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
            }

            .portrait.large {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                flex: 0 0 auto;
                width: calc(56px * var(--ui-font-scale, 1));
                height: calc(56px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
                image-rendering: pixelated;
            }

            .panel-lines {
                min-width: 0;
            }

            .panel-title {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }

            .panel-sub {
                margin: var(--ui-space-1) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .panel-actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3);
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .foot-row {
                display: flex;
                align-items: center;
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
            }

            /* ONE line, reserved so the grid above does not resize on every
               arrow press — the text swaps as the cursor moves. One is enough
               here and two are not enough in storage: this line is a name, a
               level and a typing, where an item's is its whole description.
               A clipped tail is the cheap loss either way, because the same
               words are on the focused cell's own label. */
            .info {
                flex: 1 1 auto;
                min-width: 0;
                height: calc(1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.9;
            }

            /* Same pane, same reserved line, one row higher up: between the
               tabs and the grid, so the words are beside the portraits
               rather than a phone's-length away. "flex: 0 0 auto" keeps it
               out of the grid's measurement (doc 29 §6.1). */
            .info.info-top {
                flex: 0 0 auto;
                margin-bottom: var(--ui-space-2);
                padding-bottom: var(--ui-space-2);
                border-bottom: 1px solid rgba(255, 255, 255, 0.25);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: var(--ui-space-3) var(--ui-space-5);
            }

            /* The refusal is said out loud by moveIn() when pressed; the
               dimming is the third signal, never the only one (1.4.1). */
            .action.blocked {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .notice {
                margin: var(--ui-space-3) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class HomeResidentsDialogComponent {
    private readonly service = inject(HomeResidentsService);
    private readonly trans = inject(TranslationService);
    private readonly dialog = inject(DialogService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /**
     * Tall and narrow: the info pane moves out of the footer and sits above
     * the grid instead. Not a second pane — the footer's goes with it.
     */
    protected readonly nearDetail = inject(PmdPointerMediaService).portraitDetail;

    protected readonly sides = ['here', 'waiting'] as const;
    protected readonly side = signal<ResidentSide>('here');

    protected readonly residents = signal<PmdRosterEntry[]>([]);
    protected readonly candidates = signal<PmdRosterEntry[]>([]);
    protected readonly capacity = signal(0);
    protected readonly notice = signal('');

    /** Each entry's portrait by species, coat and arrived form; a miss is the "?". */
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** The cell whose action menu is open; null while the grid is showing. */
    protected readonly panelEntry = signal<PmdRosterEntry | null>(null);
    /** Where the cursor was when the panel opened, so closing returns to it. */
    private panelIndex = 0;

    private readonly grid =
        viewChild<PmdIconGridDirective<PmdRosterEntry>>('grid');

    /** The cursor, mirrored out of the grid so it survives the sub-panel. */
    private readonly cursor = signal(0);

    protected readonly entries = computed(() =>
        this.side() === 'here' ? this.residents() : this.candidates(),
    );

    constructor() {
        void this.refresh();
    }

    protected full(): boolean {
        return this.residents().length >= this.capacity();
    }

    protected countParams(): Record<string, string> {
        return { used: String(this.residents().length), total: String(this.capacity()) };
    }

    protected tabKey(side: ResidentSide): string {
        return side === 'here'
            ? 'story.home.residents.living-here'
            : 'story.home.residents.could-move-in';
    }

    protected sideCount(side: ResidentSide): number {
        return side === 'here' ? this.residents().length : this.candidates().length;
    }

    /**
     * The strip's rows. A computed, not a fixed array, because the badge is
     * a LIVE count — moving somebody in has to change both tabs' numbers.
     */
    protected readonly tabs = computed<readonly PmdTab<ResidentSide>[]>(() =>
        this.sides.map(key => ({
            key,
            label: this.t(this.tabKey(key)),
            badge: this.sideCount(key),
        })),
    );

    protected emptyMessage(): string {
        return this.t(
            this.side() === 'here'
                ? 'story.home.residents.nobody'
                : 'story.home.residents.no-candidates',
        );
    }

    protected selectSide(value: ResidentSide): void {
        this.side.set(value);
        this.panelEntry.set(null);
        this.cursor.set(0);
    }

    /**
     * Escape closes the MENU, not the dialog. Stopped rather than only
     * prevented: the CDK overlay listens for Escape on the document, and a
     * player closing a menu does not expect the counter to close too.
     */
    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.closePanel();
    }

    /** Every way of reaching a cell ends here, so one cursor serves all three. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * Mouse hover points the cursor; a TAP does not (doc 29 §3.4).
     * `pointerenter` fires for touch too, and a phantom cursor move before
     * the tap's own activation is the double-fire that gate exists to stop.
     */
    protected hoverCell(
        event: PointerEvent,
        grid: { hover(event: PointerEvent, index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        grid.hover(event, index);
        this.cursor.set(index);
    }

    /** What the team calls this Pokémon: its nickname, else its species. */
    protected nameOf(entry: PmdRosterEntry): string {
        return pokemonName(entry);
    }

    protected cellLabel(entry: PmdRosterEntry): string {
        return this.t('story.home.residents.cell-label', {
            item: pokemonName(entry),
            level: String(entry.level),
        });
    }

    /** Name, level and typing — the line the info pane and the panel share. */
    protected summary(entry: PmdRosterEntry): string {
        return this.t('story.home.residents.summary', {
            item: pokemonName(entry),
            level: String(entry.level),
            types: (getPMDSpecies(entry.species)?.types ?? []).join(' / ') || '—',
        });
    }

    protected infoText(): string {
        const entry = this.entries()[this.cursor()];
        return entry ? this.summary(entry) : this.t('story.home.residents.hint');
    }

    /**
     * The cursor's resident, for the hover popout — off the SAME cursor as
     * `infoText`, so the card and the pane cannot say different things
     * (`PmdHoverDetailDirective`; the card's words are `aria-hidden`, so the cell's
     * own label stays the only thing announced).
     */
    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const entry = this.entries()[this.cursor()];
        if (!entry) return null;
        // The menu's one button, as a second door (owner, 2026-09-29) —
        // `moveOut`/`moveIn`, the same calls. Never disabled for a full
        // house, as in the menu: pressing it is how the refusal is said.
        const action: PmdHoverDetailAction =
            this.side() === 'here'
                ? {
                      label: this.t('story.home.residents.move-out'),
                      ariaLabel: this.t('story.home.residents.move-out-label', { item: pokemonName(entry) }),
                      primary: true,
                      run: () => this.moveOut(entry),
                  }
                : {
                      label: this.t('story.home.residents.move-in'),
                      ariaLabel: this.t('story.home.residents.move-in-label', { item: pokemonName(entry) }),
                      primary: true,
                      run: () => this.moveIn(entry),
                  };
        return {
            title: pokemonName(entry),
            subtitle: this.summary(entry),
            iconUrl: this.portraitUrl(entry),
            actions: [action],
        };
    });

    protected panelLabel(entry: PmdRosterEntry): string {
        return this.t('story.home.residents.actions-label', { item: pokemonName(entry) });
    }

    protected openPanel(entry: PmdRosterEntry, index: number): void {
        this.panelIndex = index;
        this.cursor.set(index);
        this.panelEntry.set(entry);
        this.focusPanel();
    }

    /**
     * The menu takes focus when it opens, on its first ENABLED action —
     * because a control that is not there cannot hold it. Before this,
     * pressing a cell with the keyboard left focus nowhere and the next Tab
     * restarted at the top of the dialog.
     *
     * The `.panel-close` fallback is not belt-and-braces, it is the case the
     * first selector misses: a menu whose only action is refused (a pile that
     * is entirely sticky, and in the shop a sold-out or fully-stuck row) has
     * NO enabled action, so `:not([disabled])` matches nothing and focus
     * falls to `<body>` — the exact defect this method exists to prevent,
     * surviving in the one state where the player most needs a way out.
     * Caught by the shop's adopter, 2026-09-20, and ported back here.
     */
    private focusPanel(): void {
        afterNextRender(
            () => {
                const panel = this.host.nativeElement;
                const target =
                    panel.querySelector<HTMLElement>('.panel-actions button:not([disabled])') ??
                    panel.querySelector<HTMLElement>('.panel-close');
                target?.focus();
            },
            { injector: this.injector },
        );
    }

    /**
     * Back to the grid, with focus on the cell the menu was opened from.
     * Not "the first cell": returning a keyboard player to the top of the
     * page is the same defect as a page turn that drops focus (doc 29 §6b).
     * The grid never went away, so this is a focus move and not a restore —
     * `restoreCursor` still runs because the cell it names is the one that
     * has to take the roving tabindex back.
     */
    protected closePanel(): void {
        const index = this.panelIndex;
        this.panelEntry.set(null);
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    protected async moveIn(entry: PmdRosterEntry): Promise<void> {
        const result = await this.service.assign(entry.id);
        this.notice.set(
            result.ok
                ? this.t('story.home.residents.moved-in', { item: pokemonName(entry) })
                : this.t(residentRefusalKey(result.reason), { item: pokemonName(entry) }),
        );
        // A refusal leaves the panel open — the Pokémon is still a candidate
        // and the reason is above the button that was just pressed. Only an
        // open menu closes: from the hover card there is none.
        if (result.ok && this.panelEntry()) this.closePanel();
        await this.refresh();
    }

    protected async moveOut(entry: PmdRosterEntry): Promise<void> {
        await this.service.remove(entry.id);
        this.notice.set(this.t('story.home.residents.moved-out', { item: pokemonName(entry) }));
        if (this.panelEntry()) this.closePanel();
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        const [residents, candidates, capacity] = await Promise.all([
            this.service.residents(),
            this.service.candidates(),
            this.service.capacity(),
        ]);
        this.residents.set(residents);
        this.candidates.set(candidates);
        this.capacity.set(capacity);
        await this.loadPortraits([...residents, ...candidates]);
    }

    /**
     * Every resident's and candidate's own portrait, both sides at once
     * rather than per page: the roster is already in hand here, and the
     * cache asks each subject once. Best-effort; missing art keeps the
     * placeholder.
     */
    private async loadPortraits(roster: readonly PmdRosterEntry[]): Promise<void> {
        await this.art.load(roster.map(entry => this.subject(entry)));
    }

    /** A roster entry's portrait, or undefined while (or when) there is none. */
    protected portraitUrl(entry: PmdRosterEntry): string | undefined {
        return this.art.url(this.subject(entry)) ?? undefined;
    }

    /**
     * Whose face a resident shows: its coat and arrived form (`portraitOf`),
     * in the forme it is kept in (`face`): a shiny Meloetta kept in
     * Pirouette is the shiny Pirouette portrait.
     */
    private subject(entry: PmdRosterEntry) {
        return portraitOf({ ...entry, species: this.face(entry) });
    }

    /**
     * The species a resident's face is drawn as: the forme it is kept in
     * (`entryFormeSpecies`, a Meloetta kept in Pirouette), else its own.
     */
    protected face(entry: PmdRosterEntry): string {
        return entryFormeSpecies(entry);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
