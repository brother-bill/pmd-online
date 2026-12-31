import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { describeExclusiveEffectOnly } from '../../../../../shared/config/exclusive-items/exclusive-effect-text';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { craftCounts } from '../../../../../shared/lib/craft-resolver/craft-resolver';
import { exclusiveWhoLine } from '../../../../../shared/lib/items/exclusive-item-who';
import { EXCLUSIVE_BAG_KEYS, exclusiveHelpsLine } from '../../../../../shared/lib/items/exclusive-team-helps';
import { exclusiveItemHelps } from '../../../../../shared/lib/items/exclusive-item-helps';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { manyQuestion } from '../../../../../core/services/dialog/many-question';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { exclusiveHoldings, offeredSwaps, swapHelpsTeam, swapPlan } from '../../../lib/swap-shop/swap-shop';
import type { SwapRecipe } from '../../../lib/swap-shop/swap-shop';
import { SwapShopService } from '../../../services/swap-shop/swap-shop.service';
import type { SwapDelivery, SwapResult } from '../../../services/swap-shop/swap-shop.service';

/** The two lists: swaps of named items, and the single 3★ items any five buy. */
export type SwapShopTab = 'named' | 'any';

/** One line of what a named swap takes. */
interface InputLine {
    itemId: string;
    name: string;
    held: boolean;
}

/** One exclusive item the player holds, and how many copies are chosen to pay an any-five swap. */
interface PayLine {
    itemId: string;
    name: string;
    held: number;
    chosen: number;
}

/** Each star count's words ("2★ (two stars)"), never the glyphs alone (WCAG 1.4.1). */
const STARS_KEY: Readonly<Record<1 | 2 | 3, string>> = {
    1: 'story.swapshop.stars.1',
    2: 'story.swapshop.stars.2',
    3: 'story.swapshop.stars.3',
};

/** The live-region sentence for each place a swapped item can land. */
const DELIVERED: Readonly<Record<SwapDelivery, string>> = {
    bag: 'story.swapshop.announce.bag',
    delivered: 'story.swapshop.announce.bag',
    storage: 'story.swapshop.announce.storage',
    owed: 'story.swapshop.announce.owed',
    declined: 'story.swapshop.announce.declined',
};

/**
 * Croagunk's Swap Shop (doc 88 §5, §8 EX-2b, #7092): exclusive items in, a
 * rarer one out, with Explorers of Sky's recipes and nothing else to pay
 * (doc 88 §9 Q4).
 *
 * Two tabs:
 * - **Swaps**: the named swaps (two 1★ items for a 2★, those two and the 2★
 *   for a 3★) whose inputs the player holds at least one of, so the list is
 *   what the bag and storage can work towards, not all 266.
 * - **Any five**: every single 3★ item that helps a Pokémon on the current
 *   team (doc 88 §5), each bought with any five exclusive items the player
 *   picks, copy by copy.
 *
 * Items count from the bag and storage together, as EoS's counter lists
 * them (`swap-shop.ts`). The swap itself is `SwapShopService`, which owes
 * the item before the inputs leave.
 *
 * ## Controls: the crafting dialog's model (doc 29 §7a)
 *
 * A mouse passing over a row selects nothing (`pick`).
 *
 * The list is an `appPmdCursorList` of one button per row: moving the cursor
 * shows the row in the detail pane, pressing it moves focus to Swap, and
 * pressing Swap asks (`manyQuestion`: two or five exclusive items go for
 * good) and swaps on Yes. A held A, Enter or Space counts as one press
 * (`DialogService.ignoreHeldConfirm`): it neither runs on into Swap nor
 * answers the question. The any-five picker's
 * buttons, and Swap, sit outside the list in the dialog walk.
 *
 * ## WCAG 2.2 AA
 *
 * - Stars are words as well as glyphs ("2★ (two stars)"), and held or
 *   missing is a word on each input line, never color alone (1.4.1).
 * - Swap and the picker's ends are `aria-disabled` with a visible reason,
 *   never a bare `disabled`, so they stay reachable and say why (4.1.2).
 * - The live region is always rendered, outside every `@if`.
 *
 * Screen space (a CDK pane): real px, and every text states its line box.
 */
@Component({
    selector: 'app-swap-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        ItemIconComponent,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.swapshop.title')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.swapshop.title') }}</h2>
            <p class="lede" pmdDialogHeader>{{ t('story.swapshop.lede') }}</p>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="selectTab($event)"
                [ariaLabel]="t('story.swapshop.tabs')" />

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                <div class="layout">
                    <div class="pane">
                        @if (loaded() && rows().length === 0) {
                        <p class="empty">{{ t(tab() === 'named' ? 'story.swapshop.empty.named' : 'story.swapshop.empty.any') }}</p>
                        }
                        <ul
                            class="swaps"
                            [appPmdCursorList]="rows()"
                            pageSize="auto"
                            #list="appPmdCursorList"
                            [ariaLabel]="t(tab() === 'named' ? 'story.swapshop.list.named' : 'story.swapshop.list.any')">
                            @for (slot of list.window(); track slot.item.outputId) { @let row = slot.item;
                            <li class="row" [appPmdCursorRow]="slot">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="swap-row"
                                    [attr.aria-current]="slot.active ? 'true' : null"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (focus)="list.pointTo(slot.index)"
                                    (click)="pick(list, slot.index)">
                                    <span class="swap-name">{{ itemName(row.outputId) }}</span>
                                    <span class="swap-state">{{ rowState(row) }}</span>
                                </button>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="list" />
                    </div>

                    <section class="detail" [attr.aria-labelledby]="selected() ? detailId : null">
                        <!-- The dialog's one prose region beside its windowed
                             list (dialog-scroll-ownership.spec.ts): the any-five
                             picker can list more items than the pane holds.
                             Swap and its reason stay below it, never scrolled
                             out of view. -->
                        <app-pmd-scroll-shell class="detail-shell">
                        <div
                            class="detail-scroll"
                            role="region"
                            [attr.aria-labelledby]="detailId"
                            appAutoScrollOverflow
                            autoScrollAxis="y"
                            appPmdDialogScroll>
                        @if (selected(); as row) {
                        <div class="output">
                            <span class="thumb" aria-hidden="true">
                                @if (hasIcon(row.outputId)) {
                                <app-item-icon class="art" [itemId]="row.outputId" (failed)="iconFailed(row.outputId)" />
                                }
                            </span>
                            <span class="output-lines">
                                <h3 class="output-name" [id]="detailId">{{ itemName(row.outputId) }}</h3>
                                <span class="stars">{{ t(starsKey[row.output.stars]) }}</span>
                            </span>
                        </div>
                        @if (row.kind === 'named') {
                        <h4 class="heading">{{ t('story.swapshop.takes') }}</h4>
                        <ul class="lines">
                            @for (line of inputLines(); track line.itemId) {
                            <li class="line" [class.short]="!line.held">
                                <span class="line-name">{{ line.name }}</span>
                                <span class="line-flag">
                                    {{ t(line.held ? 'story.swapshop.held' : 'story.swapshop.missing') }}
                                </span>
                            </li>
                            }
                        </ul>
                        } @else {
                        <h4 class="heading" [id]="payId">{{ t('story.swapshop.any.pay', { need: row.count }) }}</h4>
                        <ul class="lines pay" [attr.aria-labelledby]="payId">
                            @for (line of payLines(); track line.itemId) {
                            <li class="line pay-line">
                                <span class="line-name">{{ line.name }}</span>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="step less"
                                    [attr.aria-label]="t('story.swapshop.any.less', { item: line.name })"
                                    [attr.aria-disabled]="line.chosen <= 0 ? 'true' : null"
                                    (click)="choose(line.itemId, -1)">
                                    -
                                </button>
                                <span class="pay-count">
                                    {{ t('story.swapshop.any.count', { chosen: line.chosen, held: line.held }) }}
                                </span>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="step more"
                                    [attr.aria-label]="t('story.swapshop.any.more', { item: line.name })"
                                    [attr.aria-disabled]="line.chosen >= line.held || chosenCount() >= row.count ? 'true' : null"
                                    (click)="choose(line.itemId, 1)">
                                    +
                                </button>
                            </li>
                            } @empty {
                            <li class="line none">{{ t('story.swapshop.any.none-held') }}</li>
                            }
                        </ul>
                        <p class="chosen" aria-live="polite">
                            {{ t('story.swapshop.any.chosen', { count: chosenCount(), need: row.count }) }}
                        </p>
                        }
                        <!-- What it needs first, then whom it helps and what it does. -->
                        <p class="helps">{{ helpsLine(row) }}</p>
                        <p class="who">{{ whoLine(row.outputId) }}</p>
                        <p class="effect">{{ t(worksFromBagKey) }} · <span lang="en">{{ effectLine(row.output) }}</span></p>
                        }
                        </div>
                        </app-pmd-scroll-shell>
                        <!-- aria-disabled, never [disabled]: a refused Swap
                             stays focusable and says why (4.1.2). -->
                        <button
                            #swapButton
                            type="button"
                            libGameBtn variant="secondary" class="swap"
                            [attr.aria-disabled]="canSwap() ? null : 'true'"
                            [attr.aria-describedby]="whyId"
                            (click)="swap()">
                            {{ t('story.swapshop.swap') }}
                        </button>
                        <p class="why" [id]="whyId">{{ refusalReason() }}</p>
                    </section>
                </div>
            </div>

            <p class="announce" pmdDialogFooter role="status" aria-live="polite" aria-atomic="true">{{ announcement() }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .lede {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .tabs {
                display: block;
                margin-bottom: 8px;
            }

            /* A column that may be shorter than the box below asks for: on a
               1280x720 desktop the title, lede and tabs leave the frame's body
               less than that, and the body clips (scroll="none"). The layout
               gives up the difference, so the list and the pane's scroll
               region shrink and Swap and its reason stay in view. */
            .tab-panel {
                container-type: inline-size;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }

            /* A definite box: the windowed list measures what is left of it. */
            .layout {
                display: flex;
                min-height: 0;
                gap: 12px;
                height: calc(340px * var(--ui-font-scale, 1));
                max-height: calc(52dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 50%;
                min-width: 0;
                min-height: 0;
            }

            .detail {
                display: flex;
                flex-direction: column;
                gap: 4px;
                flex: 1 1 50%;
                min-width: 0;
                min-height: 0;
                overflow: hidden;
            }

            /* The pane's scroll region takes what Swap and its reason leave.
               No bleed: the shell sits a level under the frame's body (the
               bulletin board's notes say why). */
            .detail-shell {
                --pmd-scroll-shell-bleed: 0px;
                flex: 1 1 auto;
                min-width: 0;
                min-height: 0;
            }

            /* The right padding keeps the held/missing words off the bar. */
            .detail-scroll {
                display: flex;
                flex-direction: column;
                gap: 4px;
                padding-right: 10px;
            }

            /* A phone: the list above, the detail under it. */
            @container (max-width: 400px) {
                .layout {
                    flex-direction: column;
                    height: calc(440px * var(--ui-font-scale, 1));
                    max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
                }

                .pane,
                .detail {
                    flex: 1 1 0;
                }
            }

            .swaps {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                margin-bottom: 4px;
            }

            /* Here, on .step and on .swap: a bare 32px beat the lib's touch
               floor, 44 CSS px under a finger (--ui-target-min). */
            .swap-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                box-sizing: border-box;
                width: 100%;
                min-height: max(var(--ui-target-min, 24px), 32px);
                padding: 6px 8px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .row.pmd-cursor-active .swap-row {
                border-color: var(--pmd-gold);
            }

            .swap-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .swap-state {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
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
            }

            .thumb .art {
                width: 40px;
                height: 40px;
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

            .stars,
            .helps,
            .who,
            .effect,
            .chosen,
            .why,
            .empty {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .stars {
                color: var(--pmd-gold);
            }

            .helps {
                color: var(--pmd-info);
            }

            .why {
                color: var(--pmd-warn);
                min-height: 1.3em;
            }

            .heading {
                margin: 4px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.85;
            }

            .lines {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .line {
                display: flex;
                align-items: center;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .pay-line {
                margin-bottom: 2px;
            }

            .line-name {
                flex: 1;
                min-width: 0;
            }

            .line-flag {
                color: var(--pmd-ok);
            }

            /* Said in words ("Missing"); the color is the second signal. */
            .line.short .line-flag {
                color: var(--pmd-warn);
            }

            .line.none {
                opacity: 0.75;
            }

            .pay-count {
                min-width: 4.5em;
                text-align: center;
            }

            /* Padding clears the 5px inset focus ring (dialog-focus-indicator.spec.ts). */
            .step {
                min-width: max(var(--ui-target-min, 24px), 32px);
                min-height: max(var(--ui-target-min, 24px), 32px);
                padding: 6px 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .step[aria-disabled='true'],
            .swap[aria-disabled='true'] {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .swap {
                align-self: flex-start;
                min-height: max(var(--ui-target-min, 24px), 32px);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .announce {
                margin: 0;
                min-height: 1.2em;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-ok);
            }
        `,
    ],
})
export class SwapShopDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly shop = inject(SwapShopService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);
    private readonly doc = inject(DOCUMENT);

    private readonly list = viewChild<PmdCursorListDirective<SwapRecipe>>(PmdCursorListDirective);
    private readonly swapButton = viewChild<ElementRef<HTMLButtonElement>>('swapButton');

    private static seq = 0;
    private readonly uid = ++SwapShopDialogComponent.seq;
    protected readonly detailId = `swapshop-${this.uid}-output`;
    protected readonly whyId = `swapshop-${this.uid}-why`;
    protected readonly payId = `swapshop-${this.uid}-pay`;

    protected readonly tabs: readonly PmdTab<SwapShopTab>[] = [
        { key: 'named', label: this.t('story.swapshop.tab.named') },
        { key: 'any', label: this.t('story.swapshop.tab.any') },
    ];
    protected readonly tab = signal<SwapShopTab>('named');
    protected readonly starsKey = STARS_KEY;

    /** Usable copies of every item across the bag and storage; null until first read. */
    private readonly counts = signal<ReadonlyMap<string, number> | null>(null);
    /** The team (`SaveService.getParty`): whom an any-five item must help, and who "Helps:" names. */
    private readonly party = signal<readonly PmdRosterEntry[]>([]);
    protected readonly loaded = computed(() => this.counts() !== null);
    private readonly busy = signal(false);
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    protected readonly announcement = signal('');

    /** Every swap this build offers (`offeredSwaps`), read once. */
    private readonly offered = offeredSwaps();

    /** The rows of the open tab. */
    protected readonly rows = computed<readonly SwapRecipe[]>(() => {
        const counts = this.counts();
        if (!counts) return [];
        if (this.tab() === 'named') {
            return this.offered.filter(
                recipe => recipe.kind === 'named' && recipe.inputs.some(id => (counts.get(id) ?? 0) > 0),
            );
        }
        const species = this.party().map(member => member.species);
        return this.offered.filter(recipe => recipe.kind === 'any' && swapHelpsTeam(recipe, species));
    });

    /** The swap under the cursor: what the detail pane shows. */
    protected readonly selected = computed<SwapRecipe | undefined>(() => {
        const rows = this.rows();
        return rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
    });

    /** An any-five swap's chosen copies by item id; emptied whenever another row is selected. */
    private readonly picks = linkedSignal<string | undefined, ReadonlyMap<string, number>>({
        source: () => this.selected()?.outputId,
        computation: () => new Map(),
    });

    protected readonly chosenCount = computed(() => [...this.picks().values()].reduce((sum, n) => sum + n, 0));

    protected readonly inputLines = computed<readonly InputLine[]>(() => {
        const row = this.selected();
        const counts = this.counts();
        if (row?.kind !== 'named') return [];
        return row.inputs.map(itemId => ({ itemId, name: this.itemName(itemId), held: (counts?.get(itemId) ?? 0) > 0 }));
    });

    /** Every exclusive item the player holds, in name order, with the copies chosen of it. */
    protected readonly payLines = computed<readonly PayLine[]>(() => {
        const counts = this.counts();
        if (!counts || this.selected()?.kind !== 'any') return [];
        const picks = this.picks();
        const held = exclusiveHoldings(
            [...counts].map(([itemId, qty]) => ({ itemId, qty })),
            [],
        );
        return [...held]
            .map(([itemId, qty]) => ({ itemId, name: this.itemName(itemId), held: qty, chosen: picks.get(itemId) ?? 0 }))
            .sort((a, b) => a.name.localeCompare(b.name));
    });

    /** The any-five payment as `swapPlan` reads it: one id per chosen copy. */
    private readonly pickList = computed<string[]>(() =>
        [...this.picks()].flatMap(([itemId, n]) => Array<string>(n).fill(itemId)),
    );

    private readonly plan = computed(() => {
        const row = this.selected();
        const counts = this.counts();
        if (!row || !counts) return null;
        return swapPlan(row, [...counts].map(([itemId, qty]) => ({ itemId, qty })), [], this.pickList());
    });

    protected readonly canSwap = computed(() => !this.busy() && this.plan()?.ok === true);

    /** Why Swap is refused, in words; empty when it is not. */
    protected readonly refusalReason = computed(() => {
        if (this.busy()) return '';
        const row = this.selected();
        if (!row) return this.t('story.swapshop.why.none');
        const plan = this.plan();
        if (!plan) return this.t('story.swapshop.why.loading');
        if (plan.ok) return '';
        if (plan.reason === 'picks') {
            return this.t('story.swapshop.why.picks', {
                need: row.kind === 'any' ? row.count : 0,
                count: this.chosenCount(),
            });
        }
        return this.t('story.swapshop.why.short', {
            items: plan.missing.map(id => this.itemName(id)).join(', '),
        });
    });

    constructor() {
        void this.load();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async load(): Promise<void> {
        try {
            const [party] = await Promise.all([this.save.getParty(), this.refreshCounts()]);
            this.party.set(party);
        } catch (error) {
            this.crashReports.reportRejection('swap-shop-dialog')(error);
            this.announcement.set(this.t('story.swapshop.error'));
        }
    }

    private async refreshCounts(): Promise<void> {
        const [bag, storage] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
        this.counts.set(craftCounts(bag, storage));
    }

    protected selectTab(tab: SwapShopTab): void {
        this.tab.set(tab);
        this.list()?.moveTo(0);
    }

    /**
     * A row pressed: select it and put the player on Swap. Pressing is the
     * only thing a mouse selects with here: the way from a row to its Swap
     * button crosses other rows, and a hover that selected them spent the
     * player's items on the wrong swap.
     */
    protected pick(list: { pointTo(i: number): void }, index: number): void {
        list.pointTo(index);
        this.swapButton()?.nativeElement.focus();
        this.dialogs.ignoreHeldConfirm();
    }

    /** One copy more or fewer of `itemId` towards an any-five swap, held inside what is held and the five. */
    protected choose(itemId: string, delta: 1 | -1): void {
        const row = this.selected();
        if (row?.kind !== 'any') return;
        const line = this.payLines().find(candidate => candidate.itemId === itemId);
        if (!line) return;
        const next = line.chosen + delta;
        if (next < 0 || next > line.held || (delta > 0 && this.chosenCount() >= row.count)) return;
        const picks = new Map(this.picks());
        if (next === 0) picks.delete(itemId);
        else picks.set(itemId, next);
        this.picks.set(picks);
    }

    /** "Ready" when a press would swap now (named) or "Any five" (any-five, which waits on the picks). */
    protected rowState(row: SwapRecipe): string {
        if (row.kind === 'any') return this.t('story.swapshop.row.any');
        const counts = this.counts();
        const ready = row.inputs.every(id => (counts?.get(id) ?? 0) > 0);
        return this.t(ready ? 'story.swapshop.row.ready' : 'story.swapshop.row.not-ready');
    }

    /** "Helps: …" for the selected item: the team members it helps, by the bag hook's species test. */
    protected helpsLine(row: SwapRecipe): string {
        const names = this.party()
            .filter(member => exclusiveItemHelps(row.output, member.species))
            .map(member => pokemonName(member));
        return exclusiveHelpsLine(names, (key, params) => this.t(key, params), documentLocale(this.doc));
    }

    /** Who can use it, whoever is on the team: "Torchic and its evolutions can use it." */
    protected whoLine(itemId: string): string {
        return exclusiveWhoLine(itemId, (key, params) => this.t(key, params), documentLocale(this.doc));
    }

    /** What the item does, in the words the bag and storage say it in. */
    protected effectLine(output: SwapRecipe['output']): string {
        return describeExclusiveEffectOnly(output);
    }

    protected readonly worksFromBagKey = EXCLUSIVE_BAG_KEYS.marker;

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set([...set, itemId]));
    }

    /**
     * Swap for the selected item. A refused press says why in the live region
     * as well as under the button.
     */
    protected async swap(): Promise<void> {
        if (this.busy()) return;
        const row = this.selected();
        if (!row || !this.canSwap()) {
            this.announcement.set(this.refusalReason());
            return;
        }
        // Focus stays on Swap while the pane may move on to the next recipe:
        // each swap takes its own press.
        this.dialogs.ignoreHeldConfirm();
        const picks = this.pickList();
        // Two exclusive items or five leave for good, so the swap itself is asked about.
        const count = row.kind === 'any' ? row.count : row.inputs.length;
        if (count > 1) {
            const sure = await this.dialogs.confirm(manyQuestion((key, params) => this.t(key, params), { way: 'swap', count, item: this.itemName(row.outputId) }));
            if (!sure || this.busy()) return;
        }
        this.busy.set(true);
        this.announcement.set('');
        try {
            const result = await this.shop.swap(row.outputId, { picks, interactive: true });
            await this.refreshCounts();
            if (result.ok) this.picks.set(new Map());
            this.announcement.set(this.resultSentence(result));
        } catch (error) {
            this.crashReports.reportRejection('swap-shop-dialog')(error);
            this.announcement.set(this.t('story.swapshop.error'));
        } finally {
            this.busy.set(false);
        }
    }

    private resultSentence(result: SwapResult): string {
        if (result.ok) return this.t(DELIVERED[result.delivery], { item: this.itemName(result.recipe.outputId) });
        switch (result.reason) {
            case 'unknown':
                return this.t('story.swapshop.refused.unknown');
            case 'picks':
                return this.t('story.swapshop.why.picks', {
                    need: result.recipe?.kind === 'any' ? result.recipe.count : 0,
                    count: this.chosenCount(),
                });
            case 'short':
                return this.t('story.swapshop.why.short', {
                    items: (result.missing ?? []).map(id => this.itemName(id)).join(', '),
                });
        }
    }
}
