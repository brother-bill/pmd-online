import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import {
    PmdItemShelfComponent,
    type ItemShelfDetail,
} from '../../../../../shared/components/item-icon/item-shelf.component';
import { PokemonIconComponent, type PokemonIconHeld } from '../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { manyQuestion, type ManyThings } from '../../../../../core/services/dialog/many-question';
import { SaveService } from '../../../../../core/services/save/save.service';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { logLine, translateLine, type LogLine } from '../../../../../shared/lib/log-line/log-line';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';
import { juiceBarEffect } from '../../../../dungeon/services/stat-item-feed/stat-item-feed';
import {
    StatItemFeedService,
    type StatItemFeedOutcome,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import { PmdQtyComponent } from '../../../../../shared/components/qty/pmd-qty.component';
import { GummiFeedService, type GummiFeedOutcome } from '../../../../dungeon/services/gummi-feed/gummi-feed.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { MAX_IQ } from '../../../../../shared/lib/pokemon-data';
import { berryCount, berryJuiceIq, berryPiles, takeFromMix, type BerryPile } from '../../../lib/berry-juice/berry-juice';
import { BerryJuiceService, type BerryJuiceOutcome } from '../../../services/berry-juice/berry-juice.service';
import {
    BERRY_CHIP,
    BERRY_EFFECT,
    SOURCE_KEYS,
    SOURCE_MARKS,
    SOURCE_WHERE_KEYS,
    STAT_KEYS,
    berryJuiceLines,
    berryJuicePile,
    berryJuiceRows,
    feedLines,
    feedsByTheHandful,
    gummiFeedLines,
    statParam,
    isGummi,
    juiceBarPiles,
    juiceBarRows,
    pileChip,
    pileEffect,
    type JuiceBarPile,
    type JuiceBarRow,
} from './juice-bar.model';

/** One item tile: the pile, and the key its grid tracks it by. */
interface PileTile {
    key: string;
    pile: JuiceBarPile;
}

/** One berry tile of the mix, and how many of it are in. */
interface BerryTile {
    key: string;
    pile: BerryPile;
    mixed: number;
}

const { berriesPerIq, berriesPerDay } = BALANCE.berryJuice;

/**
 * Spinda's Café juice bar (owner 2026-12-09, #6030; option B: a row on the
 * café's title card for now): a vitamin, the Life Seed, a Joy Seed or a
 * Golden Seed the player holds, fed to a roster Pokémon outside a dungeon,
 * with exactly the dungeon's effect (`StatItemFeedService`).
 *
 * ## The makeover (owner feedback 2026-12-10)
 *
 * It was two plain text lists. Both steps are now the ONE item-shelf layout
 * every other counter uses (`app-pmd-item-shelf`: Kecleon's shops, Kangaskhan
 * Storage, the Post's Vault): a grid of tiles with the cursor's tile told in
 * a pane beside it (under it on a tall, narrow screen).
 *
 * 1. **The items.** Every pile the bar can blend from (`juiceBarPiles`), one
 *    tile each: the item's own icon, the count as the badge on it, the
 *    source as a glyph on its corner (🎒 bag, 📦 storage, 🔒 the locked bin,
 *    which also gets the shelf's gold "locked" tile) and what one copy does
 *    as a chip under the name ("▲ Attack +1"). The pane says it in words.
 *    A press goes straight to step two: choosing an item spends nothing.
 * 2. **Who drinks it.** The roster in the town picker's order
 *    (`rosterPickerOrder`), one tile each with the register's portrait face
 *    (`app-pokemon-icon`: the level badge, shiny, the favorite star and the
 *    held item, as at Chansey's) and the one fact that decides the pick
 *    under the name: the stat's boost so far, or the level a seed takes it
 *    to. A seed for a Pokémon already at Lv. 100 is a BLOCKED tile (dashed,
 *    dimmed, "already at Lv. 100" in its words), still reachable so the pane
 *    can say why. A press puts focus on the pane's Give button, after the
 *    Gummi feed's "how many" stepper (`PmdQtyComponent`) when a vitamin or
 *    Life Seed pile holds more than one; Escape or B there comes back to the
 *    tile. "Other items" in the footer goes back to step one.
 *
 * ## Gummis (owner 2026-12-12, #6337)
 *
 * Gummi feeding moved here from Chansey's register: a Gummi pile is one
 * more tile on the item shelf ("▲ IQ", or the fixed amount for a Wonder
 * Gummi or Nectar), and its roster tiles say the IQ now and what one gives
 * that Pokémon. The stepper feeds a handful, stopping at the IQ cap, and
 * the rules, the copies spent and the one-line summary are
 * `GummiFeedService`'s, the register's own, so nothing about a Gummi
 * changed but where it is fed.
 *
 * ## Berry juice (owner 2026-12-23, doc 45 §21)
 *
 * The five berries that cure one condition are ONE tile on the item shelf,
 * and pressing it opens a step in between: the loose berries, one tile a
 * pile, each with a stepper for how many go in. Nothing starts in the mix,
 * so a press can only ever spend berries the player put there. The mix holds
 * no more than the day still takes, and the pane says how many that is.
 * Then the roster, as for everything else. "Change the mix" goes back.
 *
 * After a feed the footer's live line says what rose, by how much, and every
 * move the seed's levels taught (or the IQ skills a Gummi unlocked); the dialog stays open and reads the save
 * again. A Pokémon with four moves meets the dungeon's keep-4 prompt
 * (`MOVE_REPLACE_DIALOG`) over this one, opened by the service.
 *
 * Keyboard, pad and touch are the grid's, the shelf's and the frame's: arrows
 * (the d-pad arrives as arrows), Page keys and the rail turn pages, Enter,
 * Space or A press, a tap presses. B, Escape and the frame's X close the
 * dialog from the grid of either step. It closes with nothing.
 */
@Component({
    selector: 'app-juice-bar-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        LibGameButtonDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdCursorRailComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdItemShelfComponent,
        ItemIconComponent,
        PokemonIconComponent,
        PmdQtyComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title()" size="full" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <!-- One hint line for both steps: a node inside an @if cannot
                 reach the frame's header slot, so the condition is inside it. -->
            <p class="hint" pmdDialogHeader>
                @if (pile(); as chosen) {
                <app-item-icon class="hint-icon" [itemId]="chosen.itemId" aria-hidden="true" />
                <span>{{ memberLine() }}</span>
                } @else if (mixing()) {
                <span>{{ memberHint() }}</span>
                } @else {
                <span>{{ t('story.restaurant.juice_bar.hint.items') }}</span>
                }
            </p>
            @if (pile(); as chosen) {
            <!-- Step two: who drinks it. Its own grid (a new block), so the
                 roving tab stop starts on the first Pokémon, not on the cell
                 the item grid had. -->
            <app-pmd-item-shelf class="shelf" [detail]="memberDetail()" (back)="returnToShelf()">
                <ul
                    class="grid"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #memberGrid="appPmdIconGrid"
                    [appPmdIconGrid]="rows()"
                    [appPmdItemTileFit]="rows().length"
                    [ariaLabel]="title()">
                    @for (gridRow of memberGrid.rows(); track gridRow.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                        @for (slot of gridRow.cells; track slot.item.id) {
                        @let row = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="tile member"
                                appPmdItemTile
                                ngGridCellWidget
                                [name]="row.name"
                                [detail]="line(row.chip)"
                                [tone]="row.refused || chosen.count === 0 ? 'blocked' : 'plain'"
                                [active]="slot.active"
                                [attr.data-member-id]="row.id"
                                [attr.aria-label]="memberAria(row)"
                                (focus)="pointMember(slot.index)"
                                (click)="openMemberPane(slot.index)">
                                <app-pokemon-icon
                                    class="art"
                                    [portraitUrl]="portrait(row.entry)"
                                    [level]="row.level"
                                    [shiny]="row.entry.shiny === true"
                                    [favorite]="row.entry.favorite === true"
                                    [held]="heldState(row.entry)" />
                            </button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="grid-row" ngGridRow>
                        <span class="cell empty" ngGridCell>{{ t('story.restaurant.juice_bar.noRoster') }}</span>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="memberGrid" [hideSingle]="true" />

                <ng-container ngProjectAs="[pmdShelfArt]">
                    @if (memberRow(); as row) {
                    <app-pokemon-icon
                        class="art"
                        [portraitUrl]="portrait(row.entry)"
                        [level]="row.level"
                        [shiny]="row.entry.shiny === true"
                        [favorite]="row.entry.favorite === true"
                        [held]="heldState(row.entry)" />
                    }
                </ng-container>
                <div class="moves" pmdShelfActions>
                    @if (memberRow(); as row) {
                    @if (stepperShown()) {
                    <app-pmd-qty class="qty" [max]="chosen.count" [(value)]="qty" />
                    }
                    <!-- aria-disabled, never disabled: a blocked Give stays
                         a stop, and its press says why in the live line. -->
                    <button
                        type="button"
                        libGameBtn
                        class="action give"
                        [attr.aria-disabled]="row.refused || chosen.count === 0 ? 'true' : null"
                        (click)="give(row)">
                        {{ giveLabel(row) }}
                    </button>
                    }
                </div>
            </app-pmd-item-shelf>
            } @else if (mixing()) {
            <!-- The berry juice's own step: what goes in it. -->
            <app-pmd-item-shelf class="shelf" [detail]="berryDetail()" (back)="returnToMix()">
                <ul
                    class="grid"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #mixGrid="appPmdIconGrid"
                    [appPmdIconGrid]="berryTiles()"
                    [appPmdItemTileFit]="berryTiles().length"
                    [ariaLabel]="t('story.restaurant.juice_bar.berry.mix.grid')">
                    @for (gridRow of mixGrid.rows(); track gridRow.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                        @for (slot of gridRow.cells; track slot.item.key) {
                        @let tile = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="tile berry"
                                appPmdItemTile
                                ngGridCellWidget
                                [name]="itemName(tile.pile.itemId)"
                                [iconId]="tile.pile.itemId"
                                [qty]="tile.pile.count"
                                [detail]="berryChip(tile)"
                                [mark]="sourceMark(tile.pile)"
                                [tone]="dayLeft() === 0 ? 'blocked' : 'plain'"
                                [active]="slot.active"
                                [attr.data-pile]="tile.key"
                                [attr.aria-label]="berryAria(tile)"
                                (focus)="pointBerry(slot.index)"
                                (click)="openBerryPane(slot.index)"></button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="grid-row" ngGridRow>
                        <span class="cell empty" ngGridCell>{{ t('story.restaurant.juice_bar.empty') }}</span>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="mixGrid" [hideSingle]="true" />

                <ng-container ngProjectAs="[pmdShelfArt]">
                    @if (berryTile(); as shown) {
                    <app-item-icon class="art" [itemId]="shown.pile.itemId" />
                    }
                </ng-container>
                <div class="moves" pmdShelfActions>
                    @if (berryTile(); as shown) {
                    @if (berryRoom() > 0) {
                    <app-pmd-qty
                        class="qty"
                        groupKey="story.restaurant.juice_bar.berry.mix.qty"
                        aboveKey="story.restaurant.juice_bar.berry.mix.above"
                        [min]="0"
                        [max]="berryRoom()"
                        [value]="shown.mixed"
                        (valueChange)="setMixed(shown.key, $event)" />
                    }
                    <button
                        type="button"
                        libGameBtn
                        class="action next"
                        [attr.aria-disabled]="mixIq() === 0 ? 'true' : null"
                        (click)="chooseDrinker()">
                        {{ nextLabel() }}
                    </button>
                    }
                </div>
            </app-pmd-item-shelf>
            } @else {
            <!-- Step one: the piles. A press goes straight to step two;
                 nothing is spent until a Pokémon is given the juice. -->
            <app-pmd-item-shelf class="shelf" [detail]="itemDetail()" (back)="returnToItems()">
                <ul
                    class="grid"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #itemGrid="appPmdIconGrid"
                    [appPmdIconGrid]="tiles()"
                    [appPmdItemTileFit]="tiles().length"
                    [ariaLabel]="t('story.restaurant.juice_bar.items')">
                    @for (gridRow of itemGrid.rows(); track gridRow.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                        @for (slot of gridRow.cells; track slot.item.key) {
                        @let tile = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="tile item"
                                appPmdItemTile
                                ngGridCellWidget
                                [name]="pileName(tile.pile)"
                                [iconId]="tile.pile.itemId"
                                [qty]="tile.pile.count"
                                [detail]="chipText(tile.pile)"
                                [mark]="sourceMark(tile.pile)"
                                [tone]="tile.pile.source === 'storageLocked' ? 'locked' : 'plain'"
                                [active]="slot.active"
                                [attr.data-pile]="tile.key"
                                [attr.aria-label]="pileAria(tile.pile)"
                                (focus)="pointItem(slot.index)"
                                (click)="choose(tile.pile)"></button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="grid-row" ngGridRow>
                        <span class="cell empty" ngGridCell>{{ t('story.restaurant.juice_bar.empty') }}</span>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="itemGrid" [hideSingle]="true" />

                <ng-container ngProjectAs="[pmdShelfArt]">
                    @if (itemPile(); as shown) {
                    <app-item-icon class="art" [itemId]="shown.itemId" />
                    }
                </ng-container>
            </app-pmd-item-shelf>
            }
            <!-- The live line sits in the footer so a feed's result is on screen
                 wherever the cursor is; the region is always there, so a
                 screen reader hears the first line too. -->
            <div class="actions" pmdDialogFooter>
                <p class="notice" role="status" aria-live="polite" aria-atomic="true" data-pmd-foot-line>{{ notice() }}</p>
                @if (pile() || mixing()) {
                <button type="button" libGameBtn variant="secondary" class="other" (click)="back()">
                    {{ t(pile()?.source === 'mixed' ? 'story.restaurant.juice_bar.berry.member.change' : 'story.restaurant.juice_bar.other') }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The gap between tiles, the one the tile fit counts with as its
               upper bound (item-tile-fit.ts). */
            app-pmd-dialog-frame {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                display: flex;
                align-items: center;
                gap: var(--ui-space-3, 6px);
                margin: 0 0 var(--ui-space-3, 6px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .hint-icon {
                flex: 0 0 auto;
                width: calc(24px * var(--ui-font-scale, 1));
                height: calc(24px * var(--ui-font-scale, 1));
            }

            /* No flex or overflow on the list: PmdIconGridDirective
               host-binds flex 1 1 0, min-height 0 and overflow hidden, so
               the measured box is what the shelf had left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            /* Never wraps: a wrapped row is a row of a different height
               (doc 29 section 6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* The cell only wraps the tile, which is the fixed box the fit
               sizes; padding 0, since the button inside takes the ring. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            /* The empty cell holds no widget, so it IS the focus target and
               keeps the ring's clearance. */
            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            /* Art projected into a tile or the pane's thumbnail fills its box. */
            .art {
                width: 100%;
                height: 100%;
            }

            /* The pane's moves draw no box of their own: the stepper and Give
               sit in the shelf's action row. */
            .moves {
                display: contents;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                padding: var(--ui-space-3) var(--ui-space-5);
                min-height: var(--ui-target-min, 24px);
            }

            .qty {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }

            .actions {
                display: flex;
                align-items: center;
                gap: 12px;
            }

            .notice {
                flex: 1 1 auto;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .other {
                flex: none;
                min-height: 44px;
            }
        `,
    ],
})
export class JuiceBarDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly feeder = inject(StatItemFeedService);
    private readonly gummis = inject(GummiFeedService);
    private readonly berryJuice = inject(BerryJuiceService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** Portraits for the roster tiles, one lookup per species and coat. */
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    private readonly piles = signal<JuiceBarPile[]>([]);
    private readonly roster = signal<PmdRosterEntry[]>([]);
    /** The loose berries, and how many of each pile the player put in the mix. */
    private readonly berries = signal<BerryPile[]>([]);
    private readonly mixed = signal<Readonly<Record<string, number>>>({});
    /** Berries the day still takes. */
    protected readonly dayLeft = signal(0);
    /** The berry juice is being made: its mix step, and the roster after it. */
    protected readonly mixing = signal(false);
    protected readonly berryCursor = signal(0);
    /** The pile being fed from (step two), or null on the item shelf. Its count follows each re-read. */
    protected readonly pile = signal<JuiceBarPile | null>(null);
    protected readonly notice = signal('');
    /** The item shelf's cursor, by tile index. */
    protected readonly itemCursor = signal(0);
    /** The roster shelf's cursor, by tile index. */
    protected readonly memberCursor = signal(0);
    /** Copies a press feeds (the stepper's); always 1 for a seed. */
    protected readonly qty = signal(1);
    /** A feed is several awaits long (a keep-4 prompt among them); a second press inside it is dropped. */
    private busy = false;

    private readonly itemGrid = viewChild<PmdIconGridDirective<PileTile>>('itemGrid');
    private readonly mixGrid = viewChild<PmdIconGridDirective<BerryTile>>('mixGrid');
    private readonly memberGrid = viewChild<PmdIconGridDirective<JuiceBarRow>>('memberGrid');

    /** The first read of the bag, storage and roster; a spec awaits it. */
    readonly loaded: Promise<void>;

    constructor() {
        // Focus opens on the first pile (or the empty shelf's line), not the
        // frame's X: a keyboard or pad player's first press picks an item.
        this.loaded = this.reload().then(() => {
            afterNextRender(() => this.itemGrid()?.restoreCursor(0), { injector: this.injector });
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected line(line: LogLine): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** A tile's name: the item's, or the berry juice's own. */
    protected pileName(pile: JuiceBarPile): string {
        return pile.source === 'mixed' ? this.t('story.restaurant.juice_bar.berry.name') : this.itemName(pile.itemId);
    }

    protected readonly title = computed(() => {
        const pile = this.pile();
        if (pile?.source === 'mixed') return this.t('story.restaurant.juice_bar.berry.member.title');
        if (!pile && this.mixing()) return this.t('story.restaurant.juice_bar.berry.mix.title');
        return pile
            ? this.t('story.restaurant.juice_bar.title.member', { item: this.itemName(pile.itemId) })
            : this.t('story.restaurant.juice_bar.title.items');
    });

    /** Gummis, vitamins and the Life Seed go by the handful; a raising seed is one at a time. */
    protected readonly handful = computed(() => {
        const pile = this.pile();
        return pile !== null && pile.source !== 'mixed' && feedsByTheHandful(pile.itemId);
    });

    protected readonly memberHint = computed(() =>
        this.mixing()
            ? this.t('story.restaurant.juice_bar.berry.hint', { need: berriesPerIq })
            : this.effectHint(this.pile()?.itemId ?? ''),
    );

    /** What an item does, in a sentence: the item pane's description and step two's hint. */
    private effectHint(itemId: string): string {
        if (isGummi(itemId)) return this.t('story.restaurant.juice_bar.hint.iq');
        const effect = juiceBarEffect(itemId);
        if (effect?.kind === 'permanent-stat') {
            return this.t('story.restaurant.juice_bar.hint.stat', { stat: this.t(STAT_KEYS[effect.stat]) });
        }
        return this.t('story.restaurant.juice_bar.hint.level', { max: MAX_LEVEL });
    }

    /** The roster's hint line: what the juice does and what is left, or the mix it is made of. */
    protected readonly memberLine = computed(() =>
        this.pile()?.source === 'mixed' ? `${this.mixLine()} ${this.dayLine()}` : `${this.memberHint()} ${this.leftLine()}`,
    );

    private readonly leftLine = computed(() => {
        const pile = this.pile();
        if (!pile) return '';
        return this.t('story.restaurant.juice_bar.left', { count: pile.count, source: this.t(SOURCE_KEYS[pile.source]) });
    });

    // ─── the berry juice: what goes in it (doc 45 §21) ───

    /** How many berries the day still takes, in a sentence. */
    protected readonly dayLine = computed(() =>
        this.dayLeft() === 0
            ? this.t('story.restaurant.juice_bar.berry.full', { max: berriesPerDay })
            : this.t('story.restaurant.juice_bar.berry.left', { left: this.dayLeft(), max: berriesPerDay }),
    );

    protected readonly berryTiles = computed<BerryTile[]>(() =>
        this.berries().map(pile => {
            const key = `${pile.itemId}:${pile.source}`;
            return { key, pile, mixed: this.mixed()[key] ?? 0 };
        }),
    );

    /** The berry pile under the cursor, for the pane. */
    protected readonly berryTile = computed<BerryTile | null>(() => {
        const tiles = this.berryTiles();
        return tiles[Math.min(this.berryCursor(), tiles.length - 1)] ?? null;
    });

    /** What is in the mix. */
    private readonly mix = computed<BerryPile[]>(() =>
        this.berryTiles().filter(tile => tile.mixed > 0).map(tile => ({ ...tile.pile, count: tile.mixed })),
    );

    protected readonly mixIq = computed(() => berryJuiceIq(berryCount(this.mix())));

    protected readonly mixLine = computed(() => {
        const count = berryCount(this.mix());
        const iq = this.mixIq();
        if (count === 0) return this.t('story.restaurant.juice_bar.berry.mix.none');
        const total = this.t('story.restaurant.juice_bar.berry.mix.total', { count, iq });
        const spare = count - iq * berriesPerIq;
        return spare > 0 ? `${total} ${this.t('story.restaurant.juice_bar.berry.mix.spare', { spare })}` : total;
    });

    /** How many of the cursor's pile can go in: its berries, or what the day has room for beside the rest. */
    protected readonly berryRoom = computed(() => {
        const tile = this.berryTile();
        return tile ? Math.min(tile.pile.count, this.dayLeft() - berryCount(this.mix()) + tile.mixed) : 0;
    });

    protected readonly berryDetail = computed<ItemShelfDetail | null>(() => {
        const tile = this.berryTile();
        if (!tile) return null;
        const item = this.itemName(tile.pile.itemId);
        return {
            label: this.t('story.restaurant.juice_bar.berry.mix.paneLabel', { item }),
            kind: this.t(SOURCE_WHERE_KEYS[tile.pile.source]),
            title: item,
            sub: this.t('story.restaurant.juice_bar.berry.mix.sub', { count: tile.pile.count, mixed: tile.mixed }),
            description: `${this.mixLine()} ${this.dayLine()}`,
        };
    });

    protected berryChip(tile: BerryTile): string {
        return tile.mixed > 0 ? this.t('story.restaurant.juice_bar.berry.mix.chip', { count: tile.mixed }) : '';
    }

    protected berryAria(tile: BerryTile): string {
        const label = this.t('story.restaurant.juice_bar.pile', { item: this.itemName(tile.pile.itemId), count: tile.pile.count });
        const mixed = this.t('story.restaurant.juice_bar.berry.mix.chip', { count: tile.mixed });
        return `${label}, ${this.t(SOURCE_KEYS[tile.pile.source])}, ${mixed}`;
    }

    protected nextLabel(): string {
        const iq = this.mixIq();
        return iq > 0
            ? this.t('story.restaurant.juice_bar.berry.mix.nextIq', { iq })
            : this.t('story.restaurant.juice_bar.berry.mix.next');
    }

    protected setMixed(key: string, count: number): void {
        this.mixed.update(mixed => ({ ...mixed, [key]: count }));
    }

    protected pointBerry(index: number): void {
        this.berryCursor.set(index);
        this.mixGrid()?.pointTo(index);
    }

    protected openBerryPane(index: number): void {
        this.pointBerry(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    protected returnToMix(): void {
        const index = this.berryTiles().length > 0 ? Math.min(this.berryCursor(), this.berryTiles().length - 1) : 0;
        this.berryCursor.set(index);
        afterNextRender(() => this.mixGrid()?.restoreCursor(index), { injector: this.injector });
    }

    /** On to the roster with the mix, or say why there is no juice yet. */
    protected chooseDrinker(): void {
        if (this.mixIq() === 0) {
            this.notice.set(
                this.dayLeft() === 0
                    ? this.dayLine()
                    : this.t('story.restaurant.juice_bar.berry.refused.few', { need: berriesPerIq }),
            );
            return;
        }
        const mix = takeFromMix(this.mix(), this.mixIq() * berriesPerIq);
        this.showMembers({ itemId: mix[0].itemId, source: 'mixed', count: berryCount(mix) });
    }

    /** Give the mix to this member, and go back to it: what is left, and how much more today. */
    private async drinkMix(memberId: string, who: string): Promise<BerryJuiceOutcome> {
        const outcome = await this.berryJuice.drink(memberId, this.mix());
        if (outcome.kind === 'drank') this.mixed.set({});
        await this.reload();
        const lines = berryJuiceLines(outcome, who).map(line => this.line(line));
        if (outcome.kind === 'drank') lines.push(this.dayLine());
        this.notice.set(lines.join(' '));
        this.pile.set(null);
        this.returnToMix();
        return outcome;
    }

    /** The mix held to the piles and the day as they are now. */
    private settleMix(): void {
        let room = this.dayLeft();
        const mixed: Record<string, number> = {};
        for (const { key, pile, mixed: wanted } of this.berryTiles()) {
            mixed[key] = Math.min(wanted, pile.count, room);
            room -= mixed[key];
        }
        this.mixed.set(mixed);
    }

    // ─── step one: the item shelf ───

    protected readonly tiles = computed<PileTile[]>(() =>
        this.piles().map(pile => ({ key: `${pile.itemId}:${pile.source}`, pile })),
    );

    /** The pile under the item cursor, for the pane. */
    protected readonly itemPile = computed<JuiceBarPile | null>(() => {
        const tiles = this.tiles();
        return tiles[Math.min(this.itemCursor(), tiles.length - 1)]?.pile ?? null;
    });

    protected readonly itemDetail = computed<ItemShelfDetail | null>(() => {
        const pile = this.itemPile();
        if (!pile) return null;
        if (pile.source === 'mixed') {
            return {
                label: this.t('story.restaurant.juice_bar.berry.paneLabel'),
                kind: this.t(SOURCE_WHERE_KEYS.mixed),
                title: this.pileName(pile),
                sub: this.t('story.restaurant.juice_bar.berry.sub', { count: pile.count, left: this.dayLeft(), max: berriesPerDay }),
                description: this.t('story.restaurant.juice_bar.berry.hint', { need: berriesPerIq }),
            };
        }
        const item = this.itemName(pile.itemId);
        const effect = pileEffect(pile.itemId);
        return {
            label: this.t('story.restaurant.juice_bar.pane.itemLabel', { item }),
            kind: this.t(SOURCE_WHERE_KEYS[pile.source]),
            title: item,
            sub: this.t('story.restaurant.juice_bar.pane.count', {
                count: pile.count,
                effect: effect ? this.line(effect) : '',
            }),
            description: this.effectHint(pile.itemId),
        };
    });

    protected chipText(pile: JuiceBarPile): string {
        const chip = pile.source === 'mixed' ? BERRY_CHIP : pileChip(pile.itemId);
        return chip ? this.line(chip) : '';
    }

    protected sourceMark(pile: JuiceBarPile | BerryPile): string {
        return SOURCE_MARKS[pile.source];
    }

    /** What a focused item tile says: the name and count, where it is kept, what it does. */
    protected pileAria(pile: JuiceBarPile): string {
        const label = this.t('story.restaurant.juice_bar.pile', { item: this.pileName(pile), count: pile.count });
        const effect = pile.source === 'mixed' ? BERRY_EFFECT : pileEffect(pile.itemId);
        const description = this.t('story.restaurant.juice_bar.pileDetail', {
            source: this.t(SOURCE_KEYS[pile.source]),
            effect: effect ? this.line(effect) : '',
        });
        return `${label}, ${description}`;
    }

    protected pointItem(index: number): void {
        this.itemCursor.set(index);
        this.itemGrid()?.pointTo(index);
    }

    // ─── step two: the roster shelf ───

    protected readonly rows = computed<JuiceBarRow[]>(() => {
        const pile = this.pile();
        if (!pile) return [];
        if (pile.source === 'mixed') return berryJuiceRows(pile.count, this.roster());
        // A Gummi row says where the stepper's count takes the IQ.
        const gainFor = (entry: PmdRosterEntry, itemId: string) => this.gummis.gainFor(entry, itemId);
        return juiceBarRows(pile.itemId, this.roster(), gainFor, this.feedQty());
    });

    /** The Pokémon under the roster cursor, for the pane. */
    protected readonly memberRow = computed<JuiceBarRow | null>(() => {
        const rows = this.rows();
        return rows[Math.min(this.memberCursor(), rows.length - 1)] ?? null;
    });

    /** The stepper shows for a Gummi, vitamin or Life Seed pile of two or more, and a Pokémon that can drink it. */
    protected readonly stepperShown = computed(() => {
        const row = this.memberRow();
        return this.handful() && (this.pile()?.count ?? 0) > 1 && row !== null && !row.refused;
    });

    protected readonly memberDetail = computed<ItemShelfDetail | null>(() => {
        const row = this.memberRow();
        const pile = this.pile();
        if (!row || !pile) return null;
        const item = this.itemName(pile.itemId);
        const fact = this.line(row.fact);
        if (pile.source === 'mixed') {
            return {
                label: this.t('story.restaurant.juice_bar.berry.member.paneLabel', { name: row.name }),
                kind: this.roleWords(row),
                title: row.name,
                sub: this.t('story.restaurant.juice_bar.pane.statSub', { level: row.level, fact }),
                description: row.refused ? this.berryCapped(row) : this.memberHint(),
            };
        }
        const gummi = isGummi(pile.itemId);
        const boosted = juiceBarEffect(pile.itemId)?.kind === 'permanent-stat';
        return {
            label: this.t('story.restaurant.juice_bar.pane.memberLabel', { name: row.name, item }),
            kind: this.roleWords(row),
            title: row.name,
            sub: gummi || boosted ? this.t('story.restaurant.juice_bar.pane.statSub', { level: row.level, fact }) : fact,
            description: row.refused
                ? this.line(
                      logLine(
                          gummi
                              ? 'story.restaurant.juice_bar.pane.refusedIq'
                              : boosted
                                ? 'story.restaurant.juice_bar.pane.refusedStat'
                                : 'story.restaurant.juice_bar.pane.refused',
                          { name: row.name, item, max: MAX_LEVEL, ...statParam(pile.itemId) },
                      ),
                  )
                : this.memberHint(),
        };
    });

    private berryCapped(row: JuiceBarRow): string {
        return this.t('story.restaurant.juice_bar.berry.refused.iqMax', { name: row.name, max: MAX_IQ });
    }

    /** Leader, party member or nothing, above the pane's name. */
    private roleWords(row: JuiceBarRow): string | undefined {
        if (row.isLeader) return this.t('story.restaurant.juice_bar.pane.role.leader');
        if (row.inParty) return this.t('story.restaurant.juice_bar.pane.role.party');
        return undefined;
    }

    /** What a focused roster tile says: name, level, the party marks and the deciding fact. */
    protected memberAria(row: JuiceBarRow): string {
        const marks = [
            row.isLeader ? this.t('story.restaurant.juice_bar.you') : '',
            row.inParty && !row.isLeader ? this.t('story.restaurant.juice_bar.party') : '',
        ].filter(Boolean);
        const label = [`${row.name}  ${this.t('story.restaurant.juice_bar.level', { level: row.level })}`, ...marks].join(' ');
        return `${label}, ${this.line(row.fact)}`;
    }

    protected portrait(entry: PmdRosterEntry): string | undefined {
        return this.art.url(portraitOf(entry)) ?? undefined;
    }

    protected heldState(entry: PmdRosterEntry): PokemonIconHeld {
        if (!entry.heldItem) return 'none';
        return entry.heldItemSticky === true ? 'stuck' : 'held';
    }

    /** "Give Bulbasaur the juice", or "Give Bulbasaur 5 juices" when the stepper asks for more. */
    protected giveLabel(row: JuiceBarRow): string {
        const count = this.feedQty();
        return count > 1
            ? this.t('story.restaurant.juice_bar.pane.giveMany', { name: row.name, count })
            : this.t('story.restaurant.juice_bar.pane.give', { name: row.name });
    }

    protected pointMember(index: number): void {
        this.memberCursor.set(index);
        this.memberGrid()?.pointTo(index);
    }

    /**
     * A roster tile was pressed: put focus on the pane's first control (the
     * stepper, or Give). In the READ phase, as the shelves do: ngGrid puts
     * focus back on its active cell in an afterRenderEffect of the same render.
     */
    protected openMemberPane(index: number): void {
        this.pointMember(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('[role="spinbutton"]') ?? pane?.querySelector<HTMLElement>('button.action');
        target?.focus();
    }

    /** Escape or B in the pane: focus back on the cursor's tile. */
    protected returnToShelf(): void {
        const index = this.memberCursor();
        afterNextRender(() => this.memberGrid()?.restoreCursor(index), { injector: this.injector });
    }

    /** The stepper's count, held to the pile: a feed never asks for more than is left. */
    private readonly feedQty = computed(() =>
        this.handful() ? Math.max(1, Math.min(this.qty(), this.pile()?.count ?? 1)) : 1,
    );

    private async reload(): Promise<void> {
        const [bag, storage, roster, dayLeft] = await Promise.all([
            this.save.getBag(),
            this.save.getStorage(),
            this.save.getRoster(),
            this.berryJuice.leftToday(),
        ]);
        const berries = berryPiles(bag, storage);
        const juice = berryJuicePile(berries);
        // The berry juice first: one tile, whatever else there is to page through.
        const piles = [...(juice ? [juice] : []), ...juiceBarPiles(bag, storage)];
        this.piles.set(piles);
        this.roster.set(roster);
        this.berries.set(berries);
        this.dayLeft.set(dayLeft);
        this.settleMix();
        const chosen = this.pile();
        if (chosen && chosen.source !== 'mixed') {
            // The same pile, re-counted; gone from the list means none left there.
            const fresh = piles.find(pile => pile.itemId === chosen.itemId && pile.source === chosen.source);
            this.pile.set({ ...chosen, count: fresh?.count ?? 0 });
        }
        this.itemCursor.update(cursor => Math.min(cursor, Math.max(0, piles.length - 1)));
        // Portraits are best effort: a missing one is the face's "?".
        void this.art.load(roster.map(entry => portraitOf(entry)));
    }

    /** Step two for this pile, or the berry juice's mix first. */
    choose(pile: JuiceBarPile): void {
        if (pile.source !== 'mixed') {
            this.showMembers(pile);
            return;
        }
        this.mixing.set(true);
        this.mixed.set({});
        this.berryCursor.set(0);
        this.notice.set('');
        this.returnToMix();
    }

    /** The roster for this pile, with focus on its first Pokémon. */
    private showMembers(pile: JuiceBarPile): void {
        this.pile.set(pile);
        this.qty.set(1);
        this.memberCursor.set(0);
        this.notice.set('');
        afterNextRender(() => this.memberGrid()?.restoreCursor(0), { injector: this.injector });
    }

    /** The footer's way back: from the berry juice's roster to its mix, otherwise to the item shelf. */
    protected back(): void {
        if (this.pile()?.source !== 'mixed') {
            this.backToItems();
            return;
        }
        this.pile.set(null);
        this.returnToMix();
    }

    /** Escape or B in step one's pane (its long description scrolls): focus back on the pile's tile. */
    protected returnToItems(): void {
        const index = this.itemCursor();
        afterNextRender(() => this.itemGrid()?.restoreCursor(index), { injector: this.injector });
    }

    /** Back to the item shelf, on the pile just fed from when it is still there. */
    private backToItems(): void {
        const chosen = this.pile() ?? this.piles().find(pile => pile.source === 'mixed');
        this.pile.set(null);
        this.mixing.set(false);
        const index = chosen
            ? this.piles().findIndex(pile => pile.itemId === chosen.itemId && pile.source === chosen.source)
            : -1;
        const cursor = index >= 0 ? index : Math.min(this.itemCursor(), Math.max(0, this.piles().length - 1));
        this.itemCursor.set(cursor);
        afterNextRender(() => this.itemGrid()?.restoreCursor(cursor), { injector: this.injector });
    }

    /** The pane's Give: feed, or say why not (Lv. 100 for a seed, no IQ from a Gummi, or none left), spending nothing. */
    protected give(row: JuiceBarRow): void {
        const pile = this.pile();
        if (!pile) return;
        if (pile.source === 'mixed') {
            if (row.refused) this.notice.set(this.berryCapped(row));
            else this.feedOnce(row.id);
            return;
        }
        const item = this.itemName(pile.itemId);
        if (row.refused) {
            const key = isGummi(pile.itemId) ? 'story.restaurant.juice_bar.refused.noIq' : 'story.restaurant.juice_bar.refused.levelMax';
            this.notice.set(this.t(key, { name: row.name, item, max: MAX_LEVEL }));
            return;
        }
        if (pile.count === 0) {
            this.notice.set(this.t('story.restaurant.juice_bar.refused.missing', { item }));
            return;
        }
        const count = this.feedQty();
        if (count > 1) void this.askAndFeed({ way: 'give', count, item, name: row.name }, row.id);
        else this.feedOnce(row.id);
    }

    /** Several at once are asked about first; one is not. */
    private async askAndFeed(asked: ManyThings, memberId: string): Promise<void> {
        if (this.busy) return;
        const sure = await this.dialogs.confirm(manyQuestion((key, params) => this.t(key, params), asked));
        if (sure) await this.feedTo(memberId);
    }

    /** One press is one feed: a held Enter or A does not feed on. */
    private feedOnce(memberId: string): void {
        this.dialogs.ignoreHeldConfirm();
        void this.feedTo(memberId);
    }

    /** Feed the chosen pile to this member, say what happened, and read everything again. */
    async feedTo(memberId: string): Promise<StatItemFeedOutcome | GummiFeedOutcome | BerryJuiceOutcome | undefined> {
        const pile = this.pile();
        if (this.busy || !pile) return undefined;
        this.busy = true;
        try {
            // Named before the feed: a refusal for a member gone meanwhile still says who.
            const who = rowName(this.rows(), memberId);
            if (pile.source === 'mixed') return await this.drinkMix(memberId, who);
            const qty = this.feedQty();
            const item = this.itemName(pile.itemId);
            let outcome: StatItemFeedOutcome | GummiFeedOutcome;
            let lines: LogLine[];
            if (isGummi(pile.itemId)) {
                const fed = await this.gummis.feed(memberId, pile.itemId, pile.source, qty);
                outcome = fed;
                lines = gummiFeedLines(fed, item, who);
            } else {
                const fed = await this.feeder.feed(
                    memberId,
                    pile.itemId,
                    pile.source,
                    feedsByTheHandful(pile.itemId) ? { qty } : {},
                );
                outcome = fed;
                lines = feedLines(fed, item, who, pile.itemId);
            }
            await this.reload();
            const left = this.pile()?.count ?? 0;
            // A smaller pile holds the stepper to what is left.
            if (this.qty() > left) this.qty.set(Math.max(1, left));
            if (outcome.kind !== 'refused' && left === 0) {
                lines.push(logLine('story.restaurant.juice_bar.lastOne', { item, source: logLine(SOURCE_KEYS[pile.source]) }));
            }
            this.notice.set(lines.map(line => this.line(line)).join(' '));
            return outcome;
        } finally {
            this.busy = false;
        }
    }
}

function rowName(rows: readonly JuiceBarRow[], id: string): string {
    return rows.find(row => row.id === id)?.name ?? '';
}

