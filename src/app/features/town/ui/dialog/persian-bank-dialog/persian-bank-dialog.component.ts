import { HomeService } from '../../../../home/services/home.service';
import { roomsForTier, exteriorSize } from '../../../../../shared/lib/home-layout/placement';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeDeedsService, deedRefusalKey } from '../../../../home/services/home-deeds.service';
import {
    HomeYardPlotsService,
    yardPlotNameKey,
    yardPlotRefusalKey,
} from '../../../../home/services/home-yard-plots.service';
import type { YardPlotOffer, YardPlotStanding } from '../../../../home/services/home-yard-plots.service';
import { yardPlotPreview } from './yard-plot-preview';
import type { YardPlotPreview } from './yard-plot-preview';
import type { DeedOffer } from '../../../../home/services/home-deeds.service';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { TerrainPickerDialogComponent } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import { terrainFor } from '../../../../../shared/config/terrain-registry';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective, LibInfoTipComponent } from '@singularity/ngx-ui';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { clamp } from '../../../../../shared/lib/util/clamp';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';

/**
 * Persian Bank (doc 08): deposit carried Poké so it survives a team
 * collapse — the doc 03 §4 penalty only takes what you carry. Withdraw
 * before shopping; Kecleon only takes cash.
 */
@Component({
    selector: 'app-persian-bank-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibInfoTipComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.bank.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.bank.title') }}</h2>
            <p class="balances">
                <span class="balance" role="status">{{ t('story.bank.carried', { amount: '' + money() }) }}</span>
                <span class="balance banked" role="status">{{ t('story.bank.banked', { amount: '' + banked() }) }}</span>
            </p>
            <p class="hint">{{ t('story.bank.hint') }}</p>

            <!-- The minus and plus come after the field, so the dialog still
                 opens on it, and a pad reaches both on its focus walk. The
                 browser's own spin arrows are hidden: they step by one, and
                 step="100" would call a typed 137 invalid. -->
            <div class="amount-row" role="group" aria-labelledby="bank-amount-label">
                <label class="amount-label" id="bank-amount-label" for="bank-amount">{{ t('story.bank.amount') }}</label>
                <input
                    id="bank-amount"
                    class="amount"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    [value]="amount()"
                    (input)="onAmountInput($event)"
                    (keydown)="onAmountKeydown($event)"
                    (wheel)="onAmountWheel($event)" />
                <button
                    type="button"
                    libGameBtn variant="secondary" class="step step-down"
                    aria-controls="bank-amount"
                    [attr.aria-label]="t('story.wiki.calculator.decrease')"
                    [attr.aria-disabled]="stepDown() === amount() ? 'true' : null"
                    (click)="setAmount(stepDown())">
                    <span aria-hidden="true">&minus;</span>
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="step step-up"
                    aria-controls="bank-amount"
                    [attr.aria-label]="t('story.wiki.calculator.increase')"
                    [attr.aria-disabled]="stepUp() === amount() ? 'true' : null"
                    (click)="setAmount(stepUp())">
                    <span aria-hidden="true">+</span>
                </button>
            </div>

            <div class="actions">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="amount() < 1 || money() < amount()"
                    (click)="deposit(amount())">
                    {{ t('story.bank.deposit') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="amount() < 1 || banked() < amount()"
                    (click)="withdraw(amount())">
                    {{ t('story.bank.withdraw') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="money() === 0"
                    (click)="deposit(money())">
                    {{ t('story.bank.deposit-all') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="banked() === 0"
                    (click)="withdraw(banked())">
                    {{ t('story.bank.withdraw-all') }}
                </button>
            </div>

            <!-- The west-road deeds (doc 22 §1.1). A purchase, not debt:
                 no schedule, no interest, no nagging — and paid from the
                 vault, so a collapse can never cost you a house.

                 One row per deed: the name, its price, its action, each in
                 its own column of ONE grid (the rows are subgrids), so the
                 prices and the Buy buttons line up whatever a name or a
                 status says (owner, 2026-11-04). What a deed builds and
                 Persian's line about it sit behind the "i", which a screen
                 reader hears as that button's description anyway. -->
            @if (deeds().length > 0) {
            <section class="deeds" aria-labelledby="deeds-title">
                <h3 class="deeds-title" id="deeds-title">{{ t('story.home.deed.title') }}</h3>
                <ul class="deed-list">
                    @for (offer of deeds(); track offer.def.tier) {
                    <li class="deed">
                        <span class="deed-name">
                            <span class="deed-label">{{ t(offer.def.nameKey) }}</span>
                            <lib-info-tip [label]="infoLabel(offer)">
                                @if (!offer.unlocked) {
                                <p class="tip-locked">{{ t('story.home.deed.locked') }}</p>
                                }
                                <p>{{ benefit(offer) }}</p>
                                @if (offer.def.hintKey) {
                                <p class="tip-flavor">{{ t(offer.def.hintKey) }}</p>
                                }
                            </lib-info-tip>
                        </span>
                        <span class="price">{{ priceText(offer) }}</span>
                        @if (offer.unlocked) {
                        <!-- Live even when the vault is short: Persian says
                             why in the notice, rather than a dead button
                             that states no reason. -->
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="buy"
                            [disabled]="buying()"
                            [attr.aria-label]="buyLabel(offer)"
                            (click)="buyDeed(offer)">
                            {{ t('story.home.deed.buy') }}
                        </button>
                        } @else {
                        <!-- Locked rungs say so in words, never as a dimmed
                             row (doc 22 §10); the whole sentence is the
                             first line behind the "i". -->
                        <span class="deed-locked">{{ t('story.home.deed.locked-short') }}</span>
                        }
                    </li>
                    }
                </ul>
            </section>
            }

            <!-- Yard upgrades (#4606): one size on sale at a time, past the
                 cabin deed, paid from the vault like a deed. The diagram is
                 static and decorative to a screen reader beyond its one
                 label: the same sizes are written out under it. -->
            @if (yard(); as standing) {
            <section class="yard" aria-labelledby="yard-title">
                <h3 class="deeds-title" id="yard-title">{{ t('story.home.yard.title') }}</h3>
                @if (standing.next; as offer) {
                <ul class="deed-list">
                    <li class="deed">
                        <span class="deed-name">
                            <span class="deed-label">{{ t(plotName(offer)) }}</span>
                        </span>
                        <span class="price">{{ formatPrice(offer.price) }}</span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="buy yard-buy"
                            [disabled]="buying()"
                            [attr.aria-label]="yardBuyLabel(offer)"
                            (click)="buyYard(offer)">
                            {{ t('story.home.deed.buy') }}
                        </button>
                    </li>
                </ul>
                @if (preview(); as diagram) {
                <figure class="yard-figure">
                    <svg
                        class="yard-preview"
                        role="img"
                        [attr.aria-label]="diagram.label"
                        [attr.viewBox]="diagram.viewBox"
                        [style.width.px]="diagram.w * 9"
                        [style.height.px]="diagram.h * 9">
                        @for (cell of diagram.cells; track cell.key) {
                        <rect
                            class="cell"
                            [class.owned]="cell.owned"
                            [attr.x]="cell.x + 0.08"
                            [attr.y]="cell.y + 0.08"
                            width="0.84"
                            height="0.84" />
                        }
                        <rect
                            class="outline-current"
                            [attr.x]="diagram.current.x"
                            [attr.y]="diagram.current.y"
                            [attr.width]="diagram.current.w"
                            [attr.height]="diagram.current.h" />
                        <rect
                            class="outline-next"
                            x="0"
                            y="0"
                            [attr.width]="diagram.w"
                            [attr.height]="diagram.h" />
                        <rect
                            class="house"
                            [attr.x]="diagram.house.x + 0.12"
                            [attr.y]="diagram.house.y + 0.12"
                            width="0.76"
                            height="0.76" />
                    </svg>
                    <figcaption class="yard-sizes">
                        <span class="legend legend-current">{{ diagram.nowText }}</span>
                        <span class="legend legend-next">{{ diagram.nextText }}</span>
                        <span class="legend legend-house">{{ t('story.home.yard.legend.house') }}</span>
                    </figcaption>
                </figure>
                }
                } @else {
                <p class="yard-maxed">{{ maxedLine(standing) }}</p>
                }
            </section>
            }

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .balances {
                display: flex;
                gap: 16px;
                margin: 2px 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .balance {
                color: var(--pmd-gold-bright);
            }

            .balance.banked {
                color: var(--pmd-info);
            }

            .hint {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: rgba(255, 255, 255, 0.85);
            }

            .amount-row {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 8px;
            }

            .amount-label {
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .amount {
                flex: 1;
                min-width: 0;
                appearance: textfield;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 6px 8px;
            }

            .amount::-webkit-inner-spin-button,
            .amount::-webkit-outer-spin-button {
                appearance: none;
                margin: 0;
            }

            .step {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                min-width: max(2.25em, var(--ui-target-min, 24px));
                padding: 6px 8px;
            }

            .actions {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 4px;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 12px;
            }

            .notice {
                margin: 8px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .deeds {
                margin-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
                padding-top: 8px;
            }

            .deeds-title {
                margin: 0 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            /* ONE grid for every row: name | price | action. Each row is a
               subgrid, so a long name, a locked status or a wider price
               moves the column for every row at once instead of shifting
               only its own row. */
            .deed-list {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: minmax(0, 1fr) max-content max-content;
                column-gap: var(--ui-space-5, 12px);
                row-gap: var(--ui-space-2, 4px);
            }

            .deed {
                grid-column: 1 / -1;
                display: grid;
                grid-template-columns: subgrid;
                align-items: center;
                min-height: var(--ui-target-min, 24px);
                padding: var(--ui-space-1, 2px) var(--ui-space-3, 6px);
                border-radius: var(--ui-radius-sm, 4px);
                background: rgba(255, 255, 255, 0.05);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .deed-name {
                display: flex;
                align-items: center;
                gap: var(--ui-space-2, 4px);
                min-width: 0;
            }

            .deed-label {
                overflow-wrap: anywhere;
            }

            /* Gold, a point bigger than the row, digits of one width so the
               column reads down cleanly (owner, 2026-11-04). */
            .price {
                justify-self: end;
                color: var(--pmd-gold);
                font-size: calc(14px * var(--ui-font-scale, 1));
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            .buy,
            .deed-locked {
                justify-self: stretch;
                min-width: 5.5em;
                box-sizing: border-box;
                text-align: center;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .buy {
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 12px);
            }

            .deed-locked {
                padding: var(--ui-space-3, 6px) var(--ui-space-2, 4px);
                border: 1px dashed rgba(255, 255, 255, 0.45);
                border-radius: var(--ui-radius-sm, 4px);
                color: rgba(255, 255, 255, 0.9);
            }

            .yard {
                margin-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
                padding-top: 8px;
            }

            .yard-figure {
                display: flex;
                align-items: center;
                gap: var(--ui-space-5, 12px);
                margin: var(--ui-space-3, 6px) 0 0;
            }

            .yard-preview {
                flex: none;
                display: block;
            }

            .yard-preview .cell {
                fill: rgba(255, 255, 255, 0.12);
            }

            .yard-preview .cell.owned {
                fill: rgba(255, 255, 255, 0.32);
            }

            .yard-preview .outline-current,
            .yard-preview .outline-next {
                fill: none;
                stroke-width: 0.2;
            }

            .yard-preview .outline-current {
                stroke: var(--pmd-info);
                stroke-dasharray: 0.5 0.3;
            }

            .yard-preview .outline-next {
                stroke: var(--pmd-gold);
            }

            .yard-preview .house {
                fill: var(--pmd-gold-bright);
            }

            .yard-sizes {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2, 4px);
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            /* The legend's swatches say which line is which in the picture;
               the words say it on their own, so color is never the only cue. */
            .legend::before {
                content: '';
                display: inline-block;
                width: 0.9em;
                height: 0.9em;
                margin-right: 0.4em;
                vertical-align: -0.1em;
                box-sizing: border-box;
            }

            .legend-current::before {
                border: 2px dashed var(--pmd-info);
            }

            .legend-next::before {
                border: 2px solid var(--pmd-gold);
            }

            .legend-house::before {
                background: var(--pmd-gold-bright);
            }

            .yard-maxed {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            /* Inside the "i" bubble, which is portaled out of the pane:
               the sizes there are styles.scss's lib-info-tip-overlay ones. */
            .tip-locked {
                color: var(--pmd-info);
            }

            .tip-flavor {
                font-style: italic;
                opacity: 0.9;
            }
        `,
    ],
})
export class PersianBankDialogComponent {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly deedsService = inject(HomeDeedsService);
    private readonly yardPlots = inject(HomeYardPlotsService);
    private readonly homes = inject(HomeService);
    /** 2D-only mode (owner 2026-12-21): no ground picker. */
    private readonly view2d = inject(View2dOnlyService);
    protected readonly buying = signal(false);
    private readonly terrains = inject(HomeTerrainService);
    private readonly dialogs = inject(DialogService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    protected readonly deeds = signal<DeedOffer[]>([]);
    protected readonly yard = signal<YardPlotStanding | null>(null);
    /** The current outline against the one on offer, around the house cell. */
    protected readonly preview = computed<(YardPlotPreview & { label: string; nowText: string; nextText: string }) | null>(() => {
        const standing = this.yard();
        const next = standing?.next;
        if (!standing || !next) return null;
        const diagram = yardPlotPreview(standing.current, next.plot);
        const now = this.sizeParams(standing.current);
        const after = this.sizeParams(next.plot);
        return {
            ...diagram,
            label: this.t('story.home.yard.preview-label', {
                w: now['w'], h: now['h'], cells: now['cells'],
                nw: after['w'], nh: after['h'], ncells: after['cells'],
            }),
            nowText: this.t('story.home.yard.legend.current', now),
            nextText: this.t('story.home.yard.legend.next', after),
        };
    });
    protected readonly money = signal(0);
    protected readonly banked = signal(0);
    private readonly amountRaw = signal('100');
    protected readonly amount = computed(() => {
        const n = Math.floor(Number(this.amountRaw()));
        return Number.isFinite(n) && n > 0 ? n : 0;
    });
    /** Where one step up or down lands: the next round hundred, see `steppedAmount`. */
    protected readonly stepUp = computed(() => this.steppedAmount(1));
    protected readonly stepDown = computed(() => this.steppedAmount(-1));
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected onAmountInput(event: Event): void {
        this.amountRaw.set((event.target as HTMLInputElement).value);
    }

    protected setAmount(amount: number): void {
        this.amountRaw.set(String(amount));
    }

    /** Up and Down step by the hundred, in place of the browser's own by one. */
    protected onAmountKeydown(event: KeyboardEvent): void {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        this.setAmount(event.key === 'ArrowUp' ? this.stepUp() : this.stepDown());
    }

    /** A browser that steps a focused number field on the wheel does it by one too. */
    protected onAmountWheel(event: WheelEvent): void {
        if (event.deltaY === 0 || event.target !== this.document.activeElement) return;
        event.preventDefault();
        this.setAmount(event.deltaY < 0 ? this.stepUp() : this.stepDown());
    }

    /**
     * The next multiple of `BALANCE.bankAmountStep` in that direction (137
     * goes up to 200 and down to 100), held to 1 and the most the player
     * has. One field serves both moves, so that is the larger of the two
     * balances; Deposit and Withdraw each still check their own.
     */
    private steppedAmount(direction: 1 | -1): number {
        const step = BALANCE.bankAmountStep;
        const steps = this.amount() / step;
        const next = direction === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
        const most = Math.max(this.money(), this.banked());
        return clamp(next * step, Math.min(1, most), most);
    }

    protected async deposit(amount: number): Promise<void> {
        const moved = await this.save.depositMoney(amount);
        this.notice.set(
            moved
                ? this.t('story.bank.deposited', { amount: String(amount) })
                : this.t('story.bank.deposit-short'),
        );
        await this.refresh();
    }

    protected async withdraw(amount: number): Promise<void> {
        const moved = await this.save.withdrawMoney(amount);
        this.notice.set(
            moved
                ? this.t('story.bank.withdrawn', { amount: String(amount) })
                : this.t('story.bank.withdraw-short'),
        );
        await this.refresh();
    }

    /** Buy the next deed; Persian says the line either way (doc 22 §1.1). */
    protected async buyDeed(offer: DeedOffer): Promise<void> {
        if (this.buying()) return;
        this.buying.set(true);
        try {
            const result = await this.deedsService.buy(offer.def.tier);
            this.notice.set(
                result.ok
                    ? this.t(this.deedsService.purchaseLineKey(offer.def.tier))
                    : this.t(deedRefusalKey(result.reason)),
            );
            await this.refresh();
            if (result.ok) {
                this.homes.markDirty();
                await this.maybeAskForGround();
            }
        } catch {
            this.notice.set(this.t('story.home.deed.save-failed'));
        } finally {
            this.buying.set(false);
        }
    }

    /** Buy the yard size on offer; Persian says the line either way (#4606). */
    protected async buyYard(offer: YardPlotOffer): Promise<void> {
        // The same button then offers the next size: a held press buys one.
        this.dialogs.ignoreHeldConfirm();
        if (this.buying()) return;
        this.buying.set(true);
        try {
            const result = await this.yardPlots.buy(offer.plot.id);
            this.notice.set(
                result.ok
                    ? this.t('story.home.yard.bought', this.sizeParams(result.plot))
                    : this.t(yardPlotRefusalKey(result.reason)),
            );
            await this.refresh();
        } catch {
            this.notice.set(this.t('story.home.yard.save-failed'));
        } finally {
            this.buying.set(false);
        }
    }

    protected plotName(offer: YardPlotOffer): string {
        return yardPlotNameKey(offer.plot.id);
    }

    protected yardBuyLabel(offer: YardPlotOffer): string {
        return this.t('story.home.yard.buy-label', {
            item: this.t(yardPlotNameKey(offer.plot.id)),
            price: String(offer.price),
            ...this.sizeParams(offer.plot),
        });
    }

    /**
     * The line when nothing is on sale: the yard is as large as Persian
     * sells, or, when its camp is what stops it (#6142), as large as that
     * ground allows, by the camp's name.
     */
    protected maxedLine(standing: YardPlotStanding): string {
        const size = this.sizeParams(standing.current);
        if (!standing.stoppedBy) return this.t('story.home.yard.maxed', size);
        return this.t('story.home.yard.maxed-ground', { ...size, camp: this.t(terrainFor(standing.stoppedBy).nameKey) });
    }

    /** `w`, `h` and the cell count, as strings, for a size's lines. */
    protected sizeParams(size: { w: number; h: number }): Record<string, string> {
        return { w: String(size.w), h: String(size.h), cells: this.formatNumber(size.w * size.h) };
    }

    protected benefit(offer: DeedOffer): string {
        const rooms = roomsForTier(offer.def.tier);
        const size = offer.def.id === 'yard' ? exteriorSize(offer.def.tier) : rooms[rooms.length - 1];
        return this.t(`story.home.deed.benefit${offer.def.tier}`, {
            w: String(size.w), h: String(size.h),
        });
    }

    /**
     * "Which ground?" — the cabin deed's own question (doc 33 §3, W5a).
     *
     * Asked once and free, here rather than on a menu somewhere, because the
     * deed IS the moment a campsite becomes a base and the counter you paid
     * at is where a question about what you bought belongs. Re-picking is a
     * Wares row afterwards.
     *
     * Only when the player has never been asked: a tier-2 deed is a bigger
     * house on the ground they already chose, not a second move. And a
     * failure to open the picker costs nothing — the default terrain is a
     * real camp, and the Wares row can still move them.
     *
     * Not asked in 2D-only mode (`View2dOnlyService.camp`, owner
     * 2026-12-21): the camp is not customizable there. Nothing is written,
     * so a device that later draws 3D is asked then.
     */
    private async maybeAskForGround(): Promise<void> {
        if (this.view2d.camp()) return;
        try {
            await this.terrains.load();
            if (this.terrains.chosen()) return;
            const ref = this.dialogs.open<TerrainPickerDialogComponent, BaseTerrainId | undefined>(
                TerrainPickerDialogComponent,
                { backdropClass: 'cdk-overlay-transparent-backdrop' },
            );
            await firstValueFrom(ref.closed);
        } catch (error) {
            this.crashReports.reportRejection('persian-bank/ask-ground')(error);
        }
    }

    protected buyLabel(offer: DeedOffer): string {
        return this.t('story.home.deed.buy-label', {
            item: this.t(offer.def.nameKey),
            price: String(offer.price),
        });
    }

    /** The "i" button's name: which deed it explains. */
    protected infoLabel(offer: DeedOffer): string {
        return this.t('story.home.deed.info-label', { item: this.t(offer.def.nameKey) });
    }

    /** "3,500 P", grouped the way the active pack's language writes numbers. */
    protected priceText(offer: DeedOffer): string {
        return this.formatPrice(offer.price);
    }

    protected formatPrice(price: number): string {
        return `${this.formatNumber(price)} P`;
    }

    private formatNumber(value: number): string {
        const lang = documentLocale(this.document);
        return value.toLocaleString(lang);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.money.set(profile.money);
        this.banked.set(profile.bankMoney ?? 0);
        this.deeds.set(await this.deedsService.offers());
        // The yard row is the counter's last line: a failed read hides it
        // and leaves the vault and the deeds standing.
        try {
            this.yard.set(await this.yardPlots.standing());
        } catch (error) {
            this.yard.set(null);
            this.crashReports.reportRejection('persian-bank/yard-standing')(error);
        }
    }
}
