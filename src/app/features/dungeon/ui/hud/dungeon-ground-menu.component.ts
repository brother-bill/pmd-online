import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
import { entityName } from '../../lib/turn-system/log-ref';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    LibGamepadService,
    LibGamepadButton,
    LibKeyActivation,
    isActivationKey,
} from '@singularity/ngx-ui';
import type { LibGameMenuOption, LibGameMenuSelectEvent } from '@singularity/ngx-ui';
import {
    ALLY_TACTICS,
    allyMoveSwitchKey,
    allyTacticHintKey,
    allyTacticLabelKey,
    canSendHome,
    DungeonTurnStore,
    fieldsRosterTeam,
    heldTakeRefusal,
    heldTakeRefusalLogLine,
    leaderSwitchRefusal,
    leaderSwitchRefusalKey,
    logLine,
    SEND_HOME_REFUSAL_KEYS,
    takesMoveSwitches,
    translateLine,
} from '../../lib/turn-system';
import type {
    AllyTactic,
    HeldTakeRefusal,
    InventoryItem,
    LogLine,
} from '../../lib/turn-system';
import {
    bagFace,
    downedTargetRows,
    itemNeedsPartyTarget,
    itemRestoresOneMove,
    itemRevivesTeammate,
    moveRestoreRows,
    partyTargetRows,
} from '../../../../shared/lib/items/item-target';
import { bagItemActions, defaultBagAction, type ItemAction } from '../../lib/bag-actions/bag-actions';
import type {
    MoveRestoreRow,
    PartyTargetMember,
    PartyTargetRow,
} from '../../../../shared/lib/items/item-target';
import { isPrimalForme, megaOffer, plainMoves, type MoveUser } from '../../../../shared/lib/pokemon-data';
import { canLearnMove, chainBlockAt, joinMoves, joinRefusal, linkBoxRequiredAt } from '../../lib/progression';
import { dropFloorGains } from '../../lib/floor-gains';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HudArrangeService } from '../../services/hud-arrange/hud-arrange.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { DungeonFishingSpotService } from '../../services/dungeon-fishing-spot.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { PokePurseComponent } from '../../../../shared/components/poke-purse/poke-purse.component';
import { HANDBOOK } from '../../../../core/services/handbook/handbook';
import { SETTINGS_DIALOG } from '../../../../core/dialogs/settings.dialog';
import { openIssueReport } from '../../../../core/dialogs/issue-report.dialog';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { dungeonName } from '../../../../shared/config/dungeon-registry';
import { sharedSeedFor } from '../../lib/share-seed';
import { seededOmenRunInfo } from '../../lib/seeded-omen';
import type { SharedSeed } from '../../lib/share-seed';
import { openShareSeed } from '../dialog/share-seed-dialog/share-seed-dialog.component';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { openStatusPanel } from '../dialog/status-panel-dialog/status-panel-dialog.component';
import { floorBagItems } from '../../lib/status/floor-bag-items';
import { openPartyStatus } from '../../../multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component';
import { FLOOR_CHAT } from '../../../multiplayer/services/floor-chat';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { PEER_MEMBER_PREFIX, peerMemberId } from './party-member-id';
import {
    LINK_BOX_ITEM_ID,
    describeItem,
    getItemDef,
    isExclusiveItem,
    isThrowOnlyItem,
} from '../../../../shared/config/item-registry';
import {
    EXCLUSIVE_BAG_KEYS,
    exclusiveHelpsLine,
    teamHelpedBy,
} from '../../../../shared/lib/items/exclusive-team-helps';
import { itemNameLine, itemNameText } from '../../../../shared/lib/items/item-name';
import { bagLimitNote } from '../../../../shared/lib/items/bag-limit-note';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import { moveRankAria, moveRankProgressFor } from '../../../../shared/lib/pokemon-data';
import type { MoveRankProgress } from '../../../../shared/lib/pokemon-data';
import { MoveRankMeterComponent } from '../../../../shared/components/move-rank/move-rank-meter.component';
import { MoveColumnsDirective } from '../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../shared/components/move-row/move-row.component';
import { moveRowAriaLabel, moveRowFacts } from '../../../../shared/components/move-row/move-row-label';
import type {
    MoveRowChain,
    MoveRowFacts,
    MoveRowLabelParts,
    MoveRowPp,
} from '../../../../shared/components/move-row/move-row-label';
import { BagRowComponent } from '../../../../shared/components/bag-row/bag-row.component';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { ItemBoxComponent } from '../../../../shared/components/bag-row/item-box.component';
import { MOVE_BOX_LINES, MoveBoxComponent } from '../../../../shared/components/move-box/move-box.component';
import { BAG_ROW_KEYS, bagRowAriaLabel, bagTmFacts, tmLearnersSentence } from '../../../../shared/components/bag-row/bag-row-label';
import type { TmLearnerNames } from '../../../../shared/components/bag-row/bag-row-label';
import { BAG_ROW_ART_PX, MOVE_BOX_SIZE } from '../../../../shared/config/list-rows.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import {
    BAG_ACTIONS,
    DIALOG_PAGE_ACTIONS,
    DUNGEON_MENU_ACTIONS,
    INPUT_ACTIONS,
    floorFreeButtons,
} from '../../../../shared/config/input-bindings.config';
import { RestingPointer } from '../../../../shared/lib/input/resting-pointer';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { virtualStickDeflected } from '../../../../shared/lib/input/virtual-pad';
import { BagSortButtonComponent } from '../../../../shared/components/bag-sort-button/bag-sort-button.component';
import { heldBagRows } from './bag-held-rows';
import type { BagListRow } from './bag-held-rows';
import { HudAnnouncerService } from './hud-announcer.service';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { FriendlyFireGuardService } from '../../services/friendly-fire-guard.service';
import { MOVE_LOCK_REASON_KEYS, MOVE_LOCK_WORD_KEYS } from './move-cast';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { liveMoveUser } from '../../lib/turn-system/strike-inputs';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { MoveReorderListComponent } from '../move-reorder/move-reorder-list.component';
import { QUICK_SLOT_COUNT } from '../../../../shared/lib/quick-slots/quick-slots';
import {
    defaultPpOfferIndex,
    emptiestMemberIndex,
    emptiestMoveIndex,
    offerRestoresAll,
    ppRestoreOffers,
} from '../../lib/pp-restore/pp-restore';
import type { PpRestoreOffer } from '../../lib/pp-restore/pp-restore';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import type { MoveReorderRow, MoveReorderStep } from '../move-reorder/move-reorder-list.component';

type MenuState =
    | 'closed'
    | 'main'
    | 'moves'
    | 'items'
    | 'throw'
    | 'item-action'
    /**
     * Which quick slot the item goes in (#6105, doc 69 D13): "Slot 1: Oran
     * Berry" … "Slot 8: empty", and "Remove from slot n" when it already
     * has one. Opened by the item action list's "Quick slot…".
     */
    | 'quick-slot'
    | 'give-target'
    /**
     * An item a team member holds, picked from the Items page's first rows
     * (owner 2026-12-24): Take, the same row the member's own page has.
     */
    | 'held-item'
    /**
     * Who the item is used ON (owner, 2026-09-21). ONE picker, two lists,
     * because there are exactly two answers to "who?" and no item asks both:
     *
     * - our own living party members, one row each, carrying the fact this
     *   item makes relevant — for items that HAVE a per-Pokémon target, and
     *   only when there is more than one member to choose between;
     * - the teammates the host has DOWN on this floor, for a reviving item
     *   (doc 10 §5) — that row spends the seed on somebody else's client.
     *
     * See `useSelectedItem` for which list opens, and `useTargets` for how
     * one row type serves both.
     */
    | 'use-target'
    /**
     * WHICH MOVE an Elixir tops up (owner, 2026-09-22). The second half of
     * "use this on…": a single-move PP item used to pick the first depleted
     * slot on its own, which spent a 10-PP drink on whatever happened to be
     * first rather than on the move the player is about to need. Opens after
     * the target picker when there is one, and straight from Use when there
     * is not (a solo run). A Max Elixir never opens it — it reaches every
     * slot, so there is nothing to choose.
     */
    | 'restore-move'
    /**
     * "Restore ‹move›'s PP" (#6373 part 1, owner 2026-12-12): the same
     * question asked from the MOVE's side. One row per PP item in the bag
     * (`ppRestoreOffers`: single-move items cheapest first, Max Elixir last),
     * opened by choosing a dry move on the Moves page, or from the HUD
     * through `offerMoveRestore`. A row spends its item on that move only
     * when it is pressed.
     */
    | 'restore-pp'
    /** Party roster: the leader (what they hold), then one row per ally (its standing order). */
    | 'party'
    /** One member: Tactics / Moves / Switch to them (doc 30 §1.5) / Take the held item (#3111); the leader gets Take alone. */
    | 'party-member'
    /** The seven orders, as a single-select listbox. */
    | 'tactics'
    /**
     * One row per move the ally knows, each switched on or off for its AI
     * (`ally-move-switch.ts`, owner 2026-12-03). Choosing a row flips it.
     */
    | 'ally-moves'
    /**
     * One row per MOVE (doc 30 §1.6, reworked 2026-12-10): a move linked to
     * the one under it breaks that link; any other move opens
     * `link-partner` to pick what it links with.
     */
    | 'link-moves'
    /**
     * Link a picked move with ANY other move: the picked one fires first,
     * and a partner that is not its neighbor moves under it (`joinMoves`).
     */
    | 'link-partner'
    /**
     * The leader's moves with up / down controls (owner, 2026-12-04): pick a
     * move up, move it, put it down (`MoveReorderListComponent`). A chain
     * moves as one block, and it is free: no turn, no item.
     */
    | 'reorder-moves';

/**
 * Gamepad actions for the ground menu, registered on LibGamepadService.
 * Names are dungeon-specific so they never collide with the
 * `libGameMenu*` actions the main-menu overlay registers. Keyboard stays
 * on the document keydown host listener (Escape/arrows/Enter/Backspace), so these map
 * gamepad buttons only.
 */
const PAD_ACTIONS = {
    TOGGLE: 'dungeonGroundMenuToggle',
    UP: 'dungeonGroundMenuUp',
    DOWN: 'dungeonGroundMenuDown',
    /**
     * Turn the bag's page — and nothing else, on any page of this menu.
     * Right used to be a second A and Left a second B (the "console idiom"),
     * which is how a d-pad Right meant to page the bag used the item instead
     * (owner playtest 2026-10-07). See `turnPage`.
     */
    LEFT: 'dungeonGroundMenuLeft',
    RIGHT: 'dungeonGroundMenuRight',
    CONFIRM: 'dungeonGroundMenuConfirm',
    BACK: 'dungeonGroundMenuBack',
    /** The Items page's Sort (`bag.sort`, doc 85 §9 Q1): the bound buttons, Y by default. */
    SORT: 'dungeonGroundMenuSort',
    /** The bag key (`dhud.bag`, #6105): the bound buttons, none by default. */
    BAG: 'dungeonGroundMenuBag',
} as const;

/** A row of the party-member submenu (`memberActions`). */
type MemberAction = 'status' | 'tactics' | 'moves' | 'switch' | 'take' | 'home';

/** What `memberActions` says about one of them. */
interface MemberActionRow {
    readonly id: MemberAction;
    readonly label: string;
    readonly refused: boolean;
    readonly aria: string | null;
}

/** One step of the cursor, from whichever of the four inputs sent it. */
type MenuDirection = 'up' | 'down' | 'left' | 'right';

/**
 * One row of a list page (every page but the bag's): what it reads beside
 * its label, and what choosing it does. Click, Enter/Space and the pad's A
 * all run `run`, so a row cannot be reachable by one input and dead to
 * another. A refused row runs it too: each action answers its own refusal.
 */
interface GroundRow {
    readonly run: () => void;
    /** The right-hand column: a count, a cooldown, what a member holds. */
    readonly fact?: string;
    /** A glyph before the label: the chain bracket, or the standing order. */
    readonly mark?: string;
    /** A room-wide move: listed, or armed (someone is in the blast now). */
    readonly allyWarn?: 'listed' | 'armed';
    /**
     * A move's rank chip and exp bar (doc 87 §7, `MoveRankMeterComponent`),
     * before the fact. Its words are in the row's `ariaLabel` too.
     */
    readonly rank?: MoveRankProgress;
    /**
     * A move: the row is drawn as `app-move-row` (doc 85 §3), with `mark`
     * (the chain bracket) outside it and the "Hits allies" tag and `rank`
     * inside it, and no `fact`.
     */
    readonly move?: GroundMoveRow;
}

/** What a move page's row hands `app-move-row`. */
interface GroundMoveRow extends MoveRowFacts {
    readonly name: string;
    readonly pp: MoveRowPp | null;
    /** The state word, translated, or ''. */
    readonly state: string;
    readonly stateAlert: boolean;
}

type GroundOption = LibGameMenuOption<GroundRow>;

/** Each menu's item box id, so two menus on one page never share one. */
let nextItemBoxId = 0;
/** Each menu's move box id, likewise. */
let nextMoveBoxId = 0;

/** What the move box shows (doc 85 §3): the move under the cursor and what only its page knows. */
interface GroundMoveBox {
    readonly name: string;
    readonly pp: MoveRowPp | null;
    /** Whose move it is, on this floor: both can change the type. */
    readonly user: MoveUser | undefined;
    /** The team's rank points, or undefined where the page shows no rank. */
    readonly rankPoints: number | undefined;
    /** The page's own line, translated, or ''. */
    readonly hint: string;
}


/** The item submenu's verbs, by the action each row runs. */
const ITEM_ACTION_KEYS: Readonly<Record<ItemAction, string>> = {
    Use: 'dungeon.hud.menu.use',
    Give: 'dungeon.hud.menu.give',
    Throw: 'dungeon.hud.menu.throw',
    Place: 'dungeon.hud.menu.place',
    Sell: 'dungeon.hud.menu.sell',
    Quick: 'dungeon.hud.menu.quick',
    Wiki: 'story.wiki.readMore.button',
};

/** A dry move: no PP, and nothing else (a seal, a status) refusing it. */
function isDryMove(slot: MoveSlotSnapshot): boolean {
    return slot.currentPp <= 0 && !slot.sealed && !slot.lockedBy;
}

/** A list page's row, in one call. */
function groundRow(
    label: string,
    run: () => void,
    extra: Omit<GroundOption, 'label' | 'value'> & Omit<GroundRow, 'run'> = {},
): GroundOption {
    const { disabled, refused, ariaLabel, description, ...row } = extra;
    return { label, disabled, refused, ariaLabel, description, value: { run, ...row } };
}

/** The Items and Throw pages, and what opens from an item on them. */
const BAG_PAGES: ReadonlySet<MenuState> = new Set<MenuState>([
    'items', 'throw', 'item-action', 'held-item', 'quick-slot', 'give-target', 'use-target',
]);

@Component({
    selector: 'app-dungeon-ground-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onGlobalKeydown($event)',
        '(document:keyup)': 'onGlobalKeyup($event)',
    },
    imports: [
        LibGameButtonDirective,
        LibGameMenuComponent,
        LibGameMenuRowDirective,
        PmdCursorListDirective,
        PmdCursorRailComponent,
        PmdCursorRowDirective,
        MoveReorderListComponent,
        PokePurseComponent,
        BagSortButtonComponent,
        MoveRankMeterComponent,
        MoveColumnsDirective,
        MoveRowComponent,
        BagRowComponent,
        ItemBoxComponent,
        MoveBoxComponent,
        PmdBandSheetDirective,
    ],
    template: `
        @if (menuState() !== 'closed') {
        <!-- A pointer convenience: Escape / B close the menu. -->
        <div class="ground-menu-backdrop" aria-hidden="true" (click)="dismissMenu()"></div>
        <!-- In place over the canvas, or on a phone held upright a sheet in
             the free screen under the picture (PmdBandSheetDirective), as
             the town menu is. In place the bag showed one item a page (owner
             2026-12-22), and the actions page was taller than the picture
             and lost its first and last rows (2026-12-25). -->
        <ng-template [appPmdBandSheet]="sheet()">
        <div class="ground-menu lib-game-focus-strong" data-hud-obstacle [class.sheet]="sheet()" [class.bag-sheet]="bagSheet()" [class.hinted]="menuState() === 'ally-moves'">
            @if (sheet()) {
            <!-- The deck's B is under the sheet, so it carries its own way
                 out: Back, or Close on the actions page. -->
            <button type="button" libGameBtn variant="secondary" class="sheet-dismiss" (click)="goBack()">
                {{ t(menuState() === 'main' ? 'story.hub_menu.close' : 'story.hub_menu.back') }}
            </button>
            }
            @if (menuState() === 'items' || menuState() === 'throw') {
            <div class="menu-title counted">
                {{ bagTitle() }}
                <span class="title-tools">
                    <!-- Slots, not rows: one per stack, which is what bagCap limits -->
                    <span class="capacity">
                        <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                        <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                    </span>
                    <!-- Sort (doc 85 §9 Q1): the bound key or Y from the list,
                         this for a pointer. Items only: Throw is a picker. -->
                    @if (menuState() === 'items') {
                    <app-bag-sort-button (sort)="sortBag()" />
                    }
                </span>
            </div>
            <div class="pane">
                <ul
                    class="menu-scroll"
                    [appPmdCursorList]="bagRows()"
                    pageSize="auto"
                    arrowsOut="pass"
                    [pageKeepsRow]="true"
                    #itemList="appPmdCursorList"
                    [ariaLabel]="bagTitle()">
                    @for (slot of itemList.window(); track slot.index) {
                    @let item = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <!-- The bag's own cursor list (it pages), so its rows
                             are game buttons the list hands DOM focus to: the
                             cursor row wears the global ring. -->
                        <button
                            type="button"
                            libGameBtn
                            variant="ghost"
                            class="menu-item item-entry"
                            [class.selected]="slot.active"
                            [class.stuck]="item.sticky"
                            [attr.aria-disabled]="item.sticky ? 'true' : null"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="bagRowLabel(item)"
                            [attr.aria-describedby]="slot.active ? itemBoxId : null"
                            (pointerenter)="hoverItem($event, itemList, slot.index)"
                            (click)="menuState() === 'items' ? selectRow(slot.index) : throwSlot(slot.index)">
                            <!-- The bag row (doc 85 §4): the sprite, the name,
                                 a TM's type badge, the Sticky marker (a lock
                                 AND its word, never colour alone, WCAG 1.4.1),
                                 an exclusive item's works-from-the-bag marker
                                 (doc 88 §6), the quick slot chip and the
                                 count, every word in the row's aria-label
                                 too. Never Usable here: town only.
                                 An item a team member holds says who, with
                                 their face, where the count would be.
                                 The sprite in a fixed 16px box, under the
                                 text's line, so the rows keep nine a page. -->
                            <app-bag-row
                                [itemId]="item.itemKey"
                                [name]="getItemName(item.itemKey)"
                                [count]="item.count"
                                [sticky]="!!item.sticky"
                                [holder]="item.heldBy ?? null"
                                [inBag]="!item.heldBy"
                                [artPx]="bagArtPx">
                                <!-- In a quick slot (owner playtest 2026-12-10):
                                     the slot's number in words on a chip, never
                                     color alone, and in the row's name too. The
                                     same list is where an empty slot's item is
                                     chosen, so the mark shows there as well. -->
                                @if (item.heldBy ? null : quickSlotOf(item.itemKey); as slot) {
                                <span class="quick-mark" aria-hidden="true">{{ t('dungeon.hud.menu.quick_mark', { slot }) }}</span>
                                }
                            </app-bag-row>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="itemList" />
            </div>
            } @else if (menuState() === 'reorder-moves') {
            <div class="menu-title">{{ listTitle() }}</div>
            <!-- Reorder (owner 2026-12-04): its own list, not the listbox,
                 because each row carries up / down arrow buttons a listbox
                 option may not hold. The pad reaches it through padStep /
                 confirmSelection / goBack; keys pressed inside it are its own. -->
            <app-move-reorder-list
                #reorderList
                class="reorder-rows"
                [rows]="reorderRows()"
                [links]="reorderLinks()"
                [label]="listTitle()"
                [autoFocus]="ownsInput()"
                (moved)="onReorderStep($event)"
                (done)="goBack()" />
            } @else {
            @if (menuState() === 'main') {
            <!-- The Poké a collapse would take, in the title strip, so it is
                 in sight before the next stairs, a shop or a secret room
                 (Discord feedback, owner 2026-12-04), and the bank's, which
                 is safe. -->
            <div class="menu-title counted">
                {{ listTitle() }}
                <app-poke-purse class="capacity" [carried]="carriedPoke()" [banked]="bankedPoke()" />
            </div>
            } @else {
            <div class="menu-title">{{ listTitle() }}</div>
            }
            <!-- Every other page is ONE lib-game-menu (@angular/aria Listbox):
                 the cursor row holds DOM focus, so it wears the global ring;
                 arrows, Home/End and typeahead are the listbox's, Enter/Space
                 the focused row's own click. The pad stays this component's
                 (gamepadEnabled off): its d-pad Left/Right turn the bag's page
                 and nothing else, so the menu's cross-axis aliases are off
                 too. A refused row (aria-disabled, never disabled) is still
                 focusable, read out, and answers its press with the reason
                 (doc 29 §3.2). The Tactics page is the radio-style list: the
                 standing order is the chosen row, and a keyboard or pad step
                 chooses (doc 30 §1.5). -->
            <lib-game-menu
                #rowList
                class="ground-rows"
                [options]="rows()"
                [appMoveColumns]="moveColumns()"
                #columns="appMoveColumns"
                [ariaLabel]="listLabel()"
                [activeDescribedBy]="boxItemKey() ? itemBoxId : boxMove() ? moveBoxId : null"
                [activeIndex]="selectedIndex()"
                (activeIndexChange)="onCursor($event)"
                [chosenIndex]="chosenTactic()"
                (chosenIndexChange)="onTacticChosen($event)"
                [followCursor]="menuState() === 'tactics'"
                [autoFocus]="ownsInput()"
                [crossAxisNav]="false"
                [gamepadEnabled]="false"
                [soundsEnabled]="false"
                (selected)="onRowSelected($event)">
                <!-- The mark is the chain bracket, EoS-style (a glyph on every
                     slot a link passes through), or the standing order's.
                     Marker AND words (the row's aria-label, or aria-selected),
                     never colour alone (WCAG 1.4.1). Written tight, so the
                     row reads "name" and not " name ". -->
                <ng-template [libGameMenuRow]="rows()" let-row>
                    <!-- A move (doc 85 §3): the bracket stays outside the
                         row, the Hits allies tag and the rank go inside it
                         as its trailing marks. The row's aria-label says
                         all of it in words (moveRowAriaLabel). -->
                    @if (row.value?.move; as move) {
                    <span class="move-entry">@if (chained()) {<span
                        class="link-col">@if (row.value?.mark; as mark) {<span class="link-mark" aria-hidden="true">{{ mark }}</span>}</span>}<app-move-row
                        [name]="move.name"
                        [type]="move.type"
                        [category]="move.category"
                        [power]="move.power"
                        [pp]="move.pp"
                        [state]="move.state"
                        [stateAlert]="move.stateAlert">
                        <span class="ally-col pmd-col">@if (row.value?.allyWarn; as warn) {<span class="ally-warn" [class.armed]="warn === 'armed'">{{ t('dungeon.hud.move.hits_allies') }}</span>}</span>
                        @if (columns.ranked()) {
                        <app-move-rank-meter [progress]="row.value?.rank ?? null" />
                        }
                    </app-move-row></span>
                    } @else {
                    <span class="item-name">@if (row.value?.mark; as mark) {<span
                        class="link-mark" aria-hidden="true">{{ mark }}</span>}{{ row.label }}</span>
                    @if (row.value?.fact; as fact) {
                    <span class="item-count">{{ fact }}</span>
                    }
                    }
                </ng-template>
            </lib-game-menu>
            }
            @if (menuState() !== 'main') {
            <!-- Nested, so the box reads the bag list's cursor only once the
                 list above has its inputs. -->
            @if (boxItemKey(); as key) {
            <!-- The item box (doc 85 §4) in the info line's place on the bag
                 pages and the item's own submenus: fixed height, following
                 the cursor as the info line does, and the cursor row's
                 description on all of them (aria-describedby). -->
            <app-item-box
                class="menu-info item-box"
                [attr.id]="itemBoxId"
                [itemId]="key"
                [name]="getItemName(key)"
                [description]="describeItem(key)"
                [inBag]="true"
                [helps]="boxHelps()"
                [learners]="boxLearners()"
                [notice]="boxNotice()" />
            } @else if (boxMove(); as box) {
            <!-- The move box (doc 85 §3) in the info line's place on every
                 move page (the leader's Moves, a partner's Moves, the
                 restore picker): fixed height, following the cursor as the
                 info line does, and the cursor row's description
                 (aria-describedby, activeDescribedBy above). -->
            <app-move-box
                class="menu-info move-box"
                [attr.id]="moveBoxId"
                [move]="box.name"
                [pp]="box.pp"
                [user]="box.user"
                [rankPoints]="box.rankPoints"
                [hint]="box.hint" />
            } @else {
            <!-- Fixed-height slot: hover swaps the text without resizing the
                 menu (a growing info line shifted rows under the cursor and
                 hover-looped between two entries). On a move page it is the
                 move box's height, so stepping onto Link moves does not
                 resize the menu either. -->
            <div
                class="menu-info"
                [class.move-box]="movePage()"
                [style.--move-box-lines]="movePage() ? moveBoxLines : null">{{ infoText() }}</div>
            }
            } @else if (runInfo()) {
            <!-- The run's own line on the top page (doc 95 §1.4): a Weekly
                 Trial's omen, by name. It never changes with the cursor, so
                 it cannot shift the rows under it. -->
            <div class="menu-info run-info">{{ runInfo() }}</div>
            }
        </div>
        </ng-template>
        }
    `,
    styleUrls: ['../../../../shared/components/overlays/pmd-menu-panel.scss'],
    styles: [
        `
            /* Ground-menu-only additions over the shared pmd-menu-panel rules.
               The panel and its title strip are the shared sheet's: the panel
               surface every menu wears (styles.scss --pmd-panel-*, the dungeon
               HUD's navy and header tone, owner 2026-11-23). The title keeps
               the HUD's single-line box (_dungeon-hud-chrome.scss
               $line-height), so it is the height it was on the HUD chrome. */
            .ground-menu .menu-title {
                line-height: 1.2;
            }

            /* lib-game-menu wears the panel's row look through its tokens
               (it renders its own rows, which this component's styles cannot
               reach): the .menu-item size, no frame of its own, and the
               .menu-item.selected wash for the cursor row, so the panel's
               contrast arithmetic (menu-panel.layout.spec) holds for both.
               Its padding and the blinking arrow's place are the panel's
               shared inset (pmd-menu-panel.scss), so a label starts where
               the title does. The cursor is DOM focus, so the ring is the
               global one (styles.scss). A refused or disabled row keeps the
               old 0.55 dim's color.

               One row height on every page (owner playtest 2026-11-22): the
               line box is the shipped font's own, 0.625 (UI_FONT_LINE_HEIGHT),
               stated rather than left to normal. Under normal a label with a
               glyph Pokemon-MD lacks (Rest's ampersand, a move's mark) was
               sized by the fallback face and stood a third taller than its
               neighbors, and the bag's rows were twice the height of the
               Actions page's. --pmd-ground-row-h is the floor both lists
               share: SC 2.5.8's 24 CSS px, said in design space. */
            .ground-menu {
                --pmd-ground-row-h: calc(24.5px / var(--ui-scale, 1));
                --pmd-ground-row-line: 0.625;
                --lib-game-menu-bg: transparent;
                --lib-game-menu-color: currentColor;
                --lib-game-menu-font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                --lib-game-menu-font-size: calc(14px * var(--ui-font-scale, 1));
                --lib-game-menu-border-width: 0;
                --lib-game-menu-radius: 0;
                --lib-game-menu-item-min-height: var(--pmd-ground-row-h);
                --lib-game-menu-item-line-height: var(--pmd-ground-row-line);
                --lib-game-menu-item-active-bg: rgba(255, 255, 255, 0.15);
                --lib-game-menu-item-disabled-color: rgba(255, 255, 255, 0.55);
                --lib-game-menu-cursor-content: '';
            }

            /* A phone on its side: centered in what START and ! leave, not
               in the screen (the bag's foot ran under START at 640x360). */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-height: 500px) {
                .ground-menu {
                    top: calc(50% - var(--pmd-touch-bar-bottom, 0px) / var(--ui-scale, 1) / 2);
                }
            }

            .ground-rows {
                display: block;
            }

            /* The sheet's rows are a finger's 44 real px, at its 16px type. */
            .ground-menu.sheet {
                --pmd-ground-row-h: 44px;
                /* The title keeps clear of Back / Close and no more, so a
                   long one takes as few lines as it can. */
                --sheet-title-end: calc(40px + 2.6em);
                --lib-game-menu-font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* A page taller than the band goes up over the deck's L / START
               / R row, and no further: the picture stays in sight. The bag's
               pages have a box of their own (pmd-menu-panel.scss). */
            .ground-menu.sheet:not(.bag-sheet) {
                max-height: calc(100% - 100vw / var(--pmd-game-aspect, 1.78));
            }

            /* A page longer still (the largest text size, the eight quick
               slots) scrolls its rows, never the title, the way back or the
               description out of sight. */
            .ground-menu.sheet :is(.ground-rows, .reorder-rows) {
                flex: 0 1 auto;
                min-height: 0;
                overflow-y: auto;
                /* A label that wraps there needs its lines apart: 0.8 for the
                   game font still leaves a one-line row at 44px, and the
                   Japanese face fills its em. */
                --lib-game-menu-item-line-height: 0.8;
            }

            .ground-menu.sheet:lang(ja) .ground-rows {
                --lib-game-menu-item-line-height: 1.1;
            }

            /* The bag's title strip: the slot count and Sort together at the
               right end, the title at the left (the shared .counted flex). */
            .title-tools {
                display: inline-flex;
                align-items: center;
                gap: 8px;
            }

            /* The reorder list in design space: the rows' type size, and its
               arrows' 24 and 44 CSS px floors said over the scale. */
            .reorder-rows {
                --move-reorder-font-size: calc(14px * var(--ui-font-scale, 1));
                --move-reorder-target: var(--pmd-ground-row-h);
                --move-reorder-touch-target: calc(44px / var(--ui-scale, 1));
                padding: 0 8px;
            }

            /* In the sheet: real px, at its rows' type. */
            .ground-menu.sheet .reorder-rows {
                --move-reorder-font-size: calc(16px * var(--ui-font-scale, 1));
                --move-reorder-touch-target: 44px;
                --move-reorder-name-wrap: normal;
                --move-reorder-wrap: wrap;
                --move-reorder-line-height: 0.8;
            }

            /* The bag window owns a definite design-space box so its
               pageSize="auto" list can measure available rows rather than
               measuring its own content. */
            .pane {
                display: flex;
                flex-direction: column;
                height: var(--pmd-bag-pane-h);
            }

            .menu-scroll {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* The bag's rows: the list pages' height (the .ground-menu
               tokens above), so paging into Items does not double every
               row. Each carries its item's sprite in a 16px box (bagArtPx,
               doc 85 §4, owner question Q2), under the text's line box, so
               the rows keep that height: nine a page at 1920x1080. Uniform
               still, which the window's measure needs: the box is on every
               row. */
            .menu-scroll .menu-item {
                box-sizing: border-box;
                min-height: var(--pmd-ground-row-h);
                line-height: var(--pmd-ground-row-line);
                /* A holder's face: the row's own height (its line box and
                   6px over and under it), less a pixel each side. */
                --bag-row-face: calc(var(--pmd-ground-row-line) * 1em + 10px);
            }

            /* Room-wide moves hit teammates too (canon) — flag it in the
               list, and brighten it when someone is in the blast right now. */
            .ally-col {
                font-size: 0.86em;
                white-space: nowrap;
                --pmd-col-widest: var(--move-col-mark, none);
            }

            .ally-warn {
                color: var(--pmd-warn);
            }

            .ally-warn.armed {
                color: var(--dhud-ally-armed);
                font-weight: bold;
            }

            /* The chain bracket down the left of a linked run (doc 30 §1.6).
               Gold like every other "this is arranged, not incidental" mark
               in the HUD, and fixed-width so the move names below it still
               line up with the unlinked ones above. */
            .link-col {
                flex: none;
                width: calc(1em + 2px);
            }

            .link-mark {
                display: inline-block;
                width: 1em;
                margin-right: 2px;
                color: var(--pmd-gold);
            }

            /* A move page's row (doc 85 §3): the bracket, then
               app-move-row across the rest. The row's line box is the
               label's own (0.625 em is under the 24 CSS px floor's
               content box), so the badge and glyph center on it and
               overhang into the row's padding: a move row is the height
               of every other row. Where a state word and "Hits allies"
               leave no room for one line, every row takes two. */
            .move-entry {
                display: flex;
                align-items: center;
                flex: 1 1 auto;
                min-width: 0;
                --move-row-overhang: calc((var(--pmd-ground-row-line) * 1em - 0.8em) / 2);
                --move-row-wrap: wrap;
            }

            /* A move row's PP and state word are 0.86 of its type, which has
               to come out at the sheet's 14px floor (the town menu's rule). */
            .ground-menu.sheet .move-entry {
                font-size: calc(14px / 0.86 * var(--ui-font-scale, 1));
                /* At a large text size the name, the marks and the columns do
                   not fit one line: they take two, and the row grows. */
                --move-row-overhang: 0;
            }

            /* The description keeps its height, so the rows never move under
               a thumb, and scrolls what it has no room for: the move box
               and the item box show their lines whole there
               (pmd-menu-panel.scss). */
            .ground-menu.sheet .menu-info {
                overflow-y: auto;
                overscroll-behavior: contain;
            }

            /* A title too long for its line at a large text size: the purse,
               or the bag's count and Sort, go under it. */
            .ground-menu.sheet .menu-title.counted {
                flex-wrap: wrap;
                row-gap: 4px;
            }

            /* A partner's Moves page: the switch's own line takes two. */
            .ground-menu.sheet.hinted .menu-info.move-box {
                height: calc((var(--move-box-lines, 5) + 1) * 1.35 * 14px * var(--ui-font-scale, 1) + 8px);
            }

            /* Sticky pile (doc 30 §1.4). The dim is the SECOND signal — the
               row already says "Stuck" beside its lock, so a player who can't
               tell these greys apart still knows why Use does nothing. */
            .item-entry.stuck {
                opacity: 0.65;
            }

            /* The quick slot an item is in: a framed chip in the slot
               cell's gold, matching the corner number on the bar's cells */
            .quick-mark {
                padding: 0 4px;
                border: 1px solid var(--pmd-gold);
                border-radius: 4px;
                color: var(--pmd-gold);
                font-size: calc(11px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
        `,
    ],
})
export class DungeonGroundMenuComponent {
    /**
     * One translator for the whole menu. The sticky-item copy
     * (`story.bag.sticky.*`) and the party orders (`story.party.*`) are both
     * keyed because they are UI text a player reads in three languages. The
     * combat-log lines around them are keyed on their own (`addMessage` takes
     * a `dungeon.log.*` key, resolved by the HUD at render), so nothing here
     * translates a log line.
     */
    protected readonly t = injectText({ live: true });
    protected readonly tutorialSkip = inject(TutorialSkipState);
    protected skipTutorial(): void { this.closeMenu(); void this.tutorialSkip.request(); }

    protected readonly store = inject(DungeonTurnStore);
    private readonly phoneLayout = inject(PhoneLayoutService);
    private readonly hudArrange = inject(HudArrangeService);
    private readonly actionService = inject(DungeonActionService);
    private readonly fishingSpot = inject(DungeonFishingSpotService);
    private readonly crashReports = inject(CrashReportService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly dialogService = inject(DialogService);
    private readonly handbook = inject(HANDBOOK);
    /** Whether this build has api-time; offline, Report a bug is not listed. */
    private readonly online = inject(ONLINE_FEATURES);
    private readonly friendlyFire = inject(FriendlyFireGuardService);
    /**
     * Enter/Space on a page whose cursor this menu keeps (not the list
     * pages' listbox, whose rows are buttons): the button rule, Enter on
     * keydown and Space on keyup, neither on auto-repeat.
     */
    private readonly activation = new LibKeyActivation();
    private readonly runService = inject(DungeonRunService);
    /** The build a shared seed was played on (Share seed). */
    private readonly buildVersion = inject(BuildVersionService);
    /** Who is online, for the Party page. */
    private readonly session = inject(PARTY_ROSTER);
    private readonly floorChat = inject(FLOOR_CHAT);
    /**
     * Whether this opening of the menu lists the Chat row. Read once, as the
     * menu opens: the offer ends with the first key pressed on the same
     * device, and a row must not vanish from under the cursor walking to it.
     */
    private readonly chatRow = signal(false);
    private readonly doc = inject(DOCUMENT);
    private readonly restingPointer = new RestingPointer(this.doc);

    protected readonly tactics = ALLY_TACTICS;
    protected readonly labelKey = allyTacticLabelKey;

    /**
     * Rest needs a real run to park — free-roam debug has nothing to save.
     * On a tutorial floor Skip tutorial is the way out instead (owner,
     * 2026-12-03: two exits side by side read as a choice nobody needs), so
     * Rest goes while the skip is on offer: the same `TutorialSkipState` the
     * Skip row and the HUD toolbar's button read (R70), `visible` so it does
     * not flicker back while a requested skip is working.
     */
    protected readonly canRest = computed(() => this.runService.isActive() && !this.tutorialSkip.visible());
    /**
     * The forme the leader can change into now (it holds a stone, knows
     * Dragon Ascent, or holds its Primal orb, doc 109; a Zygarde with its
     * Zygardite only once it is Complete, doc 114), or null: none, or it is in
     * one already.
     */
    private readonly megaOffer = computed(() => {
        const p = this.store.playerEntity();
        return (p && megaOffer(p)) || null;
    });
    protected readonly canMega = computed(() => this.megaOffer() !== null);
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);
    private readonly pageInput = inject(DialogPageInputService);
    private readonly bindings = inject(InputBindingsService);
    private readonly announcer = inject(HudAnnouncerService);
    /** The left stick's last direction, for one step per deflection. */
    private stickDirection: MenuDirection | null = null;

    /**
     * The debug-tools gate reserves ESC for the dungeon-generator dialog
     * (scene hotkey). Asked at press time, as the scene's handler asks it, so
     * the two never both act on one ESC or both decline it.
     */
    private readonly debugTools = inject(DEV_TOOLS);

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);
    /**
     * A phone held upright: every page is a sheet under the picture. The
     * screen's own shape and pointer decide it (`TOUCH_PORTRAIT_QUERY`),
     * never the input used last, so a key press does not move the menu.
     */
    protected readonly sheet = inject(TouchDeviceService).isPortraitTouch;
    /** The bag's pages, the item's own submenus with them: the sheet whose list fills a box of its own. */
    protected readonly bagSheet = computed(() => this.sheet() && BAG_PAGES.has(this.menuState()));
    /** The bag item whose Use/Give/Throw submenu is open. */
    protected readonly pendingItemKey = signal('');
    /**
     * The bag stack that submenu was opened on, by index: the stack the
     * action spends from (player report 2026-12-17, `spendStacks`). Every
     * item action this menu submits carries it as `bagIndex` when the item
     * has another stack to tell it from (`pickedStack`).
     */
    private pendingBagIndex: number | undefined;
    protected readonly itemActions = computed(() =>
        bagItemActions(getItemDef(this.pendingItemKey()), this.canSell()),
    );

    private readonly quickSlots = inject(QuickSlotsService);

    /**
     * The quick slot (0-based) the Items page is choosing an item for, or
     * null: the page opened by pressing an EMPTY quick slot
     * (`chooseForQuickSlot`, #6105), where picking a stack puts it in that
     * slot instead of opening its action list.
     */
    protected readonly choosingSlot = signal<number | null>(null);

    /** The Items / Throw page's title and the list's name: "Choose for quick slot 3" in that mode. */
    protected readonly bagTitle = computed(() => {
        if (this.menuState() === 'throw') return this.t('dungeon.hud.menu.throw');
        const slot = this.choosingSlot();
        return slot === null ? this.t('dungeon.hud.menu.items') : this.t('dungeon.hud.menu.quick_choose', { slot: slot + 1 });
    });

    /**
     * The quick-slot picker's rows (#6105): one per slot, saying what it
     * holds ("Slot 1: Oran Berry", "Slot 8: empty"), the slot holding this
     * item marked, then "Remove from slot n" when it holds one. Choosing a
     * slot puts the item there, moving it from any other.
     */
    private readonly quickSlotRows = computed((): GroundOption[] => {
        const itemKey = this.pendingItemKey();
        const slots = this.quickSlots.slots();
        const rows = slots.map((held, slot) =>
            groundRow(
                held === null
                    ? this.t('dungeon.hud.menu.quick_row_empty', { slot: slot + 1 })
                    : this.t('dungeon.hud.menu.quick_row', { slot: slot + 1, item: this.getItemName(held) }),
                () => this.putInQuickSlot(slot),
                { mark: held === itemKey ? '▶' : undefined },
            ),
        );
        const at = slots.indexOf(itemKey);
        if (at >= 0) {
            rows.push(groundRow(this.t('dungeon.hud.menu.quick_remove', { slot: at + 1 }), () => this.removeFromQuickSlot(at)));
        }
        return rows;
    });
    /**
     * Where we came from, per submenu level: backing out returns the
     * cursor to the entry you were on, not to the top of the parent menu
     * (resetting to 0 made every B press lose your place).
     */
    private readonly returnStack: { state: MenuState; index: number }[] = [];

    private readonly save = inject(SaveService);
    /** The home wallet and the Persian Bank, read when the menu opens. */
    private readonly walletPoke = signal(0);
    protected readonly bankedPoke = signal(0);
    /**
     * Everything a collapse takes (doc 03 §4, `applyCollapsePenalty` and the
     * run settlement): the wallet, which `BALANCE.collapseMoneyLossPct`
     * empties, and the Poké picked up on this run, live so a pile moves it.
     */
    protected readonly carriedPoke = computed(() => this.walletPoke() + this.store.runMoney());

    /** The Items/Throw titles' counter params — live, so a pickup moves it. */
    protected readonly bagCapacity = computed(() => ({
        used: this.store.inventorySlots(),
        max: this.store.bagCap(),
    }));

    protected readonly moveSlots = computed(() => {
        return this.store.playerEntity()?.moveSlots ?? [];
    });

    /**
     * Whose moves the Link Moves and Reorder pages arrange: '' for the
     * leader (opened from Moves), or a partner's id (opened from Party →
     * the partner → Moves). Every member holds its own links (owner,
     * 2026-12-06), so the two pages are the same pages for either.
     */
    private readonly arrangedMemberId = signal('');

    /** The arranged member's move slots, live off the entity sync. */
    protected readonly arrangedSlots = computed(() => {
        return this.arrangedMemberId() ? (this.arrangedEntity()?.moveSlots ?? []) : this.moveSlots();
    });
    /** The member being arranged, live. */
    private readonly arrangedEntity = computed(() => {
        const id = this.arrangedMemberId();
        return id ? this.store.allyEntities().find(ally => ally.id === id) : this.store.playerEntity();
    });

    protected readonly inventoryItems = computed((): InventoryItem[] => {
        return this.store.inventory();
    });

    /** What the team is holding (`heldBagRows`), leader first. */
    private readonly heldRows = computed(() => heldBagRows(this.store));
    /**
     * The held items the page on show lists: all of them on Items, none on
     * Throw or while choosing for a quick slot, which list the bag alone.
     */
    private readonly listedHeld = computed((): readonly BagListRow[] =>
        this.menuState() === 'throw' || this.choosingSlot() !== null ? [] : this.heldRows(),
    );
    /**
     * The Items and Throw pages' rows: what the team is holding, always
     * first, then the bag's stacks (owner 2026-12-24). So a ROW index is not
     * a BAG index: the list's cursor, `selectRow` and the return stack go by
     * rows, while quick slots, `selectItem`, `throwSlot` and every action's
     * `bagIndex` go by the bag, and `rowOfStack` is the one way across.
     */
    protected readonly bagRows = computed((): readonly BagListRow[] => [...this.listedHeld(), ...this.inventoryItems()]);

    /** The row the bag's stack `bagIndex` is on, under the held items. */
    private rowOfStack(bagIndex: number): number {
        return this.listedHeld().length + bagIndex;
    }
    /** Nothing to list on the Items page: an empty bag, and a team holding nothing. */
    private readonly itemsEmpty = computed(() => this.inventoryItems().length === 0 && this.heldRows().length === 0);

    /**
     * The bag rows' sprite box, in design px (doc 85 §4, owner question Q2,
     * 2026-12-20: "16 px item art, keeping 9 items a page in the dungeon").
     * Under the text's 0.625 line box, so a row stays the Actions page's
     * height; a box the text's size took the rows from 38 to 54 px at
     * 1920x1080, nine a page to six.
     */
    protected readonly bagArtPx = BAG_ROW_ART_PX;
    /** The item box's id, which the cursor row is described by (the bag's, and the item submenus'). */
    protected readonly itemBoxId = `dungeon-item-box-${nextItemBoxId++}`;
    /** The move box's id, which a move page's cursor row is described by. */
    protected readonly moveBoxId = `dungeon-move-box-${nextMoveBoxId++}`;
    /** The move box's height in lines (Q3's size), which the info line keeps on a move page. */
    protected readonly moveBoxLines = MOVE_BOX_LINES[MOVE_BOX_SIZE];
    /** A page whose rows are moves: its info slot is the move box's height on every row. */
    protected readonly movePage = computed(() => {
        const state = this.menuState();
        return state === 'moves' || state === 'ally-moves' || state === 'restore-move';
    });

    /**
     * The move the move box shows (doc 85 §3), or null where the page keeps
     * the info line: the move under the cursor on the leader's Moves page, a
     * partner's Moves page and the restore picker. The rows past the moves
     * (Link moves, Reorder moves) keep the info line's own text.
     */
    protected readonly boxMove = computed<GroundMoveBox | null>(() => {
        const state = this.menuState();
        const idx = this.selectedIndex();
        if (state === 'moves') {
            const slot = this.moveSlots()[idx];
            if (!slot) return null;
            return {
                name: slot.name,
                pp: { now: slot.currentPp, max: slot.maxPp },
                user: this.moveUser(this.store.playerEntity()),
                rankPoints: slot.rankPoints,
                hint: '',
            };
        }
        if (state === 'ally-moves') {
            const member = this.selectedMember();
            const name = member && !member.isPlayer ? member.moves[idx] : undefined;
            if (!name) return null;
            const slot = member?.moveSlots?.[idx];
            const pp =
                slot && Number.isFinite(slot.currentPp) && Number.isFinite(slot.maxPp)
                    ? { now: slot.currentPp, max: slot.maxPp }
                    : null;
            return {
                name,
                pp,
                user: this.moveUser(member),
                rankPoints: slot?.rankPoints,
                // What switching a move off does, the page's own rule.
                hint: this.t('story.party.moves.hint', { name: this.selectedMemberName() }),
            };
        }
        if (state === 'restore-move') {
            // What the move DOES, exactly as the Moves page describes it,
            // which is how a player decides the PP is worth spending here.
            const row = this.restoreRows()[idx];
            if (!row) return null;
            const slot = this.restoreTargetSlots()[idx];
            return {
                name: row.name,
                pp: slot ? { now: slot.currentPp, max: slot.maxPp } : null,
                user: this.moveUser(this.restoreTarget()),
                rankPoints: undefined,
                hint: '',
            };
        }
        return null;
    });
    protected readonly describeItem = describeItem;

    /**
     * The item the item box shows (doc 85 §4), or null where the page has
     * the info line instead: the stack under the cursor on the Items and
     * Throw pages, and the item whose own submenu is open (its actions, its
     * quick slot, who gets it, who uses it). The revive list keeps its info
     * line, which says the seed reaches across the floor.
     */
    protected readonly boxItemKey = computed<string | null>(() => {
        const state = this.menuState();
        if (state === 'items' || state === 'throw') {
            const idx = this.itemList()?.cursor() ?? this.selectedIndex();
            return this.bagRows()[idx]?.itemKey ?? null;
        }
        if (state === 'use-target' && this.pendingItemRevives()) return null;
        if (state === 'item-action' || state === 'held-item' || state === 'quick-slot' || state === 'give-target' || state === 'use-target') {
            return this.pendingItemKey() || null;
        }
        return null;
    });

    /** The box's notice on a held item's page: what Take does there, or why it cannot. */
    protected readonly boxNotice = computed(() => {
        if (this.menuState() !== 'held-item') return '';
        const refusal = this.takeRefusal();
        return refusal ? this.translate(this.takeRefusalLine(refusal)) : this.t('story.party.menu.take_hint');
    });

    /** The TM in the item box, if it shows one: the move its learners line is about. */
    private readonly boxTmMove = computed(() => {
        const key = this.boxItemKey();
        return key ? bagTmFacts(key)?.move ?? null : null;
    });

    /**
     * The party's answers for the item box's TM, keyed by the move and the
     * members asked, so a cursor resting on another disc, or a recruit
     * joining, never shows an answer meant for something else.
     */
    private readonly boxLearnable = signal<{ readonly key: string; readonly answers: Readonly<Record<string, boolean>> } | null>(null);
    /** One learnset read per move and party, kept for the floor. */
    private readonly boxLearnReads = new Map<string, Promise<Record<string, boolean>>>();

    /** The box's TM question: the move and who in the party is asked. */
    private boxLearnKey(move: string, members: readonly PartyTargetMember[]): string {
        return [move, ...members.map(member => `${member.id}:${member.name}`)].join('\u0000');
    }

    /**
     * Who in the party can learn the item box's TM, in the purple counter's
     * words (`tmLearnersSentence`): "Can learn it: …", with who already
     * knows it after, or "Checking…" while the learnset is read. The
     * learnset question is `canLearnMove`, the one the use-target picker
     * greys a row by (`tmTargetFact`).
     */
    /**
     * Who the item box's exclusive item helps ("Helps: …", doc 88 §6), or ''
     * for any other item: the line the info box used to lead with.
     */
    protected readonly boxHelps = computed(() => {
        const key = this.boxItemKey();
        return key && isExclusiveItem(key) ? this.exclusiveHelps(key) : '';
    });

    protected readonly boxLearners = computed(() => {
        const move = this.boxTmMove();
        if (!move) return '';
        const members = this.targetMembers();
        const known = this.boxLearnable();
        const t = (key: string, params?: Record<string, unknown>): string => this.t(key, params);
        if (!known || known.key !== this.boxLearnKey(move, members)) return tmLearnersSentence(undefined, t);
        const names: { can: string[]; knows: string[] } = { can: [], knows: [] };
        for (const member of members) {
            if (member.moves.includes(move)) names.knows.push(member.name);
            else if (known.answers[member.id]) names.can.push(member.name);
        }
        return tmLearnersSentence(names satisfies TmLearnerNames, t);
    });

    /** The bag row's accessible name: `itemAriaLabel`'s words, a TM's type, then how many go to a stack. */
    protected bagRowLabel(item: BagListRow): string {
        const limit = item.heldBy ? null : bagLimitNote(item.itemKey);
        return bagRowAriaLabel(
            this.itemAriaLabel(item),
            { tmType: bagTmFacts(item.itemKey)?.type ?? null, limit: limit && this.t(limit.key, limit.params) },
            (key, params) => this.t(key, params),
        );
    }

    /** Ask the dex, once per move and party, who can learn the item box's TM. */
    private loadBoxLearnability(move: string): void {
        const members = this.targetMembers();
        const key = this.boxLearnKey(move, members);
        if (this.boxLearnable()?.key === key) return;
        let read = this.boxLearnReads.get(key);
        if (!read) {
            read = Promise.all(
                members.map(async member => [member.id, await canLearnMove(member.name, move)] as const),
            ).then(answers => Object.fromEntries(answers));
            this.boxLearnReads.set(key, read);
        }
        read.then(answers => {
            // Dropped when the box has moved on: a late answer never lands
            // on the next disc.
            const now = this.boxTmMove();
            if (now === move && this.boxLearnKey(now, this.targetMembers()) === key) {
                this.boxLearnable.set({ key, answers });
            }
        }).catch(this.crashReports.reportRejection('dungeon-ground-menu: TM learners'));
    }

    /**
     * Live info line for whatever the cursor rests on (doc 08) where no box
     * takes its place: a move row has the move box (`boxMove`), and the bag
     * pages and an item's submenus the item box (`boxItemKey`). So on a move
     * page it is the rows past the moves (Link moves, Reorder moves).
     */
    protected readonly infoText = computed(() => {
        const state = this.menuState();
        const idx = state === 'items' || state === 'throw'
            ? this.itemList()?.cursor() ?? this.selectedIndex()
            : this.selectedIndex();
        if (state === 'moves') {
            // Past the moves: Link moves and Reorder moves.
            return this.canArrangeLinks() ? this.linkHint() : '';
        }
        if (state === 'link-moves') {
            const row = this.linkRows()[idx];
            if (row?.linked) {
                return this.t('story.moves.link.info-break', {
                    first: row.name,
                    second: this.arrangedSlots()[idx + 1]?.name ?? '',
                });
            }
            return this.linkHint();
        }
        if (state === 'link-partner') {
            const row = this.partnerRows()[idx];
            if (!row?.plan) return row?.info ?? '';
            return `${row.info} ${this.linkCostLine()}`.trim();
        }
        if (state === 'reorder-moves') {
            return this.t('story.moves.reorder.hint');
        }
        if (state === 'items' || state === 'throw') {
            const item = this.bagRows()[idx];
            if (!item) return '';
            // Who an exclusive item helps goes FIRST, so the info box never
            // clips it under the long effect text (doc 88 §6).
            if (!isExclusiveItem(item.itemKey)) return describeItem(item.itemKey);
            return `${this.exclusiveHelps(item.itemKey)} ${describeItem(item.itemKey)}`;
        }
        if (state === 'restore-pp') {
            const offer = this.ppOffers()[idx];
            return offer ? describeItem(offer.itemKey) : '';
        }
        if (state === 'use-target' && this.pendingItemRevives()) {
            // The body list says "no range requirement" out loud, because the
            // seed reaching across the floor is the surprising part.
            return this.t('story.party.revive.hint', {
                item: this.getItemName(this.pendingItemKey()),
            });
        }
        if (state === 'item-action' || state === 'quick-slot' || state === 'give-target' || state === 'use-target') {
            return describeItem(this.pendingItemKey());
        }
        if (state === 'tactics') {
            return this.t(allyTacticHintKey(this.tacticValues()[0]));
        }
        if (state === 'ally-moves') {
            // Past the moves: the rows that open Link Moves and Reorder
            const extra = idx - (this.selectedMember()?.moves.length ?? 0);
            if (extra >= 0 && this.allyMoveArrangeRows()[extra] === 'link') return this.linkHint();
            if (extra >= 0 && this.allyMoveArrangeRows()[extra] === 'reorder') {
                return this.t('story.moves.reorder.hint');
            }
            return this.t('story.party.moves.hint', { name: this.selectedMemberName() });
        }
        if (state === 'party-member') {
            const action = this.memberActions()[idx]?.id;
            const refusal = this.switchRefusal();
            if (action === 'switch' && refusal) return this.t(leaderSwitchRefusalKey(refusal));
            if (action === 'take') return this.takeInfo();
            if (action === 'status') return this.t('dungeon.hud.party.status_hint');
            if (action === 'home') return this.t(this.homeRefusalKey() ?? 'story.party.home.hint');
            return this.t('story.party.menu.hint');
        }
        if (state === 'party') {
            // Past the members: New recruits, then Connection in a co-op party.
            const extra = idx - this.partyMembers().length;
            if (extra === 0 && this.recruitSwitchShown()) return this.t('dungeon.hud.party.recruits_hint');
            if (extra >= 0) return this.t('dungeon.hud.party.connection_hint');
            return this.t('story.party.menu.hint');
        }
        return '';
    });

    /**
     * Does the pending item bring a fallen teammate back (doc 10 §5)?
     *
     * Asked of the REGISTRY effect, not of the two seed ids: a third reviving
     * item would otherwise be usable from the bag everywhere except on the
     * one thing it is for.
     */
    protected readonly pendingItemRevives = computed(() =>
        itemRevivesTeammate(getItemDef(this.pendingItemKey())),
    );

    /** Give targets: the leader + living allies, with what they hold now. */
    protected readonly giveTargets = computed(() => {
        const player = this.store.playerEntity();
        const members = [
            ...(player
                ? [
                      {
                          id: player.id,
                          name: `${entityName(player)} (you)`,
                          held: player.heldItem,
                          stuck: player.heldItemSticky === true,
                      },
                  ]
                : []),
            ...this.store.allyEntities().map(a => ({
                id: a.id,
                name: entityName(a),
                held: a.heldItem,
                stuck: a.heldItemSticky === true,
            })),
        ];
        return members.map(m => ({
            id: m.id,
            name: m.name,
            // A stuck holder is marked in the LIST, not just refused after
            // the pick (doc 30 §1.4) — the whole point of the give menu is
            // to show what a hand-over would cost before it happens.
            stuck: m.stuck && !!m.held,
            heldKey: m.held ?? null,
            holding: m.held
                ? `holds ${this.getItemName(m.held)}${
                      m.stuck ? ` 🔒 ${this.stickyMark()}` : ''
                  }`
                : 'holds nothing',
        }));
    });

    // ─── Use on… : the item target picker (owner, 2026-09-21) ───

    /**
     * Who a used item may land on: the leader first, then every living ally.
     *
     * The store's snapshot is already the right list — it drops fainted
     * allies and peer mirrors before the HUD ever sees them (doc 10 §2:
     * a peer's Pokémon is theirs to feed, and throwing is still how you help
     * one) — so this is a projection, never a second filter that could drift
     * from the engine's.
     */
    protected readonly targetMembers = computed<PartyTargetMember[]>(() => {
        const player = this.store.playerEntity();
        const entities = [...(player ? [player] : []), ...this.store.allyEntities()];
        return entities.map(entity => ({
            id: entity.id,
            name: entityName(entity),
            species: entity.speciesName,
            isLeader: entity.isPlayer === true,
            stats: entity.stats,
            // As a disc names them: a fused Pokémon's Fusion Bolt is its Scary Face (doc 113 §2)
            moves: plainMoves(entity.speciesName, entity.moves),
            moveSlots: entity.moveSlots,
            statuses: entity.statuses,
        }));
    });

    /**
     * TM compatibility per member id, filled in by the dex read below.
     * Cleared on every entry so a second TM never shows the first one's
     * answers.
     */
    private readonly tmLearnable = signal<Record<string, boolean>>({});

    /**
     * The learnset read in flight, exposed for specs. The dex loads
     * learnsets lazily, so the FIRST TM opened in a process is a real I/O
     * wait rather than a microtask — the same trap `move-relearner-dialog`
     * documents on its `stockLoad`. Awaiting this is what a caller does
     * instead of guessing.
     */
    protected tmProbe: Promise<void> = Promise.resolve();

    /**
     * The picker's rows for the item whose action menu is open — ONE list,
     * chosen by what the item does (doc 10 §5 merged into the target picker,
     * 2026-09-22).
     *
     * A reviving item answers "who?" with the bodies the host has down; every
     * other targeted item answers it with our own living party. The two are
     * mutually exclusive by construction (`itemRevivesTeammate` is the one
     * effect kind `itemNeedsPartyTarget` refuses), so this is a choice of
     * list and never a merge — and everything downstream, from the cursor to
     * the pad confirm to `useOnTarget`, sees one row type either way.
     */
    protected readonly useTargets = computed<PartyTargetRow[]>(() => {
        const def = getItemDef(this.pendingItemKey());
        if (!def) return [];
        if (itemRevivesTeammate(def)) {
            return downedTargetRows(
                this.store.downedTeammates(),
                this.store.floorNumber(),
                this.store.playerEntity()?.position,
            );
        }
        return partyTargetRows(def, this.targetMembers(), this.tmLearnable());
    });

    /** Whose list is open: "Use X on…" for the party, "Revive…" for a body. */
    protected readonly useTargetTitle = computed(() =>
        this.pendingItemRevives()
            ? this.t('story.party.revive.title')
            : this.t('story.bag.target.title', {
                  item: this.getItemName(this.pendingItemKey()),
              }),
    );

    /**
     * "Pikachu (you)" — the leader is marked, as it is in the give list — and
     * "💀 Charmander" for a fallen teammate, which is the one row whose target
     * is not standing. The skull is decoration; `targetAriaLabel` leaves it
     * out, because the row's fact already says where they fell.
     */
    protected targetName(row: PartyTargetRow): string {
        return row.peerId ? `💀 ${row.name}` : this.plainTargetName(row);
    }

    private plainTargetName(row: PartyTargetRow): string {
        return row.isLeader ? `${row.name} ${this.t('story.bag.target.you')}` : row.name;
    }

    /**
     * The one relevant fact, translated (its stat-name param nests). Takes the
     * FACT rather than a row flavour, so the move-restore rows below render
     * their PP line through the same translator as the target rows above.
     */
    protected targetFact(row: { fact: LogLine }): string {
        return translateLine(row.fact, (key, params) => this.t(key, params));
    }

    /** Name and fact in one string — a reader gets what the two columns say. */
    protected targetAriaLabel(row: PartyTargetRow): string {
        return `${this.plainTargetName(row)}, ${this.targetFact(row)}`;
    }

    // ─── Restore which move? : the Elixir's move picker (owner, 2026-09-22) ───

    /**
     * Who the open move picker is about: the party member `use-target` chose,
     * or null for the leader — which is also what an action with no `targetId`
     * means, so the two stay one answer.
     */
    private readonly restoreTargetId = signal<string | null>(null);

    /**
     * The slots the picker offers, read off the SAME entity snapshot the Moves
     * page renders: one list of moves in one order, whether you are picking
     * one to cast or one to top up.
     */
    private readonly restoreTargetSlots = computed(() => this.restoreTarget()?.moveSlots ?? []);
    private readonly restoreTarget = computed(() => {
        const id = this.restoreTargetId();
        const leader = this.store.playerEntity();
        return id ? [leader, ...this.store.allyEntities()].find(member => member?.id === id) : leader;
    });

    protected readonly restoreRows = computed<MoveRestoreRow[]>(() => moveRestoreRows(this.restoreTargetSlots()));

    // ─── Restore ‹move›'s PP : from the move's side (#6373 part 1) ───

    /** The leader's move the restore page is about ('' when it is shut). */
    private readonly restorePpMove = signal('');

    /** That move's slot, live off the entity sync. */
    private readonly restorePpSlot = computed(() =>
        this.moveSlots().find(slot => slot.name === this.restorePpMove()),
    );

    /** The page's rows: the bag's PP items that can help the move (`ppRestoreOffers`). */
    protected readonly ppOffers = computed((): PpRestoreOffer[] => {
        const slot = this.restorePpSlot();
        return slot ? ppRestoreOffers(this.store.inventory(), slot) : [];
    });

    /** "x3, +10 PP", "x1, every move", or "x2, stuck" for a pile glued to the bag. */
    private ppOfferFact(offer: PpRestoreOffer): string {
        const params = { count: offer.count, amount: offer.amount };
        if (offer.refusal) return this.t('story.bag.restore-pp.stuck', params);
        return this.t(offerRestoresAll(offer) ? 'story.bag.restore-pp.all' : 'story.bag.restore-pp.one', params);
    }

    /** The fact in words for a reader: "Leppa Berry, 3 in the bag, restores 10 PP". */
    private ppOfferAria(offer: PpRestoreOffer): string {
        const params = { count: offer.count, amount: offer.amount };
        const key = offer.refusal
            ? 'story.bag.restore-pp.stuck_aria'
            : offerRestoresAll(offer)
              ? 'story.bag.restore-pp.all_aria'
              : 'story.bag.restore-pp.one_aria';
        return `${this.getItemName(offer.itemKey)}, ${this.t(key, params)}`;
    }

    // ─── The list pages: one row model, one lib-game-menu ───

    /** A move page's columns, one entry a move (no columns on the other pages). */
    protected readonly moveColumns = computed(() =>
        this.rows().map(({ value }) =>
            value?.move
                ? { ...value.move, rank: value.rank, mark: value.allyWarn ? this.t('dungeon.hud.move.hits_allies') : '' }
                : null,
        ),
    );
    /** Some move is in a chain: every row then keeps the bracket's room. */
    protected readonly chained = computed(() => this.rows().some(({ value }) => !!value?.move && !!value.mark));

    /** The open list page's rows (empty on the bag's pages and when shut). */
    protected readonly rows = computed((): GroundOption[] => {
        switch (this.menuState()) {
            case 'main':
                return this.mainRows();
            case 'party':
                return this.teamRows();
            // ONE row model (memberActions): Tactics / Switch / Take / Send
            // home for an ally, Take alone for the leader. A refused row is aria-disabled,
            // never the disabled attribute: the reason (a foe is next to you,
            // the bag is full) is exactly what the player needs to read, and
            // a disabled button hides the row from the screen reader that
            // would have announced it (doc 29 §3.2, same call).
            case 'party-member':
                return this.memberActions().map(action => this.memberActionRow(action));
            // The order is chosen by the list itself (chosenIndex), so a row
            // has nothing more to run; the marker is the standing order.
            case 'tactics': {
                const order = this.tacticValues()[0];
                return this.tactics.map(tactic =>
                    groundRow(this.t(this.labelKey(tactic)), () => undefined, {
                        mark: tactic === order ? '▶' : undefined,
                    }),
                );
            }
            case 'ally-moves':
                return this.allyMoveRows();
            case 'moves':
                return this.moveRows();
            // Each move as its row (doc 85 §3), what choosing it does as the
            // state word: Linked, Link…, or the refusal in words.
            case 'link-moves': {
                const slots = this.arrangedSlots();
                return this.linkRows().map(row => {
                    const slot = slots[row.index];
                    const pp = slot ? { now: slot.currentPp, max: slot.maxPp } : null;
                    const move = this.groundMoveRow(row.name, pp, this.arrangedEntity(), row.fact, row.refused);
                    return groundRow(row.name, () => this.chooseLinkRow(row.index), {
                        mark: row.mark,
                        move,
                        refused: row.refused,
                        ariaLabel: this.moveRowAria(move, { states: [row.aria], chain: row.chain }),
                    });
                });
            }
            case 'link-partner':
                return this.partnerRows().map(row =>
                    groundRow(row.name, () => this.choosePartner(row.index), {
                        mark: row.mark,
                        fact: row.fact,
                        refused: !row.plan && row.index !== this.linkFrom(),
                        ariaLabel: row.aria,
                    }),
                );
            case 'item-action':
                return this.itemActions().map(action =>
                    groundRow(this.t(ITEM_ACTION_KEYS[action]), () => this.selectItemAction(action)),
                );
            // The member's own Take row, reached from the bag.
            case 'held-item':
                return this.takeRows();
            case 'quick-slot':
                return this.quickSlotRows();
            // Body rows are never greyed out and never range-gated (doc 10 §5,
            // owner 2026-09-21 — "use and choose a teammate"): their fact
            // carries WHERE the teammate fell and how far that is, which is
            // information, not a refusal.
            case 'use-target':
                return this.useTargets().map(row =>
                    groundRow(this.targetName(row), () => this.useOnTarget(row.id), {
                        fact: this.targetFact(row),
                        refused: row.disabled,
                        ariaLabel: this.targetAriaLabel(row),
                    }),
                );
            // One row per move slot, in slot order — the same rows the Moves
            // page shows, with the PP column that matters here. A full slot is
            // refused rather than removed (doc 29 §3.2): the PP a move already
            // has is exactly what a player is comparing.
            case 'restore-move': {
                const slots = this.restoreTargetSlots();
                return this.restoreRows().map((row, i) => {
                    const slot = slots[i];
                    const pp = slot ? { now: slot.currentPp, max: slot.maxPp } : null;
                    // A full slot says so as its state word, and is refused.
                    const full = row.disabled ? this.targetFact(row) : '';
                    const move = this.groundMoveRow(row.name, pp, this.restoreTarget(), full);
                    return groundRow(row.name, () => this.restoreMove(row.name), {
                        move,
                        refused: row.disabled,
                        ariaLabel: this.moveRowAria(move, { states: [full] }),
                    });
                });
            }
            // A stuck pile is refused rather than removed (doc 29 §3.2): it
            // answers its press with the bag's own sticky line.
            case 'restore-pp':
                return this.ppOffers().map(offer =>
                    groundRow(this.getItemName(offer.itemKey), () => this.restorePpWith(offer.itemKey), {
                        fact: this.ppOfferFact(offer),
                        refused: offer.refusal !== null,
                        ariaLabel: this.ppOfferAria(offer),
                    }),
                );
            case 'give-target':
                return this.giveTargets().map(member =>
                    groundRow(member.name, () => this.giveToTarget(member.id), {
                        fact: member.holding,
                        refused: member.stuck,
                    }),
                );
            default:
                return [];
        }
    });

    private memberActionRow(action: MemberActionRow): GroundOption {
        return groundRow(action.label, () => this.selectMemberAction(action.id), {
            refused: action.refused,
            ariaLabel: action.aria ?? undefined,
        });
    }

    /** The open member's Take row alone: a held item's page. */
    private takeRows(): GroundOption[] {
        return this.memberActions().filter(action => action.id === 'take').map(action => this.memberActionRow(action));
    }

    /**
     * The top page. Stairs, Fish, Rest, Mega and the tutorial skip come and go.
     *
     * Owner, 2026-11-03: Wait, Unstuck and Throw are gone from it ("just
     * remove both options. Same for the 'Throw' option… we can go to items
     * first and then choose to throw something instead"): Throw is the
     * item's own submenu (Use / Give / Throw), Unstuck lives in Options
     * (`UnstuckRowComponent`), and Status is a party member's own row
     * (`memberActions`), for the leader, an ally or an online teammate.
     *
     * Owner, 2026-12-17 (#6942): Party reads "Team", and Co-op is no longer
     * a row here. It is the Team page's last row, Connection (`teamRows`).
     *
     * Owner, 2026-12-22: Chat follows Team for a player alone on a touch
     * screen, whose chat panel is the log only (`FLOOR_CHAT`).
     *
     * Wiki stands before Options, as in the town menu (doc 101 §8, ticket 13).
     *
     * Arrange HUD is between them once it is offered (doc 116 §7), and not on
     * a phone, whose panels have one layout (§5).
     */
    private readonly mainRows = computed((): GroundOption[] => {
        const bagEmpty = this.itemsEmpty();
        const rows = [
            groundRow(this.t('dungeon.hud.menu.moves'), () => this.openMoves()),
            groundRow(this.t('dungeon.hud.menu.items'), () => this.openItems(), { disabled: bagEmpty }),
            groundRow(this.t('story.party.menu.title'), () => this.openParty()),
            ...(this.chatRow() ? [this.chatOption()] : []),
            groundRow(this.t('story.hub_menu.wiki'), () => this.openWiki()),
            ...(BALANCE.hudPieces.offered && !this.phoneLayout.phone()
                ? [groundRow(this.t('dungeon.hud.arrange.open'), () => this.openArrangeHud())]
                : []),
            groundRow(this.t('dungeon.hud.menu.options'), () => this.openAudioSettings()),
        ];
        // Report a bug (#6342): the floor and the run are what a report
        // attaches, so the pause menu on a floor is where it matters most.
        // A build with no api-time has nowhere to send one.
        if (this.online) {
            rows.push(groundRow(this.t('bugReport.menu.label'), () => this.openIssueReport()));
        }
        // Share seed (owner 2026-12-12): the run's seed, as a line to paste
        // where players trade seeds. Only an expedition has one to share
        // (`share-seed.ts`); the pit, a raid, a dojo bout, a story run and
        // the tutorial list no row.
        if (this.canShareSeed()) {
            rows.push(groundRow(this.t('dungeon.hud.menu.share_seed'), () => this.openShareSeed()));
        }
        // The staircase under the leader asks again from here (#5511 part 2,
        // EoS's own route, and the pad's: Start, then Stairs). Only while
        // the leader stands on one that would ask.
        if (this.actionService.stairsHere()) {
            rows.push(groundRow(this.t('dungeon.hud.menu.stairs'), () => this.doStairs()));
        }
        // One cast into the water beside the leader (doc 27 §2.3): a turn.
        if (this.fishingSpot.here()) {
            rows.push(groundRow(this.t('dungeon.hud.menu.fish'), () => this.doFish()));
        }
        if (this.canRest()) rows.push(groundRow(this.t('dungeon.hud.menu.rest'), () => this.doRest()));
        const mega = this.megaOffer();
        if (mega) {
            const label = isPrimalForme(mega.forme) ? 'dungeon.hud.buffer.kind.primal' : 'dungeon.hud.buffer.kind.mega';
            rows.push(groundRow(this.t(label), () => this.doMegaEvolve()));
        }
        // Face in place, stay-on (doc 69 §7): on a touch phone on its side
        // the bar that holds the toggle is put away, and holding Y is the
        // only other way to turn on the spot.
        if (this.phoneLayout.faceInMenu()) rows.push(this.faceOption());
        // The Dev tools hub (owner 2026-11-14): the pad's and touch's way in
        // on a floor, behind the developer gate (F3 is the keyboard's).
        if (this.debugTools.canUseDevTools()) {
            rows.push(
                groundRow(this.t('devTools.open'), () => {
                    this.closeMenu();
                    this.debugTools.openHub();
                }),
            );
        }
        if (this.tutorialSkip.eligible()) {
            rows.push(
                groundRow(this.t('story.tutorial.skip.label'), () => this.skipTutorial(), {
                    disabled: this.tutorialSkip.busy(),
                }),
            );
        }
        return rows;
    });

    /** The Face in place row: On or Off in sight and in its name. A pick flips it and hands the floor back. */
    private faceOption(): GroundOption {
        const label = this.t('dungeon.hud.toolbar.face');
        const on = this.store.faceInPlaceToggled();
        const fact = this.t(on ? 'story.settings.interface.motionOn' : 'story.settings.interface.motionOff');
        return groundRow(
            label,
            () => {
                this.store.setFaceInPlaceToggled(!on);
                this.closeMenu();
            },
            { fact, ariaLabel: `${label}, ${fact}` },
        );
    }

    /** The Chat row, with the unread count in sight and in its name. */
    private chatOption(): GroundOption {
        const unread = this.floorChat.unread();
        return groundRow(this.t('story.chat.pill'), () => this.openChat(), {
            fact: unread > 0 ? String(unread) : undefined,
            ariaLabel: unread > 0 ? this.t('story.chat.openUnread', { unread }) : undefined,
        });
    }

    /**
     * The Team page: you, your allies and your online teammates, then New
     * recruits (`recruitOption`), then, only in a co-op party, Connection
     * (owner 2026-12-17, #6942): the party status screen, with each teammate's HP, conditions and measured ping
     * (its diagnostics view went in #6979). The same screen the party rail and
     * Play Together open; the town menu has no Connection row since
     * 2026-12-17 (#6979), since Report a bug carries the diagnostics.
     */
    private readonly teamRows = computed((): GroundOption[] => {
        const rows = this.partyMembers().map(member =>
            groundRow(member.label, () => this.openMember(member.id), {
                fact: member.fact,
                ariaLabel: member.aria ?? undefined,
            }),
        );
        if (this.recruitSwitchShown()) rows.push(this.recruitOption());
        if (this.session.isActive()) {
            rows.push(groundRow(this.t('dungeon.hud.menu.coop'), () => this.openPartyStatus()));
        }
        return rows;
    });

    /** Only where a plain wild may join at all: never the Pit, a seeded run, the dojo or the tutorial. */
    private readonly recruitSwitchShown = computed(() => fieldsRosterTeam(this.runService));

    /**
     * The New recruits switch (owner 2026-12-30): On or Off in sight and in
     * its name. Off, a beaten wild Pokémon does not ask to join, but a shiny
     * or a boss still does. The page stays open and no turn is spent.
     */
    private recruitOption(): GroundOption {
        const label = this.t('dungeon.hud.party.recruits');
        const on = this.uiSettings.wildRecruits();
        const fact = this.t(on ? 'story.settings.interface.motionOn' : 'story.settings.interface.motionOff');
        return groundRow(
            label,
            () => {
                this.uiSettings.setWildRecruits(!on);
                this.playSound('menuConfirm');
            },
            { fact, ariaLabel: `${label}, ${fact}` },
        );
    }

    /** The leader's moves, then the row that opens Link Moves. */
    private readonly moveRows = computed((): GroundOption[] => {
        // A dry move is not disabled (#6373): choosing it opens "Restore
        // ‹move›'s PP" on top of this page. A sealed or locked move stays
        // refused, since PP would not make it usable.
        const rows = this.moveSlots().map((slot, i) =>
            groundRow(slot.name, () => {
                if (isDryMove(slot)) this.openRestorePp(slot.name, 'push');
                else this.selectMove(slot.name);
            }, {
                disabled: slot.sealed || !!slot.lockedBy,
                ariaLabel: this.moveAriaLabel(i),
                mark: this.linkGlyph(i) || undefined,
                // Room-wide moves hit teammates too (canon) — flagged in the
                // list, and brighter when someone is in the blast right now.
                allyWarn: this.allyWarnOf(slot),
                move: this.leaderMoveRow(slot),
                rank: moveRankProgressFor(slot.name, slot.rankPoints) ?? undefined,
            }),
        );
        if (this.canArrangeLinks()) {
            rows.push(groundRow(this.t('story.moves.link.open'), () => this.openLinkMoves('')));
        }
        if (this.canReorder()) {
            rows.push(groundRow(this.t('story.moves.reorder.open'), () => this.openReorderMoves('')));
        }
        return rows;
    });

    /** The open list page's title. */
    protected readonly listTitle = computed(() => {
        switch (this.menuState()) {
            case 'main': return this.t('dungeon.hud.menu.actions');
            case 'party': return this.t('story.party.menu.title');
            case 'party-member': return this.selectedMemberName();
            case 'tactics': return this.t('story.party.tactics.title');
            case 'ally-moves': return this.t('story.party.moves.title');
            case 'moves': return this.t('dungeon.hud.menu.moves');
            case 'link-moves': return this.t('story.moves.link.title');
            case 'link-partner':
                return this.t('story.moves.link.partner.title', {
                    move: this.arrangedSlots()[this.linkFrom()]?.name ?? '',
                });
            case 'reorder-moves': return this.t('story.moves.reorder.title');
            case 'item-action':
            case 'held-item': return this.getItemName(this.pendingItemKey());
            case 'quick-slot': return this.t('dungeon.hud.menu.quick_title', { item: this.getItemName(this.pendingItemKey()) });
            case 'use-target': return this.useTargetTitle();
            case 'restore-move': return this.t('story.bag.restore.title');
            case 'restore-pp': return this.t('story.bag.restore-pp.title', { move: this.restorePpMove() });
            case 'give-target': return this.t('dungeon.hud.menu.give_to');
            default: return '';
        }
    });

    /**
     * The top page's run line (doc 95 §1.4, RM-2): "Weekly Trial · Omen:
     * Trawl" while a Weekly Trial with an omen is played, '' in every other
     * run. Words, never an icon alone.
     */
    protected readonly runInfo = computed(() => {
        // Optional: a stand-in run service (a spec's) may not carry it.
        const omen = this.runService.isActive() ? (this.runService.seededModifier?.() ?? null) : null;
        return omen ? seededOmenRunInfo((key, params) => this.t(key, params), omen) : '';
    });

    /** The list's accessible name: its title, or who the orders are for. */
    protected readonly listLabel = computed(() => {
        switch (this.menuState()) {
            case 'main': {
                // The run line is outside the list, so the list's name
                // carries it too: a screen reader hears the omen with the menu.
                const info = this.runInfo();
                return info ? this.t('dungeon.seeded.modifier.menu_label', { title: this.listTitle(), info }) : this.listTitle();
            }
            case 'tactics':
                return this.t('story.party.tactics.aria', { name: this.selectedMemberName() });
            case 'ally-moves':
                return this.t('story.party.moves.aria', { name: this.selectedMemberName() });
            default:
                return this.listTitle();
        }
    });

    /** The standing order's row on the Tactics page; null on every other. */
    protected readonly chosenTactic = computed(() =>
        this.menuState() === 'tactics' ? this.tactics.indexOf(this.tacticValues()[0]) : null,
    );

    /**
     * Nothing is stacked over the menu, so the list may hold DOM focus.
     * While a dialog or the move wheel is up, the list must not pull focus
     * back from it when a row re-renders (a refusal or a count changes).
     */
    protected ownsInput(): boolean {
        return !this.dialogService.hasOpenDialogs() && !this.store.moveWheelOpen();
    }

    /** The list moved its cursor itself (a key, the typeahead, a hover). */
    protected onCursor(index: number): void {
        if (index === this.selectedIndex()) return;
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    /** A row was chosen by click or Enter/Space on the focused row. */
    protected onRowSelected(event: LibGameMenuSelectEvent<GroundRow>): void {
        event.option.value?.run();
    }

    protected onTacticChosen(index: number | null): void {
        const tactic = index === null ? undefined : this.tactics[index];
        if (tactic) this.onTacticValues([tactic]);
    }

    private readonly rowList = viewChild('rowList', { read: ElementRef });
    private readonly reorderList = viewChild(MoveReorderListComponent);
    private readonly reorderHost = viewChild(MoveReorderListComponent, { read: ElementRef });
    private readonly itemList = viewChild<PmdCursorListDirective<BagListRow>>('itemList');
    private readonly browseRestore = signal<number | null>(null);

    constructor() {
        // Mirror the menu state into the turn store so the Phaser player
        // (which can't inject anything) pauses gameplay pad/key polling
        // while the menu owns input.
        effect(() => this.store.setGroundMenuOpen(this.menuState() !== 'closed'));

        // The item box's TM (doc 85 §4): who in the party can learn it, read
        // from the dex when the box first shows that disc. After render: the
        // move is read off the bag list's cursor, whose inputs are only set
        // once the view has rendered.
        afterRenderEffect(() => {
            const move = this.boxTmMove();
            if (move) untracked(() => this.loadBoxLearnability(move));
        });

        // The bag's cursor row holds DOM focus like every other page's (the
        // list pages' lib-game-menu takes it itself): on entry, and on the
        // way back from an item's submenu, whose page took it away. Never
        // while something is stacked over the menu.
        afterRenderEffect(() => {
            const state = this.menuState();
            if (state !== 'items' && state !== 'throw') return;
            const list = this.itemList();
            if (!list || !this.ownsInput()) return;
            untracked(() => {
                if (!list.holdsFocus()) list.focusCursor();
            });
        });

        // The list directive is destroyed while the item-action submenu is
        // open. Restore the slot we entered from when the bag window comes
        // back, without fighting the directive when a page button moves it.
        afterRenderEffect(() => {
            const restore = this.browseRestore();
            if (restore === null) return;
            if (this.menuState() !== 'items' && this.menuState() !== 'throw') return;
            const list = this.itemList();
            if (!list) return;
            untracked(() => {
                list.moveTo(restore);
                this.browseRestore.set(null);
            });
        });

        this.registerPadActions();

        this.doc.addEventListener('keydown', this.onBagKeyCapture, true);
        this.destroyRef.onDestroy(() => this.doc.removeEventListener('keydown', this.onBagKeyCapture, true));
        this.destroyRef.onDestroy(() => this.restingPointer.release());

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                // Dialog on top: the pad drives the dialog, not this menu
                if (this.dialogService.hasOpenDialogs()) return;
                // …and so was the press that has just closed one: B out of the
                // wiki must not also step back in the menu under it
                if (this.dialogService.handledPadPress(event)) return;
                // Move wheel is held: X/START cast a spoke, not toggle us
                if (this.store.moveWheelOpen()) return;
                // HUD focus mode: the pad walks the HUD (A, B, the d-pad)
                if (this.store.hudFocusActive()) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                if (event.action === PAD_ACTIONS.BAG) {
                    this.pressBagKey();
                    return;
                }
                // B with the menu closed: take back a buffered pick (Esc's twin)
                if (event.action === PAD_ACTIONS.BACK && this.menuState() === 'closed') {
                    this.cancelBufferedAction();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.padStep('up');
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.padStep('down');
                        break;
                    case PAD_ACTIONS.LEFT:
                        this.padStep('left');
                        break;
                    case PAD_ACTIONS.RIGHT:
                        this.padStep('right');
                        break;
                    // A is the one pad confirm, B the one pad back: no
                    // direction is ever either (owner playtest 2026-10-07).
                    case PAD_ACTIONS.CONFIRM:
                        if (!this.padConfirmHeld) this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                        this.goBack();
                        break;
                    case PAD_ACTIONS.SORT:
                        if (this.menuState() === 'items') this.sortBag();
                        break;
                }
            });

        // The left stick is the d-pad's twin in here: one step per deliberate
        // deflection, never a repeat (the chat keyboard's rule). Tracked
        // while the menu is SHUT too, so a stick already held to walk when
        // START opens the menu is not read as a first step inside it. The
        // on-screen stick is not stepped here: the touch deck already makes
        // its push a d-pad step, and one flick was two rows (#5850).
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(({ leftStick: { x, y } }) => {
                const direction = stickDirection(x, y);
                const fresh = direction !== null && direction !== this.stickDirection;
                this.stickDirection = direction;
                if (!fresh || !this.ownsPad() || virtualStickDeflected()) return;
                this.padStep(direction);
            });

        // The triggers (DIALOG_PAGE_*), read off their analog travel by the
        // one service every paged list shares. Outside any pane the list is
        // a page owner only while DOM focus is inside it
        // (`PageOwnerService`), which this menu's own cursor never needs —
        // so this answers them the rest of the time, and stands down when
        // the list would, so one pull is one page.
        this.pageInput
            .turns()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(direction => {
                if (!this.ownsPad() || this.itemList()?.holdsFocus()) return;
                this.turnPage(direction);
            });

        this.destroyRef.onDestroy(() => {
            this.menuState.set('closed');
            this.store.setGroundMenuOpen(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        // START or X both toggle — X matches the hub's interact button, so
        // one thumb button covers "open the menu / interact" everywhere. No
        // repeat, here or on the bag key: held, it would open and shut in turn.
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START, LibGamepadButton.X] },
            repeat: false,
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.LEFT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.RIGHT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT] },
        });
        // One press, one row, as Enter and Space are here (`LibKeyActivation`):
        // a held A would go on through the page the first press opened.
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
            repeat: false,
        });
        // One press, one step back: held, it went on through every page, or
        // from the dialog it had just closed into the menu under it.
        this.gamepad.registerAction(PAD_ACTIONS.BACK, {
            gamepad: { buttons: [LibGamepadButton.B] },
            repeat: false,
        });
        // Sort's buttons are the player's binding, so a remap re-registers it
        effect(() => {
            const buttons = this.bindings.buttonsFor(INPUT_ACTIONS.BAG_SORT);
            untracked(() => this.gamepad.registerAction(PAD_ACTIONS.SORT, { gamepad: { buttons: [...buttons] }, repeat: false }));
        });
        // So are the bag key's (none ship, `dhud.bag`): a bound button works at
        // once, except one of the floor's own (a binding saved before the
        // Controls dialog refused those gives way to the floor, #6105)
        effect(() => {
            const buttons = floorFreeButtons(this.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_BAG));
            untracked(() => this.gamepad.registerAction(PAD_ACTIONS.BAG, { gamepad: { buttons }, repeat: false }));
        });
    }

    /** The pad is ours: the menu is open and nothing is stacked over it. */
    private ownsPad(): boolean {
        return (
            this.menuState() !== 'closed' &&
            !this.dialogService.hasOpenDialogs() &&
            !this.store.moveWheelOpen()
        );
    }

    /** A d-pad press or a stick deflection — the same step either way. */
    private padStep(direction: MenuDirection): void {
        // Tactics page: up/down are re-dispatched onto the focused option
        // as a REAL keydown (doc 29 §3.3), so the listbox's own navigation
        // serves pad and keyboard from one code path and a pad binding can
        // never drift from its key.
        if (direction === 'up') this.navigateUp();
        else if (direction === 'down') this.navigateDown();
        else this.turnPage(direction === 'right' ? 1 : -1);
    }

    /**
     * Turn the bag's page — only that, and only when it has a second page.
     *
     * This is ALL Left / Right do, from the keyboard, the d-pad or the stick:
     * the bag's previous / next page, keeping the cursor on its row, and on
     * every other page of this menu — or a bag that fits one page — nothing.
     * Never a confirm and never a back (owner playtest 2026-10-07). Until
     * then Right was a second Enter and Left a second Backspace on EVERY
     * page: Right on Wait spent the turn, on a move used it, in Throw threw
     * the stack, in an item's action list used the item. The ruling would
     * still let Right OPEN a submenu; nothing does, because no row here
     * opens one without also being an action.
     *
     * A page turn moves the cursor and nothing else: it never submits an
     * action, so it can never feed the buffered pick (#1574) either.
     */
    private turnPage(delta: 1 | -1): boolean {
        const state = this.menuState();
        if (state !== 'items' && state !== 'throw') return false;
        const list = this.itemList();
        if (!list || list.pageCount() < 2) return false;
        list.pageBy(delta);
        return true;
    }

    /** On the player's turn, or in a round that is held up (`menuOpensInHold`). */
    private mayOpen(): boolean {
        return this.store.isPlayerTurn() || this.store.menuOpensInHold();
    }

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (this.mayOpen()) {
                this.returnStack.length = 0;
                this.chatRow.set(this.floorChat.menuOffered());
                this.menuState.set('main');
                this.selectedIndex.set(0);
                this.playSound('menuSelect');
                void this.readPurse();
            }
        } else {
            this.dismissMenu();
        }
    }

    /**
     * The wallet and the bank, from the profile (a read that never creates
     * one). A failed read keeps the last figures: the purse is a reminder,
     * and the menu opens either way.
     */
    private async readPurse(): Promise<void> {
        try {
            const profile = await this.save.findProfile();
            if (!profile) return;
            this.walletPoke.set(profile.money ?? 0);
            this.bankedPoke.set(profile.bankMoney ?? 0);
        } catch {
            /* the purse keeps what it last read */
        }
    }

    /**
     * The bottom bar's Menu and Bag buttons (doc 69 §3 [J], ticket H4): the
     * touch player's way in without the deck's Start. Menu opens the main
     * page, as Esc / Start do; Bag opens straight on the bag, with
     * the main page under it so Back lands where Esc would have. With the
     * menu already open, either one closes it.
     */
    openFromHud(page: 'main' | 'items'): void {
        if (this.dialogService.hasOpenDialogs() || this.store.moveWheelOpen()) return;
        if (this.menuState() !== 'closed') {
            this.closeMenu();
            return;
        }
        this.toggleMenu();
        if (this.menuState() !== 'closed') this.holdPadConfirmThisPress();
        if (page === 'items' && this.menuState() === 'main') this.openItems();
    }

    /**
     * The bag key (`dhud.bag`, I by default, or a pad button bound to it;
     * #6105). With the menu shut it is the bottom bar's Bag button
     * (`openFromHud('items')`): the bag, with the main page under it, so
     * Back lands where Escape would. With the menu open, on any page, it
     * closes it, as Escape does from the top. An empty bag opens nothing,
     * as the disabled button does, and says so through the HUD announcer.
     * The callers have already stood down for a dialog and HUD focus mode;
     * the rest of what may own input is checked here.
     */
    private pressBagKey(): boolean {
        if (this.store.moveWheelOpen() || this.store.cutsceneActive() || !this.store.dungeonActive()) return false;
        if (this.menuState() !== 'closed') {
            this.dismissMenu();
            return true;
        }
        if (this.itemsEmpty()) {
            this.announcer.announce(this.t('dungeon.hud.items.bag_empty'));
            return true;
        }
        this.openFromHud('items');
        return true;
    }

    /**
     * A quick slot (doc 69 §3 [I], ticket H4): the bag stack at `bagIndex`.
     *
     * It opens that stack's action list, the SAME page the bag opens when
     * the player picks the stack (`openItemActions`), so a quick slot can
     * never offer something the bag does not (owner report 2026-12-04:
     * pressing a slot used the item at once). The cursor rests on the
     * default action, Use (Throw for throw-only ammunition), so the quick
     * path is two presses: Shift+1 then Enter, or A then A. Backing out
     * (Escape, Backspace, B, the backdrop) closes the menu to the floor
     * rather than to the bag under it, and runs `returnFocus`, which the
     * overlay passes when the slot held focus (WCAG 2.4.3).
     *
     * With Settings, Controls, "Quick slots use instantly" on
     * (`UiSettingsService.quickSlotsInstant`), it is the old one-press use
     * through the menu's OWN Use path: an item that asks "on whom?" or
     * "which move?" opens that question, everything else is used on the
     * leader at once, and throw-only ammunition opens the Throw page on it.
     *
     * A stuck stack is refused with the bag's reason either way, and like
     * the menu it only opens on the player's turn.
     */
    activateQuickSlot(bagIndex: number, { returnFocus }: { returnFocus?: () => void } = {}): void {
        if (this.dialogService.hasOpenDialogs() || this.store.moveWheelOpen()) return;
        const item = this.inventoryItems()[bagIndex];
        if (!item) return;
        if (item.sticky) {
            this.store.addMessage(this.stickyRefusal(item.itemKey));
            return;
        }
        if (this.menuState() === 'closed') {
            this.toggleMenu();
            if (this.menuState() === 'closed') return;
        } else {
            this.returnStack.length = 0;
            this.menuState.set('main');
        }
        this.choosingSlot.set(null);
        this.quickReturn = null;
        if (!this.uiSettings.quickSlotsInstant()) {
            this.holdPadConfirmThisPress();
            this.openItemActions(item.itemKey, 'slot', bagIndex);
            this.quickReturn = returnFocus ?? null;
            return;
        }
        const def = getItemDef(item.itemKey);
        if (def && isThrowOnlyItem(def)) {
            this.openThrow();
            this.browseRestore.set(bagIndex);
            return;
        }
        this.openItems();
        this.selectItem(bagIndex);
        this.useSelectedItem();
    }

    /**
     * A row of the party panel (Discord idea, owner 2026-12-06): the
     * leader's row, an ally's card or an online teammate's, by click, tap,
     * or Enter / Space / Ⓐ on it in HUD focus mode. It opens that member's
     * own page of Party (`memberActions`: Status, Tactics, Moves, the leader
     * switch, Take), the SAME page Menu, Party and the member reach, so a
     * row can never offer something the menu does not.
     *
     * Like a quick slot's list it opens with nothing under it: Back closes
     * the menu to the floor, not to the Party list the player never saw,
     * and runs `returnFocus`, which the overlay passes when the row held
     * focus (WCAG 2.4.3). Its own subpages (Tactics, Moves) still back out
     * to it. Like the menu it opens only on the player's turn, and a
     * member the menu does not list (gone since the panel drew) opens
     * nothing.
     */
    openMemberFromHud(memberId: string, { returnFocus }: { returnFocus?: () => void } = {}): void {
        if (this.dialogService.hasOpenDialogs() || this.store.moveWheelOpen()) return;
        if (!this.partyMembers().some(member => member.id === memberId)) return;
        if (this.menuState() === 'closed') {
            this.toggleMenu();
            if (this.menuState() === 'closed') return;
        } else {
            this.returnStack.length = 0;
        }
        this.choosingSlot.set(null);
        this.holdPadConfirmThisPress();
        this.pendingMemberId.set(memberId);
        this.menuState.set('party-member');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
        this.quickReturn = returnFocus ?? null;
    }

    /**
     * An EMPTY quick slot was pressed (#6105, doc 69 D13): the Items page,
     * titled "Choose for quick slot 3", where picking a stack puts it in
     * slot `slot` (0-based) and closes the menu to the floor, saying "Oran
     * Berry is in quick slot 3." A stuck stack and throw-only ammunition
     * may be chosen too: a slot only names the item, and pressing it later
     * goes through the bag's own rules.
     *
     * Like a quick slot's action list it opens with nothing under it, so
     * Back closes to the floor, and both ways out run `returnFocus`, which
     * the overlay passes when the slot held focus (WCAG 2.4.3). An empty
     * bag opens nothing and says so; like the menu it opens only on the
     * player's turn, and never over a dialog or the move wheel.
     */
    chooseForQuickSlot(slot: number, { returnFocus }: { returnFocus?: () => void } = {}): void {
        if (this.dialogService.hasOpenDialogs() || this.store.moveWheelOpen()) return;
        if (!Number.isInteger(slot) || slot < 0 || slot >= QUICK_SLOT_COUNT) return;
        if (this.store.inventory().length === 0) {
            this.announcer.announce(this.t('dungeon.hud.items.bag_empty'));
            return;
        }
        if (this.menuState() === 'closed') {
            this.toggleMenu();
            if (this.menuState() === 'closed') return;
        } else {
            this.returnStack.length = 0;
        }
        this.holdPadConfirmThisPress();
        this.choosingSlot.set(slot);
        this.menuState.set('items');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
        this.quickReturn = returnFocus ?? null;
    }

    /**
     * "Restore ‹move›'s PP" for one of the leader's moves, from the HUD
     * (#6373 part 1): the page that lists the bag's PP items for that move,
     * the cursor on the first single-move item (`defaultPpOfferIndex`).
     *
     * Like a quick slot's list it opens with nothing under it: Back
     * (Escape, Backspace, B, the backdrop) closes the menu to the floor and
     * runs `returnFocus`, which the caller passes when its control held
     * focus (WCAG 2.4.3). Like the menu it opens only on the player's turn,
     * and never over a dialog or the move wheel. A bag with no PP item for
     * the move opens nothing: it says so through the HUD announcer and the
     * log (`openRestorePp`), and no turn is spent. True when the page opened.
     */
    offerMoveRestore(moveName: string, { returnFocus }: { returnFocus?: () => void } = {}): boolean {
        if (this.dialogService.hasOpenDialogs() || this.store.moveWheelOpen()) return false;
        if (!this.moveSlots().some(slot => slot.name === moveName)) return false;
        if (this.menuState() === 'closed' && !this.mayOpen()) return false;
        if (!this.canOfferRestore(moveName)) return false;
        if (this.menuState() === 'closed') {
            this.toggleMenu();
            if (this.menuState() === 'closed') return false;
        }
        this.returnStack.length = 0;
        this.choosingSlot.set(null);
        this.holdPadConfirmThisPress();
        this.openRestorePp(moveName, 'first');
        this.quickReturn = returnFocus ?? null;
        return true;
    }

    /**
     * Is there anything to put on the restore page for this move? When not,
     * say why (no page opens, no turn is spent): a full move in the target
     * picker's own words, an empty bag in "No item in your bag restores PP."
     */
    private canOfferRestore(moveName: string): boolean {
        const slot = this.moveSlots().find(candidate => candidate.name === moveName);
        if (!slot) return false;
        if (ppRestoreOffers(this.store.inventory(), slot).length > 0) return true;
        const line =
            slot.currentPp >= slot.maxPp
                ? logLine('story.bag.target.refused', { name: moveName, reason: logLine('story.bag.target.pp-full') })
                : logLine('story.bag.restore-pp.none');
        this.announcer.announce(this.translate(line));
        this.store.addMessage(line);
        this.playSound('menuCancel');
        return false;
    }

    /**
     * Open the restore page for `moveName`: pushed over the Moves page
     * (Back returns to it), or as the first page (Back closes to the floor).
     */
    private openRestorePp(moveName: string, how: 'push' | 'first'): void {
        if (!this.canOfferRestore(moveName)) return;
        this.restorePpMove.set(moveName);
        if (how === 'push') {
            this.pushMenu('restore-pp');
        } else {
            this.menuState.set('restore-pp');
            this.playSound('menuConfirm');
        }
        this.selectedIndex.set(defaultPpOfferIndex(this.ppOffers()));
    }

    /**
     * A restore row was pressed: the item is used on the move. A single-move
     * item carries the move (`targetMove`); one that refills every move goes
     * without it, as the bag's Use sends it. A stuck pile is refused in the
     * log with the bag's reason and costs no turn, the `restoreMove` idiom.
     * The engine re-checks the bag and the slot when the action lands.
     */
    protected restorePpWith(itemKey: string): void {
        const offer = this.ppOffers().find(candidate => candidate.itemKey === itemKey);
        if (!offer) return;
        if (offer.refusal) {
            this.store.addMessage(offer.refusal);
            this.playSound('menuCancel');
            return;
        }
        this.actionService.submitAction({
            type: 'useItem',
            itemKey,
            ...(offerRestoresAll(offer) ? {} : { targetMove: this.restorePpMove() }),
        });
        this.closeMenu();
    }

    /**
     * Where focus goes when the player backs out of a page a quick slot
     * opened (`activateQuickSlot`, `chooseForQuickSlot`), or chooses a slot's
     * item; null once anything else closes the menu.
     */
    private quickReturn: (() => void) | null = null;

    /**
     * True for the rest of the pad press that opened the menu from the HUD.
     * In HUD focus mode the overlay's A presses the focused slot (or Bag)
     * first, and the same press then reaches this menu's own A, which used
     * to pick the cursor row at once: Use on a quick slot's list, the first
     * stack on the bag. Every action of one press fires in one go
     * (`LibGamepadService` polls synchronously), so a microtask ends it.
     */
    private padConfirmHeld = false;

    private holdPadConfirmThisPress(): void {
        this.padConfirmHeld = true;
        queueMicrotask(() => (this.padConfirmHeld = false));
    }

    /** Enter a submenu, remembering where the cursor was for the way back. */
    private pushMenu(state: MenuState): void {
        this.returnStack.push({ state: this.menuState(), index: this.currentIndex() });
        this.browseRestore.set(null);
        this.menuState.set(state);
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /**
     * The bag key (`dhud.bag`, #6105), open or shut, read in the CAPTURE
     * phase on the document: a list page's listbox (`lib-game-menu`) reads
     * a letter as typeahead and stops its propagation, so the bubbling
     * `onGlobalKeydown` never hears an I pressed on the main page's rows.
     * When it acts, the list does not get the letter either (no typeahead
     * step under a closing menu). Never while a dialog or HUD focus mode
     * owns input (`pressBagKey` checks the rest), never off a field taking
     * typed text (an i typed in chat stays an i), and never on a held key's
     * repeats, which would open and shut the menu in turn.
     */
    private readonly onBagKeyCapture = (event: KeyboardEvent): void => {
        if (event.repeat || this.dialogService.hasOpenDialogs() || this.store.hudFocusActive()) return;
        if (acceptsTypedText(event.target)) return;
        if (!this.bindings.actionFor(event, DUNGEON_MENU_ACTIONS)) return;
        const wasOpen = this.menuState() !== 'closed';
        if (!this.pressBagKey()) return;
        event.preventDefault();
        if (wasOpen) event.stopPropagation();
    };

    onGlobalKeydown(event: KeyboardEvent): void {
        // An open dialog owns input — Escape must not open the ground menu
        // underneath it (and the menu's own keys are irrelevant while
        // covered by a dialog)
        if (this.dialogService.hasOpenDialogs()) return;
        // The Escape that has just closed one is answered: it must not also
        // step back in the menu the wiki was opened from
        if (event.key === 'Escape' && event.defaultPrevented) return;
        // HUD focus mode (doc 69 §6.2) owns the keyboard: Tab walks the
        // HUD's controls there and Escape leaves the mode, neither opens us
        if (this.store.hudFocusActive()) return;
        // A held Escape is one press: its repeats would open and shut the
        // menu in turn, or open it after the press that closed something else
        if (event.key === 'Escape' && event.repeat) {
            event.preventDefault();
            return;
        }
        // Tab is never ours: it moves focus as the browser moves it, as in
        // town (owner 2026-12-01). ESC (and START on a pad) is the game's
        // menu key everywhere; with
        // Dev tools → Dungeon → "Generator on ESC" switched on (behind the
        // developer gate) the scene owns ESC for the dungeon-generator
        // dialog. With a pick buffered for the next prompt, ESC takes that
        // back first.
        const sceneOwnsEscape = this.debugTools.isOn('generatorKey');
        if (
            event.key === 'Escape' &&
            this.menuState() === 'closed' &&
            !sceneOwnsEscape &&
            this.cancelBufferedAction()
        ) {
            event.preventDefault();
            return;
        }
        if (event.key === 'Escape' && this.menuState() === 'closed' && !sceneOwnsEscape) {
            event.preventDefault();
            this.toggleMenu();
            return;
        }

        if (this.menuState() === 'closed') return;

        // A key that came from the focused row of the list pages' listbox
        // is its own: ArrowUp/Down, Home/End and the typeahead move its
        // cursor, Enter/Space are the row's click. The menu's walk stands
        // down rather than run a second cursor over the same rows.
        // Backspace/Escape are still ours, which is what leaves a way out
        // (no 2.1.1 keyboard trap); Left/Right too, which the list leaves
        // alone (crossAxisNav off).
        if (this.rowListOwns(event)) return;
        if (this.menuState() === 'reorder-moves' && this.reorderListOwns(event)) return;
        // Enter and Space on the sheet's own Back / Close press that button,
        // not the row under the cursor.
        if (isActivationKey(event) && event.target instanceof Element && event.target.closest('.sheet-dismiss')) return;

        // The page keys come from the binding the bag's page cue is labelled
        // from (DIALOG_PAGE_*), so a remap cannot make the cue lie. Left
        // alone when there is no page to turn — or when the bag list already
        // turned it: with focus in the list it is the page owner that
        // answers (`PageOwnerService`), as it does for the triggers.
        const page = this.bindings.actionFor(event, DIALOG_PAGE_ACTIONS);
        if (page) {
            if (event.defaultPrevented) return;
            if (this.turnPage(page === INPUT_ACTIONS.DIALOG_PAGE_NEXT ? 1 : -1)) {
                event.preventDefault();
            }
            return;
        }

        // Sort, on the Items page only (doc 85 §9 Q1), from the binding the
        // button's glyph is drawn from. Never off a field taking typed text.
        if (
            this.menuState() === 'items' &&
            !event.repeat &&
            !acceptsTypedText(event.target) &&
            this.bindings.actionFor(event, BAG_ACTIONS)
        ) {
            event.preventDefault();
            this.sortBag();
            return;
        }

        switch (event.key) {
            case 'ArrowUp':
                event.preventDefault();
                this.navigateUp();
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigateDown();
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                event.preventDefault();
                this.turnPage(event.key === 'ArrowRight' ? 1 : -1);
                break;
            // Confirm is Enter/Space (pad A); back is Escape/Backspace
            // (pad B) — one level, closing the menu from its top page.
            case 'Enter':
            case ' ':
                event.preventDefault();
                if (this.activation.keydown(event)) this.confirmSelection();
                break;
            case 'Escape':
            case 'Backspace':
                event.preventDefault();
                this.goBack();
                break;
        }
    }

    /** A Space whose keydown the open menu took confirms on its keyup. */
    onGlobalKeyup(event: KeyboardEvent): void {
        if (event.key !== ' ') return;
        if (this.menuState() === 'closed' || this.dialogService.hasOpenDialogs()) {
            this.activation.cancel();
            return;
        }
        if (!this.activation.keyup(event)) return;
        event.preventDefault();
        this.confirmSelection();
    }

    /**
     * Re-dispatch a step on the Tactics page as a REAL keydown on its focused
     * row (doc 29 §3.3): the listbox's own step is the one that chooses
     * there (`followCursor`), so the pad and a key a spec sends to the
     * document take the same path as a key pressed on the row.
     */
    private forwardToRowList(key: 'ArrowUp' | 'ArrowDown'): void {
        const host = this.rowList()?.nativeElement as HTMLElement | undefined;
        const listbox = host?.querySelector<HTMLElement>('[role="listbox"]');
        const active = this.doc.activeElement;
        const target = active instanceof HTMLElement && listbox?.contains(active) ? active : listbox;
        target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }

    /** Keys the list pages' listbox handles itself (see onGlobalKeydown). */
    private rowListOwns(event: KeyboardEvent): boolean {
        const host = this.rowList()?.nativeElement as HTMLElement | undefined;
        if (!host || !(event.target instanceof Node) || !host.contains(event.target)) return false;
        return (
            event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'Home' ||
            event.key === 'End' ||
            event.key === 'Enter' ||
            event.key === ' '
        );
    }

    /** Keep the bag cursor and the menu's submenu return point in one place. */
    protected hoverItem(
        event: PointerEvent,
        list: PmdCursorListDirective<BagListRow>,
        index: number,
    ): void {
        // A touch press must activate the row it landed on, not preview a
        // different row on pointerenter before the tap (the cursor-list
        // contract used by the town menu makes the same distinction).
        if (event.pointerType !== 'mouse') return;
        // The page opened under a mouse that has not moved (it pressed Items
        // there): the cursor stays on the first of the bag's own items.
        if (this.restingPointer.isResting(event)) return;
        if (index === list.cursor()) return;
        list.pointTo(index);
        // Focus is the cursor here too, so it follows the pointer's row.
        if (list.holdsFocus()) list.focusCursor();
        this.playSound('menuSelect');
    }

    protected openMoves(): void {
        this.pushMenu('moves');
    }

    // ─── Move linking (doc 30 §1.6) ───

    /**
     * Is there anything to arrange? Two slots at minimum, and the feature
     * flag on — with `linkedMovesEnabled` off the row is simply not there,
     * rather than being a button that does nothing.
     */
    protected readonly canArrangeLinks = computed(
        () => BALANCE.linkedMovesEnabled && this.moveSlots().length > 1,
    );

    /**
     * Link Boxes the bag can actually spend (owner, 2026-09-22) — the store's
     * own `looseCount`, so a pile stuck to your paws by a Sticky trap does not
     * pay for a link any more than it pays for anything else.
     */
    protected readonly linkBoxes = computed(() => this.store.looseCount(LINK_BOX_ITEM_ID));

    /** The item that buys a link, by name ("Link Box"), in the player's language. */
    private readonly linkBoxName = computed(() => this.getItemName(LINK_BOX_ITEM_ID));

    /**
     * The info line under the Link Moves page (and under the row that opens
     * it): what a chain does, plus what one costs and how many you can pay
     * for. The price sentence is dropped entirely when
     * `BALANCE.linkBoxRequiredInDungeon` is off — a hint about an item nothing
     * spends is worse than no hint.
     */
    protected readonly linkHint = computed(() => {
        const what = this.t('story.moves.link.hint');
        const cost = this.linkCostLine();
        return cost ? `${what} ${cost}` : what;
    });

    /**
     * What a new link costs and how many the bag can pay for, or '' when
     * `BALANCE.linkBoxRequiredInDungeon` is off.
     */
    private linkCostLine(): string {
        if (!linkBoxRequiredAt('dungeon')) return '';
        return this.t('story.moves.link.cost', { item: this.linkBoxName(), count: this.linkBoxes() });
    }

    /** The arranged member's move names and link flags, off the entity sync. */
    private readonly arrangedMoveset = computed(() => {
        const slots = this.arrangedSlots();
        return {
            moves: slots.map(slot => slot.name),
            links: slots.slice(0, -1).map(slot => slot.linkedToNext === true),
        };
    });

    /** No Link Box to spend, where a link costs one. */
    private readonly linkUnaffordable = computed(
        () => linkBoxRequiredAt('dungeon') && this.linkBoxes() <= 0,
    );

    /**
     * The Link Moves page: one row per MOVE, in slot order, with the chain
     * bracket (owner 2026-12-10; it was one row per GAP, which only ever
     * offered neighbors, Discord feedback 2026-12-04).
     *
     * - A move linked to the one under it reads "Linked", and choosing it
     *   breaks that link (free, so never refused).
     * - Any other move reads "Link…" and opens the partner page, where ANY
     *   other move can be picked.
     * - It is refused, in words and in its aria-label (doc 29 §3.2, WCAG
     *   1.4.1), when no partner could fit under the cap ("Chain full") or
     *   when the bag holds no Link Box ("Needs a Link Box"). A refused row
     *   stays focusable and answers its press with the reason.
     */
    protected readonly linkRows = computed(() => {
        const slots = this.arrangedSlots();
        const { moves, links } = this.arrangedMoveset();
        return slots.map((slot, index) => {
            const linked = links[index] === true;
            const mark = this.linkGlyph(index, slots) || undefined;
            const name = slot.name;
            // The break sentence names both moves, so a linked row does
            // not say its chain again; any other says where the bracket is.
            if (linked) {
                return {
                    index, name, mark, linked, refused: false, chain: null as MoveRowChain,
                    fact: this.t('story.moves.link.linked'),
                    aria: this.t('story.moves.link.aria.break', { first: name, second: moves[index + 1] }),
                    refusal: null as 'full' | 'no-box' | null,
                };
            }
            const full = !moves.some((_, other) => joinRefusal(moves, links, index, other) === null);
            const refusal = full ? 'full' : this.linkUnaffordable() ? 'no-box' : null;
            return {
                index, name, mark, linked, refused: refusal !== null, refusal,
                chain: refusal === 'full' ? null : this.chainOf(index, slots),
                fact: refusal === 'full'
                    ? this.t('story.moves.link.full')
                    : refusal === 'no-box'
                      ? this.t('story.moves.link.needs-box', { item: this.linkBoxName() })
                      : this.t('story.moves.link.pick'),
                aria: refusal === 'full'
                    ? this.t('story.moves.link.aria.full', { move: name, max: BALANCE.maxLinkedMoves })
                    : refusal === 'no-box'
                      ? this.t('story.moves.link.aria.pick-needs-box', { move: name, item: this.linkBoxName() })
                      : this.t('story.moves.link.aria.pick', { move: name }),
            };
        });
    });

    /** The move the partner page links FROM (a slot of the arranged member). */
    protected readonly linkFrom = signal(0);

    /**
     * The partner page: every move again, each saying what picking it does.
     * A legal partner carries its `plan` (`joinMoves`, the same function the
     * engine runs), so the row can say "To slot 2" before anything moves and
     * the info line can say where it goes and why. The picked move itself
     * reads "Picked" and choosing it goes back; a move already in its chain,
     * one the cap refuses and any move without a Link Box are refused with
     * the reason, in words.
     */
    protected readonly partnerRows = computed(() => {
        const slots = this.arrangedSlots();
        const { moves, links } = this.arrangedMoveset();
        const from = this.linkFrom();
        const first = moves[from] ?? '';
        return slots.map((slot, index) => {
            const name = slot.name;
            const mark = this.linkGlyph(index, slots) || undefined;
            const refusal = joinRefusal(moves, links, from, index);
            const base = { index, name, mark, refusal };
            if (refusal === 'same') {
                return {
                    ...base, plan: null,
                    fact: this.t('story.moves.link.partner.picked'),
                    aria: this.t('story.moves.link.partner.aria.picked', { move: name }),
                    info: this.t('story.moves.link.partner.info-picked'),
                };
            }
            if (refusal === 'same-chain' || refusal === 'out-of-range') {
                return {
                    ...base, plan: null,
                    fact: this.t('story.moves.link.partner.in-chain'),
                    aria: this.t('story.moves.link.partner.aria.in-chain', { move: name }),
                    info: this.t('story.moves.link.same-chain', { first, second: name }),
                };
            }
            if (refusal === 'too-long') {
                return {
                    ...base, plan: null,
                    fact: this.t('story.moves.link.partner.too-long'),
                    aria: this.t('story.moves.link.partner.aria.too-long', { move: name, max: BALANCE.maxLinkedMoves }),
                    info: this.t('story.moves.link.too-long', { max: BALANCE.maxLinkedMoves }),
                };
            }
            const plan = joinMoves(moves, links, undefined, from, index);
            const slotNo = (plan?.to ?? index) + 1;
            // A partner inside a chain brings the chain from its head, so
            // the line names the head rather than saying "right under".
            const head = moves[chainBlockAt(moves, links, index).start] ?? name;
            const params = { first, second: name, slot: slotNo, item: this.linkBoxName(), head };
            const info = this.t(
                head !== name
                    ? 'story.moves.link.partner.info-chain'
                    : plan?.reordered
                      ? 'story.moves.link.partner.info-move'
                      : 'story.moves.link.partner.info-next',
                params,
            );
            if (this.linkUnaffordable()) {
                return {
                    ...base, plan: null,
                    fact: this.t('story.moves.link.needs-box', { item: this.linkBoxName() }),
                    aria: this.t('story.moves.link.partner.aria.needs-box', params),
                    info: `${info} ${this.t('story.moves.link.no-box', { item: this.linkBoxName() })}`,
                };
            }
            return {
                ...base, plan,
                fact: plan?.reordered
                    ? this.t('story.moves.link.partner.to-slot', { slot: slotNo })
                    : this.t('story.moves.link.partner.next'),
                aria: this.t(
                    plan?.reordered ? 'story.moves.link.partner.aria.move' : 'story.moves.link.partner.aria.next',
                    params,
                ),
                info,
            };
        });
    });

    /**
     * The bracket glyph for move slot `i`: the top of a chain, a middle, or
     * its foot. Empty string for a slot no link passes through, which the
     * template's `@if` reads as "draw nothing".
     */
    protected linkGlyph(index: number, slots: readonly MoveSlotSnapshot[] = this.moveSlots()): string {
        if (!BALANCE.linkedMovesEnabled) return '';
        const into = slots[index]?.linkedToNext === true;
        const from = index > 0 && slots[index - 1]?.linkedToNext === true;
        if (from && into) return '├';
        if (from) return '└';
        if (into) return '┌';
        return '';
    }

    /**
     * "Ember, Fire, Special, power 40, 10 of 20 PP, linked to the next
     * move": the leader's move row in words (doc 85 §3), its states, the
     * bracket and the rank included.
     */
    protected moveAriaLabel(index: number): string {
        const slot = this.moveSlots()[index];
        if (!slot) return '';
        const states: string[] = [];
        if (isDryMove(slot)) states.push(this.t('dungeon.hud.move.restore_aria'));
        if (slot.sealed) states.push(this.t('story.moves.link.aria.sealed'));
        if (slot.lockedBy) states.push(this.t(MOVE_LOCK_REASON_KEYS[slot.lockedBy]));
        const warn = this.allyWarnOf(slot);
        if (warn) states.push(this.t('dungeon.hud.move.hits_allies'));
        if (warn === 'armed') states.push(this.t('dungeon.hud.moves.allies'));
        return this.moveRowAria(this.leaderMoveRow(slot), {
            states,
            chain: this.chainOf(index),
            rank: this.rankAria(slot),
        });
    }

    /** A room-wide move's tag: listed, or armed while a teammate is in the blast. */
    private allyWarnOf(slot: MoveSlotSnapshot): GroundRow['allyWarn'] {
        if (!slot.hitsAllies) return undefined;
        return (slot.alliesInBlast ?? 0) > 0 ? 'armed' : 'listed';
    }

    /** A team member as the user of its moves on this floor. */
    private moveUser(member: Parameters<typeof liveMoveUser>[0]): MoveUser | undefined {
        return liveMoveUser(member, this.store.strikeFloor());
    }

    /**
     * What `app-move-row` draws for a move: its registry facts, with the type
     * `member`'s next strike would give it (as the move card shows it), its PP
     * and its state word.
     */
    private groundMoveRow(
        name: string,
        pp: MoveRowPp | null,
        member: Parameters<typeof liveMoveUser>[0],
        state = '',
        stateAlert = false,
    ): GroundMoveRow {
        return { name, ...moveRowFacts(name, this.moveUser(member)), pp, state, stateAlert };
    }

    /**
     * The leader's move row: the word for why it cannot be used as it
     * stands (a Seal Trap, a status's lock, no PP), in the alert color and
     * never in color alone.
     */
    private leaderMoveRow(slot: MoveSlotSnapshot): GroundMoveRow {
        const state = slot.sealed
            ? this.t('dungeon.hud.moves.sealed')
            : slot.lockedBy
              ? this.t(MOVE_LOCK_WORD_KEYS[slot.lockedBy])
              : isDryMove(slot)
                ? this.t('dungeon.hud.moves.no_pp')
                : '';
        const pp = { now: slot.currentPp, max: slot.maxPp };
        return this.groundMoveRow(slot.name, pp, this.store.playerEntity(), state, state !== '');
    }

    /** A move row's accessible name (`moveRowAriaLabel`), with this page's states. */
    private moveRowAria(row: GroundMoveRow, extra: Pick<MoveRowLabelParts, 'states' | 'chain' | 'rank'>): string {
        return moveRowAriaLabel({ ...row, ...extra }, (key, params) => this.t(key, params));
    }

    /**
     * Where slot `index` sits in a chain, as `linkGlyph` draws it: linked
     * into the next move (the bracket's top or middle), the chain's foot,
     * or neither.
     */
    private chainOf(index: number, slots: readonly MoveSlotSnapshot[] = this.moveSlots()): MoveRowChain {
        if (!BALANCE.linkedMovesEnabled) return null;
        if (slots[index]?.linkedToNext === true) return 'next';
        return index > 0 && slots[index - 1]?.linkedToNext === true ? 'previous' : null;
    }

    /** A slot's rank in words for its row's name ("Rank 2 of 5, 32 of 50 points"), or '' with no rank shown. */
    private rankAria(slot: MoveSlotSnapshot | undefined): string {
        const rank = slot ? moveRankProgressFor(slot.name, slot.rankPoints) : null;
        if (!rank) return '';
        const { key, params } = moveRankAria(rank);
        return this.t(key, params);
    }

    /** Open Link Moves for the leader ('') or a partner (its id). */
    protected openLinkMoves(memberId: string): void {
        this.arrangedMemberId.set(memberId);
        this.pushMenu('link-moves');
    }

    /** The arranged member as the engine's events name it: absent = the leader. */
    private arrangedMember(): { memberId?: string } {
        const id = this.arrangedMemberId();
        return id ? { memberId: id } : {};
    }

    /**
     * A row of the Link Moves page was chosen. A linked row breaks its link
     * (free: the engine flips the gap, `TurnEngine.toggleMoveLink`); a
     * refused one says why in the log, as a KEY the log re-translates (doc
     * 30 §1.7); any other opens the partner page with the cursor on the
     * move right under the chain, so two presses link a move with its
     * neighbor, as the per-gap page did in one.
     */
    protected chooseLinkRow(index: number): void {
        const row = this.linkRows()[index];
        if (!row) return;
        if (row.linked) {
            EventBus.emit(AppEvents.TOGGLE_MOVE_LINK, { index, ...this.arrangedMember() });
            this.playSound('menuConfirm');
            return;
        }
        if (row.refusal === 'full') {
            this.store.addMessage('story.moves.link.too-long', { max: BALANCE.maxLinkedMoves });
            this.playSound('menuCancel');
            return;
        }
        if (row.refusal === 'no-box') {
            this.store.addMessage('story.moves.link.no-box', { item: itemNameLine(LINK_BOX_ITEM_ID) });
            this.playSound('menuCancel');
            return;
        }
        this.linkFrom.set(index);
        this.pushMenu('link-partner');
        const { moves, links } = this.arrangedMoveset();
        const under = chainBlockAt(moves, links, index).end + 1;
        const legal = this.partnerRows().filter(partner => partner.plan);
        const start = legal.find(partner => partner.index === under) ?? legal[0];
        this.selectedIndex.set(start?.index ?? index);
    }

    /**
     * A partner was chosen. The engine joins the two (`TurnEngine.linkMoves`:
     * the partner's chain moves under the picked move's, the gap links, a
     * Link Box is spent) and re-validates everything; this page has already
     * said what it would do, and now says what it did, then goes back to the
     * Link Moves page with the cursor on the partner, which is the chain's
     * foot: the row to choose to make the chain longer still.
     */
    protected choosePartner(index: number): void {
        const from = this.linkFrom();
        const row = this.partnerRows()[index];
        if (!row) return;
        if (index === from) {
            this.goBack();
            return;
        }
        if (!row.plan) {
            const first = this.arrangedSlots()[from]?.name ?? '';
            if (row.refusal === 'too-long') {
                this.store.addMessage('story.moves.link.too-long', { max: BALANCE.maxLinkedMoves });
            } else if (row.refusal) {
                this.store.addMessage('story.moves.link.same-chain', { first, second: row.name });
            } else {
                this.store.addMessage('story.moves.link.no-box', { item: itemNameLine(LINK_BOX_ITEM_ID) });
            }
            this.playSound('menuCancel');
            return;
        }
        const plan = row.plan;
        const first = this.arrangedSlots()[from]?.name ?? '';
        EventBus.emit(AppEvents.LINK_MOVES, { first: from, second: index, ...this.arrangedMember() });
        this.announcer.announce(
            plan.reordered
                ? this.t('story.moves.link.done-moved', { first, second: row.name, slot: plan.to + 1 })
                : this.t('story.moves.link.done', { first, second: row.name }),
        );
        this.playSound('menuConfirm');
        const previous = this.returnStack.pop();
        if (!previous) {
            this.closeMenu();
            return;
        }
        this.menuState.set(previous.state);
        this.selectedIndex.set(plan.to);
    }

    // ─── Reordering moves (owner, 2026-12-04) ───

    /** Two moves at least: one move has no order to change. */
    protected readonly canReorder = computed(() => this.moveSlots().length > 1);

    /** The reorder page's rows: the Moves page's name, PP and bracket. */
    protected readonly reorderRows = computed((): MoveReorderRow[] => {
        const slots = this.arrangedSlots();
        return slots.map((slot, i) => ({
            name: slot.name,
            fact: `${slot.currentPp}/${slot.maxPp}`,
            glyph: this.linkGlyph(i, slots) || undefined,
        }));
    });

    /** The arranged member's link flags, off the same snapshot (one per gap). */
    protected readonly reorderLinks = computed(() =>
        this.arrangedSlots().slice(0, -1).map(slot => slot.linkedToNext === true),
    );

    /** Open Reorder for the leader ('') or a partner (its id). */
    protected openReorderMoves(memberId: string): void {
        this.arrangedMemberId.set(memberId);
        if (this.arrangedSlots().length <= 1) return;
        this.pushMenu('reorder-moves');
    }

    /**
     * The list asked for a step. The engine owns the moveset, its PP and its
     * links, and re-validates the step (`TurnEngine.moveMoveSlot`); the page
     * re-renders off the entity sync that follows, which also moves the
     * bottom HUD's cards and their 1-4 keys. Free and no turn, like links.
     */
    protected onReorderStep(step: MoveReorderStep): void {
        EventBus.emit(AppEvents.MOVE_MOVE_SLOT, { index: step.index, step: step.step, ...this.arrangedMember() });
    }

    /** A key pressed inside the reorder list is the list's (see onGlobalKeydown). */
    private reorderListOwns(event: KeyboardEvent): boolean {
        const host = this.reorderHost()?.nativeElement as HTMLElement | undefined;
        return !!host && event.target instanceof Node && host.contains(event.target);
    }

    protected openItems(): void {
        if (this.itemsEmpty()) return;
        this.choosingSlot.set(null);
        this.pushMenu('items');
        // The cursor opens on the first of the bag's OWN items, under what
        // the team is holding, so using a berry is as quick as it was before
        // held items were listed (owner 2026-12-24).
        if (this.inventoryItems().length === 0) return;
        const first = this.rowOfStack(0);
        this.selectedIndex.set(first);
        if (first > 0) this.browseRestore.set(first);
    }

    // ─── Party: standing orders + the leader switch (doc 30 §1.5) ───

    /** The member whose submenu is open ('' outside the party branch). */
    private readonly pendingMemberId = signal('');

    /**
     * The leader first, then the living allies (ticket #3111). An ally's
     * right column is the order it is under; the leader takes no orders, so
     * theirs is the item they hold, which is what their submenu (Take) acts
     * on. The leader's name is keyed ("{{name}} (you)"), never a suffix
     * glued on in English.
     */
    protected readonly partyMembers = computed(() => {
        const leader = this.store.playerEntity();
        const rows: { id: string; name: string; label: string; fact: string; aria: string | null }[] =
            [];
        if (leader) {
            const label = this.t('story.party.menu.you', { name: entityName(leader) });
            const held = leader.heldItem;
            const heldName = held ? this.getItemName(held) : null;
            rows.push({
                id: leader.id,
                name: entityName(leader),
                label,
                fact: heldName
                    ? `${heldName}${leader.heldItemSticky ? ` 🔒 ${this.stickyMark()}` : ''}`
                    : '—',
                // The dash is a picture of "nothing"; a reader gets the words.
                aria: `${label}, ${heldName ?? this.t('story.party.menu.holds_nothing')}`,
            });
        }
        for (const ally of this.store.allyEntities()) {
            rows.push({
                id: ally.id,
                name: entityName(ally),
                label: entityName(ally),
                fact: this.t(allyTacticLabelKey(this.store.allyTacticFor(ally.id))),
                aria: null,
            });
        }
        // Then the online teammates (owner 2026-11-03: Status "including
        // online multiplayer with friends"), from presence: their bodies are
        // not this game's entities (the engine keeps their mirrors out of
        // the store), and they take no orders from you, so theirs reads
        // "Online".
        if (this.session.isActive()) {
            for (const peer of this.session.peers()) {
                const label = `${peer.name} (${peer.species})`;
                rows.push({
                    id: peerMemberId(peer.peerId),
                    name: peer.name,
                    label,
                    fact: this.t('dungeon.hud.party.online'),
                    aria: null,
                });
            }
        }
        return rows;
    });

    protected readonly selectedMemberName = computed(
        () => this.partyMembers().find(m => m.id === this.pendingMemberId())?.name ?? '',
    );

    /** The open submenu's member, live (null outside the party branch). */
    private readonly selectedMember = computed(() => {
        const id = this.pendingMemberId();
        const leader = this.store.playerEntity();
        if (leader && leader.id === id) return leader;
        return this.store.allyEntities().find(ally => ally.id === id) ?? null;
    });

    /**
     * Why Take is refused right now, or null. The engine's own rule
     * (`heldTakeRefusal`) over the same store reads, so the greyed row, the
     * line it logs and the engine's refusal can never disagree.
     */
    protected readonly takeRefusal = computed((): HeldTakeRefusal | null => {
        const member = this.selectedMember();
        const held = member?.heldItem ?? null;
        return heldTakeRefusal({
            heldItem: held,
            sticky: member?.heldItemSticky,
            bagHasRoom: !!held && this.store.hasRoomFor(held),
        });
    });

    /**
     * The open member's rows, as ONE model the template walks: Take alone
     * for the leader (no orders, no lead to hand themselves), Tactics /
     * Switch / Take / Send home for an ally. Index-based input (Enter, pad A, the row
     * count) all read this list, so a row moving can't strand a handler.
     */
    protected readonly memberActions = computed(() => {
        const rows: MemberActionRow[] =
            [{ id: 'status', label: this.t('dungeon.hud.party.status'), refused: false, aria: null }];
        // An online teammate's body is theirs: Status is the one thing you
        // can do with it from here (owner 2026-11-03).
        if (this.pendingMemberId().startsWith(PEER_MEMBER_PREFIX)) return rows;
        const member = this.selectedMember();
        if (!member) return [];
        if (!member.isPlayer) {
            const switchRefusal = this.switchRefusal();
            const switchLabel = this.t('story.party.switch.action', {
                name: entityName(member),
            });
            rows.push(
                {
                    id: 'tactics',
                    label: this.t('story.party.menu.tactics'),
                    refused: false,
                    aria: null,
                },
            );
            // Moves: only for the player's own AI allies, the bodies the
            // engine's gate reads switches for (an escort is not one).
            if (takesMoveSwitches(member) && member.moves.length > 0) {
                rows.push({
                    id: 'moves',
                    label: this.t('story.party.menu.moves'),
                    refused: false,
                    aria: null,
                });
            }
            rows.push(
                {
                    id: 'switch',
                    label: switchLabel,
                    refused: !!switchRefusal,
                    aria: switchRefusal
                        ? `${switchLabel}, ${this.t(leaderSwitchRefusalKey(switchRefusal))}`
                        : null,
                },
            );
        }
        const held = member.heldItem;
        const takeLabel = held
            ? this.t('story.party.menu.take', { item: this.getItemName(held) })
            : this.t('story.party.menu.take_none');
        const takeRefusal = this.takeRefusal();
        rows.push({
            id: 'take',
            label: takeLabel,
            refused: !!takeRefusal,
            aria: takeRefusal
                ? `${takeLabel}, ${this.translate(this.takeRefusalLine(takeRefusal))}`
                : null,
        });
        // Last, away from the orders: it cannot be undone on this run.
        if (canSendHome(member, this.runService)) {
            const homeLabel = this.t('story.party.home.action');
            const homeRefusal = this.homeRefusalKey();
            rows.push({
                id: 'home',
                label: homeLabel,
                refused: !!homeRefusal,
                aria: homeRefusal ? `${homeLabel}, ${this.t(homeRefusal)}` : null,
            });
        }
        return rows;
    });

    /** The info line under Take: what the item does, or why it stays put. */
    private takeInfo(): string {
        const refusal = this.takeRefusal();
        if (refusal) return this.translate(this.takeRefusalLine(refusal));
        const held = this.selectedMember()?.heldItem;
        if (!held) return '';
        return `${describeItem(held)} ${this.t('story.party.menu.take_hint')}`;
    }

    /**
     * The line a refused Take logs. A stuck item says what Give says about
     * one (`stuckHeldRefusal`), so the menu's two verbs speak with one voice;
     * the other two are the engine's own lines.
     */
    private takeRefusalLine(refusal: HeldTakeRefusal): LogLine {
        const member = this.selectedMember();
        const name = member ? entityName(member) : '';
        if (refusal === 'stuck') return this.stuckHeldRefusal(name, member?.heldItem ?? '');
        return heldTakeRefusalLogLine(refusal, {
            name,
            heldItem: member?.heldItem,
            used: this.store.inventorySlots(),
            max: this.store.bagCap(),
        });
    }

    private translate(line: LogLine): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }

    /**
     * The listbox's single-select value, mirrored from the store so a
     * re-entry lands the cursor on the order the ally is already under.
     */
    protected readonly tacticValues = computed<AllyTactic[]>(() => [
        this.store.allyTacticFor(this.pendingMemberId()),
    ]);

    /**
     * Why Switch is refused right now, or null. Computed from the SAME
     * guard the scene runs (`leaderSwitchRefusal`), so the greyed row and
     * the scene's refusal can never disagree.
     */
    protected readonly switchRefusal = computed(() => {
        const id = this.pendingMemberId();
        const allies = this.store.allyEntities();
        return leaderSwitchRefusal({
            candidates: allies.map(a => ({
                id: a.id,
                speciesName: a.speciesName,
                pokemonId: a.pokemonId,
                tile: a.position,
                fainted: a.stats.hp <= 0,
            })),
            allyId: id,
            dungeonActive: this.store.dungeonActive(),
            playerTurn: this.store.isPlayerTurn(),
            canSwitchLeader: this.store.canSwitchLeader(),
            locked: this.store.leaderSwitchLocked(),
        });
    });

    protected openParty(): void {
        this.pushMenu('party');
    }

    protected openMember(allyId: string): void {
        this.pendingMemberId.set(allyId);
        this.pushMenu('party-member');
    }

    protected openTactics(): void {
        this.pushMenu('tactics');
        // The cursor opens on the order the ally is already under.
        this.selectedIndex.set(Math.max(0, this.tactics.indexOf(this.tacticValues()[0])));
    }

    protected openAllyMoves(): void {
        this.pushMenu('ally-moves');
    }

    /**
     * The open ally's moves, one row each, in slot order, with its PP and
     * On / Off in the right column ("22/25 On"; #6037, partners spend PP).
     * The state is in words, and an Off or dry move is in the out-of-PP
     * red, never color alone: WCAG 1.4.1. Choosing a row flips that move. A
     * row is never refused: switching a move off (or a dry one back on) is
     * always allowed, every move included (then the ally makes the plain
     * regular attack). A slot with no PP data shows the word alone.
     */
    private readonly allyMoveRows = computed((): GroundOption[] => {
        const member = this.selectedMember();
        if (!member || member.isPlayer) return [];
        const off = this.store.allyMovesOffFor(member.id);
        const slots = member.moveSlots ?? [];
        const rows = member.moves.map((move, i) => {
            const isOff = off.includes(move);
            const state = this.t(allyMoveSwitchKey(isOff));
            const mark = this.linkGlyph(i, slots);
            const slot = slots[i];
            const pp =
                slot && Number.isFinite(slot.currentPp) && Number.isFinite(slot.maxPp)
                    ? { now: slot.currentPp, max: slot.maxPp }
                    : null;
            // On / Off is the state word, Off in the alert color (and an
            // empty PP column's own red), never color alone.
            const row = this.groundMoveRow(move, pp, member, state, isOff);
            return groundRow(move, () => this.toggleAllyMove(move), {
                move: row,
                mark: mark || undefined,
                // The partner's own chain bracket (owner 2026-12-06), in words
                // too: a glyph alone is not a name.
                ariaLabel: this.moveRowAria(row, {
                    states: [state],
                    chain: this.chainOf(i, slots),
                    rank: this.rankAria(slot),
                }),
                rank: slot ? (moveRankProgressFor(slot.name, slot.rankPoints) ?? undefined) : undefined,
            });
        });
        for (const extra of this.allyMoveArrangeRows()) {
            rows.push(
                extra === 'link'
                    ? groundRow(this.t('story.moves.link.open'), () => this.openLinkMoves(member.id))
                    : groundRow(this.t('story.moves.reorder.open'), () => this.openReorderMoves(member.id)),
            );
        }
        return rows;
    });

    /**
     * The rows under a partner's moves, as on the leader's Moves page: Link
     * moves and Reorder moves, each only when the partner has two moves to
     * arrange (owner 2026-12-06: partners hold and use links too).
     */
    private readonly allyMoveArrangeRows = computed((): ('link' | 'reorder')[] => {
        const count = this.selectedMember()?.moveSlots?.length ?? 0;
        if (count <= 1) return [];
        return BALANCE.linkedMovesEnabled ? ['link', 'reorder'] : ['reorder'];
    });

    /**
     * Flip one of the open ally's moves for its AI. Committed straight to
     * the store and logged, like a tactic; the page stays open so a player
     * can switch several, and Back/B is how they leave. No turn is spent.
     */
    protected toggleAllyMove(move: string): void {
        const allyId = this.pendingMemberId();
        if (!allyId) return;
        const off = !this.store.isAllyMoveOff(allyId, move);
        this.store.setAllyMoveOff(allyId, move, off);
        this.store.addMessage(off ? 'story.party.moves.set_off' : 'story.party.moves.set_on', {
            name: this.selectedMemberName(),
            move,
        });
        this.playSound('menuConfirm');
    }

    /**
     * `followCursor`: a keyboard or pad step IS choosing the order, the
     * radio-list read (a hover only moves the cursor; a click chooses).
     * Committed straight to the store — the menu stays open so the player
     * can compare, and Back/B is how you leave.
     */
    protected onTacticValues(values: AllyTactic[]): void {
        const tactic = values[0];
        const allyId = this.pendingMemberId();
        if (!tactic || !allyId) return;
        if (this.store.allyTacticFor(allyId) === tactic) return;
        this.store.setAllyTactic(allyId, tactic);
        // The tactic LABEL is a nested log line, not a resolved string: the
        // whole sentence has to re-translate together (doc 30 §1.7).
        this.store.addMessage('story.party.tactics.set', {
            name: this.selectedMemberName(),
            tactic: logLine(allyTacticLabelKey(tactic)),
        });
        this.playSound('menuConfirm');
    }

    /**
     * Hand the input to this ally. The scene owns the swap (sprite, camera,
     * HUD, Z-target — `switchDungeonLeader`); this only asks, and says why
     * when the answer is no.
     */
    protected doSwitchLeader(): void {
        const refusal = this.switchRefusal();
        if (refusal) {
            this.store.addMessage(leaderSwitchRefusalKey(refusal));
            this.playSound('menuCancel');
            return;
        }
        EventBus.emit(AppEvents.SWITCH_DUNGEON_LEADER, { allyId: this.pendingMemberId() });
        this.closeMenu();
    }

    protected selectMemberAction(action: MemberAction): void {
        switch (action) {
            case 'status': this.openMemberStatus(); break;
            case 'tactics': this.openTactics(); break;
            case 'moves': this.openAllyMoves(); break;
            case 'switch': this.doSwitchLeader(); break;
            case 'take': this.doTakeHeld(); break;
            case 'home': this.doSendHome(); break;
        }
    }

    /** Why Send home is refused right now, as the line that says so, or null. */
    private homeRefusalKey(): string | null {
        return this.store.dungeonActive() && this.store.isPlayerTurn() ? null : SEND_HOME_REFUSAL_KEYS['not-your-turn'];
    }

    /**
     * Send the open member home (owner, 2026-12-29), once the player has
     * confirmed: it cannot come back on this run, so the question opens on
     * the answer that keeps it. The scene owns the leaving and its refusals.
     */
    protected doSendHome(): void {
        const member = this.selectedMember();
        if (!member) return;
        const refusal = this.homeRefusalKey();
        if (refusal) {
            this.store.addMessage(refusal);
            this.playSound('menuCancel');
            return;
        }
        const name = entityName(member);
        this.closeMenu();
        void this.dialogService
            .confirm({
                title: this.t('story.party.home.title', { name }),
                body: this.t('story.party.home.body', { name }),
                ...(member.heldItem ? { note: this.t('story.party.home.holds', { item: this.getItemName(member.heldItem) }) } : {}),
                confirmLabel: this.t('story.party.home.action'),
                cancelLabel: this.t('story.party.home.keep'),
                defaultTo: 'cancel',
            })
            .then(go => {
                if (go) EventBus.emit(AppEvents.SEND_MEMBER_HOME, { allyId: member.id });
            })
            .catch(this.crashReports.reportRejection('dungeon/send-home-confirm'));
    }

    /**
     * Take the held item back into the bag (ticket #3111). A refusal is
     * answered here, in the log, and costs no turn; otherwise the engine
     * re-checks the same rule and spends the turn, like Give.
     */
    protected doTakeHeld(): void {
        const member = this.selectedMember();
        if (!member) return;
        const refusal = this.takeRefusal();
        if (refusal) {
            this.store.addMessage(this.takeRefusalLine(refusal));
            this.playSound('menuCancel');
            return;
        }
        this.actionService.submitAction({ type: 'takeItem', targetId: member.id });
        this.closeMenu();
    }

    protected openWiki(): void {
        this.readWiki(this.handbook.openJournal());
    }

    /**
     * The wiki opens over the menu, which keeps its page and its cursor, so
     * closing it comes back to the row it was opened from. It takes no turn
     * and holds none up: in a party the turn clock runs on while it is read
     * (owner, doc 101 §1 Q5).
     */
    private readWiki(reading: Promise<void>): void {
        this.playSound('menuConfirm');
        reading.catch(this.crashReports.reportRejection('dungeon-ground-menu: wiki'));
    }

    private openArrangeHud(): void {
        this.closeMenu();
        this.hudArrange.open();
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.openDialog(SETTINGS_DIALOG);
    }

    /**
     * Whether this run has a seed to share: an expedition in a registry
     * dungeon (`sharedSeedFor`). Free-roam debug has no run, so no seed.
     */
    protected readonly canShareSeed = computed(() => this.runService.isActive() && this.sharedSeed() !== null);

    private sharedSeed(): SharedSeed | null {
        return sharedSeedFor(
            this.runService,
            dungeon => dungeonName(key => this.t(key), dungeon),
            this.buildVersion.label(),
        );
    }

    /** Share seed: the run's seed, its expedition code and the versions. */
    protected openShareSeed(): void {
        const seed = this.sharedSeed();
        if (!seed) return;
        this.closeMenu();
        openShareSeed(this.dialogService, seed);
    }

    /**
     * The whole chat (owner 2026-12-22). It never opens under this menu, and
     * the store hears that the menu shut from an effect, so it is told now.
     */
    protected openChat(): void {
        this.closeMenu();
        this.store.setGroundMenuOpen(false);
        this.floorChat.openComposer();
    }

    /** Report a bug: by key, since the dialog is the settings feature's. */
    protected openIssueReport(): void {
        this.closeMenu();
        openIssueReport(this.dialogService);
    }

    /**
     * Status for the open party member (owner 2026-11-03: Status moved off
     * the top page into Party, "including online multiplayer with
     * friends"). The leader or one of this game's allies opens the Status
     * panel (doc 30 §3.1) on that body, through the opener the HUD rail
     * shares; an online teammate opens the co-op status screen, which is
     * fed from their own presence (HP, level, conditions) rather than from
     * the mirror this game keeps of them.
     */
    protected openMemberStatus(): void {
        const peer = this.pendingMemberId().startsWith(PEER_MEMBER_PREFIX);
        const member = this.selectedMember();
        this.closeMenu();
        if (peer) {
            openPartyStatus(this.dialogService);
            return;
        }
        if (!member) return;
        openStatusPanel(
            this.dialogService,
            member,
            this.store.currentWeather(),
            this.runService.naturalRegenRule(),
            floorBagItems(this.store.exclusiveTeam(), this.runService.floorBoosts(), member.id),
        );
    }

    /** Same screen and opener as the town Tab menu and the party rail. */
    protected openPartyStatus(): void {
        this.closeMenu();
        openPartyStatus(this.dialogService);
    }

    /**
     * Esc / pad B with the menu closed: take back the buffered action, if
     * there is one (co-op ticket 2026-10-06). Nothing is spent; the HUD
     * chip's live region and the combat log say it was canceled. False
     * when there was nothing to cancel, so the key keeps its usual job.
     * Every other input cancels it too (`BufferedActionCancel`, which hears
     * keys after this does, so Esc never both cancels and opens the menu).
     */
    private cancelBufferedAction(): boolean {
        if (!this.actionService.cancelBuffered()) return false;
        this.playSound('menuCancel');
        return true;
    }

    /**
     * Ask the staircase's question again. The menu closes FIRST: the
     * question is a dialog of its own, and the engine asks it only at the
     * leader's open prompt, which this menu sits over. No turn is spent.
     */
    protected doStairs(): void {
        this.closeMenu();
        this.actionService.offerStairs();
    }

    protected doFish(): void {
        this.closeMenu();
        this.actionService.submitAction({ type: 'fish' });
    }

    /**
     * Park the run on the expedition board and head home (doc 05 §4), after
     * saying what a park keeps (owner ruling 2026-12-09/10): nothing gained
     * on this floor, so the prompt names what would stay behind and opens on
     * the answer that costs nothing when anything would, and the wallet, which
     * stays with the run (owner 2026-12-27). A tutorial run, a
     * dojo bout and a spar take the row too, and none of them parks, so they
     * leave as before, unasked.
     */
    protected doRest(): void {
        this.closeMenu();
        if (this.runService.isTutorial() || this.runService.isDojo()) {
            EventBus.emit(AppEvents.SUSPEND_RUN, {});
            return;
        }
        // A seeded run never parks (doc 87 §4.1): the row gives the attempt
        // up, so it asks first, and opens on the answer that keeps playing.
        // The week's rewarded attempt keeps the seals it banked (§10.2).
        if (this.runService.isSeeded?.()) {
            void this.dialogService
                .confirm({
                    title: this.t('dungeon.seeded.give-up.title'),
                    body: this.t(this.runService.seededPays?.() ? 'dungeon.seeded.give-up.body_rewarded' : 'dungeon.seeded.give-up.body'),
                    confirmLabel: this.t('dungeon.seeded.give-up.yes'),
                    cancelLabel: this.t('dungeon.seeded.give-up.no'),
                    defaultTo: 'cancel',
                })
                .then(go => {
                    if (go) EventBus.emit(AppEvents.SUSPEND_RUN, {});
                })
                .catch(this.crashReports.reportRejection('dungeon/seeded-give-up-confirm'));
            return;
        }
        const player = this.store.playerEntity();
        // A teammate's mirror is never in the store's entities
        // (`snapshotEntities`), so these are this player's own team
        const holders = [...(player ? [player] : []), ...this.store.allyEntities()]
            .map(member => ({ rosterId: member.id, heldItem: member.heldItem ?? null }));
        const { leftBehind } = dropFloorGains(this.store.floorArrivalItems(), this.store.inventory(), holders);
        const items = leftBehind
            .map(({ itemKey, count }) => {
                const name = this.getItemName(itemKey);
                return count > 1 ? `${name} ×${count}` : name;
            })
            .join(', ');
        const poke = this.walletPoke();
        const note = [
            ...(poke > 0 ? [this.t('dungeon.hud.rest.poke', { money: String(poke) })] : []),
            ...(items ? [this.t('dungeon.hud.rest.left', { items })] : []),
        ].join(' ');
        void this.dialogService
            .confirm({
                title: this.t('dungeon.hud.rest.title'),
                body: this.t('dungeon.hud.rest.body'),
                ...(note ? { note } : {}),
                confirmLabel: this.t('dungeon.hud.rest.yes'),
                cancelLabel: this.t('dungeon.hud.rest.no'),
                defaultTo: items ? 'cancel' : 'confirm',
            })
            .then(go => {
                if (go) EventBus.emit(AppEvents.SUSPEND_RUN, {});
            })
            .catch(this.crashReports.reportRejection('dungeon/rest-confirm'));
    }

    protected selectMove(moveName: string): void {
        // Room-wide moves catch teammates too (canon) — ask first, but only
        // when someone is actually standing in the blast, once a run, and
        // only with the warning on (FriendlyFireGuardService).
        const slot = this.moveSlots().find(s => s.name === moveName);
        const inBlast = slot?.alliesInBlast ?? 0;
        if (this.friendlyFire.shouldAsk(inBlast)) {
            this.closeMenu();
            void this.friendlyFire.confirm(moveName, inBlast).then(go => {
                if (go) this.actionService.submitAction({ type: 'attack', moveName });
            });
            return;
        }
        this.actionService.submitAction({ type: 'attack', moveName });
        this.closeMenu();
    }

    /**
     * Picking a bag item opens its Use / Give / Throw submenu — by SLOT
     * index, since one item id can own several stacks now (doc 30 §1.4).
     * A stuck slot opens nothing and says why in the message log, which is
     * the same channel the engine refuses on.
     */
    protected selectItem(index: number): void {
        const item = this.inventoryItems()[index];
        if (!item) return;
        // Choosing for an empty quick slot: any stack, a stuck one too
        const choosing = this.choosingSlot();
        if (choosing !== null) {
            this.fillChosenSlot(choosing, item.itemKey);
            return;
        }
        if (item.sticky) {
            this.store.addMessage(this.stickyRefusal(item.itemKey));
            return;
        }
        this.openItemActions(item.itemKey, 'bag', index);
    }

    /** A row of the Items page pressed: a held item's own page, or the stack's. */
    protected selectRow(row: number): void {
        const held = this.listedHeld()[row];
        if (held?.heldBy) this.openHeldItem(held.heldBy.id, held.itemKey);
        else this.selectItem(row - this.listedHeld().length);
    }

    /**
     * An item a team member holds, from the Items page: its own page, with
     * the Take the member's page has (`doTakeHeld`, one rule and one engine
     * action, a turn like Give). One stuck on answers in the log, as a stuck
     * stack's row does.
     */
    private openHeldItem(memberId: string, itemKey: string): void {
        this.pendingMemberId.set(memberId);
        if (this.takeRefusal() === 'stuck') {
            this.store.addMessage(this.takeRefusalLine('stuck'));
            this.playSound('menuCancel');
            return;
        }
        this.pendingItemKey.set(itemKey);
        this.pushMenu('held-item');
    }

    /**
     * The ONE item action list, the bag's and a quick slot's (`itemActions`).
     * From the bag it is a submenu (Back returns to the stack, the cursor on
     * the first row, as it always was). From a quick slot it is the first
     * page (Back closes to the floor), and the cursor starts on the default
     * action, Use, or Throw for throw-only ammunition, which has no Use, so
     * the quick path is two presses.
     */
    private openItemActions(itemKey: string, from: 'bag' | 'slot', bagIndex: number): void {
        this.pendingItemKey.set(itemKey);
        this.pendingBagIndex = bagIndex;
        if (from === 'bag') {
            this.pushMenu('item-action');
            return;
        }
        this.menuState.set('item-action');
        this.playSound('menuConfirm');
        const preferred = defaultBagAction(getItemDef(itemKey));
        this.selectedIndex.set(Math.max(0, this.itemActions().indexOf(preferred)));
    }

    protected selectItemAction(action: ItemAction): void {
        switch (action) {
            case 'Use': this.useSelectedItem(); break;
            case 'Give': this.openGiveTargets(); break;
            case 'Throw': this.throwPending(); break;
            case 'Place': this.placePending(); break;
            case 'Sell': this.sellSelectedItem(); break;
            case 'Quick': this.openQuickSlotPicker(); break;
            case 'Wiki': this.openMoveWiki(); break;
        }
    }

    /** What a TM teaches, in the wiki. The disc's own page stays under it. */
    private openMoveWiki(): void {
        const move = bagTmFacts(this.pendingItemKey())?.move;
        if (move) this.readWiki(this.handbook.openMove(move));
    }

    // ─── Quick slots (#6105, doc 69 D13) ───

    /**
     * "Quick slot…": the picker page, the cursor on the slot this item is
     * in, else the first empty one, else the first.
     */
    private openQuickSlotPicker(): void {
        const slots = this.quickSlots.slots();
        const at = slots.indexOf(this.pendingItemKey());
        const empty = slots.indexOf(null);
        this.pushMenu('quick-slot');
        this.selectedIndex.set(at >= 0 ? at : Math.max(0, empty));
    }

    /** A picker row: the item into slot `slot` (moved there if it sat in another), said, and back to its actions. */
    private putInQuickSlot(slot: number): void {
        const itemKey = this.pendingItemKey();
        void this.quickSlots.assign(slot, itemKey);
        this.sayQuickSlot('dungeon.hud.menu.quick_assigned', itemKey, slot);
        this.leaveQuickSlotPicker();
    }

    /** "Remove from slot n": the slot emptied, said, and back to the item's actions. */
    private removeFromQuickSlot(slot: number): void {
        void this.quickSlots.clear(slot);
        this.sayQuickSlot('dungeon.hud.menu.quick_removed', this.pendingItemKey(), slot);
        this.leaveQuickSlotPicker();
    }

    private sayQuickSlot(key: string, itemKey: string, slot: number): void {
        this.playSound('menuConfirm');
        this.announcer.announce(this.t(key, { item: this.getItemName(itemKey), slot: slot + 1 }));
    }

    /** Back to the item's action list, the cursor on "Quick slot…" (the question is answered). */
    private leaveQuickSlotPicker(): void {
        const previous = this.returnStack.pop();
        if (!previous) {
            this.closeMenu();
            return;
        }
        this.menuState.set(previous.state);
        this.selectedIndex.set(previous.index);
    }

    /** The Items page's pick in "choose for slot n" mode: in it goes, and the menu closes to the floor. */
    private fillChosenSlot(slot: number, itemKey: string): void {
        void this.quickSlots.assign(slot, itemKey);
        const back = this.quickReturn;
        this.returnStack.length = 0;
        this.quickReturn = null;
        this.choosingSlot.set(null);
        this.menuState.set('closed');
        this.sayQuickSlot('dungeon.hud.menu.quick_assigned', itemKey, slot);
        back?.();
    }

    /**
     * Use — and for the items that HAVE a target, ask who first (owner,
     * 2026-09-21; the revive list folded in 2026-09-22).
     *
     * Two reasons to open the one picker, and the thresholds differ because
     * the lists mean different things:
     *
     * - a per-Pokémon item with more than ONE member to pick. Skipped at one
     *   row, which is every solo run: a one-row menu is not a choice, and Use
     *   is the most pressed action in the game. With a partner along it costs
     *   exactly one extra confirm, because the leader is row 0 and `pushMenu`
     *   lands the cursor there.
     * - a reviving item with ANY teammate down (doc 10 §5). No skip at one
     *   row: the seed's ordinary meaning is "keep it for my own KO", so
     *   spending it on somebody else is always a deliberate pick. With nobody
     *   down it stays the old refusal line ("it activates when a team member
     *   faints"), which is the honest answer in solo and on a floor where
     *   everyone is standing.
     */
    protected useSelectedItem(): void {
        if (!this.itemActions().includes('Use')) return;
        const def = getItemDef(this.pendingItemKey());
        if (def && this.pendingItemRevives()) {
            if (this.useTargets().length > 0) {
                this.openUseTargets(null);
                return;
            }
        } else if (def && itemNeedsPartyTarget(def) && this.targetMembers().length > 1) {
            // The bag face's TM, not the item's own effect (doc 06 §3.12): a
            // lookalike asks what its counterpart asks, all the way down.
            const face = bagFace(def).effect;
            this.openUseTargets(face.kind === 'teach-move' ? face.move : null);
            return;
        }
        // No "who?" to ask — but an Elixir still has a "which move?" to ask,
        // and a solo run is exactly where the old automatic pick spent the
        // drink on whatever slot happened to be first.
        if (this.openRestoreMove(null)) return;
        this.actionService.submitAction({ type: 'useItem', itemKey: this.pendingItemKey(), ...this.pickedStack() });
        this.closeMenu();
    }

    private openUseTargets(tmMove: string | null): void {
        this.tmLearnable.set({});
        this.pushMenu('use-target');
        // A PP item opens on whoever needs it most (#6373 option B); every
        // other item keeps the leader on row 0. The rows are the members, in
        // order (`partyTargetRows`), so the index is the row's.
        // A Mix Elixir opens where the Max Elixir it wears would (`bagFace`).
        const def = getItemDef(this.pendingItemKey());
        if (def && bagFace(def).effect.kind === 'restore-pp') {
            this.selectedIndex.set(emptiestMemberIndex(this.targetMembers()));
        }
        this.tmProbe = tmMove ? this.loadLearnability(tmMove) : Promise.resolve();
    }

    /** Ask the dex, once per member, whether it can be taught this TM. */
    private async loadLearnability(move: string): Promise<void> {
        const members = this.targetMembers();
        const answers = await Promise.all(
            members.map(async member =>
                [member.id, await canLearnMove(member.name, move)] as const,
            ),
        );
        // Dropped if the player has already backed out of the picker — a
        // late answer must not re-grey rows for the NEXT item opened.
        if (this.menuState() !== 'use-target') return;
        this.tmLearnable.set(Object.fromEntries(answers));
    }

    /**
     * Commit the pick. A refused row says why in the message log rather than
     * costing a turn — the same idiom `giveToTarget` uses for a stuck holder,
     * and the reason is the row's OWN fact, so the line a player reads in the
     * log is the line they read in the menu.
     *
     * The one place the two row flavours part ways: a body rides
     * `targetPeerId` and is spent host-ordered on its owner's client (doc 10
     * §5), a party member rides `targetId` into the engine's effect executor.
     * Body rows are never `disabled`, so the refusal above is the party
     * list's alone.
     */
    protected useOnTarget(targetId: string): void {
        const row = this.useTargets().find(candidate => candidate.id === targetId);
        if (!row) return;
        if (row.disabled) {
            this.store.addMessage(
                logLine('story.bag.target.refused', {
                    name: row.name,
                    reason: row.fact,
                }),
            );
            this.playSound('menuCancel');
            return;
        }
        // A party member who is about to drink an Elixir gets the second
        // question before anything commits; a body never does — a fallen
        // teammate is revived on their own client, where their moves are.
        if (!row.peerId && this.openRestoreMove(targetId)) return;
        this.actionService.submitAction({
            type: 'useItem',
            itemKey: this.pendingItemKey(),
            ...this.pickedStack(),
            ...(row.peerId ? { targetPeerId: row.peerId } : { targetId }),
        });
        this.closeMenu();
    }

    /**
     * Open "Restore which move?" for `targetId` (null = the leader), and say
     * whether it opened — the caller commits the use when it did not.
     *
     * Two items decline it: anything that is not a single-move PP item, and a
     * Pokémon with no move slots to show. A target whose moves are all FULL
     * still opens it: every row says "PP already full" in its own words, which
     * is the answer the player came for, and it is one Escape away — where a
     * silent commit would have spent the turn to print one line.
     */
    private openRestoreMove(targetId: string | null): boolean {
        if (!itemRestoresOneMove(getItemDef(this.pendingItemKey()))) return false;
        this.restoreTargetId.set(targetId);
        if (this.restoreRows().length === 0) return false;
        this.pushMenu('restore-move');
        // On the emptiest move, not row 0 (#6373 option B): the slot the
        // drink most likely wants, still one press from being spent.
        this.selectedIndex.set(emptiestMoveIndex(this.restoreTargetSlots()));
        return true;
    }

    /**
     * Commit the use, on this move. The chosen slot rides the action rather
     * than being asked for while the turn resolves, so item use stays ONE
     * committed action for turn order; the engine re-checks the slot and keeps
     * the item if it has filled up in the meantime.
     */
    protected restoreMove(moveName: string): void {
        const row = this.restoreRows().find(candidate => candidate.name === moveName);
        if (!row) return;
        if (row.disabled) {
            // Refused in the same channel — and with the row's OWN fact — as a
            // refused target row, rather than costing a turn to say it.
            this.store.addMessage(
                logLine('story.bag.target.refused', { name: row.name, reason: row.fact }),
            );
            this.playSound('menuCancel');
            return;
        }
        const targetId = this.restoreTargetId();
        this.actionService.submitAction({
            type: 'useItem',
            itemKey: this.pendingItemKey(),
            ...this.pickedStack(),
            ...(targetId ? { targetId } : {}),
            targetMove: moveName,
        });
        this.closeMenu();
    }

    protected openGiveTargets(): void {
        this.pushMenu('give-target');
    }

    protected giveToTarget(targetId: string): void {
        // A stuck holder has nothing to swap out (doc 30 §1.4). Refused here
        // as well as in the engine so the menu says why in the same channel
        // every other sticky refusal uses, instead of costing a turn.
        const target = this.giveTargets().find(m => m.id === targetId);
        if (target?.stuck) {
            this.store.addMessage(this.stuckHeldRefusal(target.name, target.heldKey ?? ''));
            return;
        }
        this.actionService.submitAction({
            type: 'giveItem',
            itemKey: this.pendingItemKey(),
            ...this.pickedStack(),
            targetId,
        });
        this.closeMenu();
    }

    /** Standing on a live Kecleon carpet — the only place Sell exists. */
    protected readonly canSell = computed(
        () => this.store.onShopCarpet() && !this.store.shopHostile(),
    );

    protected sellSelectedItem(): void {
        if (!this.canSell()) return;
        this.actionService.submitAction({ type: 'sellItem', itemKey: this.pendingItemKey(), ...this.pickedStack() });
        this.closeMenu();
    }

    protected openThrow(): void {
        if (this.store.inventory().length === 0) return;
        this.pushMenu('throw');
    }

    /**
     * The Items page's Sort (doc 85 §9 Q1, owner 2026-12-06): the run bag by
     * category, then registry order, in one store write
     * (`DungeonTurnStore.sortInventory`). Free: no turn, and nothing on the
     * wire, since every item action names an `itemKey` (its `bagIndex` is
     * local, and checked against the item when it is spent). The
     * cursor stays on the stack it was on, wherever that lands, and keeps
     * DOM focus in the list; a bag already in order says so instead.
     */
    sortBag(): void {
        if (this.menuState() !== 'items') return;
        const list = this.itemList();
        // A held item under the cursor stays where it is: Sort is the bag's.
        const under = this.inventoryItems()[(list?.cursor() ?? 0) - this.listedHeld().length];
        const sorted = this.store.sortInventory();
        if (sorted && list && under) {
            const at = this.store.inventory().indexOf(under);
            if (at >= 0) list.moveTo(this.rowOfStack(at));
        }
        this.playSound(sorted ? 'menuConfirm' : 'menuSelect');
        this.announcer.announce(this.t(sorted ? 'story.bag.sort.done' : 'story.bag.sort.already'));
    }

    /** Throw the stack at a bag slot (the Throw list). */
    protected throwSlot(index: number): void {
        const item = this.inventoryItems()[index];
        if (!item) return;
        if (item.sticky) {
            this.store.addMessage(this.stickyRefusal(item.itemKey));
            return;
        }
        this.throwItem(item.itemKey, this.stackChoice(item.itemKey, index));
    }

    /** Throw whatever the item-action submenu is open on. */
    protected throwPending(): void {
        this.throwItem(this.pendingItemKey(), this.stackChoice(this.pendingItemKey(), this.pendingBagIndex));
    }

    /**
     * Place whatever the item-action submenu is open on, on the leader's own
     * tile: the stack the player picked when the item has several (#3095).
     * The engine owns the refusals (`place-item.ts`: the stairs, an item
     * already there), says them in the log and re-prompts without spending
     * the turn, so the menu can close either way.
     */
    protected placePending(): void {
        this.actionService.submitAction({ type: 'placeItem', itemKey: this.pendingItemKey(), ...this.pickedStack() });
        this.closeMenu();
    }

    private throwItem(itemKey: string, bagIndex: number | undefined): void {
        this.actionService.submitAction({
            type: 'throwItem',
            itemKey,
            ...(bagIndex === undefined ? {} : { bagIndex }),
        });
        this.closeMenu();
    }

    /** The picked stack for the item-action submenu's action, when it is a choice. */
    private pickedStack(): { bagIndex?: number } {
        const bagIndex = this.stackChoice(this.pendingItemKey(), this.pendingBagIndex);
        return bagIndex === undefined ? {} : { bagIndex };
    }

    /**
     * `index` when it names one of SEVERAL stacks of the item, else
     * undefined: with one stack there is nothing to choose between, and the
     * action stays the plain item action it always was.
     */
    private stackChoice(itemKey: string, index: number | undefined): number | undefined {
        if (index === undefined) return undefined;
        const bag = this.inventoryItems();
        if (bag[index]?.itemKey !== itemKey) return undefined;
        return bag.filter(stack => stack.itemKey === itemKey).length > 1 ? index : undefined;
    }

    /**
     * Screen-reader label: the name, the count, whether it's stuck, whether
     * it works from the bag, and the quick slot it is in ("Oran Berry, 3,
     * in quick slot 2"). An item a team member holds says who instead.
     */
    protected itemAriaLabel(item: BagListRow): string {
        if (item.heldBy) {
            const held = `${this.getItemName(item.itemKey)}, ${this.t(BAG_ROW_KEYS.heldBy, { name: item.heldBy.name })}`;
            return item.sticky ? `${held}, ${this.stickyMark()}` : held;
        }
        const base = `${this.getItemName(item.itemKey)}, ${item.count}`;
        const stuck = item.sticky ? `${base}, ${this.stickyMark()}` : base;
        const marked = this.isExclusive(item.itemKey) ? `${stuck}, ${this.exclusiveMark()}` : stuck;
        const slot = this.quickSlotOf(item.itemKey);
        return slot === null ? marked : `${marked}, ${this.t('dungeon.hud.menu.quick_mark_aria', { slot })}`;
    }

    /** An exclusive item (doc 88 §3): it works from the bag, and its row says so. */
    protected isExclusive(itemKey: string): boolean {
        return isExclusiveItem(itemKey);
    }

    /** The "works from the bag" marker's word. */
    protected exclusiveMark(): string {
        return this.t(EXCLUSIVE_BAG_KEYS.marker);
    }

    /**
     * "Helps: …" for an exclusive item (doc 88 §6): the team members the bag
     * hook reaches (`store.exclusiveTeam`, which the engine publishes) that
     * the item helps, by the hook's own test, named as the party list names
     * them. In a dojo bout the hook is off and the line says it helps nobody.
     */
    private exclusiveHelps(itemKey: string): string {
        const team = this.store.exclusiveTeam();
        const bodies = new Map(this.store.entities().map(entity => [entity.id, entity]));
        const names = teamHelpedBy(itemKey, team.members, team.set).flatMap(member => {
            const body = bodies.get(member.id);
            return body ? [entityName(body)] : [];
        });
        return exclusiveHelpsLine(names, (key, params) => this.t(key, params), documentLocale(this.doc));
    }

    /** Which quick slot (1-based) holds `itemKey`, or null (an item holds one slot at most). */
    protected quickSlotOf(itemKey: string): number | null {
        const at = this.quickSlots.slots().indexOf(itemKey);
        return at === -1 ? null : at + 1;
    }

    /** One word for the sticky state, shown beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.t('story.bag.sticky.marker');
    }

    private stickyRefusal(itemKey: string): LogLine {
        return logLine('story.bag.sticky.blocked', { item: itemNameLine(itemKey) });
    }

    /** Why a HELD item won't come off — the other half of doc 30 §1.4. */
    private stuckHeldRefusal(pokemon: string, itemKey: string): LogLine {
        return logLine('story.bag.sticky.heldBlocked', {
            item: itemNameLine(itemKey),
            pokemon,
        });
    }

    /** In-battle mega evolution (2026-07-16): costs the turn, transforms live. */
    protected doMegaEvolve(): void {
        const mega = this.megaOffer();
        if (!mega) return;
        // A Primal's orb rides along for the queued-action chip's words.
        this.actionService.submitAction({ type: 'megaEvolve', ...(isPrimalForme(mega.forme) ? { itemKey: mega.stoneId } : {}) });
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.returnStack.length = 0;
        this.browseRestore.set(null);
        this.quickReturn = null;
        this.choosingSlot.set(null);
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    /**
     * The player backed out of the menu (Back from its first page, START or
     * Escape again, the backdrop) rather than acting: closed, and focus goes
     * back to the quick slot that opened it, when one did.
     */
    protected dismissMenu(): void {
        const back = this.quickReturn;
        this.closeMenu();
        back?.();
    }

    protected getItemName(itemKey: string): string {
        return itemNameText(itemKey, (key, params) => this.t(key, params));
    }

    private navigateUp(): void {
        if (this.menuState() === 'reorder-moves') {
            this.reorderList()?.press('up');
            return;
        }
        if (this.menuState() === 'items' || this.menuState() === 'throw') {
            const list = this.itemList();
            if (list) {
                list.moveCursor(-1);
                return;
            }
        }
        if (this.menuState() === 'tactics') {
            this.forwardToRowList('ArrowUp');
            return;
        }
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() - 1 + max) % max);
        this.playSound('menuSelect');
    }

    private navigateDown(): void {
        if (this.menuState() === 'reorder-moves') {
            this.reorderList()?.press('down');
            return;
        }
        if (this.menuState() === 'items' || this.menuState() === 'throw') {
            const list = this.itemList();
            if (list) {
                list.moveCursor(1);
                return;
            }
        }
        if (this.menuState() === 'tactics') {
            this.forwardToRowList('ArrowDown');
            return;
        }
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() + 1) % max);
        this.playSound('menuSelect');
    }

    private currentIndex(): number {
        return this.menuState() === 'items' || this.menuState() === 'throw'
            ? this.itemList()?.cursor() ?? this.selectedIndex()
            : this.selectedIndex();
    }

    private confirmSelection(): void {
        const state = this.menuState();
        const idx = this.currentIndex();

        switch (state) {
            case 'tactics':
                // A step already chose the order (followCursor) — confirming
                // means "done here".
                this.goBack();
                break;
            case 'items':
                this.selectRow(idx);
                break;
            case 'throw':
                this.throwSlot(idx);
                break;
            case 'reorder-moves':
                // Pick the cursor's move up, or put it down.
                this.reorderList()?.confirm();
                break;
            default: {
                // The row's own action, the one its click runs. A disabled
                // row (an empty bag's Items, a move out of PP) does nothing;
                // a refused one answers with its reason.
                const row = this.rows()[idx];
                if (row && !row.disabled) row.value?.run();
            }
        }
    }

    protected goBack(): void {
        const previous = this.returnStack.pop();
        if (!previous || this.menuState() === 'main') {
            this.dismissMenu();
            return;
        }
        this.menuState.set(previous.state);
        // Restore the cursor to the entry we entered from — clamped in
        // case the list shrank (an item was consumed) in the meantime
        const max = this.getItemCount();
        this.selectedIndex.set(Math.max(0, Math.min(previous.index, max - 1)));
        if (previous.state === 'items' || previous.state === 'throw') {
            this.browseRestore.set(previous.index);
        }
        this.playSound('menuCancel');
    }

    private getItemCount(): number {
        const state = this.menuState();
        if (state === 'items' || state === 'throw') return this.bagRows().length;
        return this.rows().length;
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}

/**
 * The left stick as one of four directions, or null inside the threshold.
 * The dominant axis wins: a thumbstick is never exactly on an axis.
 */
function stickDirection(x: number, y: number): MenuDirection | null {
    if (Math.max(Math.abs(x), Math.abs(y)) < BALANCE.groundMenuStickThreshold) return null;
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
    return y > 0 ? 'down' : 'up';
}
