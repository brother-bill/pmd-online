import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Withdrawal } from '@singularity/pmd-contracts';
import { VaultWithdrawalService } from '../../../../services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../../services/vault-withdrawal.service';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorListDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, VaultPick, VaultRow } from '../trade-post-store';
import { pickLabel } from '../trade-post-labels';

/**
 * The Vault counter (doc 24 §5): the one-way door out of the Post. Every row
 * is a Withdraw, the wallet first, and the claimed withdrawal goes to
 * `VaultWithdrawalService.deliver`, into the save at most once per id. Its
 * rows window (doc 29 §7b), so the frame does not scroll.
 */
@Component({
    selector: 'app-trade-post-vault-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- The wallet is the vault list's FIRST row rather than a
             one-row list of its own: a second 44px rail for a single
             line of Poké is the trade doc 29 §2 makes once. -->
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="vaultRows()"
                pageSize="auto"
                #vaultList="appPmdCursorList"
                [ariaLabel]="t('story.market.tabs.vault')">
                @for (slot of vaultList.window(); track slot.item.key) {
                @let row = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="good" appAutoScrollLine>{{ row.label }}</span>
                    <span class="detail" appAutoScrollLine>{{ t('story.market.vault.ready') }}</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [class.inert]="!signedIn()"
                        [attr.aria-disabled]="signedIn() ? null : 'true'"
                        [attr.aria-label]="
                            t('story.market.withdraw.action', { good: row.label })
                        "
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="store.hoverRow($event, vaultList, slot.index)"
                        (focus)="vaultList.pointTo(slot.index)"
                        (click)="withdrawRow(row)">
                        {{ t('story.market.action.withdraw') }}
                    </button>
                </li>
                } @empty {
                <li class="row empty-row">{{ t('story.market.empty.vault') }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="vaultList" />
        </div>
    `,
    styleUrl: '../trade-post-counter.scss',
})
export class VaultCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly withdrawals = inject(VaultWithdrawalService);
    private readonly dialogService = inject(DialogService);
    private readonly market = this.store.market;

    protected readonly signedIn = this.store.signedIn;
    protected readonly vaultRows = this.store.vaultRows;

    private readonly load: CounterLoader = async current => {
        const { data, source } = await this.market.vault();
        if (!current()) return false;
        this.store.applyVault(data);
        this.store.source.set(source);
        return true;
    };

    constructor() {
        this.store.scroll.set('none');
        void this.store.attach(this.load);
        inject(DestroyRef).onDestroy(() => this.store.detach(this.load));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    /** One vault row's Withdraw; the wallet takes the other route. */
    protected async withdrawRow(row: VaultRow): Promise<void> {
        if (!this.signedIn()) return;
        await (row.pick ? this.withdraw(row.pick) : this.withdrawPoke());
    }

    /**
     * The one-way door (doc 24 §5): the server hands over an ack id, and the
     * save applies it at most once. A refused apply is narrated, never thrown.
     */
    private async withdraw(row: VaultPick): Promise<void> {
        const label = pickLabel(this.store.labels, row);
        if (!(await this.confirmWithdrawal(label))) return;
        // One stack per withdrawal, the same cap the wire carries.
        const qty = row.kind === 'item' ? Math.min(row.qty, MARKET_CONFIG.maxListingQty) : 1;
        const withdrawal =
            row.kind === 'item'
                ? await this.market.withdrawItem(row.itemId, qty)
                : await this.market.withdrawPokemon(row.pokemonId);
        await this.applyWithdrawal(withdrawal, label);
    }

    private async withdrawPoke(): Promise<void> {
        const amount = Math.min(this.store.wallet(), MARKET_CONFIG.maxPrice);
        if (amount <= 0) return;
        const label = this.t('story.market.good.poke', { amount });
        if (!(await this.confirmWithdrawal(label))) return;
        await this.applyWithdrawal(await this.market.withdrawPoke(amount), label);
    }

    private confirmWithdrawal(good: string): Promise<boolean> {
        return this.dialogService.confirm({
            title: this.t('story.market.withdraw.confirm.title'),
            body: this.t('story.market.withdraw.confirm.body', { good }),
            confirmLabel: this.t('story.market.action.withdraw'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
    }

    private async applyWithdrawal(withdrawal: Withdrawal | null, good: string): Promise<void> {
        if (!withdrawal) {
            this.store.notice.set(this.store.failLine('story.market.withdraw.fail'));
            await this.store.afterWrite();
            return;
        }
        const delivery = await this.withdrawals.deliver(withdrawal);
        this.store.notice.set(
            this.store.withAckRefusal(this.deliveryLine(delivery, good), [delivery]),
        );
        await this.store.afterWrite();
    }

    private deliveryLine({ outcome }: WithdrawalDelivery, good: string): string {
        if (!outcome.applied) {
            return outcome.reason === 'duplicate'
                ? this.t('story.market.withdraw.duplicate')
                : outcome.reason === 'poke-gated'
                  ? this.t('story.market.withdraw.gated')
                  : this.t('story.market.withdraw.unsupported');
        }
        return outcome.kind === 'item'
            ? outcome.toStorage > 0
                ? this.t('story.market.withdraw.ok.item-storage', { good })
                : this.t('story.market.withdraw.ok.item', { good })
            : outcome.kind === 'pokemon'
              ? this.t('story.market.withdraw.ok.pokemon', { good })
              : this.t('story.market.withdraw.ok.poke', { amount: outcome.amount });
    }
}
