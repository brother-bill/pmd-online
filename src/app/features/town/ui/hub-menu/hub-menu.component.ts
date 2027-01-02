import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGameCountComponent, LibGamepadService, LibGamepadButton, LibKeyActivation } from '@singularity/ngx-ui';
import { SaveService } from '../../../../core/services/save/save.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { HANDBOOK } from '../../../../core/services/handbook/handbook';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { SETTINGS_DIALOG } from '../../../../core/dialogs/settings.dialog';
import { FRIENDS_DIALOG } from '../../../../core/dialogs/friends.dialog';
import { openIssueReport } from '../../../../core/dialogs/issue-report.dialog';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { openStatusPanel } from '../../../dungeon/ui/dialog/status-panel-dialog/status-panel-dialog.component';
import { openWorldRoster } from '../../../multiplayer/ui/dialog/world-roster/world-roster-dialog.component';
import { openTeamNameDialog } from '../dialog/team-name-dialog/team-name-dialog.component';
import { openTownItemUse } from '../dialog/town-item-use-dialog/town-item-use-dialog.component';
import { isTownGiveable, isTownUsable } from '../../services/item-use/town-item-use';
import { zosmaShown } from '../../../restaurant/ui/dialog/zosma-row/zosma-row-view';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { WorldMapService } from '../../services/world-map.service';
import { TownTravelService, type TownTravelRow } from '../../services/town-travel.service';
import { travelStopDetailKey, travelStopNameKey, type TownTravelId } from '../../config/town-travel';
import { worldRoomCounts } from '../../../multiplayer/lib/world-room-population';
import { AssetGalleryService } from '../../../dev-tools/services/gallery/asset-gallery.service';
import { WorldConfigService } from '../../../multiplayer/services/world-config.service';
import { rosterStatusSubject } from '../../../dungeon/lib/status/describe-status';
import { describeItem, isExclusiveItem } from '../../../../shared/config/item-registry';
import { CARRIED_EGG } from '../../../../core/services/town-ledger/carried-egg';
import { exclusiveBagEntries, type EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';
import {
    EXCLUSIVE_BAG_KEYS,
    exclusiveHelpsLine,
    teamHelpedBy,
} from '../../../../shared/lib/items/exclusive-team-helps';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import { entryMoveUser, getPMDMove, moveRankAria, moveRankKey, moveRankPointsOf, moveRankProgressFor } from '../../../../shared/lib/pokemon-data';
import type { MoveRankProgress } from '../../../../shared/lib/pokemon-data';
import { MoveRankMeterComponent } from '../../../../shared/components/move-rank/move-rank-meter.component';
import { BagRowComponent } from '../../../../shared/components/bag-row/bag-row.component';
import { ItemBoxComponent } from '../../../../shared/components/bag-row/item-box.component';
import { MoveBoxComponent } from '../../../../shared/components/move-box/move-box.component';
import { MoveColumnsDirective } from '../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../shared/components/move-row/move-row.component';
import {
    moveRowAriaLabel,
    moveRowFacts,
    type MoveRowChain,
    type MoveRowFacts,
    type MoveRowPp,
} from '../../../../shared/components/move-row/move-row-label';
import { BAG_ROW_KEYS, bagRowAriaLabel, bagTmFacts, tmLearnersSentence } from '../../../../shared/components/bag-row/bag-row-label';
import { learnerNamesOf, tmLearners, type TmLearners } from '../../lib/tm-learners';
import { chainGlyph, normalizeMoveLinks, rankForRp } from '../../../dungeon/lib/progression';
import { bagLimitNote } from '../../../../shared/lib/items/bag-limit-note';
import { rowSlotsUsed, type SlotRow } from '../../../../shared/lib/items/item-stacking';
import { isBagSorted, sortBagRows } from '../../../../shared/lib/items/bag-sort';
import { BagSortButtonComponent } from '../../../../shared/components/bag-sort-button/bag-sort-button.component';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { BAG_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { RestingPointer } from '../../../../shared/lib/input/resting-pointer';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { BALANCE } from '../../../../shared/config/balance.config';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { RankBadgeComponent } from '../../../../shared/components/rank-badge/rank-badge.component';
import { PokePurseComponent } from '../../../../shared/components/poke-purse/poke-purse.component';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import type { RankBadgeView } from '../../../../shared/config/rank.config';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PORTRAIT_FILL_SCENES } from '../../../../core/components/phaser-game/game-aspect';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { sceneEscOpensMenu, sceneHasHubMenu } from '../../../../shared/config/scene-registry';
import { portraitOf } from '../../../../shared/lib/portraits/species-portrait';
import type { BagHolder } from '../../../../shared/components/bag-row/bag-holder.component';
import { HeldItemService, type HeldItemOutcome } from '../../../dungeon/services/held-item/held-item.service';
import { DEFAULT_TEAM_NAME } from '../../../../shared/lib/team/team-name';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';

/** What a Moves page row hands `app-move-row` (doc 85 §3), and where the move sits in a chain. */
interface HubMoveRow extends MoveRowFacts {
    /** The leader's PP as the save has it, full where it has none. */
    pp: MoveRowPp;
    /** The chain bracket drawn outside the row, or '' for a move in no chain. */
    bracket: string;
    /** The same bracket in words, for the row's name. */
    chain: MoveRowChain;
}

/** One browsable entry — a bag item or a leader move (doc 29 §7b). */
interface MenuEntry {
    /** The row's own id: a move, a bag stack's item id, or `held:` and the holder's roster id. */
    key: string;
    /** The Bag's rows: the item, whoever has it. */
    itemId?: string;
    /** An item a party member holds (owner 2026-12-24): whose, and how the row draws them. */
    held?: { member: PmdRosterEntry; holder: BagHolder; stuck: boolean };
    label: string;
    /** A move's row; none for an item. */
    move?: HubMoveRow;
    /** A bag stack's count, drawn by its bag row (doc 85 §4). */
    count?: number;
    /** A bag item town can use or give (`isTownUsable`): the row's Usable marker. */
    townUse?: boolean;
    /** A move's rank chip and exp bar (doc 87 §7); none for an item or a move that does not rank. */
    rank?: MoveRankProgress;
    /** An exclusive item (doc 88 §6): its row's name says "works from the bag", as its marker does. */
    exclusive?: boolean;
}

/**
 * Which page is up. `items` and `moves` are the windowed browse pages (one
 * cursor list); `main`, `team`, `online` and `friends` are short fixed pages
 * of buttons driven by `selectedIndex`, which wrap.
 */
type MenuState = 'closed' | 'main' | 'items' | 'moves' | 'team' | 'travel' | 'online' | 'friends';

/** Each menu's item box id, so two menus on one page never share one. */
let nextItemBoxId = 0;
/** Each menu's move box id, likewise. */
let nextMoveBoxId = 0;

/** Gamepad actions — hub-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'hubMenuToggle',
    UP: 'hubMenuUp',
    DOWN: 'hubMenuDown',
    CONFIRM: 'hubMenuConfirm',
    BACK: 'hubMenuBack',
    /** The Bag page's Sort (`bag.sort`, doc 85 §9 Q1): the bound buttons, Y by default. */
    SORT: 'hubMenuSort',
} as const;

/**
 * The main page's rows, in order. Skip is there only while the tutorial can
 * be skipped, so the rows are indexed by key, never by a number that would
 * shift under it.
 */
const MAIN_ROWS = ['bag', 'team', 'travel', 'online', 'friends', 'wiki', 'settings', 'devTools', 'skip'] as const;
type MainRow = (typeof MAIN_ROWS)[number];

/**
 * The Team page's rows after the party, in order (owner 2026-12-06): the
 * leader's Moves (a browse page whose Back lands here) and the rename. The
 * Team Log is not one of them since 2026-12-10 (owner: "remove the team log
 * from the settings menu and just make it the guild"): it is the Guild's,
 * the left notice board in the Guild Hall, and its footer is where the last
 * expedition's log opens.
 */
const TEAM_ROWS = ['moves', 'rename'] as const;
type TeamRow = (typeof TEAM_ROWS)[number];

/**
 * The Friends page's rows, in order: Your card (#4561, the player card other
 * players see of you, with its Edit look; owner 2026-12-06 moved it here from
 * Team), then the friends list. Your card is there only where the map
 * registered a way to open it (`HubMenuService.canOpenOwnCard`); without it
 * the page would be one row, so the Friends row opens the list itself.
 */
const FRIENDS_ROWS = ['card', 'list'] as const;
type FriendsRow = (typeof FRIENDS_ROWS)[number];

/**
 * The Zosma & Reports page's rows, in order (keyed `online` inside: the
 * row's old name). Zosma is there only while a world is configured and the
 * beta gate has not shut it (`zosmaShown`), and Report a bug (the issue
 * report, `ISSUE_REPORT_DIALOG`) only in a build with a server
 * (`ONLINE_FEATURES`), since a report is sent to api-time. With both it is
 * a page; with one the main row is named after that row and opens it; with
 * neither the main row is not listed (`mainRows`). The Connection row that
 * headed it went on 2026-12-17 (owner, #6979): the report already carries
 * the connection diagnostics, and the live party view stays in a dungeon.
 */
const ONLINE_ROWS = ['zosma', 'bug'] as const;
type OnlineRow = (typeof ONLINE_ROWS)[number];

/**
 * The main-page row each sub-page was opened from — where Back lands. Moves
 * is not here: it opens from the Team page, and Back lands on its row there
 * (`goBack`).
 */
const PAGE_ORIGIN: Partial<Record<MenuState, MainRow>> = {
    items: 'bag',
    team: 'team',
    travel: 'travel',
    online: 'online',
    friends: 'friends',
};

/**
 * The town menu (doc 08, once called the Tab menu): the dungeon ground menu's sibling for the town.
 * Bag and moves are browsable with live Info text; moves are usable (the
 * leader flourishes the animation, replicated to the party) but items are
 * not — eating and throwing stay dungeon verbs.
 *
 * ## Six rows, and the Register is not one of them
 *
 * Bag, Team, Zosma & Reports, Friends, Wiki, Settings (doc 59 §3.2,
 * regrouped 2026-10-28; Friends added 2026-12-02; Moves moved into Team
 * 2026-12-06), five where the build has neither a world nor a server, and
 * every action is at most two steps from the main page,
 * a move in the square three (Team, Moves, the move).
 * Team is a page of its own, like the dungeon ground menu's party page: the
 * leader and the party, each opening the same Status panel the dungeon
 * shows, then the leader's Moves and a last row that renames the team. The
 * Team Log is not here: it is the Guild's (the Guild Hall's notice board,
 * owner 2026-12-10), and the last expedition's log opens from its footer.
 * The Team page is a READ page. Editing the party happens only at the team desk (doc 08 §5),
 * and the Register is Chansey's (doc 28 §1), so this menu never opens
 * `TeamManagementDialogComponent` — Chansey's station is its one door.
 * Zosma & Reports (keyed `online`; Multiplayer until 2026-12-02, then
 * Reports & Connection until the owner dropped its Connection row on
 * 2026-12-17, #6979, because Report a bug already carries the connection
 * diagnostics) is Zosma while the world is shown, then Report a bug (the
 * one issue report dialog, the same one the Options dialog opens) in a
 * build with a server. Report a bug is a row of this page, not a seventh
 * main row, so the main page stays six and the report is still two steps
 * away. The main row is named after what the page holds (`onlineLabelKey`):
 * with both rows it is Zosma & Reports, and the page's title is the same
 * string; with one (Report a bug in the dev and e2e builds, which have no
 * world; Zosma in a build with a world and no server) it carries that
 * row's name and opens it itself; with neither it is not listed and the
 * main page is five. The live party view (Connection: teammates' HP, ping, the
 * weak-link hint) opens from the dungeon's Team page, the party rail and
 * Play Together, not from here.
 *
 * ## Travel (fast travel, `town-travel.ts`)
 *
 * After Team, on a town map that can be left that way right now (the
 * square, the Guild Grounds, the Landing, the guild hall, the camp and its
 * house; not a region, the café or the Stadium, and not while visiting
 * another player's home), Travel is a page of the places a road or door
 * would take the player: the square, the camp, the Guild Grounds, the
 * guild hall's door, the café's door and the Landing. A stop is listed when
 * its road or door is open, the one the player stands at says You are here,
 * and the line under the list says what is at the stop under the cursor
 * (the Kecleon Shop in the square, Whiscash Pond on the Landing). Picking
 * one closes the menu and the map leaves by the same fade as a road
 * (`DistrictScene.travelTo`). When shown it is a seventh main row beside
 * doc 59 §3.2's six, and a stop is still two steps from the main page.
 *
 * ## Friends, and the count badge
 *
 * Friends is a page of Your card (the player card other players see of you,
 * with its Edit look, #4561; on the Team page until 2026-12-06) and the
 * friends list; on a map where no card can open it is one action, so the
 * row opens the list itself, as Zosma & Reports does with only one of its rows.
 * The list is `FRIENDS_DIALOG` (the road sign's Friends tab on its own, the
 * one implementation), with requests waiting on me (Accept / Decline),
 * friends (Visit / Remove) and requests I sent. It is listed signed out too, where it says friends need an account and offers
 * Sign in, rather than hiding (owner 2026-12-02: "some players might not
 * see it").
 *
 * Requests waiting on me are the game's count badge (`lib-game-count`, ngx-ui's,
 * gold since 2026-12-10, capped at 99+) on the row,
 * and, while the menu is shut, on what opens it: the touch deck's START
 * (through `HubMenuService.friendRequests`) and a Friends button in the HUD
 * dock, the one thing a mouse or keyboard player sees before pressing
 * anything. The count is text and each control's accessible name says it
 * ("Friends, 2 requests waiting"); at 0 there is no badge and no dock
 * button. It stays fresh without hammering api-time: `FriendsService.watch`
 * re-reads the two lists every `FRIENDS.badgePollMs` (five minutes) while a
 * signed-in player is in a town scene and the page is visible, again when
 * the menu opens or the tab comes back, and never twice in
 * `FRIENDS.badgeMinGapMs`; every accept, decline and remove refreshes them
 * anyway. Wiki opens the handbook in a dialog
 * (`JournalService`, which keeps its internal name), and Settings is one
 * row: the settings dialog links to Controls itself.
 *
 * Every row is an ngx-ui `libGameBtn` (ghost), so hover, focus and disabled
 * are the lib's. The CURSOR is not DOM focus (see below): it is the shared
 * panel's `.selected` row, which this menu and the dungeon ground menu draw
 * from `pmd-menu-panel.scss`.
 *
 * ## Escape and START open it; Tab never does (`escapeOpens`)
 *
 * The game's menu key is Escape on a keyboard and START on a pad, in town
 * and in a dungeon alike (owner 2026-12-01). Tab is the browser's: it moves
 * focus, so a keyboard player can always Tab to the HUD's own controls
 * (the 3D camp's icon row, the dock) instead of having the key taken away
 * by a menu. With the menu shut, Escape opens it wherever the scene
 * registry says `escOpensMenu`, which is every town scene with this menu.
 * This replaced the square's own Escape → audio settings handler, and it
 * carries that handler's guards over, because Escape is also every other
 * surface's close key and ONE press must never both close something and
 * open this. The café's service is the one place Escape is something
 * else, the solo pause, and there the menu is vetoed by the scene itself.
 *
 * ## Mounted once, for every town-side scene (`canOpen`)
 *
 * This component is where Escape and START are BOUND, so where it is mounted is
 * where the menu exists at all. It used to be mounted under the overlay's
 * `HubWorldScene` switch case, which is why the key did nothing in the districts,
 * the Stadium, the plot and the house (owner, 2026-09-22). It is now a
 * sibling of the fishing and rhythm overlays — mounted the whole time, owning
 * its own visibility — and `canOpen()` is the gate, in three parts:
 *
 * - the SCENE has a menu: `sceneHasHubMenu`, the scene registry's own column.
 *   The dungeon is deliberately not one of them — the floor's ground menu
 *   binds the same keys (`dungeon-ground-menu.component.ts`);
 * - no dialog is open (a dialog owns the keyboard, and Escape closes it);
 * - the scene itself is not saying no — `HubMenuService.sceneAllows()`, which
 *   is where a cutscene, a staging dialog or a rhythm run vetoes.
 *
 * When the gate is shut, Escape is left ALONE rather than swallowed, so the
 * surface that owns it there still hears it.
 *
 * ## The browse pages window their rows (doc 29 §7b)
 *
 * Bag and Moves are one `appPmdCursorList` — one entry, one row, nothing
 * else on it — rendering the bag slice that fits (`pageSize="auto"`) under an
 * `app-pmd-cursor-rail`. The main page is six fixed entries (seven with
 * Skip), Team is the party plus two, Online up to three and Friends two,
 * and all four are left alone: there is nothing to window. Moves use the same cursor but show the
 * whole moveset in a content-sized panel, just like the dungeon menu.
 *
 * **This overlay keeps its own keyboard and pad handling, and that is not a
 * third roving model** (doc 29 §7a's rule). The directive owns the CURSOR,
 * the window and the page counter; this component owns the INPUT, because it
 * sits over a Phaser canvas rather than inside a CDK dialog — it is gated on
 * `DialogService.hasOpenDialogs()` and on its own open state (doc 29 §3.3's
 * note about exactly this component), and it must not move DOM focus off the
 * canvas. So `navigate()` calls `moveCursor()` instead of keeping an index
 * of its own, and `selectedIndex` now only means anything on the main page.
 * The one input it does not read itself is the page pair: while it is open
 * it is a page PANE (`PageOwnerService.holdOverlay`), so PgUp/PgDn and LT/RT
 * turn the Bag the rail's cue advertises, and focus stays on the canvas.
 *
 * Two consequences of the directive owning the cursor:
 * - **The browse pages CLAMP where the fixed pages wrap.** Wrapping would
 *   teleport the window with no visual continuity and make "▲ is hidden" and
 *   "Up goes to the bottom" true at once (doc 29 §3.2). The main, Team,
 *   Online and Friends pages have a handful of rows, no window, and no chevrons to
 *   contradict, so they still wrap.
 * - **The nav blip comes from the directive**, so `navigate()` must not play
 *   one too — two sounds for one press is how a fix for silence overshoots.
 *
 * This panel is DESIGN space (`.overlay-wrapper`, not a CDK pane): raw
 * 1920x1080 px, font sizes multiplied by `--ui-font-scale`, and heights
 * expressed as a share of `--ui-box-h` — never `dvh`, which is what the old
 * `.menu-scroll` cap reached for.
 *
 * ## The Bag lists what the team is holding too (owner 2026-12-24)
 *
 * A player could not find where a held item comes off ("It seems there isn't
 * UI for removing a held item"): it was Chansey's desk alone. So the Bag
 * lists each party member's held item, always before the bag's own stacks,
 * with the holder's face and name (`app-bag-holder`). Pressing one takes it off, into
 * the bag, through `HeldItemService.take`, Chansey's own call: the bag's cap
 * and its make-room offer, a stuck item, and the leader's presence are all
 * its. The menu stays open with the cursor on the item where it now is, so
 * the next press gives it to somebody else, and what happened, or why not,
 * is in the item box and the page's live region. The rows are not bag slots:
 * the counter leaves them out, Sort leaves them first, and a bag with nothing
 * else in it still opens on them.
 *
 * ## On a phone held upright, a sheet under the canvas
 *
 * There the canvas is a 16:9 strip about 200px tall, and the centered panel
 * inside it had 23px rows and ~10px text over a band of empty deck (hub UI
 * audit 2026-11-06). So on a portrait touch screen (`sheet`) the same panel
 * is drawn out of the overlay by `PmdBandSheetDirective`, as a sheet in the
 * band under the deck's L / START / R row (styles in pmd-menu-panel.scss):
 * screen space, 44px rows, nothing under 14px. Everything above still holds,
 * since only the DOM moves and the view stays this component's. A page taller
 * than that band makes the sheet taller, up over the L / START / R row and
 * the canvas, so the whole page shows with the deck up and with it hidden (a
 * controller or a keyboard in use), when there is no band. Two things are the
 * sheet's own: it scrolls when a page is taller than the screen (the cursor
 * row is kept in view), and it has a Back / Close button, because the deck's
 * B, and START under a tall page, are beneath it. The backdrop stays over the
 * canvas, so a tap on the game still closes the menu. Landscape and desktop
 * keep the centered panel.
 */
@Component({
    selector: 'app-hub-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onGlobalKeydown($event)',
        '(document:keyup)': 'onGlobalKeyup($event)',
    },
    imports: [
        LibGameButtonDirective,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        RankBadgeComponent,
        PokePurseComponent,
        PmdBandSheetDirective,
        LibGameCountComponent,
        HudDockItemDirective,
        BagSortButtonComponent,
        MoveRankMeterComponent,
        BagRowComponent,
        ItemBoxComponent,
        MoveBoxComponent,
        MoveColumnsDirective,
        MoveRowComponent,
    ],
    template: `
        <!-- Friend requests waiting, while the menu is shut: the HUD dock's
             Friends button, the first thing a mouse or keyboard player
             sees (the touch deck's START carries the same count). Gone at 0. -->
        @if (dockFriends()) {
        <ng-template appHudDockItem [dockOrder]="30">
            <button type="button" libGameBtn variant="secondary"
                class="dock-friends"
                data-testid="hub-dock-friends"
                [attr.aria-label]="friendsLabel()"
                (click)="openFriendsFromDock()">
                {{ t('story.hub_menu.friends') }}
                <lib-game-count [count]="friendRequests()" />
            </button>
        </ng-template>
        }
        @if (menuState() !== 'closed') {
        <!-- A pointer convenience: Escape / B close the menu. -->
        <div class="ground-menu-backdrop" aria-hidden="true" (click)="closeMenu()"></div>
        <!-- In place over the canvas, or on a portrait phone a sheet in the
             band under it (PmdBandSheetDirective; the class docblock). -->
        <ng-template [appPmdBandSheet]="sheet()">
        <div #panel class="ground-menu lib-game-focus-strong" data-screen-notice-avoid data-hud-obstacle [class.sheet]="sheet()"
            [class.bag-sheet]="sheet() && menuState() === 'items'"
            [class.over-map]="sheet() && menuState() === 'items' && mapFills()">
            @if (sheet()) {
            <!-- The deck's B is under the sheet, so the sheet carries its
                 own way out: Back on a sub-page, Close on the main page. -->
            <button type="button" libGameBtn variant="secondary"
                class="sheet-dismiss"
                (click)="dismissSheet($event)">
                {{ t(menuState() === 'main' ? 'story.hub_menu.close' : 'story.hub_menu.back') }}
            </button>
            }
            @switch (menuState()) { @case ('main') {
            <div class="menu-title">
                {{ teamName() }}
                <small class="rank-line">
                    <!-- The tier is written out right beside it -->
                    <app-rank-badge [rank]="rank()" [decorative]="true" />
                    {{ rankName() }}
                    <!-- What a collapse would take, beside the rank as
                         Mystery Dungeon's own menu has it (Discord feedback,
                         owner 2026-12-04), and the bank when it holds any. -->
                    <app-poke-purse class="purse" [carried]="carried()" [banked]="banked()" />
                </small>
            </div>
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === row('bag')"
                (mouseenter)="selectIndex(row('bag'))"
                (click)="openItems()"
                [disabled]="bagRowCount() === 0">
                {{ t('story.hub_menu.bag') }}
            </button>
            <!-- The party, their moves, the team's records and the rename: a
                 page of its own (see the class docblock). The Register is
                 Chansey's. -->
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === row('team')"
                (mouseenter)="selectIndex(row('team'))"
                (click)="openTeamPage()">
                {{ t('story.hub_menu.team') }}
            </button>
            <!-- Fast travel (town-travel.ts): on a town map that can be left
                 that way right now, a page of the places it can reach. -->
            @if (travelShown()) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-travel"
                [class.selected]="selectedIndex() === row('travel')"
                (mouseenter)="selectIndex(row('travel'))"
                (click)="openTravelPage()">
                {{ t('story.hub_menu.travel') }}
            </button>
            }
            <!-- Zosma & Reports: Zosma with a world, Report a bug with a
                 server. With one of them the row is named after it and
                 opens it itself; with neither it is not listed. -->
            @if (onlineRows().length > 0) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-online"
                [class.selected]="selectedIndex() === row('online')"
                (mouseenter)="selectIndex(row('online'))"
                (click)="openOnline()">
                {{ t(onlineLabelKey()) }}
            </button>
            }
            <!-- Your card and the friends list, or the list itself where no
                 card can open. Listed signed out too, where it says an
                 account is needed; the count is requests waiting on me. -->
            <button type="button" libGameBtn variant="ghost"
                class="menu-item item-entry"
                data-testid="hub-menu-friends"
                [class.selected]="selectedIndex() === row('friends')"
                [attr.aria-label]="friendsLabel()"
                (mouseenter)="selectIndex(row('friends'))"
                (click)="openFriendsPage()">
                <span class="item-name">{{ t('story.hub_menu.friends') }}</span>
                @if (!signedIn()) {
                <span class="item-count friends-account">{{ t('story.hub_menu.friends_account') }}</span>
                } @else {
                <lib-game-count [count]="friendRequests()" />
                }
            </button>
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === row('wiki')"
                (mouseenter)="selectIndex(row('wiki'))"
                (click)="openWiki()">
                {{ t('story.hub_menu.wiki') }}
            </button>
            <!-- Audio, UI size and chat; the dialog links to Controls. -->
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === row('settings')"
                (mouseenter)="selectIndex(row('settings'))"
                (click)="openAudioSettings()">
                {{ t('story.hub_menu.settings') }}
            </button>
            <!-- The Dev tools hub (owner 2026-11-14): the pad's and the touch
                 deck's way in, behind the developer gate (F3 is the keyboard's). -->
            @if (devTools.canUseDevTools()) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-dev-tools"
                [class.selected]="selectedIndex() === row('devTools')"
                (mouseenter)="selectIndex(row('devTools'))"
                (click)="openDevTools()">
                {{ t('devTools.open') }}
            </button>
            }
            @if (tutorialSkip.eligible()) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === row('skip')"
                [disabled]="tutorialSkip.busy()"
                (mouseenter)="selectIndex(row('skip'))"
                (click)="skipTutorial()">
                {{ t('story.tutorial.skip.label') }}
            </button>
            }
            } @case ('team') {
            <div class="menu-title">{{ t('story.hub_menu.team') }}</div>
            <!-- The same panel the dungeon shows, fed from the roster: base
                 stats and the held item, with no dungeon-only rows to be
                 wrong about (there are no stages, no speed and no weather in
                 town, so describeStatus simply has none to report). -->
            @for (member of party(); track member.id; let i = $index) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="openMemberStatus(member)">
                <span class="item-name">{{ nameOf(member) }}</span>
                <span class="item-count">{{ t('story.hub_menu.level', { level: member.level }) }}</span>
            </button>
            }
            <!-- Under the party: the leader's moves, then the rename, on the
                 page titled by what they belong to. The Team Log is the
                 Guild's (the Guild Hall's notice board), not a row here. -->
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-moves"
                [class.selected]="selectedIndex() === teamRow('moves')"
                (mouseenter)="selectIndex(teamRow('moves'))"
                (click)="openMoves()"
                [disabled]="!canUseMoves()">
                {{ t('story.hub_menu.moves') }}
            </button>
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === teamRow('rename')"
                (mouseenter)="selectIndex(teamRow('rename'))"
                (click)="openTeamName()">
                {{ t('story.hub_menu.rename') }}
            </button>
            <div class="menu-info">{{ t('story.hub_menu.team_hint') }}</div>
            } @case ('travel') {
            <div class="menu-title">{{ t('story.hub_menu.travel') }}</div>
            <!-- Every open stop, in the table's order. The one the player is
                 standing at says so and cannot be picked; the line under the
                 list says what is at the stop under the cursor. -->
            @for (stop of travelRows(); track stop.stop.id; let i = $index) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item item-entry"
                [attr.data-testid]="'hub-menu-travel-' + stop.stop.id"
                [class.selected]="selectedIndex() === i"
                [disabled]="stop.here"
                (mouseenter)="selectIndex(i)"
                (click)="travelTo(stop)">
                <span class="item-name">{{ t(stopNameKey(stop.stop.id)) }}</span>
                <!-- What the row carries, in its accessible name: You are
                     here, and in Zosma the stop's room population (#6462),
                     live while the page is up. -->
                <span class="travel-aside">
                    @if (stop.here) {
                    <span class="item-count">{{ t('story.hub_menu.travel_here') }}</span>
                    }
                    @if (travelPopulation().get(stop.stop.id); as population) {
                    <span class="item-count" [attr.data-testid]="'hub-menu-travel-population-' + stop.stop.id">{{ population }}</span>
                    }
                </span>
            </button>
            }
            <div class="menu-info">{{ travelInfo() }}</div>
            } @case ('online') {
            <!-- A page only with both rows (openOnline), so its title is
                 always Zosma & Reports. -->
            <div class="menu-title">{{ t('story.hub_menu.online') }}</div>
            <!-- The world roster (doc 50 §7a.2), headed by the Zosma row, so
                 joining and leaving are here too. Absent with no world. -->
            @if (zosmaShown()) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                [class.selected]="selectedIndex() === onlineRow('zosma')"
                (mouseenter)="selectIndex(onlineRow('zosma'))"
                (click)="openWorldRoster()">
                {{ t('story.zosma.menu') }}
            </button>
            }
            <!-- Report a bug: the one issue report dialog. Last, and only
                 in a build with a server, where a report can be sent. -->
            @if (online) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-bug-report"
                [class.selected]="selectedIndex() === onlineRow('bug')"
                (mouseenter)="selectIndex(onlineRow('bug'))"
                (click)="openIssueReport()">
                {{ t('bugReport.menu.label') }}
            </button>
            }
            } @case ('friends') {
            <div class="menu-title">{{ t('story.hub_menu.friends') }}</div>
            <!-- Your own player card (and its Edit look) on top, the list
                 under it. The page exists only while a card can open
                 (openFriendsPage), so the card row is never a dead one. -->
            @if (hubMenu.canOpenOwnCard()) {
            <button type="button" libGameBtn variant="ghost"
                class="menu-item"
                data-testid="hub-menu-own-card"
                [class.selected]="selectedIndex() === friendsRow('card')"
                (mouseenter)="selectIndex(friendsRow('card'))"
                (click)="openOwnCard()">
                {{ t('story.hub_menu.card') }}
            </button>
            }
            <button type="button" libGameBtn variant="ghost"
                class="menu-item item-entry"
                data-testid="hub-menu-friends-list"
                [class.selected]="selectedIndex() === friendsRow('list')"
                [attr.aria-label]="friendsLabel()"
                (mouseenter)="selectIndex(friendsRow('list'))"
                (click)="openFriends()">
                <span class="item-name">{{ t('story.hub_menu.friends') }}</span>
                @if (!signedIn()) {
                <span class="item-count friends-account">{{ t('story.hub_menu.friends_account') }}</span>
                } @else {
                <lib-game-count [count]="friendRequests()" />
                }
            </button>
            } @case ('items') {
            <div class="menu-title">
                {{ t('story.hub_menu.bag') }}
                <span class="title-tools">
                    <!-- Slots, not rows: 120 Oran Berries are two (doc 57 §3) -->
                    <span class="capacity">
                        <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                        <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                    </span>
                    <!-- Sort (doc 85 §9 Q1): the bound key or Y, this for a pointer -->
                    <app-bag-sort-button (sort)="sortBag()" />
                </span>
                <span class="sr-only" role="status">{{ sortStatus() }}</span>
            </div>
            } @case ('moves') {
            <div class="menu-title">{{ t('story.hub_menu.moves') }}</div>
            } }
            <!-- ONE windowed list for both browse pages. It lives outside the
                 switch so Bag and Moves share a directive instance — and
                 outside every other page, so stepping back to the main page
                 destroys it and the next entry starts on row 1 with no reset
                 call. -->
            @if (browsing()) {
            <div class="pane" [class.short]="menuState() === 'moves'">
                <ul
                    class="menu-scroll"
                    [appPmdCursorList]="entries()"
                    [pageSize]="menuState() === 'moves' ? moves().length : 'auto'"
                    arrowsOut="pass"
                    #list="appPmdCursorList"
                    [appMoveColumns]="moveColumns()"
                    #columns="appMoveColumns"
                    [ariaLabel]="menuState() === 'items' ? t('story.hub_menu.bag') : t('story.hub_menu.moves')">
                    @for (slot of list.window(); track slot.item.key) { @let entry = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <button type="button" libGameBtn variant="ghost"
                            class="menu-item item-entry"
                            [class.selected]="slot.active"
                            [attr.aria-disabled]="entry.held?.stuck ? 'true' : null"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="menuState() === 'items' ? bagRowLabel(entry) : moveRowLabel(entry)"
                            [attr.aria-describedby]="slot.active ? (menuState() === 'items' ? itemBoxId : moveBoxId) : null"
                            (pointerenter)="hoverRow($event, list, slot.index)"
                            (click)="activate(entry)">
                            @if (menuState() === 'items') {
                            <!-- The bag row (doc 85 §4): the sprite, the name, a
                                 TM's type badge, an exclusive item's
                                 works-from-the-bag marker (doc 88 §6), Usable
                                 (a star AND the word) where town can use it,
                                 and the count, each word in the row's
                                 aria-label too. An item a party member
                                 holds says who, with their face, where the
                                 count would be. -->
                            <app-bag-row
                                [itemId]="entry.itemId ?? entry.key"
                                [name]="entry.label"
                                [count]="entry.count ?? 0"
                                [holder]="entry.held?.holder ?? null"
                                [sticky]="!!entry.held?.stuck"
                                [inBag]="!entry.held"
                                [townUse]="!!entry.townUse" />
                            } @else if (entry.move; as move) {
                            <!-- The move row (doc 85 §3), as the dungeon's
                                 Moves page draws it: the chain bracket
                                 outside the row, the rank (doc 87 §7) in its
                                 marks. The button's aria-label says all of
                                 it in words (moveRowLabel). -->
                            <span class="move-entry">
                                @if (chained()) {
                                <span class="link-col">@if (move.bracket) {<span class="link-mark" aria-hidden="true">{{ move.bracket }}</span>}</span>
                                }
                                <app-move-row
                                    [name]="entry.label"
                                    [type]="move.type"
                                    [category]="move.category"
                                    [power]="move.power"
                                    [pp]="move.pp"
                                    [state]="moveStateWord(move)"
                                    [stateAlert]="move.pp.now <= 0">
                                    @if (columns.ranked()) {
                                    <app-move-rank-meter [progress]="entry.rank ?? null" />
                                    }
                                </app-move-row>
                            </span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </div>
            }
            @if (browsing()) {
            <!-- Inside the browsing block, so it reads the list's cursor only
                 once the list above has its inputs. -->
            @if (boxItemKey(); as key) {
            <!-- The item box (doc 85 §4) in the info line's place on the Bag:
                 fixed height, following the cursor as the info line did, and
                 the cursor row's description (aria-describedby). In the band
                 sheet it is docked at the foot, under the list. -->
            <app-item-box
                class="menu-info item-box"
                [attr.id]="itemBoxId"
                [itemId]="key"
                [name]="getItemName(key)"
                [description]="describeItem(key)"
                [inBag]="true"
                [helps]="boxHelps()"
                [learners]="boxLearners()"
                [townHint]="boxTownHint()"
                [notice]="boxNotice()" />
            } @else if (boxMove(); as move) {
            <!-- The move box (doc 85 §3) in the info line's place on Moves:
                 fixed height, following the cursor, the cursor row's
                 description (aria-describedby). Town has no PP, so the box
                 shows the move's own max. -->
            <app-move-box
                class="menu-info move-box"
                [attr.id]="moveBoxId"
                [move]="move"
                [user]="moveUser()"
                [rankPoints]="boxMoveRankPoints()" />
            } @else {
            <!-- Fixed-height slot, empty with no move to show, so the menu
                 keeps its height -->
            <div class="menu-info"></div>
            }
            }
        </div>
        </ng-template>
        }
    `,
    styleUrls: ['../../../../shared/components/overlays/pmd-menu-panel.scss'],
    styles: [
        `
            @use '../hub-clock/hub-clock-geometry' as clock;

            /* Hub-only additions over the shared pmd-menu-panel rules */

            .menu-title {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 12px;
            }

            /* The Bag's title strip: the slot count and Sort together at the
               right end. In the band sheet Sort takes the sheet's 44px
               (pmd-menu-panel.scss). */
            .title-tools {
                display: inline-flex;
                align-items: center;
                gap: 8px;
            }

            .rank-line {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                align-items: center;
                gap: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            /* The purse goes under the rank, never past the panel's edge,
               when the title row is short of room (a long team name, the
               sheet on a phone held upright). */
            .rank-line .purse {
                margin-left: 0.75em;
            }

            /* The list's box, and it has to be DEFINITE: pageSize="auto"
               measures what the container gave the list, and a box derived
               from the list's own rows is circular and settles on one row
               (doc 29 §3.6).

               DESIGN space, so the share is of --ui-box-h — the design box —
               and never dvh. The dvh + --ui-dialog-zoom-inv this replaces was
               the screen-space idiom used at the wrong mount point: inside
               .overlay-wrapper the transform has already applied the scale,
               so a viewport unit here is scaled twice (CLAUDE.md, "UI
               magnification"). */
            .pane {
                display: flex;
                flex-direction: column;
                height: var(--pmd-bag-pane-h);
            }

            /* Moves are a bounded set of four, not a viewport-sized bag.
               Let all rows size the panel; an auto-measured 18% box loses
               rows to font magnification and the pagination rail. */
            .pane.short {
                height: auto;
            }

            .menu-scroll {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit. */
            }

            /* Uniform by arithmetic (doc 29 §6.1): 14 x 1 + 12 padding = 26,
               and the row states its line box because a move name can carry
               a glyph Pokemon-MD does not have. Nothing wraps — one taller
               row desynchronises the measured window from what it measured. */
            .menu-scroll .menu-item {
                box-sizing: border-box;
                min-height: calc(26px * var(--ui-font-scale, 1));
                line-height: 1;
                /* The Bag's rows have the height for two lines: 2 x 0.78 of
                   the text is under the 22/14 the row's padding leaves, and
                   so are two of a marker's 0.8em lines. A long name wraps
                   rather than losing its end, and so do the column's words
                   where they would take half the row (Japanese). */
                --bag-row-lines: 2;
                --bag-row-line-height: 0.78;
                --bag-row-count-min: 1.5em;
                --bag-row-column-max: 45%;
                /* How many go to a stack flows after the name, over the two. */
                --bag-row-named: -webkit-box;
                --bag-row-named-part: inline;
                --bag-row-column-wrap: normal;
                --bag-row-column-line-height: 0.95;
            }

            /* A touch screen outside the sheet (a phone on its side, a
               tablet): every row a finger's 44 real px (2.5.5; the landscape
               pass, 2026-11-30, measured them at 25 px on an 844x390 phone).
               Real px over --ui-scale, since this is design space. Every row
               still the same height, so the measured window holds. */
            @media (hover: none) and (pointer: coarse) {
                .menu-scroll .menu-item {
                    min-height: max(calc(26px * var(--ui-font-scale, 1)), calc(44px / var(--ui-scale, 1)));
                }
            }

            /* One line: the row may not grow a second. */
            .item-name {
                min-width: 0;
                white-space: nowrap;
            }

            /* A move's row (doc 85 §3): the chain bracket, then app-move-row
               across the rest, on the row's own line box (line-height 1), so
               the badge and the glyphs never make one row taller. */
            .move-entry {
                display: flex;
                align-items: center;
                flex: 1 1 auto;
                min-width: 0;
                --move-row-wrap: wrap;
            }

            /* The chain bracket, as the dungeon's Moves page draws it. */
            .link-col {
                flex: none;
                width: 1em;
                margin-right: 2px;
            }

            .link-mark {
                color: var(--pmd-gold);
            }

            /* The Travel row's right-hand side: You are here and the room's
               population, side by side at the row's end. */
            .travel-aside {
                display: flex;
                gap: 12px;
                flex: none;
                white-space: nowrap;
            }

            /* The sheet's own pane, rail, title and Back button are shared
               (pmd-menu-panel.scss): the dungeon's bag is a sheet too. */
            .ground-menu.sheet .pane.short {
                flex: none;
                min-height: 0;
            }

            /* A move row's PP and state word are 0.86 of its type, which has
               to come out at the sheet's 14px floor. At a large text size
               the name, the rank and the columns take two lines, as in the
               dungeon's sheet. */
            .ground-menu.sheet .move-entry {
                font-size: calc(14px / 0.86 * var(--ui-font-scale, 1));
                line-height: 0.8;
            }

            /* A map that fills the screen above the deck (the square, the districts):
               the title and the list stand on the map, from under the town clock down to
               the button row; the rail and the description are under it. One grid, whose
               third row is the gap, painted by the two halves behind it. */
            .ground-menu.sheet.bag-sheet.over-map {
                @include clock.vars;
                --bag-sheet-low: calc(100vw / var(--pmd-game-aspect, 1.78) + var(--pmd-touch-sheet-gap, var(--pmd-touch-shoulder-h, 64px)));
                --bag-sheet-rail: 52px;
                top: calc(var(--hub-clock-foot) + 4px);
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows:
                    auto minmax(0, 1fr) var(--bag-sheet-gap) var(--bag-sheet-rail)
                    /* The band's rest; with the deck put away (a controller or
                       a keyboard in use) there is hardly a band, and the
                       description takes its height from the map instead. */
                    max(
                        calc(100dvh - var(--bag-sheet-low) - var(--bag-sheet-rail)),
                        calc(var(--sheet-item-box-h) + 8px + env(safe-area-inset-bottom, 0px))
                    );
                padding: 0;
                pointer-events: none;
                isolation: isolate;

                > * {
                    grid-column: 1;
                    pointer-events: auto;
                }

                .pane {
                    display: contents;
                }

                .menu-title {
                    grid-row: 1;
                }

                .menu-scroll {
                    grid-area: 2 / 1;
                    min-height: 0;
                    pointer-events: auto;
                }

                app-pmd-cursor-rail {
                    grid-area: 4 / 1;
                    align-self: center;
                    pointer-events: auto;
                }

                .menu-info {
                    grid-row: 5;
                    margin-top: 0;
                }

                &::before,
                &::after {
                    content: '';
                    z-index: -1;
                    grid-column: 1;
                    background: var(--pmd-panel-bg);
                    background: var(--pmd-panel-surface);
                    border: 1px solid var(--pmd-panel-frame);
                    border-radius: 12px;
                    pointer-events: auto;
                }

                &::before {
                    grid-row: 1 / 3;
                }

                &::after {
                    grid-row: 4 / 6;
                }
            }

            .ground-menu.sheet .rank-line {
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            /* The dock's Friends button. Its box (corners, padding, edge) and
               fills are the dock's, as every docked button's are (styles.scss,
               app-hud-dock), so it matches the chat and Decorate beside it;
               here only its row of label and count, and the 44 real px its
               neighbors stand at (a finger's target on a touch screen). */
            .dock-friends {
                display: inline-flex;
                align-items: center;
                gap: 0.4em;
                min-height: 44px;
            }

            .friends-account {
                color: var(--pmd-warn);
            }

            /* The rail sits inside the panel's own padding, not the list's. */
            app-pmd-cursor-rail {
                padding: 0 16px;
            }
        `,
    ],
})
export class HubMenuComponent {
    /**
     * Every row and page title is keyed (`story.hub_menu.*`, plus the keys
     * the Co-op, Zosma and Last Expedition rows already had), the rank line
     * under the title included (`story.hub_menu.rank`). Its one English
     * param is the ladder's own name (`rankForRp`): the registries' names
     * are English by design for now, like the combat log's species and move
     * params.
     */
    protected readonly t = injectText({ live: true });
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    protected readonly hubMenu = inject(HubMenuService);
    private readonly journal = inject(HANDBOOK);
    protected readonly tutorialSkip = inject(TutorialSkipState);
    private readonly sceneService = inject(SceneService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly dialogService = inject(DialogService);
    protected readonly devTools = inject(DEV_TOOLS);
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);
    private readonly worldConfig = inject(WorldConfigService);
    private readonly partySession = inject(PartySessionService);
    private readonly friends = inject(FriendsService);
    protected readonly signedIn = inject(PmdAuthService).isSignedIn;
    /** A build with a server: the Report a bug row (a report goes to api-time). */
    protected readonly online = inject(ONLINE_FEATURES);
    /**
     * Enter and Space confirm the CURSOR row, which is a value here rather
     * than DOM focus, so the menu answers them itself, by the button rule a
     * focused row would follow (Enter on keydown, Space on keyup, neither on
     * auto-repeat).
     */
    private readonly activation = new LibKeyActivation();
    private readonly chat = inject(ChatService);
    private readonly worldMap = inject(WorldMapService);
    private readonly gallery = inject(AssetGalleryService);
    private readonly townTravel = inject(TownTravelService);

    /**
     * Zosma's row: a world is configured and the beta gate has not shut it.
     */
    protected readonly zosmaShown = computed(() => {
        if (!this.worldConfig.configured()) return false;
        return zosmaShown(true, this.partySession.worldState());
    });
    /** Friend requests waiting on me, in a town scene; 0 signed out or anywhere else. */
    protected readonly friendRequests = computed(() =>
        this.signedIn() && sceneHasHubMenu(this.sceneKey()) ? this.friends.pendingCount() : 0,
    );

    /** The Friends row's (and the dock button's) accessible name: the count in words. */
    protected readonly friendsLabel = computed(() => {
        if (!this.signedIn()) return this.t('story.hub_menu.friends_signed_out_aria');
        const count = this.friendRequests();
        if (count === 0) return this.t('story.hub_menu.friends');
        return this.t(count === 1 ? 'story.hub_menu.friends_waiting.one' : 'story.hub_menu.friends_waiting.other', { count });
    });

    /**
     * The dock's Friends button: requests waiting, the menu shut, and nothing
     * scripted on screen (a cutscene owns the view, as the clock knows).
     */
    protected readonly dockFriends = computed(
        () => this.friendRequests() > 0 && this.menuState() === 'closed' && !this.hubMenu.cutscene(),
    );

    protected readonly mainRows = computed<readonly MainRow[]>(() =>
        MAIN_ROWS.filter(
            key =>
                (key !== 'skip' || this.tutorialSkip.eligible()) &&
                (key !== 'devTools' || this.devTools.canUseDevTools()) &&
                (key !== 'travel' || this.travelShown()) &&
                (key !== 'online' || this.onlineRows().length > 0),
        ),
    );
    protected readonly onlineRows = computed<readonly OnlineRow[]>(() =>
        ONLINE_ROWS.filter(
            key => (key !== 'zosma' || this.zosmaShown()) && (key !== 'bug' || this.online),
        ),
    );
    /**
     * The `online` main row's name: what it holds. Zosma & Reports over a
     * page of both, else the one row's own name, since then it opens that
     * row itself (`openOnline`).
     */
    protected readonly onlineLabelKey = computed(() => {
        const rows = this.onlineRows();
        if (rows.length !== 1) return 'story.hub_menu.online';
        return rows[0] === 'zosma' ? 'story.zosma.menu' : 'bugReport.menu.label';
    });
    protected readonly friendsRows = computed<readonly FriendsRow[]>(() =>
        FRIENDS_ROWS.filter(key => key !== 'card' || this.hubMenu.canOpenOwnCard()),
    );

    protected row(key: MainRow): number {
        return this.mainRows().indexOf(key);
    }

    /** A Team page row's index: after the party, which comes first. */
    protected teamRow(key: TeamRow): number {
        return this.party().length + TEAM_ROWS.indexOf(key);
    }

    protected onlineRow(key: OnlineRow): number {
        return this.onlineRows().indexOf(key);
    }

    protected friendsRow(key: FriendsRow): number {
        return this.friendsRows().indexOf(key);
    }

    protected readonly menuState = signal<MenuState>('closed');
    /**
     * A portrait phone: the panel is a sheet in the band under the canvas
     * rather than a box inside the 16:9 strip (hub UI audit 2026-11-06: rows
     * 23px tall, ~10px text). Landscape and desktop keep the centered panel.
     */
    protected readonly sheet = inject(TouchDeviceService).isPortraitTouch;
    /**
     * On an upright phone this map fills the screen above the deck (the
     * square and its two districts), so the Bag's list has the map to stand
     * on; anywhere else the game is a strip and the room is under it.
     */
    protected readonly mapFills = computed(() => PORTRAIT_FILL_SCENES.has(this.sceneKey() ?? ''));
    /** The panel, wherever it is drawn: the sheet scrolls its cursor row into view. */
    private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
    protected readonly selectedIndex = signal(0);
    protected readonly teamName = signal(DEFAULT_TEAM_NAME);
    /** The badge the rank line draws, from the one ladder (doc 04 §Badges). */
    protected readonly rank = signal<RankBadgeView | null>(null);
    protected readonly rankName = signal('');
    /** Poké on hand and in the Persian Bank, read with the rank on open. */
    protected readonly carried = signal(0);
    protected readonly banked = signal(0);
    /** Saved rows, sticky counts kept: a stuck pile never shares a slot. */
    protected readonly bag = signal<SlotRow[]>([]);
    /**
     * Sort was pressed (doc 85 §9 Q1). The saved bag keeps no order of its
     * own (`pmdBag` is keyed by item id, so a read comes back in id order),
     * so Sort here is how the Bag page shows the bag from then on: every
     * later snapshot (the next open, a dialog's change) is drawn in Sort
     * order too. This component is mounted for the whole session, so it
     * holds until a reload.
     */
    private readonly bagSorted = signal(false);
    /** The bag as the Bag page lists it: the save's order, or Sort's. */
    protected readonly shownBag = computed(() =>
        this.bagSorted() ? sortBagRows(this.bag(), row => row.itemId) : this.bag(),
    );
    /** Each party member's held item, leader first: the Bag's first rows. */
    private readonly heldEntries = computed<MenuEntry[]>(() =>
        this.party().flatMap(member => {
            const itemId = member.heldItem;
            if (!itemId) return [];
            return [{
                key: `held:${member.id}`,
                itemId,
                label: this.getItemName(itemId),
                held: {
                    member,
                    holder: { portrait: portraitOf(member), name: this.nameOf(member) },
                    stuck: this.heldItems.isStuck(member),
                },
            }];
        }),
    );
    /** The Bag's rows, stacks and held items: none leaves its main row disabled. */
    protected readonly bagRowCount = computed(() => this.bag().length + this.heldEntries().length);
    private readonly heldItems = inject(HeldItemService);
    /** A take is being saved, or the make-room panel is up for it: no second press, no Back under it. */
    private taking = false;
    /** What the last take did, on the row it left the cursor on; gone when the cursor moves off it. */
    private readonly takeNotice = signal<{ key: string; text: string } | null>(null);
    /** What the last Sort or take said, for the page's polite live region. */
    protected readonly sortStatus = signal('');
    private readonly bindings = inject(InputBindingsService);
    /** The rank's slot cap, read with the bag on open. */
    protected readonly bagCap = signal(0);
    /** The Bag title's counter params — slots used, not rows. */
    protected readonly bagCapacity = computed(() => ({
        used: rowSlotsUsed(this.bag()),
        max: this.bagCap(),
    }));
    protected readonly moves = signal<string[]>([]);
    /** The leader's saved PP, one per move; undefined on a save that has none, which is fully rested. */
    private readonly movePp = signal<readonly number[] | undefined>(undefined);
    /** The leader's move links, one flag per gap in `moves` (`normalizeMoveLinks`). */
    private readonly moveLinks = signal<readonly boolean[]>([]);
    /** The team's move rank points (the profile's `moveRanks`), read with the moves on open. */
    private readonly rankPoints = signal<Record<string, number>>({});
    /**
     * The leader and the party (`SaveService.getParty`, leader first), kept
     * as whole roster rows: the Team page's Status builds its subject from
     * the species, level, vitamins, IQ and held item, and re-reading the
     * save on the click would open the panel a frame late (and a tick out of
     * date with the rest of this menu, which is a snapshot taken on open).
     */
    protected readonly party = signal<PmdRosterEntry[]>([]);

    /** The save's egg item bindings (doc 91 §6), read with the bag on open. */
    private readonly eggBindings = signal<EggItemBinding[]>([]);
    private readonly carriedEgg = inject(CARRIED_EGG);
    private readonly doc = inject(DOCUMENT);

    /** The "works from the bag" marker's word (doc 88 §6), which the row's name says too. */
    private readonly exclusiveMarkKey = EXCLUSIVE_BAG_KEYS.marker;

    /**
     * The player's exclusive set as the bag hook would build it for this
     * team (`exclusiveBagEntries`): what an egg item's binding is read from.
     */
    private readonly exclusiveSet = computed(() =>
        exclusiveBagEntries(
            this.bag().map(row => row.itemId),
            this.eggBindings(),
            this.party().map(member => member.id),
        ),
    );

    /**
     * "Helps: …" for an exclusive item (doc 88 §6): the members of the team
     * the item helps, by the bag hook's own test (`teamHelpedBy`), named as
     * the Team page names them.
     */
    private exclusiveHelps(itemId: string): string {
        const team = this.party().map(member => ({ rosterId: member.id, species: member.species, member }));
        const names = teamHelpedBy(itemId, team, this.exclusiveSet()).map(({ member }) => this.nameOf(member));
        return exclusiveHelpsLine(names, (key, params) => this.t(key, params), documentLocale(this.doc));
    }

    /**
     * The Travel row: the map we stand on can fast travel right now
     * (`HubMenuService.canTravel`), read when the menu opens, like the rest
     * of this panel. Every map that registers travel has at least two stops
     * it is not standing at (the square, the Guild Grounds and the Landing
     * are always open), so the page is never empty.
     */
    protected readonly travelShown = signal(false);
    /** The Travel page's rows (`TownTravelService.rows`), read on open. */
    protected readonly travelRows = signal<readonly TownTravelRow[]>([]);
    /** Bumped by every rows read, so a slow one never lands over a newer one. */
    private travelRead = 0;

    /**
     * Each Travel row's "N here" (doc 50 §15, #6462): the population of the
     * Zosma room its stop stands in (`TownTravelStop.room`), from the world
     * roster, so it moves while the page is open as roster deltas arrive.
     * Only while we are in a world; a stop in no room (the hall, the camp)
     * has none. Everyone counts, ourselves and muted players included
     * (`worldRoomCounts`), and an empty room reads "0 here".
     */
    protected readonly travelPopulation = computed<ReadonlyMap<TownTravelId, string>>(() => {
        if (this.partySession.worldState().state !== 'in') return new Map();
        const counts = worldRoomCounts(this.partySession.worldRoster());
        const labels = new Map<TownTravelId, string>();
        for (const { stop } of this.travelRows()) {
            if (stop.room === undefined) continue;
            const count = counts[stop.room];
            labels.set(
                stop.id,
                this.t(count === 1 ? 'story.hub_menu.travel_population.one' : 'story.hub_menu.travel_population.other', { count }),
            );
        }
        return labels;
    });

    /** What is at the stop under the cursor, for the Travel page's info line. */
    protected readonly travelInfo = computed(() => {
        const stop = this.travelRows()[this.selectedIndex()];
        return stop ? this.t(travelStopDetailKey(stop.stop.id)) : this.t('story.hub_menu.travel_hint');
    });

    /** The windowed browse pages (Bag, Moves) — the cursor list's pages. */
    protected readonly browsing = computed(() => {
        const state = this.menuState();
        return state === 'items' || state === 'moves';
    });

    /**
     * The browse pages' cursor list. It owns the cursor, the window and the
     * counter; this component owns the INPUT (see the class docblock), so
     * these two are one roving model and not two.
     */
    private readonly list = viewChild(PmdCursorListDirective);

    /** The scene we are standing in, as a signal — the gate's first part. */
    private readonly scene = this.sceneService.currentScene;
    protected readonly sceneKey = computed(() => this.scene()?.scene?.key);
    /**
     * The scene the close-on-handoff effect last saw. Seeded from the service
     * rather than left undefined: an effect's FIRST run is deferred to the
     * next change detection, which is after the keypress that opened the menu
     * in the same tick — so a bare "the scene changed" effect would close the
     * menu it was mounted alongside.
     */
    private lastSceneKey = this.sceneService.getCurrentScene()?.scene?.key;

    /** The leader as its moves' user, for the type its form gives one. */
    protected readonly moveUser = computed(() => {
        const leader = this.party().find(member => member.partySlot === 0);
        return leader ? entryMoveUser(leader) : null;
    });

    /** The Moves page's columns, one entry a move (no columns on the Bag). */
    protected readonly moveColumns = computed(() =>
        this.entries().map(({ label, move, rank }) =>
            move ? { name: label, type: move.type, pp: move.pp, state: this.moveStateWord(move), rank } : null,
        ),
    );
    /** Some move is in a chain: every row then keeps the bracket's room. */
    protected readonly chained = computed(() => this.entries().some(entry => !!entry.move?.bracket));

    /** Bag or moves, in the one row shape the windowed list renders. */
    protected readonly entries = computed<MenuEntry[]>(() => {
        if (this.menuState() === 'items') {
            const stacks = this.shownBag().map(item => ({
                key: item.itemId,
                itemId: item.itemId,
                label: this.getItemName(item.itemId),
                count: item.qty,
                townUse: isTownUsable(item.itemId),
                exclusive: isExclusiveItem(item.itemId),
            }));
            return [...this.heldEntries(), ...stacks];
        }
        if (this.menuState() === 'moves') {
            const points = this.rankPoints();
            return this.moves().map((move, i) => ({
                key: move,
                label: move,
                move: this.moveRow(move, i),
                rank: moveRankProgressFor(move, points[moveRankKey(move)] ?? 0) ?? undefined,
            }));
        }
        return [];
    });

    /**
     * Slot `index` as its row draws it. The save's PP can be over the move's
     * own max (a rank or an IQ skill raises it in a dungeon), and town shows
     * the move's own, so it stops there.
     */
    private moveRow(name: string, index: number): HubMoveRow {
        const { maxPp } = getPMDMove(name);
        const links = this.moveLinks();
        return {
            ...moveRowFacts(name, this.moveUser()),
            pp: { now: Math.min(this.movePp()?.[index] ?? maxPp, maxPp), max: maxPp },
            bracket: chainGlyph(links, index),
            chain: links[index] ? 'next' : links[index - 1] ? 'previous' : null,
        };
    }

    /** "No PP" on a dry move, the word beside its red PP, or ''. */
    protected moveStateWord(move: HubMoveRow): string {
        return move.pp.now <= 0 ? this.t('dungeon.hud.moves.no_pp') : '';
    }

    /**
     * A move row's accessible name (`moveRowAriaLabel`): "Ember, Fire,
     * Special, power 40, 25 of 25 PP, linked to the next move, Rank 2 of 5,
     * 32 of 50 points".
     */
    protected moveRowLabel({ label, move, rank }: MenuEntry): string | null {
        if (!move) return null;
        const rankWords = rank ? moveRankAria(rank) : null;
        return moveRowAriaLabel(
            {
                ...move,
                name: label,
                states: [this.moveStateWord(move)],
                rank: rankWords ? this.t(rankWords.key, rankWords.params) : '',
            },
            (key, params) => this.t(key, params),
        );
    }

    /** The move box's id, which the Moves page's cursor row is described by. */
    protected readonly moveBoxId = `hub-move-box-${nextMoveBoxId++}`;

    /**
     * The move the move box shows (doc 85 §3): the row under the CURSOR on
     * the Moves page, or null off it. The cursor is the list's, so this
     * follows a d-pad press exactly as it follows the mouse.
     */
    protected readonly boxMove = computed<string | null>(() => {
        if (this.menuState() !== 'moves') return null;
        const entries = this.entries();
        if (entries.length === 0) return null;
        return entries[Math.min(this.list()?.cursor() ?? 0, entries.length - 1)].key;
    });

    /** The team's rank points on the box's move (doc 87): a move never used is rank 1, 0 points. */
    protected readonly boxMoveRankPoints = computed(() => {
        const move = this.boxMove();
        return move ? (this.rankPoints()[moveRankKey(move)] ?? 0) : undefined;
    });

    /** The item box's id, which the Bag's cursor row is described by. */
    protected readonly itemBoxId = `hub-item-box-${nextItemBoxId++}`;
    protected readonly describeItem = describeItem;

    /** The Bag's row under the cursor, or null off the Bag. */
    private readonly boxEntry = computed<MenuEntry | null>(() => {
        if (this.menuState() !== 'items') return null;
        const entries = this.entries();
        if (entries.length === 0) return null;
        return entries[Math.min(this.list()?.cursor() ?? 0, entries.length - 1)];
    });

    /** The item the Bag's item box shows: the one on the cursor's row, or null off the Bag. */
    protected readonly boxItemKey = computed<string | null>(() => this.boxEntry()?.itemId ?? null);

    /** The box's notice: what the last take did, else why this held item will not come off, else ''. */
    protected readonly boxNotice = computed(() => {
        const entry = this.boxEntry();
        if (!entry) return '';
        const notice = this.takeNotice();
        if (notice?.key === entry.key) return notice.text;
        return entry.held?.stuck ? this.stuckLine(entry.held.member) : '';
    });

    /**
     * The box's town cue (today's `story.town_use.menu_hint*`): what a
     * press does with an item town can use or give, and '' for one it cannot.
     */
    protected readonly boxTownHint = computed(() => {
        const held = this.boxEntry()?.held;
        if (held) return held.stuck ? '' : this.t('story.town_use.menu_hint_take');
        const key = this.boxItemKey();
        if (!key || !isTownUsable(key)) return '';
        return this.t(isTownGiveable(key) ? 'story.town_use.menu_hint_give' : 'story.town_use.menu_hint');
    });

    /**
     * Who the Bag's exclusive item helps ("Helps: …", doc 88 §6), or '' for
     * any other item: the line the info box used to lead with.
     */
    protected readonly boxHelps = computed(() => {
        const key = this.boxItemKey();
        return key && isExclusiveItem(key) ? this.exclusiveHelps(key) : '';
    });

    /** The TM in the item box, if it shows one: the move its learners line is about. */
    private readonly boxTmMove = computed(() => {
        const key = this.boxItemKey();
        return key ? bagTmFacts(key)?.move ?? null : null;
    });

    /** Who in the party can learn the box's TM, per move; a move with no row is still being read. */
    private readonly boxLearnerSets = signal<ReadonlyMap<string, TmLearners>>(new Map());
    /** The species answers read so far, shared across moves (`tmLearners`' cache). */
    private readonly learnsetCache = new Map<string, Promise<boolean>>();

    /**
     * The box's line about who in the party can learn its TM, in the purple
     * counter's words (`tmLearnersSentence`), or "Checking…" while the
     * learnset is read.
     */
    protected readonly boxLearners = computed(() => {
        const move = this.boxTmMove();
        if (!move) return '';
        const found = this.boxLearnerSets().get(move);
        return tmLearnersSentence(found && learnerNamesOf(found), (key, params) => this.t(key, params));
    });

    /**
     * The bag row's accessible name: "Oran Berry, 3", "works from the bag"
     * for an exclusive item (doc 88 §6), a TM's type, "10 a stack" (doc 104 §8),
     * then "usable in town".
     */
    protected bagRowLabel(entry: MenuEntry): string {
        if (entry.held) {
            const { holder, stuck } = entry.held;
            const heldBy = `${entry.label}, ${this.t(BAG_ROW_KEYS.heldBy, { name: holder.name })}`;
            return stuck ? `${heldBy}, ${this.t(BAG_ROW_KEYS.sticky)}` : heldBy;
        }
        const base = `${entry.label}, ${entry.count ?? 0}`;
        const limit = bagLimitNote(entry.itemId ?? entry.key);
        return bagRowAriaLabel(
            entry.exclusive ? `${base}, ${this.t(this.exclusiveMarkKey)}` : base,
            { tmType: bagTmFacts(entry.key)?.type ?? null, townUse: entry.townUse, limit: limit && this.t(limit.key, limit.params) },
            (key, params) => this.t(key, params),
        );
    }

    /** Ask the dex who in the party can learn `move`, once per menu open (the party is read on open). */
    private loadBoxLearners(move: string): void {
        if (this.boxLearnerSets().has(move)) return;
        const party = this.party();
        tmLearners(move, party, undefined, this.learnsetCache)
            .then(found => {
                // Dropped if the menu reread the party while the dex answered.
                if (this.party() !== party) return;
                this.boxLearnerSets.update(sets => new Map(sets).set(move, found));
            })
            .catch(this.crashReports.reportRejection('hub-menu: TM learners'));
    }

    constructor() {
        // The Phaser town scene reads this to pause walking/interactions
        effect(() => this.hubMenu.setOpen(this.menuState() !== 'closed'));

        // The pending-request count, kept fresh while a signed-in player is
        // in a town scene (the class docblock: a slow poll, never a hammer),
        // and published for the touch deck's START.
        effect(onCleanup => {
            if (!this.signedIn() || !sceneHasHubMenu(this.sceneKey())) return;
            onCleanup(this.friends.watch());
        });
        effect(() => this.hubMenu.setFriendRequests(this.friendRequests()));

        // The item box's TM (doc 85 §4): who in the party can learn it, read
        // from the dex when the box first shows that disc. A new party read
        // (the next open) starts the answers over.
        effect(() => {
            this.party();
            untracked(() => this.boxLearnerSets.set(new Map()));
        });
        // After render: the move is read off the list's cursor, whose
        // inputs are only set once the view has rendered.
        afterRenderEffect(() => {
            const move = this.boxTmMove();
            this.party();
            if (move) untracked(() => this.loadBoxLearners(move));
        });

        // A take's line belongs to the row it left the cursor on.
        afterRenderEffect(() => {
            const key = this.boxEntry()?.key;
            untracked(() => {
                if (this.takeNotice()?.key !== key) this.takeNotice.set(null);
            });
        });

        // The sheet scrolls where the centered panel never had to: a page can
        // be taller than a small phone's screen (the player's text size, a
        // short browser window). A pad or keyboard cursor
        // that walked off its edge would be a cursor nobody can see.
        afterRenderEffect(() => {
            this.selectedIndex();
            this.menuState();
            const panel = this.panel()?.nativeElement;
            if (!panel || !this.sheet()) return;
            const row = panel.querySelector<HTMLElement>('.menu-item.selected');
            row?.scrollIntoView?.({ block: 'nearest' });
        });

        // A scene handoff drops the menu. It used to fall with the component
        // (the old switch case destroyed it on every scene change) and the
        // panel is a SNAPSHOT of the bag and the leader taken on open — it
        // must not float over the next map, least of all over the dungeon,
        // whose own ground menu answers the same key. Silent: the scene that
        // owned the cancel blip is already gone.
        effect(() => {
            const key = this.sceneKey();
            untracked(() => {
                if (key === this.lastSceneKey) return;
                this.lastSceneKey = key;
                this.menuState.set('closed');
            });
        });

        // PgUp/PgDn and LT/RT page the browse list while the menu owns input.
        const unpage = inject(PageOwnerService).holdOverlay({
            element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
            live: () => this.menuState() !== 'closed' && !this.dialogService.hasOpenDialogs(),
        });

        this.registerPadActions();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                if (this.dialogService.hasOpenDialogs() || this.taking) return;
                // …nor the press that has just closed one. This menu's rows
                // close it before they open theirs, but a party invite or
                // another question can come up over it.
                if (this.dialogService.handledPadPress(event)) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.navigate(-1);
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.navigate(1);
                        break;
                    case PAD_ACTIONS.CONFIRM:
                        this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                        this.goBack();
                        break;
                    case PAD_ACTIONS.SORT:
                        if (this.menuState() === 'items') this.sortBag();
                        break;
                }
            });

        this.destroyRef.onDestroy(() => {
            unpage();
            this.restingPointer.release();
            this.menuState.set('closed');
            this.hubMenu.setOpen(false);
            this.hubMenu.setFriendRequests(0);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        // No repeat: held, START would open and shut the menu in turn.
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START] },
            repeat: false,
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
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
    }

    /**
     * The Bag page's Sort (doc 85 §9 Q1, owner 2026-12-06): category, then
     * registry order (`sortBagRows`). Order only: the rows, their counts and
     * their stuck counts are the save's. The cursor stays on the item it was
     * on, wherever that lands; a bag already in order says so instead.
     */
    protected sortBag(): void {
        if (this.menuState() !== 'items') return;
        const already = isBagSorted(this.shownBag(), row => row.itemId);
        const list = this.list();
        const under = this.entries()[list?.cursor() ?? 0]?.key;
        this.bagSorted.set(true);
        if (!already && list && under !== undefined) {
            const at = this.entries().findIndex(entry => entry.key === under);
            if (at >= 0) list.moveTo(at);
        }
        this.playSound(already ? 'menuSelect' : 'menuConfirm');
        this.sortStatus.set(this.t(already ? 'story.bag.sort.already' : 'story.bag.sort.done'));
    }

    onGlobalKeydown(event: KeyboardEvent): void {
        if (this.dialogService.hasOpenDialogs()) return;
        // A focused text field (chat input) owns the keyboard: its Escape
        // is the field's, never the menu's
        const target = event.target as HTMLElement | null;
        if (
            target &&
            (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable)
        ) {
            return;
        }
        // The press that closed the make-room panel is that panel's. Its
        // Escape is marked answered, and may arrive with the take already
        // settled: the browser runs promises between two listeners.
        if (this.taking || (event.key === 'Escape' && event.defaultPrevented)) return;
        // Tab is never ours: it moves focus as the browser moves it, here
        // as everywhere in the game (owner 2026-12-01). The menu's key is
        // Escape, and START on a pad.
        if (this.menuState() === 'closed') {
            if (event.key !== 'Escape' || !this.escapeOpens(event)) return;
            event.preventDefault();
            this.toggleMenu();
            return;
        }
        // Sort, on the Bag page (doc 85 §9 Q1), from the binding its button's
        // glyph is drawn from
        if (this.menuState() === 'items' && !event.repeat && !acceptsTypedText(event.target)
            && this.bindings.actionFor(event, BAG_ACTIONS)) {
            event.preventDefault();
            this.sortBag();
            return;
        }
        switch (event.key) {
            case 'Escape':
                event.preventDefault();
                // Not the Escape that opened it, still held.
                if (!event.repeat) this.closeMenu();
                break;
            case 'ArrowUp':
                event.preventDefault();
                this.navigate(-1);
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigate(1);
                break;
            case 'Enter':
            case ' ':
                // Cancelled either way: a focused row's own click would be a
                // second confirm (and a Space's default is a page scroll).
                event.preventDefault();
                if (this.activation.keydown(event)) this.confirmSelection();
                break;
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
     * May the menu open right now? See the class docblock for the three
     * parts. Public because it is the whole of this component's contract with
     * the rest of the game — and the thing the per-scene spec asserts.
     */
    canOpen(): boolean {
        if (!sceneHasHubMenu(this.sceneKey())) return false;
        if (this.dialogService.hasOpenDialogs()) return false;
        return this.hubMenu.sceneAllows();
    }

    /**
     * May THIS Escape open the menu? It is every other surface's close key
     * too, so on top of `canOpen` it carries over the guards of the square's
     * old Escape → audio settings handler — one press must never both close
     * something and open this:
     *
     * - the scene answers Escape itself (`escOpensMenu`: the Stadium leaves,
     *   the café pauses);
     * - something earlier already acted on the press and said so — a CDK
     *   dialog closing (it prevents the Escape it answers, on the body,
     *   before this document listener), the world map, the home editor;
     * - a held key repeating: one press, one action;
     * - chat owns the keyboard, or just did: `inputCaptured` keeps a short
     *   grace after the input blurs, because the Escape that blurred it is
     *   this same event (doc 23 §4);
     * - the world map or the asset gallery is up — each closes on Escape;
     * - and `canOpen`, whose scene part is the cutscene / `dialogBusy` veto.
     *
     * Public for the same reason `canOpen` is: it is the contract.
     */
    escapeOpens(event: KeyboardEvent): boolean {
        if (event.defaultPrevented || event.repeat) return false;
        if (!sceneEscOpensMenu(this.sceneKey())) return false;
        if (this.chat.inputCaptured() || this.chat.panelOpen()) return false;
        if (this.worldMap.isOpen() || this.gallery.open()) return false;
        return this.canOpen();
    }

    /**
     * Moves are usable only where the scene registered a flourish hook — the
     * square, whose walker loads the leader's own move animations and whose
     * particle manifest the VFX ride (`DistrictScene.playerAnimations`). Off
     * the square the row would confirm, close the menu and do nothing, so it
     * is disabled there instead, the same way an empty Bag is.
     */
    protected canUseMoves(): boolean {
        return this.moves().length > 0 && !!this.hubMenu.onUseMove;
    }

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (!this.canOpen()) return;
            this.travelShown.set(this.hubMenu.canTravel());
            this.menuState.set('main');
            this.selectedIndex.set(0);
            void this.refreshData();
            if (this.travelShown()) void this.loadTravelRows();
            // The Friends count, re-read on open unless it is fresh already.
            void this.friends.refreshIfStale();
            this.playSound('menuSelect');
        } else {
            this.closeMenu();
        }
    }

    /** Bag/rank/moves snapshot on open — the hub mutates them via dialogs. */
    private async refreshData(): Promise<void> {
        try {
            const [profile, bag, party, bindings] = await Promise.all([
                this.save.getProfile(),
                this.save.getBag(),
                this.save.getParty(),
                // Egg items help only the Pokémon they hatched with (doc 91
                // §6). A save that cannot answer binds nothing.
                this.carriedEgg.itemBindings().catch((): EggItemBinding[] => []),
            ]);
            const leader = party.find(member => member.partySlot === 0);
            const rank = rankForRp(profile.rankPoints);
            this.teamName.set(profile.teamName);
            this.rank.set(rankBadgeView(rank.tier));
            this.rankName.set(this.t('story.hub_menu.rank', { rank: rank.name }));
            this.carried.set(profile.money ?? 0);
            this.banked.set(profile.bankMoney ?? 0);
            this.bag.set(bag);
            this.bagCap.set(rank.bagSlots);
            const moves = leader?.moves ?? [];
            this.moves.set(moves);
            this.movePp.set(leader?.pp);
            this.moveLinks.set(BALANCE.linkedMovesEnabled ? normalizeMoveLinks(moves, leader?.moveLinks) : []);
            this.rankPoints.set(moveRankPointsOf(profile.moveRanks));
            this.party.set(party);
            this.eggBindings.set(bindings);
        } catch {
            /* menu still opens; lists stay empty */
        }
    }

    protected selectIndex(index: number): void {
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    protected openItems(): void {
        if (this.bagRowCount() === 0) return;
        this.sortStatus.set('');
        this.takeNotice.set(null);
        this.menuState.set('items');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected openMoves(): void {
        if (!this.canUseMoves()) return;
        this.menuState.set('moves');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /** The Team page: the party, Moves, Rename. */
    protected openTeamPage(): void {
        this.menuState.set('team');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /**
     * The Travel page: the open stops, the cursor on the first one the
     * player is not standing at. The rows were read as the menu opened; a
     * page opened before that read landed puts the cursor there when it does.
     */
    protected openTravelPage(): void {
        if (!this.travelShown()) return;
        this.menuState.set('travel');
        this.selectedIndex.set(this.firstTravelPick(this.travelRows()));
        this.playSound('menuConfirm');
    }

    /** Read the open stops for the map we stand on. */
    private async loadTravelRows(): Promise<void> {
        const read = ++this.travelRead;
        const pending = this.travelRows().length === 0;
        try {
            const rows = await this.townTravel.rows(this.sceneKey());
            if (read !== this.travelRead) return;
            this.travelRows.set(rows);
            if (pending && this.menuState() === 'travel') this.selectedIndex.set(this.firstTravelPick(rows));
        } catch {
            /* the page stays as it was; a stop is never offered on a guess */
        }
    }

    /** The first row a player can pick (not the stop they stand at). */
    private firstTravelPick(rows: readonly TownTravelRow[]): number {
        return Math.max(0, rows.findIndex(stop => !stop.here));
    }

    protected stopNameKey(id: TownTravelId): string {
        return travelStopNameKey(id);
    }

    /**
     * Go to a stop. The menu closes first, and the seam hears it at once
     * (as Your card does), so the map is the player's for the fade; the map
     * refuses a pick it could not act on (`DistrictScene.mayTravel`).
     */
    protected travelTo(stop: TownTravelRow | undefined): void {
        if (!stop || stop.here) return;
        this.playSound('menuConfirm');
        this.menuState.set('closed');
        this.hubMenu.setOpen(false);
        this.hubMenu.travel(stop.stop.id);
    }

    /**
     * The Zosma & Reports page: Zosma, then Report a bug. With only one of
     * them it would be a page of one row, so the row (named after it)
     * opens it itself instead.
     */
    protected openOnline(): void {
        const rows = this.onlineRows();
        if (rows.length === 0) return;
        if (rows.length === 1) return rows[0] === 'zosma' ? this.openWorldRoster() : this.openIssueReport();
        this.menuState.set('online');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /**
     * The Friends page: Your card, then the friends list. Where no card can
     * open it would be a page of one row, so the row opens the list itself.
     */
    protected openFriendsPage(): void {
        if (this.friendsRows().length === 1) return this.openFriends();
        this.menuState.set('friends');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /**
     * A party member's Status panel, fed from the roster (doc 30 §3.1).
     * Town has no stages, no travel speed and no weather, so `describeStatus`
     * shows the base stats, the bag's exclusive items that help it, the held
     * item, the ability and the IQ — and no dungeon-only rows at all. Same dialog the dungeon opens.
     */
    /** What the team calls this Pokémon: its nickname, else its species. */
    protected nameOf(member: PmdRosterEntry): string {
        return pokemonName(member);
    }

    protected openMemberStatus(member: PmdRosterEntry): void {
        this.closeMenu();
        openStatusPanel(
            this.dialogService,
            rosterStatusSubject(member, { rows: this.bag(), bindings: this.eggBindings() }),
        );
    }

    protected openWorldRoster(): void {
        this.closeMenu();
        openWorldRoster(this.dialogService);
    }

    /** Report a bug: the menu closes first, so the dialog has the keys and the pad. */
    protected openIssueReport(): void {
        this.closeMenu();
        openIssueReport(this.dialogService);
    }

    /**
     * Rename the team (`TeamNameDialogComponent`), the Team page's last row.
     * The main page's title is a snapshot like the rest of this panel, so
     * the current name is the one read on open — and the panel is closed by
     * the time the dialog saves.
     */
    protected openTeamName(): void {
        const current = this.teamName();
        this.closeMenu();
        openTeamNameDialog(this.dialogService, { mode: 'rename', current });
    }

    /**
     * Your own player card (#4561), the card other players see of you, over
     * your walker, with Edit look: the Friends page's first row. The menu
     * closes first, so the card is
     * what has the keys; a map with no way to open it never enables the row.
     * The seam hears the close at once rather than at the next change
     * detection (the effect that mirrors `menuState`): the map may put the
     * card up only after a leader read, and it drops a card the Tab menu
     * took input from in the meantime (`DistrictScene.openOwnCard`).
     */
    protected openOwnCard(): void {
        if (!this.hubMenu.canOpenOwnCard()) return;
        this.closeMenu();
        this.hubMenu.setOpen(false);
        this.hubMenu.openOwnCard();
    }

    /**
     * The friends list (`FRIENDS_DIALOG`). Signed out it says friends need
     * an account and offers Sign in, so the row is never a dead end.
     */
    protected openFriends(): void {
        this.closeMenu();
        this.dialogService.openDialog(FRIENDS_DIALOG);
    }

    /** The dock's Friends button: the same list, where the menu could open. */
    protected openFriendsFromDock(): void {
        if (!this.canOpen()) return;
        this.uiSfx.play('menuConfirm', { volume: UI_SFX_VOLUME.menuNav });
        this.dialogService.openDialog(FRIENDS_DIALOG);
    }

    /** The handbook, in a dialog over the live scene (`JournalService`). */
    protected openWiki(): void {
        this.closeMenu();
        void this.journal.openJournal().catch(() => undefined);
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.openDialog(SETTINGS_DIALOG);
    }

    /** Dev tools: the menu closes, so the hub has the pad. */
    protected openDevTools(): void {
        this.closeMenu();
        this.devTools.openHub();
    }

    /** Show off a move in the square — animated locally, replayed on ghosts. */
    protected useMove(moveName: string): void {
        this.hubMenu.onUseMove?.(moveName);
        this.playSound('menuConfirm');
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    /**
     * The sheet's own Back / Close: what B does, for a thumb the sheet covers
     * B from. The button gives its focus straight back: this menu's cursor is
     * a value, never DOM focus (class docblock), and a button that kept focus
     * after Back drew the focus ring beside the cursor's, two "you are here"
     * marks on one page.
     */
    protected dismissSheet(event: Event): void {
        (event.currentTarget as HTMLElement | null)?.blur();
        if (this.menuState() === 'main') this.closeMenu();
        else this.goBack();
    }

    protected getItemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /**
     * Up/Down, from either input world.
     *
     * The browse pages hand the move to the cursor list, which CLAMPS where
     * the fixed pages wrap — a wrap would teleport the window with no visual
     * continuity and make "▲ is hidden" and "Up goes to the bottom" true at
     * the same time (doc 29 §3.2). The main, Team and Online pages are a few
     * rows with no window and no chevrons to contradict, so they wrap.
     *
     * No `playSound` on the list path: the directive plays the same nav blip
     * itself, and two sounds for one press is how a fix for silence
     * overshoots.
     */
    private navigate(delta: number): void {
        if (this.browsing()) {
            this.list()?.moveCursor(delta < 0 ? -1 : 1);
            return;
        }
        const max = this.pageRowCount();
        this.selectedIndex.set((this.selectedIndex() + delta + max) % max);
        this.playSound('menuSelect');
    }

    /** How many rows the fixed page on screen has (main, Team, Online, Friends). */
    private pageRowCount(): number {
        switch (this.menuState()) {
            case 'team': return this.party().length + TEAM_ROWS.length;
            case 'travel': return Math.max(1, this.travelRows().length);
            case 'online': return this.onlineRows().length;
            case 'friends': return this.friendsRows().length;
            default: return this.mainRows().length;
        }
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4). The old
     * `(mouseenter)` fired on touch too, which previewed an item before the
     * tap's own activation.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        if (this.restingPointer.isResting(event)) return;
        list.pointTo(index);
    }

    /** A take rebuilds the list, and the Bag opens, under a mouse that has not moved. */
    private readonly restingPointer = new RestingPointer(this.doc);

    /**
     * A row press: moves are usable, and so are a Gummi, a TM and a vitamin, on any
     * Pokémon on the roster, and a held item is given to one to hold
     * (`TownItemUseDialogComponent`). An item a party member holds comes
     * off, into the bag (`takeHeld`). Every other bag
     * entry stays view-only (doc 08): it is about a run, and the info line
     * already describes it.
     */
    protected activate(entry: MenuEntry): void {
        if (this.menuState() === 'moves') this.useMove(entry.key);
        else if (entry.held) void this.takeHeld(entry.held.member).catch(this.crashReports.reportRejection('hub-menu: take held item'));
        else if (this.menuState() === 'items' && isTownUsable(entry.key)) this.useItem(entry.key);
    }

    /**
     * Take `member`'s held item off, into the bag (`HeldItemService.take`).
     * The menu stays: the cursor goes with the item to its stack, and the
     * item box and the live region say what happened, or why it did not.
     */
    private async takeHeld(member: PmdRosterEntry): Promise<void> {
        if (this.taking) return;
        this.taking = true;
        try {
            const outcome = await this.heldItems.take(member.id);
            await this.refreshData();
            if (this.menuState() !== 'items') return;
            const text = this.takeLine(outcome, member);
            const key = outcome.kind === 'took' ? outcome.itemId : `held:${member.id}`;
            const at = this.entries().findIndex(entry => entry.key === key);
            if (at >= 0) this.list()?.moveTo(at);
            this.takeNotice.set({ key, text });
            this.sortStatus.set(text);
            this.playSound(outcome.kind === 'took' ? 'menuConfirm' : 'menuCancel');
        } finally {
            this.taking = false;
        }
    }

    /** A take's line, in Chansey's own words. */
    private takeLine(outcome: HeldItemOutcome, member: PmdRosterEntry): string {
        if (outcome.kind === 'took') {
            return this.t('story.register.notice.took', { item: this.getItemName(outcome.itemId) });
        }
        if (outcome.kind !== 'refused') return '';
        if (outcome.reason === 'stuck') return this.stuckLine(member);
        if (outcome.reason === 'awaiting-rescue') return this.t('story.register.notice.held-awaiting-rescue', { name: outcome.name });
        if (outcome.reason !== 'no-room') return '';
        return this.t('story.register.notice.take-no-room', { item: this.getItemName(outcome.held ?? member.heldItem ?? '') });
    }

    private stuckLine(member: PmdRosterEntry): string {
        return this.t('story.bag.sticky.heldBlocked', {
            item: this.getItemName(member.heldItem ?? ''),
            pokemon: this.nameOf(member),
        });
    }

    /** The menu closes first, so the dialog has the keys and the pad. */
    protected useItem(itemId: string): void {
        this.playSound('menuConfirm');
        this.closeMenu();
        openTownItemUse(this.dialogService, { itemId, source: 'bag' });
    }

    protected skipTutorial(): void {
        this.closeMenu();
        void this.tutorialSkip.request();
    }

    private confirmSelection(): void {
        if (this.menuState() === 'main') {
            switch (this.mainRows()[this.selectedIndex()]) {
                case 'bag': return this.openItems();
                case 'team': return this.openTeamPage();
                case 'travel': return this.openTravelPage();
                case 'online': return this.openOnline();
                case 'friends': return this.openFriendsPage();
                case 'wiki': return this.openWiki();
                case 'skip': return this.skipTutorial();
                case 'settings': return this.openAudioSettings();
                case 'devTools': return this.openDevTools();
            }
            return;
        }
        if (this.menuState() === 'team') {
            const member = this.party()[this.selectedIndex()];
            if (member) return this.openMemberStatus(member);
            switch (TEAM_ROWS[this.selectedIndex() - this.party().length]) {
                case 'moves': return this.openMoves();
                case 'rename': return this.openTeamName();
            }
            return;
        }
        if (this.menuState() === 'travel') return this.travelTo(this.travelRows()[this.selectedIndex()]);
        if (this.menuState() === 'friends') {
            switch (this.friendsRows()[this.selectedIndex()]) {
                case 'card': return this.openOwnCard();
                case 'list': return this.openFriends();
            }
            return;
        }
        if (this.menuState() === 'online') {
            switch (this.onlineRows()[this.selectedIndex()]) {
                case 'zosma': return this.openWorldRoster();
                case 'bug': return this.openIssueReport();
            }
            return;
        }
        // Most items are view-only: the info panel already describes the row
        // the cursor is on. A Gummi, a TM or a vitamin opens its use, and a
        // held item comes off (`activate`).
        const entries = this.entries();
        const entry = entries[Math.min(this.list()?.cursor() ?? 0, entries.length - 1)];
        if (entry) this.activate(entry);
    }

    /** Back from a sub-page lands on the row that opened it. */
    private goBack(): void {
        if (this.menuState() === 'moves') {
            this.menuState.set('team');
            this.selectedIndex.set(this.teamRow('moves'));
            this.playSound('menuCancel');
            return;
        }
        const origin = PAGE_ORIGIN[this.menuState()];
        if (origin) {
            this.menuState.set('main');
            this.selectedIndex.set(Math.max(0, this.row(origin)));
            this.playSound('menuCancel');
        } else {
            this.closeMenu();
        }
    }

    /**
     * Through `UiSfxService`, the one guard for a UI blip: it never throws,
     * and a blip the boot gave up on (an iPhone before iOS 18.4 that found
     * no file it could decode, a failed download) is loaded again in the
     * background instead of staying silent for the session.
     */
    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}
