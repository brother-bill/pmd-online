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
} from '@angular/core';
import { entityName } from '../../lib/turn-system/log-ref';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGamepadButton,
    LibGamepadService,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { TurnMessage } from '../../../../shared/types/turn-message';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { aprilFoolsTranslate } from '../../../../shared/lib/april-fools/april-fools';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import { repeatsTick } from '../../../../shared/lib/log-line/fold-ticks';
import { toneOf } from '../../../../shared/lib/log-tone/log-tone';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { locationLabelFor } from '../../../multiplayer/lib/location-label';
import { DungeonHudToolbarComponent } from './dungeon-hud-toolbar.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { hudBarCover, hudTopCover, hudTopLane } from '../../../../shared/lib/rendering/hud-bar-framing';
import {
    HUD_BAR_BLOCK_SIZE_VAR,
    HUD_BAR_INLINE_START_VAR,
    HUD_BAR_TOOLS_START_VAR,
    HUD_PARTY_BLOCK_END_VAR,
    HUD_PARTY_INLINE_END_VAR,
    HUD_PILL_BLOCK_END_VAR,
    HUD_PILL_INLINE_START_VAR,
    HUD_SIDE_LOG_END_VAR,
    hudBarBlockSize,
    hudBarInlineStart,
    hudBlockEnd,
    hudInlineEnd,
    hudPartyBlockEnd,
} from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { EMPTY_HUD_WATCH, hudAnnouncements, type HudWatch, type HudWatchMember } from './hud-announcements';
import {
    HUD_FOCUS_GROUPS,
    focusFromKeyboard,
    hudFocusTarget,
    logLineSpoken,
    nextHudFocusGroup,
    padStepsPast,
    panelLevelUpIndex,
    stepInHudGroup,
    type HudFocusGroup,
    type PanelLevelUp,
} from './hud-focus';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { LevelUpSummary } from '../../../../shared/types/level-up';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonMinimapComponent } from './dungeon-minimap.component';
import { DungeonResultOverlayComponent } from './dungeon-result-overlay.component';
import { DungeonDamageTraceComponent } from './dungeon-damage-trace.component';
import { PartySidebarComponent } from './party-sidebar.component';
import { BufferedActionIndicatorComponent } from './buffered-action-indicator.component';
import { DungeonMissionTrackerComponent } from './dungeon-mission-tracker.component';
import { DungeonFloorCardComponent } from './dungeon-floor-card.component';
import { CutsceneLoadingCueComponent } from './cutscene-loading-cue.component';
import { FloorWaitService } from '../../services/floor-wait/floor-wait.service';
import { FloorWaitScreenComponent } from './floor-wait-screen.component';
import { DungeonFloorBannerComponent } from './dungeon-floor-banner.component';
import { DungeonFloorPillComponent } from './dungeon-floor-pill.component';
import { DungeonVitalsComponent } from './dungeon-vitals.component';
import { DungeonMoveCardsComponent, type MoveRestorePress } from './dungeon-move-cards.component';
import { MoveRestoreRequestService } from '../../services/move-restore/move-restore-request.service';
import { hudTopRow, itemRow, rowHeight, sideRoom, slimMost, slotsFitBar, type TopRow } from './hud-fit';
import { logRoom } from './bar-size';
import { BarSizer } from './bar-sizer';
import { HudArranger } from './hud-arranger';
import { HudArrangeModeComponent } from './hud-arrange-mode.component';
import { HudArrangeService } from '../../services/hud-arrange/hud-arrange.service';
import { DungeonBarHandleComponent } from './dungeon-bar-handle.component';
import { slimBarControlPx, slimRowShort } from './quick-items';
import { DungeonBarLayoutsComponent } from './dungeon-bar-layouts.component';
import { DungeonSidewaysTrialComponent } from './dungeon-sideways-trial.component';
import { SidewaysTrialService } from '../../services/sideways-trial/sideways-trial.service';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { HudDividerComponent } from './hud-divider.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { LevelUpPanelComponent } from '../level-up-panel/level-up-panel.component';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { secondaryTerrainFor } from '../../config/secondary-terrain.config';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import {
    DUNGEON_ACTIONS,
    DUNGEON_ITEM_ACTIONS,
    DUNGEON_MOVE_ACTIONS,
    INPUT_ACTIONS,
    type InputAction,
} from '../../../../shared/config/input-bindings.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUD_EM_DESIGN_PX, HUD_PIECES } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { UI_TARGET_MIN_PX } from '../../../../shared/config/ui-scale.config';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { PARTY_FITS, firstPartyFit, nextPartyFit, partyColumnSpan } from './party-fit';
import {
    HUD_PAD_ACTIONS,
    hudActionForPadName,
    hudInputLive,
    hudPadActionName,
    hudPadButtons,
    type HudInputState,
} from './hud-pad-actions';

/**
 * Who answers a `dhud.*` key right now (doc 69 §6.2): nobody while the
 * floor is down, a dialog, the ground menu, the wheel or a scripted scene
 * owns input, or the key is typed into a text field, or carries a modifier
 * other than Shift (Shift+digit is a quick item).
 */
export function hudKeysLive(event: KeyboardEvent, state: HudInputState): boolean {
    if (!hudInputLive(state)) return false;
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return false;
    return !acceptsTypedText(event.target);
}

/** Pad actions of HUD focus mode: own names, so nothing else answers them. */
export const HUD_FOCUS_PAD = {
    TOGGLE: 'dhudFocusToggle',
    UP: 'dhudFocusUp',
    DOWN: 'dhudFocusDown',
    LEFT: 'dhudFocusLeft',
    RIGHT: 'dhudFocusRight',
    CONFIRM: 'dhudFocusConfirm',
    BACK: 'dhudFocusBack',
    /** Straight to the minimap's cursor (`dhud.map-walk`, L3). */
    MAP: 'dhudFocusMap',
} as const;

const PAD_ARROWS: Readonly<Record<string, string>> = {
    [HUD_FOCUS_PAD.UP]: 'ArrowUp',
    [HUD_FOCUS_PAD.DOWN]: 'ArrowDown',
    [HUD_FOCUS_PAD.LEFT]: 'ArrowLeft',
    [HUD_FOCUS_PAD.RIGHT]: 'ArrowRight',
};

@Component({
    selector: 'app-dungeon-hud-overlay',
    standalone: true,
    imports: [LibToolTipDirective,
        DungeonStatusPanelComponent,
        DungeonGroundMenuComponent,
        DungeonMinimapComponent,
        DungeonResultOverlayComponent,
        DungeonDamageTraceComponent,
        PartySidebarComponent,
        BufferedActionIndicatorComponent,
        DungeonMissionTrackerComponent,
        DungeonFloorCardComponent,
        CutsceneLoadingCueComponent,
        FloorWaitScreenComponent,
        DungeonFloorBannerComponent,
        DungeonFloorPillComponent,
        DungeonVitalsComponent,
        DungeonMoveCardsComponent,
        DungeonBarHandleComponent,
        DungeonBarLayoutsComponent,
        DungeonSidewaysTrialComponent,
        HudArrangeModeComponent,
        DungeonQuickItemsComponent,
        DungeonHudToolbarComponent,
        LevelUpPanelComponent,
        HudDividerComponent,
        HudIconComponent,
        LibGameButtonDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKeydown($event)',
        '(document:focusin)': 'onFocusIn($event)',
        '(document:focusout)': 'onFocusOut($event)',
        '(document:pointerdown)': 'onPointerDown($event)',
        '(window:blur)': 'leaveFocusMode(true)',
        '[class.side-compact]': 'sideCompact()',
        '[class.phone]': 'layout.phone()',
        '[class.top-narrow]': "topRow()?.vitals === 'stack' || topRow()?.vitals === 'under-stack'",
        '[class.centered]': 'layout.barShape() !== null',
    },
    template: `
        @if (store.dungeonActive()) {
        <!-- Doc 69 §3 (after the owner's reference, 2026-11-03), as regions:
             the team cards down the left, the floor pill top-centre with the
             floor banner under it, the minimap top-right, the requests
             right under the minimap, and the bottom bar (leader block,
             move cards, quick items, Bag and Menu) along the bottom. This
             component owns WHERE each piece sits; each piece draws itself
             (_dungeon-hud-chrome.scss). .phone is the hook the children
             compact on (:host-context(.phone)). On a phone a scripted scene
             folds the cards, the map, the requests and the bar away
             (PhoneLayoutService.hudFolded); the bar also folds for any
             scene, since the story box sits over it. -->
        <app-dungeon-bar-layouts />
        @if (sidewaysTrial()) {
        <app-dungeon-sideways-trial />
        }
        <!-- Off the board before the team: the picture is dark, and the
             HUD stays up over it (what folds for it: FloorWaitFold). -->
        <app-floor-wait-screen />
        <div
            class="hud-frame lib-game-focus-strong"
            [class.phone]="layout.phone()"
            [attr.inert]="arrange.on() ? '' : null"
            [class.portrait]="layout.phone() && layout.portrait()"
            [class.sideways]="layout.sideways()"
            [class.centered]="layout.barShape() !== null"
            [class.low]="low()"
            [class.row-bar]="layout.barShape() === 'row'"
            [class.log-over]="layout.logOverBar()"
            [attr.data-vitals]="topRow()?.vitals ?? null"
            [style.--dhud-vitals-shift.px]="topRow()?.shift ?? null"
            [style.--dhud-pill-max.px]="topRow()?.pillMax ?? null"
            [style.--dhud-slim-most.px]="slimMost()"
            [style.--quick-slot-size.px]="slotSize()"
            [style.--bar-button-size.px]="buttonSize()"
            [style.--row-height.px]="rowHigh()"
            [style.--dhud-corner-log.px]="cornerLog()"
            [style.--dhud-bar-given.px]="corners() ? bar.given() : null"
            [class.requests-open]="requestsOpen()"
            [class.deck-corners]="corners()">
            <div class="hud-region party-region" [class.folded]="layout.hudFolded() || waitFold() > 0">
                <!-- The party panel (owner 2026-11-04: the team "should move
                     to the top left in the same container as in combat /
                     status"): what is going on, then the leader's row, then
                     the teammates', each section under a gem divider. The
                     tab on its right edge collapses it to a column of faces
                     and bars, like a sidenav (P too; remembered per device,
                     DungeonHudPrefs.partyCards).
                     ONE stop for the whole panel (doc 86 §2.1, §6 row 1): a
                     vertical roving toolbar over every control in it, from
                     Status and Co-op through the leader's card, each
                     teammate's card and mute toggle, to the collapse tab
                     (each marked libRovingToolbarItem where it is drawn).
                     Up and Down step, Home and End go to the ends, and the
                     arrows wrap round it, as round the move cards and the
                     quick strip (doc 86 §3). The section keeps no name of
                     its own: the toolbar says it. -->
                <div
                    class="side-wrap"
                    [class.on-right]="arranger.partyRight()"
                    data-hud-group="party"
                    data-hud-obstacle
                    libRovingToolbar
                    orientation="vertical"
                    [attr.aria-label]="t('dungeon.hud.side.aria')">
                    <!-- As wide as the panel, and what the queued move asks
                         its width of: the chip in the panel where the words
                         fit, else the ring beside it (never both). -->
                    <div class="side-body" [class.compact]="sideCompact()">
                        <section
                            id="dhud-side-panel"
                            class="side-panel"
                            [class.compact]="sideCompact()"
                            [class.head-line]="partyFit().head === 'line'">
                            <!-- The head holds still; only the teammates' list
                                 under it scrolls (owner 2026-12-24, party-fit.ts). -->
                            <div class="side-head">
                                <app-party-sidebar part="rail" [fit]="partyFit()" />
                                <app-hud-divider />
                                <app-dungeon-status-panel
                                    [compact]="sideCompact()"
                                    [line]="partyFit().head === 'line'"
                                    [earnsExp]="earnsExp()"
                                    (openMember)="onMemberRow($event)" />
                            </div>
                            @if (hasTeam()) {
                            <app-hud-divider />
                            <app-party-sidebar class="team-slot" part="team" [fit]="partyFit()" [earnsExp]="earnsExp()" (openMember)="onMemberRow($event)" />
                            }
                        </section>
                        <app-buffered-action class="queued-ring" form="ring" />
                    </div>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="pmd-hud-btn side-collapse"
                        libRovingToolbarItem
                        aria-controls="dhud-side-panel"
                        [attr.aria-expanded]="!sideCompact()"
                        [attr.aria-label]="t(sideCompact() ? 'dungeon.hud.side.expand' : 'dungeon.hud.side.collapse')"
                        [libTooltip]="sideFoldHint()" libTooltipPassEscape
                        (mousedown)="$event.preventDefault()"
                        (click)="toggleSide()">
                        <app-hud-icon [name]="sideCompact() === arranger.partyRight() ? 'chevron-left' : 'chevron-right'" />
                    </button>
                </div>
            </div>
            <!-- The leader's HP and Belly, always on screen, LEFT of the
                 floor pill and level with the party panel's Exploring /
                 In combat line (owner, dec7 review 2026-12-06): a player who
                 keeps the party panel collapsed never found them there. -->
            <div class="hud-region pill-slot" [class.folded]="waitFold() > 1">
                <app-dungeon-vitals />
                <app-dungeon-floor-pill />
            </div>
            <!-- Floor-clock warnings (doc 30 §1.3), under the pill -->
            <div class="hud-region banner-slot">
                <app-dungeon-floor-banner />
            </div>
            <div class="hud-region map-slot" [class.folded]="layout.hudFolded() || waitFold() > 0">
                <app-dungeon-minimap
                    [size]="minimapSize()"
                    [secondaryTerrain]="secondaryTerrain()"
                    (walk)="onMapWalk($event)" />
            </div>
            <div class="hud-region requests-slot" [class.folded]="layout.hudFolded() || waitFold() > 0 || (layout.sideways() && pictureLog.open())">
                <app-dungeon-mission-tracker data-hud-group="requests" />
            </div>
            <div class="hud-region bar-slot" [class.folded]="barFolded()"
                [class.under-wheel]="(layout.sideways() || layout.snug()) && store.moveWheelOpen()">
                <!-- Face in place, with its key, on the bar's top edge, and
                     Skip tutorial beside it on a tutorial floor (R70). -->
                <div class="bar-top">
                    <app-dungeon-hud-toolbar
                        class="toolbar-row"
                        data-hud-group="toolbar"
                        (activated)="onToolbar()" />
                </div>
                <!-- The bar (owner 2026-11-04: shorter, opaque, a richer
                     blue): the move cards and the quick items, a gem
                     divider between. The leader moved to the party panel. -->
                <!-- On a touch phone on its side it is one slim row of the
                     same buttons, always there (owner 2026-12-27, doc 69
                     §7): the four moves, then the items button over Bag. -->
                <div class="bottom-bar" data-wheel-avoid>
                    <app-dungeon-move-cards
                        class="bar-cell"
                        [slim]="layout.sideways()"
                        [short]="slimShort()"
                        [twoLines]="rowTall()"
                        [shape]="layout.barShape() ?? 'roomy'"
                        [shown]="bar.fit().shown"
                        [narrowed]="bar.fit().width !== null"
                        [style.width.px]="bar.fit().width"
                        data-hud-group="moves"
                        (restore)="onMoveRestore($event)"
                        (click)="onMovesClick($event)">
                        @if (bar.sizable()) {
                        <app-dungeon-bar-handle [sizer]="bar" />
                        }
                    </app-dungeon-move-cards>
                    <app-hud-divider class="bar-divider" axis="y" />
                    <app-dungeon-quick-items
                        class="bar-cell"
                        [slim]="layout.sideways()"
                        [shape]="layout.barShape() ?? 'roomy'"
                        [inPanel]="slotsInPanel()"
                        [rowCells]="rowFit().cells"
                        [style.--row-cells]="rowFit().cells"
                        [style.--quick-slot-size.px]="slotSize()"
                        (use)="onQuickSlot($event.slot, $event.bagIndex)"
                        (useStack)="onStripStack($event.cell, $event.bagIndex)"
                        (choose)="onChooseQuickSlot($event.slot)"
                        (openBag)="leaveFocusAfterAction(); groundMenu()?.openFromHud('items')"
                        (openMenu)="leaveFocusAfterAction(); groundMenu()?.openFromHud('main')" />
                </div>
            </div>
        </div>
        @if (arrange.on()) {
        <app-hud-arrange-mode [arranger]="arranger" />
        }
        <app-dungeon-ground-menu />
        <app-dungeon-damage-trace />
        <app-level-up-panel />
        } @if (!store.dungeonActive() && store.endReason()) {
        <app-dungeon-result-overlay />
        }
        <!-- Loading title: mounted before dungeonActive; its retained state
             also covers preload before this HUD exists. -->
        <app-dungeon-floor-card />
        <!-- "Loading scene…" over a boss cutscene waiting on its assets;
             mounted outside dungeonActive, like the card, so no HUD state
             can hide it while a scene is stuck. -->
        <app-cutscene-loading-cue />
        <!-- The HUD's one voice (doc 69 §6.1): rate-limited and coalesced
             by HudAnnouncerService. Always mounted, so the first message
             after a floor comes up is a change a screen reader hears. -->
        <p class="sr-only hud-announcer" role="status" aria-live="polite">{{ announcer.message() }}</p>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;
            @use './dungeon-hud-frame' as *;

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px, the
               box is --ui-box-w x --ui-box-h, and nothing here sets a font. */
            :host {
                display: block;
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                pointer-events: none;
                /* Where the party panel (and its collapse tab) ends, and
                   where its leader row starts, in design px: the level-up
                   panel anchors there, beside the leader's portrait. */
                --dhud-side-edge: calc(#{$gutter} + #{$side-width} + 26px + 12px);
                --dhud-leader-top: calc(#{$gutter} + 74px);
                --dhud-levelup-shift: 0;
                /* The most the map's drawing may be wide and still leave the
                   party panel, HP and Belly and the gutters their room, for
                   a text size that makes the box small (hud-fit.ts). Wider
                   than any map at the normal size. */
                --dhud-map-room: calc(var(--ui-box-w, 1920px) - var(--dhud-side-edge) - 580px);
            }

            /* HP over Belly (dungeon-vitals): 258px narrower */
            :host(.top-narrow) {
                --dhud-map-room: calc(var(--ui-box-w, 1920px) - var(--dhud-side-edge) - 322px);
            }

            :host(.side-compact) {
                --dhud-side-edge: calc(#{$gutter} + #{chrome.$side-width-compact} + 26px + 12px);
            }

            /* A phone is too short of width for a panel beside the party
               column: the level-up panel keeps the top centre there. */
            :host(.phone) {
                --dhud-side-edge: 50%;
                --dhud-leader-top: 96px;
                --dhud-levelup-shift: -50%;
            }

            /*
             * The regions, on one grid inside the gutter:
             *
             *     party pill   map
             *     party banner map
             *     party .      requests
             *     bar   bar    bar
             *
             * The team column is as wide as its cards and runs down to the
             * bar; the map's column is as wide as the map (or the requests
             * card); the pill and the banner take the middle, so nothing can
             * overlap. The bar sits on the bottom row, right-aligned (the
             * reference's log takes the bottom-left once H8 moves it). The
             * frame stops above the dock's reach, which keeps the chat's
             * corner clear at every size.
             */
            .hud-frame {
                position: absolute;
                top: $gutter;
                left: $gutter;
                right: $gutter;
                bottom: calc(#{$gutter} + #{$dock-reach});
                display: grid;
                /* The outer columns share what is left equally, so the
                   middle (HP and Belly, then the floor pill) stays on the
                   screen's center line whether the party panel is open or
                   collapsed. The middle's floor is its min-content, so it
                   gets the whole row it asks for: as a bare auto track
                   Chromium gave it 633 of its 755 design px at 1920x1080
                   and the pill wrapped under the vitals (2026-12-07). */
                grid-template-columns: minmax(max-content, 1fr) minmax(min-content, max-content) minmax(max-content, 1fr);
                grid-template-rows: auto auto minmax(0, 1fr) auto;
                grid-template-areas:
                    'party pill map'
                    'party banner map'
                    'party . requests'
                    'bar bar bar';
                column-gap: 10px;
                row-gap: 8px;
                align-items: start;
                justify-items: start;
            }

            /* Down the whole left side, to 8px over the battle log, or over
               the bar row where the bar reaches under the column (a narrow
               box). Integration pass 2026-11-06: it stopped over the bar
               row even where the bar was far to the right, and the corner
               it left empty was the busiest party's last teammate's HP. */
            .party-region {
                grid-area: party;
                grid-row: 1 / -1;
                justify-self: start;
                /* As tall as its cap, whatever is in it: the room the panel
                   has to fit a party in (fitParty) */
                align-self: stretch;
                flex-direction: column;
                align-items: flex-start;
                min-height: 0;
                max-height: calc(100% - max(0px, #{$log-block} - #{$gutter} + 8px, #{$bar-under-party}));
                display: flex;
                /* No clip: the panel gives way inside its cap by itself, and
                   the queued move's ring stands past its right side (and,
                   on the shortest screens, its foot). */
                overflow: visible;
                /* Room for the panel's drop */
                padding-bottom: chrome.$drop-y + 2px;
                box-sizing: border-box;
            }

            /* The party panel and its collapse tab, flush on its right edge */
            .side-wrap {
                display: flex;
                flex: 0 1 auto;
                align-items: stretch;
                min-height: 0;
            }

            /* The panel's width, as a size container: a queued move shows
               its words or its ring by it (buffered-action-indicator, whose
               title is this font size). */
            .side-body {
                position: relative;
                display: flex;
                flex: none;
                flex-direction: column;
                width: $side-width;
                min-height: 0;
                container: dhud-side / inline-size;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .side-body.compact {
                width: chrome.$side-width-compact;
            }

            /* Under the fold tab, over the floor: on no row of the panel,
               and in nothing's way there. */
            .queued-ring {
                $tab-w: max(var(--ui-target-min, 24px), 26px);
                --under-tab: calc(14px + max(var(--ui-target-min, 24px), 52px) + 6px);
                position: absolute;
                top: var(--under-tab);
                left: calc(100% + 2px);

                /* On its side, past the log's button too */
                .hud-frame.phone & {
                    top: max(var(--under-tab), calc(56 * var(--ui-real-px, 1px)));
                }

                /* Upright, past HP and Belly (they end 128px down the
                   panel), unless the panel itself starts under them */
                .hud-frame.phone.portrait & {
                    top: max(var(--under-tab), calc(56 * var(--ui-real-px, 1px)), calc(134px - var(--dhud-party-top, 0px)));
                }

                /* On its side at the largest text the folded panel starts
                   under HP and Belly and ends right over L: beside the tab
                   there. The * 1000 is a switch, as on .party-region. */
                .hud-frame.phone.sideways .side-body.compact & {
                    top: max(
                        14px,
                        max(var(--under-tab), calc(56 * var(--ui-real-px, 1px))) - var(--dhud-party-top, 0px) * 1000
                    );
                    left: calc(100% + 2px + clamp(0px, var(--dhud-party-top, 0px) * 1000, #{$tab-w}));
                }
            }

            .side-panel {
                @include chrome.panel-frame;
                display: flex;
                flex-direction: column;
                gap: 6px;
                width: 100%;
                min-height: 0;
                font-size: 1rem;
                box-sizing: border-box;
                padding: 10px 14px 12px 12px;
                overflow: hidden auto;
                @include chrome.game-scrollbar-thin;
                /* It takes the pointer: a long team scrolls under the wheel
                   or a finger, and the panel is opaque, so nothing under it
                   was ever a target (integration pass 2026-11-06: at none,
                   the third teammate's HP was cut off with no way to it). */
                pointer-events: auto;
                overscroll-behavior: contain;
                /* Every meter in the panel (the leader's HP, EXP and belly,
                   each teammate's HP) shares these columns, so the bars
                   start and end at the same x down the whole panel. */
                --dhud-meter-key-w: 1.8em;
                --dhud-meter-value-w: 2.7em;
            }

            .side-head {
                display: flex;
                flex: none;
                flex-direction: column;
                gap: 6px;
                min-width: 0;
            }

            /* One line: whose move it is, the leader's face at its end.
               Folded, the two share the column's width where they fit in it. */
            .side-panel.head-line {
                gap: 4px;
                padding-block: 6px 8px;
            }

            .side-panel.head-line .side-head {
                flex-direction: row;
                align-items: center;
                justify-content: space-between;
            }

            .side-panel.head-line app-hud-divider {
                display: none;
            }

            .side-panel.head-line .side-head app-party-sidebar {
                flex: 0 1 auto;
                min-width: 0;
            }

            .side-panel.head-line .side-head app-dungeon-status-panel {
                flex: none;
            }

            .side-panel.head-line.compact .side-head {
                flex-wrap: wrap;
                justify-content: center;
                gap: 4px;
            }

            .side-panel.compact {
                padding: 10px 6px 12px;
                align-items: stretch;
            }

            /* A tab of the panel's own family on its right edge: the 24 CSS
               px floor wide (2.5.8, --ui-target-min holds it in real px at
               every scale), taller than wide so it reads as a handle. */
            .side-collapse {
                @include chrome.panel-frame;
                /* The panel's own fill as the button's resting one, so a tap
                   that leaves it hovered goes back to it (styles.scss). Its
                   hover and pressed fills are .pmd-hud-btn's: solid, since
                   the lib's see-through ones put the arrow on the floor. */
                --lib-game-btn-bg: linear-gradient(175deg, var(--dhud-panel-top) 0%, var(--dhud-panel-bg) 70%);
                pointer-events: auto;
                flex: none;
                align-self: flex-start;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: max(var(--ui-target-min, 24px), 26px);
                min-width: 0;
                height: max(var(--ui-target-min, 24px), 52px);
                min-height: 0;
                margin-top: 14px;
                margin-left: -1px;
                padding: 0;
                border-left: 0;
                border-radius: 0 10px 10px 0;
                box-shadow: none;
                color: var(--dhud-gem);
                --hud-icon-size: 16px;
            }

            /* HP and Belly, then the floor pill, on one line. A box too
               narrow for both (a phone with a wide map) wraps the pill
               under the vitals rather than overlap the party or the map. */
            .pill-slot {
                grid-area: pill;
                justify-self: center;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: 8px 10px;
                min-width: 0;
            }

            .banner-slot {
                grid-area: banner;
                justify-self: stretch;
            }

            .map-slot {
                grid-area: map;
                justify-self: end;
                min-height: 0;
                max-height: 100%;
                overflow: hidden;
            }

            /* Right under the minimap, not down by the bar (owner playtest
               2026-11-04): a scene's story box floats the speaker's portrait
               up its right side, where a bottom-anchored card sat under it. */
            .requests-slot {
                grid-area: requests;
                align-self: start;
                justify-self: end;
                width: $requests-width;
                min-height: 0;
                max-height: calc(100% - var(--dhud-log-strip, 0px));
                overflow: hidden;
                /* The card shrinks to the slot and scrolls its own list */
                display: flex;
                flex-direction: column;
            }

            .bar-slot {
                grid-area: bar;
                justify-self: end;
                align-self: end;
                max-width: calc(100% - #{$bar-start});
                min-width: 0;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 0;
            }

            /* Low on space (HudBarShape, hud-fit.ts): the slot
               is the whole row right of the log, and the bar stands at its
               right end, as wide as it needs. Contained, because this slot
               spans all three of the frame's columns: at a big text size the
               bar's width counted toward them, and the frame grew past the screen's right edge with the map and the
               requests on it (#7763). Its width is also what hudBarStep
               reads, so nothing the bar draws can change it. */
            .hud-frame.low .bar-slot {
                justify-self: stretch;
                contain: inline-size;
                max-width: none;
                margin-left: $bar-start;
                display: grid;
                grid-template-columns: minmax(0, max-content);
                justify-content: end;
            }

            /* Folded, only as wide as its title: the room is HP and Belly's */
            .hud-frame.low .requests-slot {
                width: fit-content;
                max-width: min(#{$requests-width}, calc(var(--dhud-map-room) + 14px));
            }

            /* While a quick wheel is up at the largest text size, the bar is
               out of its way, as on a phone on its side: the wheel shows the
               same moves or slots, and takes the bar's room for its own text
               (owner 2026-12-24: "the text and icons get too small").
               visibility, which is what the wheel's fit reads. */
            .hud-frame.low .bar-slot.under-wheel {
                visibility: hidden;
            }

            /* The requests opened there run down beside the Face strip, which
               goes to the bar's left end: under the map alone there was no
               room for one of them. */
            .hud-frame.requests-open .requests-slot {
                max-height: calc(100% + 56px - var(--dhud-log-strip, 0px));
            }

            .hud-frame.requests-open .toolbar-row {
                align-items: flex-start;
            }

            /* The strip over the bar: the team section on the left (its
               panel sits flush on the bar's top edge), Face on the right. */
            .bar-top {
                display: flex;
                align-items: flex-end;
                justify-content: space-between;
                gap: 10px;
                align-self: stretch;
                min-width: 0;
            }

            /* The teammates' list: whatever the head leaves, and the only
               part of the panel that gives (party-sidebar scrolls in it) */
            .team-slot {
                display: flex;
                flex-direction: column;
                flex: 0 1 auto;
                min-width: 0;
                min-height: 0;
            }

            /* As wide as the bar: the toolbar draws its buttons at the right
               end (Skip tutorial, on a tutorial floor, then Face) and a
               failed skip's note over them, wrapped to this width. */
            .toolbar-row {
                flex: 1 1 auto;
                min-width: 0;
                margin-bottom: 6px;
            }

            /* The bar: one panel of the family, its cells divided by a
               hairline of the frame's colour (the leader block, the move
               cards, the quick items) */
            /* One fixed height (chrome.$bar-height). The battle log in the
               other corner shares its bottom line and stands taller
               (owner 2026-11-10). */
            .bottom-bar {
                @include chrome.panel-frame;
                display: flex;
                align-items: stretch;
                max-width: 100%;
                height: chrome.$bar-height;
            }

            .bar-divider {
                margin-block: 10px;
            }

            /* The move cards give first when the bar runs short (a narrow
               box beside the log): they shrink to their floor, never under
               the log. */
            .bar-cell {
                min-width: 0;
            }

            /* The quick items keep their size; only the move cards give
               (to their floor). */
            app-dungeon-quick-items.bar-cell {
                flex: none;
            }

            /* Phone (a ~1000x460 design box held upright): a narrower
               gutter and team column; the children compact themselves. */
            .hud-frame.phone {
                top: $phone-gutter;
                left: $phone-gutter;
                right: $phone-gutter;
                bottom: calc(#{$phone-gutter} + #{$dock-reach});
                grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
                column-gap: 8px;
                row-gap: 6px;
            }

            .hud-frame.phone .requests-slot {
                width: $phone-side-width;
            }

            /* At the largest text a phone's box is half as many design px
               wide: the panel gives some of its width, so that HP / Belly
               ($phone-vitals wide) and the map keep theirs. */
            $phone-vitals: 394px;

            .hud-frame.phone .side-body:not(.compact) {
                width: clamp(
                    150px,
                    calc(var(--ui-box-w, 1000px) - var(--dhud-map-inline, 0px) - #{$phone-vitals} - 60px),
                    $phone-side-width
                );
            }

            .hud-frame.phone.portrait .side-body:not(.compact) {
                width: clamp(150px, calc(var(--ui-box-w, 1000px) - 330px), $phone-side-width);
            }

            /* The room as it is, not as it could be: over the bar where the
               bar stands, and under HP and Belly where they reach over the
               column (partyColumnSpan, published by the HUD). */
            .hud-frame.phone .party-region {
                margin-top: var(--dhud-party-top, 0px);
                max-height: calc(
                    min(100% - max(0px, #{$log-block} - #{$phone-gutter} + 8px), var(--dhud-party-bottom, 100%)) -
                        var(--dhud-party-top, 0px)
                );
            }

            /* Upright there is no middle to center in: HP / Belly and the
               floor pill, one over the other, keep to the map's side, off
               the party panel. Where they are wider than that (the largest
               text) they start at the screen's edge and lie over the map's. */
            .hud-frame.portrait .pill-slot {
                grid-column: 1 / -1;
                justify-self: stretch;
                z-index: 1;
                flex-flow: column nowrap;
                align-items: flex-end;
                align-items: safe flex-end;
                padding-right: calc(var(--dhud-map-inline, 0px) + 8px);
            }

            .hud-frame.portrait .pill-slot app-dungeon-floor-pill {
                margin-right: min(0px, calc(100% - #{$phone-vitals}));
            }

            /* Held upright the column is about 220 design px tall. Folded, it
               packs tighter, so the leader's EXP ring is whole without a
               scroll (at the usual padding its foot was cut off). */
            .hud-frame.portrait .side-panel.compact {
                padding-block: 4px 8px;
                gap: 2px;
            }

            /* Upright the bar's row is the frame's own width, whatever the
               party, HP and the map ask of the columns: at the largest HUD
               size they ask for more than there is. Contained, so the bar
               adds nothing to them. And HP and the floor pill take what the
               bar leaves of the height: they pushed it out of the picture. */
            .hud-frame.portrait {
                grid-template-rows: minmax(0, auto) auto minmax(0, 1fr) auto;
            }

            .hud-frame.portrait .bar-slot {
                justify-self: start;
                contain: inline-size;
                width: calc(var(--ui-box-w, 1000px) - 2 * #{$phone-gutter});
                max-width: none;
                display: grid;
                grid-template-columns: minmax(0, max-content);
                justify-content: end;
            }

            /* A touch phone on its side (doc 69 §7): one slim row of moves
               and quick slots, each its own solid button, with no panel
               round them, so the floor shows between and above. */
            .hud-frame.sideways .bottom-bar {
                display: flex;
                height: auto;
                align-items: center;
                justify-content: center;
                gap: calc(3 * var(--ui-real-px, 1px));
                padding: 0;
                border: 0;
                background: none;
                box-shadow: none;
            }

            .hud-frame.sideways .bar-divider {
                display: none;
            }

            /* A notch and the home bar (owner 2026-12-27: the party panel
               was under it). Real px, so over the frame's scale. */
            .hud-frame.phone.sideways {
                left: calc(#{$phone-gutter} + #{$safe-left});
                right: calc(#{$phone-gutter} + #{$safe-right});
            }

            .hud-frame.phone.sideways:not(.deck-corners) {
                bottom: calc(#{$phone-gutter} + #{$dock-reach} + env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1));
            }

            /* A touch screen held sideways anchors the dock to the TOP right
               instead (the virtual diamond owns the bottom-right), and its
               reach is measured from that edge: the map starts under it.
               Only while the touch buttons are up (TouchDeckService.corners):
               without them the dock and the log are where a computer has
               them, and so are the reserves above. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hud-frame:where(.deck-corners) {
                    bottom: $gutter;
                }

                .hud-frame.phone:where(.deck-corners) {
                    bottom: $phone-gutter;
                }

                :where(.hud-frame.deck-corners) .map-slot {
                    margin-top: $dock-reach;
                    max-height: calc(100% - #{$dock-reach});
                }

                /* The floor's log is in the dock's start lane here too, but
                   along the top, between the party column and HP / Belly
                   (PhoneLayoutService.chatLogPlacement 'left'), so the
                   lane's reaches are not a bottom-left log's: the column
                   keeps only the bar row's reserve, and the bar its row. */
                :where(.hud-frame.deck-corners) .party-region {
                    max-height: calc(100% - max(0px, #{$bar-under-party}));
                }

                :where(.hud-frame.deck-corners) .bar-slot {
                    max-width: 100%;
                }

                .hud-frame.deck-corners.low .bar-slot {
                    margin-left: 0;
                }

                /* The slim row stands in the middle column the touch deck
                   leaves (doc 69 §7): right of the stick and L, left of the
                   diamond and R, above START and !, centered there. */
                .hud-frame.sideways .bar-slot {
                    /* With the buttons hidden the log rests in the bottom
                       left, and the row keeps right of that instead. */
                    margin-left: max(#{$deck-bar-left}, var(--dhud-log-inline, 0px));
                    margin-right: $deck-bar-right;
                    margin-bottom: $deck-bar-bottom;
                    /* The whole column, which sizes nothing: this slot spans
                       all three of the frame's max-content columns, and its
                       content plus those margins counted toward them, so
                       the frame grew past the screen and the bar with it
                       (measured at 640x360: 509 CSS px, over the diamond).
                       Contained, it counts its margins only. */
                    justify-self: stretch;
                    contain: inline-size;
                    max-width: none;
                    /* Inside, one column as wide as the row, never wider than
                       the slot, centered. */
                    display: grid;
                    grid-template-columns: minmax(0, max-content);
                    justify-content: center;
                }
            }

            .hud-frame.sideways:not(.deck-corners) {
                --dhud-log-inline: calc(#{$log-inline} - #{$phone-gutter} + 10px);
            }

            /* A phone on its side, the rest of the frame (doc 69 §7, owner
               2026-12-22). The deck publishes how far down each edge is free
               (--pmd-touch-shoulder-room, to L and R; --pmd-touch-edge-room,
               to the stick): nothing at an edge runs past them. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                $shoulder-room: calc(var(--pmd-touch-shoulder-room, 50vh) / var(--ui-scale, 1) - #{$phone-gutter});
                $edge-room: calc(var(--pmd-touch-edge-room, 50vh) / var(--ui-scale, 1) - #{$phone-gutter});

                /* Folded to its faces, the party column runs down past L to
                   the stick where the lane beside L is as wide as it is (at
                   the largest text it is not); open, it stops over L. The
                   clamp is a switch: all of one or all of the other. */
                $edge-lane: calc(var(--pmd-touch-edge-lane, 0px) / var(--ui-scale, 1));
                $folded-end: calc(#{$phone-gutter} + #{$safe-left} + #{chrome.$side-width-compact});

                /* What R leaves on the right, 2px past its halo (#8414). The
                   map gives its height for it, less what stands round and
                   under it (--dhud-map-under, publishSideRoom). */
                $over-r: calc(#{$shoulder-room} + 4px / var(--ui-scale, 1));

                .hud-frame.sideways.deck-corners {
                    --dhud-map-most: calc(#{$over-r} - var(--dhud-map-under, 0px));
                }

                /* The fold tab stands over L whatever the lane beside it */
                .hud-frame.sideways.deck-corners .side-collapse {
                    $tab: max(var(--ui-target-min, 24px), 52px);
                    $tab-room: calc(#{$shoulder-room} - var(--dhud-party-top, 0px));
                    height: clamp(var(--ui-target-min, 24px), #{$tab-room}, #{$tab});
                    margin-top: clamp(0px, #{$tab-room} - #{$tab}, 14px);
                }

                .hud-frame.sideways.deck-corners .party-region {
                    max-height: calc(
                        clamp(#{$shoulder-room}, #{$shoulder-room} + (#{$edge-lane} - #{$folded-end}) * 1000, #{$edge-room}) -
                            var(--dhud-party-top, 0px)
                    );
                }

                .hud-frame.sideways.deck-corners .party-region:has(.side-panel:not(.compact)) {
                    max-height: calc(#{$shoulder-room} - var(--dhud-party-top, 0px));
                }

                .hud-frame.sideways .side-panel.compact {
                    padding-block: 6px 8px;
                    gap: 4px;
                }

                /* Under the map, folded until it is asked for; opened, it
                   runs down behind the touch buttons (owner 2026-12-27). */
                .hud-frame.sideways .requests-slot {
                    /* Out of the flow, so a long list moves neither HP and
                       Belly nor the map. */
                    position: absolute;
                    top: 0;
                    right: 0;
                    width: max-content;
                    max-width: 380px;
                    /* Never less than the title */
                    max-height: max(100%, calc(48 * var(--ui-real-px, 1px)));
                }

                /* Folded it is over R: where HP, Belly and the floor counter
                   push its row lower than that, it moves up under the map. */
                .hud-frame.sideways.deck-corners .requests-slot {
                    --lift: clamp(0px, var(--dhud-requests-foot, 0px) - #{$over-r}, var(--dhud-requests-slack, 0px));
                    top: calc(-1 * var(--lift));
                    max-width: min(380px, var(--dhud-requests-most, 380px));
                    min-width: min-content;
                    max-height: max(100% + var(--lift), calc(48 * var(--ui-real-px, 1px)));
                }

                .hud-frame.sideways .banner-slot {
                    z-index: 1;
                }

                .hud-frame.sideways .toolbar-row {
                    margin-bottom: 4px;
                }

                /* A wheel's own hint and spokes stand where the bar is */
                .hud-frame.sideways .bar-slot.under-wheel {
                    opacity: 0;
                }
            }

            /* Hidden, not removed: the panels keep their state, and the
               camera already frames as if they were gone (it reads the same
               signal), so the fade is only for the eye. A fade, not a
               slide: there is no movement for Reduce motion to take out. */
            .hud-region {
                transition: opacity 200ms ease-out,
                    visibility 0s linear 0s;
            }

            .hud-region.folded {
                opacity: 0;
                visibility: hidden;
                transition: opacity 200ms ease-out,
                    visibility 0s linear 200ms;
            }
        `,
    ],
})
export class DungeonHudOverlayComponent {
    protected readonly t = injectText();
    protected readonly store = inject(DungeonTurnStore);
    protected readonly layout = inject(PhoneLayoutService);
    /** The touch buttons are up over the bottom corners: the dock and the log are along the top. */
    protected readonly corners = inject(TouchDeckService).corners;
    protected readonly pictureLog = inject(PictureLogService);
    /** The layout on trial behind the Dev tools' gate: never a player's. */
    protected readonly sidewaysTrial = inject(SidewaysTrialService).on;
    /** How much of the HUD gives way to the waiting screen (`FloorWaitFold`). */
    protected readonly waitFold = inject(FloorWaitService).fold.asReadonly();
    private readonly ui = inject(UiSettingsService);
    private readonly run = inject(DungeonRunService);
    private readonly bindings = inject(InputBindingsService);
    private readonly dialogs = inject(DialogService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly session = inject(PartySessionService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    protected readonly announcer = inject(HudAnnouncerService);

    protected readonly groundMenu = viewChild(DungeonGroundMenuComponent);
    private readonly moveCards = viewChild(DungeonMoveCardsComponent);
    private readonly quickItems = viewChild(DungeonQuickItemsComponent);
    private readonly minimap = viewChild(DungeonMinimapComponent);

    /** The arrange mode (doc 116 §7). */
    protected readonly arrange = inject(HudArrangeService);

    /** The small one, which is the one the player sizes, while the HUD is being arranged. */
    protected readonly minimapSize = computed(() => (this.arrange.on() ? 'small' : this.ui.dungeonHudPrefs(this.layout.phone()).minimap));
    /** What the minimap draws this floor's water, lava or chasm as: the scene's own rule, from the floor's tileset. */
    protected readonly secondaryTerrain = computed(() =>
        secondaryTerrainFor(this.run.floorTileset(this.store.floorNumber())),
    );

    /** The party panel is collapsed to its column of faces (P, or its tab). */
    protected readonly sideCompact = computed(
        // Open while the HUD is being arranged, where there is the room for it.
        () => !(this.arrange.on() && !this.layout.snug()) && this.ui.dungeonHudPrefs(this.layout.phone(), this.layout.snug()).partyCards === 'collapsed',
    );

    /** A dojo bout or a spar pays its level-synced copies no EXP, so no portrait shows any. */
    protected readonly earnsExp = computed(() => !this.run.isDojo());

    /** Anyone besides the leader to list: an AI ally, or a peer. */
    protected readonly hasTeam = computed(
        () => this.store.allyEntities().length > 0 || (this.session.isActive() && this.session.peers().length > 0),
    );

    /** How far down `PARTY_FITS` the party panel has gone for the room it has. */
    private readonly partyStep = signal(0);
    protected readonly partyFit = computed(() => (this.hasTeam() ? PARTY_FITS[this.partyStep()] : PARTY_FITS[0]));
    /** The team, fold and room `partyStep` was fitted to: a change starts it again. */
    private partyFittedTo = '';
    /** The height the party asked for at its first step, design px: what the log under it makes room for. */
    private partyWants = 0;

    /** Teammates in the party panel's list. */
    private readonly teamSize = computed(
        () => this.store.allyEntities().length + (this.session.isActive() ? this.session.peers().length : 0),
    );

    /** The party panel's collapse tab (and P, `dhud.fold-party`). */
    toggleSide(): void {
        this.ui.toggleDungeonHudFold('partyCards', this.layout.phone(), this.layout.snug());
    }

    /** "Collapse the party panel (P)": the tab's tooltip names its key. */
    protected sideFoldHint(): string {
        const label = this.t(this.sideCompact() ? 'dungeon.hud.side.expand' : 'dungeon.hud.side.collapse');
        const token = this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_FOLD_PARTY)[0];
        return token ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p)) }) : label;
    }

    /** The story box sits over the bar in any scene, on any screen. */
    /** The bar gives up what it can: smaller buttons, fewer facts (`HudBarShape`). */
    protected readonly low = computed(() => this.layout.barShape() === 'cards' || this.layout.barShape() === 'row');

    /** One CSS px, in design px. */
    private readonly realPx = signal(1);
    /** The screen's pointer is a finger. */
    private readonly finger = signal(false);

    /** Four cards leave the eight quick slots no room in the bar: one button opens them in a panel. */
    protected readonly slotsInPanel = computed(
        () => this.layout.barShape() === 'cards' && !slotsFitBar(this.barRoom(), this.cardsSlot()),
    );
    /** A quick slot's side there. */
    private readonly cardsSlot = computed(() => Math.ceil(Math.max(UI_TARGET_MIN_PX * this.realPx(), this.finger() ? 54 : 48)));

    /** How the slim row shares its width (`itemRow`). */
    protected readonly rowFit = computed(() => itemRow(this.barRoom(), this.quickItems()?.rowItems().length ?? 0, this.realPx()));
    protected readonly rowHigh = computed(() => (this.layout.barShape() === 'row' ? rowHeight(this.layout.boxHeight(), this.realPx()) : null));

    /** It is high enough for a move's name on two lines: 44 CSS px. */
    protected readonly rowTall = computed(() => (this.rowHigh() ?? 0) >= 44 * this.realPx());

    /** A quick slot's side, or on the slim row its width; null where the strip's own holds. */
    protected readonly slotSize = computed(() => {
        const shape = this.layout.barShape();
        return shape === 'cards' ? this.cardsSlot() : shape === 'row' ? this.rowFit().cell : null;
    });
    /** Bag's and Menu's side there: a slot's, or less with the panel's button over them. */
    protected readonly buttonSize = computed(() =>
        this.slotsInPanel() ? Math.ceil(Math.max(UI_TARGET_MIN_PX * this.realPx(), this.finger() ? 46 : 40)) : this.cardsSlot(),
    );

    /** The top row round the centered floor counter (`hudTopRow`), . */
    protected readonly topRow = signal<TopRow | null>(null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });

    /** The slim row is too low for a move's name on two lines (`slimRowShort`). */
    protected readonly slimShort = signal(false);

    /** How wide each of its buttons may be (`slimMost`); null anywhere else. */
    protected readonly slimMost = signal<number | null>(null);

    /** The requests are open in a HUD short of room, where they start folded. */
    protected readonly requestsOpen = computed(
        () => this.layout.snug() && this.ui.dungeonHudPrefs(false, true).requests === 'expanded',
    );

    /** The width the bar's row has, design px (0 until measured). */
    private readonly barRoom = signal(0);
    /** What the bar holds beside the moves, design px. */
    private readonly barRest = signal(0);
    /** The bar's width as the player set it, by its left edge. */
    protected readonly bar = new BarSizer({
        settings: this.ui,
        shape: computed(() => {
            const shape = this.layout.barShape();
            return shape === null || shape === 'row' || this.layout.phone() ? null : shape;
        }),
        filled: computed(() => [0, 1, 2, 3].map(slot => !!this.store.playerEntity()?.moveSlots?.[slot]), {
            equal: (a, b) => a.join() === b.join(),
        }),
        realPx: this.realPx,
        // A roomy bar always has the width its cards want.
        room: computed(() => (this.low() ? Math.max(0, this.barRoom() - this.barRest()) : 0)),
    });
    /** Stands the pieces where the player put them (doc 116). With nothing chosen the grid has them. */
    protected readonly arranger = new HudArranger({
        host: this.host, settings: this.ui, allowed: this.layout.hudArrangeable, arranging: this.arrange.on, log: this.layout.logPiece,
    });
    /** How far up the log in the bar's corner reaches, design px: the party panel stops over it, as over a docked one. */
    protected readonly cornerLog = computed(() => this.layout.cornerLogPx() * this.realPx() || null);
    protected readonly barFolded = computed(() => this.layout.hudFolded() || this.store.cutsceneActive());

    /** The group HUD focus mode is on, while it is on. */
    private focusGroup: HudFocusGroup | null = null;
    /** Where focus was before the mode took it, to hand it back. */
    private returnFocus: HTMLElement | null = null;

    constructor() {
        this.registerFocusPad();
        this.registerActionPad();
        this.answerQuickSlotPresses();
        this.answerWheelRestores();
        this.watchForAnnouncements();
        this.forwardLogLines();
        // A floor going down (or a scene taking over) ends the mode.
        effect(() => {
            const live = this.store.dungeonActive() && !this.store.cutsceneActive();
            if (!live) untracked(() => this.leaveFocusMode(false));
        });
        effect(() => {
            if (!this.store.dungeonActive()) untracked(() => this.announcer.clear());
        });
        // Nor does the arrange mode come back with the next floor.
        effect(() => {
            if (!this.arrange.on()) untracked(() => this.arrange.close());
        });
        inject(DestroyRef).onDestroy(() => this.arrange.close());
        // Another surface over the floor: the open quick slots are not there behind it.
        effect(() => this.layout.itemsPanelOpen.set(this.quickItems()?.panelOpen() ?? false));
        effect(() => {
            if (this.store.groundMenuOpen() || this.store.moveWheelOpen()) untracked(() => this.quickItems()?.shutPanel());
        });
        this.measureBarCover();
    }

    /**
     * How much of the view the bottom bar covers, for the camera's framing
     * offset (doc 69 §12 risk 1, `hud-bar-framing.ts`): measured whenever
     * the bar or the frame changes size, 0 while the bar is folded.
     */
    /**
     * Where the bar starts, for the floor's log in the dock's start corner
     * (HUD_BAR_INLINE_START_VAR): it grows up to the bar. With it, how far
     * the bar reaches up (HUD_BAR_BLOCK_SIZE_VAR), which the dock's float
     * lane (the quick mute's speaker) stands over. Written on the canvas box
     * the dock publishes its own reaches on, and removed while the bar is
     * not on screen.
     */
    private publishBarStart(bar: HTMLElement | null): void {
        const box = this.host.closest<HTMLElement>('#game-container');
        if (!box) return;
        const panel = bar?.querySelector<HTMLElement>('.bottom-bar') ?? null;
        const panelRect = panel?.getBoundingClientRect();
        const boxRect = box.getBoundingClientRect();
        const start = panelRect ? hudBarInlineStart(panelRect, boxRect) : null;
        if (start === null) box.style.removeProperty(HUD_BAR_INLINE_START_VAR);
        else box.style.setProperty(HUD_BAR_INLINE_START_VAR, `${start}px`);
        const face = this.bar.given() > 0 ? bar?.querySelector('.toolbar')?.getBoundingClientRect() : undefined;
        if (face && face.width > 0) box.style.setProperty(HUD_BAR_TOOLS_START_VAR, `${Math.floor(face.left - boxRect.left)}px`);
        else box.style.removeProperty(HUD_BAR_TOOLS_START_VAR);
        // The log on the picture stands clear of what rides the bar's top edge
        // too (Skip tutorial).
        const tools = this.pictureLog.placed()
            ? Array.from(this.host.querySelectorAll('.toolbar-row button'), el => el.getBoundingClientRect()).filter(r => r.height > 0)
            : [];
        const edge = panelRect && { bottom: panelRect.bottom, top: Math.min(panelRect.top, ...tools.map(r => r.top)) };
        const reach =
            edge && start !== null ? hudBarBlockSize({ ...edge, height: edge.bottom - edge.top }, boxRect) : null;
        if (reach === null) box.style.removeProperty(HUD_BAR_BLOCK_SIZE_VAR);
        else box.style.setProperty(HUD_BAR_BLOCK_SIZE_VAR, `${reach}px`);
    }

    /**
     * The room left of the bar, for a log the player put in that corner
     * (`PhoneLayoutService.logBesideBar`). The bar as wide as it wants to be,
     * not as it is drawn: the log gives way to it, so nothing the log does
     * may change the answer.
     */
    private publishLogRoom(): void {
        const frame = this.host.querySelector<HTMLElement>('.hud-frame');
        const bar = frame?.querySelector<HTMLElement>('.bottom-bar');
        const moves = bar?.querySelector<HTMLElement>('app-dungeon-move-cards');
        if (!frame || !bar || !moves || !this.store.dungeonActive()) {
            this.layout.setLogRoom(null);
            return;
        }
        if (bar.offsetWidth > 0) this.barRest.set(bar.offsetWidth - moves.offsetWidth);
        const width = this.bar.width();
        const at = { frame: frame.clientWidth + this.arranger.barShift(), bar: width + this.barRest(), realPx: this.realPx(), gap: BALANCE.chatFloat.marginPx };
        this.layout.setLogRoom(width > 0 ? { px: Math.floor(logRoom(at)), emPx: this.logEm() } : null);
    }

    /** The chat panel's `em`, CSS px: its host's font size. */
    private logEm(): number {
        const chat = this.document.querySelector('app-chat-widget');
        return (chat && parseFloat(getComputedStyle(chat).fontSize)) || HUD_EM_DESIGN_PX / this.realPx();
    }

    /**
     * Where the party column would end unclipped (HUD_PARTY_BLOCK_END_VAR),
     * for the floor's log under it: it grows up to there and no further.
     * Removed while the HUD is not on a floor, and on a phone, whose log is
     * not under the column.
     */
    private publishPartyEnd(): void {
        const box = this.host.closest<HTMLElement>('#game-container');
        if (!box) return;
        const panel = this.store.dungeonActive() && !this.layout.phone()
            ? this.host.querySelector<HTMLElement>('.side-panel')
            : null;
        if (panel && this.arranger.arranged()) {
            // Whatever the player stood over the log, which is not the party panel for sure.
            const from = this.host.getBoundingClientRect().top - box.getBoundingClientRect().top;
            box.style.setProperty(HUD_PARTY_BLOCK_END_VAR, `${Math.ceil(from + this.arranger.footOverLog() / this.realPx())}px`);
            return;
        }
        // What the panel first asked for, not what it fell back to: a log
        // that grew into the room small cards gave back would keep it.
        const layout = panel && {
            offsetHeight: panel.offsetHeight,
            clientHeight: panel.clientHeight,
            scrollHeight: Math.max(this.partyWants, panel.scrollHeight),
        };
        const end = panel && layout ? hudPartyBlockEnd(panel.getBoundingClientRect(), layout, box.getBoundingClientRect()) : null;
        if (end === null) box.style.removeProperty(HUD_PARTY_BLOCK_END_VAR);
        else box.style.setProperty(HUD_PARTY_BLOCK_END_VAR, `${end}px`);
    }

    /**
     * The party column's right edge and HP / Belly's left edge and foot
     * (HUD_PARTY_INLINE_END_VAR, HUD_PILL_INLINE_START_VAR,
     * HUD_PILL_BLOCK_END_VAR), for the floor's
     * log on a touch screen on its side, which docks between the two along
     * the top (PhoneLayoutService.chatLogPlacement 'left'). Published on
     * every floor, since only that layout's stylesheet reads them; removed
     * off one.
     */
    private publishTopLane(): void {
        const box = this.host.closest<HTMLElement>('#game-container');
        if (!box) return;
        const live = this.store.dungeonActive();
        const boxRect = box.getBoundingClientRect();
        // The map's own width, in design px, for the requests that stand
        // beside it on a phone on its side; 0 while it is hidden.
        const map = live ? this.host.querySelector<HTMLElement>('.map-slot') : null;
        this.host.style.setProperty('--dhud-map-inline', `${this.arranger.usualMapWidth() || (map?.offsetWidth ?? 0)}px`);
        // Where the map starts, and the requests and the touch button R where
        // they stand as high as the log: its line on a phone on its side
        // stops short of them, and starts past L.
        const side = live && this.layout.sideways();
        const drawn = (selector: string, within: ParentNode = this.host) =>
            Array.from(side ? within.querySelectorAll(selector) : [], el => el.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
        const ends = drawn('.map-slot');
        const log = this.layout.logOnPicture()?.getBoundingClientRect();
        const asHigh = (r: DOMRect) => !!log && log.height > 0 && r.top < log.bottom && r.bottom > log.top;
        const button = (name: string) => drawn(`app-touch-controls .shoulder-${name}`, this.document).filter(asHigh);
        if (ends.length) ends.push(...drawn('.tracker').filter(asHigh), ...button('r'));
        if (ends.length) box.style.setProperty(HUD_SIDE_LOG_END_VAR, `${Math.floor(boxRect.right - Math.min(...ends.map(r => r.left)))}px`);
        else box.style.removeProperty(HUD_SIDE_LOG_END_VAR);
        const party = live ? this.host.querySelector<HTMLElement>('.side-wrap') : null;
        const pill = live ? this.host.querySelector<HTMLElement>('.pill-slot') : null;
        // The player's own party panel may be anywhere: the log over it reads its box.
        const edge = party && !this.arranger.arranged() ? hudInlineEnd(party.getBoundingClientRect(), boxRect) : null;
        const end = edge && Math.max(edge, ...button('l').map(r => Math.ceil(r.right - boxRect.left)));
        const start = pill ? hudBarInlineStart(pill.getBoundingClientRect(), boxRect) : null;
        if (end === null) box.style.removeProperty(HUD_PARTY_INLINE_END_VAR);
        else box.style.setProperty(HUD_PARTY_INLINE_END_VAR, `${end}px`);
        if (start === null) box.style.removeProperty(HUD_PILL_INLINE_START_VAR);
        else box.style.setProperty(HUD_PILL_INLINE_START_VAR, `${start}px`);
        const foot = pill ? hudBlockEnd(pill.getBoundingClientRect(), boxRect) : null;
        if (foot === null) box.style.removeProperty(HUD_PILL_BLOCK_END_VAR);
        else box.style.setProperty(HUD_PILL_BLOCK_END_VAR, `${foot}px`);
    }

    /**
     * On a phone on its side, what the map and the folded requests need over
     * the touch button R (#8414), design px: what stands round and under the
     * map's drawing, where the folded requests would end, and how far up they
     * can go before the map. The stylesheet holds them against the button.
     */
    private publishSideRoom(): void {
        const style = this.host.style;
        const find = (selector: string) => this.host.querySelector<HTMLElement>(selector);
        const slot = this.layout.sideways() ? find('.requests-slot') : null;
        const title = slot?.querySelector<HTMLElement>('.title')?.offsetHeight ?? 0;
        const map = slot ? find('app-dungeon-minimap') : null;
        const canvas = map?.querySelector('canvas')?.offsetHeight ?? 0;
        const room = slot && sideRoom({
            round: map && canvas > 0 ? map.offsetHeight - canvas : 0,
            mapFoot: map ? map.offsetTop + map.offsetHeight : 0,
            requests: title,
            // Where its row puts it, without the lift it has now.
            requestsTop: slot.offsetTop - (parseFloat(getComputedStyle(slot).top) || 0),
        });
        for (const [name, px] of [
            ['--dhud-map-under', room?.under],
            ['--dhud-requests-foot', room?.foot],
            ['--dhud-requests-slack', room?.slack],
        ] as const) {
            if (px === undefined) style.removeProperty(name);
            else style.setProperty(name, `${px}px`);
        }
        // Up beside the floor counter or the log's line, the opened list is no
        // wider than they leave: the line has a least width of its own.
        const frame = find('.hud-frame')?.getBoundingClientRect();
        const pill = find('app-dungeon-floor-pill .pill')?.getBoundingClientRect();
        const line = this.layout.logOnPicture();
        const log = line?.getBoundingClientRect();
        const top = slot?.getBoundingClientRect().top ?? Infinity;
        const beside = [
            ...(pill && pill.width > 0 && top < pill.bottom ? [pill.right] : []),
            ...(line && log && log.width > 0 && top < log.bottom ? [log.left + (parseFloat(getComputedStyle(line).minWidth) || 0)] : []),
        ];
        if (frame && beside.length) style.setProperty('--dhud-requests-most', `${Math.floor((frame.right - Math.max(...beside)) * this.realPx()) - 8}px`);
        else style.removeProperty('--dhud-requests-most');
    }

    /**
     * Fit the party panel to its room (`party-fit.ts`): one step further
     * whenever its list is short of it, from the first step again when the
     * team, the fold or the room changes. A step taken renders, and the
     * render measures again, so it settles before anything is painted.
     */
    private fitParty(): void {
        const region = this.host.querySelector<HTMLElement>('.party-region');
        const panel = region?.querySelector<HTMLElement>('.side-panel');
        const list = panel?.querySelector<HTMLElement>('.team-scroll');
        if (!region || !panel || !list) {
            this.partyFittedTo = '';
            this.partyWants = 0;
            return;
        }
        // Cards still drawn at the old step say nothing of the first one, and
        // the player's own layout gives the panel the height it asks for.
        if (this.partyRedraws && this.arranger.arranged()) return;
        const team = this.teamSize();
        const first = firstPartyFit(team);
        const room = [team, this.sideCompact(), this.layout.phone(), region.clientHeight, region.clientWidth].join();
        if (room !== this.partyFittedTo && this.mayRefitParty()) {
            this.partyFittedTo = room;
            if (this.partyStep() !== first) {
                this.partyStep.set(first);
                this.partyRedraws = true;
                return;
            }
        }
        const step = this.partyStep();
        if (step === first) this.partyWants = panel.scrollHeight + list.scrollHeight - list.clientHeight;
        const cards = list.querySelectorAll<HTMLElement>('.cards > *');
        const card = cards[0]?.offsetHeight ?? 0;
        const row = cards.length > 1 ? cards[1].offsetTop - cards[0].offsetTop : card;
        this.partyStep.set(
            nextPartyFit(step, {
                view: list.clientHeight,
                content: list.scrollHeight,
                row,
                gap: Math.max(0, row - card),
                cards: cards.length,
            }),
        );
    }

    /** The fit began again, and its first step is not drawn yet. */
    private partyRedraws = false;

    /** Fits begun since the last frame drawn. */
    private partyRefits = 0;

    /**
     * Whether the fit may start over: a few times a frame. While a screen
     * turns, the frame is for a moment shorter than what is in it, and the
     * column's room is then its own content's: each step changed the room,
     * which began the fit again, before a frame could be drawn.
     */
    private mayRefitParty(): boolean {
        if (this.partyRefits === 0) {
            const view = this.document.defaultView;
            view?.requestAnimationFrame?.(() => {
                this.partyRefits = 0;
            });
        }
        return ++this.partyRefits <= 4;
    }

    /**
     * How much of the picture the log on it covers, from the foot up to its
     * top, for the camera (`hudLogCover`). After the bar's own reach is
     * published: the log stands on the bar.
     */
    private publishLogCover(): void {
        // On its side it rests under HP and Belly, over the leader's head.
        const log = this.layout.sideways() ? undefined : this.layout.logOnPicture()?.getBoundingClientRect();
        const cover = log && log.height > 0 ? hudBarCover(log.top, this.host.getBoundingClientRect(), 1) : 0;
        if (Math.abs(cover - this.store.hudLogCover()) > 0.002) this.store.setHudLogCover(cover);
    }

    /**
     * How much of the picture is over the log's lines on a phone on its side,
     * from the top. The camera takes it off the bar's cover, so the leader
     * stands in the middle of what the two leave, not under the lines.
     */
    private sideLogCover(): number {
        const log = this.layout.sideways() ? this.layout.logOnPicture()?.getBoundingClientRect() : undefined;
        const box = this.host.getBoundingClientRect();
        return log && log.height > 0 && box.height > 0 ? Math.min(1, Math.max(0, (log.bottom - box.top) / box.height)) : 0;
    }

    /** On a phone, where the party column starts and stops (`partyColumnSpan`), design px from the frame's top. */
    private publishPartySpan(): void {
        const frame = this.layout.phone() || this.layout.barShape() ? this.host.querySelector<HTMLElement>('.hud-frame') : null;
        const column = frame?.querySelector<HTMLElement>('.side-wrap');
        const style = this.host.style;
        if (!frame || !column || frame.offsetWidth === 0) {
            style.removeProperty('--dhud-party-top');
            style.removeProperty('--dhud-party-bottom');
            style.removeProperty('--dhud-log-strip');
            return;
        }
        const boxes = (selector: string) =>
            Array.from(frame.querySelectorAll<HTMLElement>(selector), el => el.getBoundingClientRect());
        const edges = frame.getBoundingClientRect();
        const scale = edges.width / frame.offsetWidth;
        // The log's two lines on the picture: the column and the requests stop
        // over them. Open, the log is drawn over whatever is there.
        const strip = this.pictureLog.open() || this.layout.sideways() ? undefined : this.layout.logOnPicture()?.getBoundingClientRect();
        style.setProperty('--dhud-log-strip', strip && strip.height > 0 ? `${Math.ceil(strip.height / scale) + 8}px` : '0px');
        const { top, bottom } = partyColumnSpan(
            column.getBoundingClientRect(),
            edges,
            boxes('.pill-slot > *'),
            [...(this.barFolded() ? [] : boxes('.bottom-bar, .toolbar-row button')), ...(strip ? [strip] : [])],
        );
        const gap = 6;
        style.setProperty('--dhud-party-top', top > 0 ? `${Math.ceil(top / scale) + gap}px` : '0px');
        style.setProperty('--dhud-party-bottom', `${Math.floor(bottom / scale) - gap}px`);
    }

    /** What the HP bar and the floor pill leave free, for a mini boss's arena (`arenaZoom`). */
    private publishTop(shown: boolean): void {
        const box = (selector: string) => this.host.querySelector(selector)?.getBoundingClientRect();
        const vitals = shown ? box('app-dungeon-vitals') : undefined;
        const pill = box('app-dungeon-floor-pill');
        const frame = this.host.getBoundingClientRect();
        const arranged = this.arranger.arranged();
        // The player's pieces cover the top only where they stand there.
        const foot = arranged ? frame.top + this.arranger.topFoot() / this.realPx() : (vitals?.bottom ?? 0);
        const top = vitals ? hudTopCover(foot, frame) : 0;
        const lane = vitals && pill && !arranged ? hudTopLane(frame, vitals, pill, box('.side-panel') ?? { right: frame.left }) : 0;
        if (Math.abs(top - this.store.hudTopCover()) > 0.002 || Math.abs(lane - this.store.hudTopLane()) > 0.002) {
            this.store.setHudTop(top, lane);
        }
    }

    /** The room round the screen's middle for the top row, design px from the frame's left. */
    private fitTopRow(): void {
        const frame = this.layout.barShape() ? this.host.querySelector<HTMLElement>('.hud-frame') : null;
        const pill = frame?.querySelector<HTMLElement>('app-dungeon-floor-pill');
        const meters = Array.from(frame?.querySelectorAll<HTMLElement>('app-dungeon-vitals .meter') ?? [], el => el.offsetWidth);
        const party = frame?.querySelector<HTMLElement>('.side-wrap');
        if (!frame || !pill || !party || meters.length < 2) {
            this.topRow.set(null);
            return;
        }
        const map = frame.querySelector<HTMLElement>('.map-slot')?.offsetWidth ?? 0;
        const chrome = this.layout.phone() ? { gap: 10, pads: 22 } : { gap: 16, pads: 34 };
        this.topRow.set(
            hudTopRow({
                width: frame.offsetWidth,
                partyRight: party.offsetWidth,
                mapLeft: frame.offsetWidth - map,
                pill: pill.offsetWidth,
                row: meters[0] + meters[1] + chrome.gap + chrome.pads,
                stack: Math.max(...meters) + chrome.pads,
            }),
        );
    }

    private measureBarCover(): void {
        const destroyRef = inject(DestroyRef);
        const injector = inject(Injector);
        const publish = () => {
            this.layout.setHudBox({ width: this.host.clientWidth, height: this.host.clientHeight }, this.host.getBoundingClientRect().width);
            const real = this.host.clientWidth / (this.host.getBoundingClientRect().width || this.host.clientWidth || 1);
            this.realPx.set(real || 1);
            this.finger.set(this.document.defaultView?.matchMedia?.('(pointer: coarse)').matches ?? false);
            // The usual layout is measured first, and the player's goes over it.
            this.arranger.strip();
            this.fitTopRow();
            const bar = this.host.querySelector<HTMLElement>('.bar-slot');
            const barCover = () =>
                !bar || this.barFolded() || !this.store.dungeonActive()
                    ? 0
                    : hudBarCover(bar.getBoundingClientRect().top, this.host.getBoundingClientRect());
            let cover = barCover();
            // First: the log on the picture stands on the bar, and the party
            // column and the camera are kept clear of where it stands then.
            this.publishBarStart(cover > 0 ? bar : null);
            this.publishPartySpan();
            const arranged = this.arranger.draw({
                partyWants: this.partyWants,
                partyFolded: this.sideCompact(),
                smallMap: this.minimapSize() === 'small',
                scene: this.store.cutsceneActive(),
                moves: this.bar.size(),
            });
            this.layout.hudArranged.set(arranged);
            this.layout.logStand.set(this.arranger.logStand);
            this.layout.hudMiddle.set(this.arranger.middle);
            if (arranged) {
                cover = barCover();
                this.publishBarStart(cover > 0 ? bar : null);
            }
            this.fitParty();
            this.publishPartyEnd();
            this.publishSideRoom();
            this.publishTopLane();
            // CSS px to a design px, which the HUD size setting is part of.
            const scale = this.host.getBoundingClientRect().width / (this.host.clientWidth || 1);
            if (this.layout.sideways()) this.slimShort.set(slimRowShort(slimBarControlPx(scale)));
            if (bar) this.barRoom.set(bar.clientWidth);
            // The moves drawn, and the items button over Bag; Menu beside them where START is not on the screen.
            const count = (selector: string) => (this.layout.sideways() && bar?.querySelectorAll(selector).length) || 0;
            this.slimMost.set(slimMost(bar?.clientWidth ?? 0, count('app-dungeon-move-cards .card'), count('.sys.bag, .sys.menu'), real || 1));
            this.publishLogRoom();
            const was = this.store.hudBarCover();
            const camera = Math.max(0, cover - this.sideLogCover());
            if (Math.abs(camera - was) > 0.002 || (camera === 0 && was !== 0)) {
                this.store.setHudBarCover(camera);
            }
            this.publishTop(cover > 0);
            this.publishLogCover();
        };
        afterNextRender(() => {
            if (typeof ResizeObserver === 'undefined') return;
            // Found while the HUD is in the page: by the time it is destroyed
            // its host has left the box, and the edges stayed on it.
            const box = this.host.closest<HTMLElement>('#game-container');
            let observed: Element | null = null;
            const observer = new ResizeObserver(publish);
            observer.observe(this.host);
            // After render, not a plain effect: the bar is created by the
            // render that follows dungeonActive turning on, so an effect
            // queried for it a beat early, found none and observed nothing,
            // and the cover (and the bar start) stayed 0 on every floor.
            // The party panel's own box stops growing once the column is
            // capped, so its sections are observed too: a teammate joining
            // or a status chip wrapping grows THEM, and so the column's foot.
            let partyParts: Element[] = [];
            const track = afterRenderEffect(() => {
                this.store.dungeonActive();
                this.barFolded();
                this.teamSize();
                this.partyStep();
                this.sideCompact();
                this.layout.phone();
                this.layout.barShape();
                this.topRow();
                this.rowFit();
                this.rowHigh();
                this.slotsInPanel();
                this.bar.width();
                this.minimapSize();
                this.store.cutsceneActive();
                // With something chosen already, opening the mode changes nothing else here.
                this.arrange.on();
                const chosen = this.arranger.active() && HUD_PIECES.map(id => this.ui.hudPiece(id));
                // The log is a piece too, wherever it is drawn.
                this.layout.logPiece();
                this.ui.chatLayout();
                const log = this.layout.logOnPicture();
                untracked(() => {
                    const bar = this.host.querySelector('.bar-slot');
                    if (bar && bar !== observed) {
                        if (observed) observer.unobserve(observed);
                        observer.observe(bar);
                        observed = bar;
                    }
                    const side = this.host.querySelector('.side-panel');
                    const pill = this.host.querySelector('.pill-slot');
                    const map = this.host.querySelector('.map-slot');
                    // What the map gives its height for on a phone on its side (publishSideRoom).
                    const requests = this.layout.sideways() ? this.host.querySelector('.tracker') : null;
                    // Its room, its head and list, and what is in the list.
                    const region = this.host.querySelector('.party-region');
                    const inside = side?.querySelectorAll('.side-head > *, .team-scroll > *') ?? [];
                    const parts = [
                        ...(region ? [region] : []),
                        ...(side ? [side, ...Array.from(side.children), ...Array.from(inside)] : []),
                        ...(pill ? [pill] : []),
                        ...(map ? [map] : []),
                        ...(requests ? [requests] : []),
                        // The slot is the bar's room, whatever the bar draws.
                        ...Array.from(this.host.querySelectorAll('.bottom-bar, app-dungeon-quick-items')),
                        ...(log ? [log] : []),
                        ...(chosen ? this.arranger.watched() : []),
                    ];
                    if (parts.length !== partyParts.length || parts.some((part, i) => part !== partyParts[i])) {
                        for (const part of partyParts) observer.unobserve(part);
                        for (const part of parts) observer.observe(part);
                        partyParts = parts;
                    }
                    this.partyRedraws = false;
                    publish();
                });
            }, { injector });
            destroyRef.onDestroy(() => {
                observer.disconnect();
                track.destroy();
                this.store.setHudBarCover(0);
                this.store.setHudLogCover(0);
                this.store.setHudTop(0, 0);
                this.layout.hudArranged.set(false);
                this.layout.logStand.set(null);
                this.layout.hudMiddle.set(null);
                for (const edge of [
                    HUD_BAR_INLINE_START_VAR,
                    HUD_BAR_BLOCK_SIZE_VAR,
                    HUD_BAR_TOOLS_START_VAR,
                    HUD_PARTY_BLOCK_END_VAR,
                    HUD_PARTY_INLINE_END_VAR,
                    HUD_PILL_INLINE_START_VAR,
                    HUD_PILL_BLOCK_END_VAR,
                    HUD_SIDE_LOG_END_VAR,
                ]) {
                    box?.style.removeProperty(edge);
                }
            });
        });
    }

    /**
     * The HUD's direct keys (doc 69 §6.2, the `dhud.*` group, all
     * rebindable): 1-4 cast a move card, Shift+1-8 use a quick slot, M
     * cycles the minimap, P, L and J fold the team cards, the log and the
     * requests, F6 enters (and walks) HUD focus mode, and Escape leaves it.
     */
    protected onKeydown(event: KeyboardEvent): void {
        if (this.store.hudFocusActive() && event.key === 'Escape') {
            // Ours alone: the ground menu would otherwise open on the same
            // press (its document listener runs after this one).
            event.preventDefault();
            event.stopImmediatePropagation();
            this.leaveFocusMode(true);
            return;
        }
        if (!hudKeysLive(event, this.inputState())) return;
        const action = this.bindings.actionFor(event, DUNGEON_ACTIONS);
        if (action && this.runAction(action)) event.preventDefault();
    }

    /** What the keys' and the buttons' one guard reads (`hudInputLive`). */
    private inputState(): HudInputState {
        return {
            dungeonActive: this.store.dungeonActive(),
            dialogOpen: this.dialogs.hasOpenDialogs(),
            groundMenuOpen: this.store.groundMenuOpen(),
            moveWheelOpen: this.store.moveWheelOpen(),
            cutscene: this.store.cutsceneActive(),
        };
    }

    /**
     * The pad's half of the direct keys (#6105): every `dhud.*` action in
     * `HUD_PAD_ACTIONS` registered on its bound buttons, re-registered when
     * the player remaps, minus the floor's own buttons (`hudPadButtons`). A
     * down press runs the action under the keys' own guard. No auto-repeat:
     * a held button is one cast or one item, as a held key is
     * (`event.repeat`).
     */
    private registerActionPad(): void {
        for (const action of HUD_PAD_ACTIONS) {
            effect(() => {
                const buttons = hudPadButtons(this.bindings.buttonsFor(action));
                untracked(() =>
                    this.gamepad.registerAction(hudPadActionName(action), { gamepad: { buttons }, repeat: false }),
                );
            });
        }
        inject(DestroyRef).onDestroy(() => {
            for (const action of HUD_PAD_ACTIONS) this.gamepad.unregisterAction(hudPadActionName(action));
        });
    }

    /** One pad press of a bound HUD action. Public for specs; false when nothing answered. */
    onActionPad(name: string): boolean {
        const action = hudActionForPadName(name);
        if (!action || !hudInputLive(this.inputState())) return false;
        return this.runAction(action);
    }

    /** Run one HUD action; false when it is not one this build answers. */
    runAction(action: InputAction): boolean {
        const phone = this.layout.phone();
        const move = DUNGEON_MOVE_ACTIONS.indexOf(action);
        if (move >= 0) {
            this.moveCards()?.cast(move);
            return true;
        }
        const item = DUNGEON_ITEM_ACTIONS.indexOf(action);
        if (item >= 0) {
            // The cell's own press, whatever it holds: a filled slot, one
            // with none left, or an empty one (#6105).
            this.quickItems()?.press(item);
            return true;
        }
        switch (action) {
            case INPUT_ACTIONS.DUNGEON_MINIMAP:
                this.ui.cycleMinimapSize(phone);
                return true;
            case INPUT_ACTIONS.DUNGEON_FOLD_PARTY:
                this.ui.toggleDungeonHudFold('partyCards', phone, this.layout.snug());
                return true;
            case INPUT_ACTIONS.DUNGEON_FOLD_LOG:
                if (this.pictureLog.offered()) this.pictureLog.toggle();
                else this.ui.toggleDungeonHudFold('log', phone, this.layout.logSnug());
                return true;
            case INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS:
                this.ui.toggleDungeonHudFold('requests', phone, this.layout.requestsSnug());
                return true;
            case INPUT_ACTIONS.DUNGEON_HUD_FOCUS:
                this.stepFocusMode();
                return true;
            case INPUT_ACTIONS.DUNGEON_MAP_WALK:
                this.toggleMapFocus();
                return true;
            default:
                return false;
        }
    }

    // ─── HUD focus mode (doc 69 §6.2, ticket H7) ───

    /** The group focus mode is on (null outside it). For specs. */
    activeFocusGroup(): HudFocusGroup | null {
        return this.focusGroup;
    }

    /**
     * F6 / pad R3: enter the mode on the first group that can take focus,
     * or move to the next one; past the last, hand the game back.
     */
    stepFocusMode(): void {
        if (!this.store.dungeonActive() || this.store.cutsceneActive()) return;
        if (this.dialogs.hasOpenDialogs() || this.store.groundMenuOpen() || this.store.moveWheelOpen()) return;
        const entering = !this.store.hudFocusActive();
        const from = entering ? null : this.focusGroup;
        const next = nextHudFocusGroup(from, group => this.focusTarget(group) !== null);
        if (next === null) {
            this.leaveFocusMode(true);
            return;
        }
        if (entering) {
            const active = this.document.activeElement;
            this.returnFocus = active instanceof HTMLElement && active !== this.document.body ? active : null;
            this.store.setHudFocusActive(true);
        }
        this.focusGroup = next;
        this.focusTarget(next)?.focus();
    }

    /**
     * Shift+M / pad L3 (`dhud.map-walk`): HUD focus mode straight on the
     * minimap's cursor, or, from there, back to the game. Nothing while the
     * map cannot take focus (hidden, folded, the leader blinded).
     */
    toggleMapFocus(): void {
        if (!this.store.dungeonActive() || this.store.cutsceneActive()) return;
        if (this.dialogs.hasOpenDialogs() || this.store.groundMenuOpen() || this.store.moveWheelOpen()) return;
        if (this.store.hudFocusActive() && this.focusGroup === 'map') {
            this.leaveFocusMode(true);
            return;
        }
        const target = this.focusTarget('map');
        if (!target) return;
        if (!this.store.hudFocusActive()) {
            const active = this.document.activeElement;
            this.returnFocus = active instanceof HTMLElement && active !== this.document.body ? active : null;
            this.store.setHudFocusActive(true);
        }
        this.focusGroup = 'map';
        target.focus();
        // The walk key is the opt-in itself (doc 86 §2.3): it lands with the
        // cursor up, where F6, R3 and Tab land on the map without it.
        this.minimap()?.optIn();
    }

    /**
     * A spot picked on the minimap (a click or tap, or its cursor and Enter,
     * Space or Ⓐ): the scene walks the leader there, and the game has the
     * keys and the pad again, so any press can stop the walk.
     */
    protected onMapWalk(tile: { x: number; y: number }): void {
        this.store.requestMapWalk(tile);
        this.leaveFocusMode(true);
    }

    /** Leave the mode; `restore` hands focus back to where it was. */
    leaveFocusMode(restore: boolean): void {
        if (!this.store.hudFocusActive()) return;
        this.store.setHudFocusActive(false);
        this.focusGroup = null;
        const active = this.document.activeElement;
        const back = this.returnFocus;
        this.returnFocus = null;
        if (!restore) return;
        if (back?.isConnected) back.focus();
        else if (active instanceof HTMLElement && this.inAnyGroup(active)) active.blur();
    }

    /**
     * An action fired from the HUD (a move, a quick slot, Bag or Menu): its
     * own surface (the menu, a confirm, the turn) takes over, so the mode
     * ends without pulling focus back.
     */
    protected leaveFocusAfterAction(): void {
        this.leaveFocusMode(false);
    }

    /**
     * A filled quick slot was pressed (a click, Enter / Space / A on it, Shift+1-8):
     * the ground menu opens its stack's action list. From HUD focus mode the
     * slot held focus, so backing out of that list hands it back to the slot,
     * with the mode on again as it was (WCAG 2.4.3). A slot pressed with the
     * pointer or its key from the floor never held focus, and backing out
     * leaves focus with the game, where the walker's keys are.
     */
    protected onQuickSlot(slot: number, bagIndex: number): void {
        const returnFocus = this.store.hudFocusActive() ? this.slotReturn(slot) : undefined;
        this.leaveFocusAfterAction();
        this.groundMenu()?.activateQuickSlot(bagIndex, { returnFocus });
    }

    /**
     * A stack on one of the strip's later pages, the rest of the bag (owner
     * playtest 2026-12-10), was pressed by click, tap, or Enter / Space / A
     * on it: the same as a filled quick slot. Backing out hands focus back to
     * that cell of the page on show (or the nearest one there, if the stack
     * ran out) when it held it in HUD focus mode.
     */
    protected onStripStack(cell: number, bagIndex: number): void {
        const returnFocus = this.store.hudFocusActive()
            ? this.focusReturnTo('items', () => this.quickItems()?.cellNear(cell) ?? null)
            : undefined;
        this.leaveFocusAfterAction();
        this.groundMenu()?.activateQuickSlot(bagIndex, { returnFocus });
    }

    /**
     * An EMPTY quick slot was pressed (#6105), the same ways: the ground
     * menu opens the bag to choose that slot's item. Choosing one, or
     * backing out, hands focus back to the slot when it held it, as above.
     */
    protected onChooseQuickSlot(slot: number): void {
        const returnFocus = this.store.hudFocusActive() ? this.slotReturn(slot) : undefined;
        this.leaveFocusAfterAction();
        this.groundMenu()?.chooseForQuickSlot(slot, { returnFocus });
    }

    /**
     * A move card out of PP was pressed (#6373 part 2, option A): a click, a
     * tap, Enter / Space / A on it, or its slot key. The ground menu opens
     * "Restore ‹move›'s PP" with nothing under it. From HUD focus mode the
     * card held focus, so Back hands it back to that card with the mode on
     * again, as a quick slot does; and when no page opens (no PP item in the
     * bag, which the menu says), the mode stays on that card at once. Pressed
     * with the pointer or its key from the floor, nothing is handed back.
     */
    protected onMoveRestore({ index, moveName }: MoveRestorePress): void {
        const slot = String(index + 1);
        const returnFocus = this.store.hudFocusActive()
            ? this.focusReturn('moves', button => button.dataset['slot'] === slot)
            : undefined;
        this.leaveFocusAfterAction();
        const opened = this.groundMenu()?.offerMoveRestore(moveName, { returnFocus }) ?? false;
        if (!opened) returnFocus?.();
    }

    /**
     * A click in the move cards (a pointer, or Enter / Space / A on a
     * focused card) is a cast, which ends the mode. A dry card's click
     * (`data-restore`) was answered by `onMoveRestore`, which already left
     * the mode or kept it on that card, so it is left alone here. The bar's
     * handle keeps the mode: a press grabs it for the arrows and the d-pad.
     */
    protected onMovesClick(event: MouseEvent): void {
        const target = event.target;
        if (target instanceof Element && target.closest('[data-restore], .bar-handle')) return;
        this.leaveFocusAfterAction();
    }

    /**
     * A move out of PP picked on the move wheel (#6373 part 2), a canvas
     * sibling that cannot reach the ground menu: it leaves the move in
     * `MoveRestoreRequestService` and holds input until its trigger or Q is
     * released. The page opens once the wheel's flag drops; a wheel closed
     * with no request opens nothing, and a request outlived by its floor is
     * dropped. The wheel never held focus, so nothing is handed back.
     */
    private answerWheelRestores(): void {
        const requests = inject(MoveRestoreRequestService);
        effect(() => {
            if (requests.requested() === null || this.store.moveWheelOpen()) return;
            untracked(() => {
                const moveName = requests.take();
                if (moveName === null || !this.store.dungeonActive()) return;
                this.groundMenu()?.offerMoveRestore(moveName);
            });
        });
    }

    /**
     * A quick slot pressed from outside the bar (#6105): the item wheel, a
     * canvas sibling with no way into this HUD but `QuickSlotsService`. It
     * is the bar's own press, so the wheel's pick does exactly what pressing
     * the slot does: the ground menu opens the stack's actions (or uses it
     * at once) or the bag to choose one, and "none left" is said.
     */
    private answerQuickSlotPresses(): void {
        inject(QuickSlotsService)
            .presses.pipe(takeUntilDestroyed(inject(DestroyRef)))
            .subscribe(slot => this.quickItems()?.press(slot));
    }

    /**
     * Focus back on quick slot `slot` (0-based), in focus mode, as it was.
     * Its key presses it whichever page of the strip is on show, so when
     * that page does not draw the slot, focus goes back to the strip cell
     * that held it.
     */
    private slotReturn(slot: number): () => void {
        const active = this.host.ownerDocument.activeElement;
        const held = active instanceof HTMLElement && active.closest('[data-hud-group="items"]') ? active : null;
        return this.focusReturnTo('items', () => this.quickItems()?.quickSlotButton(slot) ?? (held?.isConnected ? held : null));
    }

    /**
     * A row of the party panel was pressed (owner 2026-12-06): the leader's,
     * an ally's card or an online teammate's. The ground menu opens that
     * member's page, and as with a quick slot, backing out of it hands
     * focus back to the row when the row held it in HUD focus mode.
     */
    protected onMemberRow(memberId: string): void {
        const returnFocus = this.store.hudFocusActive()
            ? this.focusReturn('party', button => button.matches('.member-hit') && button.dataset['memberId'] === memberId)
            : undefined;
        this.leaveFocusAfterAction();
        this.groundMenu()?.openMemberFromHud(memberId, { returnFocus });
    }

    /**
     * Focus back on the button of `group` that `match` picks, with focus
     * mode on again as it was, when the floor is still up and the button is
     * still shown. Looked up when it runs: the row may have been redrawn.
     */
    private focusReturn(group: HudFocusGroup, match: (button: HTMLElement) => boolean): () => void {
        return this.focusReturnTo(group, () =>
            Array.from(this.host.querySelectorAll<HTMLElement>(`[data-hud-group="${group}"] button`)).find(match) ?? null,
        );
    }

    /** `focusReturn` with the button picked by `pick` when it runs. */
    private focusReturnTo(group: HudFocusGroup, pick: () => HTMLElement | null): () => void {
        const before = this.returnFocus;
        return () => {
            if (!this.store.dungeonActive() || this.store.cutsceneActive() || this.dialogs.hasOpenDialogs()) return;
            const target = pick();
            if (!target || target.closest('.folded')) return;
            this.returnFocus = before;
            this.store.setHudFocusActive(true);
            this.focusGroup = group;
            target.focus();
        };
    }

    protected onToolbar(): void {
        // Face in place turns with the arrows, which the mode would keep;
        // Skip's warning takes over, and its close hands focus back to
        // where it was before the mode (never to Skip, or Space would
        // press it again instead of attacking).
        this.leaveFocusMode(true);
    }

    /**
     * Focus leaving every HUD group (a click on the game, a dialog) ends the
     * mode. Keyboard focus ARRIVING in a group with the mode off starts it
     * (owner 2026-12-09: "I can't tab through the HUD UI"): a Tab or
     * Shift+Tab from the game onto a move card, a quick slot or the map is
     * the F6 press without the F6, so the walker lets go of the arrows,
     * which the roving toolbar there answers instead. Leaving is the same
     * as ever: Escape, a click on the game, or Tab out of every group.
     */
    protected onFocusIn(event: FocusEvent): void {
        const target = event.target;
        if (!this.store.hudFocusActive()) {
            if (target instanceof HTMLElement) this.enterOnKeyboardFocus(target);
            return;
        }
        if (target instanceof HTMLElement && this.inAnyGroup(target)) {
            this.focusGroup = this.groupOf(target) ?? this.focusGroup;
            return;
        }
        this.leaveFocusMode(false);
    }

    /**
     * The mode, from a Tab rather than F6: only for keyboard focus (a
     * pointer press on a HUD button takes none, and the walker keeps its
     * keys), only where F6 itself would enter, and never for the log: the
     * chat panel holds the game's keys itself while it has focus
     * (`ChatService.inputCaptured`), and a click on its field is keyboard
     * focus too, by the browser's rule for a text field.
     */
    private enterOnKeyboardFocus(target: HTMLElement): void {
        const group = this.groupOf(target);
        if (group === null || group === 'log' || !this.focusIsKeyboard(target)) return;
        if (!this.store.dungeonActive() || this.store.cutsceneActive()) return;
        if (this.dialogs.hasOpenDialogs() || this.store.groundMenuOpen() || this.store.moveWheelOpen()) return;
        this.returnFocus = null;
        this.store.setHudFocusActive(true);
        this.focusGroup = group;
    }

    /** Whether `el` took focus from the keyboard. A seam for specs (jsdom has no focus modality). */
    protected focusIsKeyboard(el: HTMLElement): boolean {
        return focusFromKeyboard(el);
    }

    /**
     * Focus going nowhere in the mode: Tab past the page's last control, or
     * the focused control removed under it. Once the dispatch is over, a
     * page that still has the window's focus with nothing focused hands the
     * game its keys back. The window losing focus (another app, the
     * browser's own toolbar) ends the mode by itself: a player who comes
     * back walks (owner 2026-12-26, soft locked by the camp's own mode).
     */
    protected onFocusOut(event: FocusEvent): void {
        if (!this.store.hudFocusActive() || event.relatedTarget !== null) return;
        setTimeout(() => {
            if (!this.store.hudFocusActive() || !this.document.hasFocus()) return;
            const active = this.document.activeElement;
            if (active === null || active === this.document.body) this.leaveFocusMode(false);
        });
    }

    /**
     * A press on the game in the mode ends it. Phaser cancels the canvas's
     * mousedown, so the browser moves focus nowhere and `onFocusIn` never
     * hears it: without this, a player who Tabbed onto a move card and
     * clicked the floor could not walk until Escape. A press on the HUD
     * itself (a group) or in an overlay pane is not on the game.
     */
    protected onPointerDown(event: PointerEvent): void {
        if (!this.store.hudFocusActive()) return;
        const target = event.composedPath()[0] ?? event.target;
        const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
        if (!element) return;
        if (element.closest('[data-hud-group], .cdk-overlay-container')) return;
        this.leaveFocusMode(true);
    }

    private focusTarget(group: HudFocusGroup): HTMLElement | null {
        // Skip tutorial, while it is offered, is where F6 lands first: its
        // glyph draws F6 (and R3) as the way to it.
        if (group === 'toolbar') {
            const skip = this.host.querySelector<HTMLElement>('[data-hud-group="toolbar"] [data-hud-tool="skip"]:not([disabled])');
            if (skip && !skip.closest('.folded')) return skip;
        }
        // The log is the chat widget's, outside this overlay
        return hudFocusTarget(group === 'log' ? this.document : this.host, group);
    }

    private groupOf(el: HTMLElement): HudFocusGroup | null {
        const box = el.closest<HTMLElement>('[data-hud-group]');
        const id = box?.dataset['hudGroup'];
        return (HUD_FOCUS_GROUPS as readonly string[]).includes(id ?? '') ? (id as HudFocusGroup) : null;
    }

    private inAnyGroup(el: HTMLElement): boolean {
        return this.groupOf(el) !== null;
    }

    /**
     * The pad's half of the mode: R3 (or whatever `dhud.hud-focus` is bound
     * to, minus the floor's own buttons) steps it like F6; inside it the d-pad walks the focused group as
     * arrow keys, A presses the focused control and B leaves. R3, L3 and A
     * do not repeat: held, they would flip the mode or a fold on and off.
     */
    private registerFocusPad(): void {
        effect(() => {
            const buttons = hudPadButtons(this.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_HUD_FOCUS));
            untracked(() => this.gamepad.registerAction(HUD_FOCUS_PAD.TOGGLE, { gamepad: { buttons }, repeat: false }));
        });
        effect(() => {
            const buttons = hudPadButtons(this.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_MAP_WALK));
            untracked(() => this.gamepad.registerAction(HUD_FOCUS_PAD.MAP, { gamepad: { buttons }, repeat: false }));
        });
        const fixed: [string, number][] = [
            [HUD_FOCUS_PAD.UP, LibGamepadButton.DPAD_UP],
            [HUD_FOCUS_PAD.DOWN, LibGamepadButton.DPAD_DOWN],
            [HUD_FOCUS_PAD.LEFT, LibGamepadButton.DPAD_LEFT],
            [HUD_FOCUS_PAD.RIGHT, LibGamepadButton.DPAD_RIGHT],
            [HUD_FOCUS_PAD.BACK, LibGamepadButton.B],
        ];
        this.gamepad.registerAction(HUD_FOCUS_PAD.CONFIRM, { gamepad: { buttons: [LibGamepadButton.A] }, repeat: false });
        for (const [action, button] of fixed) this.gamepad.registerAction(action, { gamepad: { buttons: [button] } });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(inject(DestroyRef)))
            .subscribe(event => {
                if (event.type !== 'down') return;
                if (this.onActionPad(event.action)) return;
                this.onFocusPad(event.action);
            });
    }

    /** One pad action of the mode. Public for specs. */
    onFocusPad(action: string): void {
        if (action === HUD_FOCUS_PAD.TOGGLE) {
            this.stepFocusMode();
            return;
        }
        if (action === HUD_FOCUS_PAD.MAP) {
            this.toggleMapFocus();
            return;
        }
        // B out of the open panel of quick slots first, whoever opened it.
        if (action === HUD_FOCUS_PAD.BACK && !this.dialogs.hasOpenDialogs() && this.quickItems()?.shutPanel()) return;
        if (!this.store.hudFocusActive() || this.dialogs.hasOpenDialogs()) return;
        const active = this.document.activeElement as HTMLElement | null;
        const arrow = PAD_ARROWS[action];
        if (arrow) {
            if (!active) return;
            const forward = arrow === 'ArrowDown' || arrow === 'ArrowRight';
            // An ungrabbed move or resize handle (the chat's, #6128): A
            // grabs it, so the d-pad walks on rather than nudging it.
            if (padStepsPast(active)) {
                stepInHudGroup(active, forward ? 1 : -1)?.focus();
                return;
            }
            const event = new KeyboardEvent('keydown', { key: arrow, bubbles: true, cancelable: true });
            active.dispatchEvent(event);
            // Nothing answered the arrow (the chat panel's head and footer
            // are buttons, not a roving widget; the party panel was too
            // until doc 86 §6 row 1 made it one): step to the next or
            // previous control of the group, as Tab would. Without it the
            // pad reached a group's first button only (integration pass
            // 2026-11-06).
            if (event.defaultPrevented || this.document.activeElement !== active) return;
            stepInHudGroup(active, forward ? 1 : -1)?.focus();
            return;
        }
        if (action === HUD_FOCUS_PAD.CONFIRM) {
            if (active && this.inAnyGroup(active)) active.click();
            return;
        }
        if (action === HUD_FOCUS_PAD.BACK) {
            // B out of the map's cursor first, back to the map (doc 86 §2.3),
            // as Escape does on the map itself.
            if (active?.closest('[data-hud-group="map"]') && this.minimap()?.optOut()) return;
            this.leaveFocusMode(true);
        }
    }

    // ─── the HUD announcer (doc 69 §6.1) ───

    /** The facts whose changes are said out loud. */
    private readonly watch = computed((): HudWatch => {
        if (!this.store.dungeonActive()) return EMPTY_HUD_WATCH;
        const member = (e: { id: string; speciesName: string; nickname?: string; stats: { hp: number; maxHp: number } }): HudWatchMember => ({
            id: e.id,
            name: entityName(e),
            hp: e.stats.hp,
            maxHp: e.stats.maxHp,
            down: e.stats.hp <= 0,
        });
        const leader = this.store.playerEntity();
        const allies = this.store.allyEntities().map(member);
        const downed = new Set(this.store.downedTeammates().map(d => d.peerId));
        const peers = this.session.isActive()
            ? this.session.peers().map(
                  (peer): HudWatchMember => ({
                      id: `peer:${peer.peerId}`,
                      name: peer.name,
                      hp: peer.hp,
                      maxHp: peer.maxHp,
                      down: downed.has(peer.peerId),
                      place: this.peerPlace(peer),
                  }),
              )
            : [];
        return {
            leader: leader ? member(leader) : null,
            team: [...allies, ...peers],
            requests: this.store.missionObjectives(),
        };
    });

    private peerPlace(peer: ReturnType<PartySessionService['peers']>[number]): string | null {
        const inDungeon = peer.location === undefined || peer.location === 'dungeon';
        if (inDungeon && peer.floor === this.store.floorNumber()) return null;
        return locationLabelFor(peer, (key, params) => this.t(key, params));
    }

    private watchForAnnouncements(): void {
        let prev: HudWatch = EMPTY_HUD_WATCH;
        effect(() => {
            const next = this.watch();
            const logSpeaksDanger = this.ui.readLogAloud() !== 'off';
            untracked(() => {
                for (const said of hudAnnouncements(prev, next, logSpeaksDanger)) {
                    this.announcer.announce(this.t(said.key, said.params), { urgent: said.urgent });
                }
            });
            prev = next;
        });
    }

    /**
     * "Read battle log aloud" (doc 69 §6.1): each NEW log line the setting
     * picks goes to the announcer (danger lines queue, the rest coalesce).
     * The log itself stays `aria-live="off"`. Lines already there when a
     * floor comes up are history, never read.
     */
    private forwardLogLines(): void {
        let lastSeen: TurnMessage | null = null;
        // Level-ups the level-up panel announces itself (with the stat
        // gains): their plain log line stays unspoken, so it is heard once.
        // The engine logs the line, then emits the event, in one tick, so
        // the entry is here before the effect below reads the new line.
        let panelLevelUps: PanelLevelUp[] = [];
        const onLevelUp = (summary: LevelUpSummary) => {
            panelLevelUps = [...panelLevelUps, { name: summary.name, level: summary.toLevel }].slice(-8);
        };
        EventBus.on(AppEvents.LEVEL_UP, onLevelUp);
        inject(DestroyRef).onDestroy(() => EventBus.off(AppEvents.LEVEL_UP, onLevelUp));
        effect(() => {
            const messages = this.store.messages();
            const active = this.store.dungeonActive();
            const setting = this.ui.readLogAloud();
            untracked(() => {
                const last = messages[messages.length - 1] ?? null;
                if (!active || lastSeen === null) {
                    lastSeen = last;
                    return;
                }
                const at = messages.lastIndexOf(lastSeen);
                // Trimmed past what we last saw: only the newest few are new
                const first = at >= 0 ? at + 1 : Math.max(0, messages.length - 3);
                lastSeen = last;
                for (let i = first; i < messages.length; i++) {
                    const line = messages[i];
                    // One row of the log, heard once (doc 69 §5.3)
                    if (repeatsTick(messages, i)) continue;
                    const covered = panelLevelUpIndex(line, panelLevelUps);
                    if (covered >= 0) {
                        panelLevelUps = panelLevelUps.filter((_, i) => i !== covered);
                        continue;
                    }
                    const tone = toneOf(line);
                    if (!logLineSpoken(line, tone, setting)) continue;
                    this.announcer.announce(
                        translateLine(line, aprilFoolsTranslate((key, params) => this.t(key, params), this.clock.gameDay())),
                        { urgent: tone === 'danger' },
                    );
                }
            });
        });
    }
}
