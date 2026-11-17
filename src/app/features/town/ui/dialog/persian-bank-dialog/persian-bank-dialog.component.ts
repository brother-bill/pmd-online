import { HomeService } from '../../../../home/services/home.service';
import { roomsForTier, exteriorSize } from '../../../../../shared/lib/home-layout/placement';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeDeedsService, deedRefusalKey } from '../../../../home/services/home-deeds.service';
import type { DeedOffer } from '../../../../home/services/home-deeds.service';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { TerrainPickerDialogComponent } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective, LibInfoTipComponent } from '@singularity/ngx-ui';
import { DOCUMENT } from '@angular/common';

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
        <app-pmd-dialog-frame label="Persian Bank">
            <h2 class="title" pmdDialogHeader>Persian Bank</h2>
            <p class="balances">
                <span class="balance" role="status">👜 Carried: {{ money() }} Poké</span>
                <span class="balance banked" role="status">🏦 Banked: {{ banked() }} Poké</span>
            </p>
            <p class="hint">Banked Poké is safe even if your team is defeated in a dungeon.</p>

            <div class="amount-row">
                <label class="amount-label" for="bank-amount">Amount</label>
                <input
                    id="bank-amount"
                    class="amount"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    [value]="amount()"
                    (input)="onAmountInput($event)" />
            </div>

            <div class="actions">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="amount() < 1 || money() < amount()"
                    (click)="deposit(amount())">
                    Deposit
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="amount() < 1 || banked() < amount()"
                    (click)="withdraw(amount())">
                    Withdraw
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="money() === 0"
                    (click)="deposit(money())">
                    Deposit All
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="banked() === 0"
                    (click)="withdraw(banked())">
                    Withdraw All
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
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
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
    private readonly homes = inject(HomeService);
    protected readonly buying = signal(false);
    private readonly terrains = inject(HomeTerrainService);
    private readonly dialogs = inject(DialogService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    protected readonly deeds = signal<DeedOffer[]>([]);
    protected readonly money = signal(0);
    protected readonly banked = signal(0);
    private readonly amountRaw = signal('100');
    protected readonly amount = computed(() => {
        const n = Math.floor(Number(this.amountRaw()));
        return Number.isFinite(n) && n > 0 ? n : 0;
    });
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected onAmountInput(event: Event): void {
        this.amountRaw.set((event.target as HTMLInputElement).value);
    }

    protected async deposit(amount: number): Promise<void> {
        const moved = await this.save.depositMoney(amount);
        this.notice.set(
            moved
                ? `Persian: “${amount} Poké tucked away safely, meow.”`
                : 'Persian: “You aren’t carrying that much, meow.”',
        );
        await this.refresh();
    }

    protected async withdraw(amount: number): Promise<void> {
        const moved = await this.save.withdrawMoney(amount);
        this.notice.set(
            moved
                ? `Persian: “Here's your ${amount} Poké back. Spend it wisely!”`
                : 'Persian: “Your vault doesn’t hold that much, meow.”',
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
     */
    private async maybeAskForGround(): Promise<void> {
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
        const lang = this.document.documentElement.lang || 'en';
        return `${offer.price.toLocaleString(lang)} P`;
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
    }
}
