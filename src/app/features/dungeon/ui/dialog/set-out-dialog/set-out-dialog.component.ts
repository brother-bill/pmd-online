import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
    type Signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { hasModifierKey } from '@angular/cdk/keycodes';
import {
    LibGameButtonDirective,
    LibGameScrollStripComponent,
    LibInfoTipComponent,
    LibGamepadButton,
    LibGamepadService,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { RegionIconComponent } from '../../../../../shared/components/region-icon/region-icon.component';
import { REGION_ICON_IDS, type RegionIconId } from '../../../../../shared/components/region-icon/region-icon.types';
import { GateMapComponent } from '../../../../town/ui/world-map/gate-map.component';
import { storyLayer, type StoryLayerView } from '../../../../town/ui/world-map/story-layer';
import type { DungeonDef } from '../../../../../shared/config/dungeon-registry';
import { DUNGEON_REGISTRY, dungeonName } from '../../../../../shared/config/dungeon-registry';
import { BALANCE, BOARD } from '../../../../../shared/config/balance.config';
import { PIT_ID } from '../../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../../shared/config/raid-config';
import { REGIONS, dungeonIdsInRegion, getRegion, placementFor } from '../../../../../shared/config/regions/regions.config';
import {
    STORY_PLACE_IDS,
    STORY_PLACE_LOCKED_KEYS,
    STORY_PLACE_NAME_KEYS,
    isStoryPlace,
    storyPlaceOpen,
} from '../../../../../shared/config/regions/story-places';
import { buildGateSnapshot } from '../../../../story/services/gate-snapshot';
import {
    WORLD_MAP,
    WORLD_MAP_DAILY_NODE,
    WORLD_MAP_PIT_NODE,
    WORLD_MAP_RAID_NODE,
    WORLD_MAP_WEEKLY_NODE,
    getWorldMapNode,
} from '../../../../../shared/config/town/world-map.config';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { withoutEarlierFloors, type PmdSeededRecord } from '../../../../../shared/lib/records/seeded-records';
import { seededEventPanel, seededGateEntries, seededPresetInfo, weeklyAttemptAsk } from './seeded-gate';
import { SeededAttemptsService } from '../../../services/seeded-attempts.service';
import { SeededReleaseStore } from '../../../services/seeded-release.store';
import { askSeededChoice } from '../seeded-choice-dialog/seeded-choice-dialog.component';
import type { SeededBoardData } from '../seeded-board-dialog/seeded-board-dialog.component';
import { SEEDED_BUILD_GENERATOR, seededNewFloorsKey, seededStatusLine } from '../../../lib/seeded-entry';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID, SEEDED_WEEKLY_REWARDED_ID, seededPresetEntry } from '../../../lib/seeded-run';
import { seededPresetForWeekKey } from '@singularity/pmd-contracts';
import { activeGateEvents, type ActiveGateEvent } from '../../../config/gate-events';
import {
    CAMPAIGN_ROUTE,
    routeActStates,
    routeBeats,
    storyActStates,
    storyLineRoutes,
    type CampaignRouteAct,
    type RouteActState,
} from '../../../../story/lib/campaigns/campaign-route';
import { StoryDevStateService } from '../../../../../core/services/dev-state/story-dev-state.service';
import { JIRACHI_FESTIVAL_DAY, JIRACHI_WEEK_LENGTH, jirachiDayBeat, jirachiFestivalDue, type JirachiWeekState } from '../../../../story/lib/jirachi-week';
import { availableStoryQuests, storyBeatIds, tutorialSettled, type StoryQuestDef } from '../../../../story/config/story-quests';
import { dungeonsInReach } from '../../../../story/lib/notice-reach';
import { rankForRp } from '../../../lib/progression';
import { rowSlotsUsed } from '../../../../../shared/lib/items/item-stacking';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../story/services/progression.service';
import { StoryQuestService } from '../../../../story/services/story-quest.service';
import { StoryDirectorService, type StoryClockNudge } from '../../../../story/services/story-director.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import type { PmdRosterEntry, PmdRunState } from '../../../../../core/services/database/database.service';
import { RaidScheduleService } from '../../../services/raid-schedule.service';
import { DungeonSpawnTablesService } from '../../../services/dungeon-spawn-tables.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PartyInviteService } from '../../../../multiplayer/services/party-invite.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../../shared/enums/scenes';
import { formatLocalDateTime } from '../../../../../shared/lib/time/local-time';
import { intlLocale } from '../../../../../shared/lib/util/intl-locale';
import { isUnderLevel, teamTopLevel } from '../dungeon-select-dialog/dungeon-entry-info';
import {
    SPECIALS_OPEN_AFTER,
    levelRangeLabel,
    regionRow,
    type DungeonRow,
    type GateRow,
    type GateRowContext,
} from '../dungeon-select-dialog/gate-rows';
import { STORY_DESCENTS, storyDescentFor } from '../../../../story/config/story-descents.config';
import type { StoryDescentDef } from '../../../../story/config/story-descents.config';
import { revealedStoryDepth } from '../../../lib/floor-reveal';
import { entryInfo, gateEntrants, type EntryInfo, type EntryTarget, type GateInfoContext } from '../dungeon-select-dialog/gate-info';
import { pitOrderInfo } from '../dungeon-select-dialog/pit-order-info';
import { openWorldRoster } from '../../../../multiplayer/ui/dialog/world-roster/world-roster-dialog.component';
import {
    FILTERED_GATE_TABS,
    defaultGateTab,
    eventChips,
    gateEmptyText,
    gateTabName,
    gateTabs,
    type EventFilter,
    type GateTab,
} from './gate-tabs';
import { SetOutDetailComponent } from './detail/set-out-detail.component';
import { gateDetail, type GateDetail } from './detail/gate-detail';
import { jirachiEventPanel, raidEventPanel, raidTitle, type EventPanel } from './detail/event-panel';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { getDungeonById } from '../../../../../shared/config/dungeon-registry';
import { actDetail, regionDetail, storyRunDetail } from './detail/route-detail';
import type { WaitingStoryRun } from '../../../../story/config/story-runs.config';
import { gateWildlife, type GateWildlife } from './detail/wildlife';
import { gateMaterials, type GateMaterials } from './detail/materials';
import { placeKindLine } from './detail/place-kind';
import {
    placeRequests,
    regionRequestCounts,
    requestCounts,
    type PlaceMissionDoc,
    type PlaceRequestCounts,
    type PlaceRequest,
} from './detail/place-requests';
import {
    actItemId,
    actLabel,
    defaultStoryLine,
    eventItems,
    eventKindsPresent,
    favoriteItems,
    freeItems,
    pickedCurrentAct,
    pickedStoryLine,
    regionStrip,
    regionVisit,
    storyItems,
    storyPlaceVisit,
    storyLineStrip,
    storyWaiting,
    type SetOutItem,
    type SetOutListContext,
    type SetOutRow,
} from './set-out-rows';
import { GateThumbComponent } from './gate-thumb.component';
import { requestTotal, requestsSpoken, rowBadges, type RowBadges } from './row-badges';
import { storyNextItemId, storyNextLineId, storyNextReason, storyNextTarget } from './story-next';
import type { StoryJournalRow } from '../../../../story/lib/story-journal';
import {
    gateRegionDefault,
    readGateNoticesOnly,
    readGateRegion,
    readMoneyWarnSnoozedUntil,
    shouldWarnCarriedMoney,
    snoozeMoneyWarn,
    writeGateNoticesOnly,
    writeGateRegion,
} from './gate-prefs';
import {
    CarriedMoneyDialogComponent,
    type CarriedMoneyWarningAnswer,
    type CarriedMoneyWarningData,
} from '../carried-money-dialog/carried-money-dialog.component';
import { SetOutFooterComponent } from './footer/set-out-footer.component';
import { setOutLayoutFor, setOutShortFor, type SetOutLayout } from './set-out-layout';
import { detailScrollStep } from './detail-scroll';
import { lastPlace, lastPlaceAct, lastPlaceItemId } from './last-place';
import { settingOutMembers, type SettingOutMember } from './footer/setting-out';
import { joinablePartyRuns, type JoinablePartyRun } from './footer/party-runs';
import { BULLETIN_BOARD_DIALOG } from '../../../../../core/dialogs/bulletin-board.dialog';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';

/** Visit [region] (doc 68 §5, doc 69 R2): walk to the region's own map. */
export interface SetOutVisit {
    readonly kind: 'visit';
    readonly regionId: string;
    readonly sceneKey: string;
}

/** A story run left for later (R74), started from the Story tab: the square launches it as a story run. */
export interface SetOutStoryRun {
    readonly kind: 'story-run';
    readonly runId: string;
}

/**
 * Join the party's run in progress (doc 50 §7a.5): the square asks the party
 * where its run is (`PartyRejoinService.locatePartyRun`) and follows it as a
 * mid-run join. `dungeonId` names the run to join when the party is split
 * across two; null takes the first run any member claims.
 */
export interface SetOutJoinRun {
    readonly kind: 'join-run';
    readonly dungeonId: string | null;
}

/** What the gate closes with: a place (or the Pit/Raid/seeded sentinel), a visit, a story run, a join, or nothing. */
export type SetOutResult = DungeonDef | SetOutVisit | SetOutStoryRun | SetOutJoinRun;

/**
 * What the gate may open with (`WorldMapService.openGate`): a row to start
 * on. The board's Daily Descent notice opens the gate on that run's row
 * (doc 87 §4.4: "a notice on the daily board that opens the same entry"),
 * and a region map opens it on one of its doors, or on itself (doc 68 §5).
 */
export interface SetOutDialogData {
    /**
     * Where the gate opens, by id, read in this order:
     * - a region's id: Free Exploration with that region picked on the strip
     *   (for this open only; the device's remembered pick is not changed),
     *   the cursor on its first open place;
     * - a placed dungeon's id: Free Exploration with its region picked, its
     *   route unfolded, and the cursor on its row;
     * - a special row's id (`SEEDED_DAILY_ID`, the Pit, the Raid): Events,
     *   with its cursor there.
     */
    readonly focus?: string;
    /**
     * The dungeon the player last went to, when the gate opens with no
     * `focus` (owner 2026-12-23): its group is unfolded, and the cursor and
     * focus are on its row. One that is locked or gone changes nothing.
     */
    readonly lastDungeon?: string;
}

/** List or Map: the two views of the one gate (doc 69 §9, decided 2026-11-03). */
export type SetOutView = 'list' | 'map';

/** The pad button that is Play Together (doc 69 §6.2 "Gate"). */
const PAD_PLAY_TOGETHER = 'pmdSetOutPlayTogether';
/** The pad button that is Visit for the region picked on the strip (doc 69 §6.2 "Gate"). */
const PAD_VISIT = 'pmdSetOutVisit';
/** The right stick pushed up or down: scroll the detail (Discord dec7). */
const PAD_DETAIL_UP = 'pmdSetOutDetailUp';
const PAD_DETAIL_DOWN = 'pmdSetOutDetailDown';
/** Start on a pad presses Enter! (#6365). */
const PAD_ENTER = 'pmdSetOutEnter';

/** The Events row a special map node stands for (the Pit, the Raid, a seeded run), or null for a region. */
function specialRowIdOfNode(nodeId: string): string | null {
    switch (nodeId) {
        case WORLD_MAP_PIT_NODE:
            return PIT_ID;
        case WORLD_MAP_RAID_NODE:
            return RAID_ID;
        case WORLD_MAP_DAILY_NODE:
            return SEEDED_DAILY_ID;
        case WORLD_MAP_WEEKLY_NODE:
            return SEEDED_WEEKLY_ID;
        default:
            return null;
    }
}

/**
 * Set Out Exploring: the Dungeon Gate (doc 69 §4), and since the owner's
 * playtest of 2026-11-03 the ONE surface for choosing where to go: the
 * world map is its Map view, not a second destination.
 *
 * ```
 * [K] header: signpost, title, List | Map, the frame's X; under it, one
 *     banner line: the Lantern Festival while it is due, or else the nudge
 *     of a beat that waits for real time (`clockNudge`)
 * [N] rail (tabs) │ [O] list, or the map │ [P] detail (one scroller; [M]
 *     requests taken/8 heads its Requests section)
 * [Q] footer: one line of setting out, Invite, Play Together, a Join per
 *     party run in progress, Enter
 * ```
 *
 * The rows are `gate-rows.ts`'s and the info behind the detail is
 * `gate-info.ts`'s, shared with the old gate. Launching is the old door's:
 * the dialog closes with a `DungeonDef` (or the Pit/Raid sentinel). A story
 * run left for later (R74) closes it with a `SetOutStoryRun` instead, and
 * the square launches that as the story run it is.
 *
 * ## One navigation model (owner 2026-12-12, #6365 item 1)
 *
 * Side by side, the cursor IS the selection: moving the list's cursor (or
 * the map's) moves the detail, and the footer's Enter!, which names the
 * place, enters it. Activating a place row (A, Enter, a click) enters
 * nothing and marks nothing: Enter! is the only way in, so a double-click
 * to read a place never sets out (owner 2026-12-06). A fold still folds.
 * Nothing is ever
 * "chosen", so there is no state for B/Escape to undo: they, the backdrop
 * and the frame's X close the gate. Start on a pad presses Enter!.
 *
 * On a phone the detail is a page of its own. Choosing a row opens it, and
 * the page has one way back, a bar pinned at its top ("‹ <tab>"); B,
 * Escape and the backdrop do the same, and focus goes back to the row the
 * page came from. The footer never carries a Back.
 *
 * Focus is never moved to Enter (owner 2026-11-03: "Moving focus … to the
 * Enter button is not good accessibility"): it is reached by Tab or the
 * pad's walk like any control. The only focus moves are the ones where the
 * focused element disappears (a phone's detail page and back, a map node
 * picking a region). Under the recommended level, Enter asks first, in a
 * confirm whose focus opens on its safe answer.
 *
 * ## Free Exploration: one region at a time (owner 2026-12-12, #6365 item 3)
 *
 * A strip of region buttons over the list picks the region it lists (each
 * a pressed-state `libGameBtn` with the region's icon and name; a shut one
 * shows a lock, stays pickable, and its list says why it is shut; an open
 * one shows its requests). The picked region's places follow, its routes
 * still folding, and "Has requests" filters within it. The picked region's
 * Visit sits at the strip's end while it is reached and has a map, and pad
 * Y is that Visit. A region node on the Map view picks the same region. The
 * pick is remembered on this device (`gate-prefs.ts`); a remembered region
 * that is unknown or shut falls back to the most recently reached one. The
 * strip is one roving toolbar, so it is one Tab stop and one row of the
 * pad's walk: Left/Right along it, Down on to the list.
 *
 * ## Favorites (owner 2026-12-24)
 *
 * Every dungeon's row has a star beside it, a toggle of its own: pressing it
 * never selects for Enter! or opens a phone's detail page. The starred ones
 * list on the Favorites tab, wherever they are. The stars are in the save
 * (`favorite-dungeons.ts`), not on the device. A shut place has no star
 * until it opens; one already starred keeps it, so it can be taken off.
 *
 * ## Keyboard, pad, touch (doc 69 §6.2)
 *
 * Rail: Up/Down along it, Right on to the list. Region strip: Left/Right
 * along it, Home/End, Down on to the list. List: Up/Down, Home/End,
 * the triggers page it, Left back to the rail, Right to the row's star, or to a
 * seeded run's new-floors icon. LB/RB (Q/E) cycle the rail
 * from anywhere. X on a pad is Play Together, Start is Enter!. Every
 * control is a `libGameBtn` or a cursor row, so a finger reaches all of it.
 */
@Component({
    selector: 'app-set-out-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameScrollStripComponent,
        LibInfoTipComponent,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        RegionIconComponent,
        SetOutDetailComponent,
        SetOutFooterComponent,
        GateThumbComponent,
        GateMapComponent,
    ],
    host: {
        '[attr.data-layout]': 'layout()',
        '[attr.data-view]': 'view()',
        '[attr.data-short]': 'short() ? "" : null',
        '[attr.data-low]': 'low() ? "" : null',
    },
    template: `
        <!-- On a phone's screen the frame fills it and scrolls as one column;
             fillBody="rest" keeps Enter, the gate's one action, on the first
             screen there: the list and the detail take what the title and
             the footer leave (2026-12-01). On a SHORT screen (a phone held
             sideways) that left the list a few rows, so there nothing in the
             gate scrolls by itself: the title, the filters, a screenful of the
             list, the whole detail and the footer are the frame's one column
             (owner 2027-01-01). The X is the gate's Close, shown
             always except on a phone's detail page, where the back bar is
             the way out and B and Escape go back with it. -->
        <app-pmd-dialog-frame
            [label]="t('set_out.dialog_label')"
            [closable]="page() === 'list'"
            [scroll]="low() ? 'body' : 'none'"
            [size]="low() ? 'auto' : 'full'"
            fillBody="rest">
            <!-- On an upright phone this whole block is the pinned title row
                 (data-pmd-frame-pin). List and Map stand beside the title, or
                 on a row of their own under it where they do not fit: the
                 title is never cut, and wraps if it has to. -->
            <div class="gate-head" pmdDialogHeader data-pmd-frame-pin>
                <div class="gate-title">
                    <!-- The emblem: a pixel signpost (owner: the compass "isn't
                         even drawn right"). Decorative; the title names it. -->
                    <svg class="emblem" viewBox="0 0 16 16" aria-hidden="true" focusable="false" shape-rendering="crispEdges">
                        <rect x="6" y="6" width="4" height="10" fill="#3a230e" />
                        <rect x="7" y="6" width="2" height="9" fill="#a0662c" />
                        <rect x="1" y="1" width="11" height="6" fill="#3a230e" />
                        <rect x="12" y="2" width="1" height="4" fill="#3a230e" />
                        <rect x="13" y="3" width="1" height="2" fill="#3a230e" />
                        <rect x="2" y="2" width="9" height="4" fill="#f2c14e" />
                        <rect x="11" y="3" width="2" height="2" fill="#f2c14e" />
                        <rect x="3" y="3" width="5" height="1" fill="#b07d1f" />
                        <rect x="4" y="7" width="11" height="6" fill="#3a230e" />
                        <rect x="3" y="8" width="1" height="4" fill="#3a230e" />
                        <rect x="2" y="9" width="1" height="2" fill="#3a230e" />
                        <rect x="5" y="8" width="9" height="4" fill="#f2c14e" />
                        <rect x="3" y="9" width="2" height="2" fill="#f2c14e" />
                        <rect x="7" y="9" width="5" height="1" fill="#b07d1f" />
                    </svg>
                    <h2 class="title">{{ t('set_out.title') }}</h2>
                </div>
                <!-- List | Map: two pressed-state buttons, one group. A press
                     keeps focus where it is (it never moves on a view change). -->
                <div class="views" role="group" [attr.aria-label]="t('set_out.view.label')">
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="view-btn"
                        data-set-out-view="list"
                        [attr.aria-pressed]="view() === 'list'"
                        (click)="setView('list')">
                        <span class="view-glyph" aria-hidden="true">☰</span>{{ t('set_out.view.list') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="view-btn"
                        data-set-out-view="map"
                        [attr.aria-pressed]="view() === 'map'"
                        (click)="setView('map')">
                        <span class="view-glyph" aria-hidden="true">◈</span>{{ t('set_out.view.map') }}
                    </button>
                </div>
            </div>
            <!-- One line at a time: the Lantern Festival while Jirachi's day 4
                 is due (#5705), or else the beat a real-time clock holds (doc
                 70 §15.3, the Long Walk waiting for dusk), so the wait is on
                 screen. The live region is always there and empty until the
                 line arrives, so a screen reader hears it once, politely. -->
            <div class="gate-nudge-live" pmdDialogHeader role="status" data-set-out-nudge-live>
                @if (bannerLine(); as nudge) {
                <p class="gate-nudge" data-set-out-nudge [attr.data-set-out-festival]="nudge.festival ? '' : null">
                    {{ t(nudge.key, nudge.params) }}
                </p>
                }
            </div>

            <div class="gate" [attr.data-page]="page()">
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="rail"
                    [tabs]="tabs()"
                    [selected]="tab()"
                    [orientation]="layout() === 'wide' ? 'vertical' : 'horizontal'"
                    [overflow]="layout() === 'wide' ? 'scroll' : 'wrap'"
                    [ariaLabel]="t('set_out.rail_label')"
                    (selectedChange)="selectTab($event)" />

                <div
                    class="places"
                    role="tabpanel"
                    [attr.data-enter-from]="enterFrom()"
                    (animationend)="listEntered($event)"
                    [id]="strip.panelId(tab())"
                    [attr.aria-labelledby]="strip.tabId(tab())">
                    @if (view() === 'map') {
                    <app-gate-map
                        class="map"
                        [story]="storyView()"
                        [cursor]="mapCursor()"
                        [scope]="scopeRegion()"
                        [specials]="specialsOpen()"
                        [seededStatus]="seededNodeStatus()"
                        [raidName]="raidName()"
                        [requests]="mapRequests()"
                        (cursorChange)="mapCursor.set($event)"
                        (choose)="chooseNode($event)" />
                    } @else {
                    @if (tab() === 'free') {
                    <!-- Free Exploration's region strip: one toolbar (one Tab
                         stop; the arrows walk it), each region a pressed-state
                         button named in full by its aria-label (the lock, the
                         requests and the story's marker in words), then the
                         picked region's Visit at the end, outside the scroller
                         so it never scrolls away. -->
                    <div class="region-bar" libRovingToolbar data-set-out-regions [attr.aria-label]="t('set_out.regions.label')">
                        <lib-game-scroll-strip class="region-strip" [prevLabel]="t('scroll_strip.back')" [nextLabel]="t('scroll_strip.on')">
                            @for (entry of regionButtons(); track entry.id) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="region-btn"
                                libRovingToolbarItem
                                [attr.data-set-out-region]="entry.id"
                                [attr.data-open]="entry.open ? '' : null"
                                [attr.aria-pressed]="entry.picked"
                                [attr.aria-label]="entry.aria"
                                (click)="pickRegion(entry.id)">
                                @if (entry.icon; as icon) {
                                <app-region-icon class="region-btn-icon" [region]="icon" [size]="16" />
                                }
                                @if (!entry.open) {
                                <span class="region-btn-lock" aria-hidden="true">🔒</span>
                                }
                                <span class="region-btn-name">{{ entry.name }}</span>
                                <!-- The same two badges as a row: the marker, then the
                                     region's requests as one number (its words are
                                     in the button's aria-label). -->
                                @if (entry.storyNext) {
                                <span class="badge next" data-set-out-story-next><span aria-hidden="true">⚑ {{ t('set_out.row.story_next_short') }}</span><span class="sr-only">{{ storyNextLabel() }}</span></span>
                                }
                                @if (entry.requestTotal > 0) {
                                <span class="badge requests" aria-hidden="true">▤{{ entry.requestTotal }}</span>
                                }
                            </button>
                            }
                        </lib-game-scroll-strip>
                        @if (visitTarget(); as target) {
                        <button
                            type="button"
                            libGameBtn
                            class="region-visit"
                            libRovingToolbarItem
                            data-set-out-visit
                            [attr.aria-label]="target.aria"
                            (click)="visit(target.regionId)">
                            {{ target.label }}{{ visitPadHint() }}
                        </button>
                        }
                    </div>
                    <p class="region-line" data-set-out-region-line>{{ regionLine() }}</p>
                    }
                    @if (tab() === 'story') {
                    @let lines = storyLineButtons();
                    @if (lines.length > 1) {
                    <!-- The Story tab's story picker (#6365 item 4): one
                         toolbar like the region strip, each story a
                         pressed-state button named in full (its act, and the
                         story's marker when the next step is in that story). -->
                    <div class="region-bar" libRovingToolbar data-set-out-story-lines [attr.aria-label]="t('set_out.story.lines_label')">
                        <lib-game-scroll-strip class="region-strip" [prevLabel]="t('scroll_strip.back')" [nextLabel]="t('scroll_strip.on')">
                            @for (entry of lines; track entry.id) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="region-btn"
                                libRovingToolbarItem
                                [attr.data-set-out-story-line]="entry.id"
                                [attr.aria-pressed]="entry.picked"
                                [attr.aria-label]="entry.aria"
                                (click)="pickStoryLine(entry.id)">
                                <span class="region-btn-name">{{ entry.name }}</span>
                                @if (entry.storyNext) {
                                <span class="badge next" data-set-out-story-next><span aria-hidden="true">⚑ {{ t('set_out.row.story_next_short') }}</span><span class="sr-only">{{ storyNextLabel() }}</span></span>
                                }
                            </button>
                            }
                        </lib-game-scroll-strip>
                    </div>
                    <p class="region-line" data-set-out-story-line-progress>{{ storyLineProgress() }}</p>
                    } @else if (lines.length === 1) {
                    <!-- One story: its name and act as a heading, nothing to pick. -->
                    <h3 class="story-line-head" data-set-out-story-line-head>
                        <!-- &ngsp; keeps a space between the two for a screen reader (the gap alone is CSS). -->
                        <span class="story-line-name">{{ lines[0].name }}</span>&ngsp;<span class="story-line-act">{{ lines[0].progress }}</span>
                    </h3>
                    }
                    }
                    @if (chips().length > 0) {
                    <!-- One compact row of filters over the list: "Has
                         requests" (Story, Free Exploration), or the Events
                         tab's type chips. -->
                    <div class="chips-row" role="group" [attr.aria-label]="t('set_out.filter.label')">
                        @for (chip of chips(); track chip.key) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="filter-chip"
                            [attr.data-set-out-chip]="chip.key"
                            [attr.aria-pressed]="chip.pressed"
                            [attr.aria-label]="chip.aria ?? null"
                            (click)="pressChip(chip.key)">
                            @if (chip.check) {
                            <span class="chip-box" aria-hidden="true">{{ chip.pressed ? '✓' : '' }}</span>
                            }{{ chip.label }}
                        </button>
                        }
                    </div>
                    }
                    @for (key of [listKey()]; track key) {
                    @if (items().length > 0) {
                    <ul
                        class="place-list"
                        [appPmdCursorList]="items()"
                        pageSize="auto"
                        #list="appPmdCursorList"
                        [ariaLabel]="listLabel()">
                        @for (slot of list.window(); track slot.item.id) { @let item = slot.item; @let row = item.row;
                        <li [appPmdCursorRow]="slot">
                            @if (isGroup(row)) {
                            <!-- A group header (a region, a route, an act): a
                                 fold, styled as a label, not as a place. -->
                            <button
                                type="button"
                                libGameBtn
                                variant="ghost"
                                class="group"
                                [attr.data-kind]="row.kind"
                                [attr.data-depth]="item.depth"
                                [class.locked]="isLocked(row)"
                                [attr.aria-expanded]="isFold(row) ? expandedOf(row) : null"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (focus)="list.pointTo(slot.index)"
                                (click)="choose(item, slot.index)">
                                <span class="fold" aria-hidden="true">{{ foldGlyph(row) }}</span>
                                <span class="group-name">{{ groupLabel(row) }}</span>
                                @if (item.id === storyNextId()) {
                                <span class="badge next" data-set-out-story-next><span aria-hidden="true">⚑ {{ t('set_out.row.story_next_short') }}</span><span class="sr-only">{{ storyNextLabel() }}</span></span>
                                }
                                <span class="group-meta">{{ groupMeta(row) }}</span>
                            </button>
                            } @else {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="place"
                                [attr.data-kind]="row.kind"
                                [attr.data-depth]="item.depth"
                                [attr.data-kicker]="item.kicker?.key ?? null"
                                [class.locked]="isLocked(row)"
                                [attr.aria-disabled]="isInert(row) ? 'true' : null"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (focus)="list.pointTo(slot.index)"
                                (click)="choose(item, slot.index)">
                                <app-gate-thumb
                                    [tileset]="row.kind === 'dungeon' ? row.def.tileset : null"
                                    [bossSpecies]="row.kind === 'dungeon' ? row.def.boss.species : null"
                                    [cleared]="row.kind === 'dungeon' && row.cleared"
                                    [unlocked]="!isLocked(row)"
                                    [regionId]="regionOf(row)"
                                    [glyph]="glyphFor(row)" />
                                <span class="place-text">
                                    @if (row.kind === 'dungeon') {
                                    <span class="name">{{ isNamed(row) ? nameOf(row.def) : '???' }}</span>
                                    <span class="line">{{ dungeonLine(item) }}</span>
                                    } @else {
                                    <span class="name">{{ row.label }}</span>
                                    <span class="line">{{ specialLine(item) }}</span>
                                    }
                                </span>
                                <!-- At most two badges (#6365 item 2, row-badges.ts):
                                     a glyph each with its words for a screen reader,
                                     the shape telling them apart, so color is never
                                     the only cue (1.4.1). The ones past the cap are
                                     said in words only. -->
                                @if (badgesOf(item); as badges) {
                                <span class="badges" data-set-out-badges>
                                    @for (badge of badges.shown; track badge.key) {
                                    <span
                                        [class]="'badge ' + badge.key"
                                        [attr.data-set-out-badge]="badge.key"
                                        [attr.data-set-out-story-next]="badge.key === 'next' ? '' : null"><span aria-hidden="true">{{ badge.glyph }}{{ badge.key === 'next' ? ' ' : '' }}{{ badge.text }}</span><span class="sr-only">{{ badge.spoken }}</span></span>
                                    }
                                    @if (badges.more.length > 0) {
                                    <span class="sr-only" data-set-out-badges-more>{{ badgesMoreSpoken(badges) }}</span>
                                    }
                                </span>
                                }
                            </button>
                            @if (starOf(row); as star) {
                            <!-- The favorite star: its own button beside the
                                 row, one Right (or Tab) from it. Filled or
                                 hollow, so the shape says it too (1.4.1); the
                                 name never changes, aria-pressed does. -->
                            <button
                                type="button"
                                libGameBtn
                                variant="ghost"
                                class="star"
                                [attr.data-set-out-star]="star.id"
                                [attr.aria-pressed]="star.on"
                                [attr.aria-label]="star.label"
                                [attr.aria-disabled]="favorites() ? null : 'true'"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (focus)="list.pointTo(slot.index)"
                                (click)="toggleFavorite(star.id, slot.index)">
                                <span aria-hidden="true">{{ star.on ? '★' : '☆' }}</span>
                            </button>
                            }
                            @if (newFloorsOf(row); as floors) {
                            <!-- New floors since the run's day or week began
                                 (doc 87 §12), where a dungeon has its star:
                                 one Right (or Tab) from the row. -->
                            <lib-info-tip
                                class="new-floors"
                                [attr.data-set-out-new-floors]="row.kind"
                                [label]="floors.label"
                                (focusin)="list.pointTo(slot.index)">{{ floors.text }}</lib-info-tip>
                            }
                            }
                        </li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="list" />
                    } @else {
                    <p class="empty" role="status">{{ emptyText() }}</p>
                    }
                    }
                    }
                </div>

                @if (page() === 'detail') {
                <!-- A phone's detail page: its one way back, pinned over the
                     detail in the rail's place, always in the same spot. -->
                <div class="page-bar">
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="page-back"
                        data-set-out-page-back
                        [attr.aria-label]="t('set_out.detail.back_to', { tab: tabName() })"
                        (click)="back()">
                        <span class="page-back-glyph" aria-hidden="true">‹</span>{{ tabName() }}
                    </button>
                </div>
                }

                <app-pmd-scroll-shell class="detail-shell" thin>
                    <!-- Named by reference, not aria-label: appPmdDialogScroll
                         owns this host's role and aria-label (a region only
                         while it overflows) and reads its name from here. -->
                    <div
                        #detailScroller
                        class="detail"
                        aria-labelledby="set-out-detail-label"
                        [appAutoScrollOverflow]="!low()"
                        autoScrollAxis="y"
                        [appPmdDialogScroll]="!low()"
                        (scroll)="measureDetail()">
                        <span id="set-out-detail-label" class="sr-only">{{ t('set_out.detail.label') }}</span>
                        <app-set-out-detail
                            [detail]="detail()"
                            [eventPanel]="eventPanel()"
                            [wildlife]="wildlife()"
                            [materials]="materials()"
                            [placeKind]="placeKind()"
                            [requests]="requests()"
                            [requestsShown]="requestsShown()"
                            [takenOverall]="requestsTaken()"
                            [takenMax]="requestsMax"
                            [emptyText]="detailEmptyText()"
                            [accepting]="acceptingStoryQuests()"
                            [storyNotice]="storyNotice()"
                            (takeStoryQuests)="acceptStoryQuests()"
                            (openWiki)="openWiki($event)"
                            (openSeededBoard)="openSeededBoard($event)"
                            (openPitMoves)="openPitMoves()"
                            (openRequest)="openRequest($event)" />
                    </div>
                    <!-- "There is more below": the owner could not tell the
                         detail scrolls. A fade and a word, decorative (the
                         region is announced as scrollable by its directive). -->
                    @if (detailMore()) {
                    <span class="more" aria-hidden="true">{{ detailMoreText() }} ▾</span>
                    }
                </app-pmd-scroll-shell>
            </div>

            <app-set-out-footer
                pmdDialogFooter
                [members]="members()"
                [bagSummary]="bagSummary()"
                [ruleLine]="ruleLine()"
                [warning]="underLevelLabel()"
                [enterLabel]="enterLabel()"
                [showInvite]="session.inWorld()"
                [padHint]="playTogetherPadHint()"
                [enterPadHint]="enterPadHint()"
                [compact]="short()"
                [joinRuns]="joinRuns()"
                (enter)="enter()"
                (playTogether)="openPlayTogether()"
                (invite)="openInvite()"
                (joinRun)="joinRun($event)" />
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
                /* The pane is zoomed (--ui-dialog-zoom, about 3 at 1080p and
                   3.5 at 1440p), so every px here is about three real ones:
                   text sizes as authored, spacing kept tight (owner: "the
                   text size is fine, it's the padding/spacing"). */
                --gate-gap: var(--ui-space-3);
            }

            /* Clear of the frame's X, which sits over the header's end. */
            .gate-head {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-4);
                min-width: 0;
                margin: 0 calc(var(--pmd-frame-close-size, 28px) + var(--ui-space-2)) var(--ui-space-2) 0;
            }

            /* Under the title line, clear of the X like it. */
            .gate-nudge-live {
                margin-right: calc(var(--pmd-frame-close-size, 28px) + var(--ui-space-2));
            }

            .gate-nudge {
                margin: 0 0 var(--ui-space-2);
                padding: var(--ui-space-1, 2px) var(--ui-space-3);
                border-left: 3px solid var(--pmd-gold);
                border-radius: var(--ui-radius-sm);
                background: color-mix(in srgb, var(--pmd-gold) 12%, transparent);
                color: var(--pmd-gold-bright);
                font-size: 0.75rem;
                line-height: 1.3;
            }

            /* As wide as the title in one line, so what does not fit beside
               it goes under it; then it may take the row, and wrap. */
            .gate-title {
                flex: 1 1 auto;
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                min-width: 0;
            }

            /* The signpost, square on a 16-unit grid, drawn at a whole
               multiple of it so its pixels stay pixels. */
            .emblem {
                flex: none;
                width: var(--ui-icon-lg);
                height: var(--ui-icon-lg);
                display: block;
            }

            .title {
                margin: 0;
                color: var(--pmd-gold-bright);
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .views {
                flex: none;
                display: flex;
            }

            .view-btn {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                min-height: max(var(--ui-target-min), calc(24px * var(--ui-chrome, 1)));
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-4);
                font-size: 12px;
                line-height: 1.2;
            }

            .view-btn:first-child {
                border-top-right-radius: 0;
                border-bottom-right-radius: 0;
            }

            .view-btn:last-child {
                border-top-left-radius: 0;
                border-bottom-left-radius: 0;
                margin-left: -1px;
            }

            .view-glyph {
                line-height: 1;
            }

            /* The columns. Grid areas, so each layout moves the same pieces. */
            .gate {
                flex: 1 1 auto;
                min-height: 0;
                height: 100%;
                display: grid;
                grid-template-columns: minmax(96px, 116px) minmax(0, 1fr) minmax(0, 1.05fr);
                grid-template-rows: minmax(0, 1fr);
                grid-template-areas: 'rail places detail';
                gap: var(--gate-gap);
            }

            :host([data-view='map']) .gate {
                grid-template-columns: minmax(96px, 116px) minmax(0, 1.6fr) minmax(0, 1fr);
            }

            .rail {
                grid-area: rail;
                min-height: 0;
                --pmd-tab-font-size: 12px;
                --pmd-tab-min-height: max(var(--ui-target-min), calc(30px * var(--ui-chrome, 1)));
            }

            .places {
                grid-area: places;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
                min-height: 0;
                min-width: 0;
            }

            /* A map node's press brings the list in from the side away from
               the node (doc 41 section 7.2). --ui-motion-shift, 0 under reduced
               motion, takes the travel out and leaves the fade. No fill mode,
               so no transform outlives the slide. */
            .places[data-enter-from] {
                --enter-x: calc(12px * var(--ui-motion-shift, 1));
                animation: set-out-list-enter 160ms ease-out;
            }

            .places[data-enter-from='left'] {
                --enter-x: calc(-12px * var(--ui-motion-shift, 1));
            }

            /* The travel is cut at the columns' edge, so the frame around
               them has nothing to scroll to. Clip, not hidden: hidden would be
               a scroller itself, and focusing a row could scroll it. */
            .gate:has(> .places[data-enter-from]) {
                overflow-x: clip;
            }

            @keyframes set-out-list-enter {
                from {
                    opacity: 0;
                    transform: translateX(var(--enter-x));
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }

            .map {
                flex: 1 1 auto;
                min-height: 0;
            }

            .chips-row {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2);
            }

            .filter-chip {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                min-height: max(var(--ui-target-min), calc(24px * var(--ui-chrome, 1)));
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-4);
                border-radius: 999px;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.2;
            }


            /* The box is drawn, so the toggle reads as one with or without
               colour; the tick is its pressed state. */
            .chip-box {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 10px;
                height: 10px;
                border: 1px solid currentColor;
                border-radius: calc(2px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), 9px);
                line-height: 1;
            }

            /* The region strip: the scroller takes the room, Visit keeps its own. */
            .region-bar {
                display: flex;
                align-items: center;
                gap: var(--ui-space-2);
                min-width: 0;
            }

            .region-strip {
                flex: 1 1 auto;
                min-width: 0;
                --lib-game-scroll-strip-gap: var(--ui-space-2);
                --lib-game-scroll-strip-padding: var(--ui-space-1, 2px);
            }

            .region-btn,
            .region-visit {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                min-height: max(var(--ui-target-min), calc(26px * var(--ui-chrome, 1)));
                /* 5px: the focus ring is painted 5px in from the border edge, so less puts it on the name. */
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.2;
                white-space: nowrap;
            }

            .region-visit {
                flex: none;
            }

            .region-btn-icon,
            .region-btn-lock {
                flex: none;
                line-height: 1;
            }

            .region-btn-lock {
                font-size: max(var(--ui-text-floor, 0px), 9px);
            }

            .region-btn:not([data-open]) .region-btn-name {
                color: #e0d6b8;
            }

            .story-line-head {
                display: flex;
                align-items: baseline;
                gap: var(--ui-space-3);
                min-width: 0;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 12px);
                font-weight: normal;
                line-height: 1.2;
            }

            .story-line-name {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                color: var(--pmd-gold);
            }

            .story-line-act {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), 10px);
                color: var(--pmd-info);
            }

            .region-line {
                margin: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .detail-shell {
                grid-area: detail;
                position: relative;
                min-height: 0;
                min-width: 0;
            }

            .detail {
                height: 100%;
                min-height: 0;
                padding-right: var(--ui-space-1);
            }

            .more {
                position: absolute;
                left: 0;
                right: var(--ui-space-5);
                bottom: 0;
                padding: calc(14px * var(--ui-chrome, 1)) 0 var(--ui-space-1);
                background: linear-gradient(rgba(14, 21, 44, 0), rgba(14, 21, 44, 0.95) 60%);
                color: var(--pmd-gold-bright);
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1.2;
                text-align: center;
                pointer-events: none;
            }

            /* A phone: the rail as a strip over the list; choosing a row
               pushes the detail as its own page, its back bar where the
               rail was. */
            :host([data-layout='narrow']) .gate,
            :host([data-layout='narrow'][data-view='map']) .gate {
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: auto minmax(0, 1fr);
                grid-template-areas:
                    'rail'
                    'places';
            }

            :host([data-layout='narrow']) .gate[data-page='detail'] {
                grid-template-areas:
                    'back'
                    'detail';
            }

            :host([data-layout='narrow']) .gate[data-page='list'] .detail-shell,
            :host([data-layout='narrow']) .gate[data-page='detail'] .places,
            :host([data-layout='narrow']) .gate[data-page='detail'] .rail {
                display: none;
            }

            .page-bar {
                grid-area: back;
                display: flex;
                min-width: 0;
            }

            .page-back {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                max-width: 100%;
                min-height: max(var(--ui-target-min), calc(28px * var(--ui-chrome, 1)));
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-4);
                overflow: hidden;
                font-size: 0.75rem;
                line-height: 1.2;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .page-back-glyph {
                font-size: 1rem;
                line-height: 1;
            }

            @media (pointer: coarse) {
                .page-back {
                    min-height: 44px;
                }
            }

            /* A short screen: the frame's column is the one scroller. The list
               with its pager (or the map) is a screen of it, under the X, and
               the filters are above that; the detail is as long as it is. */
            :host([data-low]) .gate {
                height: auto;
                grid-template-rows: auto;
                --gate-screen: calc(var(--pmd-frame-fill-h) - var(--pmd-frame-pin-cover) - var(--ui-space-2));
            }

            :host([data-low][data-layout='narrow']) .gate {
                grid-template-rows: auto auto;
            }

            :host([data-low]) .places {
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                align-content: start;
            }

            /* The map's own shape, so it has no bars above and below. */
            :host([data-low]) .map {
                aspect-ratio: 16 / 9;
                max-height: var(--gate-screen);
            }

            :host([data-low]) .place-list {
                height: calc(var(--gate-screen) - 44 * var(--ui-real-px, 1px));
            }

            :host([data-low]) .detail {
                height: auto;
            }

            /* A phone on its side: the title and the footer give the map and
               the list their room (owner 2026-12-27). */
            :host([data-short]) app-pmd-dialog-frame.pmd-frame-fill {
                --pmd-frame-pad-y: calc(3px * var(--ui-chrome, 1));
                --pmd-frame-pin-pad: 0px;
                --pmd-dialog-pad-x: calc(4px * var(--ui-chrome, 1));
            }

            :host([data-short][data-view='map'][data-layout='wide']) .gate {
                grid-template-columns: minmax(96px, 108px) minmax(0, 1.35fr) minmax(0, 1fr);
            }

            /* A long phone: the map is as wide as its height lets it be drawn,
               so it has no bars above and below (owner 2026-12-28). */
            @media (min-aspect-ratio: 2/1) {
                :host([data-short][data-view='map'][data-layout='wide']) .gate {
                    grid-template-columns: minmax(84px, 96px) minmax(0, 2.1fr) minmax(0, 1fr);
                }
            }

            :host([data-short]) .emblem {
                width: var(--ui-icon-md);
                height: var(--ui-icon-md);
            }

            :host([data-short]) .gate-head {
                margin-bottom: var(--ui-space-1);
            }

            :host([data-short]) .gate-nudge {
                margin-bottom: var(--ui-space-1);
                font-size: 0.6875rem;
            }

            .place-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* Rows are pixel-uniform (the cursor list measures one stride for
               all of them): one fixed height for places and group headers,
               with the 5px the inset focus ring needs on every side (the
               ring clearance, dialog-focus-indicator.spec.ts). The nesting
               indent is a margin, so the padding stays a plain floor. */
            .place-list li {
                display: flex;
                gap: var(--ui-space-1);
            }

            .place,
            .group {
                flex: 1 1 0;
                min-width: 0;
                margin-left: var(--row-indent);
                height: 36px;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                gap: var(--ui-space-3);
                margin-bottom: var(--ui-space-1);
                color: inherit;
                font: inherit;
                text-align: left;
                cursor: pointer;
                --row-indent: 0px;
            }

            [data-depth='1'] {
                --row-indent: var(--ui-space-5);
            }

            [data-depth='2'] {
                --row-indent: calc(24px * var(--ui-chrome, 1));
            }

            .place {
                position: relative;
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-3) calc(5px * var(--ui-chrome, 1)) calc(5px * var(--ui-chrome, 1));
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.22);
                border-radius: calc(3px * var(--ui-chrome, 1));
                --gate-thumb-w: var(--ui-icon-lg);
                --gate-thumb-h: var(--ui-icon-md);
                --gate-thumb-icon-scale: 0.7;
                --gate-thumb-glyph: 11px;
            }

            /* The new-floors icon, in the star's place and centered on the row. */
            .new-floors {
                flex: none;
                height: 36px;
                align-items: center;
            }

            /* The favorite star: the row's height, so the finger's target is
               as tall as the row's own. */
            .star {
                flex: none;
                width: max(var(--ui-target-min), calc(28px * var(--ui-chrome, 1)));
                height: 36px;
                box-sizing: border-box;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                margin-bottom: var(--ui-space-1);
                padding: calc(5px * var(--ui-chrome, 1));
                font-size: 0.875rem;
                line-height: 1;
                color: var(--pmd-gold-bright);
            }

            /* The nesting, drawn: a guide line down the indent of every
               place under a group, so a region visibly holds its places. */
            .place[data-depth='1']::before,
            .place[data-depth='2']::before {
                content: '';
                position: absolute;
                top: calc(-3px * var(--ui-chrome, 1));
                bottom: calc(-3px * var(--ui-chrome, 1));
                left: calc(-1 * var(--ui-space-4));
                border-left: 2px solid rgba(255, 213, 79, 0.45);
            }

            .place[data-kind='pit'],
            .place[data-kind='raid'] {
                background: rgba(186, 104, 200, 0.14);
            }

            .place.locked {
                opacity: 0.8;
            }

            .group {
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-3) calc(5px * var(--ui-chrome, 1)) calc(5px * var(--ui-chrome, 1));
                background: transparent;
                border: 0;
                border-bottom: 1px solid rgba(255, 213, 79, 0.35);
                border-radius: 0;
            }

            .fold {
                flex: none;
                width: 10px;
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1;
                color: var(--pmd-gold-bright);
            }

            .group-name {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.2;
                letter-spacing: 0.05em;
                text-transform: uppercase;
                color: var(--pmd-gold-bright);
            }

            .group.locked .group-name {
                color: #e0d6b8;
            }

            .group-meta {
                flex: none;
                max-width: 45%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .place-text {
                flex: 1 1 auto;
                min-width: 0;
                display: flex;
                flex-direction: column;
            }

            .name,
            .line {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .name {
                font-size: 12px;
                font-weight: bold;
                line-height: 1.05;
            }

            .line {
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1.05;
                color: var(--pmd-info);
            }

            .badges {
                flex: none;
                display: flex;
                gap: calc(3px * var(--ui-chrome, 1));
            }

            .badge {
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1.2;
                white-space: nowrap;
            }

            /* The story's ✦ and the ✓ are gold; their shapes tell them apart. */
            .badge.cleared,
            .badge.story {
                color: var(--pmd-gold-bright);
            }

            /*
             * The story's next place (owner 2026-12-09): the gate's one
             * outlined badge, gold like the unread count, with a flag and a
             * word, so neither the color nor the shape is the only cue.
             */
            .badge.next {
                flex: none;
                padding: 0 calc(3px * var(--ui-chrome, 1));
                border: 1px solid var(--pmd-gold-bright);
                border-radius: calc(3px * var(--ui-chrome, 1));
                background: color-mix(in srgb, var(--pmd-gold) 18%, transparent);
                color: var(--pmd-gold-bright);
                font-weight: bold;
            }

            .badge.requests {
                color: var(--pmd-info);
            }

            .empty {
                margin: var(--ui-space-3) 0;
                font-size: 12px;
                line-height: 1.3;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SetOutDialogComponent {
    protected readonly t = injectText();
    private readonly dialogRef = inject<DialogRef<SetOutResult | undefined>>(DialogRef);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly storyQuestService = inject(StoryQuestService);
    private readonly story = inject(StoryStateService);
    private readonly director = inject(StoryDirectorService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly raidSchedule = inject(RaidScheduleService);
    protected readonly session = inject(PartySessionService);
    private readonly invites = inject(PartyInviteService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly crashReports = inject(CrashReportService);
    /** The spawn tables Local wildlife reads; fetched on demand when the gate opens (#4924). */
    private readonly spawnTables = inject(DungeonSpawnTablesService);
    /** The tables' load failed (and was reported): the section is left out, not left on "checking". */
    private readonly spawnTablesFailed = signal(false);
    /** False in the community build: the raid panel notes there is no server. */
    private readonly online = inject(ONLINE_FEATURES);
    private readonly serverClock = inject(ServerClock);
    private readonly scenes = inject(SceneService);
    private readonly seededReleases = inject(SeededReleaseStore);
    private readonly seededAttempts = inject(SeededAttemptsService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly openedWith = inject<SetOutDialogData | null>(DIALOG_DATA, { optional: true });
    private readonly handbook = inject(HANDBOOK);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    protected readonly requestsMax = BOARD.maxAcceptedMissions;

    protected readonly layout = signal<SetOutLayout>('wide');
    protected readonly view = signal<SetOutView>('list');
    /** The side the list is sliding in from after a map node's press; null at rest and for every other way to the list. */
    protected readonly enterFrom = signal<'left' | 'right' | null>(null);
    /** A short pane (a phone held sideways): the chrome gives the list its room. */
    protected readonly short = signal(false);
    /** A short screen, where the frame scrolls the whole gate as one column (its `fill-low`). */
    protected readonly low = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_SHORT_SCREEN_QUERY);

    /** The tab the player picked, or null to follow `defaultGateTab`. */
    private readonly tabPick = signal<GateTab | null>(null);
    /** The Events tab's type chip. */
    protected readonly eventFilter = signal<EventFilter>('all');
    /** The region remembered on this device, as read when the gate opened (checked by `scopeRegion`). */
    private readonly storedRegion = readGateRegion();
    /** The region picked on the strip or the map in this open, shut ones included; null until one is. */
    private readonly regionPick = signal<string | null>(null);
    /**
     * The region Free Exploration lists: this open's pick, else the one
     * remembered here while it is reached, else the most recently reached.
     * A gate that opens here on the last dungeon lists that dungeon's region
     * in place of the remembered one.
     */
    protected readonly scopeRegion = computed(() => {
        const pick = this.regionPick();
        if (pick && (getRegion(pick) || isStoryPlace(pick))) return pick;
        const last = this.lastPlace();
        if (last && !this.lastAct()) return last.regionId;
        return gateRegionDefault(this.storedRegion, REGIONS, id => this.progress.isRegionArrived(id));
    });
    /** The node under the map's cursor (selection in the Map view). */
    protected readonly mapCursor = signal<string | null>(null);
    /** The story line picked on the Story tab in this open; null follows `defaultStoryLine`. */
    private readonly storyLinePick = signal<string | null>(null);
    /** The story browser's dev slot previews unreleased acts, and so the lines that hold only those. */
    private readonly storyDev = inject(StoryDevStateService);
    /**
     * Every playable story line and its acts (#6365 item 4): the Story tab's
     * picker and lists, its marker and the beats the act states read. Nothing
     * here names the main line; the world map's story layer still reads it alone.
     */
    private readonly storyLines = computed(() => storyLineRoutes({ preview: this.storyDev.devSlot() }));

    /** dungeonId → accepted-mission count. */
    private readonly missionCounts = signal<Record<string, number>>({});
    /** The save's mission docs (G4: requests for a place, the board's "taken"). */
    private readonly missionDocs = signal<readonly PlaceMissionDoc[]>([]);
    /**
     * Today's daily jobs for this team, the ones the bulletin board shows
     * (`TownRecordsService.postDailyJobs`). None until `loadStoryQuests` has
     * read the save.
     */
    private readonly board = signal<readonly Mission[]>([]);
    /** The "Has requests" filter, remembered on this device. */
    protected readonly noticesOnly = signal(readGateNoticesOnly());
    /** The dungeons starred in this save; null until it has been read (a star pressed before then does nothing). */
    protected readonly favorites = signal<ReadonlySet<string> | null>(null);
    /** The story places this save has opened (Evensong after `epilogue.evensong`), read through `evaluateGate`. */
    private readonly openStoryPlaces = signal<ReadonlySet<string>>(new Set());
    /** Which route beats this save has played (act states, G5). */
    private readonly playedBeats = signal<ReadonlySet<string>>(new Set());
    /** The last Jirachi day played, 0 before day 1 (the Events countdown, G6). */
    private readonly jirachiDay = signal(0);
    /** The week as the director reads it (why the next day waits), for the event panel. */
    private readonly jirachiWeek = signal<JirachiWeekState | null>(null);
    /** The director has answered for the week (or failed to): the banner waits for it. */
    private readonly jirachiWeekRead = signal(false);
    /** Day 4, the Lantern Festival, is due right now: the banner and the Events row name the Landing. */
    private readonly festivalDue = computed(() => jirachiFestivalDue(this.jirachiWeek()));
    /** Sky Tower's story is done: Jirachi's last day needs it. */
    private readonly skyTowerDone = signal(false);
    /**
     * The clock's `now()`, re-read every second while the gate is open: the
     * event panel's countdowns read it, and the banner's "is it open yet".
     */
    private readonly now = signal(this.serverClock.now());
    /** `now` to the minute: the seeded rows' "time left" moves once a minute, not every second. */
    private readonly nowMinute = computed(() => Math.floor(this.now().getTime() / 60_000));
    /** The seeded runs' record (doc 87 §4.4, SR-3): today's attempt and the week's best. */
    private readonly seededRecord = signal<PmdSeededRecord>({});
    /** That read, settled either way. */
    private seededRecordRead: Promise<void> = Promise.resolve();
    private readonly expandedOverride = signal<Readonly<Record<string, boolean>>>({});
    protected readonly party = signal<PmdRosterEntry[]>([]);
    private readonly raidClaimed = signal(false);
    private readonly storyQuests = signal<StoryQuestDef[]>([]);
    /** Dungeons where going in can still move the story on (the Story flag and beacons). */
    private readonly storyDungeons = signal<ReadonlySet<string>>(new Set());
    /** Story runs whose beat is due (R74): rows under their act on the Story tab. */
    private readonly storyRuns = signal<readonly WaitingStoryRun[]>([]);
    /** The Team Log's Story page, as the director reads it: what the marker points at. */
    private readonly storyJournal = signal<readonly StoryJournalRow[]>([]);
    /** Dungeon id → the story descent's floors, while one applies (doc 69 D16). */
    private readonly storyDescents = signal<ReadonlyMap<string, StoryDescentDef>>(new Map());
    protected readonly bagSummary = signal('');
    protected readonly acceptingStoryQuests = signal(false);
    protected readonly storyNotice = signal('');
    /** A beat that waits for real time (the gate's banner), with the story's params, or null. */
    private readonly clockNudge = signal<{ nudge: StoryClockNudge; params: Record<string, string> } | null>(null);
    /** Its clock has let it in, maybe while the gate stood open. */
    private readonly clockNudgeOpen = computed(() => {
        const at = this.clockNudge()?.nudge.opensAt;
        return !at || this.now().getTime() >= at.getTime();
    });
    /**
     * The banner's one line (#5705): the Lantern Festival while it is due,
     * otherwise the nudge of a beat that waits for real time: when its clock
     * opens, in the player's own time, then that it has. A scene that plays
     * on entering the square tells a player already standing there to step
     * out and back. Any such nudge gives way to the festival.
     * Nothing shows until the week has been read, so the live region gets
     * its line once rather than a nudge and then the festival over it.
     */
    protected readonly bannerLine = computed<{ key: string; params: Record<string, string | number>; festival: boolean } | null>(() => {
        if (!this.jirachiWeekRead()) return null;
        if (this.festivalDue()) {
            return { key: 'set_out.festival_due', params: { day: JIRACHI_FESTIVAL_DAY, total: JIRACHI_WEEK_LENGTH }, festival: true };
        }
        const waiting = this.clockNudge();
        if (!waiting) return null;
        const { nudge, params } = waiting;
        if (nudge.opensAt && !this.clockNudgeOpen()) {
            return { key: nudge.heldKey, params: { ...params, time: formatLocalDateTime(nudge.opensAt) }, festival: false };
        }
        if (!nudge.openKey) return null;
        const standingThere = nudge.inSquare && this.scenes.currentScene()?.scene?.key === Scenes.HubWorld;
        return { key: standingThere ? 'story.campaign.nudge.square-reenter' : nudge.openKey, params, festival: false };
    });
    /** The detail overflows below what is shown (the "More below" cue). */
    protected readonly detailMore = signal(false);

    /**
     * A phone's detail page: the row it is open for, or null on the list.
     * Only ever set in the narrow layout (`choose`), and cleared when the
     * pane widens: side by side there is no page, and no state at all.
     */
    private readonly pageRow = signal<string | null>(null);
    private releaseClaim: (() => void) | null = null;

    private readonly list = viewChild(PmdCursorListDirective);
    private readonly detailPane = viewChild(SetOutDetailComponent);
    private readonly detailScroller = viewChild<ElementRef<HTMLElement>>('detailScroller');

    private readonly translate = (key: string, params?: Record<string, string | number>): string =>
        this.t(key, params);

    /** A dungeon row's name in the player's language. */
    protected nameOf(def: DungeonDef): string {
        return dungeonName(this.translate, def);
    }

    // ─── rows (gate-rows.ts) ───

    private readonly rowContext: Signal<GateRowContext> = computed(() => {
        const counts = this.missionCounts();
        const overrides = this.expandedOverride();
        return {
            t: this.translate,
            isUnlocked: id => this.progress.isUnlocked(id),
            isCleared: id => this.progress.isCleared(id),
            isRegionArrived: id => this.progress.isRegionArrived(id),
            whyDungeonLocked: id => this.progression.whyDungeonLocked(id),
            whyRegionLocked: id => this.progression.whyRegionLocked(id),
            whyThreadLocked: id => this.progression.whyThreadLocked(id),
            missionCount: id => counts[id] ?? 0,
            isExpanded: (groupId, open) => overrides[groupId] ?? (open || groupId === this.lastActId()),
            storyDescent: id => this.storyDescents().get(id) ?? null,
        };
    });

    protected readonly specialsOpen = computed(() => this.progress.isCleared(SPECIALS_OPEN_AFTER));

    /** The floor generator this build plays the seeded runs on (#7345). */
    private readonly seededGenerator = inject(SEEDED_BUILD_GENERATOR);

    /** The seeded runs' input: the record, today's and this week's keys, the clock to the minute, the build's generator. */
    private readonly seededInput = computed(() => ({
        t: this.translate,
        record: withoutEarlierFloors(this.seededRecord(), this.seededReleases.today(), this.seededGenerator),
        dayKey: this.serverClock.gameDay(),
        weekKey: this.serverClock.gameWeek(),
        clock: { now: new Date(this.nowMinute() * 60_000), lang: this.trans.getCurrentLang() },
        released: this.seededReleases.today(),
        reward: this.seededAttempts.weeklyReward(),
        generatorVersion: this.seededGenerator,
    }));

    /** The Daily Descent's and the Weekly Trial's rows (doc 87 §4.4, `seeded-gate.ts`). */
    private readonly seededEntries = computed(() => seededGateEntries(this.seededInput()));

    /** The seeded nodes' status lines on the map. */
    protected readonly seededNodeStatus = computed(() => {
        const input = this.seededInput();
        return { daily: seededStatusLine(input, 'daily'), weekly: seededStatusLine(input, 'weekly') };
    });

    private readonly raidWeek = computed(() => this.raidSchedule.current() ?? this.raidSchedule.localWeek());
    protected readonly raidName = computed(() => raidTitle(this.translate, this.raidWeek().raid));

    /** Every line's acts' states, keyed by campaign id (act numbers repeat across lines). */
    private readonly actStates = computed<ReadonlyMap<string, RouteActState>>(() => {
        const played = this.playedBeats();
        return storyActStates(
            this.storyLines().flatMap(line => line.acts),
            beat => played.has(beat),
        );
    });

    /** The main route's act states by number: what the world map's story layer reads. */
    private readonly mainActStates = computed<ReadonlyMap<number, RouteActState>>(() => {
        const played = this.playedBeats();
        return routeActStates(CAMPAIGN_ROUTE, beat => played.has(beat));
    });

    private readonly events = computed<ActiveGateEvent[]>(() =>
        activeGateEvents({
            gameDay: this.serverClock.gameDay(),
            jirachiDay: this.jirachiDay(),
            jirachiWeekLength: JIRACHI_WEEK_LENGTH,
            jirachiFestivalDue: this.festivalDue(),
        }),
    );

    private readonly counts = computed(() => requestCounts(this.board(), this.missionDocs(), this.storyQuests()));

    /** Region node → its open places' requests: the map's pins (story and board apart). */
    protected readonly mapRequests = computed<ReadonlyMap<string, PlaceRequestCounts>>(() => {
        const counts = this.counts();
        const out = new Map<string, PlaceRequestCounts>();
        for (const region of REGIONS) {
            const sum = regionRequestCounts(counts, dungeonIdsInRegion(region.id), id => this.progress.isUnlocked(id));
            if (sum) out.set(region.id, sum);
        }
        return out;
    });

    private readonly listContext = computed<SetOutListContext>(() => ({
        t: this.translate,
        rows: this.rowContext(),
        lines: this.storyLines(),
        storyLine: this.storyLinePick(),
        actStates: this.actStates(),
        storyDungeons: this.storyDungeons(),
        storyRuns: this.storyRuns(),
        requestCounts: this.counts(),
        noticesOnly: this.noticesOnly(),
        events: this.events(),
        specials: {
            pit: this.specialsOpen(),
            raid: this.specialsOpen() ? { name: this.raidName(), claimed: this.raidClaimed() } : null,
            seeded: this.specialsOpen() ? this.seededEntries() : null,
        },
        scopeRegion: this.scopeRegion(),
        openStoryPlaces: this.openStoryPlaces(),
        eventFilter: this.eventFilter(),
        favorites: this.favorites() ?? new Set(),
    }));

    private readonly eventCount = computed(() => eventItems({ ...this.listContext(), eventFilter: 'all' }).length);

    protected readonly tabs = computed(() => {
        const current = pickedCurrentAct(this.listContext());
        return gateTabs(this.translate, {
            currentAct: current ? actLabel(this.translate, current) : null,
            events: this.eventCount(),
            favorites: favoriteItems(this.listContext()).length > 0 || this.tabPick() === 'favorites',
        });
    });

    /** What says whether a story scene waits, and in which line. */
    private readonly storyContext = computed(() => ({
        lines: this.storyLines(),
        actStates: this.actStates(),
        storyDungeons: this.storyDungeons(),
        storyRuns: this.storyRuns(),
        rows: this.rowContext(),
    }));

    private readonly storyWaits = computed(() => storyWaiting(this.storyContext()));

    // ─── the dungeon last entered (`last-place.ts`) ───

    /** The dungeon the gate opens on, or null: none known, it is locked or gone, or the gate was opened for a row. */
    private readonly lastPlace = computed(() =>
        this.openedWith?.focus ? null : lastPlace(this.openedWith?.lastDungeon, this.progress),
    );

    /** The act the gate opens with unfolded for it; null when the gate opens on Free Exploration. */
    private readonly lastAct = computed(() =>
        this.storyWaits()
            ? lastPlaceAct(this.lastPlace(), defaultStoryLine(this.storyContext())?.acts ?? [], act =>
                  this.actStates().get(act.campaignId),
              )
            : null,
    );

    private readonly lastActId = computed(() => {
        const act = this.lastAct();
        return act ? actItemId(act) : null;
    });

    /**
     * Story when a scene waits in an open place, else Free Exploration. The
     * last dungeon is in the list either way: when no act of the Story tab
     * lists it, the gate opens on Free Exploration, which does.
     */
    private readonly defaultTab = computed(() =>
        defaultGateTab(this.storyWaits() && (!this.lastPlace() || this.lastAct() !== null)),
    );

    /** The open tab: the player's pick while that tab exists, else the default. */
    protected readonly tab = computed<GateTab>(() => {
        const pick = this.tabPick();
        const shown = this.tabs().map(tab => tab.key);
        return pick && shown.includes(pick) ? pick : this.defaultTab();
    });

    /** Does the filter apply to the open tab (Story and Free Exploration)? */
    protected readonly filterApplies = computed(() => FILTERED_GATE_TABS.has(this.tab()));

    /** The list for the open tab (doc 69 §4 [N]). */
    protected readonly items = computed<SetOutItem[]>(() => {
        const ctx = this.listContext();
        switch (this.tab()) {
            case 'story':
                return storyItems(ctx);
            case 'free':
                return freeItems(ctx);
            case 'events':
                return eventItems(ctx);
            case 'favorites':
                return favoriteItems(ctx);
        }
    });

    /**
     * The one place the story needs next (owner 2026-12-09: players got lost
     * here), read from the Team Log's own journal; null when it needs nothing
     * the gate holds.
     */
    private readonly storyNext = computed(() =>
        storyNextTarget(this.storyJournal(), this.storyRuns(), id => this.progress.isUnlocked(id)),
    );

    /** The list item that carries the gold marker: the place, or the closed fold holding it. */
    protected readonly storyNextId = computed(() => storyNextItemId(this.items(), this.storyNext(), this.storyLines()));

    /** The marker's words for a screen reader: "Next for the story", then the log's reason. */
    protected readonly storyNextLabel = computed(() => {
        const target = this.storyNext();
        return target ? this.t('set_out.row.story_next', { reason: storyNextReason(this.translate, target) }) : '';
    });

    /** Rebuild the list (and reset its cursor) when what it lists changes in kind. */
    protected readonly listKey = computed(
        () =>
            `${this.tab()}|${this.scopeRegion() ?? ''}|${this.pickedLineId() ?? ''}|${this.eventFilter()}|${this.noticesOnly()}`,
    );

    // ─── the Story tab's story picker (#6365 item 4) ───

    /** The story line the Story tab lists: the pick, else the one with a scene waiting, else the first. */
    private readonly pickedLineId = computed(() => pickedStoryLine(this.listContext())?.line.id ?? null);

    /**
     * The story line holding the story's next entry, when the Story tab lists
     * another line: its picker button carries the gold marker, so there is
     * still exactly one.
     */
    private readonly storyNextLine = computed(() => {
        if (this.tab() !== 'story' || this.storyNextId() !== null) return null;
        const line = storyNextLineId(this.storyNext(), this.storyLines());
        return line !== this.pickedLineId() ? line : null;
    });

    /**
     * The playable story lines: one is the tab's heading, two or more its
     * picker's buttons, each named in full (its progress and the marker in
     * words).
     */
    protected readonly storyLineButtons = computed(() => {
        const nextLine = this.storyNextLine();
        return storyLineStrip(this.listContext()).map(entry => {
            const storyNext = entry.id === nextLine;
            const aria = [entry.name, entry.progress, storyNext ? this.storyNextLabel() : ''].filter(Boolean).join(', ');
            return { ...entry, storyNext, aria };
        });
    });

    /** The picked line's progress, on the line under the picker. */
    protected readonly storyLineProgress = computed(() => this.storyLineButtons().find(entry => entry.picked)?.progress ?? '');

    // ─── Free Exploration's region strip ───

    /** The picked region as its group row: the line over the list, and the detail while the list is empty. */
    private readonly pickedRegionItem = computed<SetOutItem | null>(() => {
        const id = this.scopeRegion();
        const region = id ? getRegion(id) : undefined;
        if (!region) return null;
        const row = regionRow(this.rowContext(), region, this.progress.isRegionArrived(region.id), false);
        return { id: row.id, row, kicker: null, required: null, act: null, campaignId: null, beacon: false, story: 0, board: 0, note: null, depth: 0, eventKind: null };
    });

    /** Over the list: an open region's open count and tiers, a shut one's rumor. */
    protected readonly regionLine = computed(() => {
        if (isStoryPlace(this.scopeRegion())) return this.t('set_out.regions.place_line');
        const row = this.pickedRegionItem()?.row;
        if (row?.kind !== 'region') return '';
        return row.open ? `${row.blurb} · ${row.level}` : row.blurb;
    });

    /**
     * The region holding the story's next place, when the list does not
     * show that place (another region is picked, or the filter left it out):
     * its strip button carries the gold marker instead, so there is still
     * exactly one.
     */
    private readonly storyNextRegion = computed(() => {
        const target = this.storyNext();
        if (this.tab() !== 'free' || target?.kind !== 'dungeon' || this.storyNextId() !== null) return null;
        return placementFor(target.dungeonId)?.regionId ?? null;
    });

    /** The strip's buttons, each named in full for a screen reader. */
    protected readonly regionButtons = computed(() => {
        const nextRegion = this.storyNextRegion();
        return regionStrip(this.listContext()).map(entry => {
            const storyNext = entry.id === nextRegion;
            const aria = [
                entry.name,
                entry.open ? '' : this.t('set_out.row.locked'),
                requestsSpoken(this.translate, entry.requests),
                storyNext ? this.storyNextLabel() : '',
            ]
                .filter(Boolean)
                .join(', ');
            const icon = REGION_ICON_IDS.includes(entry.id as RegionIconId) ? (entry.id as RegionIconId) : null;
            return { ...entry, icon, storyNext, aria, requestTotal: requestTotal(entry.requests) };
        });
    });

    /** The chips over the list: the tab's own filter. */
    protected readonly chips = computed(() => {
        const out: { key: string; label: string; pressed: boolean; check?: boolean; aria?: string }[] = [];
        if (this.filterApplies()) {
            out.push({ key: 'requests', label: this.t('set_out.filter.notices'), pressed: this.noticesOnly(), check: true });
        }
        if (this.tab() === 'events') {
            for (const chip of eventChips(this.translate, eventKindsPresent(this.listContext()))) {
                out.push({ key: `event:${chip.key}`, label: chip.label, pressed: this.eventFilter() === chip.key });
            }
        }
        return out;
    });

    /** The open tab's name: the list's label and the phone's back bar. */
    protected readonly tabName = computed(() => gateTabName(this.translate, this.tab()));

    protected readonly listLabel = computed(() =>
        this.t('set_out.list_label', { tab: this.tabName(), total: this.items().length }),
    );

    /** What an empty list says: a shut region why it is shut, a filter how to undo it, else the tab's own sentence. */
    protected readonly emptyText = computed(() => {
        const place = this.scopeRegion();
        if (this.tab() === 'free' && isStoryPlace(place)) {
            return this.openStoryPlaces().has(place)
                ? this.t('set_out.regions.place_empty', { place: this.t(STORY_PLACE_NAME_KEYS[place]) })
                : this.t('set_out.detail.locked_line', { reason: this.t(STORY_PLACE_LOCKED_KEYS[place]) });
        }
        const region = this.pickedRegionItem()?.row;
        if (this.tab() === 'free' && region?.kind === 'region' && !region.open) {
            return this.t('set_out.detail.locked_line', { reason: region.level });
        }
        return gateEmptyText(this.translate, this.tab(), this.filterApplies() && this.noticesOnly());
    });

    /**
     * The detail pane's sentence with nothing selected: the tab's own empty
     * state. Not on Favorites, whose sentence is about the list alone.
     */
    protected readonly detailEmptyText = computed(() => {
        if (this.items().length > 0) return this.t('set_out.detail.pick');
        return this.tab() === 'favorites' ? '' : this.emptyText();
    });

    // ─── the story layer, fed from what the gate already read ───

    protected readonly storyView = computed<StoryLayerView | null>(() =>
        storyLayer({
            t: this.translate,
            route: CAMPAIGN_ROUTE,
            states: this.mainActStates(),
            isCleared: id => this.progress.isCleared(id),
            storyDungeons: this.storyDungeons(),
            peers: this.session.isActive() ? this.session.peers() : [],
        }),
    );

    // ─── row presentation ───

    protected isGroup(row: SetOutRow): boolean {
        return row.kind === 'region' || row.kind === 'route' || row.kind === 'act';
    }

    protected foldGlyph(row: SetOutRow): string {
        if (this.isLocked(row)) return '🔒';
        return this.expandedOf(row) ? '▾' : '▸';
    }

    protected groupLabel(row: SetOutRow): string {
        return 'label' in row ? row.label : '';
    }

    /** A header's right-hand line: "2 of 5 open", the tier, or why it is shut. */
    protected groupMeta(row: SetOutRow): string {
        switch (row.kind) {
            case 'region':
                return row.open ? row.blurb : row.level;
            case 'route':
                return row.level;
            case 'act':
                return `${row.band} · ${row.met}/${row.needed}`;
            default:
                return '';
        }
    }

    protected levelRange(min: number, max: number, boss: number): string {
        return levelRangeLabel(this.translate, min, max, boss);
    }

    protected glyphFor(row: SetOutRow): string {
        switch (row.kind) {
            case 'dungeon':
                return row.unlocked ? String(row.def.index) : '🔒';
            case 'act':
                return '';
            case 'story-run':
                return '✦';
            default:
                return row.glyph;
        }
    }

    /** The region whose icon stands in a row's thumbnail slot (doc 69 §8.2). */
    protected regionOf(row: SetOutRow): string | null {
        switch (row.kind) {
            case 'dungeon':
                return placementFor(row.def.id)?.regionId ?? null;
            case 'region':
                return row.groupId;
            case 'act':
                return row.regionId;
            case 'story-run':
                return null;
            case 'pit':
                return 'pit';
            case 'raid':
                return 'raid';
            case 'daily':
                return 'daily';
            case 'weekly':
                return 'weekly';
            default:
                return null;
        }
    }

    protected isLocked(row: SetOutRow): boolean {
        if (row.kind === 'dungeon') return !row.unlocked;
        if (row.kind === 'act') return row.state === 'locked' || row.state === 'soon';
        if (row.kind === 'region' || row.kind === 'route') return !row.open;
        return false;
    }

    /**
     * Is this a place that cannot be entered, announced as disabled? Only
     * side by side: on a phone choosing it opens its detail page (`choose`),
     * so it is not announced as disabled there. Its line still says Locked.
     */
    protected isInert(row: SetOutRow): boolean {
        if (this.layout() === 'narrow') return false;
        return row.kind === 'dungeon' && !row.unlocked;
    }

    /**
     * A shut place is "???" until the game has named it, and an event on it
     * names it: the event's panel and its story both say where it is (Wish
     * Cave in Jirachi's Week), so the row and the detail's heading say so too.
     */
    protected isNamed(row: DungeonRow): boolean {
        return row.unlocked || this.eventPlaces().has(row.def.id);
    }

    /** The places an event is on now. */
    private readonly eventPlaces = computed<ReadonlySet<string>>(
        () => new Set(this.events().flatMap(event => (event.def.dungeonId ? [event.def.dungeonId] : []))),
    );

    /** Rows that fold a group: a region, a route, an open act. */
    protected isFold(row: SetOutRow): boolean {
        return row.kind === 'region' || row.kind === 'route' || (row.kind === 'act' && !this.isLocked(row));
    }

    protected expandedOf(row: SetOutRow): boolean {
        return 'expanded' in row ? row.expanded : false;
    }

    /**
     * Each row's badges, at most two (`rowBadges`, #6365 item 2): the
     * story's marker, a scene waiting, the place's requests as one count,
     * cleared. Null where a row has none to show (a shut place, a group, the
     * Pit and the raid).
     */
    private readonly badgeMap = computed(() => {
        const nextId = this.storyNextId();
        const nextSpoken = this.storyNextLabel();
        const counts = this.counts();
        const out = new Map<string, RowBadges>();
        for (const item of this.items()) {
            const row = item.row;
            let badges: RowBadges | null = null;
            if (row.kind === 'story-run') {
                badges = rowBadges(this.translate, {
                    next: item.id === nextId,
                    nextSpoken,
                    storyWaits: true,
                    requests: null,
                    cleared: false,
                });
            } else if (row.kind === 'dungeon' && row.unlocked) {
                badges = rowBadges(this.translate, {
                    next: item.id === nextId,
                    nextSpoken,
                    storyWaits: item.beacon,
                    requests: counts.get(row.def.id) ?? null,
                    cleared: row.cleared,
                });
            }
            if (badges && badges.shown.length > 0) out.set(item.id, badges);
        }
        return out;
    });

    protected badgesOf(item: SetOutItem): RowBadges | null {
        return this.badgeMap().get(item.id) ?? null;
    }

    /** The badges past the cap, in words: still in the row's accessible name. */
    protected badgesMoreSpoken(badges: RowBadges): string {
        return badges.more.map(badge => badge.spoken).join(', ');
    }

    /**
     * A place's second line (#6365 item 2): ONE of the lock reason, "Required"
     * or "Side trip" on the Story tab (its act's need, never a quest's), or
     * the level range, plus the story's floors where a descent applies. On
     * the Events tab the event's line stands where the level range would, so
     * a shut place an event is on says the event, then why it is shut.
     */
    protected dungeonLine(item: SetOutItem): string {
        const row = item.row;
        if (row.kind !== 'dungeon') return '';
        if (!row.unlocked) {
            const lock = this.t('set_out.row.locked') + ': ' + row.lockLabel;
            return item.note ? `${item.note} · ${lock}` : lock;
        }
        if (item.note) return item.note;
        if (item.required === null) return this.levelRange(row.levelMin, row.levelMax, row.bossLv);
        const word = this.t(item.required ? 'set_out.row.required' : 'set_out.row.optional');
        const story = this.storyFloorsLine(row);
        return story ? `${word} · ${story}` : word;
    }

    /** The Story row's "Story: N of M floors" while a descent applies (doc 69 D16); M waits for the first clear. */
    private storyFloorsLine(row: DungeonRow): string | null {
        const story = this.storyDescents().get(row.def.id)?.floors;
        if (story === undefined) return null;
        const depth = revealedStoryDepth(story, row.def.floors + 1, row.cleared);
        return depth.total === null
            ? this.t('set_out.row.story_floors_hidden', { story: depth.story })
            : this.t('set_out.row.story_floors', { story: depth.story, total: depth.total });
    }

    /**
     * A dungeon row's favorite star, or null where there is none: a shut place
     * nobody starred, a group, a story run, and the Events tab's own runs.
     */
    protected starOf(row: SetOutRow): { id: string; on: boolean; label: string } | null {
        if (row.kind !== 'dungeon') return null;
        const on = this.favorites()?.has(row.def.id) ?? false;
        if (!row.unlocked && !on) return null;
        const place = this.isNamed(row) ? this.nameOf(row.def) : '???';
        return { id: row.def.id, on, label: this.t('set_out.row.favorite', { place }) };
    }

    /** The new-floors icon of a seeded run's row (doc 87 §12): its button's name and what the tooltip says; null on any other row. */
    protected newFloorsOf(row: SetOutRow): { label: string; text: string } | null {
        if ((row.kind !== 'daily' && row.kind !== 'weekly') || !row.newFloors) return null;
        return { label: this.t('packRooms.about', { name: row.label }), text: this.t(seededNewFloorsKey(row.kind)) };
    }

    /** A special row's line: its type word, then its blurb (once, when the blurb opens with it). */
    protected specialLine(item: SetOutItem): string {
        const row = item.row;
        const blurb = 'blurb' in row ? row.blurb : '';
        const word = item.kicker?.text;
        return word && !blurb.startsWith(word) ? `${word} · ${blurb}` : blurb;
    }

    // ─── selection ───

    /** The map's node, as the list item it stands for (a region header, the Pit, the Raid). */
    private readonly mapItem = computed<SetOutItem | null>(() => {
        const id = this.mapCursor() ?? this.currentRegionId();
        if (!id) return null;
        const special = specialRowIdOfNode(id);
        if (special) {
            return eventItems({ ...this.listContext(), eventFilter: 'all' }).find(item => item.row.id === special) ?? null;
        }
        const region = getRegion(id);
        if (!region) return null;
        const row = regionRow(this.rowContext(), region, this.progress.isRegionArrived(id), false);
        return { id: row.id, row, kicker: null, required: null, act: null, campaignId: null, beacon: false, story: 0, board: 0, note: null, depth: 0, eventKind: null };
    });

    private readonly currentRegionId = computed(() => {
        let current: string | null = null;
        for (const region of REGIONS) if (this.progress.isRegionArrived(region.id)) current = region.id;
        return current;
    });

    /**
     * The SELECTED item: the list's cursor, or the map's (selection, not
     * activation). Free Exploration with nothing listed (a shut region, or
     * the filter) shows the picked region itself: why it is shut, its rumor.
     */
    protected readonly selectedItem = computed<SetOutItem | null>(() => {
        if (this.view() === 'map') return this.mapItem();
        const items = this.items();
        if (items.length === 0 && this.tab() === 'free') return this.pickedRegionItem();
        const cursor = this.list()?.cursor() ?? 0;
        return items[cursor] ?? null;
    });

    /** The selected row, when it is one of the old gate's kinds (what `gate-info` reads). */
    protected readonly selected = computed<GateRow | null>(() => {
        const row = this.selectedItem()?.row;
        return row && row.kind !== 'act' && row.kind !== 'story-run' ? row : null;
    });

    // ─── the detail (gate-info.ts + gate-detail.ts) ───

    protected readonly onlineParty = computed(() => this.session.isActive() && this.session.peers().length > 0);

    private readonly onlineEntrants = computed(() =>
        gateEntrants(this.translate, this.party(), this.session.peers()),
    );

    /** The Pit run Enter would resume, whose order its panel tells (doc 106 §7); read only while there is an order of the day. */
    private readonly parkedPit = signal<PmdRunState | null>(null);

    private readonly infoContext = computed<GateInfoContext>(() => ({
        t: this.translate,
        onlineParty: this.onlineParty(),
        party: this.party(),
        onlineEntrants: this.onlineEntrants(),
        raidClaimed: this.raidClaimed(),
        raidBoss: this.raidWeek().raid.boss,
        raidName: this.raidName(),
        seeded: seededPresetInfo(this.translate, this.serverClock.gameWeek()),
        pitOrder: pitOrderInfo({
            parked: this.parkedPit(),
            alike: () => this.session.supportsPitOrder(),
            today: this.serverClock.gameDay(),
            locale: intlLocale(this.trans.getCurrentLang()),
        }),
        storyQuestsFor: id => this.storyQuests().filter(quest => quest.mission.dungeonId === id),
        storyDescentFloors: id => this.storyDescents().get(id)?.floors ?? null,
    }));

    private readonly target = computed<EntryTarget | null>(() => {
        const row = this.selected();
        if (!row) return null;
        if (row.kind === 'pit' || row.kind === 'raid' || row.kind === 'daily' || row.kind === 'weekly') return { kind: row.kind };
        if (row.kind === 'dungeon' && row.unlocked) return { kind: 'dungeon', row };
        return null;
    });

    protected readonly info = computed<EntryInfo | null>(() => {
        const target = this.target();
        return target ? entryInfo(this.infoContext(), target) : null;
    });

    protected readonly detail = computed<GateDetail | null>(() => {
        const item = this.selectedItem();
        if (!item) return null;
        const row = item.row;
        if (row.kind === 'act') {
            const act = this.storyAct(row.campaignId);
            return act ? actDetail(this.translate, row, act) : null;
        }
        if (row.kind === 'region') return regionDetail(this.translate, row);
        if (row.kind === 'story-run') {
            const act = this.storyAct(row.campaignId);
            return storyRunDetail(this.translate, row, act ? actLabel(this.translate, act) : '');
        }
        const detail = gateDetail({
            t: this.translate,
            row,
            info: this.info(),
            storyHere: row.kind === 'dungeon' && this.storyDungeons().has(row.def.id),
            sideTripOfAct: item.required === false ? item.act : null,
            shutName: row.kind === 'dungeon' && !row.unlocked && this.isNamed(row) ? this.nameOf(row.def) : null,
            raidClaimed: this.raidClaimed(),
        });
        // An event's own word goes first on the banner too.
        const kicker = item.kicker;
        if (!kicker || detail.kind === 'locked' || detail.kickers.some(k => k.key === kicker.key)) return detail;
        return { ...detail, kickers: [{ key: kicker.key, text: kicker.text }, ...detail.kickers] };
    });

    /** An act of any story line, by its campaign id. */
    private storyAct(campaignId: string): CampaignRouteAct | undefined {
        for (const line of this.storyLines()) {
            const act = line.acts.find(entry => entry.campaignId === campaignId);
            if (act) return act;
        }
        return undefined;
    }

    /** Local wildlife for the selected place (G3), or null. */
    protected readonly wildlife = computed<GateWildlife | null>(() => {
        const row = this.selected();
        if (!row) return null;
        if (row.kind === 'pit') return gateWildlife(this.translate, { kind: 'pit' }, null);
        if (this.spawnTablesFailed()) return null;
        const tables = this.spawnTables.tables();
        if (row.kind === 'raid') {
            const source = this.raidWeek().raid.sourceDungeonId;
            return gateWildlife(this.translate, {
                kind: 'raid',
                sourceDungeonId: source,
                cleared: this.progress.isCleared(source),
            }, tables);
        }
        if (row.kind === 'dungeon' && row.unlocked) {
            return gateWildlife(
                this.translate,
                { kind: 'dungeon', dungeonId: row.def.id, cleared: row.cleared },
                tables,
            );
        }
        return null;
    });

    /**
     * The theme tags of the selected place, or null where it has none of its
     * own: the Pit and the seeded runs wear many dungeons' skins. A raid has
     * its source dungeon's (`raidDungeonDef` keeps them). A shut place says
     * nothing, as with Local wildlife.
     */
    private readonly themeTags = computed(() => {
        const row = this.selected();
        if (row?.kind === 'raid') return getDungeonById(this.raidWeek().raid.sourceDungeonId)?.themeTags ?? null;
        return row?.kind === 'dungeon' && row.unlocked ? row.def.themeTags : null;
    });

    /**
     * The crafting materials a clear of the selected place can bring home, or
     * null where it brings none: the Pit and the seeded runs settle without a
     * haul.
     */
    protected readonly materials = computed<GateMaterials | null>(() => {
        const tags = this.themeTags();
        return tags ? gateMaterials(this.translate, this.trans.getCurrentLang(), tags) : null;
    });

    /** What kind of place it is ("Kind of place: ice, forest"), over its materials; '' where there is none. */
    protected readonly placeKind = computed(() => {
        const tags = this.themeTags();
        return tags ? placeKindLine(this.translate, tags) : '';
    });

    /**
     * The selected event explained (owner playtest 2026-11-21): the weekly
     * raid, or Jirachi's Week on its place (Wish Cave, from any tab) while
     * the week is on. Times read the server's clock (`ServerClock.now()`,
     * the device's offline), the one both schedules run on, and are written
     * in the player's own zone.
     */
    protected readonly eventPanel = computed<EventPanel | null>(() => {
        const row = this.selected();
        if (!row) return null;
        const clock = { now: this.now(), lang: this.trans.getCurrentLang() };
        if (row.kind === 'daily' || row.kind === 'weekly') {
            return seededEventPanel({ ...this.seededInput(), clock }, row.kind);
        }
        if (row.kind === 'raid') {
            const week = this.raidWeek();
            return raidEventPanel({
                t: this.translate,
                clock,
                weekKey: week.weekKey,
                raid: week.raid,
                // No server in the community build: say so, not "until the
                // server answers".
                source: this.online ? week.source : 'build',
                claimed: this.raidClaimed(),
                nextWeek: this.raidSchedule.nextWeek(),
                lookOf: id => {
                    const def = getDungeonById(id);
                    return def ? this.nameOf(def) : id;
                },
            });
        }
        if (row.kind !== 'dungeon') return null;
        const event = this.events().find(entry => entry.def.kind === 'jirachi-week' && entry.def.dungeonId === row.def.id);
        if (!event) return null;
        const week = this.jirachiWeek();
        return jirachiEventPanel({
            t: this.translate,
            clock,
            played: week?.played ?? this.jirachiDay(),
            length: JIRACHI_WEEK_LENGTH,
            // Unknown (the director has not answered): no countdown rather than a wrong one.
            waiting: week ? week.waiting : 'act-not-started',
            clearBringsForward: week?.clearBringsForward ?? false,
            skyTowerDone: this.skyTowerDone(),
        });
    });

    /** Requests for the selected place (G4): only an open dungeon has them. */
    protected readonly requestsShown = computed(() => {
        const row = this.selected();
        return row?.kind === 'dungeon' && row.unlocked;
    });

    protected readonly requests = computed<PlaceRequest[]>(() => {
        const row = this.selected();
        if (row?.kind !== 'dungeon' || !row.unlocked) return [];
        return placeRequests(this.translate, row.def.id, this.board(), this.missionDocs());
    });

    /**
     * Visit for the region picked on the strip, while the strip is on screen
     * and the region is reached and has a map, or for a story place once it
     * is open: the button at the strip's end, and pad Y.
     */
    protected readonly visitTarget = computed(() => {
        if (this.tab() !== 'free' || this.view() !== 'list') return null;
        const target = this.visitFor(this.scopeRegion());
        if (!target) return null;
        const region = getRegion(target.regionId);
        const name = this.t(region ? `${region.keyBase}.name` : STORY_PLACE_NAME_KEYS[target.regionId]);
        return {
            ...target,
            label: this.t('set_out.regions.visit', { region: name }),
            aria: this.t('set_out.regions.visit_aria', { region: name }),
        };
    });

    /**
     * The "More below" cue, and on a pad how to get there (Discord dec7:
     * "nothing shows how"): the right stick (`bindDetailScrollPad`). Read at
     * render so a language switch re-reads it.
     */
    protected detailMoreText(): string {
        return this.t(this.inputDevice.device() === 'gamepad' ? 'set_out.detail.more_pad' : 'set_out.detail.more');
    }

    protected readonly visitPadHint = computed(() =>
        this.inputDevice.choose('', ` ${this.t('set_out.footer.pad_hint', { button: 'Y' })}`),
    );

    // ─── requests taken [M]: the detail's Requests header, not the gate's ───

    /** Every request taken, across places: "3 of 8 taken overall" in the detail. */
    protected readonly requestsTaken = computed(() =>
        Object.values(this.missionCounts()).reduce((sum, n) => sum + n, 0),
    );

    // ─── footer [Q] ───

    protected readonly members = computed<SettingOutMember[]>(() =>
        settingOutMembers({
            t: this.translate,
            party: this.seededParty() ?? this.party(),
            // A seeded run is solo (doc 87 §4.1): the team alone sets out.
            online: this.seededParty() ? false : this.onlineParty(),
            peers: this.session.peers(),
            invites: this.invites.outcomes(),
            roster: this.session.worldRoster(),
            levelCap: this.info()?.levelCap ?? null,
        }),
    );

    /**
     * The party's runs in progress, one Join each (doc 50 §7a.5, #6463).
     * Not tied to the selected row: a run under way is joined wherever the
     * cursor is.
     */
    protected readonly joinRuns = computed<JoinablePartyRun[]>(() =>
        this.session.isActive() ? joinablePartyRuns(this.session.peers(), this.translate) : [],
    );

    /**
     * Who sets out on the selected seeded run, as the run will field them
     * (doc 87 §4.1): your own team at the synced level for the daily, the
     * week's preset team for the weekly. Null for any other row.
     */
    private readonly seededParty = computed<PmdRosterEntry[] | null>(() => {
        const kind = this.selected()?.kind;
        if (kind === 'daily') return this.party().map(member => ({ ...member, level: BALANCE.seededRunEntryLevel }));
        if (kind !== 'weekly') return null;
        const preset = seededPresetForWeekKey(this.serverClock.gameWeek());
        return preset ? preset.team.map((member, slot) => seededPresetEntry(member, slot)) : [];
    });

    /** The first rule of the chosen place, or the online cap note. */
    protected readonly ruleLine = computed(() => {
        const info = this.info();
        return info?.partyCapNote ?? info?.rules[0] ?? '';
    });

    private readonly teamTop = computed(() =>
        teamTopLevel(
            this.onlineParty()
                ? this.onlineEntrants().map(entrant => entrant.level)
                : this.party().map(member => member.level),
        ),
    );

    protected readonly underLevel = computed(() => {
        const info = this.info();
        return !!info && isUnderLevel(this.teamTop(), info.recommended);
    });

    protected readonly underLevelLabel = computed(() => {
        const info = this.info();
        if (!info || info.recommended === null || !this.underLevel()) return '';
        return this.t(
            info.kind === 'raid' ? 'dungeon_select.info.under_level_raid' : 'dungeon_select.info.under_level',
            { team: this.teamTop() ?? 0, recommended: info.recommended },
        );
    });

    /** The selected story run, solo or in a party, else null (R74). */
    private readonly storyRunEntry = computed(() => {
        const row = this.selectedItem()?.row;
        return row?.kind === 'story-run' ? row : null;
    });

    /** The selected place's name while it can be entered, else ''. */
    protected readonly enterLabel = computed(() => this.info()?.title ?? this.storyRunEntry()?.label ?? '');

    protected readonly playTogetherPadHint = computed(() =>
        this.inputDevice.choose('', this.t('set_out.footer.pad_hint', { button: 'X' })),
    );

    /** "(Start)" on a pad, '' otherwise: Enter!'s pad cue (`bindEnterPad`). */
    protected readonly enterPadHint = computed(() =>
        this.inputDevice.choose('', this.t('set_out.footer.pad_hint', { button: 'Start' })),
    );

    /** Narrow layout only: which page is up. */
    protected readonly page = computed<'list' | 'detail'>(() =>
        this.layout() === 'narrow' && this.pageRow() ? 'detail' : 'list',
    );

    constructor() {
        const listLoads = [
            this.refreshRequests().catch(this.crashReports.reportRejection('SetOutDialog.requests')),
            this.loadStoryDungeons(),
            this.loadStoryRuns(),
            this.loadRouteBeats(),
        ];
        void this.loadRaidClaim();
        // The event panel's "Next week" line: api-time's answer (an override when one is stored).
        void this.raidSchedule.resolveNextWeek();
        void this.progression.refresh();
        void this.loadStoryJournal();
        void this.loadStoryDescents();
        void this.loadClockNudge();
        void this.loadStoryPlaces();
        void this.loadBagSummary();
        if (BALANCE.pitOrder.enabled) void this.loadParkedPit();
        void this.loadJirachiWeek();
        this.seededRecordRead = this.loadSeededRecord();
        // Where the week's one rewarded attempt stands (doc 87 §10.3), for
        // the weekly's row and for what Enter asks.
        if (this.specialsOpen()) void this.seededAttempts.readWeeklyReward();
        this.save
            .getFavoriteDungeons()
            .then(favorites => this.favorites.set(favorites))
            .catch(this.crashReports.reportRejection('SetOutDialog.favorites'));
        this.save
            .getParty()
            .then(party => this.party.set(party))
            .catch(this.crashReports.reportRejection('SetOutDialog.party'));
        this.loadSpawnTables();

        // A gate left open over the daily rollover asks for the new day's jobs.
        let boardDay = this.serverClock.gameDay();
        effect(() => {
            const today = this.serverClock.gameDay();
            if (today === boardDay) return;
            boardDay = today;
            untracked(() => this.refreshRequests()).catch(this.crashReports.reportRejection('SetOutDialog.requests'));
        });

        // The event panel's countdowns: one read of the clock a second.
        const tick = setInterval(() => this.now.set(this.serverClock.now()), 1000);
        inject(DestroyRef).onDestroy(() => clearInterval(tick));

        // On a phone's detail page Escape and a backdrop tap go back to the
        // list; `disableClose` stops the CDK closing the gate on them first.
        // Anywhere else they close the gate, the CDK's own way.
        this.dialogRef.keydownEvents.pipe(takeUntilDestroyed()).subscribe(event => {
            if (event.key !== 'Escape' || !this.pageRow() || hasModifierKey(event)) return;
            event.preventDefault();
            this.back();
        });
        this.dialogRef.backdropClick.pipe(takeUntilDestroyed()).subscribe(() => {
            if (this.pageRow()) this.back();
        });

        this.bindPlayTogetherPad();
        this.bindEnterPad();
        this.bindVisitPad();
        this.bindDetailScrollPad();
        this.observeSizes();
        inject(DestroyRef).onDestroy(() => this.releaseInput());
        // Opened for one row (the board's Daily Descent notice, a region
        // map's door) or one region (a region map's own gate).
        const focus = this.openedWith?.focus;
        if (focus) this.openOn(focus);
        else if (this.lastPlace()) this.openOnLast(Promise.allSettled(listLoads));
    }

    /**
     * Start on the dungeon last entered: the cursor AND focus on its row, so
     * a key or the pad goes on from there. What the list holds is still
     * loading (which tab, which acts are open), so the row is found again
     * after every change until `loaded`, or until the player does anything.
     */
    private openOnLast(loaded: Promise<unknown>): void {
        // Walking onto the gate opens it, the walk key still down.
        this.dialogs.ignoreHeldDirections();
        const settled = signal(false);
        void loaded.then(() => settled.set(true));
        const host = this.host.nativeElement;
        const inputs = ['keydown', 'pointerdown', 'click'] as const;
        const onInput = (event: Event): void => {
            // A repeat is a key held from before the gate opened.
            if (!(event instanceof KeyboardEvent && event.repeat)) stop();
        };
        const watch = afterRenderEffect(
            () => {
                const last = this.lastPlace();
                // A pad's shoulder picks a tab with no key or click.
                if (!last || this.tabPick()) return stop();
                const list = this.list();
                const id = lastPlaceItemId(last, this.lastAct());
                const index = this.items().findIndex(item => item.id === id);
                if (list && index >= 0) {
                    list.moveTo(index);
                    // Once the row's page has rendered, and after the dialog's own first focus.
                    afterNextRender({ write: () => list.focusCursor() }, { injector: this.injector });
                }
                if (settled()) stop();
            },
            { injector: this.injector },
        );
        const stop = (): void => {
            watch.destroy();
            for (const type of inputs) host.removeEventListener(type, onInput, true);
        };
        for (const type of inputs) host.addEventListener(type, onInput, true);
    }

    /**
     * Start where `SetOutDialogData.focus` says (see there): a region, a
     * placed dungeon, or a special row. The row under the cursor is the one
     * the detail and Enter! are for. Focus is left where the dialog puts it,
     * as the board's own opened-for-one-posting does: the roving tab stop is
     * the row, one Tab away.
     */
    private openOn(focus: string): void {
        this.view.set('list');
        if (getRegion(focus)) {
            this.openOnRegion(focus);
            // Its first open place, as a map node's press puts it (`chooseNode`).
            this.cursorOnceRendered(items => Math.max(0, items.findIndex(item => item.row.kind === 'dungeon' && item.row.unlocked)));
            return;
        }
        const placement = placementFor(focus);
        if (placement) {
            this.openOnRegion(placement.regionId);
            // A place on a route lists only while its route is unfolded.
            if (placement.threadId) {
                const thread = placement.threadId;
                this.expandedOverride.update(state => ({ ...state, [thread]: true }));
            }
            this.cursorOnceRendered(items => items.findIndex(item => item.row.id === focus));
            return;
        }
        this.tabPick.set('events');
        this.eventFilter.set('all');
        this.cursorOnceRendered(items => items.findIndex(item => item.row.id === focus));
    }

    /**
     * Free Exploration on one region, for this open: the strip's pick without
     * writing it to the device (a door opened the gate here; the player did
     * not pick it), and the requests filter off, so every place lists.
     */
    private openOnRegion(regionId: string): void {
        this.tabPick.set('free');
        this.regionPick.set(regionId);
        this.noticesOnly.set(false);
    }

    /**
     * Move the list's cursor to the row `indexOf` finds, once the list has
     * rendered (the cursor list's own input is bound by then). Nothing moves
     * while it finds none; an empty list (a shut region) ends the watch.
     */
    private cursorOnceRendered(indexOf: (items: readonly SetOutItem[]) => number): void {
        const watch = afterRenderEffect(
            () => {
                const items = this.items();
                const list = this.list();
                if (!list) {
                    if (items.length === 0) watch.destroy();
                    return;
                }
                const index = indexOf(items);
                if (index < 0) return;
                list.moveTo(index);
                watch.destroy();
            },
            { injector: this.injector },
        );
    }

    /** Local wildlife's tables (#4924): a failure leaves the section out and is reported. */
    private loadSpawnTables(): void {
        this.spawnTables
            .load()
            .catch((error: unknown) => {
                this.spawnTablesFailed.set(true);
                throw error;
            })
            .catch(this.crashReports.reportRejection('set-out/spawn-tables'));
    }

    // ─── commands ───

    protected selectTab(tab: GateTab): void {
        this.closePage(false);
        this.enterFrom.set(null);
        this.tabPick.set(tab);
        this.view.set('list');
    }

    /** List or Map. Focus stays on the toggle that was pressed. */
    protected setView(view: SetOutView): void {
        if (this.view() === view) return;
        this.closePage(false);
        this.enterFrom.set(null);
        this.view.set(view);
    }

    /** The list's own slide is over (a child's animation bubbles here too): drop the marker. */
    protected listEntered(event: AnimationEvent): void {
        if (event.target === event.currentTarget) this.enterFrom.set(null);
    }

    /** A chip over the list: flip "Has requests", or pick an event type. */
    protected pressChip(key: string): void {
        this.closePage(false);
        if (key === 'requests') {
            const next = !this.noticesOnly();
            this.noticesOnly.set(next);
            writeGateNoticesOnly(next);
        } else if (key.startsWith('event:')) {
            this.eventFilter.set(key.slice('event:'.length) as EventFilter);
        }
        this.keepFocusOnChip(key);
    }

    /**
     * A region button on Free Exploration's strip: list that region, and
     * remember it on this device. Focus stays on the button (its list is
     * rebuilt under it, the strip is not).
     */
    protected pickRegion(regionId: string): void {
        const place = isStoryPlace(regionId);
        if (!getRegion(regionId) && !place) return;
        this.closePage(false);
        this.regionPick.set(regionId);
        // A story place lists nothing, so the device keeps remembering the
        // region whose places it lists.
        if (!place) writeGateRegion(regionId);
    }

    /**
     * A button of the Story tab's story picker: list that story's acts. Focus
     * stays on the button (the list is rebuilt under it, the picker is not).
     */
    protected pickStoryLine(lineId: string): void {
        if (!this.storyLines().some(line => line.line.id === lineId)) return;
        this.closePage(false);
        this.storyLinePick.set(lineId);
    }

    /**
     * One activation path for every row: a group folds; a place does
     * nothing side by side, where
     * the detail already follows the cursor and only Enter! sets out (owner
     * 2026-12-06, the Discord pass: players double-clicked a place to read
     * it and walked into the dungeon unprepared; the same for A, Enter and
     * Space, so no input enters from the list). The row's own index, not
     * the list's cursor: a tap does not focus a button on every browser
     * (Safari), so the cursor can be elsewhere.
     */
    protected choose(item: SetOutItem, index: number): void {
        const row = item.row;
        this.list()?.pointTo(index);
        if (row.kind === 'region' || row.kind === 'route') {
            this.expandedOverride.update(state => ({ ...state, [row.groupId]: !row.expanded }));
            return;
        }
        if (row.kind === 'act' && !this.isLocked(row)) {
            this.expandedOverride.update(state => ({ ...state, [row.id]: !row.expanded }));
            return;
        }
        // On a phone the detail is a page of its own, reached only by
        // choosing its row, so there every row that is not a fold opens it:
        // a shut place and a shut act too, each to be read (the lock
        // reason, an event's panel). Only Enter stays off while there is
        // nothing to enter.
        if (this.layout() === 'narrow') this.openPage(item.id);
    }

    /**
     * A row's star: star the dungeon, or take its star off. Drawn at once and
     * written behind it; a write that fails puts the star back as it was.
     */
    protected toggleFavorite(dungeonId: string, index: number): void {
        const favorites = this.favorites();
        if (!favorites) return;
        this.list()?.pointTo(index);
        const on = !favorites.has(dungeonId);
        this.showFavorite(dungeonId, on);
        this.save
            .setFavoriteDungeon(dungeonId, on)
            .then(() => this.sync.markDirty())
            .catch((error: unknown) => {
                this.showFavorite(dungeonId, !on);
                this.crashReports.reportRejection('SetOutDialog.toggleFavorite')(error);
            });
    }

    private showFavorite(dungeonId: string, on: boolean): void {
        const next = new Set(this.favorites());
        if (on) next.add(dungeonId);
        else next.delete(dungeonId);
        this.favorites.set(next);
        // Off the Favorites tab's list goes the row, and focus with it: on to
        // the row that took its place, or to the tab once nothing is left.
        if (on || this.tab() !== 'favorites') return;
        afterNextRender(
            {
                write: () => {
                    const list = this.list();
                    if (list) list.focusCursor();
                    else this.host.nativeElement.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
                },
            },
            { injector: this.injector },
        );
    }

    /**
     * A map node activated: a region is picked on Free Exploration's strip
     * (in the List view, its first open place under the cursor); the Pit and
     * the Raid open their own rows on Events. The node that had focus is
     * gone with the map, so focus goes to the row the press asked for, or to
     * the region's strip button when it lists nothing (a shut region). The
     * list slides in from the side away from the node; nothing waits for it.
     */
    protected chooseNode(nodeId: string): void {
        this.closePage(false);
        let want: string;
        const special = specialRowIdOfNode(nodeId);
        if (special) {
            this.tabPick.set('events');
            this.eventFilter.set('all');
            want = special;
        } else {
            this.tabPick.set('free');
            this.pickRegion(nodeId);
            this.noticesOnly.set(false);
            want = '';
        }
        const node = getWorldMapNode(nodeId);
        this.enterFrom.set(node && node.x < WORLD_MAP.stageW / 2 ? 'right' : 'left');
        this.view.set('list');
        afterNextRender(
            {
                write: () => {
                    const items = this.items();
                    const index = want
                        ? items.findIndex(item => item.row.id === want)
                        : Math.max(0, items.findIndex(item => item.row.kind === 'dungeon' && item.row.unlocked));
                    const list = this.list();
                    if (!list) {
                        this.host.nativeElement.querySelector<HTMLElement>(`[data-set-out-region="${nodeId}"]`)?.focus();
                        return;
                    }
                    list.moveTo(Math.max(0, index));
                    list.focusCursor();
                },
            },
            { injector: this.injector },
        );
    }

    /**
     * A phone: the list gives way to the row's detail page, and focus,
     * whose row is gone, follows to its heading. The pad's B goes back while
     * it is up (the claim), and so do Escape and the backdrop
     * (`disableClose`).
     */
    private openPage(id: string): void {
        if (this.pageRow() === id) return;
        this.pageRow.set(id);
        // The page hides the list: a slide cut short here must not replay on the way back.
        this.enterFrom.set(null);
        this.storyNotice.set('');
        this.dialogRef.disableClose = true;
        this.releaseInput();
        this.releaseClaim = this.dialogs.claimInput({
            element: this.host.nativeElement,
            cancel: () => this.back(),
            guardConfirm: true,
        });
        afterNextRender(
            {
                write: () => {
                    if (this.pageRow() !== id) return;
                    // A short screen's column may be down at the row: the page starts at its back bar.
                    const column = this.low() ? this.detailScroller()?.nativeElement.closest('[data-pmd-scroll-region]') : null;
                    if (column) column.scrollTop = 0;
                    this.detailPane()?.focusHeading();
                },
            },
            { injector: this.injector },
        );
    }

    /** The back bar, B, Escape, the backdrop: from a phone's detail page to the row it came from. */
    protected back(): void {
        this.closePage(true);
    }

    /** Close the phone's detail page, if one is up; `refocus` puts focus back on its row. */
    private closePage(refocus: boolean): void {
        if (!this.pageRow()) return;
        this.releaseInput();
        this.pageRow.set(null);
        this.dialogRef.disableClose = false;
        if (!refocus) return;
        afterNextRender({ write: () => this.list()?.focusCursor() }, { injector: this.injector });
    }

    /**
     * Enter the selected place. While the party is in a run it asks first
     * whether to set out alone; under the recommended level it asks too.
     * Each confirm's focus opens on its safe answer (the old pane's
     * focus-on-Back rule, kept inside the question it guards), and after
     * each answer the selected place must still be the one asked about.
     */
    protected async enter(): Promise<void> {
        const run = this.storyRunEntry();
        if (run) {
            this.dialogRef.close({ kind: 'story-run', runId: run.runId });
            return;
        }
        const info = this.info();
        if (!info) return;
        if (!(await this.setOutAloneCleared())) return;
        if (this.info()?.result !== info.result) return;
        if (this.underLevel()) {
            const go = await this.dialogs.confirm({
                title: this.t('set_out.under_level.title', { place: info.title }),
                body: this.underLevelLabel(),
                confirmLabel: this.t('set_out.under_level.go'),
                cancelLabel: this.t('set_out.under_level.back'),
                defaultTo: 'cancel',
            });
            if (!go || this.info()?.result !== info.result) return;
        }
        if (!(await this.carriedMoneyCleared(info.title, info.result))) return;
        if (this.info()?.result !== info.result) return;
        if (info.kind === 'weekly') {
            const result = await this.weeklyAttemptCleared(info.result);
            if (!result || this.info()?.result !== info.result) return;
            this.dialogRef.close(result);
            return;
        }
        this.dialogRef.close(info.result);
    }

    /** The weekly's question is up, or waiting on its read: a second Enter does not ask it twice. */
    private askingWeekly = false;

    /**
     * Which attempt Enter on the Weekly Trial starts (doc 87 §10.3): what
     * the gate closes with, or null to stay. While the week's reward is
     * unspent it asks, Rewarded attempt or Practice, every time, so nobody
     * plays a great practice by forgetting to say. The rewarded one confirms
     * first, its focus on the answer that spends nothing. `practice` is also
     * the plain way in: an attempt in play, or a week whose reward is spent.
     */
    private async weeklyAttemptCleared(practice: DungeonDef): Promise<DungeonDef | null> {
        if (this.askingWeekly) return null;
        this.askingWeekly = true;
        try {
            await this.seededRecordRead;
            let ask = weeklyAttemptAsk(this.seededInput());
            if (ask === 'read') {
                await this.seededAttempts.readWeeklyReward();
                ask = weeklyAttemptAsk(this.seededInput());
            }
            // `read` again after a read: the answer was about another week
            // than this clock's, which is no answer about this one either.
            while (ask === 'unreachable' || ask === 'read') {
                const answer = await askSeededChoice(this.dialogs, {
                    title: this.t('set_out.seeded.reward.ask.unreachable_title'),
                    body: this.t('set_out.seeded.reward.ask.unreachable_body'),
                    choices: [
                        { id: 'retry', label: this.t('set_out.seeded.reward.ask.retry') },
                        { id: 'practice', label: this.t('set_out.seeded.reward.ask.practice') },
                    ],
                });
                if (answer !== 'retry') return answer === 'practice' ? practice : null;
                await this.seededAttempts.readWeeklyReward();
                ask = weeklyAttemptAsk(this.seededInput());
            }
            if (ask === 'none') return practice;
            // A week that paid and then started again: the attempt is for the board alone (§12).
            // The row and the panel have said so, and the confirm says it once more.
            const ranked = ask === 'rank';
            const answer = await askSeededChoice(this.dialogs, {
                title: this.t(ranked ? 'dungeon.seeded.name.weekly' : 'set_out.seeded.reward.ask.title'),
                ...(ranked ? {} : { body: this.t('set_out.seeded.reward.ask.body') }),
                choices: [
                    { id: 'rewarded', label: this.t(ranked ? 'set_out.seeded.reward.confirm.go' : 'set_out.seeded.reward.ask.rewarded') },
                    { id: 'practice', label: this.t('set_out.seeded.reward.ask.practice') },
                ],
            });
            if (answer !== 'rewarded') return answer === 'practice' ? practice : null;
            const go = await this.dialogs.confirm({
                title: this.t(ranked ? 'dungeon.seeded.name.weekly' : 'set_out.seeded.reward.confirm.title'),
                body: this.t(ranked ? 'set_out.seeded.reward.again' : 'set_out.seeded.reward.confirm.body'),
                confirmLabel: this.t('set_out.seeded.reward.confirm.go'),
                cancelLabel: this.t('set_out.seeded.reward.confirm.back'),
                defaultTo: 'cancel',
            });
            return go ? ({ id: SEEDED_WEEKLY_REWARDED_ID } as unknown as DungeonDef) : null;
        } finally {
            this.askingWeekly = false;
        }
    }

    /**
     * Setting out while the party is underground (#6463's open question 2):
     * a new run has a new seed, and the members already in a run ignore its
     * start, so the party would split without a word. Ask first, naming
     * where the party is; Join stays the one-press way in. True to set out.
     */
    private async setOutAloneCleared(): Promise<boolean> {
        const runs = this.joinRuns();
        if (runs.length === 0) return true;
        const where = runs
            .map(run => {
                const floor = this.t('story.party.location.floor', { floor: run.floor });
                return run.place
                    ? this.t('set_out.alone.place', { place: run.place, floor })
                    : this.t('set_out.alone.somewhere', { floor });
            })
            .join(this.t('set_out.footer.join.separator'));
        return this.dialogs.confirm({
            title: this.t('set_out.alone.title'),
            body: this.t('set_out.alone.body', { where }),
            confirmLabel: this.t('set_out.alone.go'),
            cancelLabel: this.t('set_out.alone.back'),
            defaultTo: 'cancel',
        });
    }

    /**
     * The carried-Poké warning (owner 2026-12-06, split from #5850): above
     * `BALANCE.dungeonMoneyWarnThreshold` the wallet goes in with the party
     * and a collapse takes it, so Set Out says so, and that the dungeon's
     * shops take it, unless "Don't show again for 24 hours" was ticked on
     * this device. True to set out; a wallet that cannot be read is no
     * reason to stop anyone.
     */
    private async carriedMoneyCleared(place: string, result: SetOutResult): Promise<boolean> {
        let money = 0;
        let saved: CarriedMoneyWarningData['saved'];
        try {
            // Entering a rescued or left run that still holds its wallet banks the
            // purse and takes the held Poké in instead (`save/sos-wallet.ts`).
            const held = 'id' in result ? await this.save.heldSosWallet(result.id) : 0;
            const purse = (await this.save.findProfile())?.money ?? 0;
            money = held || purse;
            // Said as a way back in, not as a new run (owner 2026-12-27).
            const run = held > 0 && 'id' in result ? await this.save.parkedRun(result.id) : null;
            if (run) saved = { floor: run.floorNumber, purse };
        } catch {
            return true;
        }
        if (!shouldWarnCarriedMoney(money, Date.now(), readMoneyWarnSnoozedUntil())) return true;
        const ref = this.dialogs.open<CarriedMoneyDialogComponent, CarriedMoneyWarningData, CarriedMoneyWarningAnswer>(
            CarriedMoneyDialogComponent,
            { data: { place, money, ...(saved ? { saved } : {}) }, role: 'alertdialog' },
            { prompt: true },
        );
        const answer = await firstValueFrom(ref.closed);
        if (answer?.snooze) snoozeMoneyWarn(Date.now());
        return answer?.go === true;
    }

    /** Visit [region] (R2): only a region that has a map and is open, or an open story place, gets here. */
    protected visit(regionId: string): void {
        const target = this.visitFor(regionId);
        if (!target) return;
        this.dialogRef.close({ kind: 'visit', regionId: target.regionId, sceneKey: target.sceneKey });
    }

    /**
     * A request row (G4): the board, open on the tab that holds it, with its
     * cursor on that posting. Whatever the player does there (take, abandon,
     * claim), the gate re-reads the save when it closes, so its requests and
     * its story quests are never left stale (the owner's playtest bug:
     * abandoning there left the quest un-retakeable here until a reopen).
     */
    protected openRequest(request: PlaceRequest): void {
        const missionId = request.id.slice(request.id.indexOf(':') + 1);
        const ref = this.dialogs.openDialog(BULLETIN_BOARD_DIALOG, { data: { tab: request.boardTab, missionId } });
        ref.closed.subscribe(() => void this.refreshRequests());
    }

    /**
     * The seeded panel's Friends board (doc 87 §5.2, SR-5), over the gate.
     * Its own chunk: the board and the requests behind it load on the press.
     * A guest's board says an account is needed; nothing is hidden here.
     */
    protected openSeededBoard(mode: 'daily' | 'weekly'): void {
        import('../seeded-board-dialog/seeded-board-dialog.component')
            .then(({ SeededBoardDialogComponent }) => {
                const data: SeededBoardData = { mode };
                this.dialogs.open<unknown, SeededBoardData>(SeededBoardDialogComponent, { data });
            })
            .catch(this.crashReports.reportRejection('SetOutDialog.openSeededBoard'));
    }

    /**
     * The Pit's "Choose Pit moves" (doc 97 §4), over the gate, its own chunk
     * like the seeded board. Nothing comes back: a pick is on the device, and
     * the run reads it there when it starts.
     */
    protected openPitMoves(): void {
        import('../pit-moves-dialog/pit-moves-dialog.component')
            .then(({ PitMovesDialogComponent }) => this.dialogs.open(PitMovesDialogComponent))
            .catch(this.crashReports.reportRejection('SetOutDialog.openPitMoves'));
    }

    /** The event panel's "Read more": the handbook, over the gate, at that section. */
    protected openWiki(section: string): void {
        this.handbook.openJournal(section).catch(this.crashReports.reportRejection('SetOutDialog.openWiki'));
    }

    /**
     * The last Play Together's lazy load and open, settled either way. The
     * party dialog is its own chunk, so the open lands whenever that module
     * graph has loaded, which under a loaded test run is well past any poll's
     * window; a spec awaits this instead of polling for the open.
     */
    protected playTogetherOpened: Promise<void> = Promise.resolve();

    /** Play Together: the party dialog, Chimecho's own (doc 69 §13 Q3). */
    protected openPlayTogether(): void {
        this.playTogetherOpened = import('../../../../multiplayer/ui/dialog/party-dialog/party-dialog.component')
            .then(m => {
                this.dialogs.open(m.PartyDialogComponent);
            })
            .catch(this.crashReports.reportRejection('SetOutDialog.openPlayTogether'));
    }

    /**
     * Join (doc 50 §7a.5): close with the run's dungeon, and the square asks
     * the party where that run is and follows it (`joinPartyRunFromGate`).
     */
    protected joinRun(dungeonId: string | null): void {
        const result: SetOutJoinRun = { kind: 'join-run', dungeonId };
        this.dialogRef.close(result);
    }

    /** Invite: the world roster, filtered to the players an invite can reach. */
    protected openInvite(): void {
        openWorldRoster(this.dialogs, { invitableOnly: true });
    }

    /** Take every currently available story quest for the chosen place. */
    protected async acceptStoryQuests(): Promise<void> {
        if (this.acceptingStoryQuests()) return;
        const quests = this.info()?.storyQuests ?? [];
        if (quests.length === 0) return;
        this.acceptingStoryQuests.set(true);
        try {
            for (const quest of quests) {
                const result = await this.storyQuestService.accept(quest);
                this.storyNotice.set(this.storyQuestService.notice(result, quest));
                if (result === 'expedition' || result === 'full') break;
            }
            await this.refreshRequests();
        } finally {
            this.acceptingStoryQuests.set(false);
        }
    }

    /** The detail's "More below" cue: shown while content waits under the fold. */
    protected measureDetail(): void {
        const element = this.detailScroller()?.nativeElement;
        if (!element) return;
        const more = element.scrollHeight - element.clientHeight - element.scrollTop > 4;
        if (more !== this.detailMore()) this.detailMore.set(more);
    }

    // ─── internals ───

    /** Everything a board change can move: the mission docs, the counts, the story quests. */
    private async refreshRequests(): Promise<void> {
        await Promise.all([this.loadMissionCounts(), this.loadStoryQuests()]);
    }

    private releaseInput(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    /** A chip's press can rebuild the row it sits in; put focus back on the same chip. */
    private keepFocusOnChip(key: string): void {
        afterNextRender(
            {
                write: () => {
                    const chip = this.host.nativeElement.querySelector<HTMLElement>(`[data-set-out-chip="${key}"]`);
                    const active = this.host.nativeElement.ownerDocument.activeElement;
                    if (chip && active !== chip && !this.host.nativeElement.contains(active)) chip.focus();
                    else if (!chip) this.list()?.focusCursor();
                },
            },
            { injector: this.injector },
        );
    }

    /** X on a pad is Play Together, while this gate is what the pad drives. */
    private bindPlayTogetherPad(): void {
        const pad = inject(LibGamepadService);
        pad.registerAction(PAD_PLAY_TOGETHER, { gamepad: { buttons: [LibGamepadButton.X] } });
        const subscription = pad.buttonEvents().subscribe(event => {
            if (event.type !== 'down' || event.action !== PAD_PLAY_TOGETHER) return;
            if (!this.dialogs.drivesInput(this.host.nativeElement)) return;
            this.openPlayTogether();
        });
        inject(DestroyRef).onDestroy(() => {
            subscription.unsubscribe();
            pad.unregisterAction(PAD_PLAY_TOGETHER);
        });
    }

    /**
     * Start on a pad presses Enter!, while this gate is what the pad drives
     * (#6365): the same path as a press on it, so it does nothing while
     * nothing enterable is selected and asks first under the recommended level.
     */
    private bindEnterPad(): void {
        const pad = inject(LibGamepadService);
        pad.registerAction(PAD_ENTER, { gamepad: { buttons: [LibGamepadButton.START] } });
        const subscription = pad.buttonEvents().subscribe(event => {
            if (event.type !== 'down' || event.action !== PAD_ENTER) return;
            if (!this.dialogs.drivesInput(this.host.nativeElement)) return;
            this.enter().catch(this.crashReports.reportRejection('SetOutDialog.enterPad'));
        });
        inject(DestroyRef).onDestroy(() => {
            subscription.unsubscribe();
            pad.unregisterAction(PAD_ENTER);
        });
    }

    /** Y on a pad is Visit for the region picked on the strip, while this gate is what the pad drives. */
    private bindVisitPad(): void {
        const pad = inject(LibGamepadService);
        pad.registerAction(PAD_VISIT, { gamepad: { buttons: [LibGamepadButton.Y] } });
        const subscription = pad.buttonEvents().subscribe(event => {
            if (event.type !== 'down' || event.action !== PAD_VISIT) return;
            const target = this.visitTarget();
            if (!target || !this.dialogs.drivesInput(this.host.nativeElement)) return;
            this.visit(target.regionId);
        });
        inject(DestroyRef).onDestroy(() => {
            subscription.unsubscribe();
            pad.unregisterAction(PAD_VISIT);
        });
    }

    /**
     * The right stick scrolls the detail, up or down a line a step and
     * repeating while held (`BALANCE.setOutDetailStickRepeat`), while this
     * gate is what the pad drives (Discord dec7: a pad player could not read
     * a quest's levels and drops below the fold). The cursor stays on the
     * row being read; the triggers stay the list's page turn.
     */
    private bindDetailScrollPad(): void {
        const pad = inject(LibGamepadService);
        const repeat = BALANCE.setOutDetailStickRepeat;
        pad.registerAction(PAD_DETAIL_UP, { gamepad: { stick: ['right-up'] }, repeat });
        pad.registerAction(PAD_DETAIL_DOWN, { gamepad: { stick: ['right-down'] }, repeat });
        const subscription = pad.buttonEvents().subscribe(event => {
            if (event.type !== 'down') return;
            const direction = event.action === PAD_DETAIL_DOWN ? 1 : event.action === PAD_DETAIL_UP ? -1 : 0;
            if (direction === 0 || !this.dialogs.drivesInput(this.host.nativeElement)) return;
            const detail = this.detailScroller()?.nativeElement;
            // On a short screen the detail is part of the dialog's one column.
            const scroller = this.low() ? detail?.closest<HTMLElement>('[data-pmd-scroll-region]') : detail;
            if (scroller) detailScrollStep(scroller, direction);
        });
        inject(DestroyRef).onDestroy(() => {
            subscription.unsubscribe();
            pad.unregisterAction(PAD_DETAIL_UP);
            pad.unregisterAction(PAD_DETAIL_DOWN);
        });
    }

    /**
     * The breakpoint reads the pane's own width, in its zoomed px (doc 69
     * §7); the detail's "More below" cue reads the scroller and its content.
     * ResizeObserver callbacks, never a render hook: a signal written from a
     * render hook that the render itself depends on is a change-detection
     * loop waiting to happen.
     */
    private observeSizes(): void {
        const view = this.host.nativeElement.ownerDocument.defaultView;
        const Observer = view?.ResizeObserver;
        if (!Observer) return;
        const frameObserver = new Observer(() => {
            const frame = this.host.nativeElement.querySelector<HTMLElement>('app-pmd-dialog-frame');
            const width = frame?.clientWidth ?? 0;
            const height = frame?.clientHeight ?? 0;
            if (width > 0) {
                const next = setOutLayoutFor(width, height > 0 && setOutShortFor(height));
                if (next !== this.layout()) {
                    // Side by side there is no page to be on.
                    if (next === 'wide') this.closePage(false);
                    this.layout.set(next);
                }
            }
            if (height > 0) {
                const short = setOutShortFor(height);
                if (short !== this.short()) this.short.set(short);
            }
        });
        const detailObserver = new Observer(() => this.measureDetail());
        afterNextRender(
            {
                write: () => {
                    const frame = this.host.nativeElement.querySelector('app-pmd-dialog-frame');
                    if (frame) frameObserver.observe(frame);
                    const scroller = this.detailScroller()?.nativeElement;
                    if (scroller) {
                        detailObserver.observe(scroller);
                        const content = scroller.querySelector('app-set-out-detail');
                        if (content) detailObserver.observe(content);
                    }
                },
            },
            { injector: this.injector },
        );
        inject(DestroyRef).onDestroy(() => {
            frameObserver.disconnect();
            detailObserver.disconnect();
        });
    }

    private async loadMissionCounts(): Promise<void> {
        const docs = await this.save.getMissions();
        this.missionDocs.set(docs.map(doc => ({ id: doc.id, status: doc.status, missionJson: doc.missionJson })));
        const counts: Record<string, number> = {};
        for (const doc of docs) {
            if (doc.status !== 'accepted') continue;
            const mission = doc.missionJson as unknown as Mission;
            counts[mission.dungeonId] = (counts[mission.dungeonId] ?? 0) + 1;
        }
        this.missionCounts.set(counts);
    }

    private async loadRaidClaim(): Promise<void> {
        try {
            const week = await this.raidSchedule.resolve();
            this.raidClaimed.set(await this.save.hasClaimedRaid(week.weekKey));
        } catch {
            /* the row still shows; it just cannot say "claimed" */
        }
    }

    private async loadParkedPit(): Promise<void> {
        try {
            this.parkedPit.set(await this.save.parkedRun(PIT_ID));
        } catch (error) {
            this.crashReports.reportRejection('set-out/parked-pit')(error);
        }
    }

    private async loadBagSummary(): Promise<void> {
        try {
            const [bag, cap] = await Promise.all([this.save.getBag(), this.save.getBagCap()]);
            const items = bag.reduce((sum, e) => sum + e.qty, 0);
            this.bagSummary.set(this.t('dungeon_select.info.bag_summary', { used: rowSlotsUsed(bag), cap, items }));
        } catch {
            /* the footer just leaves the bag line out */
        }
    }

    /** The old gate's story-quest read: the square board's quests (`StoryQuestDef.board`). */
    private async loadStoryQuests(): Promise<void> {
        try {
            const [missions, profile] = await Promise.all([this.save.getMissions(), this.save.getProfile()]);
            const unlockState = await this.progression.refresh();
            const unlockedIds = unlockState
                ? [...unlockState.dungeons]
                : DUNGEON_REGISTRY.filter(dungeon => this.progress.isUnlocked(dungeon.id)).map(dungeon => dungeon.id);
            const clearedIds = DUNGEON_REGISTRY.filter(dungeon => this.progress.isCleared(dungeon.id)).map(
                dungeon => dungeon.id,
            );
            const storyIds = (status: (id: string) => boolean) =>
                missions
                    .filter(mission => mission.id.startsWith('story-') && status(mission.status))
                    .map(mission => mission.id.replace(/^story-/, ''));
            const beats = storyBeatIds(profile.story);
            this.storyQuests.set(
                availableStoryQuests({
                    tutorialSettled: tutorialSettled(profile.story),
                    unlockedIds,
                    clearedIds,
                    rankTier: rankForRp(profile.rankPoints).tier,
                    storyFlags: profile.storyFlags,
                    beats,
                    claimedQuestIds: storyIds(status => status === 'claimed'),
                    acceptedQuestIds: storyIds(status => status !== 'claimed'),
                    // The gate offers what the square's board does: a quest
                    // posted on a place's own board (Kirlia's at Lastlight)
                    // is offered there only, and counted here once taken.
                    board: 'square',
                }),
            );
            this.board.set(await this.townRecords.postDailyJobs(
                dungeonsInReach({ beats, clearedIds, unlockedIds }),
                missions.map(mission => mission.id),
            ));
        } catch {
            // The pane stays usable without a profile; quests appear on the next refresh.
        }
    }

    /** Where Visit goes for a strip id: a reached region's map, an open story place's, or nowhere. */
    private visitFor(id: string | null): { regionId: string; sceneKey: string } | null {
        if (!id) return null;
        if (isStoryPlace(id)) return storyPlaceVisit(id, this.openStoryPlaces().has(id));
        return regionVisit(getRegion(id), this.progress.isRegionArrived(id));
    }

    /**
     * Which story places this save has opened (doc 71 §16.1, §28): each
     * place's gate read through `evaluateGate` over the save's snapshot.
     * Until it answers, or if the read fails, every one stays shut.
     */
    private async loadStoryPlaces(): Promise<void> {
        try {
            const snapshot = buildGateSnapshot({ profile: await this.save.getProfile(), clearedIds: this.progress.clearedIds() });
            this.openStoryPlaces.set(new Set(STORY_PLACE_IDS.filter(id => storyPlaceOpen(id, snapshot))));
        } catch {
            // Shut is the safe answer: the strip says why, and the next open reads again.
        }
    }

    /** The beats the route's act states read, and the Jirachi day (G5, G6). */
    private async loadRouteBeats(): Promise<void> {
        try {
            const ids = [
                ...routeBeats(this.storyLines().flatMap(line => line.acts)),
                ...Array.from({ length: JIRACHI_WEEK_LENGTH }, (_, i) => jirachiDayBeat(i + 1)),
            ];
            const played = await Promise.all(ids.map(id => this.story.hasBeat(id)));
            const set = new Set(ids.filter((_, i) => played[i]));
            this.playedBeats.set(set);
            let day = 0;
            while (day < JIRACHI_WEEK_LENGTH && set.has(jirachiDayBeat(day + 1))) day++;
            this.jirachiDay.set(day);
        } catch {
            // No act states: every act reads as locked but the first, which is safe.
        }
    }

    /**
     * Jirachi's Week as the director reads it: which day, and why the next
     * one waits (tomorrow's game day, or Sky Tower first). The event panel's
     * countdowns need the why; the row's "Day N of 7" does not.
     */
    private async loadJirachiWeek(): Promise<void> {
        try {
            const [week, skyTower] = await Promise.all([this.director.jirachiWeek(), this.story.hasBeat('act2.rayquaza')]);
            this.jirachiWeek.set(week);
            this.skyTowerDone.set(skyTower);
        } catch {
            // The panel still explains the week; it only leaves the countdowns out.
        } finally {
            this.jirachiWeekRead.set(true);
        }
    }

    /**
     * Which Act 4 dungeons would run as a story descent right now (doc 69
     * D16): the director's due boss beat there, through the same
     * `storyDescentFor` the run applies, so the gate and the run agree. The
     * row's floors line AND its levels read it (R59).
     */
    private async loadStoryDescents(): Promise<void> {
        try {
            const out = new Map<string, StoryDescentDef>();
            for (const def of STORY_DESCENTS) {
                const descent = storyDescentFor(def.dungeonId, await this.director.bossBeatAt(def.dungeonId));
                if (descent) out.set(descent.dungeonId, descent);
            }
            this.storyDescents.set(out);
        } catch {
            // Without it the tiles say the full depth, as before.
        }
    }

    /**
     * The banner over the gate for a story beat that waits for real time
     * (doc 70 §15.3: the Long Walk and the next dusk). The director says
     * which lines, and when its clock opens; the params are the story's own
     * (`{{partner}}`, `{{player}}`, `{{nib}}`), so the line reads as it
     * would in a scene.
     */
    private async loadClockNudge(): Promise<void> {
        try {
            const nudge = await this.director.clockNudge();
            if (!nudge) return;
            const [cast, extra] = await Promise.all([this.story.cast(), this.story.storyParams()]);
            this.clockNudge.set({
                nudge,
                params: {
                    player: cast?.current.hero.name ?? '',
                    partner: cast?.current.partner.name ?? '',
                    ...extra,
                },
            });
        } catch {
            // No banner: the beat still plays at dusk.
        }
    }

    /**
     * The seeded runs' record (doc 87 §4.4): a failed read is reported and
     * leaves the rows saying "open", which the square checks again on Enter.
     * Enter on the weekly waits for it (`seededRecordRead`): an attempt in
     * play is never asked about.
     */
    private async loadSeededRecord(): Promise<void> {
        try {
            this.seededRecord.set(await this.townRecords.seeded());
        } catch (error) {
            this.crashReports.reportRejection('set-out/seeded-record')(error);
        }
    }

    /** The story runs left for later (R74); the director's read never throws. */
    private async loadStoryRuns(): Promise<void> {
        this.storyRuns.set(await this.director.waitingStoryRuns());
    }

    /** The Team Log's Story page (the marker's source); the director's read never throws. */
    private async loadStoryJournal(): Promise<void> {
        this.storyJournal.set(await this.director.journal());
    }

    /**
     * Which dungeons can still move the story on (doc 69 §4 [P] 4): a beat
     * homed there that is due, or due once that dungeon is cleared. Never one
     * whose beat a rival door shut out, or that waits on a square scene
     * (`storyDungeons`); the director's read never throws.
     */
    private async loadStoryDungeons(): Promise<void> {
        this.storyDungeons.set(await this.director.storyDungeons());
    }
}
