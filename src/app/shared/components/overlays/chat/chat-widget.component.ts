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
import { map } from 'rxjs/operators';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import {
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatKeyboardComponent } from './chat-keyboard.component';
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
import { CHAT_SELF } from '../../../lib/chat/chat-protocol';
import type { ChatEntry } from '../../../lib/chat/chat-protocol';
/**
 * Scenes the pill belongs in: the ones you can be standing in with a party.
 * Boot/Preloader/MainMenu/PersonalityQuiz are pre-game, and a chat pill
 * floating over the title card or the quiz is noise, not an affordance.
 *
 * Derived from the scene registry rather than re-listed here (doc 32 §6): a
 * new district used to have to remember this file, and forgetting it meant a
 * map you could stand on with a party but not talk from.
 */
import { WORLD_SCENES } from '../../../config/scene-registry';
import { rankBadgeView } from '../../../config/rank.config';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';

/** Gamepad actions — chat-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'chatToggle',
    QUICK: 'chatQuickWheel',
    CLOSE: 'chatClose',
} as const;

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
 * T (also Y or /) TOGGLES typing; Escape also returns to gameplay. The
 * transcript is readable on demand; only peer chat gets a polite live
 * announcement. Shut and quiet for `BALANCE.chatIdleFadeMs`, the log fades
 * out and leaves the compact Chat button behind.
 */
@Component({
    selector: 'app-chat-widget',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameMenuComponent, ChatKeyboardComponent, RankBadgeComponent],
    host: { '(document:keydown)': 'onDocumentKeydown($event)' },
    template: `
        @if (visible()) { @if (!chat.panelOpen() && !store.dungeonActive()) {
        <button
            #pillButton
            type="button"
            class="chat-pill"
            [class.has-unread]="chat.unread() > 0"
            (click)="openPanel()"
            [attr.aria-keyshortcuts]="keyLabel"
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
            [class.with-keyboard]="keyboardOpen()"
            [class.collapsed]="!chat.panelOpen()"
            [class.idle]="logIdle()"
            tabindex="-1"
            (keydown)="onPanelKeydown($event)"
            (focusin)="chat.setInputFocused(true)"
            (focusout)="onPanelFocusOut($event)"
            [attr.aria-label]="panelTitle()">
            <h2 class="panel-title sr-only">{{ panelTitle() }}</h2>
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
            <button type="button" class="pmd-button" (click)="closePanel()">
                {{ t('story.chat.close') }}
            </button>
            } @else {
            <div
                #logBox
                class="chat-log"
                role="log"
                aria-live="off"
                (scroll)="onLogScroll($event)"
                tabindex="0"
                [attr.aria-label]="panelTitle()">
                @for (line of transcript(); track line.id) { @if (line.kind === 'dungeon') {
                <p class="message" [attr.aria-label]="line.message.text">
                    {{ line.message.text }}
                </p>
                } @else { @let entry = line.entry;
                <button
                    type="button"
                    class="line"
                    [class.self]="entry.peerId === 'self'"
                    [class.muted]="isMutedEntry(entry)"
                    [disabled]="entry.peerId === 'self'"
                    (click)="toggleMute(entry)"
                    [attr.aria-label]="muteLabel(entry)">
                    <app-rank-badge class="badge" [rank]="rankBadge(entry)" />
                    <span class="name">{{ entry.name }}</span>
                    <span class="text">{{ entry.text || entry.glyph }}</span>
                    @if (isMutedEntry(entry)) {
                    <span class="mute-chip">{{ t('story.chat.mutedChip') }}</span>
                    }
                </button>
                } } @empty {
                <p class="empty">
                    {{ inParty() ? t('story.chat.empty') : t('story.chat.emptySolo') }}
                </p>
                }
            </div>

            @if (chat.panelOpen()) {
            <div class="input-row">
                <button type="button" class="pmd-button" (click)="openQuick()">
                    {{ t('story.chat.quick') }}
                </button>
                @if (chat.teamTalkOn()) {
                <input
                    #talkInput
                    class="talk-input"
                    type="text"
                    [attr.maxlength]="maxChars"
                    [value]="draft()"
                    (input)="draft.set(talkInput.value)"
                    [readOnly]="keyboardOpen()"
                    [attr.placeholder]="talkPlaceholder()"
                    [attr.aria-label]="talkPlaceholder()"
                    [attr.aria-describedby]="inParty() ? null : noPartyReasonId"
                    (keydown)="onInputKeydown($event)" />
                <button type="button" class="pmd-button keyboard-toggle"
                    [attr.aria-expanded]="keyboardOpen()"
                    (click)="toggleKeyboard()">{{ t('story.chat.keyboard.title') }}</button>
                <button
                    type="button"
                    class="pmd-button"
                    (click)="sendTeamTalk()"
                    [attr.aria-label]="t('story.chat.teamtalk.send')">
                    ➤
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
                <button
                    type="button"
                    class="pmd-button close-btn"
                    (click)="closePanel()"
                    [attr.aria-label]="t('story.chat.close')">
                    ✕
                </button>
            </div>

            @if (keyboardOpen() && chat.teamTalkOn()) {
            <app-chat-keyboard [(text)]="draft" [disabled]="pickerBlocked()"
                (send)="sendTeamTalk(draft())" />
            }
            <div class="chat-help">
                <p class="notice hint-row">{{ hintText() }}</p>
                <details>
                    <summary>{{ t('story.chat.help') }}</summary>
                    <p class="notice">{{ t('story.chat.sessionNotice') }}</p>
                    @if (!inParty()) {
                    <p class="notice" [attr.id]="noPartyReasonId">
                        {{ t('story.chat.soloHint') }}
                    </p>
                    <button
                        type="button"
                        class="pmd-button start-party"
                        (click)="openPartyDialog()">
                        {{ t('story.chat.startParty') }}
                    </button>
                    }
                </details>
            </div>
            } @else {
            <!-- Compact on purpose: this used to be a full-width bar
                             reading "Chat · Press Y to open chat.", which is the
                             other half of "the chat when closed is taking up too
                             much space". The shortcut moved into the title and
                             the accessible name, where it is still one hover (or
                             one screen reader stop) away. -->
            <button
                #pillButton
                type="button"
                class="pmd-button dungeon-chat-open"
                [class.has-unread]="chat.unread() > 0"
                [attr.aria-keyshortcuts]="keyLabel"
                (click)="openPanel()"
                [attr.aria-label]="pillLabel()"
                [attr.title]="pillTitle()">
                <span class="pill-glyph" aria-hidden="true">💬</span>
                <span aria-hidden="true">{{ t('story.chat.pill') }}</span>
                @if (chat.unread() > 0) {
                <span class="unread" aria-hidden="true">{{ chat.unread() }}</span>
                }
            </button>
            } }
        </section>
        }

        <!-- Combat stays quiet. One latest peer line is announced politely. -->
        <p class="sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
        }
    `,
    styles: [
        `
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
                   around it magnifies. Measured exactly that at 1440p.
                   (The panel's buttons escape it through .pmd-button's
                   'font: inherit'; this one is not a .pmd-button.) */
                font-size: 1em;
                cursor: pointer;
            }

            .chat-pill:focus-visible {
                outline: max(3px, 0.08em) solid var(--pmd-gold, #ffd76a);
                outline-offset: 2px;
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

            .chat-panel :focus-visible {
                outline: max(2px, 0.06em) solid var(--pmd-gold, #ffd76a);
                outline-offset: 2px;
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

            /* The global .pmd-button is authored in real px (padding
               6px 16px) for a pane that magnifies it with 'zoom'. Nothing
               magnifies it here, so the widget's own buttons restate their
               box in em. */
            .chat-panel .pmd-button {
                padding: 0.3em 0.7em;
                border-radius: 0.25em;
                border-width: max(1px, 0.03em);
            }

            .close-btn {
                min-width: max(32px, 1.6em);
                min-height: max(32px, 1.6em);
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
            .chat-panel.collapsed.idle {
                background: transparent;
                border-color: transparent;
                /* Hug the button. The panel is already corner-anchored at a
                   reading width, so this is about dropping the remaining
                   box rather than un-spanning the screen. */
                left: auto;
                width: auto;
                align-items: flex-end;
            }

            .chat-panel.collapsed.idle .chat-log {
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

            .line.muted .text {
                opacity: 0.5;
            }

            .name {
                color: #80d8ff;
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

            .off-notice {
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

                .chat-panel.collapsed.idle .chat-log {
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
        this.store.moveWheelOpen() || this.chat.emoteWheelOpen() || this.hubMenu.open(),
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

    private readonly talkInput = viewChild<ElementRef<HTMLInputElement>>('talkInput');
    private readonly logBox = viewChild<ElementRef<HTMLDivElement>>('logBox');
    private readonly panelBox = viewChild<ElementRef<HTMLElement>>('panelBox');
    private readonly pillButton = viewChild<ElementRef<HTMLButtonElement>>('pillButton');

    /** Current Phaser scene key — the pill is world-scenes-only (WORLD_SCENES). */
    private readonly sceneKey = toSignal(
        this.scenes.getSceneChanges().pipe(map(scene => scene?.scene.key ?? null)),
        { initialValue: null },
    );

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
            this.chat.chatEnabled &&
            WORLD_SCENES.includes(this.sceneKey() ?? '') &&
            !(this.store.dungeonActive() && this.store.cutsceneActive()),
    );

    /** In a party = peers can hear us (there is no global/lobby chat). */
    protected readonly inParty = computed(() => this.session.isActive());

    /**
     * The sender's rank badge. NAMED here (not decorative): a chat row shows
     * the team name and nothing else about their rank, so the badge is the
     * only place the tier appears. `entry.rankTier` is 0 for a sender on a
     * build that sent the glyph alone — `rankBadgeView` finds them anyway.
     */
    protected rankBadge(entry: ChatEntry) {
        return rankBadgeView(entry.rankTier, entry.badge);
    }

    /** The badge is decorative, so the accessible name also carries the count. */
    protected readonly pillLabel = computed(() => {
        const unread = this.chat.unread();
        if (unread > 0) return this.t('story.chat.openUnread', { unread });
        // Solo carries the same one-liner the panel's notice does, so "is
        // there anyone to talk to?" is answerable without opening anything.
        return this.inParty() ? this.t('story.chat.open') : this.t('story.chat.openNoParty');
    });

    /**
     * Hover tooltip — sighted-mouse redundancy for the keyboard shortcut,
     * plus the solo one-liner, so the pill says what it needs before it is
     * clicked as well as after.
     */
    protected readonly pillTitle = computed(() =>
        this.inParty() ? this.hintText() : `${this.t('story.chat.solo')} ${this.hintText()}`,
    );

    /**
     * The field's own label. Solo it says whose ear the line reaches (its
     * own), which is the difference the player has to know BEFORE typing —
     * the `aria-describedby` notice under it carries the rest.
     */
    protected readonly talkPlaceholder = computed(() =>
        this.inParty()
            ? this.t('story.chat.teamtalk.placeholder')
            : this.t('story.chat.teamtalk.placeholderSolo'),
    );

    /**
     * The one line that teaches the shortcut. Touch has no key to press and
     * the pill it just tapped is the whole story, so it gets the plain
     * "tap the bubble" wording instead of a keyboard the device lacks.
     */
    protected readonly hintText = computed(() =>
        this.inputDevice.isTouch()
            ? this.t('story.chat.hintTouch')
            : this.t('story.chat.hintToggle', {
                  key: this.inputDevice.choose(CHAT_KEY_LABEL, 'SELECT'),
              }),
    );

    /** The template's `aria-keyshortcuts`, from the same constant as the hint. */
    protected readonly keyLabel = CHAT_KEY_LABEL;

    /** Only the latest peer line is spoken, never the combat transcript. */
    protected readonly announcement = signal('');
    private followLatest = true;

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
            if (box && this.followLatest) box.scrollTop = box.scrollHeight;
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

        this.destroyRef.onDestroy(() => {
            clearTimeout(this.idleTimer);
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
        if (editable || event.repeat || this.store.groundMenuOpen() || this.store.moveWheelOpen())
            return;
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
        this.keyboardOpen.set(withKeyboard && this.chat.teamTalkOn());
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

    protected toggleKeyboard(): void {
        this.keyboardOpen.update(open => !open);
        if (!this.keyboardOpen()) this.focusTalkInput();
    }

    protected sendTeamTalk(text = this.talkInput()?.nativeElement.value ?? this.draft()): void {
        if (this.chat.sendTeamTalk(text)) {
            this.draft.set('');
            const input = this.talkInput()?.nativeElement;
            if (input) input.value = '';
        }
    }

    protected toggleMute(entry: ChatEntry): void {
        if (entry.peerId === 'self') return;
        this.chat.toggleMute(entry.name);
    }

    protected isMutedEntry(entry: ChatEntry): boolean {
        return entry.peerId !== 'self' && this.chat.isMuted(entry.name);
    }

    protected muteLabel(entry: ChatEntry): string {
        if (entry.peerId === 'self') return `${entry.name}: ${entry.text}`;
        const action = this.chat.isMuted(entry.name)
            ? this.t('story.chat.unmute')
            : this.t('story.chat.mute');
        return `${entry.name}: ${entry.text || entry.glyph} — ${action}`;
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    /** Wait for the conditional input, and never steal focus from a newer dialog. */
    private focusTalkInput(): void {
        setTimeout(() => {
            if (
                this.destroyRef.destroyed ||
                !this.chat.panelOpen() ||
                this.quickOpen() ||
                (this.keyboardOpen() && this.chat.teamTalkOn()) ||
                this.dialogService.hasOpenDialogs()
            )
                return;
            const target = this.talkInput()?.nativeElement ?? this.panelBox()?.nativeElement;
            target?.focus();
        });
    }
}
