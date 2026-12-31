import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, afterRenderEffect, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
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
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { manyQuestion } from '../../../../../core/services/dialog/many-question';
import { SaveService } from '../../../../../core/services/save/save.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective, LibGameChoiceDirective, LibGameRadioDirective, LibGameScrollStripComponent, LibGameStepperComponent } from '@singularity/ngx-ui';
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

/** One place a short material comes from, as its "Get it" line draws it. */
type FromPart =
    | { readonly kind: 'text'; readonly text: string }
    /** Made at a station: a button that goes to the recipe. */
    | { readonly kind: 'recipe'; readonly text: string; readonly recipeId: string };

/** One have/need line of the detail pane; `from` is where a short input comes from. */
interface NeedLine {
    itemId: string;
    name: string;
    have: number;
    need: number;
    short: boolean;
    from: readonly FromPart[];
}

/** One tool line of the detail pane; `from` is where a missing tool comes from. */
interface ToolLine {
    itemId: string;
    name: string;
    owned: boolean;
    from: readonly FromPart[];
}

/**
 * Under this much height (the panel's own px) the list and the recipe no
 * longer fit one above or beside the other: a 200% text size, mostly. Then
 * the panel is one scrolling column, the list first and the recipe under it.
 * Stacked, on a panel this narrow, they need twice the height.
 */
const CRAMPED_HEIGHT = 170;
const CRAMPED_STACKED_HEIGHT = 340;
const STACKED_WIDTH = 400;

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
 * Two deliberate presses, so a mis-tap never spends materials, and a held A,
 * Enter or Space counts as one (`DialogService.ignoreHeldConfirm`): it neither
 * runs on into Craft nor crafts twice. Left/Right leave the list through the
 * directive's hand-off to the dialog walk. Several at once ask first
 * (`manyQuestion`).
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
 * - The amount picker is ngx-ui's stepper, on one row with Craft. Its top is
 *   `craftCountLimit`: the inputs on hand, one stack of the output, and the
 *   room `grantDestination` finds. One craft is always offered, because an
 *   output with no room is owed, never lost.
 * - A short input or a missing tool names where it comes from
 *   (`materialSources`): a station (a button that goes to that recipe), a haul
 *   biome, the pond, a shelf, the garden. The kind of place, never a dungeon's
 *   name (owner 2026-12-23).
 *
 * ## What scrolls (owner 2026-12-23)
 *
 * The recipe list and the right side each scroll on their own, with a bar of
 * their own, and the amount and Craft stay under the right side. This is the
 * one chooser that scrolls instead of paging (doc 29 §8a), so the list is
 * `pageSize="all"`. Both halves take what the frame has left: the frame's
 * height is stated, and nothing in here states another. The old fixed
 * `.layout` height plus the filter row came to 8px more than the frame gives,
 * and the frame of a `scroll="none"` dialog cuts what does not fit.
 *
 * `--pmd-scroll-shell-bleed` is 0 on the panel. The frame hands it down for a
 * shell at the frame's own edge; the two here are not, and inheriting it put
 * the right side's bar 16px outside the panel, where the frame cuts it.
 *
 * On a panel too short for both halves (`cramped`, a 200% text size) the
 * panel itself is one scrolling column.
 *
 * The mouse chooses with a click, never by passing over a row: Craft is on
 * the other side of the list, so a pointer on its way there crossed other
 * rows and changed the recipe, and a turned wheel ran through them all.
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
        LibGameButtonDirective, LibGameChoiceDirective, LibGameRadioDirective,
        LibGameScrollStripComponent, LibGameStepperComponent,
        NgTemplateOutlet,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        ItemIconComponent,
    ],
    template: `
        <!-- What a recipe makes. An undiscovered one is a silhouette: the
             shape, never the name. -->
        <ng-template #thumb let-row let-lazy="lazy">
            <span class="thumb" [class.silhouette]="!row.known" aria-hidden="true">
                @if (pictureOf(row); as picture) {
                <img class="art" alt="" [src]="picture" [attr.loading]="lazy ? 'lazy' : null" (error)="iconFailed(row.recipe.output.id)" />
                } @else if (hasIcon(iconOf(row))) {
                <app-item-icon class="art" [itemId]="iconOf(row)" [lazy]="!!lazy" (failed)="iconFailed(iconOf(row))" />
                } @else { ? }
            </span>
        </ng-template>
        <!-- A picture, or its question mark: a material's or a tool's. -->
        <ng-template #itemThumb let-itemId>
            <span class="thumb" aria-hidden="true">
                @if (hasIcon(itemId)) {
                <app-item-icon class="art" [itemId]="itemId" (failed)="iconFailed(itemId)" />
                } @else { ? }
            </span>
        </ng-template>
        <!-- Where a short material or a missing tool comes from, in one running
             line; "craft it under ..." is a button that goes to the recipe.
             Each part ends on its own last character, so the semicolon after
             it stands against it. -->
        <ng-template #from let-line let-nameId="nameId">
            @if (line.from.length > 0) {
            <p class="from">{{ fromLead() }}
                @for (part of line.from; track $index) {
                <span class="part">@if (part.kind === 'recipe') {<button
                    type="button"
                    libGameBtn variant="secondary" class="to-recipe"
                    [attr.aria-describedby]="nameId"
                    (click)="goToRecipe(part.recipeId)">{{ part.text }}</button>} @else {{{ part.text }}}{{ $last ? '' : '; ' }}</span>
                }
            </p>
            }
        </ng-template>
        <app-pmd-dialog-frame [label]="t('story.crafting.title')" scroll="none" fillBody="rest">
            <div class="heading-line" pmdDialogHeader data-pmd-frame-split>
                <h2 class="title">{{ t('story.crafting.title') }}</h2>
                <p class="table-level">{{ t('story.crafting.level', { level: level(), max: maxLevel }) }}</p>
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="tabs"
                    overflow="scroll"
                    [tabs]="tabs"
                    [selected]="station()"
                    (selectedChange)="selectStation($event)"
                    [ariaLabel]="t('story.crafting.stations')" />
            </div>

            <div
                #panel
                class="tab-panel"
                [class.cramped]="cramped()"
                role="tabpanel"
                [id]="strip.panelId(station())"
                [attr.aria-labelledby]="strip.tabId(station())">
                <app-pmd-scroll-shell class="stage-shell" fill>
                <div class="stage" [appPmdDialogScroll]="cramped()">
                @if (categories().length > 2) {
                <!-- A radio row: Up/Down step over it in one press, and
                     Left/Right (or the d-pad) move the choice, as in Settings.
                     One line on every screen: a narrow one swipes it. -->
                <lib-game-scroll-strip class="filter-strip" [prevLabel]="t('scroll_strip.back')" [nextLabel]="t('scroll_strip.on')">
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
                </lib-game-scroll-strip>
                }
                <div class="layout">
                    <div class="pane">
                        @if (rows().length === 0) {
                        <p class="empty">{{ t('story.crafting.empty') }}</p>
                        }
                        <!-- Every row takes focus itself, so its bar is no
                             stop of its own: it drags and pages for a pointer. -->
                        <app-pmd-scroll-shell fill [barStop]="false">
                        <div class="recipe-scroll" appPmdDialogScroll [attr.aria-labelledby]="strip.tabId(station())">
                        <ul
                            class="recipes"
                            [appPmdCursorList]="rows()"
                            pageSize="all"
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
                                    (focus)="list.pointTo(slot.index)"
                                    (click)="pick(list, slot.index)">
                                    <ng-container [ngTemplateOutlet]="thumb" [ngTemplateOutletContext]="{ $implicit: row, lazy: true }" />
                                    <span class="recipe-name">{{ rowLabel(row) }}</span>
                                    <span class="recipe-state">{{ rowState(row) }}</span>
                                </button>
                            </li>
                            }
                        </ul>
                        </div>
                        </app-pmd-scroll-shell>
                    </div>

                    <section class="detail" [attr.aria-labelledby]="selected() ? detailId : null">
                        <!-- What it needs scrolls; the amount and Craft stay put
                             under it, so they are never below the fold. -->
                        <app-pmd-scroll-shell class="about" fill>
                        <div class="about-body" #about [appPmdDialogScroll]="!cramped()" [attr.aria-labelledby]="selected() ? detailId : null">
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
                            @for (line of needLines(); track line.itemId) { @let nameId = detailId + '-' + line.itemId;
                            <li class="need" [class.short]="line.short">
                                <ng-container [ngTemplateOutlet]="itemThumb" [ngTemplateOutletContext]="{ $implicit: line.itemId }" />
                                <span class="need-name" [id]="nameId">{{ line.name }}</span>
                                <span class="need-count">
                                    {{ t('story.crafting.have-need', { have: line.have, need: line.need }) }}
                                </span>
                                @if (line.short) {
                                <span class="need-flag">{{ t('story.crafting.short') }}</span>
                                }
                                <ng-container [ngTemplateOutlet]="from" [ngTemplateOutletContext]="{ $implicit: line, nameId: nameId }" />
                            </li>
                            }
                        </ul>
                        <h4 class="heading">{{ t('story.crafting.tools') }}</h4>
                        <ul class="needs">
                            @for (line of toolLines(); track line.itemId) { @let nameId = detailId + '-' + line.itemId;
                            <li class="need" [class.short]="!line.owned">
                                <ng-container [ngTemplateOutlet]="itemThumb" [ngTemplateOutletContext]="{ $implicit: line.itemId }" />
                                <span class="need-name" [id]="nameId">{{ line.name }}</span>
                                <span class="need-flag">
                                    {{ line.owned ? t('story.crafting.tool.owned') : t('story.crafting.tool.missing') }}
                                </span>
                                <ng-container [ngTemplateOutlet]="from" [ngTemplateOutletContext]="{ $implicit: line, nameId: nameId }" />
                            </li>
                            } @empty {
                            <li class="need none">{{ t('story.crafting.tool.none') }}</li>
                            }
                        </ul>
                        }
                        </div>
                        </app-pmd-scroll-shell>
                        <div class="actions">
                        <!-- One row: how many, and Craft. -->
                        <div class="make">
                        @if (selected(); as row) {
                        @if (row.known && row.recipe.output.kind !== 'accessory' && !row.upgradesTo) {
                        <div class="amount">
                            <span class="amount-label" aria-hidden="true">{{ t('story.crafting.amount.label') }}</span>
                            <lib-game-stepper
                                class="stepper"
                                [value]="count()"
                                (valueChange)="setCount($event)"
                                [min]="1"
                                [max]="maxCount()"
                                [label]="t('story.crafting.amount.label')"
                                [decreaseLabel]="t('story.crafting.amount.less')"
                                [increaseLabel]="t('story.crafting.amount.more')"
                                [spinbuttonAttrs]="stepperAttrs" />
                            <!-- Said when the buttons change it: the number itself is not in focus then. -->
                            <span class="sr-only" aria-live="polite">{{ count() }}</span>
                        </div>
                        }
                        }
                        <!-- aria-disabled, never [disabled]: a refused Craft
                             stays focusable, so a keyboard or screen-reader
                             user reaches it and hears why (4.1.2). -->
                        <button
                            #craftButton
                            type="button"
                            libGameBtn class="craft"
                            [attr.aria-disabled]="canCraft() ? null : 'true'"
                            [attr.aria-describedby]="whyId"
                            (click)="craft()">
                            {{ selected()?.upgradesTo ? t('story.crafting.upgrade.action') : count() > 1 ? t('story.crafting.craft-many', { count: count() }) : t('story.crafting.craft') }}
                        </button>
                        </div>
                        <div class="said">
                            <p class="amount-note">{{ amountNote() }}</p>
                            <p class="why" [id]="whyId">{{ refusalReason() }}</p>
                            <!-- A refused Craft says the line above it: heard, not drawn twice. -->
                            <p class="announce" role="status" aria-live="polite" aria-atomic="true"
                                [class.sr-only]="announcement() === refusalReason()">{{ announcement() }}</p>
                        </div>
                        </div>
                    </section>
                </div>
                </div>
                </app-pmd-scroll-shell>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The whole room the screen has, up to these. The height is
               stated, so nothing inside has to be: every part below takes
               what is left of it. */
            app-pmd-dialog-frame {
                width: 760px;
                height: 460px;
                --pmd-frame-fill-body-min: min(170px, calc(100% - var(--pmd-frame-pin-h) - var(--ui-space-4)));
                --craft-body: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                --craft-note: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* The title, the table's level and the trades: one line where
               there is width for it. */
            .heading-line {
                display: flex;
                align-items: center;
                gap: 2px var(--ui-space-5);
                min-width: 0;
                /* A phone's pinned title row pads itself until one line is as
                   tall as the X. This row holds the tabs, which are that tall. */
                line-height: var(--pmd-frame-close-size, 1.2);
            }

            .title {
                flex: none;
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .table-level {
                flex: none;
                margin: 0;
                font-size: var(--craft-note);
                line-height: 1.2;
            }

            .tabs {
                flex: 1 1 0;
                min-width: 0;
            }

            /* The size container the stacked layout below asks, so the
               question is about the pane and not the window. */
            .tab-panel {
                container-type: size;
                display: flex;
                flex: 1 1 0;
                min-width: 0;
                min-height: 0;
                --pmd-scroll-shell-bleed: 0px;
            }

            .stage {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-3);
            }

            .filter-strip {
                flex: none;
                font-size: var(--craft-note);
                line-height: 1.2;
            }

            .filters {
                display: flex;
                flex: none;
                gap: var(--ui-space-4);
            }

            .filter {
                flex: none;
                padding: 0 var(--ui-space-3);
                white-space: nowrap;
            }

            .layout {
                display: flex;
                flex: 1 1 0;
                gap: var(--ui-space-5);
                min-height: 0;
            }

            .pane,
            .detail {
                display: flex;
                flex-direction: column;
                min-width: 0;
                min-height: 0;
            }

            .pane {
                flex: 5 1 0;
            }

            .detail {
                flex: 6 1 0;
                gap: var(--ui-space-3);
            }

            .recipes {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* The list scrolls, so a long name takes a second line; nothing is cut. */
            .row {
                padding-bottom: 2px;
            }

            .recipe {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 0 var(--ui-space-4);
                box-sizing: border-box;
                width: 100%;
                min-height: 26px;
                padding: var(--lib-game-ring-clearance) var(--ui-space-4);
                text-align: left;
                font-size: var(--craft-body);
                line-height: 1.2;
            }

            .row.pmd-cursor-active .recipe {
                border-color: var(--pmd-gold);
                background: rgb(255 215 106 / 0.16);
            }

            .recipe-name {
                /* Never less than this: a long state goes under it instead. */
                flex: 1 1 7em;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .recipe.upgrade .recipe-name {
                color: var(--pmd-gold);
            }

            .recipe-state {
                flex: 0 1 auto;
                min-width: 0;
                margin-inline-start: auto;
                font-size: var(--craft-note);
                line-height: 1.2;
                text-align: end;
                opacity: 0.75;
            }

            .recipe.ready .recipe-state {
                color: var(--pmd-ok);
                opacity: 1;
            }

            /* Said in words by rowState(); the color is the second signal. */
            .recipe.locked .recipe-state {
                color: var(--pmd-info);
                opacity: 1;
            }

            .recipe.locked .recipe-name {
                opacity: 0.75;
            }

            .thumb {
                display: flex;
                align-items: center;
                justify-content: center;
                flex: none;
                width: var(--craft-thumb, 18px);
                height: var(--craft-thumb, 18px);
                font-size: var(--craft-body);
                line-height: 1;
            }

            .thumb .art {
                width: 100%;
                height: 100%;
            }

            /* The shape of an undiscovered output, with nothing of its look. */
            .thumb.silhouette .art {
                filter: brightness(0);
                opacity: 0.6;
            }

            .about {
                flex: 1 1 0;
                min-height: 0;
            }

            .about-body {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-3);
            }

            .recipe-scroll,
            .about-body {
                overflow-y: auto;
                /* A finger's drag here is this box's; at its end the phone's
                   own column takes over. */
                touch-action: pan-y;
            }

            /* The chosen piece, on the card the Wares shop puts its own on. */
            .output {
                --craft-thumb: 52px;
                display: flex;
                align-items: center;
                gap: var(--ui-space-5);
                padding: var(--ui-space-3) var(--ui-space-4);
                border: 1px solid rgb(255 215 106 / 0.45);
                border-radius: var(--ui-radius-md);
                background: linear-gradient(135deg, rgb(255 215 106 / 0.16), rgb(74 104 190 / 0.2) 60%);
            }

            .output .thumb {
                box-sizing: border-box;
                padding: 4px;
                border-radius: 5px;
                background: radial-gradient(circle at 50% 40%, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0.04));
                font-size: calc(20px * var(--ui-font-scale, 1));
            }

            .output-lines {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }

            .output-name {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.2;
                overflow-wrap: anywhere;
            }

            .output-qty,
            .source,
            .why,
            .empty,
            .announce,
            .amount-note {
                margin: 0;
                font-size: var(--craft-note);
                line-height: 1.25;
            }

            .source {
                color: var(--pmd-info);
            }

            .heading {
                margin: 2px 0 0;
                font-size: var(--craft-note);
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .needs {
                display: flex;
                flex-direction: column;
                gap: 3px;
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* Picture, name, count; under them, where to get it. */
            .need {
                display: grid;
                grid-template-columns: auto minmax(0, 1fr) auto auto;
                align-items: center;
                gap: 2px var(--ui-space-4);
                padding: 4px var(--ui-space-4);
                border-radius: var(--ui-radius-sm);
                background: rgb(255 255 255 / 0.06);
                font-size: var(--craft-body);
                line-height: 1.25;
            }

            .need.none {
                display: block;
                opacity: 0.75;
            }

            .need-name {
                overflow-wrap: anywhere;
            }

            .need-flag {
                font-size: var(--craft-note);
            }

            .need.short .need-flag,
            .need.short .need-count {
                color: var(--pmd-warn);
            }

            .from {
                grid-column: 2 / -1;
                margin: 0;
                font-size: var(--craft-note);
                line-height: 1.35;
                color: var(--pmd-info);
            }

            /* In the words, so it is as tall as them for a mouse; a finger
               gets ngx-ui's touch floor. */
            .to-recipe {
                --lib-game-btn-min-height: var(--ui-target-min);
                --lib-game-btn-padding: 1px var(--lib-game-ring-clearance);
                vertical-align: middle;
                font-size: inherit;
                line-height: 1.2;
            }

            .actions {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
                flex: none;
                padding-top: var(--ui-space-3);
                border-top: 1px solid var(--pmd-hairline, rgb(255 255 255 / 0.18));
            }

            .make {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-5);
            }

            .amount {
                display: flex;
                flex: none;
                align-items: center;
                gap: var(--ui-space-3);
                font-size: var(--craft-body);
                line-height: 1.2;
            }

            .amount-label {
                font-size: var(--craft-note);
            }

            /* As wide as its words, down to a size that still reads as THE
               button, and as tall as the stepper beside it (ngx-ui's own
               24px, and its touch floor under a finger). */
            .craft {
                flex: none;
                box-sizing: border-box;
                min-width: 84px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                --lib-game-btn-min-height: 24px;
                --lib-game-btn-padding: 1px var(--ui-space-5);
            }

            /* Under a finger the stepper is 1.75 of its text, or 44 real px. */
            @media (pointer: coarse) {
                .craft {
                    --lib-game-btn-min-height: calc(1.75 * var(--craft-body));
                }
            }

            /* Room for a reason and the last result, so neither moves the
               Craft button when it comes or goes. */
            .said {
                min-height: calc(2.5 * var(--craft-note));
            }

            .amount-note {
                opacity: 0.85;
            }

            .why {
                color: var(--pmd-warn);
            }

            .announce {
                color: var(--pmd-ok);
            }

            /* A phone held upright: the list above, the recipe under it. */
            @container (max-width: 400px) {
                .layout {
                    flex-direction: column;
                }

                .pane {
                    flex: 2 1 0;
                }

                .detail {
                    flex: 3 1 0;
                }
            }

            /* A phone on its side: the height goes to the materials. The filter
               stands over the list alone, the piece is one line, and why
               Craft refuses is said beside it, not under it. */
            @media (max-height: 500px) {
                @container (min-width: 401px) {
                    .tab-panel:not(.cramped) .stage {
                        display: grid;
                        grid-template: auto minmax(0, 1fr) / minmax(0, 2fr) minmax(0, 3fr);
                        column-gap: var(--ui-space-5);
                    }

                    .tab-panel:not(.cramped) .layout {
                        display: contents;
                    }

                    .tab-panel:not(.cramped) .pane {
                        grid-area: 2 / 1;
                    }

                    .tab-panel:not(.cramped) .detail {
                        grid-area: 1 / 2 / 3 / 3;
                        gap: var(--ui-space-2);
                    }

                    .tab-panel:not(.cramped) .about-body {
                        gap: 3px;
                    }

                    .tab-panel:not(.cramped) .need {
                        padding-block: 2px;
                        gap: 0 var(--ui-space-4);
                    }

                    .output {
                        --craft-thumb: 20px;
                        padding-block: 1px;
                    }

                    .output .thumb {
                        padding: 0;
                    }

                    .output-lines {
                        flex-direction: row;
                        align-items: baseline;
                        gap: var(--ui-space-4);
                    }

                    .output-name {
                        flex: none;
                    }

                    .tab-panel:not(.cramped) .actions {
                        flex-flow: row wrap;
                        align-items: center;
                        gap: var(--ui-space-2) var(--ui-space-4);
                        padding-top: var(--ui-space-2);
                    }

                    .tab-panel:not(.cramped) .make {
                        flex: none;
                        gap: var(--ui-space-4);
                    }

                    .tab-panel:not(.cramped) .said {
                        flex: 1 1 130px;
                        min-height: 0;
                    }

                    /* The stepper says it to a screen reader. */
                    .tab-panel:not(.cramped) .amount-label {
                        display: none;
                    }

                    .tab-panel:not(.cramped) .craft {
                        min-width: 64px;
                    }
                }
            }

            /* Too short for both: the panel scrolls, a screenful of list and
               then the whole recipe. The amount and Craft ride its foot. */
            .cramped .stage {
                overflow-y: auto;
                /* What takes focus stops above that foot, never under it. */
                scroll-padding-block-end: 40px;
            }

            .cramped .layout {
                flex: none;
                flex-direction: column;
            }

            .cramped .pane {
                flex: none;
                height: max(84px, calc(100cqh - 34px));
            }

            .cramped .detail,
            .cramped .about {
                flex: none;
            }

            .cramped .about-body {
                overflow-y: visible;
            }

            .cramped .make {
                position: sticky;
                bottom: 0;
                z-index: 1;
                padding-block: 2px;
                background: rgb(18 28 58);
            }

            .cramped .actions {
                display: contents;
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
    private readonly dialogs = inject(DialogService);
    private readonly injector = inject(Injector);

    private readonly list = viewChild<PmdCursorListDirective<RecipeRow>>(PmdCursorListDirective);
    private readonly craftButton = viewChild<ElementRef<HTMLButtonElement>>('craftButton');

    private readonly about = viewChild<ElementRef<HTMLElement>>('about');
    private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

    /** The panel is too short for the list and the recipe at once (`CRAMPED_HEIGHT`). */
    protected readonly cramped = signal(false);

    /**
     * Up and Down stay the window's walk on the number, as on the buttons
     * beside it: a controller coming up from Craft passes the amount, it is
     * not caught by it. These keys change it.
     */
    protected readonly stepperAttrs = { 'aria-keyshortcuts': 'PageUp PageDown Home End' } as const;

    private static seq = 0;
    private readonly uid = ++CraftingDialogComponent.seq;
    protected readonly detailId = `crafting-${this.uid}-output`;
    protected readonly whyId = `crafting-${this.uid}-why`;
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
            return { itemId, name: this.itemName(itemId), have, need, short, from: short ? this.fromParts(itemId) : [] };
        });
    });

    protected readonly toolLines = computed<readonly ToolLine[]>(() => {
        const row = this.selected();
        if (!row) return [];
        const counts = this.counts();
        return (row.recipe.tools ?? []).map(itemId => {
            const owned = (counts?.get(itemId) ?? 0) > 0;
            return { itemId, name: this.itemName(itemId), owned, from: owned ? [] : this.fromParts(itemId) };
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
        // The panel's box is the frame's to give, never its content's, so
        // answering it cannot change it. Absent in jsdom, which lays nothing out.
        if (typeof ResizeObserver !== 'undefined') {
            const watch = new ResizeObserver(() => this.measurePanel());
            afterNextRender(() => watch.observe(this.panel().nativeElement));
            inject(DestroyRef).onDestroy(() => watch.disconnect());
        }
    }

    private measurePanel(): void {
        const { clientWidth, clientHeight } = this.panel().nativeElement;
        if (clientHeight === 0) return;
        this.cramped.set(clientHeight < (clientWidth <= STACKED_WIDTH ? CRAMPED_STACKED_HEIGHT : CRAMPED_HEIGHT));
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

    protected setCount(count: number): void {
        this.quantity.set(count);
    }

    /** A row pressed: select it and put the player on Craft. */
    protected pick(list: { pointTo(i: number): void }, index: number): void {
        list.pointTo(index);
        this.craftButton()?.nativeElement.focus();
        this.dialogs.ignoreHeldConfirm();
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

    /** "Get it:", the words every source line starts with. */
    protected fromLead(): string {
        return this.t('story.crafting.from.line', { sources: '' }).trim();
    }

    /** Where an ingredient or a tool comes from; empty when nothing supplies it. */
    private fromParts(itemId: string): readonly FromPart[] {
        return materialSources(itemId).map(source =>
            source.kind === 'craft'
                ? { kind: 'recipe', text: this.sourceText(source), recipeId: this.recipeMaking(itemId) }
                : { kind: 'text', text: this.sourceText(source) },
        );
    }

    private sourceText(source: MaterialSource): string {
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
            case 'wares':
                return this.t('story.crafting.from.wares');
            case 'dungeon':
                return this.t('story.crafting.from.dungeon');
            case 'garden':
                return this.t('story.crafting.from.garden');
        }
    }

    /** The recipe that makes a craftable item: a known one before one still to learn. */
    private recipeMaking(itemId: string): string {
        const known = this.crafting.known();
        const makes = offeredCraftRecipes().filter(recipe => recipe.output.kind === 'item' && recipe.output.id === itemId);
        return (makes.find(recipe => known.has(recipe.id)) ?? makes[0]).id;
    }

    /** Go to the recipe that makes a material: its station, every category, focus on its row. */
    protected goToRecipe(recipeId: string): void {
        const recipe = offeredCraftRecipes().find(row => row.id === recipeId);
        if (!recipe) return;
        this.dialogs.ignoreHeldConfirm();
        this.station.set(recipe.station);
        this.category.set('all');
        // The pressed button goes with the recipe it was part of, so focus
        // moves once the new list is standing.
        afterNextRender(() => {
            const list = this.list();
            list?.pointTo(this.rows().findIndex(row => row.recipe.id === recipeId));
            list?.focusCursor();
        }, { injector: this.injector });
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
        // Focus stays on Craft: each craft takes its own press.
        this.dialogs.ignoreHeldConfirm();
        const count = this.count();
        if (count > 1) {
            const { inputs, output } = row.recipe;
            const used = inputs.reduce((all, { qty }) => all + qty, 0) * count;
            const sure = await this.dialogs.confirm(
                manyQuestion((key, params) => this.t(key, params), { way: 'craft', count: output.qty * count, item: this.outputName(row.recipe), used }),
            );
            if (!sure || this.busy()) return;
        }
        this.busy.set(true);
        // Cleared first, so the same sentence twice in a row is two
        // announcements: the craft's own awaits render the empty state.
        this.announcement.set('');
        try {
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
