import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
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
import { ChatService } from '../../../../core/services/chat/chat.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { QUICK_CHAT_GROUPS, quickChatKey } from '../../../config/quick-chat.config';
import { Scenes } from '../../../enums/scenes';
import { CHAT_SELF } from '../../../lib/chat/chat-protocol';
import type { ChatEntry } from '../../../lib/chat/chat-protocol';

/**
 * Scenes the pill belongs in: the ones you can be standing in with a party.
 * Boot/Preloader/MainMenu/PersonalityQuiz are pre-game, and a chat pill
 * floating over the title card or the quiz is noise, not an affordance.
 */
const WORLD_SCENES: readonly string[] = [Scenes.HubWorld, Scenes.Dungeon, Scenes.Plot];

/** Gamepad actions — chat-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'chatToggle',
    QUICK: 'chatQuickWheel',
    CLOSE: 'chatClose',
} as const;

/** Quick Chat menu payload: a group drill-down or a sendable phrase. */
type QuickPick = { type: 'group'; id: string } | { type: 'phrase'; id: string };

/**
 * Party chat corner widget (doc 23 §3): collapsed pill with unread count
 * bottom-right (the dungeon message log owns bottom-left), expanding to a
 * session log + Quick Chat wheel + Team Talk input. Touch portrait: docks
 * across the touch-controls deck so the canvas is never covered; touch
 * landscape: translucent panel toggled by the corner pill.
 *
 * **The pill is shown whether or not you are in a party** (doc 23 §1's
 * offline face). T1 gated the whole widget on `session.isActive()`, which
 * meant a solo player saw no sign chat existed and had nothing to click on
 * the way to having one — the 2026-09-12 playtest report ("no way to start
 * a chat, no chat appears") is exactly that hole. With no party the panel
 * says so and offers the Play Together dialog, which is the only thing a
 * player in that state can usefully do.
 *
 * Input worlds (doc 10): keyboard Y or / opens it (NOT Enter — the hub
 * gate owns Enter), Esc closes; pad SELECT toggles, RB opens the wheel, B
 * closes; touch uses the on-screen buttons. The text field is a native
 * <input> (party-dialog precedent) so mobile keyboards work, and focusing
 * it flips ChatService.inputCaptured() — the scenes' isUiCaptured gate.
 *
 * Opening moves focus into the panel and closing puts it back on the pill
 * (WCAG 2.4.3, doc 23 §9); a message that arrives while the panel is shut
 * is announced through the `role="status"` line, since the panel's own
 * `role="log"` cannot speak for a panel that is not rendered.
 */
@Component({
    selector: 'app-chat-widget',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameMenuComponent],
    template: `
        @if (visible()) {
            @if (!chat.panelOpen()) {
                <button
                    #pillButton
                    type="button"
                    class="chat-pill"
                    [class.has-unread]="chat.unread() > 0"
                    (click)="openPanel()"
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
                    tabindex="-1"
                    [attr.aria-label]="t('story.chat.title')">
                    <header class="panel-header">
                        <span class="panel-title">{{ t('story.chat.title') }}</span>
                        <button
                            type="button"
                            class="pmd-button close-btn"
                            (click)="closePanel()"
                            [attr.aria-label]="t('story.chat.close')">
                            ✕
                        </button>
                    </header>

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
                    } @else {
                        <div #logBox class="chat-log" role="log" aria-live="polite">
                            @for (entry of chat.entries(); track trackEntry(entry)) {
                                <button
                                    type="button"
                                    class="line"
                                    [class.self]="entry.peerId === 'self'"
                                    [class.muted]="isMutedEntry(entry)"
                                    [disabled]="entry.peerId === 'self'"
                                    (click)="toggleMute(entry)"
                                    [attr.aria-label]="muteLabel(entry)">
                                    <span class="badge" aria-hidden="true">{{ entry.badge }}</span>
                                    <span class="name">{{ entry.name }}</span>
                                    <span class="text">{{ entry.text || entry.glyph }}</span>
                                    @if (isMutedEntry(entry)) {
                                        <span class="mute-chip">{{ t('story.chat.mutedChip') }}</span>
                                    }
                                </button>
                            } @empty {
                                <p class="empty">
                                    {{
                                        inParty()
                                            ? t('story.chat.empty')
                                            : t('story.chat.noParty')
                                    }}
                                </p>
                            }
                        </div>

                        @if (inParty()) {
                            <p class="notice">{{ t('story.chat.sessionNotice') }}</p>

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
                                        [attr.placeholder]="t('story.chat.teamtalk.placeholder')"
                                        [attr.aria-label]="t('story.chat.teamtalk.placeholder')"
                                        (focus)="chat.setInputFocused(true)"
                                        (blur)="chat.setInputFocused(false)"
                                        (keydown)="onInputKeydown($event)" />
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
                            </div>
                        } @else {
                            <!-- The whole point of showing the widget with no
                                 party: the next step is one button away. -->
                            <p class="notice">{{ t('story.chat.noPartyHint') }}</p>
                            <div class="input-row">
                                <button
                                    type="button"
                                    class="pmd-button"
                                    (click)="openPartyDialog()">
                                    {{ t('story.chat.startParty') }}
                                </button>
                            </div>
                        }
                        <p class="notice hint-row">{{ hintText() }}</p>
                    }
                </section>
            }

            <!-- Arrivals while the panel is SHUT. The unread bubble is the
                 sighted cue and the pill's name carries the count, but
                 neither speaks on its own — the panel's role="log" only
                 covers messages that land while it is rendered. -->
            <p class="sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
        }
    `,
    styles: [
        `
            :host {
                pointer-events: none;
            }

            .chat-pill,
            .chat-panel {
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            }

            .chat-pill {
                position: fixed;
                right: 12px;
                bottom: 12px;
                z-index: 45;
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 44px;
                min-height: 44px;
                padding: 0 14px;
                border-radius: 999px;
                /* Gold rim + a solid dark fill: the T1 pill was a translucent
                   grey square on top of a bright tileset, which is how a
                   playtester looks straight past it. */
                border: 2px solid var(--pmd-gold, #ffd76a);
                background: rgba(10, 10, 18, 0.92);
                color: #fff;
                font-size: 16px;
                cursor: pointer;
            }

            .chat-pill:focus-visible {
                outline: 3px solid var(--pmd-gold, #ffd76a);
                outline-offset: 2px;
            }

            .pill-glyph {
                font-size: 18px;
            }

            .pill-text {
                color: var(--pmd-gold, #ffd76a);
                font-size: 14px;
                white-space: nowrap;
            }

            .chat-pill .unread {
                position: absolute;
                top: -6px;
                right: -6px;
                min-width: 18px;
                height: 18px;
                border-radius: 9px;
                background: var(--pmd-gold, #ffd76a);
                color: #1d1f3e;
                font-size: 11px;
                line-height: 18px;
                padding: 0 4px;
            }

            .chat-panel {
                position: fixed;
                right: 12px;
                bottom: 12px;
                z-index: 45;
                width: 320px;
                max-height: 46vh;
                display: flex;
                flex-direction: column;
                gap: 6px;
                padding: 8px;
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                color: #fff;
            }

            .panel-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
            }

            .panel-title {
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #ffd76a);
            }

            .close-btn {
                min-width: 32px;
                min-height: 32px;
            }

            .chat-log {
                flex: 1;
                min-height: 60px;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .line {
                display: flex;
                gap: 6px;
                align-items: baseline;
                text-align: left;
                border: none;
                background: rgba(255, 255, 255, 0.06);
                border-radius: 3px;
                padding: 3px 6px;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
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
                flex-shrink: 0;
            }

            .text {
                overflow-wrap: anywhere;
            }

            .mute-chip {
                margin-left: auto;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .empty,
            .notice {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.65;
            }

            /* The shortcut is the thing a player has to be TOLD once; give it
               the gold so it doesn't sink into the session notice above it. */
            .hint-row {
                color: var(--pmd-gold, #ffd76a);
                opacity: 0.8;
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
                gap: 6px;
                align-items: stretch;
            }

            .talk-input {
                flex: 1;
                min-width: 0;
                background: rgba(255, 255, 255, 0.1);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                color: #fff;
                font: inherit;
                padding: 4px 6px;
            }

            .quick-menu {
                overflow-y: auto;
            }

            /* Touch layouts (keep the query in sync with TouchDeviceService) */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                /* Deck tab: the pill sits at the top of the control deck
                   (just under the canvas strip — its height is
                   100vw / aspect, see --pmd-game-aspect), and the panel
                   docks over the DECK, so the canvas is never covered */
                .chat-pill {
                    top: calc(100vw / var(--pmd-game-aspect, 1.78) + 8px);
                    bottom: auto;
                    right: 8px;
                }

                .chat-panel {
                    top: calc(100vw / var(--pmd-game-aspect, 1.78) + 8px);
                    left: 8px;
                    right: 8px;
                    bottom: calc(8px + env(safe-area-inset-bottom));
                    width: auto;
                    max-height: none;
                }
            }

            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                /* Top-right corner: the virtual diamond + R shoulder own the
                   bottom-right. Panel is translucent over the canvas. */
                .chat-pill {
                    top: calc(12px + env(safe-area-inset-top));
                    bottom: auto;
                    right: calc(12px + env(safe-area-inset-right));
                }

                .chat-panel {
                    top: calc(12px + env(safe-area-inset-top));
                    bottom: auto;
                    right: calc(12px + env(safe-area-inset-right));
                    background: rgba(10, 10, 18, 0.72);
                    max-height: 70dvh;
                }
            }

            @media (prefers-reduced-motion: no-preference) {
                .chat-panel {
                    animation: chat-panel-in 140ms ease-out;
                }

                @keyframes chat-panel-in {
                    from {
                        opacity: 0;
                        transform: translateY(6px);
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
                        transform: translateY(-3px);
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
    protected readonly touchDevice = inject(TouchDeviceService);
    private readonly store = inject(DungeonTurnStore);
    private readonly scenes = inject(SceneService);
    private readonly trans = inject(TranslationService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly maxChars = 140;

    private readonly talkInput =
        viewChild<ElementRef<HTMLInputElement>>('talkInput');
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
     * only SENDS inside a party, but a player with no party is exactly the
     * player who needs to be told chat exists and how to get one.
     */
    protected readonly visible = computed(
        () => this.chat.chatEnabled && WORLD_SCENES.includes(this.sceneKey() ?? ''),
    );

    /** In a party = the send paths exist (there is no global/lobby chat). */
    protected readonly inParty = computed(() => this.session.isActive());

    /**
     * The closed pill's accessible name. The unread badge is `aria-hidden`
     * (it is a decorative bubble), so the count has to live in the NAME or
     * it is sighted-only — the panel's `role="log"` covers messages that
     * arrive while it is open, which is exactly the case the badge is not
     * for (WCAG 1.3.1 / 4.1.2).
     */
    protected readonly pillLabel = computed(() => {
        const unread = this.chat.unread();
        return unread > 0
            ? this.t('story.chat.openUnread', { unread })
            : this.t('story.chat.open');
    });

    /** Hover tooltip — sighted-mouse redundancy for the keyboard shortcut. */
    protected readonly pillTitle = computed(() => this.hintText());

    /**
     * The one line that teaches the shortcut. Touch has no key to press and
     * the pill it just tapped is the whole story, so it gets the plain
     * "tap the bubble" wording instead of a keyboard the device lacks.
     */
    protected readonly hintText = computed(() =>
        this.touchDevice.isTouchDevice()
            ? this.t('story.chat.hintTouch')
            : this.t('story.chat.hint'),
    );

    /** Spoken when a peer's line lands while the panel is closed. */
    protected readonly announcement = signal('');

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
                if (event.type !== 'down' || !this.visible()) return;
                if (this.dialogService.hasOpenDialogs()) return;
                switch (event.action) {
                    case PAD_ACTIONS.TOGGLE:
                        if (this.chat.panelOpen()) this.closePanel();
                        else this.openPanel();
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

        // Keep the newest line in view (chat log reads bottom-up)
        effect(() => {
            this.chat.entries();
            const box = this.logBox()?.nativeElement;
            if (box) setTimeout(() => (box.scrollTop = box.scrollHeight));
        });

        // Announce an arrival the closed pill can only draw as a number.
        // Tracks the log ONLY: reading panelOpen() reactively here would
        // re-announce the last message every time the panel is toggled.
        effect(() => {
            const entries = this.chat.entries();
            const latest = entries[entries.length - 1];
            untracked(() => {
                if (!latest || latest.peerId === CHAT_SELF) return;
                if (this.chat.panelOpen()) return;
                this.announcement.set(
                    `${latest.name}: ${latest.text || latest.glyph}`,
                );
            });
        });

        // Scene handoff (or the feature going away) mid-open: release the
        // input gate + close state. Not focus — the element that had it is
        // already gone, and there is no pill to hand it back to.
        effect(() => {
            if (!this.visible()) {
                this.chat.panelOpen.set(false);
                this.quickOpen.set(false);
                this.chat.setInputFocused(false);
            }
        });

        // Walking out of the party with the panel open: the Quick Chat
        // wheel and the text field both just stopped existing, so drop the
        // wheel rather than leave the movement gate held by a dead menu.
        effect(() => {
            if (!this.inParty()) {
                this.quickOpen.set(false);
                this.chat.setInputFocused(false);
            }
        });

        // Wheel arrows navigate phrases — mirror into the movement gate so
        // browsing the wheel never walks the player (doc 23 §4)
        effect(() => this.chat.wheelOpen.set(this.quickOpen()));

        this.destroyRef.onDestroy(() => {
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

    @HostListener('document:keydown', ['$event'])
    onDocumentKeydown(event: KeyboardEvent): void {
        if (!this.visible() || this.dialogService.hasOpenDialogs()) return;
        const target = event.target as HTMLElement | null;
        const editable =
            !!target &&
            (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable);
        if (event.key === 'Escape') {
            // The Team Talk input's own Esc handler stops propagation, so
            // reaching here means no text field owns the key
            if (this.quickOpen()) {
                event.preventDefault();
                this.quickOpen.set(false);
                this.chat.noteUiClose();
            } else if (this.chat.panelOpen() && !editable) {
                event.preventDefault();
                this.closePanel();
                this.chat.noteUiClose();
            }
            return;
        }
        if (editable) return;
        if (event.key === 'y' || event.key === 'Y') {
            event.preventDefault();
            if (this.chat.panelOpen()) this.closePanel();
            else this.openPanel();
        } else if (event.key === '/') {
            // The chat convention: slash goes straight to typing
            event.preventDefault();
            this.openPanel();
            this.focusTalkInput();
        }
    }

    protected openPanel(): void {
        const wasOpen = this.chat.panelOpen();
        this.chat.panelOpen.set(true);
        this.chat.markRead();
        // Reading the log is the point of opening it, so put focus on the
        // panel (not its first button): AT reads the panel's name, then Tab
        // walks log → input → Quick Chat (2.4.3). `/` overrides this by
        // focusing the input itself a tick later.
        if (!wasOpen) {
            setTimeout(() => this.panelBox()?.nativeElement.focus());
        }
    }

    /** `restoreFocus` is false only when nothing asked for the close (the
     *  panel is being torn down), where there is no pill to focus. */
    protected closePanel(restoreFocus = true): void {
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.chat.panelOpen.set(false);
        this.chat.setInputFocused(false);
        if (restoreFocus) setTimeout(() => this.pillButton()?.nativeElement.focus());
    }

    /** No party, no send path — this is the button that gets you one. */
    protected openPartyDialog(): void {
        // Don't hand focus back to the pill: the CDK dialog about to open
        // traps focus, and the two would race for it.
        this.closePanel(false);
        // Lazy: PartyDialogComponent drags the spar lobby and the dojo
        // session in, and this widget is mounted for the whole session.
        void import(
            '../../dialog/party-dialog/party-dialog.component'
        ).then(m => this.dialogService.open(m.PartyDialogComponent));
    }

    protected openQuick(): void {
        if (!this.chat.quickChatReady()) return;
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
    }

    protected onQuickBack(): void {
        if (this.quickGroup() !== null) {
            this.quickGroup.set(null);
            this.quickIndex.set(0);
        } else {
            this.quickOpen.set(false);
        }
    }

    protected onInputKeydown(event: KeyboardEvent): void {
        // Keys typed into the field must never leak to scene hotkeys
        event.stopPropagation();
        if (event.key === 'Enter') {
            event.preventDefault();
            this.sendTeamTalk();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            (event.target as HTMLInputElement).blur();
            this.chat.noteUiClose();
        }
    }

    protected sendTeamTalk(): void {
        const input = this.talkInput()?.nativeElement;
        if (!input) return;
        if (this.chat.sendTeamTalk(input.value)) input.value = '';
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

    protected trackEntry(entry: ChatEntry): string {
        return `${entry.peerId}:${entry.seq}:${entry.ts}`;
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    private focusTalkInput(): void {
        if (this.dialogService.hasOpenDialogs()) return;
        // The input renders on the next tick when the panel just opened
        setTimeout(() => {
            const input = this.talkInput()?.nativeElement;
            if (input && !this.dialogService.hasOpenDialogs()) input.focus();
        });
    }
}
