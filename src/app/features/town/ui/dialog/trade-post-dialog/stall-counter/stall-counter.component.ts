import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injectable,
    computed,
    inject,
    signal,
} from '@angular/core';
import {
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    importAskFor,
    listingFeeFor,
    priceBoundsFor,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import type { Listing } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorListDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, VaultPick } from '../trade-post-store';
import { listingLabel, pickLabel, statusLabel } from '../trade-post-labels';

/**
 * What the Sell counter keeps between visits to its tab: the stall's
 * listings (shown until the refresh lands) and the half-filled listing form.
 * The shell provides it.
 */
@Injectable()
export class StallCounterState {
    readonly myListings = signal<Listing[]>([]);
    readonly listRowKey = signal<string | null>(null);
    readonly price = signal(0);
    readonly qty = signal(1);
}

/**
 * The Sell counter (doc 24 §5): the team's stall, and the vault goods it may
 * list. Both lists window their rows under one pager (doc 29 §7b), so the
 * frame does not scroll.
 */
@Component({
    selector: 'app-trade-post-stall-counter',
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
        <p class="note" role="note">
            {{ t('story.market.list.slots', { open: openListings().length, slots: stallCap() }) }}
        </p>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="myListings()"
                pageSize="auto"
                #stallList="appPmdCursorList"
                [ariaLabel]="t('story.market.list.listings')">
                @for (slot of stallList.window(); track slot.item.id) {
                @let listing = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="good" appAutoScrollLine>{{ listingLabel(listing) }}</span>
                    <span class="detail" appAutoScrollLine>
                        {{ listing.total }}P · {{ statusLabel(listing.status) }}
                    </span>
                    <!-- aria-disabled, never [disabled]: a sold or
                         cancelled listing stays focusable so the
                         cursor's "index n is row n" holds, and
                         cancelListing() guards the press (§3.2). -->
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [class.inert]="listing.status !== 'active'"
                        [attr.aria-disabled]="listing.status === 'active' ? null : 'true'"
                        [attr.aria-label]="
                            t('story.market.cancel.action', { good: listingLabel(listing) })
                        "
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="store.hoverRow($event, stallList, slot.index)"
                        (focus)="stallList.pointTo(slot.index)"
                        (click)="cancelListing(listing)">
                        {{ t('story.market.action.cancel') }}
                    </button>
                </li>
                } @empty {
                <li class="row empty-row">{{ t('story.market.empty.stall') }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="stallList" />
        </div>
        <h3 class="section">{{ t('story.market.list.heading') }}</h3>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="vaultPicks()"
                pageSize="auto"
                #stallPicks="appPmdCursorList"
                [ariaLabel]="t('story.market.list.heading')">
                @for (slot of stallPicks.window(); track slot.item.key) {
                @let row = slot.item;
                <li
                    class="row"
                    [appPmdCursorRow]="slot"
                    [class.selected]="listRowKey() === row.key">
                    <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [class.inert]="frozen()"
                        [attr.aria-disabled]="frozen() ? 'true' : null"
                        [attr.aria-pressed]="listRowKey() === row.key"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="store.hoverRow($event, stallPicks, slot.index)"
                        (focus)="stallPicks.pointTo(slot.index)"
                        (click)="selectListRow(row)">
                        {{ t('story.market.list.pick') }}
                    </button>
                </li>
                } @empty {
                <!-- Says WHY, not just "empty": the Sell tab is where a
                     player looks to list what they carry, and the answer
                     is that only vault goods trade (doc 24 §4). -->
                <li class="row empty-row">{{ t('story.market.empty.listable') }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="stallPicks" />
        </div>
        @if (listRow(); as row) {
        <div class="price-form">
            @if (row.kind === 'item' && row.qty > 1) {
            <label class="control" for="post-qty">
                <span>{{ t('story.market.list.qty.label') }}</span>
            </label>
            <input
                id="post-qty"
                type="number"
                inputmode="numeric"
                min="1"
                [max]="maxListQty()"
                [value]="qty()"
                (input)="setQty($event)" />
            }
            <label class="control" for="post-price">
                <span>{{ t('story.market.list.price.label') }}</span>
            </label>
            <input
                id="post-price"
                type="number"
                inputmode="numeric"
                [min]="priceBounds().min"
                [max]="priceBounds().max"
                [value]="price()"
                aria-describedby="post-price-hint"
                (input)="setPrice($event)" />
            <p id="post-price-hint" class="hint">
                {{
                    t('story.market.list.price.hint', {
                        min: priceBounds().min,
                        max: priceBounds().max
                    })
                }}
                @if (referencePrice(row); as reference) {
                <span class="reference">{{
                    t('story.market.reference', { price: reference })
                }}</span>
                }
            </p>
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [disabled]="frozen()"
                (click)="list(row)">
                {{ t('story.market.action.list') }}
            </button>
        </div>
        }
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .reference {
                margin-left: 6px;
                color: var(--pmd-gold-bright, #ffd54f);
            }
        `,
    ],
})
export class StallCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(StallCounterState);
    private readonly market = this.store.market;

    protected readonly frozen = this.store.frozen;
    protected readonly stallCap = this.store.stallCap;
    protected readonly vaultPicks = this.store.vaultPicks;
    protected readonly myListings = this.state.myListings;
    protected readonly listRowKey = this.state.listRowKey;
    protected readonly price = this.state.price;
    protected readonly qty = this.state.qty;

    /** Only `active` rows occupy a stall slot; sold and expired ones are history. */
    protected readonly openListings = computed(() =>
        this.myListings().filter(listing => listing.status === 'active'),
    );

    protected readonly listRow = computed(
        () => this.vaultPicks().find(row => row.key === this.listRowKey()) ?? null,
    );

    /** One stack per listing (doc 24 §2.5), so the qty input stops at the cap. */
    protected readonly maxListQty = computed(() => {
        const row = this.listRow();
        if (!row || row.kind !== 'item') return 1;
        return Math.min(row.qty, MARKET_CONFIG.maxListingQty);
    });

    /**
     * The price band the hint quotes. It is the CONTRACT'S band
     * (`priceBoundsFor`), not a local multiple: the server refuses anything
     * outside it, so a hint computed any other way would be advice that gets
     * the player rejected.
     */
    protected readonly priceBounds = computed(() => {
        const row = this.listRow();
        if (!row || row.kind !== 'item') return POKEMON_PRICE_BOUNDS;
        return priceBoundsFor(row.itemId) ?? POKEMON_PRICE_BOUNDS;
    });

    private readonly load: CounterLoader = async current => {
        const [mine, vault] = await Promise.all([this.market.myListings(), this.market.vault()]);
        if (!current()) return false;
        this.myListings.set(mine.data.items);
        this.store.applyVault(vault.data);
        this.store.source.set(mine.source === 'server' ? vault.source : mine.source);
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

    protected listingLabel(listing: Listing): string {
        return listingLabel(this.store.labels, listing);
    }

    protected pickLabel(row: VaultPick): string {
        return pickLabel(this.store.labels, row);
    }

    protected statusLabel(status: string): string {
        return statusLabel(this.store.labels, status);
    }

    /** Kecleon Imports' asking price for the same good, when there is one. */
    protected referencePrice(row: VaultPick): number | null {
        if (row.kind !== 'item') return null;
        const rule = tradeRuleFor(row.itemId);
        return rule ? importAskFor(rule) : null;
    }

    protected setPrice(event: Event): void {
        this.price.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected setQty(event: Event): void {
        const typed = Math.floor(Number((event.target as HTMLInputElement).value) || 1);
        this.qty.set(Math.max(1, Math.min(this.maxListQty(), typed)));
    }

    protected selectListRow(row: VaultPick): void {
        // Guarded here rather than with [disabled]: these rows keep their
        // focus so the cursor's "index n is row n" holds (doc 29 §3.2).
        if (this.frozen()) return;
        this.listRowKey.set(row.key);
        this.qty.set(row.kind === 'item' ? Math.min(row.qty, MARKET_CONFIG.maxListingQty) : 1);
        this.price.set(this.referencePrice(row) ?? this.priceBounds().min);
    }

    // ─── actions ───

    protected async list(row: VaultPick): Promise<void> {
        const bounds = this.priceBounds();
        // Clamp rather than reject: the hint already quotes the window, and a
        // silent server rejection is a worse answer than a nudged price.
        const priceEach = Math.max(bounds.min, Math.min(bounds.max, this.price()));
        const qty = row.kind === 'item' ? this.qty() : 1;
        const fee = listingFeeFor(priceEach, qty);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.list.confirm.title'),
            body: this.t('story.market.list.confirm.body', {
                good: this.pickLabel(row),
                price: priceEach,
                fee,
            }),
            confirmLabel: this.t('story.market.action.list'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const listed = await this.market.list(
            row.kind === 'item'
                ? { kind: 'item', itemId: row.itemId, qty, priceEach }
                : { kind: 'pokemon', pokemonId: row.pokemonId, qty: 1, priceEach },
        );
        this.store.notice.set(
            listed
                ? this.t('story.market.list.ok', { good: this.pickLabel(row), price: priceEach })
                : this.store.failLine('story.market.list.fail'),
        );
        this.listRowKey.set(null);
        await this.store.afterWrite();
    }

    protected async cancelListing(listing: Listing): Promise<void> {
        // The row stays focusable when the listing is no longer active, so
        // the press is guarded instead (doc 29 §3.2).
        if (listing.status !== 'active') return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.cancel.confirm.title'),
            body: this.t('story.market.cancel.confirm.body', {
                good: this.listingLabel(listing),
            }),
            confirmLabel: this.t('story.market.action.cancel'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const cancelled = await this.market.cancelListing(listing.id);
        this.store.notice.set(
            cancelled
                ? this.t('story.market.cancel.ok')
                : this.store.failLine('story.market.cancel.fail'),
        );
        await this.store.afterWrite();
    }
}
