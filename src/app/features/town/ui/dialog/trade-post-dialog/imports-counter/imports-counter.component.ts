import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injectable,
    computed,
    inject,
    signal,
} from '@angular/core';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { ImportStockRow } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorListDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, VaultPick } from '../trade-post-store';
import { itemName, pickLabel } from '../trade-post-labels';

/**
 * What the Imports counter keeps between visits to its tab: the last stock
 * the server really served. The shell provides it, so a failed read on a
 * later visit still has those offers to keep (see the loader).
 */
@Injectable()
export class ImportsCounterState {
    readonly offers = signal<ImportStockRow[]>([]);
}

/**
 * Kecleon Imports (doc 24 §7): the day's stock to buy into the Vault, and
 * the vault items the stall buys back. Both lists window their rows (doc 29
 * §7b), so the frame does not scroll.
 */
@Component({
    selector: 'app-trade-post-imports-counter',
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
        <p class="note" role="note">{{ t('story.square.post.kecleon.1') }}</p>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="offers()"
                pageSize="auto"
                #importList="appPmdCursorList"
                [ariaLabel]="t('story.market.tabs.imports')">
                @for (slot of importList.window(); track slot.item.itemId) {
                @let offer = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="good" appAutoScrollLine>{{ itemName(offer.itemId) }}</span>
                    <span class="detail" appAutoScrollLine>
                        {{ t('story.market.imports.price', { price: offer.price }) }} ·
                        {{ t('story.market.imports.sellback', { price: offer.buyback }) }} ·
                        {{
                            offer.qtyLeft > 0
                                ? t('story.market.imports.stock', { qty: offer.qtyLeft })
                                : t('story.market.imports.soldout')
                        }}
                    </span>
                    <!-- A guest browses the stock (a public read) and gets no
                         Buy: the shell's header says why, and its account
                         tabs carry the one Sign in. -->
                    @if (signedIn()) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [class.inert]="frozen() || offer.qtyLeft === 0"
                        [attr.aria-disabled]="frozen() || offer.qtyLeft === 0 ? 'true' : null"
                        [attr.aria-label]="
                            t('story.market.imports.buy.action', {
                                good: itemName(offer.itemId),
                                price: offer.price
                            })
                        "
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="store.hoverRow($event, importList, slot.index)"
                        (focus)="importList.pointTo(slot.index)"
                        (click)="buyImport(offer)">
                        {{ t('story.market.action.import') }}
                    </button>
                    }
                </li>
                } @empty {
                <li class="row empty-row">{{ t('story.square.post.kecleon.2') }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="importList" />
        </div>
        <!-- Selling back reads the player's own vault: an account's. -->
        @if (signedIn()) {
        <h3 class="section">{{ t('story.market.imports.sell.heading') }}</h3>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="sellablePicks()"
                pageSize="auto"
                #sellList="appPmdCursorList"
                [ariaLabel]="t('story.market.imports.sell.heading')">
                @for (slot of sellList.window(); track slot.item.key) {
                @let row = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [class.inert]="frozen()"
                        [attr.aria-disabled]="frozen() ? 'true' : null"
                        [attr.aria-label]="
                            t('story.market.imports.sell.action', { good: pickLabel(row) })
                        "
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="store.hoverRow($event, sellList, slot.index)"
                        (focus)="sellList.pointTo(slot.index)"
                        (click)="sellImport(row)">
                        {{ t('story.market.action.sell') }}
                    </button>
                </li>
                } @empty {
                <li class="row empty-row">{{ t('story.market.empty.vault') }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="sellList" />
        </div>
        }
    `,
    styleUrl: '../trade-post-counter.scss',
})
export class ImportsCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(ImportsCounterState);
    private readonly market = this.store.market;

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly offers = this.state.offers;

    /** Kecleon Imports deals in items only (`ImportTradeSchema`). */
    protected readonly sellablePicks = computed(() =>
        this.store.vaultPicks().filter(row => row.kind === 'item'),
    );

    private readonly load: CounterLoader = async current => {
        const [stall, vault] = await Promise.all([this.market.imports(), this.market.vault()]);
        if (!current()) return false;
        // A failed import read returns an empty local fallback, not
        // authoritative stock. Keep the last offers (and cursor) while
        // the delayed-courier notice is shown; only the server can
        // tell us the stall is actually empty.
        if (stall.source === 'server' || stall.data.rows.length > 0) {
            this.offers.set(stall.data.rows);
        }
        this.store.applyVault(vault.data);
        this.store.source.set(stall.source === 'server' ? vault.source : stall.source);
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

    protected itemName(itemId: string): string {
        return itemName(itemId);
    }

    protected pickLabel(row: VaultPick): string {
        return pickLabel(this.store.labels, row);
    }

    protected async buyImport(offer: ImportStockRow): Promise<void> {
        if (!this.signedIn() || this.frozen() || offer.qtyLeft === 0) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.buy.confirm.title'),
            body: this.t('story.market.imports.buy.confirm.body', {
                good: this.itemName(offer.itemId),
                price: offer.price,
            }),
            confirmLabel: this.t('story.market.action.import'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const vault = await this.market.buyImport(offer.itemId, 1);
        if (vault) this.store.applyVault(vault);
        this.store.notice.set(
            vault
                ? this.t('story.market.imports.buy.ok', { good: this.itemName(offer.itemId) })
                : this.store.failLine('story.market.imports.fail'),
        );
        await this.store.afterWrite();
    }

    protected async sellImport(row: VaultPick): Promise<void> {
        if (row.kind !== 'item' || this.frozen()) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.sell.confirm.title'),
            body: this.t('story.market.imports.sell.confirm.body', { good: this.pickLabel(row) }),
            confirmLabel: this.t('story.market.action.sell'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const vault = await this.market.sellImport(
            row.itemId,
            Math.min(row.qty, MARKET_CONFIG.maxListingQty),
        );
        if (vault) this.store.applyVault(vault);
        this.store.notice.set(
            vault
                ? this.t('story.market.imports.sell.ok', { good: this.pickLabel(row) })
                : this.store.failLine('story.market.imports.fail'),
        );
        await this.store.afterWrite();
    }
}
