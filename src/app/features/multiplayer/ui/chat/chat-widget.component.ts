import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGameCountComponent,
    LibGameDragHandleDirective,
    LibGamepadButton,
    LibGamepadService,
    type LibGameDragDelta,
    type LibGameDragEnd,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import { FocusKeyManager } from '@angular/cdk/a11y';
import {
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { ChatKeyboardComponent } from '../../../../shared/components/chat-keyboard/chat-keyboard.component';
import { ChatLineActionsComponent } from './chat-line-actions.component';
import { ChatFriendPickerComponent } from './chat-friend-picker.component';
import { ChatQuickLabelComponent } from './chat-quick-label.component';
import { ChatLogLineComponent } from './chat-log-line.component';
import { ChatLogSheetComponent } from './chat-log-sheet.component';
import { ChatLogStripComponent } from './chat-log-strip.component';
import { CHAT_CHANNEL_MENU_ID, ChatChannelMenuComponent, type ChatChannelRow, type ChatFilterRow } from './chat-channel-menu.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { ChatService, type ChatFriend } from '../../services/chat.service';
import { PitGateWaitService } from '../../services/pit-gate-wait.service';
import { PartySessionService } from '../../services/party-session.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { EnterClaimService } from '../../../../core/services/input/enter-claim.service';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { QUICK_CHAT_GROUPS, quickChatKey } from '../../config/quick-chat.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ChatTranscript, type TranscriptLine } from '../../lib/chat/chat-transcript';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import type { TurnMessage } from '../../../../shared/types/turn-message';
import { CHAT_CHANNEL_KEYS, CHAT_CHANNEL_NAME_KEYS, CHAT_SELF, chatLineSpeech, worldCarriesChatKind } from '../../lib/chat/chat-protocol';
import type { ChatChannel, ChatEntry } from '../../lib/chat/chat-protocol';
import { domOwnsKey } from '../../../../shared/lib/input/scope-phaser-keyboard';
import { SCROLL_KEYS, scrollListBy } from '../../../../shared/lib/input/scroll-step';
import { PmdPagerDirective } from '../../../../shared/components/cursor-list/pmd-pager.directive';
import type { PageDirection } from '../../../../core/services/input/dialog-page-input.service';
/**
 * Scenes the pill belongs in: the ones you can be standing in with a party.
 * Boot/Preloader/MainMenu/PersonalityQuiz are pre-game, and a chat pill
 * floating over the title card or the quiz is noise, not an affordance.
 *
 * Derived from the scene registry rather than re-listed here (doc 32 §6): a
 * new district used to have to remember this file, and forgetting it meant a
 * map you could stand on with a party but not talk from.
 *
 * `sceneClaimsEnter` comes from the same table and answers the other
 * question this widget has to ask about a scene: whether ENTER is already
 * spoken for there (the club's "use it"; the hub's dungeon gate until
 * 2026-11-01, when the gate became position-only and Enter in the square
 * came back to chat). On a scene that says yes, `EnterClaimService` says
 * whether it holds the key RIGHT NOW (the club: only at a walk-up).
 */
import { sceneClaimsEnter, WORLD_SCENES } from '../../../../shared/config/scene-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { PORTRAIT_FILL_SCENES } from '../../../../core/components/phaser-game/game-aspect';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import { RankBadgeComponent } from '../../../../shared/components/rank-badge/rank-badge.component';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { CHAT_SAID_ID, HUD_BAR_BLOCK_SIZE_VAR, HudDockService, type HudDockSide } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { PICTURE_LOG_ID, PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import {
    CHAT_LOG_FILTER_CHOICES,
    CHAT_LOG_FILTER_DEFAULT,
    type ChatLogFilter,
    UiSettingsService,
} from '../../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService, type LogPiece } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { aprilFoolsTranslate } from '../../../../shared/lib/april-fools/april-fools';
import { dungeonLogView, type DungeonLogView } from './dungeon-log-view';
import { DungeonLogLineComponent } from './dungeon-log-line.component';
import { ComposerHeightSizer, type ComposerState } from './chat-composer-height';
import { ChatDeckCover } from './chat-deck-cover';
import { HUD_EM_DESIGN_PX } from '../../../../core/services/ui-settings/hud-piece-prefs';
import type { ChatLayout } from '../../../../core/services/ui-settings/chat-layout-prefs';
import { chatFooterWidth, chatMinWidth, cornerRect, entersCorner, type PanelCorner } from '../../../../shared/lib/floating-panel/panel-corner';
import { clampPanelRect, layoutToRect, rectToLayout, type PanelFrame, type PanelSize } from '../../../../shared/lib/floating-panel/panel-geometry';
import { PanelDrag, type PanelDragKind } from '../../../../shared/lib/floating-panel/panel-drag';
import { FloatingPanelPlacement, type PlacedRect } from '../../../../shared/lib/floating-panel/panel-placement';
import { noticeRectsIntersect, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';

/** Gamepad actions — chat-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'chatToggle',
    QUICK: 'chatQuickWheel',
    CLOSE: 'chatClose',
} as const;

/** Who hears a line said now: `ChatWidgetComponent.reach`. */
export type ChatReach = 'solo' | 'world' | 'party' | 'worldParty';

/**
 * What the field is `aria-describedby`: solo, the line saying a solo send is
 * heard by nobody else, and while composing the key hint. Constants rather
 * than generated ids because exactly one chat widget is mounted per document.
 */
const CHAT_NO_PARTY_REASON_ID = 'pmd-chat-no-party-reason';
const CHAT_KEY_HINT_ID = 'pmd-chat-key-hint';

/** A drag in progress (`PanelDrag`), and the panel it previews on. */
interface LayoutDrag {
    readonly session: PanelDrag;
    /** Where the panel stood: in the bottom-left corner, on the dungeon's bar, or anywhere else. */
    readonly from: 'corner' | 'over-bar' | 'open';
    /** It began on the docked panel, which is previewed in place (see `previewDocked`). */
    readonly docked: boolean;
    readonly panel: HTMLElement;
    /** The inline styles the docked preview writes, as they were before it. */
    readonly saved: Readonly<Record<'transform' | 'width' | 'height', string>>;
}

/** The floating panel's drag preview: sized, or (collapsed) as tall as its content. */
interface LivePlacedRect extends PlacedRect {
    readonly sized: boolean;
}

/** Quick Chat menu payload: a group drill-down, a sendable phrase, or (a pad's way to it) the channel menu. */
type QuickPick = { type: 'group'; id: string } | { type: 'phrase'; id: string } | { type: 'channels' };

/**
 * The one chat key, and the one label for it.
 *
 * T has always been the documented binding (doc 23 §5, and the
 * `aria-keyshortcuts` below has said so since T1) — but the on-screen hint
 * was built from `choose('Y', 'SELECT')`, so every surface that teaches the
 * shortcut taught Y. The owner hit exactly that on 2026-09-20 ("I thought it
 * was T but it says Y"). The label is now derived from the key list, so the
 * two cannot drift again.
 *
 * Y and / stay as aliases — muscle memory from the shipped hint, and `/` is
 * the chat idiom everywhere else — but they are aliases of a TOGGLE now, not
 * of an opener. "Feels like we can simplify with less keypresses here": the
 * same key that opens chat closes it, so a glance at the log is T·T rather
 * than T then hunting for Escape. Escape still closes (2.1.2 needs a way out
 * that is not a guessed letter), and a key typed into the composer is text,
 * never a shortcut — `onDocumentKeydown` bails on editable targets first.
 */
const CHAT_TOGGLE_KEYS = ['t', 'y', '/'] as const;
const CHAT_KEY_LABEL = CHAT_TOGGLE_KEYS[0].toUpperCase();

/**
 * The OTHER opener (owner, 2026-09-21: "Pressing 'Enter' when no menu is
 * open (in game and in angular) … should open the chat input").
 *
 * It is not in `CHAT_TOGGLE_KEYS` because it is not a toggle — Enter only
 * ever opens the composer, and inside the composer it SENDS. It is also the
 * one opener that can be refused: three things have to be true before chat
 * takes it, and `enterOpensComposer` below is the single place that decides.
 */
const CHAT_OPEN_KEY = 'Enter';

/**
 * How close to the bottom still counts as "following the newest line".
 *
 * It used to be 1px, and that is why the log stopped auto-scrolling (owner,
 * 2026-09-20: "doesn't autoscroll to the bottom ... needing to manually
 * scroll everytime"). `scrollTop` is fractional under a fractional device
 * pixel ratio while `scrollHeight`/`clientHeight` are rounded integers, so a
 * box scrolled fully to its end can still report a gap of more than a pixel —
 * at which point `followLatest` latched false and never recovered, because
 * the same too-tight test is what had to turn it back on. One line's worth of
 * slack is the honest tolerance: anything inside it is visually the bottom.
 */
const LOG_STICK_EPSILON_PX = 24;

/** The words for what a floor's log shows. */
const LOG_FILTER_KEYS = {
    all: 'story.chat.filter.all',
    chat: 'story.chat.filter.chat',
    dungeon: 'story.chat.filter.dungeon',
} as const satisfies Record<ChatLogFilter, string>;

/** The keys that walk the transcript's rows (`onLogKeydown`). */
const LOG_ROW_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End']);

/** The transcript's rows a key can land on: the enabled ones, each opening its line's actions menu. */
const LOG_ROW_SELECTOR = 'button.line:not(:disabled)';

/**
 * The one chat log: the party's and the world's chat, and on a floor the
 * dungeon's combat and event lines interleaved with it, in ONE transcript
 * that lives as long as the page does (this widget is mounted once, in
 * phaser-game.component.html, and `ChatService` keeps the entries), so a
 * line said in the square is still there on the floor and back again.
 *
 * ── One look, one place (owner 2026-11-06) ─────────────────────────────
 *
 * "The chat in the dungeon log looks much nicer than the black, dark chat
 * log panel in the hub plaza." So every scene draws the floor's panel: the
 * HUD's panel family, bottom-left in the HUD dock on a desktop, with the
 * log's name and its fold arrow on the top edge, the transcript, and a
 * footer that IS the chat input. The town's dark composer, its see-through
 * resting rows, its bare pill and the drag-to-park grip are gone: the panel
 * stands in the same corner in every scene. A touch screen keeps the corner
 * its deck leaves it (portrait: under the canvas strip; landscape:
 * top-right), in every scene alike.
 *
 * ── Two states ─────────────────────────────────────────────────────────
 *
 * `chat.panelOpen()` names them:
 *
 * - **resting** (`.resting`, the default) — history and the footer.
 *   The rows are disabled (read-only), and every control is still a tab
 *   stop (owner 2026-12-09: "I can't tab through the HUD UI"): the head's
 *   controls, the log (a scrollable `role=log`, one stop), Quick Chat, the
 *   field and its buttons. A click, tap or focus on the footer opens the
 *   composer where it stands. Folded (`logFolded`) and off a floor, quiet
 *   for `BALANCE.chatIdleFadeMs`, the transcript fades and the panel
 *   shrinks to its footer (owner 2026-09-20: "It should fade away if there
 *   was no new output in the last 5 seconds"); any new line brings it back,
 *   and so does focus coming into the panel, which holds the fade off while
 *   it stays (`focusWithin`), so a Tab from the head lands on a log it can
 *   see. Unfolded it never fades or collapses, however long it is quiet
 *   (owner 2026-12-17, #6941: "While expanded it must not collapse after
 *   inactivity"): an expand the player asked for stays. A floor's log
 *   never fades (owner 2026-11-03).
 * - **composing** (`chat.panelOpen()`) — input focused, another player's
 *   row opens that line's actions menu, Quick Chat and the on-screen
 *   keyboard one press away. The rows are still ONE tab stop, the
 *   log: the arrows walk them from there (`onLogKeydown`, CDK's
 *   `FocusKeyManager`), so a long transcript is not fifty Tabs between the
 *   head and the field.
 *
 * T (also Y or /) toggles between them, ENTER opens the composer where the
 * scene has not already claimed the key (`enterOpensComposer`), SENDING
 * keeps the composer open with focus in the field, so the next line is
 * typed at once (owner 2026-12-17, #6941), and Escape, the corner arrow or
 * a click or tap anywhere outside the panel returns to resting, the draft
 * kept (owner playtest 2026-11-14). Tab
 * or Shift+Tab out of the panel is the keyboard's click outside: it rests
 * too, and focus goes on to where the key sent it (`onPanelFocusOut`).
 *
 * The corner arrow is in both states, always (`cornerExpanded`): composing
 * it collapses the composer, and resting it folds and unfolds the log, the
 * faded log included (unfolded, it stays unfolded).
 *
 * Only peer chat gets a polite live announcement; the combat log stays
 * quiet.
 */
@Component({
    selector: 'app-chat-widget',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibToolTipDirective,
        LibGameButtonDirective,
        LibGameMenuComponent,
        ChatKeyboardComponent,
        ChatChannelMenuComponent,
        ChatLogLineComponent,
        ChatLogSheetComponent,
        ChatLogStripComponent,
        ChatLineActionsComponent,
        ChatFriendPickerComponent,
        ChatQuickLabelComponent,
        DungeonLogLineComponent,
        RankBadgeComponent,
        NgTemplateOutlet,
        HudDockItemDirective,
        HudIconComponent,
        LibGameDragHandleDirective,
        LibGameCountComponent,
        PmdPagerDirective,
    ],
    host: {
        '(document:keydown)': 'onDocumentKeydown($event)',
    },
    template: `
        <!-- The floor's log beside or over the dungeon's bar: with the
             dungeon's HUD, fetched once the browser is idle after boot. -->
        @defer (when store.dungeonActive(); prefetch on idle) {
        @if (store.dungeonActive()) {
        <app-chat-log-line />
        <app-chat-log-sheet />
        }
        }
        <!-- One chat line of the transcript. -->
        <ng-template #chatRow let-entry>
        <!-- Another player's row opens its actions menu while COMPOSING
             (View profile, Add friend, Mute, Report: owner 2026-12-10;
             it used to BE a mute toggle, which a thumb hit by accident)
             and is a plain transcript line while resting: disabled takes
             it off the pointer, which is what "does not eat clicks" means
             for the rows themselves. rowLabel drops the promise to match.
             It is never a tab stop of its own: the log is the list's ONE
             stop, and the arrows walk its rows (onLogKeydown, the HUD's tab
             order in docs/ui-accessibility.md). -->
        <button
            type="button"
            class="line"
            tabindex="-1"
            [class.self]="entry.peerId === 'self'"
            [class.muted]="isMutedEntry(entry)"
            [disabled]="entry.peerId === 'self' || !chat.panelOpen()"
            [attr.data-chat-line]="lineKey(entry)"
            (click)="openActions(entry)"
            [attr.aria-label]="rowLabel(entry)">
            <!-- Decorative HERE and only here: the row is a button
                 with its own aria-label (rowLabel), which replaces
                 everything inside it for a screen reader — so the
                 badge cannot name itself and rowLabel says the tier
                 instead. Every other surface names the badge. -->
            @if (!entry.direct) {
            <app-rank-badge
                class="badge"
                [rank]="rankBadge(entry)"
                [decorative]="true" />
            }
            <!-- The line's channel in words (doc 84): Team, Town, Friends or Guild.
                 Its colour repeats the word and carries nothing alone. -->
            @let channel = chat.channelOf(entry);
            @if (channel) {
            <span class="channel" [attr.data-channel]="channel">{{ t(channelKeys[channel]) }}</span>
            }
            <span class="name">{{ rowName(entry) }}</span>
            <span class="text">{{ entry.text || entry.glyph }}</span>
            @if (isMutedEntry(entry)) {
            <span class="mute-chip">{{ t('story.chat.mutedChip') }}</span>
            }
        </button>
        @if (entry.direct?.undelivered) {
        <!-- What the relay said, which is never why (doc 84 §4.2). -->
        <p class="notice undelivered">{{ t('story.chat.friends.unreachable', { name: entry.direct.name }) }}</p>
        } @else if (entry.guild?.unheard) {
        <p class="notice undelivered">{{ t('story.chat.guild.unheard') }}</p>
        }
        </ng-template>

        <!-- The widget's one surface, written once and rendered in one of two
             places (#3112). On a desktop it is always the HUD dock's
             bottom-left item (app-hud-dock, inside the canvas box), resting
             or composing, in every scene. On a touch screen it rests in the
             dock's corner and composes here, in screen space against the
             viewport, where the deck leaves it room. inDock says which. -->
        <ng-template #surface let-inDock>
        <!-- ONE panel everywhere (owner 2026-11-06: "one chat log
             everywhere, using the dungeon log's look"): the HUD family's
             frame, a head with the log's name and its fold arrow, the
             transcript, and a footer that IS the chat input. The town's
             dark composer, its see-through resting rows and its bare pill
             are gone. -->
        <section
            #panelBox
            class="chat-panel"
            data-screen-notice-avoid
            [class.in-dock]="inDock"
            [class.with-keyboard]="keyboardOpen()"
            [class.resting]="!chat.panelOpen()"
            [class.in-dungeon]="store.dungeonActive()"
            [class.outlined]="outlined()"
            [class.snug]="phoneLayout.snug()"
            [attr.id]="onPicture() ? pictureLogId : null"
            [class.over-picture]="onPicture()"
            [class.lean]="phoneLayout.barShape() !== null && store.dungeonActive()"
            [class.over-bar]="phoneLayout.logOverBar()"
            [class.under-wheel]="underWheel()"
            [class.log-folded]="logFolded() && !resizeUnfolded()"
            [class.bar]="logPlacement() === 'left' && logFolded() && !resizeUnfolded()"
            [class.duo]="inDock && twoRows()"
            [class.deck-corners]="logPlacement() === 'left'"
            [class.dock-start]="inDock && cornerPanel()"
            [class.over-view]="overView()"
            [class.dock-left]="inDock && logPlacement() === 'left'"
            [class.idle]="logIdle() && logFolded() && !store.dungeonActive()"
            [class.log-only]="logOnly()"
            [class.tall]="tallContent()"
            [class.floating]="!inDock && floating()"
            [class.tabbed]="inDock ? cornerPanel() : floating()"
            [class.with-handles]="movable()"
            [class.narrow]="narrow()"
            [class.layout-dragging]="layoutDragging()"
            [style]="inDock ? onBarStyle() : floatStyle()"
            tabindex="-1"
            data-lib-focus-target
            data-hud-group="log"
            (keydown)="onPanelKeydown($event)"
            (focusin)="onPanelFocusIn($event)"
            (focusout)="onPanelFocusOut($event)"
            [attr.inert]="phoneLayout.hudArranging() ? '' : null"
            [attr.aria-label]="panelTitle()">
            <h2 class="panel-title sr-only">{{ panelTitle() }}</h2>
            <!-- The log's name, and the expand/collapse arrow in the
                 top-right corner. The arrow is there in EVERY state, resting,
                 composing, folded or faded (owner playtest 2026-11-14: "The
                 expand/collapse icon in the corner should always be there"),
                 and it is the composer's pointer way out, which is why the
                 footer has no close button. See cornerExpanded. -->
            <!-- The head's controls join the dungeon HUD's log group
                 (data-hud-group on the panel, #6128): in HUD focus mode the
                 log is still where F6 / R3 lands (data-hud-entry), and the
                 pad's d-pad steps from it to the fold arrow and the two
                 handles. Each is a tab stop in every state (owner
                 2026-12-09: "I can't tab through the HUD"). They are not
                 one roving toolbar: the two handles take the arrows
                 themselves, to move and size the panel. -->
            <div class="log-head">
                <!-- The chat keys, on hover (owner 2026-12-29: on the field,
                     which is always hovered or focused, the bubble covered
                     the log). No tab stop: it is a pointer's hint, the field
                     has its words as its description, and its prompt at rest
                     names the key. -->
                <span class="log-title" data-wheel-avoid aria-hidden="true"
                    [libTooltip]="logOnly() ? '' : pillTitle()" libTooltipPosition="above" libTooltipPassEscape>{{ t(store.dungeonActive() ? 'dungeon.hud.log.title' : 'story.chat.pill') }}</span>
                @if (channelMenuShown()) {
                <!-- The channel in use (doc 84 §3.1), only with two or more to
                     pick from. It opens the menu of them, each with who
                     hears it. A press moves no focus by itself, as the
                     fold arrow's does not, so the menu can give focus back
                     to a half-typed line. A tab stop at rest as well (owner
                     2026-12-09: the whole HUD can be tabbed through). It is
                     its name and no icon: a chevron here read as a second
                     fold arrow. On a floor the menu also says what the log
                     shows (owner 2026-12-29), so the button is always there,
                     with a funnel while something is left out; with nobody to
                     talk to the funnel is all of it. -->
                <button
                    #channelButton
                    type="button"
                    libGameBtn variant="secondary" class="channel-btn" data-wheel-avoid
                    [attr.aria-haspopup]="filterShown() ? 'dialog' : 'listbox'"
                    [attr.data-channel]="talkChannel()"
                    [attr.data-filter]="filterShown() ? logShows() : null"
                    [attr.aria-label]="filterShown() || narrow() ? channelLabel() : null"
                    [attr.aria-expanded]="channelMenuOpen()"
                    [attr.aria-controls]="channelMenuId"
                    [libTooltip]="channelHint()" libTooltipPosition="above" libTooltipPassEscape
                    (mousedown)="$event.preventDefault()"
                    (click)="toggleChannelMenu()">@if (narrow()) {<app-hud-icon [name]="filterShown() ? 'filter' : 'menu'" />} @else if (filterShown() && (logShows() !== 'all' || !talkChannel())) {<app-hud-icon name="filter" />}@if (!narrow() && talkChannel(); as talk) {<span>{{ t(channelNameKeys[talk]) }}</span>}@if (filterUnread() > 0) {<lib-game-count [count]="filterUnread()" />}</button>
                <app-chat-channel-menu
                    [covered]="covered()"
                    [rows]="channelRows()"
                    [channel]="talkChannel()"
                    [filters]="filterRows()"
                    [filter]="logShows()"
                    [below]="touch.isPortraitTouch()"
                    (picked)="onChannelPicked($event)"
                    (filterPicked)="onFilterPicked($event)"
                    (dismissed)="returnFromChannels()" />
                }
                @if (movable()) {
                <!-- Move (#6128 item 1): beside the fold arrow. A drag moves
                     the panel; a press grabs it, and then the arrows, the
                     d-pad or the stick move it, A or Enter drops it and B or
                     Escape puts it back. The pointer keeps focus where it
                     was, as the fold arrow's press does. -->
                <button
                    #moveHandle
                    type="button"
                    libGameBtn variant="secondary" class="log-handle chat-move" data-wheel-avoid
                    libGameDragHandle mode="move"
                    [step]="floatStep"
                    [largeStep]="floatLargeStep"
                    [aria-label]="t('story.chat.layout.move')"
                    [libTooltip]="t('story.chat.layout.moveHint')" libTooltipPosition="above" libTooltipPassEscape
                    (mousedown)="$event.preventDefault()"
                    (pointerdown)="onHandlePointer($event, true)"
                    (pointerup)="onHandlePointer($event, false)"
                    (pointercancel)="onHandlePointer($event, false)"
                    (dragStart)="onLayoutDragStart('move')"
                    (dragMove)="onLayoutDragMove($event)"
                    (dragEnd)="onLayoutDragEnd($event)">
                    <app-hud-icon name="move" />
                </button>
                }
                @if (!onPicture() || !deck.shown()) {
                <!-- On the picture the log's button in the touch row is the one
                     that puts it away; without that row, this one does. -->
                <button
                    type="button"
                    libGameBtn variant="secondary" class="log-fold" data-wheel-avoid
                    [attr.aria-expanded]="cornerExpanded()"
                    [attr.aria-label]="cornerLabel()"
                    [libTooltip]="cornerHint()" libTooltipPosition="above" libTooltipPassEscape
                    (mousedown)="$event.preventDefault()"
                    (click)="onCornerPress()">
                    <app-hud-icon [name]="cornerExpanded() ? 'chevron-down' : 'chevron-up'" />
                </button>
                }
                @if (movable()) {
                <!-- Resize (#6128 item 2): the grip on the top-right corner.
                     The panel keeps its left edge and its foot, so up or
                     right grows it. -->
                <button
                    #resizeHandle
                    type="button"
                    libGameBtn variant="secondary" class="log-handle chat-resize" data-wheel-avoid
                    libGameDragHandle mode="resize"
                    [step]="floatStep"
                    [largeStep]="floatLargeStep"
                    [aria-label]="t('story.chat.layout.resize')"
                    [libTooltip]="t('story.chat.layout.resizeHint')" libTooltipPosition="above" libTooltipPassEscape
                    (mousedown)="$event.preventDefault()"
                    (pointerdown)="onHandlePointer($event, true)"
                    (pointerup)="onHandlePointer($event, false)"
                    (pointercancel)="onHandlePointer($event, false)"
                    (dragStart)="onLayoutDragStart('resize')"
                    (dragMove)="onLayoutDragMove($event)"
                    (dragEnd)="onLayoutDragEnd($event)">
                    <app-hud-icon name="resize" />
                </button>
                }
                @if (lineRest() && !logOnly()) {
                <!-- The log's one line over the bar: the way into the
                     composer, where the footer would be. -->
                <button type="button" libGameBtn variant="secondary" class="log-fold compact-chat"
                    [attr.aria-keyshortcuts]="shortcutLabel()"
                    [attr.aria-label]="pillLabel()"
                    [libTooltip]="pillTitle()" libTooltipPosition="above" libTooltipPassEscape
                    (click)="openPanel()">
                    <app-hud-icon name="chat" />
                    @if (chat.linesHidden() && chat.unread() > 0) {
                    <lib-game-count [count]="chat.unread()" />
                    }
                </button>
                }
            </div>
            @if (friendsChannel() && chat.panelOpen() && chat.friend(); as friend) {
            <!-- Who the line goes to, and the way to somebody else. -->
            <button
                type="button"
                libGameBtn variant="secondary" class="friend-btn"
                [attr.aria-expanded]="picking()"
                [attr.aria-label]="friendLabel(friend)"
                (mousedown)="$event.preventDefault()"
                (click)="toggleFriendPicker()">
                {{ t('story.chat.friends.to', { name: friend.name }) }}
                <lib-game-count [count]="waitingElsewhere()" />
            </button>
            }
            @if (quickOpen()) {
            <lib-game-menu
                class="quick-menu"
                [options]="quickOptions()"
                [(activeIndex)]="quickIndex"
                [ariaLabel]="t('story.chat.quickTitle')"
                [keyboardEnabled]="!covered()"
                [gamepadEnabled]="!covered()"
                (selected)="onQuickSelected($event)"
                (back)="onQuickBack()" />
            <button type="button" libGameBtn variant="secondary" (click)="closePanel()">
                {{ t('story.chat.close') }}
            </button>
            } @else if (actionsFor(); as entry) {
            <app-chat-line-actions
                [entry]="entry"
                [covered]="covered()"
                (back)="closeActions()"
                (announce)="announcement.set($event)"
                (handedOff)="onActionsHandedOff()" />
            } @else {
            @if (picking()) {
            <app-chat-friend-picker [covered]="covered()" [paused]="channelMenuOpen()" (picked)="onFriendPicked($event)" (back)="onPickerBack()" />
            } @else {
            <div
                #logBox
                class="chat-log"
                role="log"
                data-lib-cursor
                data-hud-entry
                aria-live="off"
                tabindex="0"
                [attr.data-pmd-scroll-region]="overView() ? '' : null"
                appPmdPager
                (pmdPageTurn)="pageLog($event)"
                (scroll)="onLogScroll($event)"
                (keydown)="onLogKeydown($event)"
                [attr.aria-label]="logLabel()">
                @if (conversationShown()) {
                <!-- The picked friend's conversation (doc 84 §4.4): what
                     this device kept, then this session's lines, under the
                     one thing to know about it. -->
                @let talk = chat.conversation();
                <p class="notice history-notice">{{ t('story.chat.friends.historyNotice') }}</p>
                @if (talk.kept.length > 0) {
                <p class="notice divider">{{ t('story.chat.friends.earlier') }}</p>
                }
                @for (entry of talk.kept; track lineKey(entry)) {
                <ng-container [ngTemplateOutlet]="chatRow" [ngTemplateOutletContext]="{ $implicit: entry }" />
                }
                @if (talk.kept.length > 0 && talk.live.length > 0) {
                <p class="notice divider">{{ t('story.chat.friends.now') }}</p>
                }
                @for (entry of talk.live; track lineKey(entry)) {
                <ng-container [ngTemplateOutlet]="chatRow" [ngTemplateOutletContext]="{ $implicit: entry }" />
                }
                } @else {
                @for (line of transcript(); track line.id) { @if (line.kind === 'dungeon') {
                <!-- Doc 69 §5.2: the row, its tone glyph and the battle
                     log's colours are DungeonLogLineComponent's. -->
                @let view = logView(line.message, line.times);
                <p appDungeonLogLine [view]="view"></p>
                } @else {
                <ng-container [ngTemplateOutlet]="chatRow" [ngTemplateOutletContext]="{ $implicit: line.entry }" />
                } } @empty {
                <p class="empty">{{ t(emptyKey()) }}</p>
                }
                }
            </div>
            }

            <!-- The footer IS the chat input, resting or composing: at rest a
                 click, tap or focus on it opens the composer where it
                 stands (owner 2026-11-03). Every control in it is a tab
                 stop in both states (owner 2026-12-09), so Tab reaches the
                 field, and the field's focus opens the composer, as a click
                 does.
                 The log alone (logOnly) has no chat input: before chat
                 unlocks a line says so, and alone on a floor on a touch
                 screen the row holds the one button that opens the log. -->
            @if (!logOnly()) {
            @if (lostKey(); as lost) {
            @if (chat.panelOpen()) {
            <p class="notice undelivered">{{ t(lost) }}</p>
            }
            }
            <div class="input-row">
                <button type="button" libGameBtn variant="secondary" class="quick-btn"
                    [attr.aria-label]="onPicture() || narrow() ? t('story.chat.quick') : null"
                    [libTooltip]="t('story.chat.quick')" libTooltipPosition="above" libTooltipPassEscape
                    (click)="onQuickPress()">
                    <app-hud-icon name="quick-chat" />
                    @if (!onPicture() && !narrow()) {
                    <!-- Folds to the icon alone when the row is short, before
                         the field gives up any of its 120px (the label stays
                         the button's name; ChatQuickLabelComponent). -->
                    <app-chat-quick-label class="quick-label">{{ t('story.chat.quick') }}</app-chat-quick-label>
                    }
                </button>
                @if (narrow()) {
                <!-- No room for the field: the button that opens the
                     composer, which is wider while it is open. -->
                <button type="button" libGameBtn variant="secondary" class="narrow-chat"
                    [attr.aria-keyshortcuts]="shortcutLabel()"
                    [attr.aria-label]="pillLabel()"
                    [attr.aria-describedby]="keyHintId"
                    [libTooltip]="pillTitle()" libTooltipPosition="above" libTooltipPassEscape
                    (click)="openPanel()"><app-hud-icon name="chat" /></button>
                } @else if (!canTalk() && !chat.panelOpen()) {
                <!-- No field to type into (below), so at rest the notice
                     that says why is the footer's way in: the same click,
                     name and description the field carries. -->
                <button type="button" libGameBtn variant="secondary" class="talk-open"
                    [attr.aria-keyshortcuts]="shortcutLabel()"
                    [attr.aria-label]="pillLabel()"
                    [attr.aria-describedby]="keyHintId"
                    (click)="openPanel()">
                    {{ t(quickOnly() ? 'story.chat.world' : 'story.chat.teamtalk.offNotice') }}
                </button>
                } @else if (quickOnly()) {
                <!-- In the world with no party and world talk off: strangers
                     hear Quick Chat and emotes, and free text needs a party
                     (doc 50 §10.4 A), so there is no field to type into — and
                     saying why beats a row that silently lost its input. -->
                <p class="notice world-notice">{{ t('story.chat.world') }}</p>
                } @else if (chat.teamTalkOn()) {
                <input
                    #talkInput
                    class="talk-input"
                    type="text"
                    [attr.maxlength]="maxChars"
                    [value]="draft()"
                    (input)="draft.set(talkInput.value)"
                    [readOnly]="keyboardOpen() || (!chat.panelOpen() && !onPicture())"
                    [attr.aria-keyshortcuts]="chat.panelOpen() ? null : shortcutLabel()"
                    (focus)="onTalkFocus()"
                    (click)="onTalkFocus()"
                    [attr.placeholder]="chat.panelOpen() ? talkPlaceholder() : restingPlaceholder()"
                    [attr.aria-label]="chat.panelOpen() ? talkPlaceholder() : pillLabel()"
                    [attr.aria-describedby]="fieldDescribedBy()"
                    (keydown)="onInputKeydown($event)" />
                <!-- Small icons (owner 2026-11-03): the words are their
                     accessible names and their tooltips. -->
                <button type="button" libGameBtn variant="secondary" class="keyboard-toggle icon-btn"
                    [attr.aria-expanded]="keyboardOpen()"
                    [attr.aria-label]="t('story.chat.keyboard.title')"
                    [libTooltip]="t('story.chat.keyboard.title')" libTooltipPosition="above" libTooltipPassEscape
                    (click)="onKeyboardPress()"><app-hud-icon name="keyboard" /></button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="send-btn icon-btn"
                    (click)="onSendPress()"
                    [libTooltip]="t('story.chat.teamtalk.send')" libTooltipPosition="above" libTooltipPassEscape
                    [attr.aria-label]="t('story.chat.teamtalk.send')">
                    <app-hud-icon name="send" />
                </button>
                } @else {
                <!-- Switched off in the audio settings' Chat
                                         row; Quick Chat still works, and saying
                                         so beats an input row that silently
                                         isn't there. -->
                <p class="notice off-notice">
                    {{ t('story.chat.teamtalk.offNotice') }}
                </p>
                }
                <!-- The count is decorative: it is already in the resting
                     field's accessible name (pillLabel), the one place a
                     player who cannot see it gets it. -->
                @if (!chat.panelOpen() && !onPicture() && chat.unread() > 0) {
                <lib-game-count class="unread" data-screen-notice-avoid [count]="chat.unread()" />
                }
            </div>
            } @else if (soloLog()) {
            <!-- Where the chat's own button stands: a stray tap here used to
                 open the composer (player report, owner 2026-12-22), so
                 alone on a floor it opens the log, as the corner arrow does.
                 The composer is the dungeon Menu's Chat row. -->
            <div class="input-row">
                <button type="button" libGameBtn variant="secondary" class="log-open"
                    [attr.aria-expanded]="cornerExpanded()"
                    (mousedown)="$event.preventDefault()"
                    (click)="onCornerPress()">
                    <app-hud-icon name="chat" />
                    {{ t(cornerExpanded() ? 'dungeon.hud.log.collapse' : 'dungeon.hud.log.open') }}
                </button>
            </div>
            } @else {
            <!-- Log-only: no footer, but one line saying when there will be
                 one, since chat is hidden until the guild induction and
                 players kept asking where it was (Discord, owner's reply
                 2026-12-06). -->
            <p class="notice unlock-notice">{{ t('story.chat.unlockNotice') }}</p>
            }

            @if (keyboardOpen() && canTalk() && chat.panelOpen() && !picking()) {
            <app-chat-keyboard [(text)]="draft" [disabled]="pickerBlocked() || channelMenuOpen()"
                (send)="sendTeamTalk(draft())" />
            }
            }

            @if (!logOnly()) {
            <!-- The field's descriptions (fieldDescribedBy). Drawn, they are
                 the title's tooltip (pillTitle) and the field's prompt. -->
            <p hidden [id]="noPartyReasonId">{{ t('story.chat.soloHint') }}</p>
            <p hidden [id]="keyHintId">{{ chat.panelOpen() ? hintText() : pillTitle() }}</p>
            }
        </section>
        </ng-template>

        @if (visible()) {
        @if (docked()) {
        <ng-template appHudDockItem [dockOrder]="0" [dockSide]="dockSide()">
            @if (onPicture()) {
            <!-- A floor on a phone held upright: two lines on the picture's
                 foot, and open, the one panel over it (PictureLogService).
                 Neither while the run is being entered or left. -->
            @if (!store.dungeonActive()) {
            } @else if (pictureLog.open()) {
            <ng-container [ngTemplateOutlet]="surface" [ngTemplateOutletContext]="{ $implicit: false }" />
            } @else if (transcript().length > 0) {
            <app-chat-log-strip #strip [class.under-wheel]="underWheel()" [label]="t('dungeon.hud.log.open')"
                [unread]="chat.linesHidden() && !deck.shown() ? chat.unread() : 0" (opened)="openPictureLog($event)">
                @for (line of transcript().slice(-phoneLayout.logRestLines()); track line.id) { @if (line.kind === 'dungeon') {
                <p appDungeonLogLine [view]="logView(line.message, line.times)"></p>
                } @else {
                @let said = line.entry;
                @let on = chat.channelOf(said);
                <p>
                    @if (on) {<span class="channel" [attr.data-channel]="on">{{ t(channelKeys[on]) }} </span>}
                    <span class="name">{{ rowName(said) }}</span>
                    {{ said.text || said.glyph }}
                </p>
                } }
            </app-chat-log-strip>
            }
            } @else if (iconOnly()) {
            <!-- The café on a touch screen (#1341's review): the resting
                 panel covered the kitchen's counters on a phone on its side,
                 so it rests as its icon, and so does the town on a phone held
                 upright (iconOnly). The same way in as the footer's
                 field: a tap or a press opens the composer, T / Y as ever. -->
            <button type="button" libGameBtn variant="secondary" class="chat-icon"
                [attr.aria-keyshortcuts]="shortcutLabel()"
                [attr.aria-label]="pillLabel()"
                [libTooltip]="pillTitle()" libTooltipPosition="above" libTooltipPassEscape
                (click)="openPanel()">
                <app-hud-icon name="chat" />
                @if (chat.unread() > 0) {
                <lib-game-count class="unread" data-screen-notice-avoid [count]="chat.unread()" />
                }
            </button>
            } @else {
            <ng-container [ngTemplateOutlet]="surface" [ngTemplateOutletContext]="{ $implicit: true }" />
            }
        </ng-template>
        } @else {
        <ng-container [ngTemplateOutlet]="surface" [ngTemplateOutletContext]="{ $implicit: false }" />
        }

        <!-- Combat stays quiet. One latest peer line is announced politely. -->
        <p class="sr-only" [id]="saidId" role="status" aria-live="polite">{{ announcement() }}</p>
        }
    `,
    // Two sheets, because the 12 kB anyComponentStyle budget (angular.json) is
    // each sheet's and not the component's: the panel, then the panel while the
    // player's size holds it narrow.
    styles: [
        `
            // The dungeon HUD's chrome: the panel family this log is drawn in.
            @use '../../../dungeon/ui/hud/dungeon-hud-chrome' as chrome;
            // design-em() and the panel's chrome, shared with the channel menu.
            @use './chat-chrome' as *;

            /*
             * ── How this widget is magnified ────────────────────────────
             *
             * It is SCREEN space and it is not in a CDK pane: it is a
             * sibling of '.overlay-wrapper' in phaser-game.component.html,
             * so it gets no geometric scale from anywhere and
             * '--ui-font-scale' resolves to the ':root' 1 out here. Every
             * 'calc(13px * var(--ui-font-scale, 1))' it used to carry was
             * therefore an inert hook drawing a plain 13px — which is how a
             * 2560x1440 monitor ended up with a 10-13px chat log in the
             * corner of a game whose every other surface renders text at
             * ~36px there (playtest 2026-09-14).
             *
             * So it reads the one source of truth itself. ONE length is
             * magnified — this font-size — and every other length in the
             * widget is authored in 'em' off it, so the panel, the log, the
             * badge and the input all move together with the player's
             * UI-scale setting (WCAG 2.2 SC 1.4.4). Read
             * shared/config/ui-scale.config.ts before touching any of it.
             *
             * Why NOT 'zoom: var(--ui-magnification)', the way a
             * '.pmd-dialog-pane' does it: 'zoom' multiplies every length
             * inside the element, including 'vw'/'vh' AND 'env()'. A pane
             * undoes the first with '--ui-dialog-zoom-inv'; nothing undoes
             * the second. This widget's touch docking is authored in exactly
             * those units — 'calc(100vw / var(--pmd-game-aspect))' to sit
             * under the canvas strip, and 'env(safe-area-inset-*)' for the
             * notch — and a safe-area inset is a physical property of the
             * device that must not be multiplied by anything. Scaling by
             * 'em' off one magnified font size leaves both kinds of length
             * in real screen pixels, so the two media queries at the bottom
             * of this file keep working untouched.
             *
             * The floor under it is '--pmd-hud-text-floor' (styles.scss):
             * 12px on a pointer screen, where the magnification dominates it
             * at every size the model publishes, so there the 'max()' only
             * catches an unset custom property. A phone is where it binds.
             * Its magnification runs as low as ~1.08 at 360px wide, and the
             * token rises to a 12px RENDERED size of the game font (16.56px,
             * see its note), so every chat text on a touch screen reads at
             * least like 12px of a system face. The sub-1em sizes below
             * restate the same floor, so none of them drops back under it.
             */
            :host {
                /* Read back by panelFrame: the moved panel keeps inside them. */
                --chat-safe-top: env(safe-area-inset-top, 0px);
                --chat-safe-right: env(safe-area-inset-right, 0px);
                --chat-safe-bottom: env(safe-area-inset-bottom, 0px);
                --chat-safe-left: env(safe-area-inset-left, 0px);
                pointer-events: none;
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));
                /* Explicit, unitless, and NOT UI_FONT_LINE_HEIGHT (0.625):
                   these lines carry glyphs the game font has no coverage for
                   (✕ the peer badges), so they are sized by the taller
                   fallback face — the exact case ui-scale.config.ts says must
                   keep its own box. 'normal' is what is not allowed here: it
                   re-rounds to whole device pixels at every used font size,
                   and this font size now varies with the setting.
                   This is the CHROME's box (buttons, composer); the
                   transcript states a tighter one of its own on '.chat-log'
                   — see the note there. */
                line-height: 1.25;
            }

            /*
             * The resting log's height on a desktop, in design px (owner
             * 2026-11-10: "the log chat, both in dungeons and outside,
             * should be taller"). It matched the bottom bar's
             * chrome.$bar-height (156) from 2026-11-04, which left room for
             * three lines; 240 shows five to six, about a fifth of the
             * canvas box's height at every UI size, since a design px moves
             * with it. The party column on a floor stops above whatever the
             * log takes (the HUD overlay reads the dock's published reach),
             * so the taller log never sits on a teammate's card.
             *
             * It is the FLOOR now (owner 2026-12-06: "taller when the screen
             * has room"). See $log-share and '.chat-panel.dock-start'.
             */
            $log-height: 240px;

            /*
             * How much of the canvas box's height the desktop log may take
             * when the left side has room (owner 2026-12-06). The same 40%
             * that already capped it on a short window, so the log can be
             * no taller than it could be before, only taller more often:
             * 432 px at 1920x1080, against 240.
             */
            $log-share: 0.4;

            /*
             * The HUD panel's chrome (_chat-chrome.scss's panel-chrome): the
             * panel and the cafe's resting icon both wear it, and the
             * placeholder emits it once for the two. The channel
             * menu (chat-channel-menu.component.ts) includes the same mixin.
             */
            %hud-panel-chrome {
                @include panel-chrome;
            }

            /*
             * ── One panel, in every scene (owner 2026-11-06) ────────────
             *
             * "The chat in the dungeon log looks much nicer than the black,
             * dark chat log panel in the hub plaza." So the town, the
             * districts, the homes and the floor all draw this one panel of
             * the HUD's family, resting or composing: the gradient, the soft
             * frame and the radius of _dungeon-hud-chrome.scss's panel-frame,
             * a head with the log's name and the fold arrow, the transcript
             * (a thin game scrollbar), and a footer that IS the chat input.
             *
             * It takes pointer events at rest: a wheel over it scrolls it
             * rather than falling through to the canvas, where on a floor it
             * used to earn "Your eyes won't pull that far" (the scene's wheel
             * guard, wheel-target.ts, is the other half). The panel is opaque
             * (--dhud-panel-*), so it carries its own contrast and the rows
             * need no scrims: every log colour, a peer's --pmd-info name
             * among them, is held to 4.5:1 on --dhud-panel-top, the
             * gradient's light end (ui-colours.config.spec.ts).
             *
             * This rule is where it stands when it is NOT in the HUD dock,
             * which is only a touch screen's composer (the two touch queries
             * below place it); the dock places it everywhere else. Bottom-left
             * like the dock's start lane, at a reading measure in 'em', so it
             * shrinks with the magnification, and 'min()' hands the whole
             * viewport back on anything narrower. 'right: auto' is
             * load-bearing: a fixed box given left + right + width drops
             * 'right' in LTR only by luck of direction.
             */
            .chat-panel {
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                position: fixed;
                /* Real px: margins from the physical screen edge. */
                left: 12px;
                bottom: 12px;
                right: auto;
                z-index: var(--pmd-z-dock);
                box-sizing: border-box;
                width: min(30em, calc(100dvw - 24px));
                /* The floor that keeps the footer whole: Quick Chat folded to
                   its icon, the field's 120px, the icons beside it and the gaps (see
                   .talk-input). Off a floor a 390px window gave the docked
                   panel 40vw, 156px, and the field 20px of it. Never wider
                   than the screen. */
                min-width: min(calc(140px + 10em), calc(100dvw - 24px));
                /* Real viewport caps: the controls remain reachable at
                   high magnification by scrolling the panel if necessary. */
                max-width: calc(100dvw - 24px);
                max-height: 48dvh;
                overflow: hidden auto;
                display: flex;
                flex-direction: column;
                padding: design-em(8px) design-em(10px) design-em(10px);
                gap: design-em(6px);
                @extend %hud-panel-chrome;
                border-radius: design-em(chrome.$radius);
                color: var(--dhud-text);
                /* The Quick Chat wheel is a themed lib component whose own
                   token is 'calc(24px * var(--ui-font-scale, 1))' — the same
                   inert hook out here. Hand it this widget's magnified size
                   so the wheel scales with everything around it. */
                --lib-game-menu-font-size: 1em;
                --lib-game-menu-item-padding: 0.2em 0.6em 0.2em 1.6em;
                --lib-game-menu-cursor-offset-left: 0.5em;
            }

            .chat-panel.with-keyboard {
                max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
            }

            /*
             * ── Idle, folded, off a floor (BALANCE.chatIdleFadeMs) ──────
             *
             * Owner, 2026-09-20: "the chat when closed … should fade away if
             * there was no new output in the last 5 seconds", and 2026-12-17
             * (#6941): "While expanded it must not collapse after
             * inactivity". So only a FOLDED log fades: off a floor the
             * resting transcript and the log's name fade, and the panel
             * shrinks to its footer, the chat input: the way in never
             * disappears, which is the whole lesson of the 2026-09-12 "no
             * chat appears" report. Neither does the corner arrow (owner
             * playtest 2026-11-14: it used to fade with the head, so it
             * appeared on closing and vanished five seconds later); pressed,
             * it brings the log back, as any new line does. A floor's log
             * never fades (owner 2026-11-03): there it is a HUD panel beside
             * the bar.
             *
             * 'visibility' rather than 'aria-hidden': the log is a focusable
             * region (tabindex=0 under HUD focus, role=log), and aria-hidden
             * on a focusable element is a 4.1.2 violation and a tab stop into
             * nothing. 'visibility: hidden' takes it out of the a11y tree AND
             * the tab order, and — unlike 'display: none' — it animates,
             * delayed to the end of the opacity run so the fade is seen.
             */
            .chat-panel.resting.idle .chat-log,
            .chat-panel.resting.idle .log-title {
                opacity: 0;
                visibility: hidden;
                max-height: 0;
            }

            .chat-panel.resting.idle .chat-log {
                flex: none;
            }

            .line {
                display: flex;
                gap: 0.35em;
                align-items: baseline;
                align-self: stretch;
                text-align: left;
                border: none;
                background: transparent;
                border-radius: 0;
                padding: 0.03em 0.35em;
                color: inherit;
                /* 'font' is a shorthand and RESETS line-height, so it would
                   pull the chrome's 1.25 back in off :host if the log's own
                   box were not restated after it. Order matters here. */
                font: inherit;
                line-height: 1.15;
                /* Real px: every row is a button (it opens that line's
                   actions), so WCAG 2.2 SC 2.5.8 puts a floor on its
                   RENDERED height, which must not scale. It only binds at
                   the bottom of the magnification range — at
                   MIN_UI_MAGNIFICATION (1.3) the row's own box is 18.9px.
                   Everywhere else the content overtakes it. */
                min-height: 24px;
                /*
                 * Load-bearing, and NOT obvious: a row is a flex item of
                 * '.chat-log', so it shipped with 'min-height: auto' — flex's
                 * automatic minimum size — which is the only thing that was
                 * stopping an overflowing log from SQUASHING its rows instead
                 * of scrolling. Stating 'min-height' above replaces that, so
                 * the 24px floor silently became a 24px squash target:
                 * measured at 1920x1080, rows went 44px at six messages ->
                 * 36 at eight -> 28 at ten -> 24 at fourteen, i.e. the
                 * rhythm collapsed exactly when the transcript got busy and
                 * a player most needed to read it.
                 *
                 * '0' is what makes the row keep its natural height and the
                 * log scroll, which is the behaviour doc 29 section 8 fences
                 * for this surface in the first place.
                 */
                flex-shrink: 0;
                cursor: pointer;
            }

            .line:disabled {
                cursor: default;
                opacity: 1;
            }

            /*
             * A muted line is still TEXT, so 1.4.3 applies to it — the
             * '.mute-chip' is what carries the state, not the fading. 0.62
             * keeps it past 4.5:1 on the panel (ui-colours.config.spec), and
             * still visibly a step back from a live line.
             */
            .line.muted .text {
                opacity: 0.62;
            }

            .name {
                color: var(--pmd-info);
                overflow-wrap: anywhere;
                max-width: 35%;
            }

            .text {
                overflow-wrap: anywhere;
            }

            .mute-chip {
                margin-left: auto;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                color: var(--dhud-text-dim);
            }

            .empty,
            .notice {
                margin: 0;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                color: var(--dhud-text-dim);
            }

            /* The shortcut is the thing a player has to be TOLD once; give it
               the gold so it doesn't sink into the session notice beside it. */
            .hint-row {
                color: var(--pmd-gold);
            }

            .off-notice,
            .world-notice {
                align-self: center;
            }

            /* The log-only floor's one footer line, under a rule like the
               footer it stands in for. */
            .unlock-notice {
                flex: none;
                padding-top: design-em(6px);
                border-top: 1px solid var(--dhud-frame-soft);
            }

            /* The resting footer's way in when it has no field: the notice,
               as wide as the field would be. */
            .talk-open {
                flex: 1 1 6em;
                min-width: 0;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                text-align: left;
                white-space: normal;
            }

            /* Alone on a floor on a touch screen: only as wide as its words,
               so a stray thumb finds less of it than it did of the field. */
            .log-open {
                display: inline-flex;
                align-items: center;
                gap: 0.4em;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                text-align: left;
            }

            /*
             * ── The footer: the chat input ──────────────────────────────
             */
            .input-row {
                /* Queried by ChatQuickLabelComponent's fold. */
                container: chat-row / inline-size;
                display: flex;
                flex: none;
                flex-wrap: nowrap;
                align-items: stretch;
                gap: design-em(6px);
                padding-top: design-em(6px);
                border-top: 1px solid var(--dhud-frame-soft);
            }

            /* One height for the row's buttons and field, whatever each one's
               font size; its words and count sit in the middle. */
            .input-row > :is(.notice, .unread) {
                align-self: center;
            }

            /* Idle, the footer is all there is: no rule above it. */
            .chat-panel.resting.idle .input-row {
                padding-top: 0;
                border-top-color: transparent;
            }

            .talk-input {
                flex: 1 1 6em;
                /* Never narrower than 120px (polish pass 2026-11-22: a
                   390px window drew it 20px wide, "En" of its placeholder).
                   Quick Chat folds to its icon first (ChatQuickLabelComponent),
                   and the panel's floor (.chat-panel min-width) keeps the
                   row wide enough for this and the icons beside it. */
                min-width: 120px;
                width: 0;
                min-height: max(24px, 1.2em);
                background: rgba(0, 0, 0, 0.35);
                border: max(1px, 0.03em) solid var(--dhud-frame-soft);
                border-radius: design-em(8px);
                color: var(--dhud-text);
                /* Form controls do not inherit font by default: it inherits
                   the magnified size from :host like everything else. */
                font: inherit;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.85em);
                padding: 0.25em 0.4em;
            }

            /* The placeholder is the field's own label in both states (it
               names who hears the line, or the key that opens it), so it is
               body copy at full strength rather than the UA's grey — 1.4.3
               applies to it. */
            .talk-input::placeholder {
                color: var(--dhud-text);
                opacity: 1;
            }

            .quick-btn {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                white-space: nowrap;
                --hud-icon-size: 1em;
            }

            /* The on-screen keyboard and send: small icon buttons
               (owner 2026-11-03), named by aria-label and title. */
            .icon-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: max(24px, 1.2em);
                min-height: max(24px, 1.2em);
                line-height: 1;
                --hud-icon-size: 0.75em;
            }

            /* The global .lib-game-btn is authored in real px (padding
               6px 16px) for a pane that magnifies it with 'zoom'. Nothing
               magnifies it here, so the widget's own buttons restate their
               box in em. */
            .chat-panel .lib-game-btn {
                padding: 0.3em 0.7em;
                border-radius: 0.25em;
                border-width: max(1px, 0.03em);
            }

            .chat-panel .icon-btn.lib-game-btn {
                padding: 0.15em;
            }

            /* The café's resting icon on a touch screen: the 44px tap floor,
               the icon at the footer's size, the unread count on its corner. */
            .chat-icon.lib-game-btn {
                position: relative;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 44px;
                height: 44px;
                min-height: 44px;
                padding: 0;
                pointer-events: auto;
                --hud-icon-size: 24px;
                /* The panel's own chrome, so the icon matches the panel it
                   stands for (under it, the dock's solid HUD fill, which
                   replaced the lib's 10% white wash, styles.scss). */
                @extend %hud-panel-chrome;
            }
            /* Unread lines while the panel is shut: the game's one count
               badge (ngx-ui's lib-game-count), at the end of the footer and on the
               icon's corner. Decorative, the count is in the control's name. */
            .chat-icon .unread {
                position: absolute;
                top: -0.5em;
                right: -0.5em;
            }

            .quick-menu {
                overflow-y: auto;
            }

            /* The battle log's rows (.message) and their colours are
               DungeonLogLineComponent's (dungeon-log-line.component.ts). */

            /* Folded (the chevron; L on a floor): the newest two lines,
               the last thing said and what led to it (owner 2026-11-10:
               one line was too short a glance). Expanding scrolls back to
               the newest line: see the scroll effect in the class. */
            .chat-panel.log-folded .chat-log > :not(:nth-last-child(-n + 2)) {
                display: none;
            }

            .log-head {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: design-em(8px);
                min-height: design-em(26px);
            }

            .log-title {
                color: var(--dhud-header-text);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                letter-spacing: 0.04em;
                text-transform: uppercase;
            }

            /* The channel in use (doc 84), beside the fold arrow: its name, on
               one line. The hit area is the 24 CSS px floor
               (2.5.8) at the least, 44 on a touch screen (below). */
            .channel-btn {
                display: inline-flex;
                align-items: center;
                margin-left: auto;
                min-height: max(24px, 1.1em);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                line-height: 1;
                white-space: nowrap;
            }

            .chat-panel .channel-btn.lib-game-btn {
                padding: 0 0.5em;
            }

            /* Who a Friends line goes to. */
            .friend-btn {
                flex: none;
                align-self: flex-start;
                max-width: 100%;
                min-height: 24px;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                overflow-wrap: anywhere;
            }

            /* A line's channel tag: the word, in the colour of its channel,
               the accents this log already draws text in (an ally's name, a
               peer's, and the key hint's gold for Friends), and the Guild's own. */
            .channel {
                flex: none;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                color: var(--pmd-info);
            }

            .channel[data-channel='team'] {
                color: var(--pmd-ok);
            }

            .channel[data-channel='friends'] {
                color: var(--pmd-gold);
            }

            .channel[data-channel='guild'] {
                color: var(--pmd-guild);
            }

            .undelivered {
                color: var(--pmd-warn);
            }

            .divider {
                border-top: 1px solid var(--dhud-frame-soft);
            }

            /* The fold arrow, and on a desktop the Move and Resize handles
               beside it: small, each one button wide, the hit area the 24
               CSS px floor (2.5.8) at the least. */
            .log-fold,
            .log-handle {
                min-width: max(24px, 1.1em);
                min-height: max(24px, 1.1em);
                line-height: 1;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                --hud-icon-size: 0.8em;
            }

            .chat-panel .log-fold.lib-game-btn,
            .chat-panel .log-handle.lib-game-btn {
                padding: 0.1em;
            }

            .chat-log {
                flex: 1 1 auto;
                /* Several lines, with full history on scroll. 3.8em drew TWO
                   lines at the shipped magnification, which is not enough of
                   a combat log to follow a fight — owner, 2026-09-20: "I can
                   only see 2 lines at a time" — and 8.5em still read as
                   short (owner 2026-11-10: "should be taller"). The dvh half
                   is the real cap on a short window. A desktop dock-start
                   panel overrides this with $log-height (below). */
                min-height: 0;
                max-height: min(12em, 34dvh);
                flex-shrink: 0;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                /*
                 * ── The transcript's own line box ──────────────────────
                 *
                 * The owner's 2026-09-20 note was "the text feels like there
                 * is too much padding between rows/spacing between text".
                 *
                 * 1.15 rather than the chrome's 1.25, and NOT
                 * UI_FONT_LINE_HEIGHT (0.625): every row carries a rank
                 * badge, and while no badge ART exists those are emoji
                 * (rank.config.ts: ⚪ 🥉 💎 🌟),
                 * so the line is laid out by the fallback face, which
                 * is exactly the case ui-scale.config.ts says must keep a
                 * box of its own. 1.15 still contains the tallest emoji face
                 * a desktop browser will pick here (Noto Color Emoji's own
                 * normal is ~1.12, Segoe UI Emoji's ~1.2 at the ascent that
                 * matters), so the glyphs sit inside their box rather than
                 * encroaching on the row above. Unitless, never 'normal' —
                 * this is screen space and the used font size varies with
                 * the player's setting (see the :host note).
                 */
                line-height: 1.15;
                gap: 0.06em;
                overscroll-behavior: contain;
                /* Scroll anchoring pins the viewport to an element near the
                   top when content is appended below it, which fights the
                   stick-to-bottom effect and produces exactly the "recent
                   chat shown off screen" the owner reported. */
                overflow-anchor: none;
                scrollbar-width: thin;
                padding-inline-end: design-em(4px);
            }

            /*
             * Touch, either orientation — the one place the log's cap is not
             * the desktop number, and the reason is the target floor rather
             * than the screen.
             *
             * A phone sits at MIN_UI_MAGNIFICATION (1.3), so its rows are
             * held at the 24px floor on '.line' while its font is 15.6px:
             * a row costs 1.60em there against 1.27em on a desktop. The same
             * em cap therefore buys FEWER messages on the small screen, and
             * 8.5em measured out at five where the shipped 10em gave six.
             * 9.8em restored the sixth message, and 14em (owner 2026-11-10:
             * "should be taller") gives about nine. On a phone that is
             * rarely the cap that binds: the resting panel stops above the
             * deck's thumb controls (--pmd-touch-dock-room, below).
             */
            @media (hover: none) and (pointer: coarse) {
                .chat-log {
                    max-height: min(14em, 36dvh);
                }

                /*
                 * A finger's targets (hub audit 2026-11-06: on a phone Quick
                 * Chat was 71x22, the keyboard and send icons 24x24 and the
                 * field 27px tall). Every control in the panel
                 * is at least 44 CSS px tall on a touch screen, and the
                 * square icon buttons (keyboard, send, the corner
                 * arrow) 44 wide.
                 * A real box, not an invisible slop around a small one: the
                 * footer sets them a few px apart, so slop wide enough for
                 * 44px would overlap the next button's and a tap between two
                 * would land on whichever paints last. The pointer layout
                 * keeps its compact sizes (owner 2026-11-03).
                 */
                .chat-panel .lib-game-btn,
                .chat-panel .talk-input {
                    min-height: 44px;
                }

                .chat-panel .icon-btn.lib-game-btn,
                .chat-panel .log-fold.lib-game-btn,
                .chat-panel .quick-btn.lib-game-btn {
                    min-width: 44px;
                }

                /* The footer's floor in 44px targets: Quick Chat's icon, the
                   field's 120px, the icons beside it, the gaps and the panel's own
                   padding (see .talk-input). */
                .chat-panel {
                    min-width: min(340px, calc(100dvw - 24px));
                }
            }

            /* Touch layouts (keep the query in sync with TouchDeviceService) */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                /* Deck tab: the composer docks over the control DECK rather
                   than the canvas (its height is 100vw / aspect, see
                   --pmd-game-aspect), so live gameplay is never covered — but
                   BELOW the deck's shoulder row, which owns the top of it.
                   Being fixed at z-index 45 over a statically-positioned
                   deck, this used to win over L / START / R outright: on a
                   390px phone the docked dungeon log covered all three, and
                   a run had no reachable move wheel or menu.
                   --pmd-touch-shoulder-h is the one number both sides read. */
                .chat-panel, .chat-panel.with-keyboard {
                    top: calc(
                        100vw / var(--pmd-game-aspect, 1.78) +
                            var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) + 8px
                    );
                    left: 8px;
                    right: 8px;
                    bottom: auto;
                    width: auto;
                    max-height: calc(
                        100dvh - 100vw / var(--pmd-game-aspect, 1.78) -
                            var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) - 16px -
                            env(safe-area-inset-bottom)
                    );
                }
            }

            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                /* With the touch buttons up (.deck-corners,
                   TouchDeckService.corners): a floor's composer, along the
                   top, since the virtual stick owns the bottom-left and the
                   diamond + R shoulder the bottom-right. Without them the
                   panel stands as on a desktop, so every rule for this
                   layout is under that class, in ':where()' to weigh
                   nothing. */
                .chat-panel:where(.deck-corners) {
                    top: calc(12px + env(safe-area-inset-top));
                    bottom: auto;
                    left: calc(12px + env(safe-area-inset-left));
                    right: calc(12px + env(safe-area-inset-right));
                    /* Restated because the base rule sets a width, and a
                       fixed box given left + right + width drops the
                       'right' inset (LTR) — which would un-dock the panel
                       from the safe area it is measured against above. */
                    width: auto;
                    max-height: 50dvh;
                }

                /*
                 * Folded on its side: the chat bar alone, the arrow at its
                 * end (player feedback 2026-12-04, an Ayn Thor and an iPhone
                 * 16e: "the corner arrow does not collapse the log"). Up here
                 * the panel covers the playfield, and on a short screen the
                 * deck's room caps it at the head's 44px row, about one line
                 * and the footer. Folding to the newest two lines (the rule
                 * that serves a desktop and a phone held upright) could
                 * neither shrink nor grow a panel that small, so the chevron
                 * flipped and nothing else did. Folded, the transcript and
                 * the log's name go, and the head's row joins the footer's,
                 * so the arrow always changes what the panel shows.
                 * display: none takes the log out of the a11y tree and the
                 * tab order with it, which is what the arrow's
                 * aria-expanded="false" says.
                 */
                .bar.bar {
                    flex-direction: row;
                    align-items: center;
                }

                .bar.bar .chat-log,
                .bar.bar .log-title {
                    display: none;
                }

                .bar.bar .input-row {
                    flex: 1 1 auto;
                    min-width: 0;
                    padding-top: 0;
                    border-top-color: transparent;
                }

                .bar.bar .log-head {
                    order: 1;
                    flex: none;
                    min-height: 0;
                }
            }

            /*
             * In the HUD dock (#3112). The dock (hud-dock.component.ts) places
             * its items, so the panel gives up its own fixed corner, in every
             * layout including the two touch ones above (the dock carries
             * those positions now). Last in the sheet so it outranks them at
             * equal weight. The dock's host font is this widget's own ONE
             * magnified size, so every em here still means what it means
             * under :host.
             */
            .chat-panel.in-dock {
                position: relative;
                inset: auto;
                z-index: auto;
                /* The reading measure, taken from the dock's width (the
                   canvas box) rather than the viewport's. */
                width: min(30em, 100%);
                max-width: 100%;
            }

            /*
             * ── Never on the deck's controls (owner 2026-11-10) ─────────
             *
             * On a touch screen the dock hangs from the top (under the
             * shoulder row upright, the screen's top edge sideways), and the
             * resting log is the one thing in it that grows downward, onto
             * the stick and the face buttons upright and onto R sideways.
             * The deck measures how far the dock may reach before its first
             * control (dockRoom, touch-deck-band.ts) and publishes it as
             * --pmd-touch-dock-room. The panel stops there and the
             * transcript gives way first (flex-shrink 1, against the base
             * rule's 0), so the footer, the way into chat, always shows and
             * the transcript scrolls in what is left. Before this, a floor's
             * log ran a hundred px onto Y on a 360x640 phone, and sideways
             * onto R at any size. Unpublished (no deck yet): the base cap.
             */
            @media (hover: none) and (pointer: coarse) {
                .chat-panel.in-dock {
                    max-height: var(--pmd-touch-dock-room, 48dvh);
                }

                /* Composing too: a friend's name and the 44px head over the
                   log pushed the field out of a phone's panel (#7270). Not
                   under the on-screen keyboard, whose panel scrolls. */
                .chat-panel:not(.with-keyboard) .chat-log {
                    flex-shrink: 1;
                }
            }

            /*
             * ── On its side: the left (owner 2026-12-09, 2026-12-23) ──────
             *
             * Top-right, the log sat over the minimap and pushed it down,
             * which read as a broken screen, and off a floor it pushed the
             * town clock out of its corner. A touch screen on its side, its
             * buttons up, docks it in the dock's start lane instead, which
             * the dock places top-left, held above L and the stick, and on a
             * floor right of the party column and left of HP and Belly
             * (hud-dock.component.ts).
             * The panel takes the lane's whole width, however squeezed, and
             * stops at the room the deck publishes under the LANE
             * (--pmd-touch-start-room, touch-deck-band.ts), not the end
             * row's, whose first control is R. Placement is
             * PhoneLayoutService.chatLogPlacement's.
             */
            /* The transcript has no cap of its own there: it takes the whole
               room the deck publishes (owner 2026-12-06: "taller when the
               screen has room"), not the 14em / 36dvh a phone held upright
               keeps, and the panel still stops at that room. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .chat-panel:where(.deck-corners).in-dock .chat-log {
                    max-height: none;
                }

                .chat-panel.in-dock.dock-left {
                    width: 100%;
                    min-width: 0;
                    max-height: min(var(--pmd-touch-start-room, 48dvh), 60dvh);
                }
            }

            /* A phone's composer off a floor: the room its lane has, over L
               or beside it (hud-dock.component.ts, --lane-room). Two rows,
               not three, so the transcript gets the height: the lines, then
               the footer with the corner arrow (and the channel) at its
               end. The head comes first in the document and so in the Tab
               order; the dense flow puts it after the footer in its row.
               An open panel is .dock-left only on a touch screen on its side
               with its buttons up, so the height is all there is to ask.
               .duo is the two-row panel (twoRows), written four times to
               weigh what .chat-panel.in-dock.dock-left and its state did,
               and .bar above twice: the sheet has a hard size limit. */
            @media (max-height: 500px) {
                .chat-panel.in-dock.dock-left:not(.resting, .in-dungeon) {
                    max-height: var(--lane-room, 48dvh);
                }

                .duo.duo.duo.duo {
                    display: grid;
                    grid-template-columns: minmax(0, 1fr) auto;
                    grid-template-rows: minmax(0, 1fr);
                    grid-auto-flow: row dense;
                    align-items: center;
                    padding: 6px;
                    gap: 6px;
                }

                .duo.duo.duo.duo > * {
                    grid-column: 1 / -1;
                }

                .duo.duo.duo.duo > .chat-log {
                    grid-row: 1;
                    align-self: stretch;
                    min-height: 0;
                }

                .duo.duo.duo.duo > .log-head {
                    grid-column: 2;
                    order: 1;
                    min-height: 0;
                }

                .duo.duo.duo.duo > .input-row {
                    grid-column: 1;
                    order: 1;
                    min-width: 0;
                    padding-top: 0;
                    border-top: 0;
                }

                .duo.duo.duo.duo .log-title {
                    display: none;
                }
            }

            /*
             * ── Bottom-left, as tall as the left side has room for ────────
             *
             * "It should be on the bottom left with a scrollwheel and set
             * height" (owner 2026-11-04), then "taller when the screen has
             * room: its history is how the player knows what is happening"
             * (2026-12-06). On a desktop (the dock's start lane, in every
             * scene since 2026-11-06) the resting panel grows with its
             * history up to $log-share of the canvas box's height, held short of the party column's natural foot
             * on a floor (HUD_PARTY_BLOCK_END_VAR, which the dungeon HUD
             * publishes; 32 design px leaves the column's drop and its 8px
             * gap), and stands no shorter than $log-height, the old set height, in this
             * widget's em (design-em(), above) and capped at 40dvh as
             * before. So a team of two leaves the log its whole share, a
             * full team whose column already runs down the side leaves it
             * the old 240 design px (that column scrolled under the old log
             * too), and the party's cards are never pushed into a scroll by
             * the log. The quick bar and the minimap are not in this lane:
             * the width below stops at the bar, and the map is top-right.
             * The box's height is --ui-box-h times --ui-scale (both on
             * :root, ui-scale.config.ts), the container in screen px.
             * Its foot still shares the bar's bottom line. The transcript takes what
             * the input row leaves and scrolls (wheel, keys while focused,
             * the thin game scrollbar); the log's name rides the top edge as
             * a gold tab and the fold arrow sits in the corner, so neither
             * costs a row. Composing may grow it (Quick Chat, the on-screen
             * keyboard); folded it is the newest two lines,
             * and folded and idle off a floor it is the footer only.
             *
             * Font: the transcript and the input row draw at 0.72em of the
             * widget's one magnified size (never under 12px), the HUD panels'
             * own body size, so the log reads like the rest of the HUD and
             * fits five to six lines in $log-height.
             */
            .chat-panel.outlined {
                visibility: hidden;
            }

            .chat-panel.dock-start {
                position: relative;
                box-sizing: border-box;
                /* The dock stands 12 CSS px off the canvas edge; the HUD's
                   panels 16 design px. The difference lines this panel up
                   with the party panel above it and the bar beside it. */
                margin: 0 0 calc(#{design-em(16px)} - 12px) calc(#{design-em(16px)} - 12px);
                /* As wide as the bar leaves (owner 2026-11-04: "take up
                   more available width"). The lane stays at its floor
                   measure (hud-dock's 13em / 34%), and the bar keeps clear
                   of it, or of this panel's own min-width where that is
                   wider (hudDockFloorReach: 380 CSS px against the lane's
                   312 at 1280x720); the panel grows past it up to where the bar starts,
                   less the HUD's 16 design px gutter, which the dungeon HUD
                   publishes in screen px from the canvas box's left edge
                   (HUD_BAR_INLINE_START_VAR). The panel's own left edge is
                   16 design px in, hence the 32. Two move cards leave more
                   room than four; a big UI size, whose bar already fills the
                   row, leaves none and the floor holds. Capped at a reading
                   measure, in em so it moves with the UI size. Unset (the
                   bar folded or off screen): the fallback 0px makes the
                   middle term negative, and the floor wins. */
                flex: none;
                width: max(
                    calc(100% - (#{design-em(16px)} - 12px)),
                    min(calc(var(--hud-bar-inline-start, 0px) - #{design-em(32px)}), 24em)
                );
                /* '.chat-panel.in-dock' caps the panel at its lane; this
                   one is meant to outgrow the lane (the bar bounds it). */
                max-width: none;
                --chat-box-h: calc(var(--ui-box-h, 1080px) * var(--ui-scale, 1));
                --chat-dock-floor: min(#{design-em($log-height)}, 40dvh);
                --chat-dock-h: max(
                    var(--chat-dock-floor),
                    min(
                        calc(var(--chat-box-h) * #{$log-share}),
                        calc(var(--chat-box-h) - var(--hud-party-block-end, 0px) - #{design-em(32px)})
                    )
                );
                /* Its content's height between the two: two lines in the
                   square stand in the old 240, not in an empty box twice
                   that, and a floor's log grows a line at a time to its
                   room, then scrolls. */
                height: auto;
                min-height: var(--chat-dock-floor);
                padding: design-em(10px) design-em(10px) design-em(8px) design-em(12px);
                gap: design-em(4px);
                overflow: visible;
            }

            /*
             * Off a floor there is no bar to stop at, so the panel takes a
             * reading measure of its own: 24em (the floor's cap) or 40% of
             * the window, whichever is less, and never less than the lane.
             * vw is the viewport, not the canvas box, which on a pillarboxed
             * window only makes the 40% a little more generous; the 24em cap
             * binds first at every shipped magnification on a 16:9 screen.
             */
            .chat-panel.dock-start:not(.in-dungeon) {
                width: max(calc(100% - (#{design-em(16px)} - 12px)), min(24em, 40vw));
            }

            /* Over a full view (app-hud-dock-lane): the view says how much
               room there is, and the panel gives back what it lacks. */
            .chat-panel.over-view {
                flex: 0 1 auto;
                min-height: 0;
                max-height: 100%;
            }

            /* Only as tall as its lines there, so the first one stands
               right under the name tab: room for the tab's lower half. */
            .chat-panel.over-view.dock-start {
                padding-top: design-em(20px);
            }

            /* The HUD short of room (PhoneLayoutService.snug): the floor's
               footer at its smallest, the field's 120px and the icons beside it,
               which is what lets the bar stand beside the log. */
            .chat-panel.dock-start.snug {
                min-width: min(calc(140px + 4.5em), calc(100dvw - 24px));
            }

            .chat-panel.under-wheel {
                visibility: hidden;
            }

            /* Resting only: composing keeps the base caps (48dvh, and the
               on-screen keyboard's whole height), which are never lower.
               On a desktop the open composer may outgrow them: the widget
               writes an inline max-height, the larger of these caps and the
               free height in its column clear of the HUD
               (chat-composer-height.ts, #6128). */
            .chat-panel.dock-start.resting {
                max-height: var(--chat-dock-h);
            }

            .chat-panel.dock-start.log-folded,
            .chat-panel.dock-start.resting.idle {
                min-height: 0;
            }

            /* The desktop panel's head and body, docked in the corner
               (.dock-start) or moved by the player (.floating, below): both
               wear .tabbed, so these are written once for the two. */
            .chat-panel.tabbed {
                /* One button of the strip. The em is the reader's own. */
                --chat-strip-btn: max(24px, 1.1em);
            }

            .chat-panel.tabbed .log-head {
                position: absolute;
                inset: 0 0 auto 0;
                min-height: 0;
                pointer-events: none;
            }

            .chat-panel.tabbed .log-title {
                position: absolute;
                /* Its tooltip: the head around it lets the pointer through. */
                pointer-events: auto;
                top: 0;
                left: design-em(14px);
                transform: translateY(-50%);
                padding: 0 design-em(6px);
                border: max(1px, #{design-em(chrome.$frame-width)}) solid var(--dhud-frame-soft);
                border-radius: design-em(6px);
                background: var(--dhud-panel-top);
                color: var(--dhud-header-text);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.58em);
                line-height: 1.3;
            }

            /*
             * The control strip on the top edge. The fold arrow rides it like
             * the name tab, in the opposite corner (owner 2026-11-04: the
             * arrow and the log's scrollbar were "overflowing ontop of each
             * other"). Up there it is out of the transcript's box entirely,
             * so the scrollbar keeps its whole track and the text its whole
             * measure. The channel button (doc 84) rides it too, just left of the
             * arrow, in the arrow's own type size so the two read as one
             * strip, and on a desktop so do the handles (below). The head
             * ignores the pointer; each control takes it back.
             */
            .chat-panel.tabbed .log-fold,
            .chat-panel.tabbed .channel-btn,
            .chat-panel.tabbed .log-handle {
                position: absolute;
                /* Half its own height up (its min-height, above), by 'top'
                   rather than a transform: the button's press offset is a
                   transform, which would replace this one mid-click. */
                top: calc(var(--chat-strip-btn) / -2);
                pointer-events: auto;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
            }

            .chat-panel.tabbed .log-fold {
                right: design-em(14px);
            }

            .chat-panel.tabbed .channel-btn {
                right: calc(#{design-em(14px)} + var(--chat-strip-btn) + #{design-em(6px)});
                margin-left: 0;
            }

            .chat-panel.tabbed .chat-log {
                flex: 1 1 auto;
                min-height: 0;
                max-height: none;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
                /* The scrollbar's lane is reserved whether or not the log
                   overflows yet, so the lines do not reflow when it appears,
                   and a short gap keeps the text off it. */
                scrollbar-gutter: stable;
                padding-inline-end: design-em(6px);
                @include chrome.game-scrollbar-thin;
            }

            .chat-panel.tabbed.log-folded .chat-log {
                flex: none;
            }

            .chat-panel.floating.log-folded .chat-log {
                flex: 0 1 auto;
            }

            .chat-panel.tabbed .input-row {
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
                padding-top: design-em(5px);
            }

            /*
             * ── Moved or resized by the player (#6128) ─────────────────
             *
             * The first move or resize saves a layout, and the panel leaves
             * the HUD dock for screen space: 'position: fixed' (the base
             * rule), its left edge, foot, width and resting height written
             * inline by the widget (floatStyle), which solves them against
             * the marked HUD pieces (floating-panel/panel-geometry.ts). It wears the
             * desktop dock's look: the name tab and the control strip ride
             * its top edge, the transcript and the footer at the HUD body's
             * 0.72em. The base caps are the dock's business, not a floating
             * panel's: its size is the player's, held to BALANCE.chatFloat.
             */
            .chat-panel.floating {
                top: auto;
                right: auto;
                min-width: 0;
                max-width: none;
                padding: design-em(10px) design-em(10px) design-em(8px) design-em(12px);
                gap: design-em(4px);
                overflow: visible;
            }

            .chat-panel.floating.resting {
                max-height: none;
            }

            /* While a handle drags it, the panel is exactly the preview: no
               cap, floor or composer shift of the dock's or the sizer's. */
            .chat-panel.layout-dragging {
                max-height: none !important;
                min-height: 0 !important;
                /* The docked one too: the drag holds it to the least it may be. */
                min-width: 0 !important;
                max-width: none !important;
                translate: none !important;
            }

            /*
             * The strip with the handles: from the corner in, the Resize
             * grip, the fold arrow and Move, each one button wide, then the
             * channel button, a gap apart. Only where the panel may be moved, so only
             * in the dock's bottom-left corner or floating (.tabbed).
             */
            .chat-panel .chat-move {
                cursor: move;
            }

            .chat-panel .chat-resize {
                right: 0;
                cursor: nesw-resize;
            }

            .chat-panel.with-handles .log-fold {
                right: calc(var(--chat-strip-btn) + #{design-em(6px)});
            }

            .chat-panel.with-handles .chat-move {
                right: calc(2 * var(--chat-strip-btn) + #{design-em(12px)});
            }

            .chat-panel.with-handles .channel-btn {
                right: calc(3 * var(--chat-strip-btn) + #{design-em(18px)});
            }

            /* The strip on a touch screen (a tablet with its touch buttons
               hidden): its buttons are a finger's 44px, so the spacing above
               counts in those, and the transcript starts under the half of
               them that hangs into the panel. */
            @media (hover: none) and (pointer: coarse) {
                .chat-panel.tabbed {
                    --chat-strip-btn: 44px;
                    padding-top: 26px;
                }

                .chat-panel.tabbed .log-handle.lib-game-btn {
                    min-width: 44px;
                }
            }

            @media (prefers-reduced-motion: no-preference) {
                .chat-panel {
                    animation: chat-panel-in 140ms ease-out;
                }

                /* The fade itself is motion, so it is opt-out like the rest:
                   with reduced motion the log simply is or is not there. */
                .chat-log,
                .log-title {
                    transition:
                        opacity 400ms ease,
                        max-height 400ms ease,
                        visibility 0s;
                }

                /* Going idle, 'visibility' waits out the 400ms fade: only
                   the delays change, so the list above still applies. */
                .chat-panel.resting.idle .chat-log,
                .chat-panel.resting.idle .log-title {
                    transition-delay: 0s, 0s, 400ms;
                }

                @keyframes chat-panel-in {
                    from {
                        opacity: 0;
                        transform: translateY(0.2em);
                    }
                }
            }
        `,
        `
            @use './chat-chrome' as *;

            /*
             * ── Narrow: no floor but the player's (chatMinWidth) ────────
             *
             * The head and the footer are down to their buttons, and a line's
             * words run on under its name. '.narrow' stands alone in front of
             * what is in the panel, never '.chat-panel.narrow': one class more
             * and these outweigh the 44px targets a finger gets above.
             */
            .chat-panel.narrow {
                /* The strip runs over the whole top edge here: the lines start under it */
                padding-top: calc(var(--chat-strip-btn) / 2 + 3px);
                padding-inline: design-em(8px) design-em(4px);
            }

            .narrow {
                .log-title,
                .unlock-notice {
                    display: none;
                }

                .channel-btn {
                    min-width: var(--chat-strip-btn);
                }

                .chat-log {
                    padding-inline-end: 2px;
                }

                /* The name, then the words under it as they come, not two
                   columns: broken at spaces, and inside a word only where the
                   word alone is wider than the log. */
                .line {
                    display: block;
                    padding-inline: 0;
                }

                .line > * {
                    display: inline;
                    max-width: none;
                    margin: 0 0.3em 0 0;
                    overflow-wrap: break-word;
                }

                /* Quick Chat and Chat: two halves of the row, one size. The
                   font size is part of it: their padding is in em. */
                .quick-btn,
                .narrow-chat {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    flex: 1 1 0;
                    min-width: 24px;
                    min-height: max(24px, 1.2em);
                    font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                    --hud-icon-size: 1.2em;
                }
            }

            /* A finger's strip: as tall as ever, and four of them side by side. */
            @media (hover: none) and (pointer: coarse) {
                .chat-panel.narrow.tabbed {
                    --chat-strip-btn: 33px;
                }

                .narrow.tabbed .log-head .lib-game-btn {
                    min-width: 33px;
                    top: -22px;
                }
            }
        `,
    ],
})
export class ChatWidgetComponent {
    protected readonly t = injectText();
    protected readonly chat = inject(ChatService);
    protected readonly session = inject(PartySessionService);
    protected readonly dialogService = inject(DialogService);
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly store = inject(DungeonTurnStore);
    private readonly pitGate = inject(PitGateWaitService);
    private readonly scenes = inject(SceneService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly gamepad = inject(LibGamepadService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly hubMenu = inject(HubMenuService);
    private readonly injector = inject(Injector);
    private readonly enterClaim = inject(EnterClaimService);
    protected readonly draft = signal('');
    protected readonly keyboardOpen = signal(false);
    protected readonly pickerBlocked = computed(() =>
        this.covered() || this.store.groundMenuOpen() ||
        this.store.moveWheelOpen() || this.store.hudFocusActive() ||
        this.chat.emoteWheelOpen() || this.hubMenu.open(),
    );
    private toggleHeld = false;

    // ─── over a full view (Whiscash Pond, owner 2026-12-26) ───

    private readonly dock = inject(HudDockService);
    /**
     * The full view that has given the chat a place inside it, or null. The
     * chat docks in its lanes (`dockSide`), rests and composes there, and
     * hands focus back to it (`focusGame`).
     */
    protected readonly overView = computed(() => this.dock.view() !== null);
    /**
     * Something over the chat holds the keys and the pad: a dialog, or a full
     * view, which counts as one. Over a view that has given the chat a place
     * only a dialog pane does, since the view itself is under the chat.
     */
    protected readonly covered = computed(() =>
        this.overView() ? this.dialogService.hasOpenPanes() : this.dialogService.hasOpenDialogs(),
    );
    /** The desktop composer's height off the HUD (`chat-composer-height.ts`). */
    private readonly composerSizer = new ComposerHeightSizer(BALANCE.chatComposerObstacleGapPx);
    private readonly deckCover = new ChatDeckCover(inject(TouchDeckYieldService));

    protected readonly maxChars = BALANCE.chatMaxChars;
    private readonly history = new ChatTranscript();
    protected readonly transcript = signal<TranscriptLine[]>([]);
    /** A floor's log holds chat too, so it can be sorted. Not over a friend's conversation, which is chat alone. */
    protected readonly filterShown = computed(
        () => this.store.dungeonActive() && !this.chatLocked() && !this.conversationShown(),
    );
    /** What the transcript shows now, at rest and open: the player's choice on a floor, everything elsewhere. */
    protected readonly logShows = computed<ChatLogFilter>(() =>
        this.filterShown() ? this.uiSettings.chatLogFilter() : CHAT_LOG_FILTER_DEFAULT,
    );
    /** The count the channel button carries: at rest the footer's badge, or the touch row's, says it. */
    protected readonly filterUnread = computed(() =>
        this.chat.linesHidden() && (this.onPicture() || this.chat.panelOpen() || this.soloLog()) ? this.chat.unread() : 0,
    );
    protected readonly filterLabel = computed(() => {
        const label = this.t('story.chat.filter.label', { shown: this.t(LOG_FILTER_KEYS[this.logShows()]) });
        const unread = this.filterUnread();
        return unread > 0 ? this.t('story.chat.filter.unread', { label, unread }) : label;
    });
    /** What a floor's log can show, for the menu's second group; none elsewhere. */
    protected readonly filterRows = computed<ChatFilterRow[]>(() =>
        this.filterShown() ? CHAT_LOG_FILTER_CHOICES.map(id => ({ id, name: this.t(LOG_FILTER_KEYS[id]) })) : [],
    );
    protected readonly panelTitle = computed(() => {
        if (this.logOnly()) return this.t('dungeon.hud.log.panel_title');
        return this.t(this.store.dungeonActive() ? 'story.chat.dungeonTitle' : 'story.chat.title');
    });

    /**
     * The field's descriptions, kept in the DOM unseen: solo, the one line
     * saying a send is heard by nobody else, and the key hint.
     */
    protected readonly noPartyReasonId = CHAT_NO_PARTY_REASON_ID;
    protected readonly keyHintId = CHAT_KEY_HINT_ID;
    protected readonly fieldDescribedBy = computed(() => {
        const ids = [
            this.reach() === 'solo' ? CHAT_NO_PARTY_REASON_ID : '',
            CHAT_KEY_HINT_ID,
        ];
        return ids.filter(Boolean).join(' ');
    });

    private readonly talkInput = viewChild<ElementRef<HTMLInputElement>>('talkInput');
    private readonly logBox = viewChild<ElementRef<HTMLDivElement>>('logBox');
    private readonly panelBox = viewChild<ElementRef<HTMLElement>>('panelBox');
    private readonly strip = viewChild('strip', { read: ElementRef<HTMLElement> });
    private readonly channelButton = viewChild<ElementRef<HTMLButtonElement>>('channelButton');
    private readonly channelMenu = viewChild(ChatChannelMenuComponent);
    protected readonly channelMenuId = CHAT_CHANNEL_MENU_ID;
    /** The channel menu is up: it has the keys and the pad, as Quick Chat's menu does. */
    protected readonly channelMenuOpen = computed(() => this.channelMenu()?.isOpen() ?? false);
    /** Focus back to where it was when the channel menu opened. */
    private channelReturn: () => void = () => {};
    /** The channel menu was opened from the Quick Chat menu, which is a pad's way to it. */
    private channelsFromQuick = false;

    /** Current Phaser scene key — the pill is world-scenes-only (WORLD_SCENES). */
    private readonly sceneKey = computed(() => this.scenes.currentScene()?.scene.key ?? null);

    /**
     * The widget is up in any world scene, party or not (doc 23 §1). Chat
     * sends locally when solo and to peers when in a party.
     *
     * …except while a scripted DUNGEON cutscene owns the screen (owner,
     * 2026-09-20: "the chat also shouldn't be visible during cutscenes like
     * that. Unless in the hub world and players want to talk while a cutscene
     * is happening"). A boss intro is a composed shot and a combat log
     * floating over it is a blemish on it; the hub and the districts keep
     * chat up through their own cutscenes on purpose, because there the party
     * is standing around watching together and talking over it is the point.
     * `store.cutsceneActive()` is only ever written by the dungeon scene.
     *
     * …and never while the player picked Hide in Settings → Chat (owner
     * 2026-12-06: "Some users just don't want it at all"). That takes the
     * WHOLE widget, the floor's combat and event log with it (the owner's
     * correction the same day: the player opted into that). Every key, pad
     * button and dock item here is gated on this one signal, so Hide also
     * leaves T, Enter, SELECT and RB to the game. On a phone's floor the
     * touch deck's log button still opens it, and then it is up until it is
     * put away (`PictureLogService.onCall`, owner 2026-12-29).
     */
    protected readonly visible = computed(
        () => this.available() && (this.uiSettings.chatUi() === 'show' || this.outlined() || (this.pictureLog.onCall() && this.pictureLog.open())),
    );

    /** Hidden, and the dungeon's HUD is being arranged: it is measured, out of sight, for the outline it can be brought back by. */
    protected readonly outlined = computed(
        () => this.uiSettings.chatUi() === 'hide' && this.phoneLayout.hudArranging() && this.phoneLayout.hudArrangeable(),
    );

    /** This place has a chat or a log at all, whatever Settings says. */
    private readonly available = computed(
        () =>
            (this.chat.chatEnabled() || this.store.dungeonActive()) &&
            WORLD_SCENES.includes(this.sceneKey() ?? '') &&
            !(this.store.dungeonActive() && this.store.cutsceneActive()),
    );

    /**
     * A floor before chat is on the Charter: the dungeon log ALONE.
     *
     * The log is this widget, so gating the widget on the chat unlock (the
     * guild induction, after Tiny Woods) left every solo player with no
     * combat log on the tutorial floor and in Tiny Woods, and a player who
     * skipped the induction with none anywhere (player reports, 2026-12-03
     * and 2026-12-04: "to let me know what the hell I got hit by"). So a
     * floor always shows the log, and until chat unlocks it is the log and
     * nothing else: no footer (field, Quick Chat, keyboard, send), no T,
     * Enter or SELECT into a composer, and no chat lines. Town and the
     * districts keep the Charter gate, so the induction still gives chat.
     * A party opens chat whatever the Charter says (`chatEnabled`), so a
     * party floor is never locked.
     */
    protected readonly chatLocked = computed(
        () => this.store.dungeonActive() && !this.chat.chatEnabled(),
    );

    /** On a floor with no party, on a touch layout, with chat unlocked. */
    private readonly soloTouchFloor = computed(
        () =>
            this.touch.isTouchDevice() &&
            this.store.dungeonActive() &&
            this.chat.chatEnabled() &&
            !this.session.isActive(),
    );

    /**
     * Alone on a floor, played by touch: the resting panel is the log and
     * one button that opens it, with no field, Quick Chat or keyboard to
     * press by accident (player report: "too often misclick"; owner
     * 2026-12-22). The composer is still there, behind the dungeon Menu's
     * Chat row (`FLOOR_CHAT`) and a friend's Message button, and once open
     * it is the whole composer until it is closed, whatever is touched in it.
     *
     * A key or a pad button on the same device brings the footer back
     * (`InputDeviceService`), so those players keep T, Enter and SELECT. A
     * friend's or the town's line still lands in the log.
     *
     * Not on the picture of a phone held upright: there the log is opened on
     * purpose, and the field comes with it.
     */
    protected readonly soloLog = computed(
        () => !this.onPicture() && this.soloTouchFloor() && this.inputDevice.isTouch() && !this.chat.panelOpen(),
    );

    /**
     * The panel holds more than its lines and its footer: Quick Chat, a
     * line's actions, the on-screen keyboard, or a friend's conversation
     * with its picker. On a phone on its side that does not fit over L, and
     * the open panel stands beside it (`.tall`, hud-dock.component.ts).
     */
    protected readonly tallContent = computed(
        () => this.quickOpen() || this.actionsFor() !== null || this.keyboardOpen() || this.friendsChannel(),
    );

    /** Open top left, off a floor, with nothing taller than its lines: on a phone, two rows (`.duo`). */
    protected readonly twoRows = computed(
        () =>
            this.logPlacement() === 'left' &&
            this.chat.panelOpen() &&
            !this.store.dungeonActive() &&
            !this.tallContent(),
    );

    /** Resting as one line over the dungeon's bar, with a chat button of its own. A line sent folds the log back to it. */
    protected readonly lineRest = computed(() => !this.floating() && this.phoneLayout.logOverBar() && this.logFolded());

    /** The docked panel is the bottom-left corner's own, with its tab and strip (`.dock-start`). */
    protected readonly cornerPanel = computed(() => this.logPlacement() === 'corner');

    /** The panel is the dungeon log and nothing to write with: chat locked, or `soloLog`. */
    protected readonly logOnly = computed(() => this.chatLocked() || this.soloLog());

    /**
     * The panel is the HUD dock's item (#3112) whenever it rests, and on a
     * desktop while it composes too: there it never leaves the dock's
     * bottom-left lane, in any scene (owner 2026-11-03 for the floor,
     * 2026-11-06 for everywhere: "Placement stays bottom-left, the same in
     * every scene"), so opening it grows its footer into the composer where
     * it stands. Off a floor the top-left does the same (owner 2026-12-23):
     * the lane there is the chat's own, clear of L, the stick and the town
     * clock. The two exceptions compose in screen space, where the deck
     * leaves room (the touch queries): a touch screen held upright, and a
     * floor's top-left, whose lane is only as wide as the HUD leaves it.
     */
    protected readonly docked = computed(() => {
        if (this.overView()) return true;
        if (this.floating()) return false;
        if (this.onPicture()) return true;
        if (!this.chat.panelOpen() || this.logPlacement() === 'corner') return true;
        return this.logPlacement() === 'left' && !this.store.dungeonActive();
    });

    /**
     * Resting as its icon alone: the café on a touch screen. Its rooms fill
     * a phone edge to edge, and the resting panel (Quick Chat, the field,
     * two buttons) covered the kitchen's plates and sink on a phone on its
     * side and took a band of the deck upright (#1341's review). Opening it
     * composes in screen space as everywhere else on touch.
     *
     * The town's maps rest as the icon too on a phone held upright (polish
     * pass 2026-11-22): there they fill the screen above the deck like the
     * café (`PORTRAIT_FILL_SCENES`), and the deck keeps only the icon's band
     * under its shoulder row. Lines still float over their speakers, and a
     * tap on the icon opens the log with the composer. On its side, off a
     * floor, every scene rests as the icon too (`shortRest`): the screen has
     * no height for a resting log. Over a full view it is the view's to say.
     */
    protected readonly iconOnly = computed(() => {
        const view = this.dock.view();
        if (view) return view.compact() && !this.chat.panelOpen();
        if (!this.touch.isTouchDevice() || this.chat.panelOpen()) return false;
        if (this.shortRest()) return true;
        const scene = this.sceneKey() ?? '';
        return scene === Scenes.Restaurant || (this.touch.isPortraitTouch() && PORTRAIT_FILL_SCENES.has(scene));
    });

    /**
     * Who hears what we say (doc 50 §7a.4):
     * - `solo` — nobody; every line is local (doc 23 §7, owner 2026-09-15);
     * - `world` — in a world with no party: Quick Chat and emotes reach
     *   everyone here, and there is no Team Talk field (§10.4 A);
     * - `party` — the party hears everything;
     * - `worldParty` — both: Quick Chat and emotes reach everyone here and
     *   the party, Team Talk the party only.
     */
    protected readonly reach = computed<ChatReach>(() => {
        const inWorld = this.session.inWorld();
        if (this.session.isActive()) return inWorld ? 'worldParty' : 'party';
        return inWorld ? 'world' : 'solo';
    });

    /** In a party = the party can hear us, Team Talk included. */
    protected readonly inParty = computed(
        () => this.reach() === 'party' || this.reach() === 'worldParty',
    );

    /**
     * Free text reaches everyone standing here in a world (doc 50 §10.4 B,
     * `BALANCE.worldTeamTalk`; owner 2026-10-21: "needs to feel like club
     * penguin").
     */
    protected readonly worldTalk = worldCarriesChatKind('t');

    /** What the world notice says: who hears a line typed here. */
    protected readonly worldNoticeKey = this.worldTalk ? 'story.chat.worldTalk' : 'story.chat.world';

    /** The Team Talk field is up: switched on, and not in a world that carries no free text. */
    protected readonly canTalk = computed(
        () => this.chat.teamTalkOn() && !this.quickOnly(),
    );

    /**
     * In the world with no party and world talk off: strangers hear Quick
     * Chat and emotes only (doc 50 §10.4 A). A friend and the Guild hear both.
     */
    protected readonly quickOnly = computed(
        () => this.reach() === 'world' && !this.worldTalk && !this.awayChannel(),
    );

    /** The empty log's line: what a first line would reach. */
    protected readonly emptyKey = computed(() =>
        this.logShows() === 'dungeon' || (this.logOnly() && this.logShows() !== 'chat')
            ? 'dungeon.hud.log.empty'
            : this.guildChannel()
              ? 'story.chat.guild.empty'
              : {
                  solo: 'story.chat.emptySolo',
                  world: this.worldTalk ? 'story.chat.emptyWorldTalk' : 'story.chat.emptyWorld',
                  party: 'story.chat.empty',
                  worldParty: this.teamChannel()
                      ? 'story.chat.emptyTeamChannel'
                      : this.worldTalk
                        ? 'story.chat.emptyWorldPartyTalk'
                        : 'story.chat.emptyWorldParty',
              }[this.reach()],
    );

    /** The channels' words on a line, and their names on the button (doc 84), keyed by channel. */
    protected readonly channelKeys = CHAT_CHANNEL_KEYS;
    protected readonly channelNameKeys = CHAT_CHANNEL_NAME_KEYS;

    /** The channel menu's rows: only the channels there are now. */
    protected readonly channelRows = computed<ChatChannelRow[]>(() =>
        (this.talkChannel() === null ? [] : this.chat.channels().length > 0 ? this.chat.channels() : ['team' as const]).map(id => ({
            id,
            name: this.t(CHAT_CHANNEL_NAME_KEYS[id]),
            who: this.channelSays(id),
        })),
    );

    /** The menu has something to pick: a channel, or on a floor what the log shows. */
    protected readonly channelMenuShown = computed(() => this.filterShown() || (this.chat.channelChoice() && !this.logOnly()));

    /** The channel the button names: a party with no world around it talks to itself. Null alone, or with no way to write. */
    protected readonly talkChannel = computed<ChatChannel | null>(() => {
        if (this.logOnly()) return null;
        if (this.chat.channels().length > 0) return this.chat.channel();
        return this.session.isActive() ? 'team' : null;
    });

    /** The button's name on a floor: the channel, and what the log shows. */
    protected readonly channelLabel = computed(() => {
        const talk = this.talkChannel();
        return talk ? `${this.t(CHAT_CHANNEL_NAME_KEYS[talk])}. ${this.filterLabel()}` : this.filterLabel();
    });

    protected channelHint(): string {
        const talk = this.talkChannel();
        return [talk ? this.channelSays(talk) : '', this.filterShown() ? this.filterLabel() : ''].filter(Boolean).join(' ');
    }

    /** Talking on the Team channel: two rooms held, the party picked. */
    protected readonly teamChannel = computed(
        () => this.chat.channelChoice() && this.chat.channel() === 'team',
    );

    /** Talking to one friend (doc 84 §4.3), or about to pick them. */
    protected readonly friendsChannel = computed(() => this.chat.channel() === 'friends');

    /** Talking to the Guild (doc 102 §4, idea 3). */
    protected readonly guildChannel = computed(() => this.chat.channel() === 'guild');

    /** Friends or Guild: whoever stands here hears nothing of it. */
    private readonly awayChannel = computed(() => this.friendsChannel() || this.guildChannel());

    /** Why nothing is sent although a channel is picked: it is gone for now. */
    protected readonly lostKey = computed(() => {
        const lost = this.chat.lostChannel();
        if (lost === null) return null;
        return lost === 'guild' ? 'story.chat.guild.lost' : 'story.chat.friends.lost';
    });

    private readonly friendPicker = viewChild(ChatFriendPickerComponent);
    /** The player asked for the picker with somebody already picked. */
    private readonly pickerOpen = signal(false);
    /** The friend picker stands where the log was: nobody picked yet, or the player changing who. */
    protected readonly picking = computed(
        () => this.chat.panelOpen() && this.friendsChannel() && (this.pickerOpen() || !this.chat.friend()),
    );

    /**
     * The log shows the picked friend's conversation instead of the one
     * transcript. Not on a floor at rest: there it is the battle log, which
     * a fight cannot do without, a friend's new line tagged in among it.
     */
    protected readonly conversationShown = computed(
        () =>
            this.friendsChannel() &&
            this.chat.friend() !== null &&
            (this.chat.panelOpen() || !this.store.dungeonActive()),
    );

    /** The log's name: the panel's, or whose conversation it shows. */
    protected readonly logLabel = computed(() => {
        const friend = this.conversationShown() ? this.chat.friend() : null;
        return friend ? this.t('story.chat.friends.with', { name: friend.name }) : this.panelTitle();
    });

    /** Lines from friends other than the one picked, still unread: the friend button's count. */
    protected readonly waitingElsewhere = computed(() => {
        const waiting = this.chat.waiting();
        const picked = this.chat.friend()?.userId;
        return this.chat
            .onlineFriends()
            .reduce((sum, { userId }) => sum + (userId === picked ? 0 : (waiting.get(userId) ?? 0)), 0);
    });

    /** Who hears a line said on `channel`: under its name in the menu, and what a switch says aloud. */
    protected channelSays(channel: ChatChannel): string {
        if (channel === 'team') return this.t('story.chat.channel.nowTeam');
        if (channel === 'town') {
            return this.t(this.session.isActive() ? 'story.chat.channel.nowTown' : 'story.chat.channel.nowTownAlone');
        }
        if (channel === 'guild') return this.t('story.chat.channel.nowGuild');
        const friend = this.chat.friend();
        return friend
            ? this.t('story.chat.channel.nowFriends', { name: friend.name })
            : this.t('story.chat.channel.nowFriendsPick');
    }

    protected friendLabel(friend: ChatFriend): string {
        const label = this.t('story.chat.friends.toLabel', { name: friend.name });
        const count = this.waitingElsewhere();
        return count > 0 ? `${label} ${this.t('story.chat.friends.waiting', { count })}` : label;
    }

    /**
     * The sender's rank badge. NAMED here (not decorative): a chat row shows
     * the team name and nothing else about their rank, so the badge is the
     * only place the tier appears. `entry.rankTier` is 0 for a sender on a
     * build that sent the glyph alone — `rankBadgeView` finds them anyway.
     */
    protected rankBadge(entry: ChatEntry) {
        return rankBadgeView(entry.rankTier, entry.badge);
    }

    /**
     * "Enter, when no menu is open" — the owner's sentence, as one
     * predicate, used by BOTH input worlds.
     *
     * Three things have to hold, and each is a real collision that has been
     * seen rather than a precaution:
     *
     * 1. **No menu.** `pickerBlocked()` is the app's existing answer to "is
     *    some other surface holding input" — dialogs, the ground menu, the
     *    move wheel, the emote wheel, the hub Tab menu. It is the same
     *    predicate the pad shortcuts already obey, so Enter cannot disagree
     *    with SELECT about whether a menu is open.
     * 2. **The scene has not claimed Enter.** The club uses what is in
     *    front of you with it (the hub's gate did too until 2026-11-01);
     *    that a scene CAN claim it is declared once, in `scene-registry.ts`,
     *    because the alternative is every call site guessing, and whether it
     *    holds the claim right now is `EnterClaimService` (the club holds it
     *    only while a walk-up is in range; player report 2026-12-06: away
     *    from one, Enter did nothing and only T opened chat). While the claim
     *    is held chat ignores the key entirely — it does not preventDefault
     *    and it does not stopPropagation — so the keystroke reaches Phaser's
     *    window-level listener exactly as it did before. When it is not,
     *    chat takes the press and Phaser never hears it.
     * 3. **The widget is up at all** (`visible()`).
     *
     * What is NOT in here, because the keydown handler decides it per
     * event rather than per state: whether the FOCUSED control owns Enter.
     * That is `domOwnsKey()` from `scope-phaser-keyboard.ts` — the same
     * function that stops Phaser cancelling a button's activation — so a
     * player pressing Enter on a focused button activates the button, and
     * chat stays out of it.
     */
    protected readonly enterOpensComposer = computed(
        () =>
            this.visible() &&
            !this.logOnly() &&
            !this.pickerBlocked() &&
            // Over the pond Enter is the focused Cast's, or the lake's own.
            !this.overView() &&
            !(sceneClaimsEnter(this.sceneKey() ?? '') && this.enterClaim.held()),
    );

    /**
     * `aria-keyshortcuts` for the way in. Space-separated per the spec, and
     * derived from the same gate the handler uses so a scene holding its
     * Enter claim never advertises it.
     */
    protected readonly shortcutLabel = computed(() =>
        this.enterOpensComposer() ? `${CHAT_KEY_LABEL} ${CHAT_OPEN_KEY}` : CHAT_KEY_LABEL,
    );

    /** The badge is decorative, so the accessible name also carries the count. */
    protected readonly pillLabel = computed(() => {
        const unread = this.chat.unread();
        if (unread > 0) return this.t('story.chat.openUnread', { unread });
        // On Friends and Guild nobody standing here hears it, whoever is around.
        if (this.awayChannel()) return this.t('story.chat.open');
        // Solo (and the world) carries the same one-liner the panel's
        // notice does, so "is there anyone to talk to?" is answerable
        // without opening anything.
        if (this.inParty()) return this.t('story.chat.open');
        if (this.reach() !== 'world') return this.t('story.chat.openNoParty');
        return this.t(this.worldTalk ? 'story.chat.openWorldTalk' : 'story.chat.openWorld');
    });

    /**
     * The title's hover tooltip — sighted-mouse redundancy for the keyboard shortcut,
     * plus the solo one-liner, so the pill says what it needs before it is
     * clicked as well as after.
     */
    protected readonly pillTitle = computed(() => {
        if (this.inParty() || this.awayChannel()) return this.hintText();
        const reach = this.t(this.reach() === 'world' ? this.worldNoticeKey : 'story.chat.solo');
        return `${reach} ${this.hintText()}`;
    });

    /**
     * The field's own label. Solo it says whose ear the line reaches (its
     * own), which is the difference the player has to know BEFORE typing —
     * the `aria-describedby` notice under it carries the rest.
     */
    protected readonly talkPlaceholder = computed(() => {
        if (this.friendsChannel()) {
            const friend = this.chat.friend();
            return friend
                ? this.t('story.chat.friends.placeholder', { name: friend.name })
                : this.t('story.chat.friends.pickFirst');
        }
        if (this.guildChannel()) return this.t('story.chat.guild.placeholder');
        // On the Team channel (doc 84) only the party reads it.
        if (this.teamChannel()) return this.t('story.chat.teamtalk.placeholder');
        // In a world with world talk on, everyone standing here reads it.
        if (this.worldTalk && this.session.inWorld()) return this.t('story.chat.teamtalk.placeholderWorld');
        return this.inParty()
            ? this.t('story.chat.teamtalk.placeholder')
            : this.t('story.chat.teamtalk.placeholderSolo');
    });

    /**
     * The one line that teaches the shortcut. Touch has no key to press and
     * the pill it just tapped is the whole story, so it gets the plain
     * "tap the bubble" wording instead of a keyboard the device lacks.
     */
    protected readonly hintText = computed(() => {
        if (this.inputDevice.isTouch()) {
            return this.t(this.soloTouchFloor() && !this.onPicture() ? 'story.chat.hintTouchFloor' : 'story.chat.hintTouch');
        }
        const key = this.inputDevice.choose(CHAT_KEY_LABEL, 'SELECT');
        // Only where the key is actually ours — a hub that teaches "or
        // Enter" is teaching the dungeon gate (see enterOpensComposer).
        return this.enterOpensComposer()
            ? this.t('story.chat.hintToggleEnter', { key })
            : this.t('story.chat.hintToggle', { key });
    });

    /** Only the latest peer line is spoken, never the combat transcript. */
    protected readonly saidId = CHAT_SAID_ID;
    protected readonly announcement = signal('');
    private followLatest = true;
    /** The log element last rendered, and where it was scrolled to. */
    private logShown: HTMLElement | null = null;
    private logScrollTop = 0;
    /** The first line in sight while the player reads older ones, and where it lay in the log. */
    private logReading: { readonly line: HTMLElement; top: number } | null = null;
    /** Whether the log was folded the last time it was rendered. */
    private logFoldShown = false;
    /** Whether a growing resize had the fold lifted the last time it was rendered. */
    private growShown = false;
    /** Whose conversation the log showed the last time it was rendered; null for the one transcript. */
    private talkShown: number | null = null;

    /**
     * True when the panel is shut, the log is folded, and nothing new has
     * arrived for `BALANCE.chatIdleFadeMs`. An unfolded log never goes idle
     * (owner 2026-12-17, #6941): unfolding clears this. Drives the CSS fade
     * only — the footer and the corner arrow stay, so nothing becomes
     * unreachable.
     *
     * A signal plus one timer rather than a clock read: this has to flip on
     * its own with no further input, and a computed over `Date.now()` would
     * be a lie in a zoneless app (nothing would re-evaluate it).
     */
    protected readonly logIdle = signal(false);
    private idleTimer?: ReturnType<typeof setTimeout>;
    /** Focus is somewhere in the panel: the idle fade waits for it to leave. */
    private readonly focusWithin = signal(false);
    /** The newest line id the fade timer has already been restarted for. */
    private latestLineId = -1;

    protected readonly quickOpen = signal(false);
    /** The line whose actions menu stands where the transcript was, or null (`openActions`). */
    protected readonly actionsFor = signal<ChatEntry | null>(null);
    private readonly quickGroup = signal<string | null>(null);
    protected readonly quickIndex = signal(0);

    protected readonly quickOptions = computed<LibGameMenuOption<QuickPick>[]>(() => {
        const unlocked = this.chat.unlockedPhraseIds();
        const group = this.quickGroup();
        if (group) {
            const def = QUICK_CHAT_GROUPS.find(g => g.id === group);
            if (!def) return [];
            return def.phrases
                .map(ph => `${def.id}.${ph.id}`)
                .filter(id => unlocked.has(id))
                .map(id => ({
                    label: this.t(quickChatKey(id)),
                    value: { type: 'phrase', id } as QuickPick,
                }));
        }
        const options: LibGameMenuOption<QuickPick>[] = [];
        // Context-sensitive top row in a dungeon run (doc 23 §5)
        if (this.store.dungeonActive()) {
            for (const id of ['context.stairs-here', 'context.wait', 'context.follow-me']) {
                if (unlocked.has(id)) {
                    options.push({
                        label: this.t(quickChatKey(id)),
                        value: { type: 'phrase', id },
                    });
                }
            }
        }
        for (const g of QUICK_CHAT_GROUPS) {
            const hasAny = g.phrases.some(ph => unlocked.has(`${g.id}.${ph.id}`));
            if (!hasAny) continue;
            options.push({
                label: `${g.glyph} ${this.t(`story.chat.groups.${g.id}`)}`,
                value: { type: 'group', id: g.id },
            });
        }
        // A pad's way to the channel menu: the composer's d-pad belongs to
        // this menu and the on-screen keyboard, never to the head.
        if (this.channelMenuShown() && this.inputDevice.device() === 'gamepad') {
            options.push({
                label: this.filterShown()
                    ? this.channelLabel()
                    : this.t('story.chat.channel.pick', { channel: this.t(CHAT_CHANNEL_NAME_KEYS[this.chat.channel()]) }),
                value: { type: 'channels' },
            });
        }
        return options;
    });

    constructor() {
        this.registerPadActions();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                // SELECT is a toggle, so ignore the service's held-button repeats.
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    if (event.type === 'up') { this.toggleHeld = false; return; }
                    if (this.toggleHeld) return;
                    this.toggleHeld = true;
                }
                if (event.type !== 'down' || !this.visible() || this.pickerBlocked()) return;
                // B at rest, with focus left in the panel by a click or a tap:
                // back to the game, as Escape does (log-only floors included).
                if (event.action === PAD_ACTIONS.CLOSE && !this.chat.panelOpen() && this.releaseRestingFocus(true)) return;
                // The log over the picture: B puts it away, whatever is in it.
                if (
                    event.action === PAD_ACTIONS.CLOSE && this.pictureLog.open() &&
                    !this.channelMenuOpen() && !this.quickOpen() && !this.actionsFor() && !this.picking()
                ) {
                    this.closePictureLog();
                    return;
                }
                // Log-only: no composer to open or close (SELECT stays the report's).
                if (this.logOnly()) return;
                switch (event.action) {
                    case PAD_ACTIONS.TOGGLE:
                        if (this.chat.panelOpen()) this.closePanel();
                        else this.openPanel(true);
                        break;
                    case PAD_ACTIONS.QUICK:
                        this.openPanel();
                        this.openQuick();
                        break;
                    case PAD_ACTIONS.CLOSE:
                        if (this.overView()) this.dialogService.ignoreHeldCancel();
                        // B inside the wheel is LibGameMenu's back — ours
                        // only closes the plain log panel. The channel
                        // menu's B is its own too.
                        if (this.channelMenuOpen()) break;
                        if (this.chat.panelOpen() && !this.quickOpen() && !this.actionsFor() && !this.picking()) this.closePanel();
                        break;
                }
            });

        effect(() => {
            const lines = this.history.update(
                this.chatLocked() ? [] : this.chat.entries(),
                // In town, the party's own lines at the Pit's gate (doc 97 §5.4).
                this.store.dungeonActive() ? this.store.messages() : this.pitGate.lines(),
                this.logShows(),
            );
            this.transcript.set(lines);
            // Ids are monotonic, so "the last id moved" is "a line arrived" —
            // and a mute toggle or a floor reset, which only ever REMOVES
            // lines, is correctly not treated as new output.
            const latest = lines.length ? lines[lines.length - 1].id : -1;
            untracked(() => {
                if (latest === this.latestLineId) return;
                this.latestLineId = latest;
                this.logIdle.set(false);
                this.armIdleFade();
            });
        });

        // Rendering must finish before measuring the newly appended lines.
        afterRenderEffect(() => {
            this.transcript();
            this.chat.panelOpen();
            // Another width wraps the lines anew: still on the newest.
            this.placement.placed();
            // Coming back from the idle fade re-measures: the box was
            // max-height: 0 while hidden, so its scrollHeight was meaningless.
            this.logIdle();
            // So does unfolding (owner 2026-11-10: "expanding it scrolls to
            // the TOP of the log"). Folded, every row but the newest two is
            // display: none, so the box is short and the browser clamps its
            // scrollTop to 0. Nothing re-ran here on the fold alone, and the
            // expanded log was left at that 0: its oldest line.
            const folded = this.logFolded();
            const unfolded = this.logFoldShown && !folded;
            this.logFoldShown = folded;
            // A resize growing the collapsed panel lifts its fold for the
            // preview: it shows the newest line at its foot, as folded, and
            // older ones come in above it as the box grows.
            const growing = this.resizeUnfolded();
            const grewOpen = growing && !this.growShown;
            this.growShown = growing;
            // Another conversation in the box (doc 84 §4.3) opens on its
            // newest line, whatever was being read before it.
            const talk = this.conversationShown() ? (this.chat.friend()?.userId ?? null) : null;
            if (talk !== null) this.chat.conversation();
            const otherTalk = talk !== this.talkShown;
            this.talkShown = talk;
            if (otherTalk) this.followLatest = true;
            const box = this.logBox()?.nativeElement;
            if (!box) return;
            if (this.followLatest || grewOpen) box.scrollTop = box.scrollHeight;
            // Opening or closing swaps the log for a new element (the
            // resting one renders in the HUD dock, the open one here), and
            // unfolding grows the one box back, so a read position the
            // player scrolled to in the expanded log is carried across both.
            else if (box !== this.logShown || unfolded) box.scrollTop = this.logScrollTop;
            // The log drops its oldest lines as new ones land: what is being
            // read stays where it is.
            else if (this.logReading?.line.isConnected) {
                box.scrollTop += this.logReading.line.offsetTop - this.logReading.top;
                this.logReading.top = this.logReading.line.offsetTop;
            }
            this.logShown = box;
        });

        // The desktop composer's height (#6128 item 3, chat-composer-height.ts):
        // composing in the dock's corner it takes the larger of the base caps
        // and the free height in its own column, clear of the marked HUD.
        // Resting, folded and idle panels, and every touch layout, keep the
        // stylesheet's rules. Re-run on the keyboard, a floor starting or
        // ending and the scene changing; the sizer watches resizes itself.
        afterRenderEffect(() => {
            const panel = this.panelBox()?.nativeElement ?? null;
            const corner = this.logPlacement() === 'corner' && !this.overView();
            const state: ComposerState = !corner ? 'off' : this.chat.panelOpen() ? 'composing' : 'resting';
            this.keyboardOpen();
            this.store.dungeonActive();
            this.sceneKey();
            // Moved by the player on a floor, it keeps to the room its place has: nothing gives way to it there.
            const own = this.store.dungeonActive() && !this.tallContent();
            // Nor in its dock, where the other pieces are the player's.
            const docked = own && !this.floating() && this.phoneLayout.hudArranged();
            const leader = this.phoneLayout.hudMiddle();
            untracked(() => this.composerSizer.track(panel, state, own && this.floating(), docked ? this.leastComposer() : null, leader));
        });

        // A floor's composer on a touch screen on its side runs the width of
        // the screen, under the floating deck: L and R stood on Quick Chat and
        // the keyboard button. What it reaches steps aside until it closes.
        // Off a floor it is the dock's, in a lane already clear of the deck.
        afterRenderEffect(() => {
            const panel = this.panelBox()?.nativeElement ?? null;
            const over =
                this.pictureLog.open() || (this.chat.panelOpen() && this.logPlacement() === 'left' && !this.docked());
            const strip = this.strip()?.nativeElement ?? null;
            untracked(() => {
                this.deckCover.track(over ? panel : null);
                this.phoneLayout.logOnPicture.set(!this.onPicture() ? null : this.pictureLog.open() ? panel : strip);
            });
        });

        // The floating panel's box (#6128): solved again on a scene change, a
        // menu opening or closing, the UI size, the layout, a floor starting
        // or ending and the panel opening or folding, right after the render
        // that drew them. The window's size and the marked pieces' own boxes
        // are watched while it floats (watchPlacement).
        afterRenderEffect(() => {
            this.floatLayout();
            this.sceneKey();
            this.hubMenu.open();
            this.store.groundMenuOpen();
            this.store.moveWheelOpen();
            this.store.dungeonActive();
            this.uiSettings.scale();
            this.chat.panelOpen();
            this.logFolded();
            this.phoneLayout.logRoomPx();
            this.phoneLayout.logBesideBar();
            this.phoneLayout.logStand();
            this.phoneLayout.hudArranged();
            untracked(() => {
                this.placement.solve();
                this.publishCorner();
            });
        });

        // On a floor the log is one of the HUD's pieces (doc 116).
        effect(() => this.phoneLayout.logPiece.set(this.store.dungeonActive() && this.visible() && this.movable() ? this.logPiece : null));

        // The picker and the log changing places, a friend going offline
        // under the cursor or a channel going away removes what had focus:
        // put it back in the field before the browser's focusout reads as
        // the player leaving the panel.
        afterRenderEffect(() => {
            this.picking();
            this.chat.channels();
            if (this.friendsChannel()) this.chat.onlineFriends();
            untracked(() => {
                const doc = this.host.ownerDocument;
                if (!this.chat.panelOpen() || this.keyboardOpen() || this.quickOpen()) return;
                if (this.covered() || doc.activeElement !== doc.body) return;
                (this.talkInput() ?? this.panelBox())?.nativeElement.focus();
            });
        });

        // Track arrivals only: opening history must not re-announce old lines.
        // A direct message or a Guild line says itself below, wherever it sorts in the log.
        let announced: { entry: ChatEntry; line: string } | null = null;
        effect(() => {
            const entries = this.chat.entries();
            const latest = entries[entries.length - 1];
            untracked(() => {
                // A replayed earlier line is history the player walked into, not news.
                if (!latest || latest.direct || latest.guild || latest.peerId === CHAT_SELF || this.chat.isEarlier(latest)) return;
                const line = this.withChannel(latest, chatLineSpeech(latest));
                // The log moves for other reasons too, and an old line must
                // not talk over what was said since.
                if (announced?.entry === latest && announced.line === line) return;
                announced = { entry: latest, line };
                this.announcement.set(line);
            });
        });

        // The Pit gate's lines are the town chat's to say; a floor's log has
        // its own reader (Settings → Read log aloud).
        let heard: TurnMessage | undefined;
        effect(() => {
            const latest = this.pitGate.lines().at(-1);
            untracked(() => {
                if (latest && latest !== heard && !this.store.dungeonActive()) this.say(this.logView(latest).text);
                heard = latest;
            });
        });

        this.chat.openRequested.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.openAsAsked());
        this.chat.directReceived
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(entry => this.say(this.withChannel(entry, this.lineSpeech(entry))));
        this.chat.directFailed
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(({ name }) => this.say(this.t('story.chat.friends.unreachable', { name })));
        this.chat.guildUnheard
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.say(this.t('story.chat.guild.unheard')));
        effect(() => {
            const lost = this.lostKey();
            if (lost) untracked(() => this.say(this.t(lost)));
        });

        // Scene handoff (or the feature going away) mid-open: release the
        // input gate + close state. Not focus — the element that had it is
        // already gone, and there is no pill to hand it back to.
        // So does a floor locking chat under an open composer (a party
        // ending on a floor before the induction): there is no footer left.
        // Untracked writes: setInputFocused READS the gate, and tracked, a
        // focus on a locked floor's log re-ran this and dropped the gate it
        // had just raised.
        effect(() => {
            if (!this.visible() || this.chatLocked()) {
                untracked(() => {
                    this.channelMenu()?.close();
                    this.chat.panelOpen.set(false);
                    this.quickOpen.set(false);
                    this.actionsFor.set(null);
                    this.pickerOpen.set(false);
                    this.keyboardOpen.set(false);
                    this.chat.setInputFocused(false);
                });
            }
        });

        // (Leaving a party used to tear the wheel and the field down here.
        // Both survive solo now — doc 23 §7 — so there is nothing to drop:
        // the panel renders the same controls either side of the transition.)

        // Over a full view the dialog layer drives the pad and the arrow
        // keys there (its walk, A and B). Composing, all of them are the
        // chat's; at rest the walk goes on through the chat's controls, and B
        // with focus on one goes back to the view rather than out of it.
        effect(onCleanup => {
            if (!this.overView() || !this.visible()) return;
            const composing = this.chat.panelOpen();
            if (!composing && !this.focusWithin()) return;
            const panel = () => this.panelBox()?.nativeElement ?? this.host;
            onCleanup(
                this.dialogService.claimInput({
                    get element() {
                        return composing ? panel() : (panel().closest<HTMLElement>('[aria-modal="true"]') ?? panel());
                    },
                    cancel: () => {
                        this.releaseRestingFocus();
                        this.dialogService.ignoreHeldCancel();
                    },
                    selfDriven: composing,
                }),
            );
        });

        // The log over the picture (PictureLogService): when it can open, what
        // waits unread on its button, and the composer going when it goes.
        effect(() => {
            const live =
                (this.pictureLog.onCall() ? this.available() : this.visible()) &&
                this.onPicture() && this.store.dungeonActive() && !this.covered() && !this.store.groundMenuOpen();
            this.pictureLog.live.set(live);
            // The menu, a dialog or a scene takes the screen: it comes back as two lines.
            if (!live) this.pictureLog.open.set(false);
        });
        effect(() =>
            this.pictureLog.unread.set(
                this.onPicture() && !this.pictureLog.onCall() && !this.pictureLog.open() ? this.chat.unread() : 0,
            ),
        );
        // An open log reads what it shows: on Dungeon the chat lines wait, counted.
        effect(() => this.chat.linesHidden.set(this.logShows() === 'dungeon'));
        effect(() => {
            const open = this.pictureLog.open() || this.chat.panelOpen();
            if (open && this.logShows() !== 'dungeon' && this.chat.unread() > 0) this.chat.markRead();
        });
        effect(() => {
            // It opens at the newest line, and from there the player's
            // scrolling is the player's (`followLatest`).
            const open = this.pictureLog.open();
            untracked(() => {
                if (open) this.followLatest = true;
                else if (this.onPicture() && this.chat.panelOpen()) this.closePanel();
            });
        });

        // Wheel arrows navigate phrases — mirror into the movement gate so
        // browsing the wheel never walks the player (doc 23 §4). The channel
        // menu's too: its focus is in an overlay pane, outside the panel.
        effect(() => this.chat.wheelOpen.set(this.quickOpen() || this.channelMenuOpen()));

        // One place owns the fade clock, so the pad toggle, the pointer, the
        // keyboard, the scene-handoff force-close and every way of folding
        // (the arrow, the floor's L key, a setting) cannot each forget it.
        // Opening or unfolding wakes the log and stops the clock; closing
        // onto a folded log, or folding it, starts the clock. It also runs
        // once on construction, which is what makes an untouched folded
        // chat fade instead of sitting there forever.
        effect(() => {
            const open = this.chat.panelOpen();
            const folded = this.logFolded();
            untracked(() => {
                if (open || !folded) this.logIdle.set(false);
                this.armIdleFade();
            });
        });

        // The composer drawn somewhere else while the player is in it: the
        // touch buttons came up or went away, and the panel with its field
        // is a new one. Focus goes into it, as it does on opening.
        let wasDocked: boolean | null = null;
        afterRenderEffect(() => {
            const docked = this.docked();
            const moved = wasDocked !== null && wasDocked !== docked;
            wasDocked = docked;
            if (moved) untracked(() => this.focusTalkInput());
        });

        // The exact gate the SELECT handler above applies, mirrored for the
        // report shortcut, which shares the button (ChatService).
        effect(() =>
            this.chat.selectToggleLive.set(this.visible() && !this.logOnly() && !this.pickerBlocked()),
        );

        // The dungeon Menu's Chat row stands in for the footer `soloLog`
        // takes away, so it is offered to the same player.
        effect(() =>
            this.chat.menuOffered.set(this.visible() && this.soloTouchFloor() && this.inputDevice.isTouch()),
        );

        // A click or tap anywhere outside the open panel puts the composer
        // away (owner playtest 2026-11-14: "when I click out of the chat log,
        // it doesn't unexpand back to the normal view"). Capture phase, so a
        // canvas or a control that stops the event still counts, and on
        // window, not document: the touch deck's stick claims its press on
        // window and stops it there, so a document listener never heard the
        // player go back to walking, and a log left with focus held the
        // walker still until some other button was pressed (in-game report
        // 2026-12-25).
        window.addEventListener('pointerdown', this.onAnyPointerDown, { capture: true });

        this.destroyRef.onDestroy(() => {
            this.composerSizer.destroy();
            this.deckCover.track(null);
            this.phoneLayout.logOnPicture.set(null);
            this.phoneLayout.logPiece.set(null);
            this.pictureLog.live.set(false);
            this.pictureLog.open.set(false);
            this.placement.destroy();
            clearTimeout(this.announceTimer);
            window.removeEventListener('pointerdown', this.onAnyPointerDown, { capture: true });
            clearTimeout(this.idleTimer);
            this.chat.selectToggleLive.set(false);
            this.chat.menuOffered.set(false);
            this.chat.linesHidden.set(false);
            this.chat.panelOpen.set(false);
            this.chat.wheelOpen.set(false);
            this.chat.setInputFocused(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.SELECT] },
        });
        // No repeat: held, RB would open the list again, its cursor back at the top.
        this.gamepad.registerAction(PAD_ACTIONS.QUICK, {
            gamepad: { buttons: [LibGamepadButton.RB] },
            repeat: false,
        });
        // Nor B: held, it would close the list or menu it was pressed in and then the panel.
        this.gamepad.registerAction(PAD_ACTIONS.CLOSE, {
            gamepad: { buttons: [LibGamepadButton.B] },
            repeat: false,
        });
    }

    onDocumentKeydown(event: KeyboardEvent): void {
        // Log-only: T and Enter are the game's, and no composer is ever open.
        if (!this.visible() || this.logOnly() || this.covered()) return;
        if (
            event.defaultPrevented ||
            event.isComposing ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey
        )
            return;
        const target = event.target as HTMLElement | null;
        const editable =
            !!target &&
            (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable);
        if (event.key === 'Escape' && (this.chat.panelOpen() || this.pictureLog.open()) && !editable) {
            event.preventDefault();
            event.stopPropagation();
            this.backOut(event);
            return;
        }
        if (
            editable || event.repeat || this.store.groundMenuOpen() || this.store.moveWheelOpen() ||
            this.store.hudFocusActive()
        )
            return;
        if (event.key === CHAT_OPEN_KEY) {
            // Enter OPENS, it never closes: inside the composer it sends,
            // and a key that both sends and closes is a key that eats a
            // message. `domOwnsKey` keeps it off a focused button or link —
            // Enter there is that control's activation, not a chat opener.
            if (this.chat.panelOpen() || !this.enterOpensComposer() || domOwnsKey(event)) return;
            event.preventDefault();
            event.stopPropagation();
            this.openPanelByKey();
            return;
        }
        if ((CHAT_TOGGLE_KEYS as readonly string[]).includes(event.key.toLowerCase())) {
            event.preventDefault();
            event.stopPropagation();
            // A toggle, not an opener: the key that got you in gets you out.
            // `editable` bailed out above, so this never eats a typed letter.
            if (this.chat.panelOpen()) this.closePanel();
            else this.openPanelByKey();
        }
    }

    /**
     * Opened by a key that types nothing itself, with a line right behind it:
     * the field takes focus in this same task, or with the next render where
     * it is not drawn yet. `focusTalkInput`'s timer alone comes after every
     * key and frame already queued, which on a slow computer was over a
     * second of typing: none of it was in the line, and over the pond every
     * "e" in it was a strike (2026-12-26).
     */
    private openPanelByKey(): void {
        this.openPanel();
        const focus = (): boolean => {
            const field = this.talkInput()?.nativeElement;
            if (!field || !this.chat.panelOpen() || this.keyboardOpen() || this.quickOpen() || this.covered()) return false;
            // Read-only at rest, until the next render says otherwise.
            field.readOnly = false;
            field.focus();
            return true;
        };
        if (!focus()) afterNextRender(() => void focus(), { injector: this.injector });
    }

    protected openPanel(withKeyboard = false): void {
        if (this.pickerBlocked() || this.chatLocked()) return;
        this.channelMenu()?.close();
        // Over a full view the d-pad walks to the chat, and only the
        // on-screen keyboard can type what comes next.
        const byPad = this.overView() && this.inputDevice.device() === 'gamepad';
        this.keyboardOpen.set((withKeyboard || byPad) && this.canTalk());
        this.quickOpen.set(false);
        this.chat.panelOpen.set(true);
        // Writing in the log already open leaves it where it is being read.
        if (!this.pictureLog.open()) this.followLatest = true;
        if (this.onPicture()) this.pictureLog.open.set(true);
        if (this.logShows() !== 'dungeon') this.chat.markRead();
        this.focusTalkInput();
    }

    /**
     * Return focus to the canvas so Space/Enter act on the game after closing,
     * unless it has already gone somewhere else on purpose: a click away that
     * landed on another control leaves focus on that control.
     */
    protected closePanel(restoreFocus = true): void {
        this.channelMenu()?.close();
        this.keyboardOpen.set(false);
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.actionsFor.set(null);
        this.pickerOpen.set(false);
        this.chat.panelOpen.set(false);
        this.chat.setInputFocused(false);
        this.chat.noteUiClose();
        if (restoreFocus)
            setTimeout(() => {
                if (
                    this.destroyRef.destroyed ||
                    this.chat.panelOpen() ||
                    this.covered()
                )
                    return;
                const active = document.activeElement;
                const panel = this.panelBox()?.nativeElement;
                if (active instanceof HTMLElement && active !== document.body && !panel?.contains(active)) {
                    return;
                }
                this.focusGame(panel, true);
            });
    }

    protected openQuick(): void {
        if (this.logOnly() || !this.chat.quickChatReady()) return;
        this.keyboardOpen.set(false);
        this.quickGroup.set(null);
        this.quickIndex.set(0);
        this.quickOpen.set(true);
    }

    protected onQuickSelected(event: LibGameMenuSelectEvent<QuickPick>): void {
        const pick = event.option.value;
        if (!pick) return;
        if (pick.type === 'group') {
            this.quickGroup.set(pick.id);
            this.quickIndex.set(0);
            return;
        }
        if (pick.type === 'channels') {
            this.openChannelMenu(true);
            return;
        }
        const sent = this.chat.sendQuickChat(pick.id);
        if (!sent) this.sayRefused();
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        if (sent && this.phoneLayout.logOverBar()) this.closePanel();
        else this.focusTalkInput();
    }

    protected onQuickBack(): void {
        if (this.quickGroup() !== null) {
            this.quickGroup.set(null);
            this.quickIndex.set(0);
        } else {
            this.quickOpen.set(false);
            this.focusTalkInput();
        }
    }

    protected onLogScroll(event: Event): void {
        // Folded, the only scroll this box sees is the browser clamping it
        // as its rows go: not the player's, so it must not overwrite where
        // they were reading, or decide whether they were following.
        if (this.logFolded()) return;
        const box = event.target as HTMLElement;
        this.logScrollTop = box.scrollTop;
        this.followLatest =
            box.scrollTop + box.clientHeight >= box.scrollHeight - LOG_STICK_EPSILON_PX;
        const line = this.followLatest
            ? undefined
            : Array.from(box.children).find((row): row is HTMLElement => row instanceof HTMLElement && row.offsetTop + row.offsetHeight > box.scrollTop + (box.firstElementChild as HTMLElement).offsetTop);
        this.logReading = line ? { line, top: line.offsetTop } : null;
    }

    /**
     * Restart the idle fade. Open = suspended (the player is reading it);
     * resting and unfolded = no clock at all (it stays expanded, owner
     * 2026-12-17, #6941); resting and folded = it fades again
     * `chatIdleFadeMs` after the newest line.
     */
    private armIdleFade(): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        if (this.chat.panelOpen() || !this.logFolded()) return;
        this.idleTimer = setTimeout(() => {
            // Focus in the panel is a player reading it: hold the fade off
            // until focus leaves (onPanelFocusOut arms it again). A drag
            // holds it off too: its drop arms it again.
            if (this.focusWithin() || this.drag) return;
            this.logIdle.set(true);
            // Nothing visible is holding a read position any more, so the
            // next line the player is shown is the newest one.
            this.followLatest = true;
        }, BALANCE.chatIdleFadeMs);
    }

    /**
     * Focus came into the panel, by a click, a tap or Tab: chat holds the
     * game's keys while it is here (the walker's arrows among them, which
     * the log and the handles answer themselves), and the log wakes from
     * its idle fade and stays awake, so a Tab from the head lands on a log
     * it can see rather than skipping a hidden one.
     */
    protected onPanelFocusIn(event: FocusEvent): void {
        const panel = event.currentTarget as HTMLElement;
        this.chat.setInputFocused(true, { holds: () => panel.contains(panel.ownerDocument.activeElement) });
        this.focusWithin.set(true);
        if (this.logIdle()) this.logIdle.set(false);
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
    }

    /**
     * Focus left the panel. Tab or Shift+Tab out of the composer is the
     * keyboard's click outside (owner 2026-12-09): the composer rests, the
     * draft kept, and focus stays where the key sent it. Focus going into
     * an overlay (the channel menu's) or a dialog is not leaving.
     *
     * Focus going NOWHERE (no `relatedTarget`) is read once the dispatch is
     * over: Tab past the page's last control hands focus to the browser's
     * own toolbar and leaves nothing focused here, which is leaving; the
     * window losing focus (another app) leaves the field focused, which is
     * not, and neither is a control inside the panel redrawn under focus
     * that the widget puts focus back into, nor the whole panel redrawn
     * somewhere else (a touch screen's composer opening out of the dock).
     */
    protected onPanelFocusOut(event: FocusEvent): void {
        const panel = event.currentTarget as HTMLElement;
        const to = event.relatedTarget;
        if (to instanceof Node && panel.contains(to)) return;
        // The press that took it is still down (`closeAfterPress`).
        const pressed = this.pressedAway;
        this.chat.setInputFocused(false);
        this.focusWithin.set(false);
        if (to === null) {
            setTimeout(() => {
                if (this.destroyRef.destroyed || panel.contains(document.activeElement)) return;
                // The panel itself redrawn, not focus leaving it: on a touch
                // screen opening the composer moves the surface out of the
                // dock (`docked`), and Chromium fires the removed field's
                // focusout, with no relatedTarget, from the removal. The
                // panel drawn in its place is the one `focusTalkInput` puts
                // focus into.
                if (!panel.isConnected) return;
                if (pressed) return;
                if (this.chat.panelOpen() && !this.covered()) this.closePanel(false);
                else this.armIdleFade();
            });
            return;
        }
        if (
            to instanceof Element &&
            this.chat.panelOpen() &&
            !pressed &&
            !this.covered() &&
            !to.closest('.cdk-overlay-container')
        ) {
            this.closePanel(false);
            return;
        }
        this.armIdleFade();
    }

    /**
     * The transcript's rows are ONE tab stop, the log (owner 2026-12-09: a
     * list is one stop, walked with the arrows). While composing its rows
     * are buttons (a line's mute toggle, a stranger's Report), each out of
     * the Tab order; from the log or a row, Up and Down step through them,
     * Home and End go to the oldest and the newest, and from the log itself
     * the first arrow lands on the newest row, the one in view. CDK's
     * `FocusKeyManager` does the stepping (no wrap: the ends stay put), over the rows enabled now (the
     * transcript grows under it, so it is built per press). With no row
     * to walk (at rest the rows are disabled; a floor's own lines are never
     * buttons) the arrows scroll the log a line, and Home and End to its
     * ends, here rather than by the browser (doc 86 §6 row 7): the pad's
     * d-pad arrives as a synthesized arrow, which scrolls nothing by itself,
     * so a pad could not read back up the log. At either end the key is
     * left unanswered, so the pad's step goes on to the next control.
     * PageUp / PageDown, and the pad's LT / RT, page it (`pageLog`).
     */
    protected onLogKeydown(event: KeyboardEvent): void {
        if (!LOG_ROW_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
        const box = event.currentTarget as HTMLElement;
        const rows = Array.from(box.querySelectorAll<HTMLButtonElement>(LOG_ROW_SELECTOR));
        if (rows.length === 0) {
            if (event.shiftKey) return;
            if (scrollListBy(box, Array.from(box.children), SCROLL_KEYS[event.key])) event.preventDefault();
            return;
        }
        event.preventDefault();
        // Each row as the manager's option: its `focus(origin)` is not the
        // DOM's `focus(options)`.
        const keys = new FocusKeyManager(rows.map(row => ({ focus: () => row.focus() })));
        const at = rows.indexOf(event.target as HTMLButtonElement);
        // By `key`, not through `onKeydown`, which reads the deprecated
        // `keyCode` (0 on a synthesized event, the pad's d-pad included).
        if (event.key === 'Home') keys.setFirstItemActive();
        else if (event.key === 'End' || at < 0) keys.setLastItemActive();
        else {
            keys.updateActiveItem(at);
            if (event.key === 'ArrowUp') keys.setPreviousItemActive();
            else keys.setNextItemActive();
        }
        keys.destroy();
    }

    /**
     * A page of the log (PageUp / PageDown, the pad's LT / RT) while focus is
     * on it or one of its rows: `appPmdPager` on the log, so it is the page
     * owner then and the dungeon's wheels stand down (doc 86 §2.4).
     */
    protected pageLog(direction: PageDirection): void {
        const box = this.logBox()?.nativeElement;
        if (box) scrollListBy(box, Array.from(box.children), direction > 0 ? 'page-down' : 'page-up');
    }

    protected onPanelKeydown(event: KeyboardEvent): void {
        if (this.covered()) return;
        // Keep Tab native and stop scene/global menu hotkeys from the whole bar,
        // including a collapsed dungeon transcript being read with the keyboard.
        // Keyup still reaches Phaser so a key held before opening cannot stick.
        if (event.key === 'Escape' && !event.isComposing) {
            event.preventDefault();
            this.backOut(event);
        } else if (!this.quickOpen() && !this.actionsFor()) {
            this.onDocumentKeydown(event);
        }
        event.stopPropagation();
    }

    protected onInputKeydown(event: KeyboardEvent): void {
        // Keys typed into the field must never leak to scene hotkeys
        event.stopPropagation();
        if (event.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            this.sendTeamTalk();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            this.backOut(event);
        }
    }

    /**
     * Escape, one step at a time: out of a line's actions menu, back to that
     * line; out of the friend picker, back to the conversation it was opened
     * over; and otherwise out of the composer. A held key is one step.
     */
    private backOut(event: KeyboardEvent): void {
        if (event.repeat) return;
        if (this.actionsFor()) this.closeActions();
        else if (this.picking() && this.chat.friend()) this.closeFriendPicker();
        else if (this.pictureLog.open()) this.closePictureLog();
        else this.closePanel();
    }

    /**
     * The floor's footer at rest IS the chat input (owner 2026-11-03): a
     * click, tap or focus on it opens the composer there. While composing
     * these are the controls' ordinary jobs.
     */
    protected onTalkFocus(): void {
        if (!this.chat.panelOpen()) this.openPanel();
    }

    protected onQuickPress(): void {
        if (!this.chat.panelOpen()) this.openPanel();
        this.openQuick();
    }

    protected onKeyboardPress(): void {
        if (!this.chat.panelOpen()) this.openPanel(true);
        else this.toggleKeyboard();
    }

    protected onSendPress(): void {
        if (!this.chat.panelOpen()) this.openPanel();
        else this.sendTeamTalk();
    }

    /** The resting footer's prompt: the key that opens it, by device. */
    protected readonly restingPlaceholder = computed(() => {
        if (this.inputDevice.isTouch()) return this.t('dungeon.hud.log.input_touch');
        const keyboardKey = this.enterOpensComposer() ? 'Enter' : CHAT_KEY_LABEL;
        return this.t('dungeon.hud.log.input', { key: this.inputDevice.choose(keyboardKey, 'SELECT') });
    });

    protected toggleKeyboard(): void {
        this.keyboardOpen.update(open => !open);
        if (!this.keyboardOpen()) this.focusTalkInput();
    }

    /**
     * Send, and stay in the field for the next line.
     *
     * Owner, 2026-12-17 (#6941 bug 3): after Enter sends, the next message
     * must not need a click. So a successful send clears the draft and
     * keeps the composer open, with focus in `.talk-input`: from Enter
     * focus never left, and from a pointer press on Send `focusTalkInput`
     * puts it back. This replaces the owner's 2026-09-21 rule ("once you
     * send the input, it should close the text input"). The ways out are
     * the composer's own and unchanged: Escape, the corner arrow, a click
     * or tap outside, Tab or Shift+Tab out, pad B or SELECT, and T, Y or /
     * from outside the field.
     *
     * With the on-screen keyboard open nothing moves: the player is in its
     * grid, several presses deep, and the field is read-only under it.
     * `focusTalkInput` already leaves focus alone while the grid is up.
     *
     * A REFUSED send (throttled, filtered, empty, Team Talk off) leaves the
     * composer open with the draft intact, so a player never loses a line
     * without being told. On Friends and Guild it also says why (`sayRefused`).
     */
    protected sendTeamTalk(text = this.talkInput()?.nativeElement.value ?? this.draft()): void {
        if (!this.chat.sendTeamTalk(text)) {
            if (text.trim()) this.sayRefused();
            return;
        }
        this.draft.set('');
        const input = this.talkInput()?.nativeElement;
        if (input) input.value = '';
        if (this.phoneLayout.logOverBar()) this.closePanel();
        else this.focusTalkInput();
    }

    protected isMutedEntry(entry: ChatEntry): boolean {
        return entry.peerId !== 'self' && this.chat.isMuted(entry.name);
    }

    /**
     * Open the actions menu for another player's line (owner 2026-12-10):
     * it stands where the transcript was until Back, Escape or B, or a
     * choice that hands the player on (View profile).
     */
    protected openActions(entry: ChatEntry): void {
        if (entry.peerId === CHAT_SELF || !this.chat.panelOpen()) return;
        this.keyboardOpen.set(false);
        this.quickOpen.set(false);
        this.actionsFor.set(entry);
    }

    /** Back from the actions menu to the transcript, focus on the line it was about. */
    protected closeActions(): void {
        const entry = this.actionsFor();
        if (!entry) return;
        this.actionsFor.set(null);
        const key = this.lineKey(entry);
        afterNextRender(
            () => {
                const row = this.panelBox()?.nativeElement.querySelector<HTMLElement>(`[data-chat-line="${key}"]`);
                if (row && !row.matches(':disabled')) row.focus();
                else this.focusTalkInput();
            },
            { injector: this.injector },
        );
    }

    /** View profile put the sender's card up: it takes focus, so chat closes without taking it back. */
    protected onActionsHandedOff(): void {
        this.actionsFor.set(null);
        this.closePanel(false);
    }

    /** A line's key in the transcript: its sender and their `seq`, which the log keeps unique. */
    protected lineKey(entry: ChatEntry): string {
        return `${entry.peerId}:${entry.seq}`;
    }

    /**
     * A line as a screen reader hears it, its channel first (doc 84: every
     * line says its channel). A line nobody else heard has none.
     */
    private withChannel(entry: ChatEntry, line: string): string {
        const channel = this.chat.channelOf(entry);
        if (!channel) return line;
        return this.t('story.chat.channel.speech', { channel: this.t(CHAT_CHANNEL_KEYS[channel]), line });
    }

    /** The name a row draws: a direct message of ours says who it went to. */
    protected rowName(entry: ChatEntry): string {
        if (!entry.direct || entry.peerId !== CHAT_SELF) return entry.name;
        return this.t('story.chat.friends.to', { name: entry.direct.name });
    }

    /** A line without its channel, as it is spoken: a direct message says who to whom. */
    private lineSpeech(entry: ChatEntry): string {
        if (!entry.direct) return chatLineSpeech(entry);
        const key = entry.peerId === CHAT_SELF ? 'story.chat.friends.youTo' : 'story.chat.friends.toYou';
        return chatLineSpeech({ ...entry, name: this.t(key, { name: entry.direct.name }) });
    }

    // ─── the channel menu and the friend picker (doc 84 §3, §4.3) ───

    protected toggleChannelMenu(): void {
        if (this.channelMenuOpen()) this.channelMenu()?.toggle(this.channelButton()!.nativeElement);
        else this.openChannelMenu();
    }

    /** Open the channel menu on its button, in place of whatever menu the panel holds. */
    private openChannelMenu(fromQuick = false): void {
        const trigger = this.channelButton()?.nativeElement;
        const menu = this.channelMenu();
        if (!trigger || !menu) return;
        const from = document.activeElement;
        this.channelsFromQuick = fromQuick;
        this.channelReturn = () => {
            if (fromQuick) this.resumeTyping();
            // Focus was in a menu that this one took the place of.
            else if (!from?.isConnected) this.focusTalkInput();
            else if (from instanceof HTMLElement && from !== document.body) from.focus({ preventScroll: true });
        };
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.actionsFor.set(null);
        menu.toggle(trigger, this.filterShown() ? this.panelBox()?.nativeElement.querySelector<HTMLElement>('.input-row') : null);
    }

    /** Out of the channel menu with nothing picked: focus goes back to where it was. */
    protected returnFromChannels(): void {
        // The same Escape or B must not reach the game as well.
        this.chat.noteUiClose();
        this.channelReturn();
    }

    protected onChannelPicked(channel: ChatChannel): void {
        this.chat.noteUiClose();
        // Friends asks who, every time, on a pad: it has no other way to
        // change it. The picker takes focus there, not the field.
        const asksWho = channel === 'friends' && this.channelsFromQuick;
        if (!asksWho) this.channelReturn();
        this.pickChannel(channel);
        if (asksWho) this.openFriendPicker();
    }

    /** What the floor's log shows, picked in the same menu and said aloud; the log goes to its newest line. */
    protected onFilterPicked(filter: ChatLogFilter): void {
        this.returnFromChannels();
        this.followLatest = true;
        this.uiSettings.setChatLogFilter(filter);
        this.say(this.filterLabel());
    }

    /** Pick a channel, said aloud: who hears the next line changes under focus. */
    private pickChannel(channel: ChatChannel): void {
        if (!this.chat.channels().includes(channel)) return;
        this.chat.setChannel(channel);
        this.pickerOpen.set(false);
        const nobodyPicked = channel === 'friends' && !this.chat.friend();
        if (nobodyPicked) {
            // The picker needs the composer, and the log's place in it.
            if (!this.chat.panelOpen()) this.openPanel();
            else if (this.quickOpen() || this.actionsFor()) {
                this.quickOpen.set(false);
                this.actionsFor.set(null);
                this.focusTalkInput();
            }
        }
        const says = this.channelSays(channel);
        this.say(
            nobodyPicked && this.chat.onlineFriends().length === 0
                ? `${says} ${this.t('story.chat.friends.noneOnline')}`
                : says,
        );
    }

    protected toggleFriendPicker(): void {
        if (this.picking()) this.closeFriendPicker();
        else this.openFriendPicker();
    }

    private openFriendPicker(): void {
        this.quickOpen.set(false);
        this.actionsFor.set(null);
        this.keyboardOpen.set(false);
        this.pickerOpen.set(true);
        afterNextRender(() => this.friendPicker()?.focus(), { injector: this.injector });
    }

    private closeFriendPicker(): void {
        this.pickerOpen.set(false);
        this.resumeTyping();
    }

    /** B in the picker: back to the conversation, or out of chat with nobody picked. */
    protected onPickerBack(): void {
        if (this.chat.friend()) this.closeFriendPicker();
        else this.closePanel();
    }

    protected onFriendPicked(friend: ChatFriend): void {
        this.chat.setFriend(friend.userId);
        this.closeFriendPicker();
        this.say(this.channelSays('friends'));
    }

    /**
     * Asked for from outside the panel: Message on a friend's row or card
     * (the conversation just picked), or the dungeon Menu's Chat row (the
     * channel as it was left).
     */
    private openAsAsked(): void {
        if (!this.visible()) return;
        this.actionsFor.set(null);
        this.pickerOpen.set(false);
        this.openPanel(this.inputDevice.device() === 'gamepad');
        if (this.friendsChannel()) this.say(this.channelSays('friends'));
    }

    /** Back to the field, with the on-screen keyboard for a pad, as SELECT opens it. */
    private resumeTyping(): void {
        this.keyboardOpen.set(this.inputDevice.device() === 'gamepad' && this.canTalk());
        this.focusTalkInput();
    }

    /**
     * Why a line was not sent, where the reason is the Friends or the Guild
     * channel's. The channel gone, the next press sends to whoever is left to hear it, which
     * is what this says.
     */
    private sayRefused(): void {
        if (this.chat.lostChannel()) {
            this.chat.setChannel('town');
            const hears = this.session.inWorld()
                ? this.channelSays('town')
                : this.t(this.session.isActive() ? 'story.chat.channel.nowTeam' : 'story.chat.solo');
            this.say(`${this.t('story.chat.friends.notSent')} ${hears}`);
        } else if (this.friendsChannel()) {
            this.say(this.t(this.chat.friend() ? 'story.chat.friends.notSent' : 'story.chat.friends.pickFirst'));
        } else if (this.guildChannel()) {
            this.say(this.t('story.chat.friends.notSent'));
        }
    }

    protected rowLabel(entry: ChatEntry): string {
        // The tier, first, in the order the row draws it. The badge beside
        // the name is an image inside a labelled button, so this string is
        // the ONLY place a screen reader can learn the sender's rank.
        const rank = this.rankBadge(entry)?.label;
        const said = entry.text || entry.glyph;
        const line = this.withChannel(
            entry,
            entry.direct ? this.lineSpeech(entry) : rank ? `${rank} ${entry.name}: ${said}` : `${entry.name}: ${said}`,
        );
        // A resting row is disabled (read-only history), so the name must
        // not offer an action the row cannot perform — 4.1.2, and the same
        // reason a self line never offers it either.
        if (entry.peerId === 'self' || !this.chat.panelOpen()) return line;
        const muted = this.chat.isMuted(entry.name) ? ` (${this.t('story.chat.mutedChip')})` : '';
        return `${line}${muted} — ${this.t('story.chat.actions.open')}`;
    }

    /**
     * A dungeon log line is stored as a `dungeon.log.*` key + params (doc 30
     * §1.7) and resolved HERE, at render — which is what makes a language
     * switch re-translate scrollback instead of freezing it.
     */
    protected logText(message: TurnMessage): string {
        return translateLine(message, (key, params) => this.t(key, params));
    }

    /** The line as drawn: sentence, tone and segments (doc 69 §5.2). */
    protected logView(message: TurnMessage, times = 1): DungeonLogView {
        return dungeonLogView(message, aprilFoolsTranslate((key, params) => this.t(key, params), this.clock.gameDay()), times);
    }

    // ─── the dungeon log's place and fold (doc 69 §3 [F], ticket H8) ───

    protected readonly touch = inject(TouchDeviceService);
    protected readonly uiSettings = inject(UiSettingsService);
    protected readonly phoneLayout = inject(PhoneLayoutService);
    protected readonly deck = inject(TouchDeckService);

    /** The log over the picture of a phone held upright, and its panel's id, which the touch row's button names. */
    protected readonly pictureLog = inject(PictureLogService);
    protected readonly pictureLogId = PICTURE_LOG_ID;
    private readonly inputBindings = inject(InputBindingsService);

    /**
     * Where the log rests (`ChatLogPlacement`), which `PhoneLayoutService`
     * owns: bottom-left on a desktop, in every scene, beside the HUD's bottom
     * bar on a floor (doc 69 §3 [F], owner 2026-11-06), and on a touch screen
     * on its side while its touch buttons are hidden; under the canvas on a
     * touch screen held upright; and top-left while the buttons are up on a
     * touch screen on its side (owner 2026-12-23), whose stick has the
     * bottom-left.
     */
    protected readonly logPlacement = computed(() => {
        const view = this.dock.view();
        if (view) return view.compact() ? 'under-canvas' : 'corner';
        return this.phoneLayout.chatLogPlacement();
    });

    /**
     * The dock lane the log takes: the start lane for the desktop's corner
     * and the top-left on a touch screen on its side (the dock's stylesheet
     * places that lane up there while the touch buttons are up), the end row
     * under an upright canvas. Over a full view, that view's lanes.
     */
    protected readonly dockSide = computed((): HudDockSide => {
        const view = this.dock.view();
        if (view) return view.compact() && this.chat.panelOpen() ? 'beside' : 'view';
        const placement = this.logPlacement();
        if (placement === 'picture') return 'picture';
        return placement === 'corner' || placement === 'left' ? 'start' : 'end';
    });

    /**
     * A floor on a phone held upright: the log rests as two lines on the
     * picture (`ChatLogStripComponent`), and open it is this panel over the
     * picture and the touch row, to read while walking and to write in.
     * `PictureLogService.open` says which; a composer is always the open one.
     */
    protected readonly onPicture = computed(() => this.logPlacement() === 'picture');

    /** A quick wheel, the quick items' panel or the waiting screen stands where the log is. */
    protected readonly underWheel = computed(() =>
        this.onPicture()
            ? this.store.moveWheelOpen() || this.phoneLayout.itemWheelOpen() || this.phoneLayout.itemsPanelOpen()
                || (this.phoneLayout.logUnderWait() && !this.pictureLog.open())
            : (this.phoneLayout.logAway() || this.phoneLayout.logUnderWait()) && !this.chat.panelOpen(),
    );

    /** The strip was pressed. Focus that was on it goes on into the log it opened. */
    protected openPictureLog(focused: boolean): void {
        this.pictureLog.toggle();
        if (focused && this.pictureLog.open()) {
            afterNextRender(() => this.logBox()?.nativeElement.focus(), { injector: this.injector });
        }
    }

    /** The open log put away, a composer in it too. Focus in it goes back to the game. */
    private closePictureLog(): void {
        this.pictureLog.open.set(false);
        if (this.chat.panelOpen()) return; // the effect closes the composer with it
        this.chat.noteUiClose();
        this.releaseRestingFocus(true);
    }

    /**
     * Folded: the resting log shows its newest two lines. One fold for the
     * one log, so folding it in the square folds it on the floor too (the
     * floor's L key and the chevron write the same preference).
     */
    protected readonly logFolded = computed(
        () =>
            !this.chat.panelOpen() &&
            !this.onPicture() &&
            this.restsFolded(),
    );

    /** Folded whenever it rests. Open while the HUD is arranged, where there is the room for it: it is placed at the size it can reach. */
    private readonly restsFolded = computed(
        () =>
            !(this.phoneLayout.hudArranging() && !this.phoneLayout.snug()) &&
            this.uiSettings.dungeonHudPrefs(this.phoneLayout.phone(), this.phoneLayout.logSnug()).log === 'collapsed',
    );

    /**
     * Off a floor on a touch screen as short as a phone held sideways
     * (`UI_SHORT_SCREEN_QUERY`). An 844x390 phone, and about 844x300 with
     * Safari's tab bar, has no height for a resting log (owner 2026-11-30,
     * an iPhone 13 Pro), so there the chat rests as its icon (`iconOnly`),
     * and opens where the icon stood.
     */
    protected readonly shortRest = computed(
        () => this.touch.isTouchDevice() && this.phoneLayout.short() && !this.store.dungeonActive(),
    );

    // ─── moved and resized by the player (#6128 items 1, 2 and 4) ───

    /**
     * The handles render, and a saved layout is read, only where the panel
     * rests bottom-left (`PhoneLayoutService.chatLogMovable`: a desktop, and
     * a tablet while its touch buttons are hidden; never a phone layout).
     * Everywhere else the placement is the layout's and the saved one waits:
     * it is stored as fractions and solved against the screen each time it
     * is drawn, so it comes back on screen whatever the screen is by then.
     * Nor over a full view, whose own controls it would be dragged onto.
     */
    protected readonly movable = computed(() => !this.overView() && this.phoneLayout.chatLogMovable());

    /** The saved layout while it applies, or null (the docked panel). */
    private readonly floatLayout = computed(() => {
        const layout = this.movable() ? this.uiSettings.chatLayout() : undefined;
        // Put in the corner, with no room for it beside the bar: over the bar, docked, until there is.
        return !layout || (layout.corner && this.phoneLayout.logOverBar()) ? null : layout;
    });

    /**
     * Floating: a saved layout on a desktop. The panel leaves the HUD dock
     * for screen space and registers no dock item, so the dock's start lane
     * reaches nothing.
     */
    protected readonly floating = computed(() => this.floatLayout() !== null);

    /** The size the player gave the log where it rests on the bar, in its dock. */
    private readonly onBarSize = computed(() => {
        const layout = this.movable() && this.phoneLayout.logOverBar() ? this.uiSettings.chatLayout() : undefined;
        return layout?.corner && layout.overBar ? layout : null;
    });

    /**
     * That size, held to the room there is over this bar. The lane's own
     * lengths (`.hud-dock-start`) say where it starts and where Face does. Its
     * height is the log's alone: folded it is its line, and the composer grows
     * by its own rule.
     */
    protected readonly onBarStyle = computed((): Record<string, string> | null => {
        const size = this.onBarSize();
        if (!size) return null;
        const { overBarMaxShare, overBarTopEm } = BALANCE.chatFloat;
        const most = `calc(var(--ui-box-w, 1920px) * var(--ui-scale, 1) * ${overBarMaxShare})`;
        const width = `max(var(--line-least), min(${size.widthEm}em, ${most}, calc(var(--line-end) - var(--line-start))))`;
        if (!this.cornerExpanded() || this.chat.panelOpen()) return { width };
        return {
            width,
            height: `min(${size.heightEm}em, calc(var(--chat-box-h) - var(--hud-bar-block-size, 0px) - ${overBarTopEm}em))`,
            'min-height': '0',
            '--chat-dock-h': 'none',
        };
    });

    protected readonly floatStep = BALANCE.chatFloat.stepPx;
    protected readonly floatLargeStep = BALANCE.chatFloat.largeStepPx;

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly moveHandle = viewChild<ElementRef<HTMLButtonElement>>('moveHandle');
    private readonly resizeHandle = viewChild<ElementRef<HTMLButtonElement>>('resizeHandle');

    /** Where the floating panel is drawn: `solveFloatingRect` over the saved layout. Never saved back. */
    private readonly placement = new FloatingPanelPlacement({
        document: this.host.ownerDocument,
        margin: BALANCE.chatFloat.marginPx,
        panel: () => this.panelBox()?.nativeElement ?? null,
        layout: () => this.floatLayout(),
        frame: panel => {
            const frame = this.panelFrame(panel);
            // A HUD piece in its way squeezes a log only so far, and then moves
            // it aside: only the player makes it narrower than that.
            const widthEm = Math.min(this.floatLayout()?.widthEm ?? 0, BALANCE.chatFloat.squeezeWidthEm);
            const width = Math.max(frame.minSize.width, widthEm * frame.emPx);
            return { ...frame, minSize: { ...frame.minSize, width } };
        },
        tightHeight: ({ emPx }) =>
            this.chat.panelOpen() && this.store.dungeonActive() && !this.tallContent() ? BALANCE.chatFloat.composerTightEm * emPx : undefined,
        home: (layout, frame) => {
            const stood = layout.corner ? null : this.stoodByHud();
            this.foldedCut.set(stood !== null && this.foldedHeight > stood.rect.bottom - stood.rect.top + 1);
            if (!layout.corner) return stood;
            const corner = this.corner(frame.emPx);
            const rect = cornerRect(layout, corner, frame);
            // On a floor the party panel stops over it, and the bar is past
            // its room. An open composer wider than that room keeps off the bar.
            const fits = rect.right - rect.left <= corner.maxWidth + 1;
            // Open, it moves none of the player's pieces, and keeps off those in its box. The ones beside it may be nearer than its own gap.
            if (this.chat.panelOpen() && this.store.dungeonActive() && this.phoneLayout.hudArranged() && !this.tallContent()) {
                return { rect, yields: piece => fits && !noticeRectsIntersect(piece.getBoundingClientRect(), rect) };
            }
            return {
                rect,
                yields: piece =>
                    this.store.dungeonActive() &&
                    piece.closest(!fits ? '.side-wrap' : this.phoneLayout.hudArranged() ? '.hud-frame' : '.side-wrap, .bottom-bar') !== null,
            };
        },
    });

    /** As tall as the folded log asks to be, client px; 0 before it was drawn. */
    private foldedHeight = 0;
    /** The HUD has less room than that for it. */
    private readonly foldedCut = signal(false);

    /** The log as the dungeon HUD's arranger asks for it (`LogPiece`). An open composer leaves the pieces where they were. */
    private readonly logPiece: LogPiece = {
        folded: this.restsFolded,
        composing: this.chat.panelOpen,
        opensTo: () => {
            const panel = this.panelBox()?.nativeElement;
            return panel && this.logFolded() ? this.expandedHeight(panel, this.logPiece.frame()) : null;
        },
        frame: () => {
            const frame = this.panelFrame(this.panelBox()?.nativeElement ?? null);
            return { ...frame, minSize: { ...frame.minSize, width: chatMinWidth(frame.emPx) } };
        },
        onBar: () => {
            const panel = this.panelBox()?.nativeElement;
            if (!panel || !this.movable() || this.floating() || !this.phoneLayout.logOverBar()) return null;
            const emPx = this.logPiece.frame().emPx;
            // As narrow as the room beside the bar it would stand there instead (`fitsCorner`).
            const least = Math.max(chatFooterWidth(emPx, this.touch.isTouchDevice()), (this.phoneLayout.logRoomPx() ?? 0) + 2);
            return { least, usual: this.onBarSize() ? this.usualOnBar(panel) : null };
        },
        wants: () => {
            const layout = this.floatLayout();
            if (!layout || layout.corner) return null;
            const rect = layoutToRect(layout, this.logPiece.frame());
            const panel = this.panelBox()?.nativeElement;
            if (panel && this.logFolded()) {
                // All of its two lines, though a short room may cut them.
                const lines = panel.querySelector('.chat-log');
                this.foldedHeight = panel.getBoundingClientRect().height + (lines ? lines.scrollHeight - lines.clientHeight : 0);
            }
            return this.restsFolded() && this.foldedHeight > 0 ? { ...rect, top: Math.max(rect.top, rect.bottom - this.foldedHeight) } : rect;
        },
    };

    /** A whole footer, and a line over it. */
    private leastComposer(): PanelSize {
        const { emPx } = this.logPiece.frame();
        return { width: chatFooterWidth(emPx, this.touch.isTouchDevice()), height: BALANCE.chatFloat.composerTightEm * emPx };
    }

    /** Measured with the player's size off for that one read. */
    private usualOnBar(panel: HTMLElement): PanelSize {
        const own = panel.style.cssText;
        for (const name of ['width', 'height', 'min-height', '--chat-dock-h']) panel.style.removeProperty(name);
        const { width, height } = panel.getBoundingClientRect();
        panel.style.cssText = own;
        return { width, height };
    }

    /** Where the HUD's rules stand it, clear of every piece. Null while they have no answer for this place, or the composer needs more than it. */
    private stoodByHud(): { readonly rect: NoticeRect; yields(piece: Element): boolean } | null {
        const stand = this.phoneLayout.logStand();
        const wants = stand && this.logPiece.wants();
        if (!stand || !wants || (['left', 'top', 'right', 'bottom'] as const).some(side => Math.abs(wants[side] - stand.wants[side]) > 0.5)) return null;
        const { rect } = stand;
        const room = this.chat.panelOpen() ? chatFooterWidth(this.em(), this.touch.isTouchDevice()) : 0;
        if (rect.right - rect.left < room || (this.chat.panelOpen() && this.restsFolded())) return null;
        return { rect, yields: piece => piece.closest('.hud-frame') !== null };
    }
    /** The panel's width mid-drag, client px, where the docked one is previewed in place. */
    private readonly previewWidth = signal<number | null>(null);
    /** The widget's `em` when it was last measured, px. */
    private readonly em = signal(12);

    /**
     * Too narrow for the footer's field (`chatFooterWidth`) and resting: the
     * head and the footer are down to their buttons, and the composer opens
     * wider than the log.
     */
    protected readonly narrow = computed(() => {
        if (this.chat.panelOpen()) return false;
        const at = this.livePlaced() ?? (this.floating() ? this.placement.placed() : null);
        const width = at ? at.rect.right - at.rect.left : this.previewWidth();
        return width !== null && width < chatFooterWidth(this.em(), this.touch.isTouchDevice()) - 0.5;
    });

    /** The bottom-left corner a player can put the panel in: the HUD's left line and foot, and the room there. */
    private corner(emPx: number): PanelCorner {
        const doc = this.host.ownerDocument;
        const drawn = doc.querySelector('#game-container')?.getBoundingClientRect();
        const view = { left: 0, bottom: doc.defaultView?.innerHeight ?? 0, width: doc.defaultView?.innerWidth ?? 0 };
        const box = drawn && drawn.height > 0 ? drawn : { ...view, height: view.bottom };
        const gutter = (16 / HUD_EM_DESIGN_PX) * emPx;
        const room = this.store.dungeonActive() ? this.phoneLayout.logRoomPx() : null;
        return {
            left: box.left + gutter,
            bottom: box.bottom - gutter,
            maxWidth: room ?? box.width - 2 * gutter,
            maxHeight: this.store.dungeonActive() ? box.height * BALANCE.chatFloat.cornerMaxShare : box.height - 2 * gutter,
        };
    }

    /** Tells the party panel how far up a log in the corner reaches, on a floor. */
    private publishCorner(): void {
        const at = this.floatLayout()?.corner && this.store.dungeonActive() && this.visible() ? this.placement.placed() : null;
        const folded = this.cornerExpanded() ? null : this.panelBox()?.nativeElement.getBoundingClientRect().height;
        const box = this.host.ownerDocument.querySelector('#game-container')?.getBoundingClientRect();
        const top = at && at.rect.bottom - (folded ?? at.rect.bottom - at.rect.top);
        this.phoneLayout.cornerLogPx.set(top !== null && box ? Math.max(0, Math.ceil(box.bottom - top)) : 0);
    }
    /** The floating panel's preview while a handle drags it. */
    private readonly livePlaced = signal<LivePlacedRect | null>(null);
    /** A resize is growing the collapsed panel: its fold is lifted for the preview (`collapsedDragRects`). */
    protected readonly resizeUnfolded = signal(false);
    /**
     * A pointer is pressed on a handle: the drag it makes is a pointer's,
     * and anything else (an arrow, the d-pad, the stick) is a step. The
     * handle moves a panel by a pointer only while one is pressed on it (it
     * captures it), so this is what tells the two apart for a resize of the
     * collapsed panel (`ResizeInput`).
     */
    private handlePointer = false;

    protected onHandlePointer(event: PointerEvent, down: boolean): void {
        if (!down) this.handlePointer = false;
        else if (event.button === 0 && event.isPrimary !== false) this.handlePointer = true;
    }
    private drag: LayoutDrag | null = null;
    protected readonly layoutDragging = signal(false);
    private announceTimer: ReturnType<typeof setTimeout> | undefined;

    /**
     * The floating panel's inline box: its left edge, its foot (a 'bottom',
     * so the composer grows from it by the composer-height rule), its width
     * and, resting with the log shown (or mid-drag), its height. Folded it
     * is the newest two lines and idle its footer, as docked, and so is its
     * drag preview (#6941 bug 1); composing it starts at its resting height
     * and grows (`ComposerHeightSizer`).
     */
    protected readonly floatStyle = computed((): Record<string, string> | null => {
        if (!this.floating()) return null;
        const live = this.livePlaced();
        const at = live ?? this.placement.placed();
        if (!at) return null;
        const { rect, viewportHeight } = at;
        const style: Record<string, string> = {
            left: `${rect.left}px`,
            bottom: `${viewportHeight - rect.bottom}px`,
            width: `${rect.right - rect.left}px`,
        };
        const heightPx = `${rect.bottom - rect.top}px`;
        if (live) {
            if (live.sized) style['height'] = heightPx;
        } else if (this.chat.panelOpen()) style['min-height'] = heightPx;
        else if (this.cornerExpanded()) style['height'] = heightPx;
        // Made narrow, two lines can wrap to more than the whole log takes.
        // Nor more than the HUD has for it: short of that it is free to grow, and is measured again when it does.
        else style['max-height'] = this.foldedCut() ? heightPx : `${Math.max(rect.bottom - rect.top, (this.floatLayout()?.heightEm ?? 0) * this.em())}px`;
        return style;
    });

    /** The screen and the widget's `em`, as the geometry wants them. */
    private panelFrame(panel: HTMLElement | null): PanelFrame {
        const view = this.host.ownerDocument.defaultView;
        const own = view?.getComputedStyle(this.host);
        const emPx = Number.parseFloat(own?.fontSize ?? '') || 12;
        this.em.set(emPx);
        // The screen's safe area, 0 on a desktop (the host's --chat-safe-*).
        const safe = (edge: string) => Number.parseFloat(own?.getPropertyValue(`--chat-safe-${edge}`) ?? '') || 0;
        // The head rides half a button above the panel's box: the top inset
        // keeps it on screen.
        let headroom = 0;
        if (panel) {
            const top = panel.getBoundingClientRect().top;
            for (const part of Array.from(panel.querySelectorAll<HTMLElement>('.log-head > *'))) {
                const rect = part.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) headroom = Math.max(headroom, top - rect.top);
            }
        }
        return {
            viewport: { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 },
            insets: {
                top: safe('top') + Math.ceil(headroom),
                right: safe('right'),
                bottom: safe('bottom'),
                left: safe('left'),
            },
            emPx,
            minSize: {
                width: this.chat.panelOpen() ? chatFooterWidth(emPx, this.touch.isTouchDevice()) : chatMinWidth(emPx),
                height: BALANCE.chatFloat.minHeightEm * emPx,
            },
        };
    }

    /**
     * A handle began a drag: remember where the panel stands. A collapsed
     * panel (#6941 bug 1) is dragged at its own height, and what it would
     * save is the expanded panel's: the saved layout's height when it
     * floats, the docked panel's measured unfolded height when docked.
     * A resize that grows it is the exception (owner 2026-12-17): it grows
     * from the collapsed height, unfolded, and its drop ends it expanded at
     * the dragged size, a pointer's once past the minimum height, a key's or
     * a pad's from its first step (`collapsedDragRects`).
     *
     * A faded panel wakes HERE, before anything is measured: a grab by a
     * press focuses the handle after this (`LibGameDragHandle.grab`), and
     * that focus would wake it mid-drag and change the box under the
     * preview. Woken, it holds still until the drop (`armIdleFade`).
     */
    protected onLayoutDragStart(kind: PanelDragKind): void {
        const panel = this.panelBox()?.nativeElement;
        if (!panel || this.drag) return;
        const collapsed = !this.cornerExpanded();
        if (collapsed) this.wakeForGrab(panel);
        const docked = !this.floating();
        const start = this.dragStartRect(panel, collapsed);
        const from = this.dragFrom(start, docked);
        const full = this.panelFrame(panel);
        // Sized in the corner of a floor it stops at the bar.
        const room = kind === 'resize' && from === 'corner' && this.store.dungeonActive() ? this.phoneLayout.logRoomPx() : null;
        const right = room === null ? 0 : full.viewport.width - start.left - Math.max(room, start.right - start.left);
        const frame = right > full.insets.right ? { ...full, insets: { ...full.insets, right } } : full;
        this.drag = {
            session: new PanelDrag(kind, start, frame, collapsed ? this.expandedHeight(panel, frame) : null),
            from,
            docked,
            panel,
            saved: { transform: panel.style.transform, width: panel.style.width, height: panel.style.height },
        };
        this.layoutDragging.set(true);
    }

    /** What a drag takes the panel from: the corner, the bar it stands on where there is no room beside it, or anywhere else. */
    private dragFrom(start: NoticeRect, docked: boolean): LayoutDrag['from'] {
        if (!this.phoneLayout.logOverBar()) return docked || this.floatLayout()?.corner ? 'corner' : 'open';
        if (docked) return 'over-bar';
        const box = this.host.ownerDocument.querySelector<HTMLElement>('#game-container');
        const reach = Number.parseFloat(box?.style.getPropertyValue(HUD_BAR_BLOCK_SIZE_VAR) ?? '');
        const top = box && reach > 0 ? box.getBoundingClientRect().bottom - reach : null;
        return top !== null && Math.abs(start.bottom - top) <= BALANCE.chatFloat.cornerSnapPx ? 'over-bar' : 'open';
    }

    /**
     * What a drop saves. The panel is in the corner when it was moved there,
     * was sized there, or was made narrow enough over the bar for the room
     * beside it. Moved there, it is cut to that room if it has to be.
     */
    private droppedLayout({ session, from }: LayoutDrag, rect: NoticeRect): ChatLayout {
        const { kind, start, frame } = session;
        const width = rect.right - rect.left;
        const layout = rectToLayout(clampPanelRect(rect, frame), frame);
        const saved = this.floatLayout();
        // An open composer is wider than the log it opened from: a drag that
        // left the width alone keeps the log's own.
        const kept = saved && this.chat.panelOpen() && Math.abs(width - (start.right - start.left)) < 1 ? saved.widthEm : layout.widthEm;
        const corner = this.corner(frame.emPx);
        const least = chatMinWidth(frame.emPx);
        if (kind === 'resize' ? from === 'corner' || (from === 'over-bar' && width <= corner.maxWidth) : entersCorner(start, rect, corner) && corner.maxWidth >= least) {
            return { ...layout, widthEm: kind === 'move' ? Math.min(kept, corner.maxWidth / frame.emPx) : kept, corner: true };
        }
        return { ...layout, widthEm: kept };
    }

    /**
     * Where the panel stands as a drag begins. Floating, that is its solved
     * place (solved again as a drop is saved), not the box on screen: a
     * second arrow press can come before the first is drawn, and measured
     * there it started from the old box and saved that over the first
     * (nightly 2026-12-28: a widened chat went back to its old width). Only
     * a height the content decides (collapsed, or the composer grown past
     * its box) is the drawn one.
     */
    private dragStartRect(panel: HTMLElement, collapsed: boolean): NoticeRect {
        const { left, top, right, bottom } = panel.getBoundingClientRect();
        const at = this.floating() ? this.placement.placed()?.rect : null;
        if (!at) return { left, top, right, bottom };
        const drawn = bottom - top;
        const placed = at.bottom - at.top;
        const height = collapsed ? drawn : this.chat.panelOpen() ? Math.max(drawn, placed) : placed;
        return { left: at.left, top: at.bottom - height, right: at.right, bottom: at.bottom };
    }

    /**
     * Out of the idle fade now, the class too, so the box measured next is
     * the one dragged. The class goes even when the signal is already down:
     * focus coming into the panel (a Tab onto the handle) wakes the signal,
     * and a press before the next render would measure the faded box still
     * standing, which a resize then grows from.
     */
    private wakeForGrab(panel: HTMLElement): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        if (this.logIdle()) this.logIdle.set(false);
        panel.classList.remove('idle');
    }

    /**
     * The collapsed panel's expanded height, px: the saved layout's when it
     * floats; docked, the panel measured with its fold lifted for that one
     * read (the dock's rule decides it: its content between the dock's floor
     * and cap), never the collapsed height nor the drag's minimum.
     */
    private expandedHeight(panel: HTMLElement, frame: PanelFrame): number {
        const layout = this.floatLayout() ?? this.onBarSize();
        if (layout) return layout.heightEm * frame.emPx;
        const folded = panel.classList.contains('log-folded');
        panel.classList.remove('log-folded');
        const height = panel.getBoundingClientRect().height;
        if (folded) panel.classList.add('log-folded');
        return height;
    }

    /** Movement since the drag began: the panel follows, held to the screen and the minimum size. */
    protected onLayoutDragMove({ dx, dy }: LibGameDragDelta): void {
        const drag = this.drag;
        if (!drag) return;
        const { session } = drag;
        const { drawn, unfolded } = session.move(dx, dy, this.handlePointer);
        if (session.expandedHeight !== null) {
            // Made taller, the fold is lifted for the preview: the whole log
            // in the grown box, its newest line at the foot. Its box grows
            // from the collapsed height, so lifting it moves nothing.
            this.resizeUnfolded.set(unfolded);
            // The docked preview's height is written now, not at the next
            // render, so its fold goes with it (the class the render writes).
            if (drag.docked) drag.panel.classList.toggle('log-folded', !unfolded && this.logFolded());
        }
        const sized = session.expandedHeight === null || unfolded;
        if (drag.docked) this.previewDocked(drag, drawn, sized);
        else this.livePlaced.set({ rect: drawn, viewportHeight: session.frame.viewport.height, sized });
    }

    /**
     * The drag ended. Committed, the rectangle is saved (clamped), and a
     * docked panel starts floating; cancelled, it goes back where it was.
     * Either way it is said politely. A handle that held focus on a docked
     * panel holds it on the floating one, which is drawn anew.
     */
    protected onLayoutDragEnd({ committed }: LibGameDragEnd): void {
        const drag = this.drag;
        if (!drag) return;
        this.drag = null;
        const { kind, rect, expands } = drag.session;
        if (drag.docked) {
            drag.panel.style.transform = drag.saved.transform;
            drag.panel.style.width = drag.saved.width;
            drag.panel.style.height = drag.saved.height;
            // Its fold back as the render last wrote it, which may never have
            // seen the preview lift it (onLayoutDragMove).
            drag.panel.classList.toggle('log-folded', this.logFolded());
        }
        this.livePlaced.set(null);
        this.previewWidth.set(null);
        this.resizeUnfolded.set(false);
        this.layoutDragging.set(false);
        // The fade held off for the drag; its clock starts again now.
        this.armIdleFade();
        if (!committed || !rect) {
            this.announceLayout('story.chat.layout.restored');
            return;
        }
        const handle = kind === 'move' ? this.moveHandle() : this.resizeHandle();
        const hadFocus = !!handle && this.host.ownerDocument.activeElement === handle.nativeElement;
        const layout = this.droppedLayout(drag, rect);
        const folded = this.logFolded();
        // It was opened over the bar to be sized; there it rests as one line again.
        if (layout.corner && this.phoneLayout.logOverBar()) this.uiSettings.foldSnugLog();
        this.uiSettings.setChatLayout(layout);
        // Now, not after the next render: the next press may not wait for it.
        this.placement.solve();
        if (expands) this.followLatest = true;
        if (this.logFolded() !== (folded && !expands)) {
            // The collapsed panel grown by its grip ends expanded at the
            // size it was let go at (owner 2026-12-17), showing what the
            // preview showed: the newest line at the foot. A pointer let go
            // short of the minimum height is not here: it stays collapsed,
            // the width kept.
            // The bar's line and the corner keep a fold each: a drag from one
            // to the other leaves the log as it was.
            this.toggleLogFold();
        }
        this.announceLayout(kind === 'move' ? 'story.chat.layout.moved' : 'story.chat.layout.resized');
        if (drag.docked && hadFocus) {
            setTimeout(() => {
                if (this.destroyRef.destroyed) return;
                const next = kind === 'move' ? this.moveHandle() : this.resizeHandle();
                next?.nativeElement.focus();
            });
        }
    }

    /**
     * The docked panel previewed in place: its size inline, then a transform
     * that puts its box on the preview. Measured rather than derived, so it
     * holds however the dock's lane lays its item out. The panel is redrawn
     * floating on a drop, and its styles put back on a cancel. A collapsed
     * panel (not `sized`) keeps its own height: only its width is written
     * (a grown one's height is taken back off), and its measured foot is put
     * on the preview's.
     */
    private previewDocked(drag: LayoutDrag, rect: NoticeRect, sized: boolean): void {
        const panel = drag.panel;
        this.previewWidth.set(rect.right - rect.left);
        panel.style.transform = '';
        panel.style.width = `${rect.right - rect.left}px`;
        panel.style.height = sized ? `${rect.bottom - rect.top}px` : drag.saved.height;
        const at = panel.getBoundingClientRect();
        panel.style.transform = `translate(${rect.left - at.left}px, ${rect.bottom - at.bottom}px)`;
    }

    /** A layout change, said politely. */
    private announceLayout(key: string): void {
        this.say(this.t(key));
    }

    /** Said politely, the same words twice said twice. */
    private say(text: string): void {
        clearTimeout(this.announceTimer);
        if (this.announcement() !== text) {
            this.announcement.set(text);
            return;
        }
        this.announcement.set('');
        this.announceTimer = setTimeout(() => this.announcement.set(text), 50);
    }

    protected toggleLogFold(): void {
        this.uiSettings.toggleDungeonHudFold('log', this.phoneLayout.phone(), this.phoneLayout.logSnug());
    }

    // ─── the corner arrow, in every state (owner playtest 2026-11-14) ───

    /**
     * Whether the log is showing in full right now, which is what the corner
     * arrow's `aria-expanded` and its chevron say. Composing it always is
     * (the composer never folds), and resting it is unless it is folded to
     * its newest two lines (and, off a floor, perhaps faded to its footer:
     * only a folded log fades, so the fold alone decides this).
     *
     * The arrow used to exist only at rest, and the idle fade took it with
     * the log, so after closing the composer the owner watched it appear and
     * vanish and was left with T or the field as the only way back in. It
     * now renders in both states and the fade leaves it standing.
     */
    protected readonly cornerExpanded = computed(() => this.chat.panelOpen() || !this.logFolded());

    /**
     * What a press on it does. Expanded it collapses: the composer goes back
     * to the resting log (the same as Escape or a click away, the draft
     * kept), and the resting log folds to its newest two lines. Collapsed it
     * unfolds to the whole log, the faded one brought back, and it stays
     * that way however long it is quiet (owner 2026-12-17, #6941).
     *
     * At rest it never opens the composer (owner 2026-11-14, asked between
     * that and this): T, Enter or the field do that, and the arrow keeps the
     * fold reachable by mouse and touch, not only by the floor's L key.
     */
    protected onCornerPress(): void {
        if (this.onPicture()) {
            this.closePictureLog();
            return;
        }
        if (this.chat.panelOpen()) {
            this.closePanel();
            return;
        }
        // Resting, the arrow is the fold: collapsed means folded (faded or
        // not), and unfolding clears the fade and stops its clock (the fade
        // effect in the constructor).
        this.toggleLogFold();
    }

    protected cornerLabel(): string {
        if (this.chat.panelOpen()) return this.t('story.chat.collapse');
        return this.t(this.cornerExpanded() ? 'dungeon.hud.log.collapse' : 'dungeon.hud.log.expand');
    }

    /**
     * "Battle log (L)", from the bound key, on a floor at rest, where that
     * key folds it. Anywhere else no key does, so the hint is its name.
     */
    protected cornerHint(): string {
        if (!this.store.dungeonActive() || this.chat.panelOpen()) return this.cornerLabel();
        const label = this.t('dungeon.hud.log.fold');
        const token = this.inputBindings.keysFor(INPUT_ACTIONS.DUNGEON_FOLD_LOG)[0];
        return token
            ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p as Record<string, string | number>)) })
            : label;
    }

    // ─── the click away ───

    /**
     * Outside = not in the panel and not in an overlay: the channel menu's
     * pane is the chat's, and a dialog opened over the composer owns its own
     * clicks, and `pickerBlocked` already stands chat down while one is up.
     *
     * Any press outside the channel menu puts that away first. One in the
     * panel gives focus back where it was before the menu, and then moves it
     * on itself if it lands on something that takes it.
     *
     * Composing, a press outside puts the composer away. Resting, it hands
     * the keys back (owner 2026-12-06, a floor on local1: "clicking the chat
     * log … focus stuck on it, and the leader cannot move until I press
     * Escape"). A click on the resting log focuses it (the panel and the log
     * are click-focusable), and `focusin` raises chat's input gate, which
     * every scene's movement reads. A press on the game never took that focus
     * away: Phaser cancels the canvas's mousedown, so the browser moves focus
     * nowhere, and the gate stayed up until Escape.
     */
    private readonly onAnyPointerDown = (event: PointerEvent): void => {
        if (this.covered()) return;
        const target = event.composedPath()[0] ?? event.target;
        if (!(target instanceof Node)) return;
        const inPanel = this.panelBox()?.nativeElement.contains(target) ?? false;
        const menu = this.channelMenu();
        // The button's own press closes it by itself (its click, below).
        if (menu?.isOpen() && !menu.contains(target) && !this.channelButton()?.nativeElement.contains(target)) {
            menu.close();
            if (inPanel) this.returnFromChannels();
        }
        if (inPanel) return;
        const element = target instanceof Element ? target : target.parentElement;
        if (element?.closest('.cdk-overlay-container')) return;
        if (!this.chat.panelOpen()) this.releaseRestingFocus();
        else if (this.overView()) this.closeAfterPress();
        else this.closePanel();
    };

    /** A press outside the composer over a full view is down: it goes once that press is over. */
    private pressedAway = false;

    /**
     * Over a full view the composer shares the room with the view's own
     * controls (`HudDockView`), so putting it away moves them. Done on the
     * press, that would take a button out from under the finger before its
     * click; so it waits for the click, or, for a press that ends in none,
     * as long as a tap may take to make one.
     */
    private closeAfterPress(): void {
        if (this.pressedAway) return;
        this.pressedAway = true;
        const done = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const close = (afterMs: number) => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                done.abort();
                this.pressedAway = false;
                if (!this.destroyRef.destroyed && this.chat.panelOpen()) this.closePanel();
            }, afterMs);
        };
        const options = { capture: true, signal: done.signal };
        window.addEventListener('click', () => close(0), options);
        for (const type of ['pointerup', 'pointercancel']) {
            window.addEventListener(type, () => close(BALANCE.touchDeckTapSettleMs), options);
        }
    }

    /**
     * Resting, focus has no business staying in the panel once the player
     * has gone back to the game: drop the input gate at once (no grace,
     * since no key is in flight on a pointer press; the pad's B keeps it, so
     * the same press never reaches the game) and give focus to the game. A press that lands on another control still moves focus there,
     * after this, as the browser's own default.
     *
     * The dungeon HUD's focus mode is left alone while it owns the log: the
     * game's canvas taking focus (below) is what ends that mode, so the
     * HUD's own `focusin` reads it the same way.
     */
    private releaseRestingFocus(grace = false): boolean {
        const panel = this.panelBox()?.nativeElement;
        const active = document.activeElement;
        if (!panel || !(active instanceof HTMLElement) || !panel.contains(active)) return false;
        this.chat.setInputFocused(false, { grace });
        this.focusGame(panel);
        return true;
    }

    /**
     * Focus on the game: the Phaser canvas, so Space and Enter act on the
     * game. A 3D view hides that canvas, and a hidden element takes no
     * focus, so whatever in the panel still holds it lets go instead (the
     * composer would otherwise keep every key: Escape for a notice, the
     * walk keys). Over a full view the game is that view.
     */
    private focusGame(panel: HTMLElement | undefined, fallbackToPanel = false): void {
        const view = this.dock.view();
        const canvas = this.scenes.getCurrentScene()?.game.canvas;
        if (view) {
            view.focusBack();
        } else if (canvas) {
            canvas.tabIndex = -1;
            canvas.focus({ preventScroll: true });
        } else if (fallbackToPanel) {
            panel?.focus();
        }
        const still = document.activeElement;
        if (still instanceof HTMLElement && panel?.contains(still) && !(fallbackToPanel && still === panel)) still.blur();
    }

    /** Wait for the conditional input, and never steal focus from a newer dialog. */
    private focusTalkInput(): void {
        setTimeout(() => {
            if (
                this.destroyRef.destroyed ||
                !this.chat.panelOpen() ||
                this.quickOpen() ||
                (this.keyboardOpen() && this.canTalk()) ||
                this.covered()
            )
                return;
            const target = this.talkInput()?.nativeElement ?? this.panelBox()?.nativeElement;
            target?.focus();
        });
    }
}
