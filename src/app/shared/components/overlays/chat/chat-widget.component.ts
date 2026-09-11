import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { QUICK_CHAT_GROUPS, quickChatKey } from '../../../config/quick-chat.config';
import type { ChatEntry } from '../../../lib/chat/chat-protocol';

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
 * session log + Quick Chat wheel + (opt-in) Team Talk input. Touch
 * portrait: docks across the touch-controls deck so the canvas is never
 * covered; touch landscape: translucent panel toggled by the corner pill.
 *
 * Input worlds (doc 10): keyboard Y or / opens it (NOT Enter — the hub
 * gate owns Enter), Esc closes; pad SELECT toggles, RB opens the wheel, B
 * closes; touch uses the on-screen buttons. The text field is a native
 * <input> (party-dialog precedent) so mobile keyboards work, and focusing
 * it flips ChatService.inputCaptured() — the scenes' isUiCaptured gate.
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
                    type="button"
                    class="chat-pill"
                    (click)="openPanel()"
                    [attr.aria-label]="pillLabel()">
                    💬
                    <!-- The badge is decorative: the count it draws is already
                         in the button's accessible name (pillLabel), which is
                         the only place a player who cannot see it can get it. -->
                    @if (chat.unread() > 0) {
                        <span class="unread" aria-hidden="true">{{ chat.unread() }}</span>
                    }
                </button>
            } @else {
                <section class="chat-panel" [attr.aria-label]="t('story.chat.title')">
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
                                <p class="empty">{{ t('story.chat.empty') }}</p>
                            }
                        </div>

                        <p class="notice">{{ t('story.chat.sessionNotice') }}</p>

                        <div class="input-row">
                            <button type="button" class="pmd-button" (click)="openQuick()">
                                {{ t('story.chat.quick') }}
                            </button>
                            @if (chat.teamTalkOptIn()) {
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
                                <button type="button" class="pmd-button" (click)="enableTeamTalk()">
                                    {{ t('story.chat.teamtalk.enable') }}
                                </button>
                            }
                        </div>
                    }
                </section>
            }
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
                min-width: 44px;
                min-height: 44px;
                border-radius: 999px;
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                color: #fff;
                font-size: 18px;
                cursor: pointer;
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
    private readonly trans = inject(TranslationService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly maxChars = 140;

    private readonly talkInput =
        viewChild<ElementRef<HTMLInputElement>>('talkInput');
    private readonly logBox = viewChild<ElementRef<HTMLDivElement>>('logBox');

    /** Party chat only exists inside a party (no global/lobby chat). */
    protected readonly visible = computed(
        () => this.chat.chatEnabled && this.session.isActive(),
    );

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

        // Leaving the party mid-open: release the input gate + close state
        effect(() => {
            if (!this.visible()) {
                this.chat.panelOpen.set(false);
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
        this.chat.panelOpen.set(true);
        this.chat.markRead();
    }

    protected closePanel(): void {
        this.quickOpen.set(false);
        this.quickGroup.set(null);
        this.chat.panelOpen.set(false);
        this.chat.setInputFocused(false);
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

    /** First enable shows the keyed explainer (doc 23 §6) — including that
     *  chat is session-only and there is no reporting flow. */
    protected enableTeamTalk(): void {
        void this.dialogService
            .confirm(
                {
                    title: this.t('story.chat.teamtalk.explainTitle'),
                    body: this.t('story.chat.teamtalk.explainBody'),
                    confirmLabel: this.t('story.chat.teamtalk.explainConfirm'),
                    cancelLabel: this.t('story.chat.teamtalk.explainCancel'),
                },
                { disableClose: false },
            )
            .then(confirmed => {
                if (confirmed) void this.chat.setTeamTalkOptIn(true);
            });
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
