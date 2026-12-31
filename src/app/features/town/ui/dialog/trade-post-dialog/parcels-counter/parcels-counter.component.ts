import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injectable,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import {
    LibGameButtonDirective,
    LibGameStepperComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import type { LibGameStepperValueText } from '@singularity/ngx-ui';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Friend, Parcel, ParcelSide } from '@singularity/pmd-contracts';
import { FriendsService } from '../../../../../multiplayer/services/friends.service';
import { PmdAuthService } from '../../../../../../core/services/auth/pmd-auth.service';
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
import {
    PmdTradeSummaryComponent,
    TRADE_SUMMARY_ITEM_GLYPH,
} from '../../../../../../shared/components/trade-summary/trade-summary.component';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
    TradeSummaryTone,
} from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { hasItemIcon } from '../../../../../../shared/lib/items/item-icon';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { speciesPortrait } from '../../../../../../shared/lib/portraits/species-portrait';
import { clamp } from '../../../../../../shared/lib/util/clamp';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, TradePostSummary, VaultPick } from '../trade-post-store';
import {
    itemName,
    offerAsDelivered,
    parcelFeeLine,
    parcelFeePercent,
    parcelStatusLabel,
    pickLabel,
    sideLabel,
    sideLines,
} from '../trade-post-labels';

/** What the counter shows: parcels sent to the team, parcels it sent, or the send flow. */
export type ParcelsMode = 'inbox' | 'sent' | 'send';

/** The send flow's three steps, in order. */
export type ParcelsStep = 'good' | 'who' | 'review';

/** The three shelves, as literals so validate:story-keys can see every label key. */
const MODES: readonly { value: ParcelsMode; key: string }[] = [
    { value: 'inbox', key: 'story.market.parcels.mode.inbox' },
    { value: 'sent', key: 'story.market.parcels.mode.sent' },
    { value: 'send', key: 'story.market.parcels.mode.send' },
];

/** The send flow's steps: their number and their name, for the step header. */
const STEPS: Readonly<Record<ParcelsStep, { readonly index: number; readonly key: string }>> = {
    good: { index: 1, key: 'story.market.parcels.step.good' },
    who: { index: 2, key: 'story.market.parcels.step.who' },
    review: { index: 3, key: 'story.market.parcels.step.review' },
};

/** Where a parcel stands, as the step header's tone beside the words (WCAG 1.4.1). */
const STATUS_TONES: Readonly<Record<string, TradeSummaryTone>> = {
    pending: 'waiting',
    accepted: 'done',
    declined: 'refused',
    cancelled: 'idle',
    expired: 'idle',
};

/** The marker over a settled parcel's tile, beside the dimmed tile and the status in words. */
const CLOSED_MARKS: Readonly<Record<string, string>> = {
    accepted: '✓',
    declined: '✕',
    cancelled: '✕',
    expired: '⌛',
};

/** The "Someone else" tile's art: a letter, since the number is typed in its pane. */
const OTHER_GLYPH = '✉';

/** The largest id the wire's `int` carries; a typed number past it names nobody. */
const MAX_PLAYER_ID = 2_147_483_647;

/** An inbox or Sent tile: the parcel, which way it went, and the other team's id. */
export interface ParcelView {
    readonly parcel: Parcel;
    readonly direction: 'incoming' | 'outgoing';
    /** The other team's player id: parcels are addressed by id, never free text. */
    readonly counterparty: number;
}

/** A recipient tile: a friend, or the typed-id fallback last. */
type WhoRow = { readonly key: string; readonly kind: 'friend'; readonly friend: Friend } | { readonly key: 'other'; readonly kind: 'other' };

/** Who the parcel goes to: an id, and the team name when the friends list knows it. */
export interface ParcelRecipient {
    readonly userId: number;
    readonly teamName: string | null;
}

let nextId = 0;

/**
 * What the Parcels counter keeps between visits to its tab: both lists
 * (shown until the refresh lands), which shelf is up, where each cursor
 * stood and the half-made parcel. The shell provides it.
 */
@Injectable()
export class ParcelsCounterState {
    readonly inbox = signal<Parcel[]>([]);
    readonly outbox = signal<Parcel[]>([]);
    readonly mode = signal<ParcelsMode>('inbox');
    readonly inboxCursor = signal(0);
    readonly sentCursor = signal(0);
    readonly goodCursor = signal(0);
    readonly whoCursor = signal(0);
    readonly step = signal<ParcelsStep>('good');
    /** How many of the cursor's good, and for which good: another good starts afresh. */
    readonly picked = signal<{ key: string; qty: number } | null>(null);
    /** The good step 1 settled on, and how many. */
    readonly chosen = signal<{ key: string; qty: number } | null>(null);
    readonly recipient = signal<ParcelRecipient | null>(null);
    /** What was typed in "Someone else", as typed. */
    readonly typedId = signal('');
}

/**
 * The Parcels counter (doc 24 §6): parcels in and out, and a one-sided parcel
 * (a gift) sent from a vault good to a friend.
 *
 * ## Layout: the shop's shelf, one at a time
 *
 * Three `libGameBtn` toggles with `aria-pressed` in a `libRovingToolbar`
 * choose the shelf: Inbox, Sent, or Send a parcel. Each shelf is
 * `app-pmd-item-shelf`, the Kecleon counters' layout: an `appPmdIconGrid` +
 * `appPmdItemTileFit` grid of tiles with its rail, and the detail pane beside
 * it (under it on a portrait phone). The rail is the shelf's one pager, and
 * there is none while the shelf fits on one page (`hideSingle`), as on the
 * other four counters.
 *
 * - **Inbox and Sent.** A tile per parcel, named for the other team (its
 *   team name from `FriendsService.friends()`, else "Player n"), its status
 *   and expiry date in words under the name; a settled one is a blocked tile
 *   with a marker. The pane shows the offer and the ask side by side through
 *   `app-pmd-trade-summary`, the step header's own component, from the
 *   player's side (what you give, what you get). Pokémon on a side stay
 *   "n Pokémon": the contract carries only their uuids. Accept and Decline
 *   (incoming) and Take back (outgoing) are in the pane, so a tile has one
 *   control and the shelf windows (doc 29 §7b's second answer). Each asks
 *   first, restating both sides and who with; accepting a parcel that asks
 *   for something says those goods leave the vault.
 * - **Send a parcel**, in steps the step header (`store.summary`) numbers:
 *   1. Choose a good: the vault's goods; the pane's How many is a
 *      `lib-game-stepper` bounded by the stack and `maxListingQty`.
 *   2. Choose who: the friends list (`FriendsService.refresh()` on entry),
 *      a tile a friend with the team name and the leader's portrait, and
 *      "Someone else" last, whose pane takes a typed Player ID. The player's
 *      OWN Player ID is said above the shelf, so a friend can be told it.
 *   3. Review: give the good, get "Nothing (a gift)", with the team, and
 *      what the Post's fee is; Send asks first and lodges the parcel.
 *
 * ## The fee (doc 100 §4.7)
 *
 * Plain Poké in a parcel's offer pays a fee, out of what is sent. This
 * client's own parcels carry goods and Pokémon only, which travel free, and
 * Review says both. A parcel that does carry Poké says what arrives: its
 * receiver reads the amount after the fee in the pane and the Accept
 * confirmation, and its sender reads the fee beside Take back.
 *
 * ## Keys
 *
 * Arrows, the d-pad and Tab move a grid's cursor; a press (click, tap,
 * Enter, Space, A) opens the pane with focus on its first control. In step
 * 1, Up/Down, PageUp/PageDown and Home/End are How many's, LT/RT step it by
 * its big step and Enter goes on to Next. Escape or B in a pane goes back to
 * the tile. Each step's move puts focus on the next step's first control.
 *
 * Windowed, so the frame does not scroll (`store.scroll` is `'none'`, doc 29
 * §7b).
 */
@Component({
    selector: 'app-trade-post-parcels-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameStepperComponent,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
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
        PmdTradeSummaryComponent,
        ItemIconComponent,
        PokemonIconComponent,
    ],
    template: `
        <!-- Which shelf: toggles, one tab stop. -->
        <div class="toolbar" libRovingToolbar [attr.aria-label]="t('story.market.parcels.toolbar.label')">
            @for (option of modes; track option.value) {
            <button
                type="button"
                libGameBtn variant="secondary" class="toggle"
                libRovingToolbarItem
                [attr.data-mode]="option.value"
                [attr.aria-pressed]="mode() === option.value"
                (click)="setMode(option.value)">
                {{ t(option.key) }}
            </button>
            }
        </div>

        @if (mode() !== 'send') {
        <app-pmd-item-shelf class="parcel-shelf" [detail]="parcelDetail()" [preview]="true" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #parcelGrid="appPmdIconGrid"
                [appPmdIconGrid]="views()"
                [appPmdItemTileFit]="views().length"
                [ariaLabel]="t(mode() === 'inbox' ? 'story.market.parcels.grid.inbox' : 'story.market.parcels.grid.sent')">
                @for (gridRow of parcelGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.parcel.id) {
                    @let view = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="whoName(view.counterparty)"
                            [glyph]="parcelGlyph"
                            [detail]="parcelState(view.parcel)"
                            detailTone="note"
                            [mark]="closedMark(view.parcel)"
                            [tone]="view.parcel.status === 'pending' ? 'plain' : 'blocked'"
                            [active]="slot.active"
                            [attr.aria-label]="parcelCellLabel(view)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)"></button>
                    </span>
                    }
                </li>
                } @empty {
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{
                        t(mode() === 'inbox' ? 'story.market.parcels.empty.inbox' : 'story.market.parcels.empty.sent')
                    }}</span>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="parcelGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selectedView()) {
                {{ parcelGlyph }}
                }
            </ng-container>
            <!-- Both sides, from the player's side of the counter. -->
            <div class="sides" pmdShelfPreview>
                @if (viewSummary(); as sides) {
                <app-pmd-trade-summary
                    class="parcel-sides"
                    [give]="sides.give ?? []"
                    [get]="sides.get ?? []"
                    [with]="sides.with ?? null"
                    [status]="sides.status"
                    [emptyGive]="sides.emptyGive ?? null"
                    [emptyGet]="sides.emptyGet ?? null" />
                }
            </div>
            <div class="answers" pmdShelfActions>
                @if (selectedView(); as view) { @if (view.parcel.status === 'pending') {
                @if (view.direction === 'incoming') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action accept"
                    [disabled]="frozen()"
                    [attr.aria-label]="t('story.market.parcels.accepting.aria', { who: whoName(view.counterparty) })"
                    (click)="acceptParcel(view)">
                    {{ t('story.market.parcels.accept') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action decline"
                    [attr.aria-label]="t('story.market.parcels.declining.aria', { who: whoName(view.counterparty) })"
                    (click)="declineParcel(view)">
                    {{ t('story.market.parcels.decline') }}
                </button>
                } @else {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action take-back"
                    [attr.aria-label]="t('story.market.parcels.takingBack.aria', { who: whoName(view.counterparty) })"
                    (click)="takeBack(view)">
                    {{ t('story.market.parcels.cancel') }}
                </button>
                }
                } }
            </div>
        </app-pmd-item-shelf>
        } @else if (step() === 'good') {
        <app-pmd-item-shelf class="parcel-shelf" [detail]="goodDetail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #goodGrid="appPmdIconGrid"
                [appPmdIconGrid]="vaultPicks()"
                [appPmdItemTileFit]="vaultPicks().length"
                [ariaLabel]="t('story.market.parcels.grid.goods')">
                @for (gridRow of goodGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.key) {
                    @let pick = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="pickName(pick)"
                            [iconId]="pickIcon(pick)"
                            [glyph]="pickGlyph(pick)"
                            [qty]="pick.kind === 'item' ? pick.qty : null"
                            [active]="slot.active"
                            [attr.aria-label]="pickLabel(pick)"
                            (iconFailed)="iconFailed($event)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                            @if (pick.kind === 'pokemon') {
                            <app-pokemon-icon class="art" [portraitUrl]="art.url(pick.portrait) ?? undefined" [shiny]="pick.portrait.shiny" />
                            }
                        </button>
                    </span>
                    }
                </li>
                } @empty {
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{ t('story.market.parcels.empty.goods') }}</span>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="goodGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selectedPick(); as pick) {
                @if (pick.kind === 'pokemon') {
                <app-pokemon-icon class="art" [portraitUrl]="art.url(pick.portrait) ?? undefined" [shiny]="pick.portrait.shiny" />
                } @else if (pickIcon(pick); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ pickGlyph(pick) }}
                }
                }
            </ng-container>
            <!-- How many, then Next. A page owner (appPmdPager): while focus
                 is in here LT/RT step the number and never turn the shelf. -->
            <div class="form" pmdShelfActions appPmdPager (pmdPageTurn)="nudge($event)">
                @if (selectedPick(); as pick) {
                <!-- A frozen account does not trade: no number to set, and
                     the pane's facts say why. -->
                @if (maxQty() > 1 && !frozen()) {
                <div class="step">
                    <span class="step-label" aria-hidden="true">{{ t('story.market.list.qty.label') }}</span>
                    <lib-game-stepper
                        #qtyStepper
                        class="qty"
                        [value]="pickQty()"
                        (valueChange)="setQty($event)"
                        [min]="1"
                        [max]="maxQty()"
                        [bigStep]="qtyBigStep"
                        [label]="t('story.market.list.qty.label')"
                        [decreaseLabel]="t('story.market.list.qty.less')"
                        [increaseLabel]="t('story.market.list.qty.more')"
                        [valueText]="qtyText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onQtyKeydown($event)" />
                </div>
                }
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action next"
                    [disabled]="frozen()"
                    [attr.aria-label]="t('story.market.parcels.nextAria', { good: goodLabel(pick, pickQty()) })"
                    (click)="chooseGood(pick)">
                    {{ t('story.market.parcels.next') }}
                </button>
                }
            </div>
        </app-pmd-item-shelf>
        } @else if (step() === 'who') {
        <div class="who-head">
            <p class="own-id" data-field="own-id">{{ ownIdLine() }}</p>
            @if (friendsLine(); as line) {
            <p class="friends-note" role="note">{{ line }}</p>
            }
            <button type="button" libGameBtn variant="secondary" class="action back-good" (click)="backToGood()">
                {{ t('story.market.parcels.back.good') }}
            </button>
        </div>
        <app-pmd-item-shelf class="parcel-shelf" [detail]="whoDetail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #whoGrid="appPmdIconGrid"
                [appPmdIconGrid]="whoRows()"
                [appPmdItemTileFit]="whoRows().length"
                [ariaLabel]="t('story.market.parcels.grid.who')">
                @for (gridRow of whoGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.key) {
                    @let row = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        @if (row.kind === 'friend') {
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="row.friend.teamName || player(row.friend.userId)"
                            [detail]="t('story.market.parcels.friend.tile', { id: row.friend.userId })"
                            detailTone="note"
                            [active]="slot.active"
                            [attr.data-user]="row.friend.userId"
                            [attr.aria-label]="friendCellLabel(row.friend)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                            <app-pokemon-icon class="art" [portraitUrl]="leaderPortrait(row.friend)" />
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="t('story.market.parcels.other.tile')"
                            [glyph]="otherGlyph"
                            [active]="slot.active"
                            data-user="other"
                            [attr.aria-label]="t('story.market.parcels.other.cell')"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)"></button>
                        }
                    </span>
                    }
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="whoGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selectedWho(); as row) {
                @if (row.kind === 'friend') {
                <app-pokemon-icon class="art" [portraitUrl]="leaderPortrait(row.friend)" />
                } @else {
                {{ otherGlyph }}
                }
                }
            </ng-container>
            <div class="form" pmdShelfActions>
                @if (selectedWho(); as row) {
                @if (row.kind === 'friend') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action choose"
                    (click)="chooseFriend(row.friend)">
                    {{ t('story.market.parcels.choose', { who: row.friend.teamName || player(row.friend.userId) }) }}
                </button>
                } @else {
                <div class="step">
                    <label class="step-label" [for]="typedFieldId">{{ t('story.market.parcels.other.label') }}</label>
                    <input
                        class="player-id"
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        [id]="typedFieldId"
                        [value]="typedId()"
                        [attr.aria-invalid]="typedError() ? true : null"
                        [attr.aria-describedby]="typedHintId + (typedError() ? ' ' + typedErrorId : '')"
                        (input)="setTypedId($event)"
                        (keydown)="onTypedKeydown($event)" />
                    <p class="hint" [id]="typedHintId">{{ t('story.market.parcels.other.hint') }}</p>
                    @if (typedError(); as error) {
                    <p class="short" [id]="typedErrorId">{{ error }}</p>
                    }
                </div>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action choose"
                    [disabled]="typedRecipient() === null"
                    (click)="chooseTyped()">
                    {{
                        t('story.market.parcels.choose', {
                            who: typedRecipient() ? recipientName(typedRecipient()!) : t('story.market.parcels.other.tile'),
                        })
                    }}
                </button>
                }
                }
            </div>
        </app-pmd-item-shelf>
        } @else {
        <!-- Step 3: the header says what is given, got and with whom; this
             says it in a sentence, and Send asks once more. -->
        <section class="review" [attr.aria-labelledby]="reviewHeadingId">
            <h3 class="review-heading" [id]="reviewHeadingId">{{ t('story.market.parcels.step.review') }}</h3>
            @if (draft(); as d) {
            <p class="review-line">{{ t('story.market.parcels.review.line', { good: d.good, who: d.who }) }}</p>
            <p class="review-line hold">{{ t('story.market.parcels.review.hold', { expires: expiryLabel() }) }}</p>
            <p class="review-line fee" [id]="feeNoteId">{{ feeNote() }}</p>
            @if (frozen()) {
            <p class="short" role="note">{{ t('story.market.detail.frozen') }}</p>
            }
            <div class="buttons">
                <button
                    type="button"
                    libGameBtn class="action send"
                    [disabled]="frozen()"
                    [attr.aria-label]="t('story.market.parcels.sendAria', { good: d.good, who: d.who })"
                    [attr.aria-describedby]="feeNoteId"
                    (click)="send()">
                    {{ t('story.market.parcels.send') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="action back-who" (click)="backToWho()">
                    {{ t('story.market.parcels.back.who') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="action back-good" (click)="backToGood()">
                    {{ t('story.market.parcels.back.good') }}
                </button>
            </div>
            }
        </section>
        }
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .toolbar {
                display: flex;
                flex: 0 0 auto;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px);
                margin-bottom: var(--ui-space-2, 4px);
            }

            .toggle {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves and re-rounds 'normal' at
                   every used font size. */
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-4, 8px);
            }

            /* The gap between tiles, the one the tile fit counts with. */
            .parcel-shelf {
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

            .sides,
            .parcel-sides {
                width: 100%;
            }

            .answers,
            .buttons {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px);
            }

            /* A step's controls, one step a line. */
            .form {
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

            .form lib-game-stepper {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .player-id {
                font: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                width: 12ch;
                background: rgba(255, 255, 255, 0.1);
                color: inherit;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                padding: 6px;
            }

            .hint,
            .short,
            .own-id,
            .friends-note,
            .review-line {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .hint {
                flex-basis: 100%;
            }

            .short {
                flex-basis: 100%;
                color: var(--pmd-warn);
            }

            .own-id {
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .friends-note {
                color: var(--pmd-info);
            }

            .who-head {
                display: flex;
                flex: 0 0 auto;
                flex-direction: column;
                align-items: flex-start;
                gap: var(--ui-space-2, 4px);
                margin-bottom: var(--ui-space-2, 4px);
            }

            .review {
                display: flex;
                flex: 0 0 auto;
                flex-direction: column;
                align-items: flex-start;
                gap: var(--ui-space-3, 6px);
            }

            .review-heading {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .review-line.hold,
            .review-line.fee {
                color: var(--pmd-info);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 10px);
            }
        `,
    ],
})
export class ParcelsCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly friendsService = inject(FriendsService);
    private readonly auth = inject(PmdAuthService);
    private readonly state = inject(ParcelsCounterState);
    private readonly market = this.store.market;
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly modes = MODES;
    protected readonly parcelGlyph = TRADE_SUMMARY_ITEM_GLYPH;
    protected readonly otherGlyph = OTHER_GLYPH;
    protected readonly qtyBigStep = MARKET.parcelQtyBigStep;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    private readonly instance = nextId++;
    protected readonly typedFieldId = `pmd-parcel-player-${this.instance}`;
    protected readonly typedHintId = `pmd-parcel-player-hint-${this.instance}`;
    protected readonly typedErrorId = `pmd-parcel-player-error-${this.instance}`;
    protected readonly reviewHeadingId = `pmd-parcel-review-${this.instance}`;
    protected readonly feeNoteId = `pmd-parcel-fee-${this.instance}`;

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly vaultPicks = this.store.vaultPicks;
    protected readonly mode = this.state.mode;
    protected readonly step = this.state.step;
    protected readonly typedId = this.state.typedId;

    /** Portraits: the vault's Pokémon and the friends' leaders, one lookup per species. */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** Item ids whose every icon link failed: they draw the glyph instead. */
    private readonly brokenIcons = signal(new Set<string>());
    /** A write is still landing: a second press waits for it. */
    private acting = false;
    /** The draft a send was refused for, so the step header says "Not sent" until it changes. */
    private readonly refusedFor = signal<string | null>(null);

    private readonly parcelGrid = viewChild<PmdIconGridDirective<ParcelView>>('parcelGrid');
    private readonly goodGrid = viewChild<PmdIconGridDirective<VaultPick>>('goodGrid');
    private readonly whoGrid = viewChild<PmdIconGridDirective<WhoRow>>('whoGrid');
    private readonly qtyStepper = viewChild<LibGameStepperComponent>('qtyStepper');

    /** The player's own Player ID, which a friend needs to send them a parcel. */
    protected readonly ownId = computed(() => this.auth.user()?.id ?? null);

    /** The friends list (null while unknown), each by id: a parcel names its teams by id. */
    private readonly friends = computed(() => this.friendsService.friends());
    private readonly friendsById = computed(
        () => new Map((this.friends() ?? []).map(friend => [friend.userId, friend] as const)),
    );

    protected readonly views = computed<ParcelView[]>(() =>
        this.mode() === 'sent'
            ? this.state.outbox().map(parcel => ({ parcel, direction: 'outgoing', counterparty: parcel.toId }))
            : this.state.inbox().map(parcel => ({ parcel, direction: 'incoming', counterparty: parcel.fromId })),
    );

    protected readonly selectedView = computed<ParcelView | null>(() => {
        const rows = this.views();
        const cursor = this.mode() === 'sent' ? this.state.sentCursor() : this.state.inboxCursor();
        return rows[Math.min(cursor, rows.length - 1)] ?? null;
    });

    protected readonly selectedPick = computed<VaultPick | null>(() => {
        const rows = this.vaultPicks();
        return rows[Math.min(this.state.goodCursor(), rows.length - 1)] ?? null;
    });

    /** The friends, then "Someone else", always last and always there. */
    protected readonly whoRows = computed<WhoRow[]>(() => [
        ...(this.friends() ?? []).map((friend): WhoRow => ({ key: `friend:${friend.userId}`, kind: 'friend', friend })),
        { key: 'other', kind: 'other' },
    ]);

    protected readonly selectedWho = computed<WhoRow | null>(() => {
        const rows = this.whoRows();
        return rows[Math.min(this.state.whoCursor(), rows.length - 1)] ?? null;
    });

    /** One stack per parcel side entry, the wire's cap: How many stops there. */
    protected readonly maxQty = computed(() => {
        const pick = this.selectedPick();
        if (!pick || pick.kind !== 'item') return 1;
        return Math.max(1, Math.min(pick.qty, MARKET_CONFIG.maxListingQty));
    });

    /** How many of the cursor's good, held inside what a refresh may have shrunk. Starts at one. */
    protected readonly pickQty = computed(() => {
        const pick = this.selectedPick();
        const picked = this.state.picked();
        if (!pick) return 1;
        return clamp(picked?.key === pick.key ? picked.qty : 1, 1, this.maxQty());
    });

    /** The good step 1 settled on, as it stands in the vault now (null once it is gone). */
    private readonly chosenGood = computed<{ pick: VaultPick; qty: number } | null>(() => {
        const chosen = this.state.chosen();
        const pick = chosen ? this.vaultPicks().find(row => row.key === chosen.key) : undefined;
        if (!chosen || !pick) return null;
        const max = pick.kind === 'item' ? Math.min(pick.qty, MARKET_CONFIG.maxListingQty) : 1;
        return { pick, qty: clamp(chosen.qty, 1, Math.max(1, max)) };
    });

    /** The typed id, read: null for anything that is not a whole number from 1 up. */
    private readonly typedNumber = computed<number | null>(() => {
        const text = this.typedId().trim();
        if (!/^\d+$/.test(text)) return null;
        const id = Number(text);
        return id >= 1 && id <= MAX_PLAYER_ID ? id : null;
    });

    /** Who "Someone else" names, when the typed id may be sent to (never the player's own). */
    protected readonly typedRecipient = computed<ParcelRecipient | null>(() => {
        const id = this.typedNumber();
        if (id === null || id === this.ownId()) return null;
        return { userId: id, teamName: this.friendsById().get(id)?.teamName || null };
    });

    /** Why the typed id cannot be used, said beside the field; nothing while it is empty. */
    protected readonly typedError = computed<string | null>(() => {
        if (!this.typedId().trim()) return null;
        const id = this.typedNumber();
        if (id === null) return this.t('story.market.parcels.other.invalid');
        return id === this.ownId() ? this.t('story.market.parcels.other.own') : null;
    });

    protected readonly ownIdLine = computed(() => {
        const id = this.ownId();
        return id === null
            ? this.t('story.market.parcels.own.unknown')
            : this.t('story.market.parcels.own.id', { id });
    });

    /** Where the friends list stands, when it is not simply there. */
    protected readonly friendsLine = computed<string | null>(() => {
        const friends = this.friends();
        if (friends === null) {
            return this.t(
                this.friendsService.loading() ? 'story.market.parcels.friends.loading' : 'story.market.parcels.friends.failed',
            );
        }
        return friends.length === 0 ? this.t('story.market.parcels.friends.none') : null;
    });

    /** The parcel as it stands, in words, once a good and a recipient are chosen. */
    protected readonly draft = computed<{ good: string; who: string; signature: string } | null>(() => {
        const good = this.chosenGood();
        const recipient = this.state.recipient();
        if (!good || !recipient) return null;
        return {
            good: this.goodLabel(good.pick, good.qty),
            who: this.recipientName(recipient),
            signature: `${good.pick.key}:${good.qty}:${recipient.userId}`,
        };
    });

    protected readonly parcelDetail = computed<ItemShelfDetail | null>(() => {
        const view = this.selectedView();
        if (!view) return null;
        const { parcel } = view;
        const who = this.whoName(view.counterparty);
        const incoming = view.direction === 'incoming';
        const status = parcelStatusLabel(this.store.labels, parcel.status);
        const sent = this.dateLabel(parcel.createdAt);
        const sub = [
            parcel.status === 'pending'
                ? this.t('story.market.parcels.detail.sub.open', { status, sent, expires: this.dateLabel(parcel.expiresAt) })
                : this.t('story.market.parcels.detail.sub.closed', { status, sent }),
        ];
        if (incoming && parcel.status === 'pending' && this.frozen()) sub.push(this.t('story.market.detail.frozen'));
        // The receiver reads what arrives; the sender, what comes back whole.
        const offer = this.sideText(incoming ? offerAsDelivered(parcel.offer) : parcel.offer);
        const ask = this.sideText(parcel.ask);
        const about = [
            parcel.status !== 'pending'
                ? this.t('story.market.parcels.detail.closed')
                : incoming
                  ? this.isEmpty(parcel.ask)
                      ? this.t('story.market.parcels.detail.incoming.gift', { offer })
                      : this.t('story.market.parcels.detail.incoming.ask', { offer, ask })
                  : this.t('story.market.parcels.detail.outgoing', { who, offer }),
        ];
        const fee = parcel.status === 'pending' ? parcelFeeLine(this.store.labels, parcel.offer, !incoming) : '';
        if (fee) about.push(fee);
        if (parcel.offer.pokemonIds.length + parcel.ask.pokemonIds.length > 0) {
            about.push(this.t('story.market.parcels.detail.pokemon'));
        }
        return {
            rowKey: parcel.id,
            label: this.t(
                incoming ? 'story.market.parcels.detail.label.incoming' : 'story.market.parcels.detail.label.outgoing',
                { who },
            ),
            title: this.t(
                incoming ? 'story.market.parcels.detail.title.incoming' : 'story.market.parcels.detail.title.outgoing',
                { who },
            ),
            sub: sub.join(' '),
            description: about.join(' '),
        };
    });

    /**
     * The cursor's parcel, both sides, from the player's side: an incoming
     * parcel's ASK is what they would give and its offer what they would
     * get, less the Post's fee on its Poké; an outgoing one the other way
     * round. An empty ask is a gift.
     */
    protected readonly viewSummary = computed<TradePostSummary | null>(() => {
        const view = this.selectedView();
        if (!view) return null;
        const { parcel } = view;
        const incoming = view.direction === 'incoming';
        const offer = sideLines(this.store.labels, incoming ? offerAsDelivered(parcel.offer) : parcel.offer);
        const ask = sideLines(this.store.labels, parcel.ask);
        const gift = this.t('story.market.parcels.gift');
        const none = this.t('story.market.parcels.none');
        const status: TradeSummaryStatus = {
            text: this.parcelState(parcel),
            tone: STATUS_TONES[parcel.status] ?? 'idle',
        };
        const who = this.whoName(view.counterparty);
        return incoming
            ? { give: ask, get: offer, with: who, status, emptyGive: gift, emptyGet: none }
            : { give: offer, get: ask, with: who, status, emptyGive: none, emptyGet: gift };
    });

    protected readonly goodDetail = computed<ItemShelfDetail | null>(() => {
        const pick = this.selectedPick();
        if (!pick) return null;
        const good = this.pickLabel(pick);
        const parts = [
            pick.kind === 'item'
                ? this.t('story.market.parcels.held.item', { count: pick.qty })
                : this.t('story.market.parcels.held.pokemon'),
        ];
        if (pick.kind === 'item' && pick.qty > this.maxQty()) {
            parts.push(this.t('story.market.parcels.cap', { max: this.maxQty() }));
        }
        if (this.frozen()) parts.push(this.t('story.market.detail.frozen'));
        return {
            rowKey: pick.key,
            label: this.t('story.market.detail.label', { good }),
            title: good,
            sub: parts.join(' '),
            description:
                pick.kind === 'item' ? describeItem(pick.itemId) : this.t('story.market.parcels.about.pokemon'),
            itemId: pick.kind === 'item' ? pick.itemId : null,
        };
    });

    protected readonly whoDetail = computed<ItemShelfDetail | null>(() => {
        const row = this.selectedWho();
        if (!row) return null;
        if (row.kind === 'other') {
            const title = this.t('story.market.parcels.other.tile');
            return {
                label: this.t('story.market.detail.label', { good: title }),
                title,
                sub: this.t('story.market.parcels.other.sub'),
                description: this.t('story.market.parcels.other.about'),
            };
        }
        const { friend } = row;
        const who = friend.teamName || this.player(friend.userId);
        return {
            rowKey: row.key,
            label: this.t('story.market.detail.label', { good: who }),
            title: who,
            sub: this.t('story.market.parcels.friend.sub', { id: friend.userId, alias: friend.alias }),
            description: this.t('story.market.parcels.friend.about'),
        };
    });

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.market.list.qty.valuetext', { count, max: max ?? count });

    /** The send flow's step header: what the parcel gives, gets and who with, step by step. */
    private readonly sendSummary = computed<TradePostSummary | null>(() => {
        if (this.mode() !== 'send' || !this.signedIn()) return null;
        const step = this.step();
        const stepper = { index: STEPS[step].index, total: 3, name: this.t(STEPS[step].key) };
        let give: TradeSummaryLine[] = [];
        if (step === 'good') {
            const pick = this.selectedPick();
            if (pick) give = [this.summaryLine(pick, this.pickQty())];
        } else {
            const good = this.chosenGood();
            if (good) give = [this.summaryLine(good.pick, good.qty)];
        }
        const draft = this.draft();
        const status: TradeSummaryStatus =
            step !== 'review'
                ? { text: this.t('story.market.parcels.summary.draft'), tone: 'idle' }
                : draft && this.refusedFor() === draft.signature
                  ? { text: this.t('story.market.parcels.summary.notSent'), tone: 'refused' }
                  : { text: this.t('story.market.summary.review'), tone: 'waiting' };
        return {
            give,
            get: [],
            emptyGet: this.t('story.market.parcels.gift'),
            with: this.summaryWho(),
            status,
            step: stepper,
        };
    });

    private readonly load: CounterLoader = async current => {
        const [list, vault] = await Promise.all([this.market.parcels(), this.market.vault()]);
        if (!current()) return false;
        this.state.inbox.set(list.data.inbox);
        this.state.outbox.set(list.data.outbox);
        this.store.applyVault(vault.data);
        this.store.source.set(list.source === 'server' ? vault.source : list.source);
        return true;
    };

    constructor() {
        this.store.scroll.set('none');
        void this.store.attach(this.load);
        // The tiles name the other team from the friends list.
        void this.friendsService.refresh();
        effect(() => this.store.summary.set(this.sendSummary()));
        effect(() => {
            const species = [
                ...this.vaultPicks().flatMap(pick => (pick.kind === 'pokemon' ? [pick.portrait] : [])),
                ...(this.friends() ?? []).flatMap(friend => {
                    // A friend card names its leader's species only (no coat
                    // travels with it), and an avatar is a species the
                    // player picked: either way the species' own face.
                    const species = friend.leaderSpecies ?? friend.aliasAvatar;
                    return species ? [speciesPortrait(species)] : [];
                }),
            ];
            // Never rejects: a lookup that fails resolves to no portrait.
            if (species.length > 0) void this.art.load(species);
        });
        // A chosen good that left the vault (sent from another tab, say)
        // sends the flow back to step 1.
        effect(() => {
            if (this.mode() === 'send' && this.step() !== 'good' && this.chosenGood() === null) {
                this.step.set('good');
            }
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

    protected player(id: number): string {
        return this.t('story.market.parcels.player', { id });
    }

    /** The other team as a tile and a sentence name it: the friend's team name, else "Player n". */
    protected whoName(userId: number): string {
        return this.friendsById().get(userId)?.teamName || this.player(userId);
    }

    protected recipientName(recipient: ParcelRecipient): string {
        return recipient.teamName || this.whoName(recipient.userId);
    }

    private isEmpty(side: ParcelSide): boolean {
        return side.items.length === 0 && side.pokemonIds.length === 0 && side.poke <= 0;
    }

    private sideText(side: ParcelSide): string {
        return sideLabel(this.store.labels, side);
    }

    /** The tile's line: the status in words, and the expiry date while it means something. */
    protected parcelState(parcel: Parcel): string {
        const status = parcelStatusLabel(this.store.labels, parcel.status);
        const expires = this.dateLabel(parcel.expiresAt);
        if (parcel.status === 'pending') return this.t('story.market.parcels.tile.open', { status, expires });
        if (parcel.status === 'expired') return this.t('story.market.parcels.tile.ended', { status, expires });
        return status;
    }

    /** What a focused parcel announces: who, both sides, and where it stands. */
    protected parcelCellLabel(view: ParcelView): string {
        const params = {
            who: this.whoName(view.counterparty),
            offer: this.sideText(view.parcel.offer),
            ask: this.sideText(view.parcel.ask),
            state: this.parcelState(view.parcel),
        };
        return view.direction === 'incoming'
            ? this.t('story.market.parcels.cell.incoming', params)
            : this.t('story.market.parcels.cell.outgoing', params);
    }

    protected closedMark(parcel: Parcel): string {
        return parcel.status === 'pending' ? '' : (CLOSED_MARKS[parcel.status] ?? '✕');
    }

    protected pickLabel(pick: VaultPick): string {
        return pickLabel(this.store.labels, pick);
    }

    protected pickName(pick: VaultPick): string {
        return pick.kind === 'item' ? itemName(this.store.labels, pick.itemId) : this.pickLabel(pick);
    }

    protected pickIcon(pick: VaultPick): string | null {
        if (pick.kind !== 'item') return null;
        return hasItemIcon(pick.itemId) && !this.brokenIcons().has(pick.itemId) ? pick.itemId : null;
    }

    protected pickGlyph(pick: VaultPick): string | null {
        if (pick.kind === 'pokemon') return null;
        return this.pickIcon(pick) ? null : TRADE_SUMMARY_ITEM_GLYPH;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    /** The good as a parcel of `qty` names it: "Reviver Seed ×3", "Eevee Lv12". */
    protected goodLabel(pick: VaultPick, qty: number): string {
        return pick.kind === 'item' ? pickLabel(this.store.labels, { ...pick, qty }) : this.pickLabel(pick);
    }

    private summaryLine(pick: VaultPick, qty: number): TradeSummaryLine {
        return pick.kind === 'item'
            ? { kind: 'item', itemId: pick.itemId, qty }
            : { kind: 'pokemon', species: pick.species, level: pick.level, portrait: pick.portrait };
    }

    /** The step header's "with": the chosen team, or in step 2 the one under the cursor. */
    private summaryWho(): string | null {
        if (this.step() === 'who') {
            const row = this.selectedWho();
            if (row?.kind === 'friend') return row.friend.teamName || this.player(row.friend.userId);
            const typed = this.typedRecipient();
            return typed ? this.recipientName(typed) : null;
        }
        const recipient = this.state.recipient();
        return recipient ? this.recipientName(recipient) : null;
    }

    protected friendCellLabel(friend: Friend): string {
        return this.t('story.market.parcels.friend.cell', {
            who: friend.teamName || this.player(friend.userId),
            id: friend.userId,
        });
    }

    protected leaderPortrait(friend: Friend): string | undefined {
        const species = friend.leaderSpecies ?? friend.aliasAvatar;
        return species ? (this.art.url(speciesPortrait(species)) ?? undefined) : undefined;
    }

    /** A date, localized; a dash for one the Post sent unreadable. */
    private dateLabel(iso: string): string {
        const date = new Date(iso);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    /** What a parcel sent from here pays the Post: nothing, and what would pay. */
    protected feeNote(): string {
        return this.t('story.market.parcels.fee.note', { percent: parcelFeePercent() });
    }

    /** The day a parcel lodged now would expire. */
    protected expiryLabel(): string {
        return new Date(Date.now() + MARKET_CONFIG.parcelExpiryDays * 86_400_000).toLocaleDateString();
    }

    // ─── the mode, the cursor and the pane ───

    protected setMode(mode: ParcelsMode): void {
        if (mode === this.mode()) return;
        this.mode.set(mode);
        if (mode === 'send' && this.step() === 'who') void this.friendsService.refresh();
    }

    private activeGrid():
        | PmdIconGridDirective<ParcelView>
        | PmdIconGridDirective<VaultPick>
        | PmdIconGridDirective<WhoRow>
        | undefined {
        if (this.mode() !== 'send') return this.parcelGrid();
        return this.step() === 'good' ? this.goodGrid() : this.step() === 'who' ? this.whoGrid() : undefined;
    }

    private cursorSignal() {
        if (this.mode() === 'inbox') return this.state.inboxCursor;
        if (this.mode() === 'sent') return this.state.sentCursor;
        return this.step() === 'who' ? this.state.whoCursor : this.state.goodCursor;
    }

    /** Every way of reaching a cell ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursorSignal().set(index);
        this.activeGrid()?.pointTo(index);
    }

    /**
     * A cell was pressed: select it, and put focus on the pane's first
     * control. A tile with nothing to do (a settled parcel) keeps focus on
     * its cell; the pane says why. In the READ phase, for the shop's reason:
     * ngGrid puts focus back on its active cell in an afterRenderEffect of
     * the same render.
     */
    protected openPanel(index: number): void {
        this.point(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('lib-game-stepper [role="spinbutton"]') ??
            pane?.querySelector<HTMLElement>('input.player-id') ??
            pane?.querySelector<HTMLElement>('button.action:not([disabled])');
        target?.focus();
    }

    /** Focus back on the cursor's cell: Escape from the pane, a step back, or after a write. */
    protected returnToShelf(): void {
        afterNextRender(() => this.activeGrid()?.restoreCursor(this.cursorSignal()()), { injector: this.injector });
    }

    private focusSoon(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
            injector: this.injector,
        });
    }

    private holdsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && this.host.nativeElement.contains(active);
    }

    // ─── step 1: the good ───

    protected setQty(qty: number): void {
        const pick = this.selectedPick();
        if (pick) this.state.picked.set({ key: pick.key, qty });
    }

    /** Enter on How many (the stepper has read it) goes on to Next. */
    protected onQtyKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.host.nativeElement.querySelector<HTMLButtonElement>('.form button.next:not([disabled])')?.focus();
    }

    /** LT/RT (and the dialog's page keys) in the pane: How many, by its big step. */
    protected nudge(direction: 1 | -1): void {
        this.qtyStepper()?.stepBy(direction * this.qtyBigStep);
    }

    protected chooseGood(pick: VaultPick): void {
        if (this.frozen()) return;
        this.state.chosen.set({ key: pick.key, qty: this.pickQty() });
        this.step.set('who');
        void this.friendsService.refresh();
        this.returnToShelf();
    }

    protected backToGood(): void {
        this.step.set('good');
        this.returnToShelf();
    }

    // ─── step 2: who ───

    protected setTypedId(event: Event): void {
        this.typedId.set((event.target as HTMLInputElement).value);
    }

    /** Enter in the Player ID field chooses it, when it names someone. */
    protected onTypedKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.chooseTyped();
    }

    protected chooseFriend(friend: Friend): void {
        this.chooseRecipient({ userId: friend.userId, teamName: friend.teamName || null });
    }

    protected chooseTyped(): void {
        const recipient = this.typedRecipient();
        if (recipient) this.chooseRecipient(recipient);
    }

    private chooseRecipient(recipient: ParcelRecipient): void {
        this.state.recipient.set(recipient);
        this.step.set('review');
        this.focusSoon('.review button.send:not([disabled])');
    }

    protected backToWho(): void {
        this.step.set('who');
        void this.friendsService.refresh();
        this.returnToShelf();
    }

    // ─── step 3: send ───

    protected async send(): Promise<void> {
        const good = this.chosenGood();
        const recipient = this.state.recipient();
        const draft = this.draft();
        if (this.acting || this.frozen() || !good || !recipient || !draft) return;
        this.acting = true;
        const hadFocus = this.holdsFocus();
        let sentId: number | null = null;
        try {
            const confirmed = await this.dialogService.confirm({
                title: this.t('story.market.parcels.confirm.title'),
                body: this.t('story.market.parcels.confirm.gift', {
                    good: draft.good,
                    who: draft.who,
                    expires: this.expiryLabel(),
                }),
                confirmLabel: this.t('story.market.parcels.send'),
                cancelLabel: this.t('story.market.action.dismiss'),
                defaultTo: 'cancel',
            });
            if (!confirmed) return;
            // A one-sided parcel: the ask is empty, so this is a gift. The
            // contract carries both sides; this client offers the one.
            const { pick, qty } = good;
            const sent = await this.market.compose({
                toUserId: recipient.userId,
                offer:
                    pick.kind === 'item'
                        ? { items: [{ itemId: pick.itemId, qty }], pokemonIds: [], poke: 0 }
                        : { items: [], pokemonIds: [pick.pokemonId], poke: 0 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
            if (!sent) {
                this.refusedFor.set(draft.signature);
                this.store.notice.set(this.store.failLine('story.market.parcels.fail'));
                await this.store.afterWrite();
                return;
            }
            sentId = sent.id;
            this.refusedFor.set(null);
            this.store.notice.set(this.t('story.market.parcels.ok'));
            // The parcel is on the Sent shelf now: show it there, and start
            // the next one afresh.
            this.state.chosen.set(null);
            this.state.picked.set(null);
            this.state.recipient.set(null);
            this.typedId.set('');
            this.step.set('good');
            this.mode.set('sent');
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            if (sentId !== null && !this.destroyRef.destroyed) {
                const index = Math.max(0, this.state.outbox().findIndex(row => row.id === sentId));
                this.state.sentCursor.set(index);
                if (hadFocus) this.returnToShelf();
            }
        }
    }

    // ─── inbox and Sent: the answers ───

    protected async acceptParcel(view: ParcelView): Promise<void> {
        const { parcel } = view;
        if (this.frozen()) return;
        const who = this.whoName(view.counterparty);
        // What lands in the vault, after the Post's fee on its Poké.
        const offer = this.sideText(offerAsDelivered(parcel.offer));
        const terms = this.isEmpty(parcel.ask)
            ? this.t('story.market.parcels.accepting.gift', { who, offer })
            : this.t('story.market.parcels.accepting.body', { who, offer, ask: this.sideText(parcel.ask) });
        const body = [terms, parcelFeeLine(this.store.labels, parcel.offer, false)].filter(Boolean).join(' ');
        await this.answer(
            {
                title: this.t('story.market.parcels.accepting.title'),
                body,
                confirmLabel: this.t('story.market.parcels.accept'),
            },
            () => this.market.acceptParcel(parcel.id),
            'story.market.parcels.accepted',
        );
    }

    protected async declineParcel(view: ParcelView): Promise<void> {
        const { parcel } = view;
        await this.answer(
            {
                title: this.t('story.market.parcels.declining.title'),
                body: this.t('story.market.parcels.declining.body', {
                    who: this.whoName(view.counterparty),
                    offer: this.sideText(parcel.offer),
                    ask: this.sideText(parcel.ask),
                }),
                confirmLabel: this.t('story.market.parcels.decline'),
            },
            () => this.market.declineParcel(parcel.id),
            'story.market.parcels.declined',
        );
    }

    protected async takeBack(view: ParcelView): Promise<void> {
        const { parcel } = view;
        await this.answer(
            {
                title: this.t('story.market.parcels.takingBack.title'),
                body: this.t('story.market.parcels.takingBack.body', {
                    who: this.whoName(view.counterparty),
                    offer: this.sideText(parcel.offer),
                    ask: this.sideText(parcel.ask),
                }),
                confirmLabel: this.t('story.market.parcels.cancel'),
            },
            () => this.market.cancelParcel(parcel.id),
            'story.market.parcels.cancelled',
        );
    }

    /** Ask first, then answer the parcel, say how it went, and refresh. */
    private async answer(
        ask: { title: string; body: string; confirmLabel: string },
        write: () => Promise<Parcel | null>,
        okKey: string,
    ): Promise<void> {
        if (this.acting) return;
        this.acting = true;
        const hadFocus = this.holdsFocus();
        try {
            const confirmed = await this.dialogService.confirm({
                ...ask,
                cancelLabel: this.t('story.market.action.dismiss'),
                defaultTo: 'cancel',
            });
            if (!confirmed) return;
            const done = await write();
            this.store.notice.set(done ? this.t(okKey) : this.store.failLine('story.market.parcels.fail'));
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            if (hadFocus && !this.destroyRef.destroyed) this.returnToShelf();
        }
    }
}
