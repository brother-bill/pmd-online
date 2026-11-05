import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import {
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatKeyboardComponent } from './chat-keyboard.component';
import { HudIconComponent } from '../dungeon-hud-overlay/hud-icon.component';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { QUICK_CHAT_GROUPS, quickChatKey } from '../../../config/quick-chat.config';
import { BALANCE } from '../../../config/balance.config';
import { ChatTranscript, type TranscriptLine } from '../../../lib/chat/chat-transcript';
import { translateLine } from '../../../lib/dungeon/turn-system/log-line';
import type { TurnMessage } from '../../../lib/dungeon/turn-system/entity-types';
import { CHAT_SELF, worldCarriesChatKind } from '../../../lib/chat/chat-protocol';
import type { ChatEntry } from '../../../lib/chat/chat-protocol';
import { domOwnsKey } from '../../../lib/input/scope-phaser-keyboard';
import {
    CHAT_PANEL_NUDGE_FAST_MULTIPLIER,
    CHAT_PANEL_NUDGE_PX,
    clampChatPanelPosition,
    readChatPanelPosition,
    writeChatPanelPosition,
    type ChatPanelPosition,
} from '../../../lib/chat/chat-panel-position';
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
 * came back to chat).
 */
import { sceneClaimsEnter, WORLD_SCENES } from '../../../config/scene-registry';
import { rankBadgeView } from '../../../config/rank.config';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { HudDockItemDirective } from '../hud-dock/hud-dock-item.directive';
import type { HudDockSide } from '../hud-dock/hud-dock.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService } from '../../../../core/services/phone-layout/phone-layout.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { keyName } from '../../dialog/controls-dialog/controls-labels';
import { dungeonLogView, LOG_TONE_GLYPHS, type DungeonLogView } from './dungeon-log-view';

/** Gamepad actions — chat-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'chatToggle',
    QUICK: 'chatQuickWheel',
    CLOSE: 'chatClose',
} as const;

/** Who hears a line said now — see `ChatWidgetComponent.reach`. */
type ChatReach = 'solo' | 'world' | 'party' | 'worldParty';

/** Quick Chat menu payload: a group drill-down or a sendable phrase. */
type QuickPick = { type: 'group'; id: string } | { type: 'phrase'; id: string };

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

/**
 * Screen-space chat bar, shared with the dungeon's combat transcript.
 *
 * ── Two states, and the resting one is nearly invisible ────────────────
 *
 * Owner, 2026-09-21: "The chat in the dungeon is still intrusive… The
 * default state for the chat should be its transparent view, with no search
 * input." So the panel has exactly two states and `chat.panelOpen()` is the
 * flag that names them:
 *
 * - **resting** (`.resting`, the default) — history only. The backdrop is
 *   gone entirely, every row carries its own scrim so the TEXT keeps its
 *   1.4.3 contrast over an arbitrary tileset, nothing in it is focusable
 *   and the whole panel is `pointer-events: none` except the one button
 *   that opens the composer. It cannot be in the way because it is not
 *   there to be hit — which also means it cannot be SCROLLED here, by a
 *   pointer or by the keyboard. Reading back through the transcript is
 *   what composing is for, and it is one key away (2.1.1 is satisfied by
 *   that route, not by a tab stop into a log nothing can reach).
 * - **composing** (`chat.panelOpen()`) — the panel as it has always been:
 *   opaque enough to read against, input focused, rows clickable to mute.
 *
 * T (also Y or /) toggles between them, ENTER opens the composer where the
 * scene has not already claimed the key (`enterOpensComposer`), SENDING
 * returns to resting and hands focus back to the game, and Escape returns
 * to resting without sending.
 *
 * The panel is also draggable and remembers where it was dropped
 * (`chat-panel-position.ts`) — by pointer from the grip, or by arrow keys
 * while the grip has focus, because a drag-only affordance fails 2.1.1.
 *
 * Only peer chat gets a polite live announcement. Resting and quiet for
 * `BALANCE.chatIdleFadeMs`, the log fades out and leaves the compact Chat
 * button behind.
 *
 * Outside a dungeon the resting transcript used to be dungeon-only: shut,
 * the hub showed the bare pill and a teammate's line lived on only as a
 * speech bubble and an unread count (owner 2026-09-29: chat "should be
 * viewable in the logs … especially in multiplayer rooms like in the hub
 * world"). Now the pill is only what a map with nothing said yet shows; the
 * first line turns it into the same resting log, with the same fade.
 */
@Component({
    selector: 'app-chat-widget',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameMenuComponent,
        ChatKeyboardComponent,
        RankBadgeComponent,
        NgTemplateOutlet,
        HudDockItemDirective,
        HudIconComponent,
    ],
    host: {
        '(document:keydown)': 'onDocumentKeydown($event)',
        '(window:resize)': 'onViewportResize()',
    },
    template: `
        <!-- The widget's one surface, written once and rendered in one of two
             places (#3112). At rest it is the HUD dock's corner item
             (app-hud-dock, inside the canvas box); open, or parked where the
             player dragged it, it renders here, in screen space against the
             viewport, as it always has. inDock says which. -->
        <ng-template #surface let-inDock>
        <!-- The bare pill is only for a hub or district with nothing said
             yet. Once a line exists it rests as the transcript, exactly as
             the dungeon does, so a party standing in the square can read
             each other without opening anything (owner 2026-09-29). -->
        @if (showPill()) {
        <button
            #pillButton
            type="button"
            libGameBtn variant="secondary" class="chat-pill"
            [class.in-dock]="inDock"
            [class.has-unread]="chat.unread() > 0"
            (click)="openPanel()"
            [attr.aria-keyshortcuts]="shortcutLabel()"
            [attr.title]="pillTitle()"
            [attr.aria-label]="pillLabel()">
            <!-- A bare 💬 was the entire affordance in T1, and in the
                         corner of a busy tileset it reads as scenery. The word
                         is what makes it a button; both are aria-hidden because
                         pillLabel is the accessible name. -->
            <span class="pill-glyph" aria-hidden="true">💬</span>
            <span class="pill-text" aria-hidden="true">{{ t('story.chat.pill') }}</span>
            <!-- The badge is decorative: the count it draws is already
                         in the button's accessible name (pillLabel), which is
                         the only place a player who cannot see it can get it. -->
            @if (chat.unread() > 0) {
            <span class="unread" aria-hidden="true">{{ chat.unread() }}</span>
            }
        </button>
        } @else {
        <section
            #panelBox
            class="chat-panel"
            [class.in-dock]="inDock"
            [class.with-keyboard]="keyboardOpen()"
            [class.resting]="!chat.panelOpen()"
            [class.in-dungeon]="store.dungeonActive()"
            [class.log-folded]="logFolded()"
            [class.dock-start]="inDock && dockSide() === 'start'"
            [class.placed]="!!parkedAt()"
            [class.idle]="logIdle() && !store.dungeonActive()"
            [style.left.px]="parkedAt()?.x ?? null"
            [style.top.px]="parkedAt()?.y ?? null"
            [style.right]="parkedAt() ? 'auto' : null"
            [style.bottom]="parkedAt() ? 'auto' : null"
            tabindex="-1"
            data-lib-focus-target
            (keydown)="onPanelKeydown($event)"
            (focusin)="chat.setInputFocused(true)"
            (focusout)="onPanelFocusOut($event)"
            [attr.aria-label]="panelTitle()">
            <h2 class="panel-title sr-only">{{ panelTitle() }}</h2>
            <!-- Move handle. Composing only, because resting deliberately
                 takes no pointer events at all — the owner's "no input, out
                 of the way" state cannot also be a drag target. One key
                 (T or Enter) is the way to reach it. -->
            @if (store.dungeonActive()) {
            <!-- The floor's log is one HUD panel (owner 2026-11-03): its
                 name, and the arrow that folds it to the newest line in the
                 top-right corner. No close button: Esc, B or sending puts
                 the composer away, and the panel itself stays. -->
            <div class="log-head">
                <span class="log-title" aria-hidden="true">{{ t('dungeon.hud.log.title') }}</span>
                @if (!chat.panelOpen()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="log-fold"
                    [attr.aria-expanded]="!logFolded()"
                    [attr.aria-label]="t(logFolded() ? 'dungeon.hud.log.expand' : 'dungeon.hud.log.collapse')"
                    [attr.title]="logFoldHint()"
                    (mousedown)="$event.preventDefault()"
                    (click)="toggleLogFold()">
                    <app-hud-icon [name]="logFolded() ? 'chevron-up' : 'chevron-down'" />
                </button>
                }
            </div>
            } @else if (chat.panelOpen()) {
            <div class="panel-header">
                <button
                    #dragGrip
                    type="button"
                    libGameBtn variant="secondary" class="drag-grip"
                    [attr.aria-label]="t('story.chat.move.label')"
                    [attr.title]="t('story.chat.move.hint')"
                    [attr.aria-describedby]="moveHintId"
                    (pointerdown)="onGripPointerDown($event)"
                    (pointermove)="onGripPointerMove($event)"
                    (pointerup)="onGripPointerUp($event)"
                    (pointercancel)="onGripPointerUp($event)"
                    (keydown)="onGripKeydown($event)">
                    <span aria-hidden="true">⠿</span>
                </button>
                <!-- The keyboard path, spelled out where a screen reader
                     lands on the grip: arrows move, Shift moves further,
                     Home puts it back (WCAG 2.1.1, and 2.5.7's
                     single-pointer alternative to the drag). -->
                <p class="sr-only" [attr.id]="moveHintId">{{ t('story.chat.move.hint') }}</p>
            </div>
            }
            @if (quickOpen()) {
            <lib-game-menu
                class="quick-menu"
                [options]="quickOptions()"
                [(activeIndex)]="quickIndex"
                [ariaLabel]="t('story.chat.quickTitle')"
                [keyboardEnabled]="!dialogService.hasOpenDialogs()"
                [gamepadEnabled]="!dialogService.hasOpenDialogs()"
                (selected)="onQuickSelected($event)"
                (back)="onQuickBack()" />
            <button type="button" libGameBtn variant="secondary" (click)="closePanel()">
                {{ t('story.chat.close') }}
            </button>
            } @else {
            <div
                #logBox
                class="chat-log"
                role="log"
                data-lib-cursor
                data-hud-group="log"
                aria-live="off"
                (scroll)="onLogScroll($event)"
                [attr.tabindex]="chat.panelOpen() || store.hudFocusActive() ? 0 : -1"
                [attr.aria-label]="panelTitle()">
                @for (line of transcript(); track line.id) { @if (line.kind === 'dungeon') {
                <!-- Doc 69 §5.2: names bold and coloured by side, numbers
                     bold, a glyph per tone. The row's accessible name is the
                     plain sentence, so nothing is announced twice and the
                     colour carries no meaning the words do not. -->
                @let view = logView(line.message);
                <p class="message" [attr.data-tone]="view.tone" [attr.aria-label]="view.text">
                    <svg class="tone-glyph" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
                        <path fill-rule="evenodd" [attr.d]="toneGlyphs[view.tone]" />
                    </svg>
                    @for (seg of view.segments; track $index) {
                    @switch (seg.kind) {
                    @case ('text') {<span>{{ seg.text }}</span>}
                    @case ('entity') {<b class="who" [attr.data-side]="seg.side">{{ seg.text }}</b>}
                    @default {<b>{{ seg.text }}</b>}
                    } }
                </p>
                } @else { @let entry = line.entry;
                <!-- A row is a mute toggle while COMPOSING and a plain
                     transcript line while resting: disabled takes it out of
                     the tab order and off the pointer, which is what "no
                     focus ring, does not eat clicks" means for the rows
                     themselves. muteLabel drops the promise to match. -->
                <button
                    type="button"
                    class="line"
                    [class.self]="entry.peerId === 'self'"
                    [class.muted]="isMutedEntry(entry)"
                    [disabled]="entry.peerId === 'self' || !chat.panelOpen()"
                    (click)="toggleMute(entry)"
                    [attr.aria-label]="muteLabel(entry)">
                    <!-- Decorative HERE and only here: the row is a button
                         with its own aria-label (muteLabel), which replaces
                         everything inside it for a screen reader — so the
                         badge cannot name itself and muteLabel says the tier
                         instead. Every other surface names the badge. -->
                    <app-rank-badge
                        class="badge"
                        [rank]="rankBadge(entry)"
                        [decorative]="true" />
                    <span class="name">{{ entry.name }}</span>
                    <span class="text">{{ entry.text || entry.glyph }}</span>
                    @if (isMutedEntry(entry)) {
                    <span class="mute-chip">{{ t('story.chat.mutedChip') }}</span>
                    }
                </button>
                } } @empty {
                <p class="empty">{{ t(emptyKey()) }}</p>
                }
            </div>

            @if (chat.panelOpen() || store.dungeonActive()) {
            <div class="input-row">
                <button type="button" libGameBtn variant="secondary" class="quick-btn"
                    [attr.tabindex]="chat.panelOpen() ? null : -1"
                    (click)="onQuickPress()">
                    @if (store.dungeonActive()) { <app-hud-icon name="chat" /> }
                    {{ t('story.chat.quick') }}
                </button>
                @if (reach() === 'world' && !worldTalk) {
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
                    [readOnly]="keyboardOpen() || !chat.panelOpen()"
                    [attr.tabindex]="chat.panelOpen() ? null : -1"
                    [attr.aria-keyshortcuts]="chat.panelOpen() ? null : shortcutLabel()"
                    (focus)="onTalkFocus()"
                    [attr.placeholder]="chat.panelOpen() ? talkPlaceholder() : restingPlaceholder()"
                    [attr.aria-label]="talkPlaceholder()"
                    [attr.aria-describedby]="reach() === 'solo' ? noPartyReasonId : null"
                    (keydown)="onInputKeydown($event)" />
                <!-- Small icons (owner 2026-11-03): the words are their
                     accessible names and their tooltips. -->
                <button type="button" libGameBtn variant="secondary" class="keyboard-toggle icon-btn"
                    [attr.aria-expanded]="keyboardOpen()"
                    [attr.aria-label]="t('story.chat.keyboard.title')"
                    [attr.title]="t('story.chat.keyboard.title')"
                    [attr.tabindex]="chat.panelOpen() ? null : -1"
                    (click)="onKeyboardPress()"><app-hud-icon name="keyboard" /></button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="send-btn icon-btn"
                    [attr.tabindex]="chat.panelOpen() ? null : -1"
                    (click)="onSendPress()"
                    [attr.title]="t('story.chat.teamtalk.send')"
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
                @if (!store.dungeonActive()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="close-btn"
                    (click)="closePanel()"
                    [attr.aria-label]="t('story.chat.close')">
                    ✕
                </button>
                }
            </div>

            @if (keyboardOpen() && canTalk() && chat.panelOpen()) {
            <app-chat-keyboard [(text)]="draft" [disabled]="pickerBlocked()"
                (send)="sendTeamTalk(draft())" />
            }
            @if (!store.dungeonActive()) {
            <div class="chat-help">
                <p class="notice hint-row">{{ hintText() }}</p>
                <details>
                    <summary>{{ t('story.chat.help') }}</summary>
                    <p class="notice">{{ t('story.chat.sessionNotice') }}</p>
                    @if (!inParty()) {
                    @if (reach() === 'world') {
                    <p class="notice">{{ t(worldNoticeKey) }}</p>
                    } @else {
                    <p class="notice" [attr.id]="noPartyReasonId">
                        {{ t('story.chat.soloHint') }}
                    </p>
                    }
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="start-party"
                        (click)="openPartyDialog()">
                        {{ t('story.chat.startParty') }}
                    </button>
                    }
                </details>
            </div>
            }
            } @else {
            <div class="rest-actions">
            <!-- Compact on purpose: this used to be a full-width bar
                             reading "Chat · Press Y to open chat.", which is the
                             other half of "the chat when closed is taking up too
                             much space". The shortcut moved into the title and
                             the accessible name, where it is still one hover (or
                             one screen reader stop) away. -->
            <button
                #pillButton
                type="button"
                libGameBtn variant="secondary" class="dungeon-chat-open"
                [class.has-unread]="chat.unread() > 0"
                [attr.aria-keyshortcuts]="shortcutLabel()"
                (click)="openPanel()"
                [attr.aria-label]="pillLabel()"
                [attr.title]="pillTitle()">
                <span class="pill-glyph" aria-hidden="true">💬</span>
                <span aria-hidden="true">{{ t('story.chat.pill') }}</span>
                @if (chat.unread() > 0) {
                <span class="unread" aria-hidden="true">{{ chat.unread() }}</span>
                }
            </button>
            </div>
            } }
        </section>
        }
        </ng-template>

        @if (visible()) {
        @if (docked()) {
        <ng-template appHudDockItem [dockOrder]="0" [dockSide]="dockSide()">
            <ng-container [ngTemplateOutlet]="surface" [ngTemplateOutletContext]="{ $implicit: true }" />
        </ng-template>
        } @else {
        <ng-container [ngTemplateOutlet]="surface" [ngTemplateOutletContext]="{ $implicit: false }" />
        }

        <!-- Combat stays quiet. One latest peer line is announced politely. -->
        <p class="sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
        }
    `,
    styles: [
        `
            @use 'sass:math';
            // The dungeon HUD's chrome, for the dungeon log's frame (below).
            @use '../dungeon-hud-overlay/dungeon-hud-chrome' as chrome;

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
             * widget is authored in 'em' off it, so the pill, the panel, the
             * log, the badge and the input all move together with the
             * player's UI-scale setting (WCAG 2.2 SC 1.4.4). Read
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
             * The 12px appears twice and is ONE number: the authored size,
             * and a CSS-px floor under it. It is not a second legibility
             * floor — MIN_UI_MAGNIFICATION (1.3) dominates it at every
             * magnification the model can publish (1.3 x 12 = 15.6px), so
             * the 'max()' only catches an unset or garbage custom property.
             * The sub-1em sizes below restate it for the same reason.
             */
            :host {
                pointer-events: none;
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                /* Explicit, unitless, and NOT UI_FONT_LINE_HEIGHT (0.625):
                   these lines carry glyphs the game font has no coverage for
                   (💬 ✕ ➤ the peer badges), so they are sized by the taller
                   fallback face — the exact case ui-scale.config.ts says must
                   keep its own box. 'normal' is what is not allowed here: it
                   re-rounds to whole device pixels at every used font size,
                   and this font size now varies with the setting.
                   This is the CHROME's box (pill, buttons, composer, help);
                   the transcript states a tighter one of its own on
                   '.chat-log' — see the note there. */
                line-height: 1.25;
            }

            .chat-pill,
            .chat-panel {
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            }

            .chat-pill {
                position: fixed;
                /* Real px on purpose: a margin from the physical screen
                   edge, and the value the touch queries below re-state. */
                right: 12px;
                bottom: 12px;
                z-index: 45;
                display: flex;
                align-items: center;
                gap: 0.35em;
                /* Also real px: 44x44 is a physical pointer-target minimum
                   (WCAG 2.5.8), i.e. a floor on the RENDERED size, so it
                   must not scale. The em-sized content overtakes it at every
                   magnification the model can publish. */
                min-width: 44px;
                min-height: 44px;
                padding: 0.15em 0.7em;
                border-radius: 999px;
                /* Gold rim + a solid dark fill: the T1 pill was a translucent
                   grey square on top of a bright tileset, which is how a
                   playtester looks straight past it. Gold on this fill is
                   ~15:1 (1.4.3, and 1.4.11 for the rim itself). */
                border: max(2px, 0.06em) solid var(--pmd-gold, #ffd76a);
                background: rgba(10, 10, 18, 0.92);
                color: #fff;
                /* Stated, not inherited: a <button> carries a UA 'font'
                   shorthand (13.3333px in Blink) that overrides inheritance,
                   so leaving this out pins the pill — and the .pill-text and
                   badge that inherit from it — at the UA size while the panel
                   around it magnifies. Measured exactly that at 1440p. It is
                   a .lib-game-btn now (#3112), whose font size is a lib
                   token; this keeps it the host's 1em whatever that token
                   says. */
                font-size: 1em;
                cursor: pointer;
            }

            .pill-glyph {
                font-size: 1.15em;
            }

            .pill-text {
                color: var(--pmd-gold, #ffd76a);
                white-space: nowrap;
            }

            .chat-pill .unread {
                position: absolute;
                top: -0.3em;
                right: -0.3em;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 1.5em;
                height: 1.5em;
                border-radius: 0.75em;
                background: var(--pmd-gold, #ffd76a);
                color: #1d1f3e;
                font-size: max(12px, 0.8em);
                line-height: 1;
                padding: 0 0.25em;
            }

            .chat-panel {
                position: fixed;
                right: 12px;
                bottom: 12px;
                z-index: 45;
                /* Anchored to the corner the pill lives in, at a READING
                   width rather than the width of the monitor. It used to
                   span 'left: 12px' to 'right: 12px', which on a 1920
                   desktop is a 1896px-wide panel holding ~60-character
                   lines — the bulk half of the owner's 2026-09-20 "the chat
                   feels a little too large". 30em is ~1080px at the shipped
                   magnification and shrinks with it, so the bound is a
                   measure, not a breakpoint; 'min()' hands the whole
                   viewport back on anything narrower than that.
                   'left: auto' is load-bearing: with 'width' set, a fixed
                   box over-constrained by both insets drops 'right' (LTR)
                   and the panel would jump to the left edge. */
                left: auto;
                width: min(30em, calc(100dvw - 24px));
                /* Real viewport caps: help and controls remain reachable at
                   high magnification by scrolling the bar if necessary. */
                max-width: calc(100dvw - 24px);
                max-height: 48dvh;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                gap: 0.25em;
                padding: 0.35em;
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 0.3em;
                /* Its own fill rather than the shared --hud-panel-bg: this
                   panel floats over an arbitrary tileset, so the floor on it
                   is a contrast one, not a taste one.
                   0.78 is the owner's "a bit more transparent the chat
                   background" (2026-09-20) taken as far as 1.4.3 allows with
                   room to spare. Measured against the WORST backdrop there
                   is — a pure white tile showing through — the composite is
                   rgb(64,64,70): body copy 10.3:1, the 0.85-opacity notices
                   8.0:1, the gold hint row 6.4:1. The previous 0.92 bought
                   nothing a player could see and hid the floor they are
                   standing on. Do not go past ~0.7 without redoing that
                   arithmetic; the nearby pill keeps its own 0.92 because it
                   is a small control that has to be FOUND (2026-09-12). */
                background: rgba(10, 10, 18, 0.78);
                color: #fff;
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
             * ── The resting state ───────────────────────────────────────
             *
             * Owner, 2026-09-21: "The chat dialog should be much more
             * transparent … The default state for the chat should be its
             * transparent view, with no search input."
             *
             * The backdrop is not faded, it is GONE — and the contrast that
             * the 0.78 fill above was buying moves onto the rows, which is
             * the only way to keep 1.4.3 over a tileset whose colour this
             * widget cannot know (see the scrim note on '.resting .line').
             * Uniform opacity on the whole panel would have taken the text
             * down with it; that is the thing this must not do.
             *
             * 'pointer-events: none' is the other half of "in the way":
             * clicks, hovers and drags pass straight through to the game.
             * The one exception is the button that opens the composer,
             * because an affordance you cannot press is not one.
             */
            .chat-panel.resting {
                pointer-events: none;
                background: transparent;
                border-color: transparent;
                /* No padding to give back either — the rows carry their own
                   box now, so the panel is pure layout. */
                padding: 0;
                gap: 0.12em;
            }

            .chat-panel.resting .dungeon-chat-open {
                pointer-events: auto;
            }

            /*
             * The per-line scrim, and the arithmetic that sets it.
             *
             * WORST CASE is a pure white floor tile showing through. At
             * alpha 0.72 rgb(6,6,12) composites there to rgb(76,76,80),
             * which gives body copy 8.5:1 and the '.name' blue (--pmd-info)
             * 5.3:1 — both past 1.4.3 AA with room, and both only improve
             * over a darker floor. Do not raise the transparency here
             * without redoing those two numbers; the blue is the one that
             * runs out first.
             *
             * The text-shadow is belt and braces for the anti-aliased edges
             * (it earns nothing under the contrast formula, so the scrim is
             * not allowed to lean on it).
             *
             * '.line.self' deliberately drops its blue tint while resting:
             * tinting a scrim toward the same hue as '.name' is what takes
             * that 5.3:1 under 4.5, and a resting row is read-only anyway —
             * your own team name is what marks your own lines there.
             */
            .chat-panel.resting .line,
            .chat-panel.resting .line.self,
            .chat-panel.resting .message {
                background: rgba(6, 6, 12, 0.72);
                border-radius: 0.2em;
                text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
                /*
                 * The scrim hugs the TEXT, not the panel.
                 *
                 * A row is a flex item of a column '.chat-log', so it
                 * stretches to the full reading measure by default — and
                 * with the panel's own fill gone, that turned every line
                 * into a 900px dark bar across the floor (measured at
                 * 1600x900). "A small per-line scrim" is the whole point,
                 * so resting rows shrink to their content instead.
                 *
                 * 'flex-end' rather than 'flex-start' because the panel is
                 * anchored to the corner the Chat button lives in: hugging
                 * the same edge keeps the resting log reading as one stack
                 * under that button. A dragged panel keeps the same
                 * measure, so the stack travels with it.
                 */
                align-self: flex-end;
                max-width: 100%;
            }

            /*
             * The same scrim on a dungeon floor, in the dungeon HUD's panel
             * family (layout B of #3114; the --dhud-* tokens in styles.scss,
             * the geometry in dungeon-hud-overlay/_dungeon-hud-chrome.scss).
             * The town keeps the rule above untouched.
             *
             * Lengths: the chrome's are design px, and one design px is
             * exactly 1/36em here, because this host font is 12px times
             * --ui-magnification and design space draws at --ui-scale, which
             * is that magnification over 3 (UI_DESIGN_FONT_SCALE). So
             * design-em() turns the chrome's own radius, frame and drop into
             * this widget's units, and they match the HUD's panels at every
             * magnification.
             *
             * The frame is an INSET shadow, not a border: a border would
             * grow every row by two frames and move the stack the dock lays
             * out. This is a restyle, so each row keeps its box.
             *
             * Over a pure white floor --dhud-log-bg composites to
             * rgb(62,67,86): body copy 9.8:1, a peer's --pmd-info name
             * 6.2:1, a muted line's 0.62 text 4.9:1. ui-colours.config.spec
             * holds all three. The family's text needs no shadow on it.
             */
            @function design-em($px) {
                @return math.div($px, 1px) * math.div(1em, 36);
            }

            .chat-panel.resting.in-dungeon .line,
            .chat-panel.resting.in-dungeon .line.self,
            .chat-panel.resting.in-dungeon .message {
                background: var(--dhud-log-bg);
                border-radius: design-em(chrome.$radius);
                box-shadow:
                    inset 0 0 0 max(1px, #{design-em(chrome.$frame-width)}) var(--dhud-frame),
                    0 max(1px, #{design-em(chrome.$drop-y)}) 0 chrome.$drop-colour;
                color: var(--dhud-text);
                text-shadow: none;
                -webkit-font-smoothing: none;
            }

            /*
             * ── The battle log's colours (doc 69 §5.2, ticket H8) ───────
             *
             * Names bold whatever their side, coloured by it; numbers and
             * other terms bold in the line's colour; the line coloured by
             * its tone, with a glyph whose SHAPE says the tone too (1.4.1).
             * Every colour here is held to 4.5:1 on --dhud-log-bg over a
             * white floor (ui-colours.config.spec.ts). On a floor only.
             */
            .in-dungeon .message b {
                font-weight: bold;
            }

            .in-dungeon .message .who[data-side='self'] {
                color: var(--pmd-gold);
            }

            .in-dungeon .message .who[data-side='ally'] {
                color: var(--pmd-ok);
            }

            .in-dungeon .message .who[data-side='peer'] {
                color: var(--pmd-info);
            }

            .in-dungeon .message .who[data-side='foe'] {
                color: var(--dhud-log-foe);
            }

            .in-dungeon .message[data-tone='levelUp'],
            .in-dungeon .message[data-tone='reward'] {
                color: var(--pmd-gold);
            }

            .in-dungeon .message[data-tone='hurt'],
            .in-dungeon .message[data-tone='danger'] {
                color: var(--dhud-log-danger);
            }

            .in-dungeon .message[data-tone='heal'] {
                color: var(--pmd-ok);
            }

            .in-dungeon .message[data-tone='status'] {
                color: var(--pmd-warn);
            }

            .tone-glyph {
                display: none;
            }

            .in-dungeon .tone-glyph {
                display: inline-block;
                width: 0.62em;
                height: 0.62em;
                margin-right: 0.3em;
                vertical-align: -0.04em;
                fill: currentColor;
                shape-rendering: crispEdges;
            }

            /* Folded (L, the Log button, the chevron): the newest line only */
            .chat-panel.log-folded .chat-log > :not(:last-child) {
                display: none;
            }

            .chat-panel.resting .log-fold {
                pointer-events: auto;
            }

            .rest-actions {
                display: flex;
                align-self: flex-end;
                align-items: flex-end;
                gap: 0.25em;
                pointer-events: none;
            }

            .chat-panel.dock-start .rest-actions {
                align-self: flex-start;
                flex-direction: row-reverse;
            }

            .log-fold {
                min-width: 44px;
                min-height: 44px;
                line-height: 1;
            }

            /* Docked bottom-left: the stack hugs the left edge instead */
            .chat-panel.dock-start.resting .line,
            .chat-panel.dock-start.resting .line.self,
            .chat-panel.dock-start.resting .message,
            .chat-panel.dock-start .dungeon-chat-open,
            .chat-panel.dock-start .log-fold {
                align-self: flex-start;
            }

            .chat-panel.dock-start.in-dock {
                width: 100%;
            }

            .chat-help {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0.25em 1em;
                font-size: 0.85em;
            }

            summary {
                cursor: pointer;
            }

            .message {
                margin: 0;
                /* Same rhythm as .line — a combat line and a chat line are
                   consecutive rows of one transcript, so they cannot carry
                   different leading without the log looking ragged. No
                   min-height here: a <p> is not a target, so it keeps flex's
                   'min-height: auto'; the flex-shrink is restated anyway so
                   both kinds of row survive an overflowing log identically
                   (see the note on .line). */
                padding: 0.03em 0.35em;
                flex-shrink: 0;
                overflow-wrap: anywhere;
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

            .close-btn {
                min-width: max(32px, 1.6em);
                min-height: max(32px, 1.6em);
            }

            .panel-header {
                display: flex;
                align-items: center;
            }

            /*
             * The move handle. Real px like every other target floor in this
             * file — WCAG 2.2 SC 2.5.8 is a floor on the RENDERED size, and
             * 32 rather than the bare 24 because this one is dragged rather
             * than tapped, and a drag that starts 3px off the grip starts
             * nothing at all.
             *
             * 'touch-action: none' is load-bearing on a phone: without it
             * the browser claims the gesture for scrolling and the
             * pointermove stream stops after the first few events.
             */
            .drag-grip {
                min-width: max(32px, 1.6em);
                min-height: max(32px, 1.6em);
                line-height: 1;
                touch-action: none;
                cursor: grab;
            }

            .drag-grip:active {
                cursor: grabbing;
            }

            /*
             * A panel the player has parked somewhere. The inline
             * left/top/right/bottom come from the component; the width does
             * not, because both touch docking queries below hand it
             * 'width: auto' off insets it is no longer measured against.
             * Higher specificity than those, deliberately — a dragged panel
             * keeps the desktop reading measure wherever it lands.
             */
            .chat-panel.placed {
                width: min(30em, calc(100dvw - 16px));
            }

            /* Matches the pill's shape so the closed state reads the same in
               a dungeon as it does in the hub. 44px is the 2.5.8 floor on the
               RENDERED size, so it does not scale. */
            .dungeon-chat-open {
                position: relative;
                align-self: flex-end;
                display: flex;
                align-items: center;
                gap: 0.35em;
                min-width: 44px;
                min-height: 44px;
            }

            .dungeon-chat-open .unread {
                position: absolute;
                top: -0.3em;
                right: -0.3em;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 1.5em;
                height: 1.5em;
                border-radius: 0.75em;
                background: var(--pmd-gold, #ffd76a);
                color: #1d1f3e;
                font-size: max(12px, 0.8em);
                line-height: 1;
                padding: 0 0.25em;
            }

            .chat-log {
                flex: 1 1 auto;
                /* Several lines across the screen, with full history on
                   scroll. 3.8em drew TWO lines at the shipped magnification,
                   which is not enough of a combat log to follow a fight —
                   owner, 2026-09-20: "I can only see 2 lines at a time".
                   10em answered that at a stride of 1.8em per row: measured
                   at 1920x1080 the cap landed on the dvh half (324px) and
                   showed 5.0 lines. The rhythm below is now 1.27em, so this
                   smaller cap (302px there, -6.7%) shows 6.6 — MORE of the
                   log in a SHORTER box, which is how both halves of the same
                   session's "feels a little too large… need to compact space
                   more" get answered at once. The dvh half is still the real
                   cap on a short window. */
                min-height: 0;
                max-height: min(8.5em, 28dvh);
                flex-shrink: 0;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                /*
                 * ── The transcript's own line box ──────────────────────
                 *
                 * The owner's 2026-09-20 note was "the text feels like there
                 * is too much padding between rows/spacing between text".
                 * Measured at 1920x1080 (magnification 3, so 36px), the
                 * stride from one message to the next was 64.77px for ~26px
                 * of glyph: a 45px line box (1.25), 14.4px of row padding
                 * and a 5.4px flex gap. It is 45.70px now (-29%), and
                 * 28.03 -> 24.92px on a 390x844 phone, where the target
                 * floor on '.line' is what stops it going further.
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
            }

            /*
             * Idle fade (BALANCE.chatIdleFadeMs).
             *
             * 'visibility' rather than 'aria-hidden': the log is a focusable
             * region (tabindex=0, role=log), and aria-hidden on a focusable
             * element is a 4.1.2 violation and a tab stop into nothing.
             * 'visibility: hidden' takes it out of the a11y tree AND the tab
             * order, and — unlike 'display: none' — it animates, delayed to
             * the end of the opacity run so the fade is actually seen.
             *
             * Only the LOG fades. The panel chrome goes transparent with it,
             * so what is left in the corner is the compact Chat button: the
             * affordance never disappears, which is the whole lesson of the
             * 2026-09-12 "no chat appears" report.
             */
            .chat-panel.resting.idle {
                background: transparent;
                border-color: transparent;
                /* Hug the button. The panel is already corner-anchored at a
                   reading width, so this is about dropping the remaining
                   box rather than un-spanning the screen. */
                left: auto;
                width: auto;
                align-items: flex-end;
            }

            .chat-panel.resting.idle .chat-log {
                opacity: 0;
                visibility: hidden;
                max-height: 0;
            }

            .line {
                display: flex;
                gap: 0.35em;
                align-items: baseline;
                text-align: left;
                border: none;
                background: rgba(255, 255, 255, 0.06);
                border-radius: 0.2em;
                padding: 0.03em 0.35em;
                color: inherit;
                /* 'font' is a shorthand and RESETS line-height, so it would
                   pull the chrome's 1.25 back in off :host if the log's own
                   box were not restated after it. Order matters here. */
                font: inherit;
                line-height: 1.15;
                /* Real px, exactly like the pill's 44px: every row is a
                   button (it toggles mute on that speaker), so WCAG 2.2
                   SC 2.5.8 puts a floor on its RENDERED height, which must
                   not scale. It only binds at the bottom of the
                   magnification range — at MIN_UI_MAGNIFICATION (1.3) the
                   row's own box is 18.9px, and the tightening above is what
                   took it under 24 (it measured 25.7px before). Everywhere
                   else the content overtakes it: 43.6px at the shipped
                   magnification 3. */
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

            .line.self {
                background: rgba(128, 216, 255, 0.12);
            }

            /*
             * A muted line is still TEXT, so 1.4.3 applies to it — the
             * '.mute-chip' is what carries the state, not the fading. 0.5
             * measured 3.9:1 on the composing panel and would have been
             * 3.5:1 over the resting scrim; 0.62 is 5.1:1 and 5.0:1
             * respectively, and still visibly a step back from a live line.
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
                font-size: max(12px, 0.8em);
                opacity: 0.7;
            }

            .empty,
            .notice {
                margin: 0;
                font-size: max(12px, 0.85em);
                /* Help text is body copy: keep its contrast above 4.5:1. */
                opacity: 0.85;
            }

            /* The shortcut is the thing a player has to be TOLD once; give it
               the gold so it doesn't sink into the session notice above it. */
            .hint-row {
                color: var(--pmd-gold, #ffd76a);
                opacity: 0.9;
            }

            .off-notice,
            .world-notice {
                align-self: center;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }

            .input-row {
                display: flex;
                flex-wrap: wrap;
                gap: 0.25em;
                align-items: stretch;
            }

            .talk-input {
                flex: 1 1 6em;
                min-width: 0;
                width: 0;
                background: rgba(255, 255, 255, 0.1);
                border: max(1px, 0.03em) solid rgba(255, 255, 255, 0.35);
                border-radius: 0.2em;
                color: #fff;
                /* 'font: inherit' used to reach a .chat-panel that declared no
                   size, so this field rendered at the UA default (~13px) no
                   matter what the rest of the widget did. It now inherits the
                   magnified size from :host like everything else. */
                font: inherit;
                padding: 0.25em 0.4em;
            }

            /* The placeholder is the field's own label in both states (it
               names who hears the line), so it is body copy at full strength
               rather than the UA's grey — 1.4.3 applies to it. */
            .talk-input::placeholder {
                color: #e8e8f2;
                opacity: 1;
            }

            .quick-menu {
                overflow-y: auto;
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
             * 8.5em measured out at five where the shipped 10em gave six —
             * a regression on exactly the complaint ("I can only see 2 lines
             * at a time") the 10em was raised to answer. 9.8em restores the
             * sixth message and is still under the 156px this was, so the
             * panel keeps shrinking without the log paying for it.
             */
            @media (hover: none) and (pointer: coarse) {
                .chat-log {
                    max-height: min(9.8em, 30dvh);
                }
            }

            /* Touch layouts (keep the query in sync with TouchDeviceService) */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                /* Deck tab: both dock over the control DECK rather than the
                   canvas (its height is 100vw / aspect, see
                   --pmd-game-aspect), so live gameplay is never covered — but
                   BELOW the deck's shoulder row, which owns the top of it.
                   Being fixed at z-index 45 over a statically-positioned deck,
                   this used to win over L / START / R outright: on a 390px
                   phone the docked dungeon log covered all three, and a run
                   had no reachable move wheel or menu. --pmd-touch-shoulder-h
                   is the one number both sides read. */
                .chat-pill {
                    top: calc(
                        100vw / var(--pmd-game-aspect, 1.78) +
                            var(--pmd-touch-shoulder-h, 62px) + 8px
                    );
                    bottom: auto;
                    right: 8px;
                }

                .chat-panel, .chat-panel.with-keyboard {
                    top: calc(
                        100vw / var(--pmd-game-aspect, 1.78) +
                            var(--pmd-touch-shoulder-h, 62px) + 8px
                    );
                    left: 8px;
                    right: 8px;
                    bottom: auto;
                    width: auto;
                    max-height: calc(
                        100dvh - 100vw / var(--pmd-game-aspect, 1.78) -
                            var(--pmd-touch-shoulder-h, 62px) - 16px -
                            env(safe-area-inset-bottom)
                    );
                }
            }

            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                /* Top-right corner: the virtual diamond + R shoulder own the
                   bottom-right. The panel stays MORE translucent here than on
                   desktop, because here it covers live gameplay on a small
                   screen. 0.7 over a pure white tile composites to
                   rgb(84,84,89): body copy 7.6:1, notices 6.0:1, the gold
                   hint 4.8:1 — all still past 1.4.3, with the gold the one to
                   watch if this drops further. */
                .chat-pill {
                    top: calc(12px + env(safe-area-inset-top));
                    bottom: auto;
                    right: calc(12px + env(safe-area-inset-right));
                }

                .chat-panel {
                    top: calc(12px + env(safe-area-inset-top));
                    bottom: auto;
                    left: calc(12px + env(safe-area-inset-left));
                    right: calc(12px + env(safe-area-inset-right));
                    /* Restated because the desktop rule now sets a width,
                       and a fixed box given left + right + width drops the
                       'right' inset (LTR) — which would un-dock the panel
                       from the safe area it is measured against above. */
                    width: auto;
                    background: rgba(10, 10, 18, 0.7);
                    max-height: 50dvh;
                }
            }

            /*
             * In the HUD dock (#3112). The dock (hud-dock.component.ts) places
             * its items, so the pill and the resting log give up their own
             * fixed corner, in every layout including the two touch ones
             * above (the dock carries those positions now). Last in the
             * sheet so it outranks them at equal weight. The dock's host
             * font is this widget's own ONE magnified size, so every em
             * here still means what it means under :host.
             */
            .chat-pill.in-dock,
            .chat-panel.in-dock {
                position: relative;
                inset: auto;
                z-index: auto;
            }

            /* The reading measure, taken from the dock's width (the canvas
               box) rather than the viewport's. */
            .chat-panel.in-dock {
                width: min(30em, 100%);
                max-width: 100%;
            }

            /* A phone held sideways docks it top-right, where the full
               measure ran over the floor pill: there it takes the right
               ~40% of the screen. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .chat-panel.in-dock.in-dungeon {
                    width: min(30em, 42vw);
                }
            }

            /*
             * ── The floor's log + chat panel (owner, playtest 2026-11-03) ─
             *
             * "The log and chat should be one panel, bottom left". On a floor
             * the widget is ONE panel of the HUD's family, resting or
             * composing: the gradient, the soft frame and the radius of
             * _dungeon-hud-chrome.scss's panel-frame (design-em() turns its
             * design px into this widget's em, see above), a head with the
             * fold arrow in its top-right corner, the transcript (a thin
             * game scrollbar: scrollbar-color is inherited from :root), and
             * a footer that IS the chat input (Enter there opens it; a click
             * or tap on it does too).
             *
             * It takes pointer events at rest, unlike the town's see-through
             * log: a wheel over it scrolls it rather than falling through to
             * the canvas, where it used to earn "Your eyes won't pull that
             * far" (the scene's wheel guard, wheel-target.ts, is the other
             * half). The panel is opaque enough to carry its own contrast,
             * so the rows lose their per-line scrims: every log colour is
             * held to 4.5:1 on --dhud-panel-top over a white floor, the
             * gradient's light end (ui-colours.config.spec.ts).
             */
            .chat-panel.in-dungeon,
            .chat-panel.in-dungeon.resting {
                pointer-events: auto;
                padding: design-em(8px) design-em(10px) design-em(10px);
                gap: design-em(6px);
                border: max(1px, #{design-em(chrome.$frame-width)}) solid var(--dhud-frame-soft);
                border-radius: design-em(chrome.$radius);
                background: var(--dhud-panel-bg);
                background: linear-gradient(175deg, var(--dhud-panel-top) 0%, var(--dhud-panel-bg) 70%);
                box-shadow: 0 max(1px, #{design-em(chrome.$drop-y)}) 0 chrome.$drop-colour;
                color: var(--dhud-text);
                overflow: hidden;
            }

            .chat-panel.in-dungeon.resting .line,
            .chat-panel.in-dungeon.resting .line.self,
            .chat-panel.in-dungeon.resting .message,
            .chat-panel.in-dungeon .message {
                align-self: stretch;
                background: transparent;
                box-shadow: none;
                border-radius: 0;
                text-shadow: none;
            }

            .chat-panel.in-dungeon .line.self {
                background: transparent;
            }

            .chat-panel.in-dungeon .chat-log {
                scrollbar-width: thin;
                padding-inline-end: design-em(4px);
            }

            .log-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: design-em(8px);
                min-height: design-em(26px);
            }

            .log-title {
                color: var(--dhud-header-text);
                font-size: max(12px, 0.8em);
                letter-spacing: 0.04em;
                text-transform: uppercase;
            }

            /* The fold arrow: small in the corner, its hit area the 24 CSS
               px floor (2.5.8) at the least. */
            .chat-panel.in-dungeon .log-fold {
                min-width: max(24px, 1.1em);
                min-height: max(24px, 1.1em);
                padding: 0.1em;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                --hud-icon-size: 0.8em;
            }

            .chat-panel.in-dungeon .input-row {
                flex-wrap: nowrap;
                align-items: center;
                gap: design-em(6px);
                padding-top: design-em(6px);
                border-top: 1px solid var(--dhud-frame-soft);
            }

            .chat-panel.in-dungeon .talk-input {
                min-height: max(24px, 1.2em);
                background: rgba(0, 0, 0, 0.35);
                border-color: var(--dhud-frame-soft);
                border-radius: design-em(8px);
                font-size: max(12px, 0.85em);
            }

            .chat-panel.in-dungeon .quick-btn {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                font-size: max(12px, 0.8em);
                white-space: nowrap;
                --hud-icon-size: 1em;
            }

            /* The on-screen keyboard and send: small icon buttons (owner
               2026-11-03), named by aria-label and title. */
            .icon-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: max(24px, 1.2em);
                min-height: max(24px, 1.2em);
                --hud-icon-size: 0.75em;
            }

            .chat-panel .icon-btn.lib-game-btn {
                padding: 0.15em;
            }

            .chat-panel.in-dungeon .notice {
                font-size: max(12px, 0.75em);
                color: var(--dhud-text-dim);
                opacity: 1;
            }

            /*
             * ── Bottom-left, as tall as the bottom bar (owner 2026-11-04) ─
             *
             * "It should be on the bottom left with a scrollwheel and set
             * height (should match the height of the bottom right container
             * row too)." On a desktop floor (the dock's start lane) the panel
             * is exactly chrome.$bar-height tall, in this widget's em
             * (design-em(), above), so the two corners share one line at
             * every UI size. The transcript takes what the input row leaves
             * and scrolls (wheel, keys while focused, the thin game
             * scrollbar); the word "Log" rides the top edge as a gold tab and
             * the fold arrow sits in the corner, so neither costs a row.
             * Composing may grow it (Quick Chat, the on-screen keyboard);
             * folded it is the newest line only, as before.
             *
             * Font: the transcript and the input row draw at 0.72em of the
             * widget's one magnified size (never under 12px), the HUD panels'
             * own body size, so the log reads like the rest of the HUD and
             * fits three to four lines in the bar's height.
             */
            .chat-panel.in-dungeon.dock-start {
                position: relative;
                box-sizing: border-box;
                /* The dock stands 12 CSS px off the canvas edge; the HUD's
                   panels 16 design px. The difference lines this panel up
                   with the party panel above it and the bar beside it. */
                margin: 0 0 calc(#{design-em(16px)} - 12px) calc(#{design-em(16px)} - 12px);
                /* As wide as the bar leaves (owner 2026-11-04: "take up
                   more available width"). The lane stays at its floor
                   measure (hud-dock's 13em / 34%, which the bar keeps clear
                   of); the panel grows past it up to where the bar starts,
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
                height: design-em(chrome.$bar-height);
                display: flex;
                flex-direction: column;
                padding: design-em(10px) design-em(10px) design-em(8px) design-em(12px);
                gap: design-em(4px);
                overflow: visible;
            }

            .chat-panel.in-dungeon.dock-start:not(.resting) {
                height: auto;
                min-height: design-em(chrome.$bar-height);
            }

            .chat-panel.in-dungeon.dock-start.log-folded {
                height: auto;
            }

            .chat-panel.in-dungeon.dock-start .log-head {
                position: absolute;
                inset: 0 0 auto 0;
                min-height: 0;
                pointer-events: none;
            }

            .chat-panel.in-dungeon.dock-start .log-title {
                position: absolute;
                top: 0;
                left: design-em(14px);
                transform: translateY(-50%);
                padding: 0 design-em(6px);
                border: max(1px, #{design-em(chrome.$frame-width)}) solid var(--dhud-frame-soft);
                border-radius: design-em(6px);
                background: var(--dhud-panel-top);
                color: var(--dhud-header-text);
                font-size: max(12px, 0.58em);
                line-height: 1.3;
            }

            /* The fold arrow rides the top edge like the "Log" tab, in the
               opposite corner (owner 2026-11-04: the arrow and the log's
               scrollbar were "overflowing ontop of each other"). Up there
               it is out of the transcript's box entirely, so the scrollbar
               keeps its whole track and the text its whole measure. The
               head ignores the pointer; the arrow takes it back. */
            .chat-panel.in-dungeon.dock-start .log-fold {
                position: absolute;
                /* Half its own height up (its min-height, below), by 'top'
                   rather than a transform: the button's press offset is a
                   transform, which would replace this one mid-click. */
                top: calc(max(24px, 1.1em) / -2);
                right: design-em(14px);
                pointer-events: auto;
                font-size: max(12px, 0.72em);
            }

            .chat-panel.in-dungeon.dock-start .chat-log {
                flex: 1 1 auto;
                min-height: 0;
                max-height: none;
                font-size: max(12px, 0.72em);
                /* The scrollbar's lane is reserved whether or not the log
                   overflows yet, so the lines do not reflow when it appears,
                   and a short gap keeps the text off it. The arrow no longer
                   needs room here (it rides the top edge, above). */
                scrollbar-gutter: stable;
                padding-inline-end: design-em(6px);
                @include chrome.game-scrollbar-thin;
            }

            .chat-panel.in-dungeon.dock-start.log-folded .chat-log {
                flex: none;
            }

            .chat-panel.in-dungeon.dock-start .input-row {
                flex: none;
                font-size: max(12px, 0.72em);
                padding-top: design-em(5px);
            }

            @media (prefers-reduced-motion: no-preference) {
                .chat-panel {
                    animation: chat-panel-in 140ms ease-out;
                }

                /* The fade itself is motion, so it is opt-out like the rest:
                   with reduced motion the log simply is or is not there. */
                .chat-log {
                    transition:
                        opacity 400ms ease,
                        max-height 400ms ease,
                        visibility 0s;
                }

                .chat-panel.resting.idle .chat-log {
                    transition:
                        opacity 400ms ease,
                        max-height 400ms ease,
                        visibility 0s linear 400ms;
                }

                @keyframes chat-panel-in {
                    from {
                        opacity: 0;
                        transform: translateY(0.2em);
                    }
                }

                /* Arrival cue. Reinforcement only — the count badge and the
                   button's accessible name carry it without motion.
                   THREE beats, not infinite: motion that starts by itself
                   and runs past five seconds needs a pause control (WCAG
                   2.2.2), and a pill that never stops moving is also one a
                   pointer (and Playwright's actionability check) has to
                   chase. 3 x 600ms draws the eye and then holds still. */
                .chat-pill.has-unread {
                    animation: chat-pill-nudge 600ms ease-in-out 3;
                }

                @keyframes chat-pill-nudge {
                    0%,
                    100% {
                        transform: none;
                    }

                    50% {
                        transform: translateY(-0.1em);
                    }
                }
            }
        `,
    ],
})
export class ChatWidgetComponent {
    protected readonly chat = inject(ChatService);
    protected readonly session = inject(PartySessionService);
    protected readonly dialogService = inject(DialogService);
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly store = inject(DungeonTurnStore);
    private readonly scenes = inject(SceneService);
    private readonly trans = inject(TranslationService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly hubMenu = inject(HubMenuService);
    protected readonly draft = signal('');
    protected readonly keyboardOpen = signal(false);
    protected readonly pickerBlocked = computed(() =>
        this.dialogService.hasOpenDialogs() || this.store.groundMenuOpen() ||
        this.store.moveWheelOpen() || this.store.hudFocusActive() ||
        this.chat.emoteWheelOpen() || this.hubMenu.open(),
    );
    private toggleHeld = false;

    protected readonly maxChars = BALANCE.chatMaxChars;
    private readonly history = new ChatTranscript();
    protected readonly transcript = signal<TranscriptLine[]>([]);
    protected readonly panelTitle = computed(() =>
        this.t(this.store.dungeonActive() ? 'story.chat.dungeonTitle' : 'story.chat.title'),
    );

    /**
     * `aria-describedby` target for the solo state's field: the one line
     * saying a solo send is heard by nobody else. A constant rather than a
     * generated id because exactly one chat widget is mounted per document
     * (phaser-game.component.html).
     */
    protected readonly noPartyReasonId = 'pmd-chat-no-party-reason';

    /** `aria-describedby` target for the move grip, same reasoning. */
    protected readonly moveHintId = 'pmd-chat-move-hint';

    private readonly talkInput = viewChild<ElementRef<HTMLInputElement>>('talkInput');
    private readonly logBox = viewChild<ElementRef<HTMLDivElement>>('logBox');
    private readonly panelBox = viewChild<ElementRef<HTMLElement>>('panelBox');
    private readonly pillButton = viewChild<ElementRef<HTMLButtonElement>>('pillButton');

    /**
     * Where the player parked the panel, or null for the stylesheet's own
     * corner/touch docking. Seeded from localStorage at construction so the
     * panel renders in the remembered spot rather than jumping there
     * afterwards; re-clamped against the live viewport on every render and
     * on resize (`chat-panel-position.ts`).
     */
    protected readonly position = signal<ChatPanelPosition | null>(
        readChatPanelPosition(this.storage()),
    );

    /** Pointer currently dragging the grip, if any. */
    private dragPointerId: number | null = null;
    /** Grab point inside the panel, so the panel does not jump on grab. */
    private dragOffset: ChatPanelPosition = { x: 0, y: 0 };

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
     */
    protected readonly visible = computed(
        () =>
            this.chat.chatEnabled() &&
            WORLD_SCENES.includes(this.sceneKey() ?? '') &&
            !(this.store.dungeonActive() && this.store.cutsceneActive()),
    );

    /** Shut, off a dungeon floor, and nothing said yet: the bare pill. */
    protected readonly showPill = computed(
        () => !this.chat.panelOpen() && !this.store.dungeonActive() && this.transcript().length === 0,
    );

    /**
     * The resting form is the HUD dock's corner item (#3112). Two things keep
     * it here instead: the panel is open (the composer is untouched by the
     * dock), or the player dragged the panel somewhere (`position`), in which
     * case the resting log stays where they put it, as it did before the
     * dock. The pill has no parked spot, so it always docks.
     */
    protected readonly docked = computed(
        () =>
            this.floorDocked() ||
            (!this.chat.panelOpen() && (this.showPill() || !this.position())),
    );

    /**
     * On a floor, off touch, the panel never leaves the dock's start lane,
     * composing included (owner 2026-11-03: "log and chat should be one
     * panel, bottom left"): opening it grows its footer into the composer
     * where it stands, instead of a second panel appearing bottom-right
     * over the moves. Touch keeps the corner the deck leaves it.
     */
    protected readonly floorDocked = computed(
        () => this.store.dungeonActive() && this.dockSide() === 'start',
    );

    /** Where the panel is parked, if anywhere: never while it is the floor's dock panel. */
    protected readonly parkedAt = computed(() => (this.floorDocked() ? null : this.position()));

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
        () => this.chat.teamTalkOn() && (this.reach() !== 'world' || this.worldTalk),
    );

    /** The empty log's line: what a first line would reach. */
    protected readonly emptyKey = computed(
        () =>
            ({
                solo: 'story.chat.emptySolo',
                world: this.worldTalk ? 'story.chat.emptyWorldTalk' : 'story.chat.emptyWorld',
                party: 'story.chat.empty',
                worldParty: this.worldTalk
                    ? 'story.chat.emptyWorldPartyTalk'
                    : 'story.chat.emptyWorldParty',
            })[this.reach()],
    );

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
     *    that ownership is declared once, in `scene-registry.ts`, because
     *    the alternative is every call site guessing. On a claiming scene chat
     *    ignores the key entirely — it does not preventDefault and it does
     *    not stopPropagation — so the keystroke reaches Phaser's
     *    window-level listener exactly as it did before.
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
            !this.pickerBlocked() &&
            !sceneClaimsEnter(this.sceneKey() ?? ''),
    );

    /**
     * `aria-keyshortcuts` for the way in. Space-separated per the spec, and
     * derived from the same gate the handler uses so a scene that claims
     * Enter never advertises it.
     */
    protected readonly shortcutLabel = computed(() =>
        this.enterOpensComposer() ? `${CHAT_KEY_LABEL} ${CHAT_OPEN_KEY}` : CHAT_KEY_LABEL,
    );

    /** The badge is decorative, so the accessible name also carries the count. */
    protected readonly pillLabel = computed(() => {
        const unread = this.chat.unread();
        if (unread > 0) return this.t('story.chat.openUnread', { unread });
        // Solo (and the world) carries the same one-liner the panel's
        // notice does, so "is there anyone to talk to?" is answerable
        // without opening anything.
        if (this.inParty()) return this.t('story.chat.open');
        if (this.reach() !== 'world') return this.t('story.chat.openNoParty');
        return this.t(this.worldTalk ? 'story.chat.openWorldTalk' : 'story.chat.openWorld');
    });

    /**
     * Hover tooltip — sighted-mouse redundancy for the keyboard shortcut,
     * plus the solo one-liner, so the pill says what it needs before it is
     * clicked as well as after.
     */
    protected readonly pillTitle = computed(() => {
        if (this.inParty()) return this.hintText();
        const reach = this.t(this.reach() === 'world' ? this.worldNoticeKey : 'story.chat.solo');
        return `${reach} ${this.hintText()}`;
    });

    /**
     * The field's own label. Solo it says whose ear the line reaches (its
     * own), which is the difference the player has to know BEFORE typing —
     * the `aria-describedby` notice under it carries the rest.
     */
    protected readonly talkPlaceholder = computed(() => {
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
        if (this.inputDevice.isTouch()) return this.t('story.chat.hintTouch');
        const key = this.inputDevice.choose(CHAT_KEY_LABEL, 'SELECT');
        // Only where the key is actually ours — a hub that teaches "or
        // Enter" is teaching the dungeon gate (see enterOpensComposer).
        return this.enterOpensComposer()
            ? this.t('story.chat.hintToggleEnter', { key })
            : this.t('story.chat.hintToggle', { key });
    });

    /** The template's `aria-keyshortcuts`, from the same constant as the hint. */
    protected readonly keyLabel = CHAT_KEY_LABEL;

    /** Only the latest peer line is spoken, never the combat transcript. */
    protected readonly announcement = signal('');
    private followLatest = true;
    /** The log element last rendered, and where it was scrolled to. */
    private logShown: HTMLElement | null = null;
    private logScrollTop = 0;

    /**
     * True when the panel is shut and nothing new has arrived for
     * `BALANCE.chatIdleFadeMs`. Drives the CSS fade only — the compact Chat
     * button stays, so nothing becomes unreachable.
     *
     * A signal plus one timer rather than a clock read: this has to flip on
     * its own with no further input, and a computed over `Date.now()` would
     * be a lie in a zoneless app (nothing would re-evaluate it).
     */
    protected readonly logIdle = signal(false);
    private idleTimer?: ReturnType<typeof setTimeout>;
    /** The newest line id the fade timer has already been restarted for. */
    private latestLineId = -1;

    protected readonly quickOpen = signal(false);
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
                        // B inside the wheel is LibGameMenu's back — ours
                        // only closes the plain log panel
                        if (this.chat.panelOpen() && !this.quickOpen()) this.closePanel();
                        break;
                }
            });

        effect(() => {
            const lines = this.history.update(
                this.chat.entries(),
                this.store.dungeonActive() ? this.store.messages() : [],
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
            // Coming back from the idle fade re-measures: the box was
            // max-height: 0 while hidden, so its scrollHeight was meaningless.
            this.logIdle();
            const box = this.logBox()?.nativeElement;
            if (!box) return;
            if (this.followLatest) box.scrollTop = box.scrollHeight;
            // Opening or closing swaps the log for a new element (the
            // resting one renders in the HUD dock, the open one here), so a
            // read position the player scrolled to is carried across.
            else if (box !== this.logShown) box.scrollTop = this.logScrollTop;
            this.logShown = box;
        });

        // A remembered spot is never trusted as written. The window it was
        // chosen in may be gone (a smaller monitor, a resized window, a
        // phone rotated), and a panel parked off-screen takes the only way
        // into the composer with it. Re-clamping on every render is what
        // makes "survives a reload" safe to promise.
        afterRenderEffect(() => {
            const parked = this.position();
            const panel = this.panelBox()?.nativeElement;
            if (!parked || !panel) return;
            const clamped = clampChatPanelPosition(
                parked,
                panel.getBoundingClientRect(),
                this.viewport(),
            );
            // Converges because the guard compares VALUES: a re-clamp of an
            // already-clamped spot writes nothing, so this cannot loop on
            // its own signal.
            if (clamped.x !== parked.x || clamped.y !== parked.y) {
                untracked(() => this.position.set(clamped));
            }
        });

        // Track arrivals only: opening history must not re-announce old lines.
        effect(() => {
            const entries = this.chat.entries();
            const latest = entries[entries.length - 1];
            untracked(() => {
                if (!latest || latest.peerId === CHAT_SELF) return;
                this.announcement.set(`${latest.name}: ${latest.text || latest.glyph}`);
            });
        });

        // Scene handoff (or the feature going away) mid-open: release the
        // input gate + close state. Not focus — the element that had it is
        // already gone, and there is no pill to hand it back to.
        effect(() => {
            if (!this.visible()) {
                this.chat.panelOpen.set(false);
                this.quickOpen.set(false);
                this.keyboardOpen.set(false);
                this.chat.setInputFocused(false);
            }
        });

        // (Leaving a party used to tear the wheel and the field down here.
        // Both survive solo now — doc 23 §7 — so there is nothing to drop:
        // the panel renders the same controls either side of the transition.)

        // Wheel arrows navigate phrases — mirror into the movement gate so
        // browsing the wheel never walks the player (doc 23 §4)
        effect(() => this.chat.wheelOpen.set(this.quickOpen()));

        // One place owns the fade clock, so the pad toggle, the pointer, the
        // keyboard and the scene-handoff force-close cannot each forget it.
        // It also runs once on construction, which is what makes an untouched
        // chat fade instead of sitting there forever.
        effect(() => {
            const open = this.chat.panelOpen();
            untracked(() => {
                if (open) this.logIdle.set(false);
                this.armIdleFade();
            });
        });

        // The exact gate the SELECT handler above applies, mirrored for the
        // report shortcut, which shares the button (ChatService).
        effect(() => this.chat.selectToggleLive.set(this.visible() && !this.pickerBlocked()));

        this.destroyRef.onDestroy(() => {
            clearTimeout(this.idleTimer);
            this.chat.selectToggleLive.set(false);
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
        this.gamepad.registerAction(PAD_ACTIONS.QUICK, {
            gamepad: { buttons: [LibGamepadButton.RB] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CLOSE, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
    }

    onDocumentKeydown(event: KeyboardEvent): void {
        if (!this.visible() || this.dialogService.hasOpenDialogs()) return;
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
        if (event.key === 'Escape' && this.chat.panelOpen() && !editable) {
            event.preventDefault();
            event.stopPropagation();
            this.closePanel();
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
            this.openPanel();
            return;
        }
        if ((CHAT_TOGGLE_KEYS as readonly string[]).includes(event.key.toLowerCase())) {
            event.preventDefault();
            event.stopPropagation();
            // A toggle, not an opener: the key that got you in gets you out.
            // `editable` bailed out above, so this never eats a typed letter.
            if (this.chat.panelOpen()) this.closePanel();
            else this.openPanel();
        }
    }

    protected openPanel(withKeyboard = false): void {
        if (this.pickerBlocked()) return;
        this.keyboardOpen.set(withKeyboard && this.canTalk());
        this.quickOpen.set(false);
        this.chat.panelOpen.set(true);
        this.followLatest = true;
        this.chat.markRead();
        this.focusTalkInput();
    }

    /** Return focus to the canvas so Space/Enter act on the game after closing. */
    protected closePanel(restoreFocus = true): void {
        this.keyboardOpen.set(false);
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.chat.panelOpen.set(false);
        this.chat.setInputFocused(false);
        this.chat.noteUiClose();
        if (restoreFocus)
            setTimeout(() => {
                if (
                    this.destroyRef.destroyed ||
                    this.chat.panelOpen() ||
                    this.dialogService.hasOpenDialogs()
                )
                    return;
                const canvas = this.scenes.getCurrentScene()?.game.canvas;
                if (canvas) {
                    canvas.tabIndex = -1;
                    canvas.focus({ preventScroll: true });
                } else {
                    this.pillButton()?.nativeElement.focus();
                }
            });
    }

    /** Invite peers through the existing Play Together flow. */
    protected openPartyDialog(): void {
        // Don't hand focus back to the pill: the CDK dialog about to open
        // traps focus, and the two would race for it.
        this.closePanel(false);
        // Lazy: PartyDialogComponent drags the spar lobby and the dojo
        // session in, and this widget is mounted for the whole session.
        void import('../../dialog/party-dialog/party-dialog.component').then(m =>
            this.dialogService.open(m.PartyDialogComponent),
        );
    }

    protected openQuick(): void {
        if (!this.chat.quickChatReady()) return;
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
        this.chat.sendQuickChat(pick.id);
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.focusTalkInput();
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
        const box = event.target as HTMLElement;
        this.logScrollTop = box.scrollTop;
        this.followLatest =
            box.scrollTop + box.clientHeight >= box.scrollHeight - LOG_STICK_EPSILON_PX;
    }

    /**
     * Restart the idle fade. Open = suspended (the player is reading it);
     * closed = it fades again `chatIdleFadeMs` after the newest line.
     */
    private armIdleFade(): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        if (this.chat.panelOpen()) return;
        this.idleTimer = setTimeout(() => {
            this.logIdle.set(true);
            // Nothing visible is holding a read position any more, so the
            // next line the player is shown is the newest one.
            this.followLatest = true;
        }, BALANCE.chatIdleFadeMs);
    }

    protected onPanelFocusOut(event: FocusEvent): void {
        const panel = event.currentTarget as HTMLElement;
        if (!(event.relatedTarget instanceof Node) || !panel.contains(event.relatedTarget)) {
            this.chat.setInputFocused(false);
        }
    }

    protected onPanelKeydown(event: KeyboardEvent): void {
        if (this.dialogService.hasOpenDialogs()) return;
        // Keep Tab native and stop scene/global menu hotkeys from the whole bar,
        // including a collapsed dungeon transcript being read with the keyboard.
        // Keyup still reaches Phaser so a key held before opening cannot stick.
        if (event.key === 'Escape' && !event.isComposing) {
            event.preventDefault();
            this.closePanel();
        } else if (!this.quickOpen()) {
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
            this.closePanel();
        }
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
     * Send, then get out of the way.
     *
     * Owner, 2026-09-21: "once you send the input, it should close the text
     * input and go back to the very transparent background view." So a
     * successful send is also the end of the composing state, and
     * `closePanel()` is what hands focus back to the canvas — otherwise the
     * next SPACE is typed into a field the player thinks they have left.
     *
     * The on-screen keyboard is the one exception. It is a pad/touch text
     * surface the player navigated INTO, several presses deep, and closing
     * it out from under them after one line would make sending a second
     * line cost the whole trip again. B (or the close button) is the way
     * out of that one, exactly as it was.
     *
     * A REFUSED send (throttled, filtered, empty, Team Talk off) leaves the
     * composer open with the draft intact — closing on a message that never
     * went anywhere is how a player loses a line without being told.
     */
    protected sendTeamTalk(text = this.talkInput()?.nativeElement.value ?? this.draft()): void {
        if (!this.chat.sendTeamTalk(text)) return;
        this.draft.set('');
        const input = this.talkInput()?.nativeElement;
        if (input) input.value = '';
        if (!this.keyboardOpen()) this.closePanel();
    }

    protected toggleMute(entry: ChatEntry): void {
        if (entry.peerId === 'self') return;
        this.chat.toggleMute(entry.name);
    }

    protected isMutedEntry(entry: ChatEntry): boolean {
        return entry.peerId !== 'self' && this.chat.isMuted(entry.name);
    }

    protected muteLabel(entry: ChatEntry): string {
        // The tier, first, in the order the row draws it. The badge beside
        // the name is an image inside a labelled button, so this string is
        // the ONLY place a screen reader can learn the sender's rank.
        const rank = this.rankBadge(entry)?.label;
        const said = entry.text || entry.glyph;
        const line = rank ? `${rank} ${entry.name}: ${said}` : `${entry.name}: ${said}`;
        // A resting row is disabled (read-only history), so the name must
        // not offer an action the row cannot perform — 4.1.2, and the same
        // reason a self line never offers it either.
        if (entry.peerId === 'self' || !this.chat.panelOpen()) return line;
        const action = this.chat.isMuted(entry.name)
            ? this.t('story.chat.unmute')
            : this.t('story.chat.mute');
        return `${line} — ${action}`;
    }

    // ─── moving the panel (drag + keyboard, WCAG 2.1.1 / 2.5.7 / 2.5.8) ───

    /**
     * localStorage, or nothing. Read through a getter rather than captured
     * once so a jsdom spec that swaps the Storage between tests (the shared
     * worker's `localStorage.clear()`, `worker-state.setup.ts`) is seen.
     */
    private storage(): Storage | null {
        try {
            return typeof localStorage === 'undefined' ? null : localStorage;
        } catch {
            /* blocked by the browser's storage policy */
            return null;
        }
    }

    /** The box a parked panel is clamped into. */
    private viewport(): { width: number; height: number } {
        return { width: window.innerWidth, height: window.innerHeight };
    }

    /**
     * Move the panel to a viewport-relative top-left, clamped so it cannot
     * leave the screen. `persist` is false for the automatic re-clamps
     * (render, resize): those correct a spot the player did not choose, and
     * writing them back would let one session on a small window
     * permanently overwrite the spot picked on a big one.
     */
    private movePanelTo(next: ChatPanelPosition, persist = true): void {
        const panel = this.panelBox()?.nativeElement;
        if (!panel) return;
        const clamped = clampChatPanelPosition(
            next,
            panel.getBoundingClientRect(),
            this.viewport(),
        );
        this.position.set(clamped);
        if (persist) writeChatPanelPosition(this.storage(), clamped);
    }

    /** Where the panel is right now, measured if it has never been moved. */
    private currentPosition(): ChatPanelPosition | null {
        const parked = this.position();
        if (parked) return parked;
        const rect = this.panelBox()?.nativeElement.getBoundingClientRect();
        return rect ? { x: rect.left, y: rect.top } : null;
    }

    protected onGripPointerDown(event: PointerEvent): void {
        // Primary button / touch / pen only: a right-click on the grip is a
        // context menu, not a drag.
        if (event.button !== 0) return;
        const panel = this.panelBox()?.nativeElement;
        const grip = event.currentTarget as HTMLElement | null;
        if (!panel || !grip) return;
        const rect = panel.getBoundingClientRect();
        this.dragOffset = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        this.dragPointerId = event.pointerId;
        // Capture on the GRIP, so a fast drag that outruns the pointer keeps
        // delivering moves to us instead of to whatever is underneath.
        grip.setPointerCapture?.(event.pointerId);
        event.preventDefault();
    }

    protected onGripPointerMove(event: PointerEvent): void {
        if (this.dragPointerId !== event.pointerId) return;
        event.preventDefault();
        this.movePanelTo(
            {
                x: event.clientX - this.dragOffset.x,
                y: event.clientY - this.dragOffset.y,
            },
            // One write at the end of the gesture, not one per pointermove.
            false,
        );
    }

    protected onGripPointerUp(event: PointerEvent): void {
        if (this.dragPointerId !== event.pointerId) return;
        this.dragPointerId = null;
        (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
        const parked = this.position();
        if (parked) writeChatPanelPosition(this.storage(), parked);
    }

    /**
     * The keyboard half of the drag. A pointer gesture is not an
     * alternative to itself (SC 2.1.1), so the grip moves the panel with
     * the arrow keys while it has focus: Shift for a bigger stride, Home to
     * give the spot back and return to the stylesheet's own dock.
     */
    protected onGripKeydown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
        if (event.key === 'Home') {
            event.preventDefault();
            event.stopPropagation();
            this.position.set(null);
            writeChatPanelPosition(this.storage(), null);
            return;
        }
        const step = event.shiftKey
            ? CHAT_PANEL_NUDGE_PX * CHAT_PANEL_NUDGE_FAST_MULTIPLIER
            : CHAT_PANEL_NUDGE_PX;
        let dx = 0;
        let dy = 0;
        switch (event.key) {
            case 'ArrowLeft': dx = -step; break;
            case 'ArrowRight': dx = step; break;
            case 'ArrowUp': dy = -step; break;
            case 'ArrowDown': dy = step; break;
            default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        const from = this.currentPosition();
        if (from) this.movePanelTo({ x: from.x + dx, y: from.y + dy });
    }

    /** A smaller window must not strand the panel off-screen. */
    protected onViewportResize(): void {
        const parked = this.position();
        if (parked) this.movePanelTo(parked, false);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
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
    protected logView(message: TurnMessage): DungeonLogView {
        return dungeonLogView(message, (key, params) => this.t(key, params));
    }

    protected readonly toneGlyphs = LOG_TONE_GLYPHS;

    // ─── the dungeon log's place and fold (doc 69 §3 [F], ticket H8) ───

    private readonly touch = inject(TouchDeviceService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly phoneLayout = inject(PhoneLayoutService);
    private readonly inputBindings = inject(InputBindingsService);

    /**
     * On a floor the resting log docks bottom-left, beside the HUD's bottom
     * bar (doc 69 §3 [F]); everywhere else, and on a touch screen (whose
     * bottom-left is the virtual stick), the corner it always had.
     */
    protected readonly dockSide = computed((): HudDockSide =>
        this.store.dungeonActive() && !this.touch.isTouchDevice() ? 'start' : 'end',
    );

    /** Folded: the resting dungeon log shows its newest line only. */
    protected readonly logFolded = computed(
        () =>
            this.store.dungeonActive() &&
            !this.chat.panelOpen() &&
            this.uiSettings.dungeonHudPrefs(this.phoneLayout.phone()).log === 'collapsed',
    );

    protected toggleLogFold(): void {
        this.uiSettings.toggleDungeonHudFold('log', this.phoneLayout.phone());
    }

    /** "Battle log (L)", from the bound key. */
    protected logFoldHint(): string {
        const label = this.t('dungeon.hud.log.fold');
        const token = this.inputBindings.keysFor(INPUT_ACTIONS.DUNGEON_FOLD_LOG)[0];
        return token
            ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p as Record<string, string | number>)) })
            : label;
    }

    /** Wait for the conditional input, and never steal focus from a newer dialog. */
    private focusTalkInput(): void {
        setTimeout(() => {
            if (
                this.destroyRef.destroyed ||
                !this.chat.panelOpen() ||
                this.quickOpen() ||
                (this.keyboardOpen() && this.canTalk()) ||
                this.dialogService.hasOpenDialogs()
            )
                return;
            const target = this.talkInput()?.nativeElement ?? this.panelBox()?.nativeElement;
            target?.focus();
        });
    }
}
