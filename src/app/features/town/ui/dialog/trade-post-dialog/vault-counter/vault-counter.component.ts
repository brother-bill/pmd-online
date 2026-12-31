import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { LibGameButtonDirective, LibGameStepperComponent } from '@singularity/ngx-ui';
import type { LibGameStepperCorrection, LibGameStepperValueText } from '@singularity/ngx-ui';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Withdrawal } from '@singularity/pmd-contracts';
import { VaultWithdrawalService } from '../../../../services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../../services/vault-withdrawal.service';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../../shared/components/cursor-list/pmd-pager.directive';
import { ItemIconComponent } from '../../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdItemShelfComponent } from '../../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../../shared/components/item-icon/item-shelf.component';
import { PokemonIconComponent } from '../../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../../../../../../shared/components/species-art-note/species-art-cache';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
} from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { TRADE_SUMMARY_ITEM_GLYPH } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { BALANCE, MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { hasItemIcon } from '../../../../../../shared/lib/items/item-icon';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { clamp } from '../../../../../../shared/lib/util/clamp';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, TradePostSummary, VaultRow } from '../trade-post-store';
import { itemName, pickLabel } from '../trade-post-labels';

/** The coin over the wallet's tile: the header's own, beside its words. */
const COIN_GLYPH = '💰';

/** What a row is, for the words: the wallet's Poké, an item stack, or a Pokémon. */
type GoodKind = 'poke' | 'item' | 'pokemon';

/** One of the pane's Withdraw buttons, tracked by KIND so focus survives a step. */
interface WithdrawMove {
    readonly kind: 'one' | 'some' | 'all';
    readonly qty: number;
    readonly label: string;
    readonly aria: string;
}

/**
 * Each kind's words, written out (validate:story-keys reads literals): where
 * the good lands, the step header's "get" line, and the pane's buttons.
 */
const KIND_KEYS: Readonly<
    Record<
        GoodKind,
        {
            readonly lands: string;
            readonly into: string;
            readonly one: string;
            readonly oneAria: string;
            readonly some: string;
            readonly someAria: string;
            readonly all: string;
            readonly allAria: string;
        }
    >
> = {
    poke: {
        lands: 'story.market.vault.lands.poke',
        into: 'story.market.summary.intoBank',
        one: 'story.market.vault.withdraw.poke.one',
        oneAria: 'story.market.vault.withdraw.poke.oneAria',
        some: 'story.market.vault.withdraw.poke.some',
        someAria: 'story.market.vault.withdraw.poke.someAria',
        all: 'story.market.vault.withdraw.poke.all',
        allAria: 'story.market.vault.withdraw.poke.allAria',
    },
    item: {
        lands: 'story.market.vault.lands.item',
        into: 'story.market.summary.intoBag',
        one: 'story.market.vault.withdraw.item.one',
        oneAria: 'story.market.vault.withdraw.item.oneAria',
        some: 'story.market.vault.withdraw.item.some',
        someAria: 'story.market.vault.withdraw.item.someAria',
        all: 'story.market.vault.withdraw.item.all',
        allAria: 'story.market.vault.withdraw.item.allAria',
    },
    // A Pokémon is one: it never gets the stepper or the three buttons.
    pokemon: {
        lands: 'story.market.vault.lands.pokemon',
        into: 'story.market.summary.intoStorage',
        one: 'story.market.action.withdraw',
        oneAria: 'story.market.vault.withdraw.aria',
        some: 'story.market.action.withdraw',
        someAria: 'story.market.vault.withdraw.aria',
        all: 'story.market.action.withdraw',
        allAria: 'story.market.vault.withdraw.aria',
    },
};

/** The words of a typed amount of Poké the stepper had to correct, one key per reason. */
const CORRECTION_KEYS: Readonly<Record<LibGameStepperCorrection['reason'], string>> = {
    invalid: 'story.market.vault.poke.correct.invalid',
    below: 'story.market.vault.poke.correct.below',
    above: 'story.market.vault.poke.correct.above',
};

let nextId = 0;

/**
 * The Vault counter (doc 24 §5): the one-way door out of the Post, laid out
 * the way Kangaskhan Storage's Withdraw is.
 *
 * ## Layout: the shop's shelf
 *
 * `app-pmd-item-shelf`, the Kecleon counters' layout: an `appPmdIconGrid` +
 * `appPmdItemTileFit` grid of tiles with its rail, and the detail pane beside
 * it (under it on a portrait phone). The rail is the shelf's one pager, and
 * there is none while the shelf fits on one page (`hideSingle`). The tiles,
 * in order:
 *
 * - **The wallet**, its own tile: the coin and "250 P", while the Post holds
 *   any Poké for the team.
 * - **Items**: the bag icon, the name and the stack as the badge.
 * - **Pokémon**: the portrait (`app-pokemon-icon`) and "Name Lv n", or the
 *   species alone when the Register has no level for it.
 *
 * The pane says what the good is, then How many: a `lib-game-stepper`
 * bounded by the stack and the wire's cap (`MARKET_CONFIG.maxListingQty`
 * an item, `MARKET_CONFIG.maxPrice` Poké; the wallet's field takes typed
 * digits and corrects them out loud). A Pokémon is one and has no stepper.
 * One line says where the good lands (the bag, else Kangaskhan's storage;
 * the team's storage; the bank account), and it describes the buttons:
 * Withdraw one, Withdraw ×n (the stepper's number) and Withdraw all, the
 * three storage's pane offers, or a single Withdraw for a good of one.
 *
 * While a good is under the cursor the shell's step header
 * (`store.summary`) says the same: give the good from the Post vault, get
 * it into the bag, storage or bank, with Pelipper, and where it stands.
 *
 * ## The door
 *
 * A Withdraw asks first, restating how many and where they go, and that
 * nothing withdrawn goes back in. The claimed withdrawal then goes to
 * `VaultWithdrawalService.deliver`, into the save at most once per id, and
 * every outcome is narrated in the footer: landed (in the bag, in storage,
 * on the team, in the bank), a duplicate, gated Poké, a good this build
 * cannot place, a refused claim, and an ack the Post refused after the
 * goods landed.
 *
 * A frozen account may still withdraw (doc 24 §9): only trading stops.
 *
 * ## Keys
 *
 * Arrows, the d-pad and Tab move the grid's cursor; a press (click, tap,
 * Enter, Space, A) opens the pane with focus on How many (else the one
 * Withdraw). Up/Down, PageUp/PageDown and Home/End are the stepper's, LT/RT
 * step it by its big step, and Enter goes on to Withdraw ×n, so a second,
 * deliberate press withdraws. Escape or B in the pane goes back to the tile.
 *
 * Windowed, so the frame does not scroll (`store.scroll` is `'none'`, doc 29
 * §7b).
 */
@Component({
    selector: 'app-trade-post-vault-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameStepperComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdCursorRailComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdItemShelfComponent,
        PmdPagerDirective,
        ItemIconComponent,
        PokemonIconComponent,
    ],
    template: `
        <app-pmd-item-shelf class="vault-shelf" [detail]="detail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #vaultGrid="appPmdIconGrid"
                [appPmdIconGrid]="vaultRows()"
                [appPmdItemTileFit]="vaultRows().length"
                [ariaLabel]="t('story.market.tabs.vault')">
                @for (gridRow of vaultGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.key) {
                    @let row = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="tileName(row)"
                            [iconId]="tileIcon(row)"
                            [glyph]="tileGlyph(row)"
                            [qty]="tileQty(row)"
                            [detail]="tileDetail(row)"
                            detailTone="note"
                            [active]="slot.active"
                            [attr.aria-label]="cellLabel(row)"
                            (iconFailed)="iconFailed($event)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                            @if (row.pick?.kind === 'pokemon') {
                            <app-pokemon-icon class="art" [portraitUrl]="portrait(row)" [shiny]="shiny(row)" />
                            }
                        </button>
                    </span>
                    }
                </li>
                } @empty {
                <!-- Says how goods get here: only goods held at the Post
                     are in it, never the bag (doc 24 §4). -->
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{ t('story.market.vault.empty') }}</span>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="vaultGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selected(); as row) {
                @if (row.pick?.kind === 'pokemon') {
                <app-pokemon-icon class="art" [portraitUrl]="portrait(row)" [shiny]="shiny(row)" />
                } @else if (tileIcon(row); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ tileGlyph(row) }}
                }
                }
            </ng-container>
            <!-- How many, where it lands, and the moves. A page owner
                 (appPmdPager): while focus is in here LT/RT step the
                 number by its big step and never turn the shelf behind it. -->
            <div
                class="moves"
                pmdShelfActions
                appPmdPager
                (pmdPageTurn)="nudge($event)">
                @if (selected(); as row) {
                @if (maxQty() > 1) {
                <div class="step">
                    <span class="step-label" aria-hidden="true">{{ qtyLabel() }}</span>
                    @if (row.pick === null) {
                    <lib-game-stepper
                        #qtyStepper
                        class="qty poke"
                        editable
                        [value]="pickQty()"
                        (valueChange)="setQty($event)"
                        [min]="1"
                        [max]="maxQty()"
                        [bigStep]="pokeBigStep"
                        [label]="qtyLabel()"
                        [decreaseLabel]="t('story.market.vault.poke.less')"
                        [increaseLabel]="t('story.market.vault.poke.more')"
                        [valueText]="pokeText"
                        [correctionText]="correctionText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onQtyKeydown($event)" />
                    } @else {
                    <lib-game-stepper
                        #qtyStepper
                        class="qty"
                        [value]="pickQty()"
                        (valueChange)="setQty($event)"
                        [min]="1"
                        [max]="maxQty()"
                        [bigStep]="qtyBigStep"
                        [label]="qtyLabel()"
                        [decreaseLabel]="t('story.market.list.qty.less')"
                        [increaseLabel]="t('story.market.list.qty.more')"
                        [valueText]="qtyText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onQtyKeydown($event)" />
                    }
                </div>
                }
                <p class="lands" [id]="landsId">{{ t(keysFor(row).lands) }}</p>
                <div class="buttons">
                    @for (move of moves(); track move.kind) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.data-move]="move.kind"
                        [attr.aria-label]="move.aria"
                        [attr.aria-describedby]="landsId"
                        (click)="withdraw(row, move.qty)">
                        {{ move.label }}
                    </button>
                    }
                </div>
                }
            </div>
        </app-pmd-item-shelf>
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            /* The gap between tiles, the one the tile fit counts with. */
            .vault-shelf {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* No flex or overflow here: PmdIconGridDirective host-binds
               them, so the measured box is what the shelf had left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            /* Never wraps: a wrapped row is a row of another height, which
               desynchronizes the measured window (doc 29 §6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* Only the tile's wrapper: the tile is a FIXED box the fit
               directive sizes, and the ring clearance belongs to the button
               inside it. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            /* The empty cell holds no widget, so it IS the focus target and
               keeps the clearance floor. */
            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .art {
                width: 100%;
                height: 100%;
            }

            /* How many, where it lands, the moves: one step a line. */
            .moves {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: var(--ui-space-3, 6px);
                width: 100%;
            }

            .step {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
            }

            .step-label {
                flex-basis: 100%;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .moves lib-game-stepper {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .lands {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .buttons {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 10px);
            }
        `,
    ],
})
export class VaultCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly withdrawals = inject(VaultWithdrawalService);
    private readonly dialogService = inject(DialogService);
    private readonly market = this.store.market;
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly qtyBigStep = MARKET.withdrawQtyBigStep;
    protected readonly pokeBigStep = MARKET.withdrawPokeBigStep;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    protected readonly landsId = `pmd-vault-lands-${nextId++}`;

    protected readonly signedIn = this.store.signedIn;
    protected readonly vaultRows = this.store.vaultRows;

    /** Portraits for the Pokémon tiles, one lookup per species. */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** Item ids whose every icon link failed: they draw the parcel instead. */
    private readonly brokenIcons = signal(new Set<string>());
    /** A withdrawal is still landing: a second press waits for it. */
    private acting = false;

    private readonly cursor = signal(0);
    /** How many the player chose, and for which good: another good starts afresh. */
    private readonly picked = signal<{ key: string; qty: number } | null>(null);
    /**
     * How the last withdrawal of exactly this good and amount went, so the
     * step header keeps saying it until the player changes something.
     */
    private readonly result = signal<{ signature: string; ok: boolean } | null>(null);

    private readonly vaultGrid = viewChild<PmdIconGridDirective<VaultRow>>('vaultGrid');
    private readonly qtyStepper = viewChild<LibGameStepperComponent>('qtyStepper');

    protected readonly selected = computed<VaultRow | null>(() => {
        const rows = this.vaultRows();
        return rows[Math.min(this.cursor(), rows.length - 1)] ?? null;
    });

    /** The most one withdrawal may take: the stack or the balance, under the wire's cap. */
    protected readonly maxQty = computed(() => {
        const row = this.selected();
        if (!row) return 1;
        if (row.pick === null) return Math.max(1, Math.min(this.store.wallet(), MARKET_CONFIG.maxPrice));
        if (row.pick.kind === 'item') return Math.max(1, Math.min(row.pick.qty, MARKET_CONFIG.maxListingQty));
        return 1;
    });

    /**
     * How many, held inside what the good allows now (a refresh may have
     * shrunk it). An item starts at one, as storage's picker does; the
     * wallet starts at all of it, what one press withdrew before.
     */
    protected readonly pickQty = computed(() => {
        const row = this.selected();
        const picked = this.picked();
        if (!row) return 1;
        const start = row.pick === null ? this.maxQty() : 1;
        return clamp(picked?.key === row.key ? picked.qty : start, 1, this.maxQty());
    });

    protected readonly qtyLabel = computed(() =>
        this.t(this.selected()?.pick === null ? 'story.market.vault.poke.label' : 'story.market.list.qty.label'),
    );

    /** The pane's buttons: one, this many and all; a single Withdraw for a good of one. */
    protected readonly moves = computed<readonly WithdrawMove[]>(() => {
        const row = this.selected();
        if (!row) return [];
        const max = this.maxQty();
        const keys = this.keysFor(row);
        if (max <= 1) {
            return [
                {
                    kind: 'one',
                    qty: 1,
                    label: this.t('story.market.action.withdraw'),
                    aria: this.t('story.market.vault.withdraw.aria', { good: this.goodLabel(row, 1) }),
                },
            ];
        }
        const name = row.pick?.kind === 'item' ? itemName(this.store.labels, row.pick.itemId) : '';
        const qty = this.pickQty();
        return [
            { kind: 'one', qty: 1, label: this.t(keys.one), aria: this.t(keys.oneAria, { name }) },
            {
                kind: 'some',
                qty,
                label: this.t(keys.some, { count: qty }),
                aria: this.t(keys.someAria, { count: qty, name }),
            },
            {
                kind: 'all',
                qty: max,
                label: this.t(keys.all, { count: max }),
                aria: this.t(keys.allAria, { count: max, name }),
            },
        ];
    });

    protected readonly detail = computed<ItemShelfDetail | null>(() => {
        const row = this.selected();
        if (!row) return null;
        const good = row.label;
        const parts = [this.heldLine(row)];
        if (this.maxQty() < this.heldCount(row)) {
            parts.push(this.t('story.market.vault.detail.cap', { max: this.maxQty() }));
        }
        return {
            rowKey: row.key,
            label: this.t('story.market.detail.label', { good }),
            title: good,
            sub: parts.join(' '),
            description: this.aboutLine(row),
            itemId: row.pick?.kind === 'item' ? row.pick.itemId : null,
        };
    });

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.market.list.qty.valuetext', { count, max: max ?? count });

    protected readonly pokeText: LibGameStepperValueText = (value, { max }) =>
        this.t('story.market.vault.poke.valuetext', { value, max: max ?? value });

    protected readonly correctionText = (correction: LibGameStepperCorrection): string =>
        this.t(CORRECTION_KEYS[correction.reason], {
            value: correction.value,
            min: correction.min,
            max: correction.max ?? correction.value,
        });

    /** The step header: what a withdrawal of the cursor's good gives and gets. */
    private readonly summary = computed<TradePostSummary | null>(() => {
        const row = this.selected();
        if (!row || !this.signedIn()) return null;
        const qty = this.pickQty();
        const line = this.summaryLine(row, qty);
        const result = this.result();
        const status: TradeSummaryStatus =
            result?.signature !== this.signature(row, qty)
                ? { text: this.t('story.market.summary.review'), tone: 'waiting' }
                : result.ok
                  ? { text: this.t('story.market.summary.withdrawn'), tone: 'done' }
                  : { text: this.t('story.market.summary.notWithdrawn'), tone: 'refused' };
        return {
            give: [line, { kind: 'count', label: this.t('story.market.summary.fromVault') }],
            get: [line, { kind: 'count', label: this.t(this.keysFor(row).into) }],
            with: this.t('story.market.summary.pelipper'),
            status,
        };
    });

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
        // The step header follows the cursor and the number.
        effect(() => this.store.summary.set(this.summary()));
        effect(() => {
            const species = this.vaultRows().flatMap(row =>
                row.pick?.kind === 'pokemon' ? [row.pick.portrait] : [],
            );
            // Never rejects: a lookup that fails resolves to no portrait.
            if (species.length > 0) void this.art.load(species);
        });
        this.destroyRef.onDestroy(() => {
            this.store.detach(this.load);
            this.store.summary.set(null);
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    // ─── labels ───

    private kindOf(row: VaultRow): GoodKind {
        return row.pick === null ? 'poke' : row.pick.kind;
    }

    protected keysFor(row: VaultRow): (typeof KIND_KEYS)[GoodKind] {
        return KIND_KEYS[this.kindOf(row)];
    }

    /** An item tile's name is the item's (its stack is the badge); the wallet's is "250 P". */
    protected tileName(row: VaultRow): string {
        if (row.pick === null) return this.t('story.market.vault.wallet.tile', { amount: this.store.wallet() });
        return row.pick.kind === 'item' ? itemName(this.store.labels, row.pick.itemId) : row.label;
    }

    protected tileQty(row: VaultRow): number | null {
        return row.pick?.kind === 'item' ? row.pick.qty : null;
    }

    protected tileDetail(row: VaultRow): string {
        return row.pick === null ? this.t('story.market.vault.wallet.detail') : '';
    }

    protected tileIcon(row: VaultRow): string | null {
        if (row.pick?.kind !== 'item') return null;
        const id = row.pick.itemId;
        return hasItemIcon(id) && !this.brokenIcons().has(id) ? id : null;
    }

    /** No art to draw: the coin for the wallet, the parcel for an item with no icon. */
    protected tileGlyph(row: VaultRow): string | null {
        if (row.pick === null) return COIN_GLYPH;
        if (row.pick.kind === 'pokemon') return null;
        return this.tileIcon(row) ? null : TRADE_SUMMARY_ITEM_GLYPH;
    }

    /** A shiny register row: its ✨ badge beside the portrait. */
    protected shiny(row: VaultRow): boolean {
        return row.pick?.kind === 'pokemon' && row.pick.portrait.shiny;
    }

    protected portrait(row: VaultRow): string | undefined {
        return row.pick?.kind === 'pokemon' ? (this.art.url(row.pick.portrait) ?? undefined) : undefined;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    /** What a focused tile announces. */
    protected cellLabel(row: VaultRow): string {
        return row.pick === null
            ? this.t('story.market.vault.wallet.cell', { amount: this.store.wallet() })
            : row.label;
    }

    /** How many of the good the vault holds: the stack, the balance, or one Pokémon. */
    private heldCount(row: VaultRow): number {
        if (row.pick === null) return this.store.wallet();
        return row.pick.kind === 'item' ? row.pick.qty : 1;
    }

    private heldLine(row: VaultRow): string {
        if (row.pick === null) return this.t('story.market.vault.detail.wallet');
        return row.pick.kind === 'item'
            ? this.t('story.market.vault.detail.item', { count: row.pick.qty })
            : this.t('story.market.vault.detail.pokemon');
    }

    /** What the good is. */
    private aboutLine(row: VaultRow): string {
        if (row.pick === null) return this.t('story.market.vault.about.poke');
        return row.pick.kind === 'item' ? describeItem(row.pick.itemId) : this.t('story.market.vault.about.pokemon');
    }

    /** The good as a withdrawal of `qty` names it: "Reviver Seed ×3", "Eevee Lv12", "250 Poké". */
    private goodLabel(row: VaultRow, qty: number): string {
        if (row.pick === null) return this.t('story.market.good.poke', { amount: qty });
        return row.pick.kind === 'item' ? pickLabel(this.store.labels, { ...row.pick, qty }) : row.label;
    }

    private summaryLine(row: VaultRow, qty: number): TradeSummaryLine {
        if (row.pick === null) return { kind: 'poke', amount: qty };
        return row.pick.kind === 'item'
            ? { kind: 'item', itemId: row.pick.itemId, qty }
            : { kind: 'pokemon', species: row.pick.species, level: row.pick.level, portrait: row.pick.portrait };
    }

    private signature(row: VaultRow, qty: number): string {
        return `${row.key}:${qty}`;
    }

    // ─── the cursor and the pane ───

    /** Every way of reaching a cell ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.vaultGrid()?.pointTo(index);
    }

    /**
     * A cell was pressed: select it, and put focus on the pane's first
     * control. In the READ phase, for the shop's reason: ngGrid puts focus
     * back on its active cell in an afterRenderEffect of the same render.
     */
    protected openPanel(index: number): void {
        this.point(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('lib-game-stepper [role="spinbutton"]') ??
            pane?.querySelector<HTMLElement>('button.action');
        target?.focus();
    }

    /** Focus back on the cursor's cell: Escape from the pane, or after a withdrawal. */
    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => this.vaultGrid()?.restoreCursor(index), { injector: this.injector });
    }

    private panelHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    // ─── how many ───

    protected setQty(qty: number): void {
        const row = this.selected();
        if (row) this.picked.set({ key: row.key, qty });
    }

    /** Enter on How many (the stepper has read what was typed) goes on to Withdraw ×n. */
    protected onQtyKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.host.nativeElement.querySelector<HTMLButtonElement>('.moves button[data-move="some"]')?.focus();
    }

    /** LT/RT (and the dialog's page keys) in the pane: How many, by its big step. */
    protected nudge(direction: 1 | -1): void {
        const big = this.selected()?.pick === null ? this.pokeBigStep : this.qtyBigStep;
        this.qtyStepper()?.stepBy(direction * big);
    }

    // ─── the door ───

    /**
     * The one-way door (doc 24 §5): the server hands over an ack id, and the
     * save applies it at most once. A refused apply is narrated, never thrown.
     */
    protected async withdraw(row: VaultRow, requested: number): Promise<void> {
        if (this.acting || !this.signedIn()) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        try {
            // One stack (or one sum) per withdrawal, the same cap the wire carries.
            const qty = clamp(requested, 1, this.maxQty());
            const good = this.goodLabel(row, qty);
            if (!(await this.confirmWithdrawal(row, good))) return;
            const signature = this.signature(row, qty);
            const withdrawal =
                row.pick === null
                    ? await this.market.withdrawPoke(qty)
                    : row.pick.kind === 'item'
                      ? await this.market.withdrawItem(row.pick.itemId, qty)
                      : await this.market.withdrawPokemon(row.pick.pokemonId);
            await this.applyWithdrawal(withdrawal, good, signature);
        } finally {
            this.acting = false;
            if (fromPanel && !this.destroyRef.destroyed) this.returnToShelf();
        }
    }

    /** Asks first, restating how many and where they go, and that they cannot go back in. */
    private confirmWithdrawal(row: VaultRow, good: string): Promise<boolean> {
        return this.dialogService.confirm({
            title: this.t('story.market.withdraw.confirm.title'),
            body: this.t('story.market.vault.confirm.body', { good, lands: this.t(this.keysFor(row).lands) }),
            confirmLabel: this.t('story.market.action.withdraw'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
    }

    private async applyWithdrawal(withdrawal: Withdrawal | null, good: string, signature: string): Promise<void> {
        if (!withdrawal) {
            this.result.set({ signature, ok: false });
            this.store.notice.set(this.store.failLine('story.market.withdraw.fail'));
            await this.store.afterWrite();
            return;
        }
        const delivery = await this.withdrawals.deliver(withdrawal);
        const { outcome } = delivery;
        this.result.set({ signature, ok: outcome.applied || outcome.reason === 'duplicate' });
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
                  : outcome.reason === 'roster-full'
                    ? this.t('story.market.withdraw.roster-full', { good, cap: BALANCE.rosterCap.toLocaleString() })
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
