import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { SHOP_PRICING, dailyShopStock, swatchShelf } from '../../../config/shop.config';
import type { ShopKind, ShopStockEntry } from '../../../config/shop.config';
import { rankForRp } from '../../../lib/dungeon/progression';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { ITEM_REGISTRY, describeItem, getItemDef } from '../../../config/item-registry';
import { HAGGLER_DISCOUNT, hagglerActiveFor } from '../../../lib/dungeon/turn-system/iq-skills';
import { getPMDSpecies } from '../../../lib/pokemon-data';
import { ProgressService } from '../../../../core/services/progress/progress.service';

interface BagRow {
    itemId: string;
    name: string;
    qty: number;
    sellPrice: number;
    /** Stuck copies (doc 30 §1.4) — Kecleon won't buy those. */
    stickyQty: number;
}

export interface KecleonShopDialogData {
    /** Which brother's counter: green sells items (default), purple sells TMs. */
    kind?: ShopKind;
}

/**
 * Kecleon Shop (doc 08 §3): seeded daily rotation — same stock for every
 * player — with buy/sell at registry prices against the profile's money.
 * The counter is split like the original game: green Kecleon trades in
 * items, his purple brother in TMs (each side buys back only its wares).
 */
@Component({
    selector: 'app-kecleon-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="money" role="status" pmdDialogHeader>💰 {{ money() }} Poké</p>
            <div class="tabs" role="tablist" pmdDialogHeader>
                <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="tab() === 'buy'"
                    class="tab"
                    [class.active]="tab() === 'buy'"
                    (click)="tab.set('buy')">
                    Buy
                </button>
                @if (kind === 'wares') {
                <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="tab() === 'swatches'"
                    class="tab"
                    [class.active]="tab() === 'swatches'"
                    (click)="tab.set('swatches')">
                    Swatches
                </button>
                }
                <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="tab() === 'sell'"
                    class="tab"
                    [class.active]="tab() === 'sell'"
                    (click)="tab.set('sell')">
                    Sell
                </button>
            </div>

            @if (tab() === 'swatches') {
            <ul class="rows">
                @for (entry of swatches(); track entry.itemKey) {
                <li class="row" [class.selected]="hovered() === entry.itemKey">
                    <span
                        class="name"
                        (mouseenter)="hovered.set(entry.itemKey)"
                        (focus)="hovered.set(entry.itemKey)">
                        {{ entry.name }}</span>
                    <span class="price">{{ entry.buyPrice }}P</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="'Buy ' + entry.name + ' for ' + entry.buyPrice"
                        (mouseenter)="hovered.set(entry.itemKey)"
                        (focus)="hovered.set(entry.itemKey)"
                        (click)="buy(entry)">
                        Buy
                    </button>
                </li>
                } @empty {
                <li class="row">
                    Kecleon: “Swatches? Clear a dungeon and bring me the memory of
                    it — that's how a wallpaper gets made.”
                </li>
                }
            </ul>
            } @else if (tab() === 'buy') {
            <ul class="rows">
                @for (entry of pricedStock(); track entry.itemKey) {
                <li class="row" [class.selected]="hovered() === entry.itemKey">
                    <span
                        class="name"
                        (mouseenter)="hovered.set(entry.itemKey)"
                        (focus)="hovered.set(entry.itemKey)">
                        {{ entry.name }} <small>×{{ entry.qty }}</small></span>
                    <span class="price">{{ entry.buyPrice }}P</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="entry.qty === 0"
                        [attr.aria-label]="'Buy ' + entry.name + ' for ' + entry.buyPrice"
                        (mouseenter)="hovered.set(entry.itemKey)"
                        (focus)="hovered.set(entry.itemKey)"
                        (click)="buy(entry)">
                        Buy
                    </button>
                </li>
                } @empty {
                <li class="row">Sold out for today — come back tomorrow!</li>
                }
            </ul>
            } @else {
            <ul class="rows">
                @for (row of pricedBag(); track row.itemId) {
                <li class="row" [class.selected]="hovered() === row.itemId">
                    <span
                        class="name"
                        (mouseenter)="hovered.set(row.itemId)"
                        (focus)="hovered.set(row.itemId)">
                        {{ row.name }} <small>×{{ row.qty }}</small>
                        <!-- Marker + word, never colour alone (WCAG 1.4.1) -->
                        @if (row.stickyQty > 0) {
                        <small class="sticky-mark">🔒 {{ stickyMark() }} ×{{ row.stickyQty }}</small>
                        }</span>
                    <span class="price">{{ row.sellPrice }}P</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="row.qty - row.stickyQty <= 0"
                        [attr.aria-label]="'Sell ' + row.name + ' for ' + row.sellPrice"
                        (mouseenter)="hovered.set(row.itemId)"
                        (focus)="hovered.set(row.itemId)"
                        (click)="sell(row)">
                        Sell
                    </button>
                </li>
                } @empty {
                <li class="row">{{ emptyBagMessage }}</li>
                }
            </ul>
            }

            <div class="footer" pmdDialogFooter>
                <!-- Reserved info pane (ground-menu pattern): what the
                     highlighted item does, so nobody buys blind. Present
                     only when there IS a description — an empty tab used to
                     reserve three blank lines and its rule above the
                     Leave button for nothing. -->
                @if (infoText(); as info) {
                <div class="info" role="note">{{ info }}</div>
                }
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
                }
                <button type="button" class="pmd-button action close" (click)="dialogRef.close()">
                    Leave
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Content-sized frame, viewport-capped (pmd-menu-panel model,
               2026-07-21). The old fixed 70dvh height + pinned footer left
               a ~2-row body on 1440p and could run past the letterboxed
               canvas on non-16:9 windows — only the LIST scrolls now. */
            /* No max-height of its own: the frame's 92dvh is the only cap.
               The 85dvh that used to be here cost the stock list a row on
               every viewport that had the height to spare. */
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .money {
                margin: 2px 0 6px;
                color: var(--pmd-gold-bright);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                padding: 6px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            /* The list is the scroll region (scroll="child" on the frame):
               header/footer stay visible, tab switches keep a stable body.

               It takes the whole body rather than a fixed 45dvh slice of
               the screen. The fixed height was both too small where there
               was room (5 of 10 stock rows on a 1080p desktop, with the
               body 45dvh and the frame allowed 85) and too big where there
               was not, where it just shrank to whatever was left anyway —
               so it never described the list's real height at any size.

               flex-basis stays AUTO. With a zero basis the list contributes
               nothing to the content-sized panel's height, and the shop
               shrink-wraps to its own chrome with a zero-height body —
               measured, ten visible rows to none. */
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1 1 auto;
                min-height: 0;
                overflow-y: auto;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.selected {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .name {
                flex: 1;
                cursor: pointer;
            }

            /* Sticky pile (doc 30 §1.4): the 🔒 and the word carry it — the
               colour is the third signal, not the only one. */
            .sticky-mark {
                margin-left: 6px;
                color: #ffcc80;
                white-space: nowrap;
            }

            .price {
                color: var(--pmd-gold-bright);
            }

            .footer {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }

            /* Reserved, because the text swaps on hover and a pane that
               sized to each description would resize the shop under the
               cursor — but TWO lines, and shrinkable to one. Three lines
               held unconditionally is what made this footer 233px of a
               918px panel on a 1080p desktop while the stock list showed
               five of ten rows. */
            .info {
                flex: 0 1 auto;
                margin-top: 6px;
                padding: 4px 8px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: #80d8ff;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1) + 6px);
                min-height: calc(1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 12px;
            }

            .close {
                margin-top: 6px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class KecleonShopDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly data = inject<KecleonShopDialogData | null>(DIALOG_DATA, { optional: true });
    private readonly progress = inject(ProgressService);
    private readonly trans = inject(TranslateService);

    protected readonly kind: ShopKind = this.data?.kind ?? 'items';
    protected readonly title =
        this.kind === 'tms'
            ? 'Kecleon TM Shop'
            : this.kind === 'megas'
              ? 'Mega Stones'
              : this.kind === 'wares'
                ? 'Kecleon Wares'
                : 'Kecleon Shop';

    protected readonly tab = signal<'buy' | 'sell' | 'swatches'>('buy');
    protected readonly money = signal(0);
    protected readonly stock = signal<ShopStockEntry[]>([]);
    protected readonly bag = signal<BagRow[]>([]);
    protected readonly notice = signal('');
    /** Item key the cursor rests on — drives the info pane. */
    protected readonly hovered = signal<string>('');

    /**
     * The Wares counter's swatch shelf (doc 22 §5.3): never a daily roll,
     * always the whole catalogue this save has EARNED by clearing dungeons.
     */
    protected readonly swatches = computed(() =>
        this.kind === 'wares' ? swatchShelf(this.progress.clearedIds()) : [],
    );

    /** Haggler IQ (doc 16): 0.2 while the team leader has it unlocked. */
    private readonly hagglerDiscount = signal(0);
    /** Stock with the Haggler buy discount applied (what buy() charges). */
    protected readonly pricedStock = computed(() =>
        this.stock().map(e => ({
            ...e,
            buyPrice: Math.max(1, Math.round(e.buyPrice * (1 - this.hagglerDiscount()))),
        })),
    );
    /** Bag rows with the Haggler sell bonus applied (what sell() pays). */
    protected readonly pricedBag = computed(() =>
        this.bag().map(r => ({
            ...r,
            sellPrice: Math.round(r.sellPrice * (1 + this.hagglerDiscount())),
        })),
    );

    /** Effect text for the highlighted item (falls back to the first row). */
    protected readonly infoText = computed(() => {
        const key =
            this.hovered() ||
            (this.tab() === 'buy'
                ? this.stock()[0]?.itemKey
                : this.tab() === 'swatches'
                  ? this.swatches()[0]?.itemKey
                  : this.bag()[0]?.itemId) ||
            '';
        return key ? describeItem(key) : '';
    });

    constructor() {
        // Stock quality/size scales with team rank tier (doc 08 §3)
        void this.save.getProfile().then(profile => {
            const tier = rankForRp(profile.rankPoints).tier;
            this.stock.set(
                dailyShopStock(new Date().toISOString().slice(0, 10), tier, this.kind),
            );
        });
        // Haggler IQ (doc 16): the team leader's skill sets the counter's mood
        void this.save.getLeader().then(leader => {
            if (!leader) return;
            const eggGroups = getPMDSpecies(leader.species)?.eggGroups ?? [];
            if (hagglerActiveFor(leader.iq, leader.dexNo, eggGroups)) {
                this.hagglerDiscount.set(HAGGLER_DISCOUNT);
                this.notice.set('Kecleon: “A sharp-eyed haggler! Special prices, friend!”');
            }
        });
        void this.refresh();
    }

    protected async buy(entry: ShopStockEntry): Promise<void> {
        if (entry.qty <= 0) return;
        // Rank bag cap applies to hub buys too (doc 04 DoD) — but a full
        // bag OFFERS the make-room panel rather than just saying no (owner,
        // 2026-09-12). Checked before any money moves, and re-checked after,
        // so a player who made no room is never charged.
        if (!(await this.save.canAddToBag(entry.itemKey))) {
            const madeRoom = await this.grants.offerRoomFor(entry.itemKey, 1, 'shop');
            if (!madeRoom || !(await this.save.canAddToBag(entry.itemKey))) {
                this.notice.set('Kecleon: “Your bag is stuffed full! Make some room first.”');
                return;
            }
        }
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set("Kecleon: “You're a little short on Poké, friend!”");
            return;
        }
        // Throwable ammo sells by the handful (3–5), matching floor drops —
        // one rock per purchase made ammo pointless to buy
        const bundle =
            getItemDef(entry.itemKey)?.category === 'throwable'
                ? 3 + Math.floor(Math.random() * 3)
                : 1;
        await this.save.addToBag(entry.itemKey, bundle);
        this.stock.update(rows =>
            rows.map(r => (r.itemKey === entry.itemKey ? { ...r, qty: r.qty - 1 } : r)),
        );
        this.notice.set(bundle > 1 ? `Bought ${entry.name} ×${bundle}!` : `Bought ${entry.name}!`);
        await this.refresh();
    }

    protected readonly emptyBagMessage =
        this.kind === 'tms'
            ? 'You have no TMs to sell.'
            : this.kind === 'megas'
              ? 'You have no Mega Stones to sell.'
              : this.kind === 'wares'
                ? 'You have no furniture to sell.'
                : 'Your bag is empty.';

    /** Which counter buys a given item back. */
    private sellableHere(itemId: string): boolean {
        const item = ITEM_REGISTRY[itemId];
        if (this.kind === 'megas') return item?.megaStone === true;
        if (this.kind === 'tms') return item?.category === 'tm';
        if (this.kind === 'wares') return item?.category === 'furniture';
        // The green counter never buys back furniture — that is the cousin's
        // trade, and the split is what keeps each counter's list readable.
        return item?.category !== 'tm' && item?.category !== 'furniture' && !item?.megaStone;
    }

    /** One word for the sticky state, beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.trans.instant('story.bag.sticky.marker');
    }

    protected async sell(row: BagRow): Promise<void> {
        // A stuck pile can't be sold either (doc 30 §1.4). `removeFromBag`
        // already refuses it — this is so the refusal is SAID, instead of
        // the Sell button appearing broken.
        if (row.qty - row.stickyQty <= 0) {
            this.notice.set(this.trans.instant('story.bag.sticky.cantDeposit'));
            return;
        }
        const removed = await this.save.removeFromBag(row.itemId, 1);
        if (!removed) return;
        await this.save.earnMoney(row.sellPrice);
        this.notice.set(`Sold ${row.name} for ${row.sellPrice} Poké.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.money.set(profile.money);
        const bag = await this.save.getBag();
        this.bag.set(
            bag
                // Each counter buys back only its own wares (TMs / mega
                // stones / everything else)
                .filter(entry => this.sellableHere(entry.itemId))
                .map(entry => ({
                    itemId: entry.itemId,
                    name: ITEM_CONFIGS[entry.itemId]?.name ?? entry.itemId,
                    qty: entry.qty,
                    sellPrice: SHOP_PRICING[entry.itemId]?.sellPrice ?? 10,
                    stickyQty: entry.stickyQty,
                })),
        );
    }
}
