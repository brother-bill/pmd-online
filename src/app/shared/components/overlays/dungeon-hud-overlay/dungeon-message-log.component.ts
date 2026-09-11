import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    HostListener,
    inject,
    signal,
} from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

interface DisplayMessage {
    id: number;
    text: string;
    fadeTimeout?: ReturnType<typeof setTimeout>;
    fading: boolean;
}

let nextMsgId = 0;

/**
 * Dungeon message log (bottom-left lines + T-key full-history preview).
 *
 * 2026-07-15: the letter-by-letter typewriter (and its per-character blip)
 * is GONE — combat fires several lines per round and the serial crawl
 * queued them behind each other. Lines now appear instantly with a short
 * fade-in and fade out after a read window; screen readers always got the
 * full text via aria anyway.
 */
@Component({
    selector: 'app-dungeon-message-log',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="message-log" role="log" aria-live="polite" aria-label="Dungeon messages">
            @if (previewOpen()) {
            <div class="message-preview" (wheel)="$event.stopPropagation()">
                @for (msg of previewMessages(); track msg.turn + '-' + $index) {
                <p class="preview-line">{{ msg.text }}</p>
                }
            </div>
            } @for (msg of visibleMessages(); track msg.id) {
            <!-- aria-label mirrors the text: it's the stable hook the e2e
                 suite (status.spec) queries lines by — keep it -->
            <p class="message" [class.fading]="msg.fading" [attr.aria-label]="msg.text">
                {{ msg.text }}
            </p>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            .message-log {
                position: absolute;
                bottom: 16px;
                left: 16px;
                right: 16px;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .message {
                margin: 0;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(14px * var(--ui-font-scale, 1));
                color: white;
                text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.9), -1px -1px 0 rgba(0, 0, 0, 0.9);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                background: rgba(0, 0, 0, 0.5);
                padding: 4px 8px;
                border-radius: 2px;
                transition: opacity 0.5s ease;
                animation: message-in 180ms ease-out;
            }

            @keyframes message-in {
                from {
                    opacity: 0;
                }
            }

            .message.fading {
                opacity: 0;
            }

            .message-preview {
                position: absolute;
                bottom: 100%;
                left: 0;
                right: 0;
                max-height: 40vh;
                overflow-y: auto;
                background: var(--hud-panel-bg);
                border-radius: 4px;
                padding: 8px;
                margin-bottom: 8px;
                pointer-events: auto;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .preview-line {
                margin: 0;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.8);
                text-shadow: var(--hud-text-shadow);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                padding: 2px 4px;
            }
        `,
    ],
})
export class DungeonMessageLogComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly visibleMessages = signal<DisplayMessage[]>([]);
    protected readonly previewOpen = signal(false);
    protected readonly previewMessages = computed(() => {
        const msgs = this.store.messages();
        return msgs.slice(-100);
    });

    /** How many recent lines stay on screen at once. */
    private static readonly MAX_LINES = 4;
    /** Read window before a line fades out. */
    private static readonly FADE_AFTER_MS = 4000;

    private lastProcessedCount = 0;

    constructor() {
        effect(() => {
            const messages = this.store.messages();
            if (messages.length > this.lastProcessedCount) {
                const fresh = messages.slice(this.lastProcessedCount);
                this.lastProcessedCount = messages.length;
                for (const msg of fresh) this.showMessage(msg.text);
            }
        });

        this.destroyRef.onDestroy(() => {
            for (const msg of this.visibleMessages()) {
                if (msg.fadeTimeout) clearTimeout(msg.fadeTimeout);
            }
        });
    }

    @HostListener('document:keydown', ['$event'])
    onKeyDown(e: KeyboardEvent): void {
        // Typing 't' into a text field (chat) must not toggle the preview
        const target = e.target as HTMLElement | null;
        if (
            target &&
            (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable)
        ) {
            return;
        }
        if (e.key === 't' || e.key === 'T') {
            this.previewOpen.update(v => !v);
        }
    }

    /** Show a line instantly (CSS fades it in) and schedule its fade-out. */
    private showMessage(text: string): void {
        const msg: DisplayMessage = { id: nextMsgId++, text, fading: false };
        msg.fadeTimeout = setTimeout(() => {
            msg.fading = true;
            this.visibleMessages.set([...this.visibleMessages()]);
            setTimeout(() => {
                this.visibleMessages.set(this.visibleMessages().filter(m => m.id !== msg.id));
            }, 500);
        }, DungeonMessageLogComponent.FADE_AFTER_MS);

        const kept = this.visibleMessages().slice(
            -(DungeonMessageLogComponent.MAX_LINES - 1),
        );
        this.visibleMessages.set([...kept, msg]);
    }
}
