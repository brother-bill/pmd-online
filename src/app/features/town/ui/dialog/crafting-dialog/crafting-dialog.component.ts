import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, afterRenderEffect, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { CRAFTING_TABLE_ID } from '../../../../../shared/config/furniture-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { RANK_TIERS } from '../../../../../shared/config/rank.config';
import { warePicture } from '../../../../../shared/config/pack-assets';
import { PACK_HOME_MOST } from '../../../../home/view-3d/rooms/pack-home';
import { CRAFT_STATIONS, CRAFT_TABLE_UPGRADES, craftLevelOf, nextCraftTableUpgrade, offeredCraftRecipes, upgradeLevelOf } from '../../../../../shared/config/craft-recipes.config';
import type { CraftRecipeDef, CraftStationId, CraftTableLevel } from '../../../../../shared/config/craft-recipes.config';
import { craftability, craftCountLimit, craftCounts, recipeNeeds } from '../../../../../shared/lib/craft-resolver/craft-resolver';
import type { Craftability, CraftCountLimit } from '../../../../../shared/lib/craft-resolver/craft-resolver';
import { craftOutputName } from '../../../../../shared/lib/craft-resolver/craft-output-name';
import { CRAFT_CATEGORIES, craftCategory, materialSources } from '../../../../../shared/lib/craft-resolver/craft-catalog';
import type { CraftCategory, MaterialSource } from '../../../../../shared/lib/craft-resolver/craft-catalog';
import type { ThemeTag } from '../../../../../shared/config/dungeon-registry';
import { grantDestination, readGrantSpace } from '../../../../../core/services/grant/grant-space';
import type { GrantSpace } from '../../../../../core/services/grant/grant-space';
import { CraftingService } from '../../../../../core/services/craft-bench/crafting.service';
import type { CraftDelivery, CraftResult } from '../../../../../core/services/craft-bench/crafting.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective, LibGameChoiceDirective, LibGameRadioDirective } from '@singularity/ngx-ui';
import { CRAFTING_DIALOG } from '../../../../../core/dialogs/crafting.dialog';
import { injectDialogData } from '../../../../../core/services/dialog/dialog-key';


/** A rank's name on the ladder. Every `rank` recipe's tier is a real row (`craft-recipes.config.spec.ts`). */
function rankName(tier: number): string {
    return RANK_TIERS.find(row => row.tier === tier)?.name ?? String(tier);
}

/** One recipe row: a recipe this station makes, whether it is learned, and what it makes. */
interface RecipeRow {
    recipe: CraftRecipeDef;
    known: boolean;
    category: CraftCategory;
    /** The table level it still waits for; undefined when the table is there. */
    needsLevel?: CraftTableLevel;
    /** The level this row leads to, on the table's upgrade row only. */
    upgradesTo?: CraftTableLevel;
}

/** The filter above the list: every category, or one. */
type CategoryFilter = CraftCategory | 'all';

/** One have/need line of the detail pane; `from` is where a short input comes from. */
interface NeedLine {
    itemId: string;
    name: string;
    have: number;
    need: number;
    short: boolean;
    from: string;
}

/** One tool line of the detail pane; `from` is where a missing tool comes from. */
interface ToolLine {
    itemId: string;
    name: string;
    owned: boolean;
    from: string;
}

/** Biome names a sentence lists before it says "and N more". */
const BIOMES_LISTED = 4;

/** The live-region sentence for each place an output can land. */
const DELIVERED: Readonly<Record<CraftDelivery, string>> = {
    bag: 'story.crafting.announce.bag',
    delivered: 'story.crafting.announce.bag',
    storage: 'story.crafting.announce.storage',
    owed: 'story.crafting.announce.owed',
    declined: 'story.crafting.announce.declined',
    wardrobe: 'story.crafting.announce.wardrobe',
    level: 'story.crafting.announce.upgraded',
    home: 'story.crafting.announce.home',
};

/**
 * The crafting dialog (doc 53 §8): one tab per trade of the Crafting Table,
 * the recipes under it, and what the selected one needs. The next upgrade of
 * the table is a row like any other, first in the woodwork list and in every
 * list that still has something it would open.
 *
 * Closing returns nothing; every craft has already been written by
 * `CraftingService` by then.
 *
 * ## One control per row (doc 29 §7a, row 1)
 *
 * A recipe row is ONE button that selects the recipe, so the list is an
 * `appPmdCursorList` and the directive owns the arrows. The have/need lines
 * are not controls, and Craft is one control outside the list, so there is
 * no third roving model. Moving the cursor updates the detail pane; pressing
 * a row (Enter, pad A, tap) moves focus to Craft; pressing Craft crafts.
 * Two deliberate presses, so a mis-tap never spends materials. Left/Right
 * leave the list through the directive's hand-off to the dialog walk.
 *
 * A recipe nobody has learned yet is still a row: focusable, selectable,
 * and saying in words what teaches it: a recipe scroll, a rank or the story.
 * The story's line names no beat, so it gives nothing away. A row that cannot
 * take focus would break "cursor index n is row n" (doc 29 §3.2). It is
 * shown as a silhouette (doc 53 §15): the row names only what kind of thing
 * it makes, the art is a dark shape, and the detail says how it is
 * learned. Its materials are listed, since knowing them is a hint.
 *
 * ## v2: filter, amount, sources (doc 53 §15)
 *
 * - A row of ngx-ui radio choices above the list filters it by what a recipe
 *   makes (`craftCategory`). Not a second tab strip: the shoulders already
 *   switch station, and two strips would both answer them. A radio row is
 *   one stop for Up/Down in the dialog walk, so the list is two presses
 *   below the station tabs, never eight.
 * - The amount picker is a - and a + around a count. Its top is
 *   `craftCountLimit`: the inputs on hand, one stack of the output, and the
 *   room `grantDestination` finds. One craft is always offered, because an
 *   output with no room is owed, never lost.
 * - A short input or a missing tool names where it comes from
 *   (`materialSources`): a station, a haul biome, the pond, a shelf, the garden.
 *
 * ## WCAG 2.2 AA
 *
 * - Ready, Not ready and Locked are words on the row, never colour alone (1.4.1).
 * - Craft is `aria-disabled` with a visible reason it points at, never a
 *   bare `disabled`, so it stays reachable and says why (4.1.2, 3.3.1).
 * - Focus stays on Craft after a craft, so three planks is three presses (2.4.3).
 * - The live region is always rendered, outside every `@if`: a region that
 *   appears with its text is often not announced.
 *
 * Screen space (a CDK pane): real px, and every text states its line box.
 */
@Component({
    selector: 'app-crafting-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        AutoScrollOverflowDirective,
        LibGameButtonDirective, LibGameChoiceDirective, LibGameRadioDirective,
        NgTemplateOutlet,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        ItemIconComponent,
    ],
    template: `
        <!-- What a recipe makes. An undiscovered one is a silhouette: the
             shape, never the name. -->
        <ng-template #thumb let-row>
            <span class="thumb" [class.silhouette]="!row.known" aria-hidden="true">
                @if (pictureOf(row); as picture) {
                <img class="art" alt="" [src]="picture" (error)="iconFailed(row.recipe.output.id)" />
                } @else if (hasIcon(iconOf(row))) {
                <app-item-icon class="art" [itemId]="iconOf(row)" (failed)="iconFailed(iconOf(row))" />
                } @else { ? }
            </span>
        </ng-template>
        <app-pmd-dialog-frame [label]="t('story.crafting.title')" scroll="none">
            <div class="heading-line" pmdDialogHeader>
                <h2 class="title">{{ t('story.crafting.title') }}</h2>
                <p class="table-level">{{ t('story.crafting.level', { level: level(), max: maxLevel }) }}</p>
            </div>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="station()"
                (selectedChange)="selectStation($event)"
                [ariaLabel]="t('story.crafting.stations')" />

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(station())"
                [attr.aria-labelledby]="strip.tabId(station())">
                @if (categories().length > 2) {
                <!-- A radio row: Up/Down step over it in one press, and
                     Left/Right (or the d-pad) move the choice, as in Settings. -->
                <div class="filters" role="radiogroup" [attr.aria-label]="t('story.crafting.filter.label')">
                    @for (filter of categories(); track filter) {
                    <label libGameChoice class="filter">
                        <input
                            type="radio"
                            libGameRadio
                            [name]="filterName"
                            [value]="filter"
                            [checked]="category() === filter"
                            (change)="selectCategory(filter)" />
                        {{ categoryLabel(filter) }}
                    </label>
                    }
                </div>
                }
                <div class="layout">
                    <div class="pane">
                        @if (rows().length === 0) {
                        <p class="empty">{{ t('story.crafting.empty') }}</p>
                        }
                        <ul
                            class="recipes"
                            [appPmdCursorList]="rows()"
                            pageSize="auto"
                            #list="appPmdCursorList"
                            [ariaLabel]="t('story.crafting.recipes')">
                            @for (slot of list.window(); track slot.item.recipe.id) { @let row = slot.item;
                            <li class="row" [appPmdCursorRow]="slot">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="recipe"
                                    [class.locked]="!row.known || !!row.needsLevel"
                                    [class.upgrade]="!!row.upgradesTo"
                                    [class.ready]="isReady(row)"
                                    [attr.aria-current]="slot.active ? 'true' : null"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (pointerenter)="hoverRow($event, list, slot.index)"
                                    (focus)="list.pointTo(slot.index)"
                                    (click)="pick(list, slot.index)">
                                    <ng-container [ngTemplateOutlet]="thumb" [ngTemplateOutletContext]="{ $implicit: row }" />
                                    <span class="recipe-name">{{ rowLabel(row) }}</span>
                                    <span class="recipe-state">{{ rowState(row) }}</span>
                                </button>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="list" />
                    </div>

                    <section class="detail" [attr.aria-labelledby]="selected() ? detailId : null">
                        <!-- What it needs scrolls; the amount and Craft stay put
                             under it, so they are never below the fold. -->
                        <app-pmd-scroll-shell class="about" fill thin>
                        <div class="about-body" #about appAutoScrollOverflow autoScrollAxis="y" appPmdDialogScroll>
                        @if (selected(); as row) {
                        <div class="output">
                            <ng-container [ngTemplateOutlet]="thumb" [ngTemplateOutletContext]="{ $implicit: row }" />
                            <span class="output-lines">
                                <h3 class="output-name" [id]="detailId">
                                    {{ row.known ? outputName(row.recipe) : rowLabel(row) }}
                                </h3>
                                <span class="output-qty">
                                    {{ row.upgradesTo ? opensLine(row.upgradesTo) : t('story.crafting.makes', { qty: row.recipe.output.qty }) }}
                                </span>
                            </span>
                        </div>
                        @if (!row.known) {
                        <p class="source">{{ learnLine(row.recipe) }}</p>
                        }
                        <h4 class="heading">{{ t('story.crafting.materials') }}</h4>
                        <ul class="needs">
                            @for (line of needLines(); track line.itemId) {
                            <li class="need" [class.short]="line.short">
                                <span class="need-name">{{ line.name }}</span>
                                <span class="need-count">
                                    {{ t('story.crafting.have-need', { have: line.have, need: line.need }) }}
                                </span>
                                @if (line.short) {
                                <span class="need-flag">{{ t('story.crafting.short') }}</span>
                                }
                            </li>
                            @if (line.short && line.from) {
                            <li class="from">{{ line.from }}</li>
                            }
                            }
                        </ul>
                        <h4 class="heading">{{ t('story.crafting.tools') }}</h4>
                        <ul class="needs">
                            @for (line of toolLines(); track line.itemId) {
                            <li class="need" [class.short]="!line.owned">
                                <span class="need-name">{{ line.name }}</span>
                                <span class="need-flag">
                                    {{ line.owned ? t('story.crafting.tool.owned') : t('story.crafting.tool.missing') }}
                                </span>
                            </li>
                            @if (!line.owned && line.from) {
                            <li class="from">{{ line.from }}</li>
                            }
                            } @empty {
                            <li class="need none">{{ t('story.crafting.tool.none') }}</li>
                            }
                        </ul>
                        }
                        </div>
                        </app-pmd-scroll-shell>
                        <div class="actions">
                        @if (selected(); as row) {
                        @if (row.known && row.recipe.output.kind !== 'accessory' && !row.upgradesTo) {
                        <!-- How many at once: two plain buttons and a count,
                             so a keyboard, a pad and a finger all reach it.
                             aria-disabled at either end, never [disabled]. -->
                        <div class="amount" role="group" [attr.aria-labelledby]="amountId">
                            <span class="amount-label" [id]="amountId">{{ t('story.crafting.amount.label') }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="step less"
                                [attr.aria-label]="t('story.crafting.amount.less')"
                                [attr.aria-disabled]="count() <= 1 ? 'true' : null"
                                [attr.aria-describedby]="amountValueId"
                                (click)="step(-1)">
                                -
                            </button>
                            <span class="amount-value" [id]="amountValueId" aria-live="polite">{{ count() }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="step more"
                                [attr.aria-label]="t('story.crafting.amount.more')"
                                [attr.aria-disabled]="count() >= maxCount() ? 'true' : null"
                                [attr.aria-describedby]="amountValueId"
                                (click)="step(1)">
                                +
                            </button>
                        </div>
                        <p class="amount-note">{{ amountNote() }}</p>
                        }
                        }
                        <!-- aria-disabled, never [disabled]: a refused Craft
                             stays focusable, so a keyboard or screen-reader
                             user reaches it and hears why (4.1.2). -->
                        <button
                            #craftButton
                            type="button"
                            libGameBtn variant="secondary" class="craft"
                            [attr.aria-disabled]="canCraft() ? null : 'true'"
                            [attr.aria-describedby]="whyId"
                            (click)="craft()">
                            {{ selected()?.upgradesTo ? t('story.crafting.upgrade.action') : count() > 1 ? t('story.crafting.craft-many', { count: count() }) : t('story.crafting.craft') }}
                        </button>
                        <div class="said">
                            <p class="why" [id]="whyId">{{ refusalReason() }}</p>
                            <!-- A refused Craft says the line above it: heard, not drawn twice. -->
                            <p class="announce" role="status" aria-live="polite" aria-atomic="true"
                                [class.sr-only]="announcement() === refusalReason()">{{ announcement() }}</p>
                        </div>
                        </div>
                    </section>
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 620px;
            }

            .heading-line {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 2px 12px;
                margin-bottom: 6px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .table-level {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .recipe.upgrade .recipe-name {
                color: var(--pmd-gold);
            }

            .tabs {
                display: block;
                margin-bottom: 8px;
            }

            /* The size container the narrow layout below asks, so the
               question is about the pane and not the window. */
            .tab-panel {
                container-type: inline-size;
            }

            /* A definite box: the windowed list measures what is left of it
               (doc 29 §3.6), and a list sized by its own rows measures
               nothing. */
            /* What the list shows: one ngx-ui choice per category, wrapping
               on a narrow pane. */
            .filters {
                display: flex;
                flex-wrap: wrap;
                gap: 2px 8px;
                margin-bottom: 6px;
            }

            .filter {
                padding: 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .layout {
                display: flex;
                gap: 12px;
                height: calc(380px * var(--ui-font-scale, 1));
                max-height: calc(62dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 55%;
                min-width: 0;
                min-height: 0;
            }

            .detail {
                display: flex;
                flex-direction: column;
                gap: 6px;
                flex: 1 1 45%;
                min-width: 0;
                min-height: 0;
            }

            .about {
                flex: 1 1 0;
                min-height: 0;
            }

            .about-body {
                display: flex;
                flex-direction: column;
                gap: 4px;
                min-width: 0;
                min-height: 0;
            }

            .actions {
                display: flex;
                flex-direction: column;
                gap: 4px;
                flex: none;
                padding-top: 6px;
                border-top: 1px solid var(--pmd-hairline, rgb(255 255 255 / 0.18));
            }

            /* A phone: the list above, the detail under it. */
            @container (max-width: 400px) {
                .layout {
                    flex-direction: column;
                    height: calc(560px * var(--ui-font-scale, 1));
                    max-height: calc(84dvh * var(--ui-dialog-zoom-inv, 0.3333));
                }

                .pane,
                .detail {
                    flex: 1 1 0;
                }
            }

            .recipes {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* Uniform rows (doc 29 §6.1): one line of name, one of state. */
            .row {
                margin-bottom: 2px;
            }

            .recipe {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                box-sizing: border-box;
                width: 100%;
                min-height: 32px;
                padding: 5px 8px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .row.pmd-cursor-active .recipe {
                border-color: var(--pmd-gold);
            }

            .recipe-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .recipe-state {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.75;
            }

            .recipe.ready .recipe-state {
                color: var(--pmd-ok);
                opacity: 1;
            }

            /* Said in words by rowState(); the colour is the second signal. */
            .recipe.locked .recipe-state {
                color: var(--pmd-info);
                opacity: 1;
            }

            .recipe.locked .recipe-name {
                opacity: 0.75;
            }

            .output {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .thumb {
                display: flex;
                align-items: center;
                justify-content: center;
                flex: none;
                width: 40px;
                height: 40px;
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .thumb .art {
                width: 40px;
                height: 40px;
                object-fit: contain;
            }

            .recipe .thumb,
            .recipe .thumb .art {
                width: 20px;
                height: 20px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* The shape of an undiscovered output, with nothing of its look. */
            .thumb.silhouette .art {
                filter: brightness(0);
                opacity: 0.6;
            }

            .output-lines {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .output-name {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .output-qty,
            .source,
            .why,
            .empty {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .source {
                color: var(--pmd-info);
            }

            .why {
                color: var(--pmd-warn);
            }

            /* Room for the reason and the last result, so neither moves the
               Craft button when it comes or goes. */
            .said {
                min-height: calc(2.4 * max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))));
            }

            .heading {
                margin: 4px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.85;
            }

            .needs {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .need {
                display: flex;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .need-name {
                flex: 1;
                min-width: 0;
            }

            .need.short .need-flag {
                color: var(--pmd-warn);
            }

            .need.none {
                opacity: 0.75;
            }

            /* Where a short input comes from, under its line. */
            .from {
                padding-left: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .amount {
                display: flex;
                align-items: center;
                gap: 6px;
                margin-top: 4px;
            }

            .amount-label,
            .amount-value,
            .amount-note {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .amount-value {
                min-width: 2.5em;
                text-align: center;
            }

            .amount-note {
                margin: 0;
                min-height: 1.2em;
                opacity: 0.85;
            }

            /* Padding clears the 5px inset focus ring (dialog-focus-indicator.spec.ts). */
            .step {
                min-width: 32px;
                min-height: 32px;
                padding: 6px 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .step[aria-disabled='true'] {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .craft {
                align-self: stretch;
                min-height: 32px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .craft[aria-disabled='true'] {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .announce {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-ok);
            }
        `,
    ],
})
export class CraftingDialogComponent {
    static readonly dialogKey = CRAFTING_DIALOG;

    protected readonly data = injectDialogData(CRAFTING_DIALOG);
    private readonly trans = inject(TranslationService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly crafting = inject(CraftingService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    private readonly list = viewChild<PmdCursorListDirective<RecipeRow>>(PmdCursorListDirective);
    private readonly craftButton = viewChild<ElementRef<HTMLButtonElement>>('craftButton');

    private readonly about = viewChild<ElementRef<HTMLElement>>('about');

    private static seq = 0;
    private readonly uid = ++CraftingDialogComponent.seq;
    protected readonly detailId = `crafting-${this.uid}-output`;
    protected readonly whyId = `crafting-${this.uid}-why`;
    protected readonly amountId = `crafting-${this.uid}-amount`;
    protected readonly amountValueId = `crafting-${this.uid}-amount-value`;
    protected readonly filterName = `crafting-${this.uid}-filter`;

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly PmdTab<CraftStationId>[] = CRAFT_STATIONS.map(key => ({
        key,
        label: this.t(`story.crafting.station.${key}`),
    }));
    protected readonly station = signal<CraftStationId>(this.data.station);

    /** The table's level, and the highest there is. */
    protected readonly level = this.crafting.level;
    protected readonly maxLevel = CRAFT_TABLE_UPGRADES.length + 1;

    /** What the list shows; back to every category on a station switch. */
    protected readonly category = signal<CategoryFilter>('all');

    /** Usable copies across bag and storage; null until first read. */
    private readonly counts = signal<ReadonlyMap<string, number> | null>(null);
    /** Room in the bag and storage for an output; null until first read (no room limit then). */
    private readonly space = signal<GrantSpace | null>(null);
    private readonly busy = signal(false);
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    protected readonly announcement = signal('');

    /** Every recipe of this trade, with its category. */
    private readonly stationRows = computed(() =>
        offeredCraftRecipes().filter(recipe => recipe.station === this.station()).map(recipe => ({
            recipe,
            category: craftCategory(recipe),
        })),
    );

    /** The filter's buttons: All, then each category this station makes, in `CRAFT_CATEGORIES` order. */
    protected readonly categories = computed<readonly CategoryFilter[]>(() => {
        const here = new Set([...this.stationRows(), ...this.upgradeRows()].map(row => row.category));
        return ['all', ...CRAFT_CATEGORIES.filter(category => here.has(category))];
    });

    /** The table's next upgrade, where it belongs: the woodwork list, and any list it is holding back. */
    private readonly upgradeRows = computed<readonly RecipeRow[]>(() => {
        const level = this.level();
        const recipe = nextCraftTableUpgrade(level);
        if (!recipe) return [];
        if (this.station() !== 'table' && !this.stationRows().some(row => craftLevelOf(row.recipe) > level)) return [];
        return [{ recipe, known: true, category: craftCategory(recipe), upgradesTo: upgradeLevelOf(recipe) }];
    });

    /** The upgrade, then known recipes, then the ones still to learn, each in table order. */
    protected readonly rows = computed<readonly RecipeRow[]>(() => {
        const known = this.crafting.known();
        const filter = this.category();
        const level = this.level();
        const shown = (row: { category: CraftCategory }): boolean => filter === 'all' || row.category === filter;
        const here = this.stationRows().filter(shown).map(row => {
            const needs = craftLevelOf(row.recipe);
            return needs > level ? { ...row, needsLevel: needs } : row;
        });
        return [
            ...this.upgradeRows().filter(shown),
            ...here.filter(row => known.has(row.recipe.id)).map(row => ({ ...row, known: true })),
            ...here.filter(row => !known.has(row.recipe.id)).map(row => ({ ...row, known: false })),
        ];
    });

    /** The recipe under the cursor — what the detail pane shows. */
    protected readonly selected = computed<RecipeRow | undefined>(() => {
        const rows = this.rows();
        return rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
    });

    /** How many crafts the picker may offer for the selected recipe, and what caps it. */
    private readonly limit = computed<CraftCountLimit | null>(() => {
        const row = this.selected();
        const counts = this.counts();
        if (!row || !counts) return null;
        const space = this.space();
        const outputId = row.recipe.output.id;
        return craftCountLimit(row.recipe, counts, qty => !space || row.recipe.output.kind === 'ware' || grantDestination(space, outputId, qty) !== null);
    });

    /** The picker's top: never below one, so a short recipe still says what one craft needs. */
    protected readonly maxCount = computed(() => Math.max(1, this.limit()?.max ?? 1));

    /** The amount asked for; back to one whenever another recipe is selected. */
    private readonly quantity = linkedSignal<string | undefined, number>({
        source: () => this.selected()?.recipe.id,
        computation: () => 1,
    });

    /** How many the next press crafts: the asked amount, held inside the picker's range. */
    protected readonly count = computed(() => Math.min(Math.max(1, this.quantity()), this.maxCount()));

    private readonly check = computed<Craftability | null>(() => {
        const row = this.selected();
        const counts = this.counts();
        if (!row || !counts) return null;
        return craftability(row.recipe, counts, this.knownFor(row), this.count());
    });

    protected readonly canCraft = computed(() => !this.busy() && !this.selected()?.needsLevel && this.check()?.ok === true);

    protected readonly needLines = computed<readonly NeedLine[]>(() => {
        const row = this.selected();
        if (!row) return [];
        const counts = this.counts();
        return [...recipeNeeds(row.recipe, this.count())].map(([itemId, need]) => {
            const have = counts?.get(itemId) ?? 0;
            const short = have < need;
            return { itemId, name: this.itemName(itemId), have, need, short, from: short ? this.fromLine(itemId) : '' };
        });
    });

    protected readonly toolLines = computed<readonly ToolLine[]>(() => {
        const row = this.selected();
        if (!row) return [];
        const counts = this.counts();
        return (row.recipe.tools ?? []).map(itemId => {
            const owned = (counts?.get(itemId) ?? 0) > 0;
            return { itemId, name: this.itemName(itemId), owned, from: owned ? '' : this.fromLine(itemId) };
        });
    });

    /** What caps the picker, in words; empty while nothing does. */
    protected readonly amountNote = computed(() => {
        const limit = this.limit();
        if (!limit || limit.max <= 0) return '';
        switch (limit.limitedBy) {
            case 'room':
                return this.t('story.crafting.amount.room', { max: limit.max });
            case 'owed':
                return this.t('story.crafting.amount.owed');
            case 'stack':
                return this.t('story.crafting.amount.stack', { max: limit.max });
            case 'materials':
                return limit.max > 1 ? this.t('story.crafting.amount.materials', { max: limit.max }) : '';
            case 'once':
                return '';
        }
    });

    /** Why Craft is refused, in words; empty when it is not. */
    protected readonly refusalReason = computed(() => {
        if (this.busy()) return '';
        const row = this.selected();
        if (!row) return this.t('story.crafting.why.none');
        if (row.needsLevel) return this.t('story.crafting.why.level', { level: row.needsLevel });
        if (!row.known) return this.lockedReason(row.recipe);
        const check = this.check();
        if (!check) return this.t('story.crafting.why.loading');
        return this.shortfall(check);
    });

    constructor() {
        void this.load();
        // Another recipe is read from its top.
        afterRenderEffect(() => {
            void this.selected()?.recipe.id;
            const about = this.about()?.nativeElement;
            if (about) about.scrollTop = 0;
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async load(): Promise<void> {
        try {
            await this.crafting.load();
            // What the story and the ranks have taught by now (doc 53 §15). A
            // failure is reported and the bench still opens: the next one retries.
            await this.crafting.learnTaught().catch(this.crashReports.reportRejection('crafting-dialog-taught'));
            await this.refreshCounts();
        } catch (error) {
            this.crashReports.reportRejection('crafting-dialog')(error);
            this.announcement.set(this.t('story.crafting.error'));
        }
    }

    private async refreshCounts(): Promise<void> {
        const [bag, storage, space] = await Promise.all([
            this.save.getBag(),
            this.save.getStorage(),
            readGrantSpace(this.save),
        ]);
        this.counts.set(craftCounts(bag, storage));
        this.space.set(space);
    }

    protected selectStation(station: CraftStationId): void {
        this.station.set(station);
        this.category.set('all');
        this.list()?.moveTo(0);
    }

    protected selectCategory(category: CategoryFilter): void {
        this.category.set(category);
        this.list()?.moveTo(0);
    }

    protected categoryLabel(filter: CategoryFilter): string {
        return this.t(`story.crafting.category.${filter}`);
    }

    /** The picker's - and +: one step, held inside 1..max. */
    protected step(delta: number): void {
        this.quantity.set(Math.min(Math.max(1, this.count() + delta), this.maxCount()));
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4): a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(event: PointerEvent, list: { pointTo(i: number): void }, index: number): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    /** A row pressed: select it and put the player on Craft. */
    protected pick(list: { pointTo(i: number): void }, index: number): void {
        list.pointTo(index);
        this.craftButton()?.nativeElement.focus();
    }

    /** An upgrade is never learned: its id joins the known set by being made. */
    private knownFor(row: RecipeRow): ReadonlySet<string> {
        return row.upgradesTo ? new Set([row.recipe.id]) : this.crafting.known();
    }

    protected opensLine(level: CraftTableLevel): string {
        return this.t(`story.crafting.upgrade.opens.${level}`);
    }

    /** The art the row shows: an upgrade shows the table itself. */
    protected iconOf(row: RecipeRow): string {
        return row.upgradesTo ? CRAFTING_TABLE_ID : row.recipe.output.id;
    }

    /** The picture of a piece of the art packs; null for all else, which an item's icon shows. */
    protected pictureOf({ recipe: { output } }: RecipeRow): string | null {
        return output.kind === 'ware' && !this.brokenIcons().has(output.id) ? warePicture(output.id) : null;
    }

    protected rowState(row: RecipeRow): string {
        if (row.needsLevel) return this.t('story.crafting.row.level', { level: row.needsLevel });
        if (!row.known) return this.lockedState(row.recipe);
        if (!this.counts()) return '';
        return this.isReady(row) ? this.t('story.crafting.row.ready') : this.t('story.crafting.row.not-ready');
    }

    /** One craft of this row would go through now. */
    protected isReady(row: RecipeRow): boolean {
        const counts = this.counts();
        return !!counts && row.known && !row.needsLevel && craftability(row.recipe, counts, this.knownFor(row)).ok;
    }

    /**
     * The row's label: the output's name, or for a recipe not yet learned
     * only what kind of thing it makes ("Undiscovered statue").
     */
    protected rowLabel(row: RecipeRow): string {
        if (row.known) return this.outputLabel(row.recipe);
        return this.t('story.crafting.row.undiscovered', { category: this.t(`story.crafting.kind.${row.category}`) });
    }

    /** An undiscovered row's state: what kind of thing teaches it. */
    private lockedState(recipe: CraftRecipeDef): string {
        switch (recipe.taughtBy?.kind) {
            case 'rank':
                return this.t('story.crafting.row.locked-rank');
            case 'beat':
                return this.t('story.crafting.row.locked-story');
            case undefined:
                return this.t('story.crafting.row.locked');
        }
    }

    /** Why Craft refuses an undiscovered recipe. */
    private lockedReason(recipe: CraftRecipeDef): string {
        switch (recipe.taughtBy?.kind) {
            case 'rank':
                return this.t('story.crafting.why.locked-rank', { rank: rankName(recipe.taughtBy.tier) });
            case 'beat':
                return this.t('story.crafting.why.locked-story');
            case undefined:
                return this.t('story.crafting.why.locked');
        }
    }

    /**
     * How an undiscovered recipe is learned: the rank that teaches it, the
     * story (never which beat), or a scroll from the shelf and the biomes
     * whose clears can teach it.
     */
    protected learnLine(recipe: CraftRecipeDef): string {
        switch (recipe.taughtBy?.kind) {
            case 'rank':
                return this.t('story.crafting.learn.rank', { rank: rankName(recipe.taughtBy.tier) });
            case 'beat':
                return this.t('story.crafting.learn.story');
        }
        const tags = recipe.themeTags ?? [];
        return tags.length > 0
            ? this.t('story.crafting.learn.scroll-haul', { biomes: this.biomeList(tags) })
            : this.t('story.crafting.source.scroll');
    }

    /** Where an ingredient or a tool comes from, in one short line; empty when nothing supplies it. */
    private fromLine(itemId: string): string {
        const parts = materialSources(itemId).map(source => this.sourcePart(source));
        return parts.length > 0 ? this.t('story.crafting.from.line', { sources: parts.join('; ') }) : '';
    }

    private sourcePart(source: MaterialSource): string {
        switch (source.kind) {
            case 'craft':
                return this.t('story.crafting.from.craft', {
                    stations: source.stations.map(station => this.t(`story.crafting.station.${station}`)).join(', '),
                });
            case 'haul':
                return this.t('story.crafting.from.haul', { biomes: this.biomeList(source.tags) });
            case 'fishing':
                return this.t('story.crafting.from.fishing');
            case 'workshop':
                return this.t('story.crafting.from.workshop');
            case 'shop':
                return this.t('story.crafting.from.shop');
            case 'dungeon':
                return this.t('story.crafting.from.dungeon');
            case 'garden':
                return this.t('story.crafting.from.garden');
        }
    }

    /** Biome names, the first few and then "and N more". */
    private biomeList(tags: readonly ThemeTag[]): string {
        const names = tags.map(tag => this.t(`story.crafting.biome.${tag}`));
        if (names.length <= BIOMES_LISTED) return names.join(', ');
        return this.t('story.crafting.biomes-more', {
            list: names.slice(0, BIOMES_LISTED).join(', '),
            more: names.length - BIOMES_LISTED,
        });
    }

    /** The row's label: the output's name, with its count when a craft makes more than one. */
    protected outputLabel(recipe: CraftRecipeDef): string {
        const { output } = recipe;
        const name = this.outputName(recipe);
        return output.qty > 1 ? this.t('story.crafting.row.many', { item: name, qty: output.qty }) : name;
    }

    protected outputName(recipe: CraftRecipeDef): string {
        if (recipe.output.kind === 'level') return this.t('story.crafting.upgrade.name', { level: this.level() + 1 });
        return craftOutputName(recipe.id, (key, params) => this.t(key, params));
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set([...set, itemId]));
    }

    /** Every missing tool and every short input, in one or two sentences. */
    private shortfall(check: Craftability): string {
        const parts: string[] = [];
        if (check.missingTools.length > 0) {
            parts.push(
                this.t('story.crafting.why.tools', {
                    tools: check.missingTools.map(id => this.itemName(id)).join(', '),
                }),
            );
        }
        if (check.missingInputs.length > 0) {
            const items = check.missingInputs
                .map(input =>
                    this.t('story.crafting.why.short-item', {
                        item: this.itemName(input.itemId),
                        have: input.have,
                        need: input.need,
                    }),
                )
                .join(', ');
            parts.push(this.t('story.crafting.why.short', { items }));
        }
        return parts.join(' ');
    }

    /**
     * Craft the selected recipe. A refused press says why in the live region
     * as well as under the button, because a screen reader is not on the
     * reason line when it presses.
     */
    protected async craft(): Promise<void> {
        if (this.busy()) return;
        const row = this.selected();
        if (!row || !this.canCraft()) {
            this.announcement.set(this.refusalReason());
            return;
        }
        this.busy.set(true);
        // Cleared first, so the same sentence twice in a row is two
        // announcements: the craft's own awaits render the empty state.
        this.announcement.set('');
        try {
            const count = this.count();
            const result = await this.crafting.craftRecipe(row.recipe, count > 1 ? { interactive: true, count } : { interactive: true });
            await this.refreshCounts();
            this.announcement.set(this.resultSentence(result));
        } catch (error) {
            this.crashReports.reportRejection('crafting-dialog')(error);
            this.announcement.set(this.t('story.crafting.error'));
        } finally {
            this.busy.set(false);
        }
    }

    private resultSentence(result: CraftResult): string {
        if (result.ok) {
            const output = result.recipe.output;
            if (result.delivery === 'level') return this.t(DELIVERED.level, { level: this.level() });
            return this.t(DELIVERED[result.delivery], { item: this.outputName(result.recipe), qty: output.qty * result.count });
        }
        switch (result.reason) {
            case 'not-known':
                return this.t('story.crafting.why.locked');
            case 'short':
                return result.craftability ? this.shortfall(result.craftability) : this.t('story.crafting.error');
            case 'level':
                return this.t('story.crafting.why.level', { level: result.recipe ? craftLevelOf(result.recipe) : this.maxLevel });
            case 'owned':
                return this.t('story.crafting.refused.owned', {
                    item: result.recipe ? this.outputName(result.recipe) : '',
                });
            case 'home-full':
                return this.t('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares });
            case 'unknown':
                return this.t('story.crafting.refused.unknown');
        }
    }
}
