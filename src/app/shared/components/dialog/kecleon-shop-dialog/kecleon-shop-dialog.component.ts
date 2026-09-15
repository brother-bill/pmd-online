import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import {
    SHOP_PRICING,
    TERRAIN_WARE_ID,
    WARES_CATEGORIES,
    dailyShopStock,
    emoteShelf,
    gardenShelf,
    groundShelf,
    swatchShelf,
    waresCategory,
} from '../../../config/shop.config';
import { BALANCE } from '../../../config/balance.config';
import { TerrainPickerDialogComponent } from '../terrain-picker-dialog/terrain-picker-dialog.component';
import type { TerrainPickerData } from '../terrain-picker-dialog/terrain-picker-dialog.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { getEmoteDef } from '../../../config/emote-registry';
import { EmoteService } from '../../../../core/services/emote/emote.service';
import type { ShopKind, ShopStockEntry, WaresCategory } from '../../../config/shop.config';
import { isPlaceholderFurniture } from '../../../config/furniture-registry';
import { rankForRp } from '../../../lib/dungeon/progression';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import {
    ITEM_REGISTRY,
    WATERING_CAN_ID,
    describeItem,
    getItemDef,
} from '../../../config/item-registry';
import { unlockedWildRows } from '../../../lib/home/garden';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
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

/**
 * One counter row, whichever tab it came from.
 *
 * All three tabs used to render their own `<ul>` with their own copy of the
 * `(mouseenter)`/`(focus)` hover pair on two controls each. One shape for all
 * of them is what lets the dialog hold ONE cursor list (doc 29 §7b) — and
 * with the list owning the cursor, those six handlers become one
 * `pointerenter` that a tap does not fire.
 */
interface ShopRow {
    /** Item id — the key `describeItem` and every handler looks up. */
    key: string;
    name: string;
    /** Stock on the Buy side, owned count on the Sell side. */
    qty: number;
    /** Swatches are one-of-a-kind, so "×1" would be noise. */
    showQty: boolean;
    price: number;
    /** Stuck copies (doc 30 §1.4), Sell side only. */
    stickyQty: number;
    /**
     * This piece still draws as a labelled primitive (doc 31 §7, W4). Said
     * out loud on the shelf, because the counter is where you decide to spend
     * Poké on it and the bag icon beside the name is a real sprite either
     * way — buying a "Bed" and getting a pink rectangle is a surprise the row
     * can cheaply avoid.
     */
    noArt: boolean;
    /** Sold out, or a pile Kecleon will not take. */
    disabled: boolean;
    action: string;
    actionAria: string;
}

export interface KecleonShopDialogData {
    /** Which brother's counter: green sells items (default), purple sells TMs. */
    kind?: ShopKind;
}

/**
 * A tab on some counter: the two every counter has, plus the Wares shelves.
 * `'buy'` means "everything for sale here" and only the non-Wares counters
 * use it — the Wares counter's buy side is its ten shelves.
 */
type ShopTab = 'buy' | 'sell' | WaresCategory;

/**
 * Kecleon Shop (doc 08 §3): seeded daily rotation — same stock for every
 * player — with buy/sell at registry prices against the profile's money.
 * The counter is split like the original game: green Kecleon trades in
 * items, his purple brother in TMs (each side buys back only its wares).
 *
 * ## One cursor list, three tabs (doc 29 §7a / §7b)
 *
 * A row is a name, a price and ONE button, so this is an `appPmdCursorList`
 * and not an Aria grid. It renders the window that fits (`pageSize="auto"`)
 * with an `app-pmd-cursor-rail` under it, and the frame declares
 * `scroll="none"` — there is nothing off-window to scroll to.
 *
 * The tabs share that one list rather than each owning theirs, which is the
 * change doc 29 §7 asked for: the `hovered` signal and the
 * `(mouseenter)`/`(focus)` pair repeated on six controls across three tabs
 * are gone, and the info pane reads the LIST's cursor instead. That matters
 * beyond tidiness — a pane driven by hover is a pane a keyboard player never
 * sees change, and the cursor is the one position both input worlds move.
 *
 * Switching tabs sends the cursor home (`toEdge(-1)`) rather than leaving it
 * where it was: the offset would otherwise survive into a shorter list and
 * show page two's rows under a counter reading "Page 1" — §3.1's bug,
 * arrived at from the other end.
 *
 * ## The Wares counter browses by shelf (doc 31 §4 D1)
 *
 * Three counters have two tabs; the fourth has eleven, because a catalogue
 * that grew from six real props to fifty is one you browse rather than
 * scroll. Its Buy tab became the ten `WARES_CATEGORIES` shelves, and the old
 * Swatches tab became two of them — a swatch's section IS a category, so
 * Wallpaper and Floor need no case of their own. That is the whole change:
 * one more filter on the one list, no second cursor, no second source.
 *
 * A tab is a filter over `buyable()` and nothing else, which is what keeps
 * the Floor shelf able to mix a daily-roll floor prop with the swatch shelf
 * beneath it. `showQty` moved onto the ENTRY for the same reason — asking
 * "which tab am I on" would have got that row wrong.
 *
 * Rows whose art has not been drawn say so (doc 31 §7, W4): a `✎ no art yet`
 * badge, marker + word like the sticky one beside it, so a piece that will
 * place as a labelled rectangle is not a surprise you pay Poké for. The flag
 * is the registry's own `placeholder`, read through
 * `isPlaceholderFurniture()` — the same fact `pnpm run audit:placeholders`
 * counts and the F3 gallery's Placeholders tab lists.
 */
@Component({
    selector: 'app-kecleon-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title" [class.wares]="kind === 'wares'" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="money" role="status" pmdDialogHeader>💰 {{ money() }} Poké</p>
            <div class="tabs" [class.shelves]="kind === 'wares'" role="tablist" pmdDialogHeader>
                @for (t of tabs; track t.key) {
                <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="tab() === t.key"
                    class="tab"
                    [class.active]="tab() === t.key"
                    (click)="switchTab(t.key)">
                    {{ t.label }}
                </button>
                }
            </div>

            <ul
                class="rows"
                [appPmdCursorList]="rows()"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="listLabel()">
                @for (slot of list.window(); track slot.item.key) { @let row = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="name">
                        {{ row.name }}
                        @if (row.showQty) { <small>×{{ row.qty }}</small> }
                        <!-- Marker + word, never colour alone (WCAG 1.4.1) -->
                        @if (row.stickyQty > 0) {
                        <small class="sticky-mark">🔒 {{ stickyMark() }} ×{{ row.stickyQty }}</small>
                        }
                        <!-- Same rule for the art ledger's badge (doc 31 §7) -->
                        @if (row.noArt) {
                        <small class="no-art-mark">✎ {{ noArtMark() }}</small>
                        }
                    </span>
                    <span class="price">{{ row.price }}P</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="row.disabled"
                        [attr.aria-label]="row.actionAria"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="hoverRow($event, slot.index)"
                        (focus)="list.pointTo(slot.index)"
                        (click)="act(row)">
                        {{ row.action }}
                    </button>
                </li>
                } @empty {
                <li class="row empty">{{ emptyMessage() }}</li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />

            <div class="footer" pmdDialogFooter>
                <!-- Reserved info pane (ground-menu pattern): what the row
                     under the CURSOR does, so nobody buys blind. Present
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
            /* A DEFINITE height, not a max-height, and load-bearing rather
               than cosmetic: pageSize="auto" measures the box the frame body
               hands the list, so that box must come from the PANEL. A
               content-sized panel is circular — the rows say how tall the
               body is, the body says how many rows fit — and settles on
               whatever the first paint measured, in practice one row. Same
               call dungeon-select and the register had to make. */
            app-pmd-dialog-frame {
                width: 420px;
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The Wares counter carries ten shelves plus Sell (doc 31 §4 D1)
               where the other three counters carry two or three. Eleven tabs
               do not fit 420px on one line, and flex: 1 would squeeze them
               there anyway and clip the labels — so the strip WRAPS, and the
               panel is wide enough that it wraps to two lines rather than
               four. pageSize="auto" measures whatever is left, so the cost
               of the second line is paid in rows, honestly, not in a clip. */
            app-pmd-dialog-frame.wares {
                width: 560px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .money {
                margin: 2px 0 6px;
                color: var(--pmd-gold-bright);
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* 💰 is not in Pokemon-MD, so this line is sized by the
                   fallback face — state the box rather than let 'normal'
                   re-round it at every used size (ui-scale.config.ts). */
                line-height: 1.2;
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

            .tabs.shelves {
                flex-wrap: wrap;
            }

            /* 1 0 auto, not 1: a shelf tab must never shrink below its
               label, because shrinking is what stops a wrap from happening. */
            .tabs.shelves .tab {
                flex: 1 0 auto;
                /* 5px, not 4: the frame paints its focus ring 5px in from
                   the border edge, so anything tighter puts the ring on the
                   label (dialog-focus-indicator.spec.ts). */
                padding: 5px 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                /* Screen space re-resolves and re-rounds 'normal' at every
                   used size (ui-scale.config.ts); state the box. */
                line-height: 1.2;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: PmdCursorListDirective
                   host-binds overflow: hidden plus flex: 1 1 0, and renders
                   exactly the rows that fit. */
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 button  11 x 1 + 12 padding + 2 border = 25
                 row     25 + 6 padding + 2 border      = 33
                 stride  33 + 2 margin                  = 35

               min-height rather than height, and no overflow: hidden — if a
               future line breaks the arithmetic the rows grow instead of
               silently losing content. */
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: calc(33px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* The cursor's row. Replaces the old .selected class, which was
               driven by a hovered signal only a mouse could move. */
            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .name {
                flex: 1;
                /* A flex item's automatic minimum is min-content — wide
                   enough for the whole unbroken name — so the ellipsis never
                   engages without this. */
                min-width: 0;
                line-height: 1;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window from what it measured. */
            .name,
            .price {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* Sticky pile (doc 30 §1.4): the 🔒 and the word carry it — the
               colour is the third signal, not the only one. line-height 1
               against its own size, not UI_FONT_LINE_HEIGHT: 🔒 is a glyph
               Pokemon-MD lacks, and the game font's 0.625 box would collapse
               the fallback face that renders it. */
            .sticky-mark {
                margin-left: 6px;
                color: #ffcc80;
                line-height: 1;
                white-space: nowrap;
            }

            /* "No art yet" (doc 31 §7): the ✎ and the word carry it, the
               colour is the third signal. Same line-height reasoning as
               .sticky-mark — ✎ is not in the 80-codepoint game font, so this
               span is sized by the fallback face and the game font's 0.625
               box would collapse it. */
            .no-art-mark {
                margin-left: 6px;
                color: #a8c0e0;
                line-height: 1;
                white-space: nowrap;
            }

            .price {
                color: var(--pmd-gold-bright);
                line-height: 1;
            }

            .footer {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }

            /* Reserved, because the text swaps as the cursor moves and a pane
               that sized to each description would resize the shop under the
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
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size, and a button whose box varies with
                   the pane zoom desynchronises the measured window. */
                line-height: 1;
                padding: 6px 12px;
            }

            .close {
                margin-top: 6px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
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
    private readonly records = inject(TownRecordsService);
    private readonly emotes = inject(EmoteService);
    private readonly terrains = inject(HomeTerrainService);
    private readonly dialogs = inject(DialogService);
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

    /**
     * Which tabs this counter has. Three of them are Buy / Sell; the Wares
     * counter is the one that browses by SHELF (doc 31 §4 D1) — its "Buy" is
     * ten category tabs, and the old Swatches tab is two of them (Wallpaper
     * and Floor) because a swatch's section is a category like any other.
     *
     * A shelf with nothing on it today is still a tab, and still works: it
     * says so. Hiding it would make the strip a different shape every day,
     * and a strip whose tabs move is one nobody learns.
     */
    protected readonly tabs: readonly { key: ShopTab; label: string }[] =
        this.kind === 'wares'
            ? [...WARES_CATEGORIES, { key: 'sell' as const, label: 'Sell' }]
            : [
                  { key: 'buy' as const, label: 'Buy' },
                  { key: 'sell' as const, label: 'Sell' },
              ];

    protected readonly tab = signal<ShopTab>(this.tabs[0].key);
    protected readonly money = signal(0);
    protected readonly stock = signal<ShopStockEntry[]>([]);
    protected readonly bag = signal<BagRow[]>([]);
    protected readonly notice = signal('');

    /** The one cursor list: what it points at is what the info pane says. */
    private readonly list = viewChild(PmdCursorListDirective);

    /**
     * The Wares counter's swatch shelf (doc 22 §5.3): never a daily roll,
     * always the whole catalogue this save has EARNED by clearing dungeons.
     */
    protected readonly swatches = computed(() =>
        this.kind === 'wares' ? swatchShelf(this.progress.clearedIds()) : [],
    );

    /**
     * The emote shelf (doc 23 §11.4): the whole catalogue minus what you
     * already own, never a daily roll. Reads the service's `owned` signal,
     * so a purchase takes its own row off the shelf without a refresh.
     */
    protected readonly emoteRows = computed(() =>
        this.kind === 'wares' ? emoteShelf(this.emotes.owned()) : [],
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

    /**
     * Everything this counter will sell today, before the tab filter: the
     * daily roll plus — at the Wares counter — the swatch shelf, which is not
     * a roll at all. One list, so a tab is a FILTER rather than a third
     * source, and `act()` has one place to look a row's id up.
     */
    /**
     * The garden shelf (doc 31 §2.1, D4): the Watering Can until you own one,
     * plus the Wild variants the Garden Ledger has earned. Refreshed with the
     * bag, because owning the can is what takes it off the shelf.
     */
    protected readonly garden = signal<ShopStockEntry[]>([]);

    /**
     * The Ground shelf (doc 33 §3, W5a): one row, always in stock, no roll.
     * Wares only — the other three brothers do not sell land.
     */
    protected readonly ground = computed<ShopStockEntry[]>(() =>
        this.kind === 'wares' ? groundShelf() : [],
    );

    protected readonly buyable = computed<ShopStockEntry[]>(() => [
        ...this.pricedStock(),
        ...this.swatches(),
        ...this.garden(),
        ...this.emoteRows(),
        ...this.ground(),
    ]);

    /** The current tab's rows, in the one shape the cursor list renders. */
    protected readonly rows = computed<ShopRow[]>(() => {
        if (this.tab() === 'sell') {
            return this.pricedBag().map(row => ({
                key: row.itemId,
                name: row.name,
                qty: row.qty,
                showQty: true,
                price: row.sellPrice,
                stickyQty: row.stickyQty,
                noArt: isPlaceholderFurniture(row.itemId),
                action: 'Sell',
                disabled: row.qty - row.stickyQty <= 0,
                actionAria: `Sell ${row.name} for ${row.sellPrice}`,
            }));
        }
        const tab = this.tab();
        const buyable = this.buyable().filter(
            entry => tab === 'buy' || waresCategory(entry.itemKey) === tab,
        );
        return buyable.map(entry => ({
            key: entry.itemKey,
            // An emote's row carries its id; its NAME is an i18n key, and
            // the shelf is built by a pure config function that cannot
            // translate. This is the one place that can.
            name: this.rowName(entry.itemKey),
            qty: entry.qty,
            // A swatch is one-of-a-kind; "×1" on every row is noise. The
            // ENTRY says so, not the tab: the Floor shelf mixes floor
            // swatches with the day's floor-decor rows (doc 31 §4 D1).
            showQty: !entry.unique,
            price: entry.buyPrice,
            stickyQty: 0,
            noArt: isPlaceholderFurniture(entry.itemKey),
            disabled: entry.qty === 0,
            action: 'Buy',
            actionAria: `Buy ${entry.name} for ${entry.buyPrice}`,
        }));
    });

    /** The tab's own label, for the two places that name the list out loud. */
    private readonly tabLabel = computed(
        () => this.tabs.find(t => t.key === this.tab())?.label ?? 'Stock',
    );

    protected readonly listLabel = computed(() =>
        this.tab() === 'sell'
            ? 'Items you can sell'
            : this.kind === 'wares'
              ? `${this.tabLabel()} shelf`
              : `${this.title} stock`,
    );

    protected readonly emptyMessage = computed(() => {
        const tab = this.tab();
        if (tab === 'sell') return this.emptyBagMessage;
        // The swatch shelves say WHY they are empty — it is not the roll,
        // it is that you have not cleared anywhere yet (doc 22 §5.3).
        if (tab === 'wallpaper' || tab === 'floor') {
            const shelf =
                tab === 'wallpaper'
                    ? 'Kecleon: “Wallpaper? Clear a dungeon and bring me the memory of ' +
                      'it — that’s how a wallpaper gets made.”'
                    : 'Kecleon: “Nothing for the floor today. Clear a dungeon and bring ' +
                      'me the memory of it — that’s how a floor gets made.”';
            return shelf;
        }
        // The emote shelf is never a daily roll, so "come back tomorrow" would
        // be a lie: empty means you own every one of them.
        if (tab === 'emotes') {
            return 'Kecleon: “You’ve bought every emote I stock! Try the dojo, the pond or your garden for the rest.”';
        }
        if (this.kind === 'wares') {
            return `Kecleon: “No ${this.tabLabel().toLowerCase()} on that shelf today — come back tomorrow!”`;
        }
        return 'Sold out for today — come back tomorrow!';
    });

    /**
     * Effect text for the row under the CURSOR (falls back to the first row
     * before anything has moved). Driven by the list rather than by a
     * `hovered` signal a mouse was the only thing that could move — the
     * pane a keyboard player never saw change was the defect doc 29 §7 filed.
     */
    protected readonly infoText = computed(() => {
        const rows = this.rows();
        if (rows.length === 0) return '';
        const key = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)]?.key ?? '';
        if (!key) return '';
        // An emote is not in ITEM_REGISTRY, so describeItem has nothing to
        // say about it — the pane says what KIND it is instead, which is the
        // thing a buyer is actually choosing between.
        const emote = getEmoteDef(key);
        if (emote) return this.trans.instant(`story.emote.kind.${emote.kind}`);
        // Nor is the Ground row: what it sells is the camp you are standing
        // on, and the pane names the one you are standing on now.
        if (key === TERRAIN_WARE_ID) {
            return this.trans.instant('story.home.terrain.ware.info', {
                ground: this.trans.instant(this.terrains.def().nameKey),
            });
        }
        return describeItem(key);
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

    /**
     * Tabs share one list, so the cursor has to come home with them: left
     * where it was, a stale OFFSET survives into a shorter list and the
     * window shows page two's rows under a counter reading "Page 1" (§3.1).
     * `toEdge` is the move that pulls the window with it; `pointTo` would
     * move only the cursor.
     */
    protected switchTab(tab: ShopTab): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        this.list()?.toEdge(-1);
    }

    /**
     * Mouse hover moves the cursor (and with it the info pane); a TAP does
     * neither (doc 29 §3.4). `pointerenter` fires for touch too, and a
     * phantom preview before the tap's own activation is exactly the
     * double-fire that gate exists to stop.
     */
    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }

    /** One row's button: which counter it is decides what the press means. */
    protected async act(row: ShopRow): Promise<void> {
        if (this.tab() === 'sell') {
            const bagRow = this.pricedBag().find(r => r.itemId === row.key);
            if (bagRow) await this.sell(bagRow);
            return;
        }
        const entry = this.buyable().find(e => e.itemKey === row.key);
        if (entry) await this.buy(entry);
    }

    protected async buy(entry: ShopStockEntry): Promise<void> {
        if (entry.qty <= 0) return;
        // An emote is NOT a bag item (doc 23 §11.4): it takes no slot, so
        // none of the bag-cap dance below applies to it, and what it grants
        // is a row in profile.settings rather than an inventory stack.
        if (getEmoteDef(entry.itemKey)) {
            await this.buyEmote(entry);
            return;
        }
        // Neither is the ground under your house (doc 33 §3, W5a). Handled
        // before the bag-cap dance below for the same reason: there is no
        // slot to make room in, and `canAddToBag` would refuse a row that
        // never touches the bag.
        if (entry.itemKey === TERRAIN_WARE_ID) {
            await this.buyGround();
            return;
        }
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

    /**
     * Buy an emote. Same wallet, different grant: `spendMoney` first (so a
     * player who is short is never granted), then `EmoteService` records it
     * and drops it on the first free wheel slot — a purchase that then needs
     * a second trip to an arranging panel before it does anything reads as
     * broken.
     */
    private async buyEmote(entry: ShopStockEntry): Promise<void> {
        if (this.emotes.isOwned(entry.itemKey)) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set("Kecleon: “You're a little short on Poké, friend!”");
            return;
        }
        await this.emotes.grantPurchase(entry.itemKey);
        this.notice.set(`Bought ${this.rowName(entry.itemKey)}!`);
        await this.refresh();
    }

    /**
     * Move the base onto another camp (doc 33 §3, W5a).
     *
     * The PICKER charges, not this: the price has to be paid for the terrain
     * the player actually settles on, and a counter that took the money
     * before the dialog opened would charge for a browse. So the row hands
     * the price over and the dialog does money-then-ground in that order,
     * the same rule `HomeDeedsService.buy` states.
     */
    private async buyGround(): Promise<void> {
        const before = this.terrains.terrain();
        const data: TerrainPickerData = { price: BALANCE.terrainRepickPrice };
        const ref = this.dialogs.open<TerrainPickerDialogComponent, unknown>(
            TerrainPickerDialogComponent,
            { data, backdropClass: 'cdk-overlay-transparent-backdrop' },
        );
        await firstValueFrom(ref.closed);
        const after = this.terrains.terrain();
        this.notice.set(
            after === before
                ? this.trans.instant('story.home.terrain.ware.kept')
                : this.trans.instant('story.home.terrain.ware.moved', {
                      ground: this.trans.instant(this.terrains.def().nameKey),
                  }),
        );
        await this.refresh();
    }

    /** Emote rows carry an id; everything else already carries a name. */
    private rowName(itemKey: string): string {
        if (itemKey === TERRAIN_WARE_ID) {
            return this.trans.instant('story.home.terrain.ware.name');
        }
        const emote = getEmoteDef(itemKey);
        return emote ? this.trans.instant(emote.nameKey) : (ITEM_CONFIGS[itemKey]?.name ?? itemKey);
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

    /** One phrase for the placeholder state, beside the ✎ marker. */
    protected noArtMark(): string {
        return this.trans.instant('story.shop.noArt.marker');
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
        if (this.kind !== 'wares') return;
        // Owning the can is what takes it off the shelf, so this is read from
        // the bag AND the storeroom — a can put away in Kangaskhan's box is
        // still a can you own (doc 31 §2.1's "one-time buy").
        const stored = await this.save.getStorage();
        const ownsWateringCan =
            bag.some(entry => entry.itemId === WATERING_CAN_ID && entry.qty > 0) ||
            stored.some(entry => entry.itemId === WATERING_CAN_ID && entry.qty > 0);
        const record = await this.records.garden();
        this.garden.set(
            gardenShelf({ ownsWateringCan, wildRows: unlockedWildRows(record) }),
        );
    }
}
