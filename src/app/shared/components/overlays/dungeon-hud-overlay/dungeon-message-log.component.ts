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
import { DOCUMENT } from '@angular/common';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { SceneService } from '../../../../core/services/scene/scene.service';

interface DisplayMessage {
    id: number;
    fullText: string;
    displayText: string;
    animating: boolean;
    fadeTimeout?: ReturnType<typeof setTimeout>;
    fading: boolean;
    /** Guards finishMessage against double-firing (interval + skip key). */
    done?: boolean;
}

let nextMsgId = 0;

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
            <p
                class="message"
                [class.animating]="msg.animating"
                [class.fading]="msg.fading"
                [attr.aria-label]="msg.fullText">
                {{ msg.displayText }}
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
                font-family: 'Pokemon-MD', sans-serif;
                font-size: calc(14px * var(--ui-font-scale, 1));
                color: white;
                text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.9), -1px -1px 0 rgba(0, 0, 0, 0.9);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                background: rgba(0, 0, 0, 0.5);
                padding: 4px 8px;
                border-radius: 2px;
                transition: opacity 0.5s ease;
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
                background: rgba(0, 0, 0, 0.75);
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
                font-family: 'Pokemon-MD', sans-serif;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.8);
                text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.9);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                padding: 2px 4px;
            }
        `,
    ],
})
export class DungeonMessageLogComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly sceneService = inject(SceneService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly visibleMessages = signal<DisplayMessage[]>([]);
    protected readonly previewOpen = signal(false);
    protected readonly previewMessages = computed(() => {
        const msgs = this.store.messages();
        return msgs.slice(-100);
    });

    private messageQueue: DisplayMessage[] = [];
    private isProcessing = false;
    private currentInterval?: ReturnType<typeof setInterval>;
    /** The line the typewriter is currently crawling (for flush/skip). */
    private currentMessage?: DisplayMessage;
    private lastProcessedCount = 0;
    private skipHandler?: (e: KeyboardEvent) => void;

    constructor() {
        effect(() => {
            const messages = this.store.messages();
            if (messages.length > this.lastProcessedCount) {
                const newMessages = messages.slice(this.lastProcessedCount);
                this.lastProcessedCount = messages.length;

                // If multiple messages arrive at once (e.g. room-wide move),
                // flush the existing queue so they don't pile up
                if (newMessages.length > 2 && this.messageQueue.length > 0) {
                    this.flushQueue();
                }

                for (const msg of newMessages) {
                    this.enqueueMessage(msg.text);
                }
            }
        });

        this.destroyRef.onDestroy(() => {
            this.cleanup();
        });
    }

    @HostListener('document:keydown', ['$event'])
    onKeyDown(e: KeyboardEvent): void {
        if (e.key === 't' || e.key === 'T') {
            this.previewOpen.update(v => !v);
        }
    }

    /**
     * Instantly display the queued backlog and finish the in-flight line.
     * Used when a burst of messages arrives to prevent pile-up. Processing
     * state stays owned by finishMessage/processNext — flush must NOT
     * touch isProcessing itself or a second processing chain can fork.
     */
    private flushQueue(): void {
        const remaining = this.messageQueue.splice(0);
        for (const msg of remaining) {
            msg.done = true;
            msg.displayText = msg.fullText;
            msg.animating = false;
            this.addToVisible(msg);
            this.scheduleFade(msg);
        }
        if (this.currentMessage) {
            this.finishMessage(this.currentMessage);
        }
    }

    private enqueueMessage(text: string): void {
        const msg: DisplayMessage = {
            id: nextMsgId++,
            fullText: text,
            displayText: '',
            animating: true,
            fading: false,
        };
        this.messageQueue.push(msg);
        if (!this.isProcessing) {
            this.processNext();
        }
    }

    private processNext(): void {
        if (this.messageQueue.length === 0) {
            this.isProcessing = false;
            this.removeSkipHandler();
            return;
        }

        this.isProcessing = true;
        const msg = this.messageQueue.shift()!;
        this.currentMessage = msg;

        // Add to visible
        this.addToVisible(msg);
        this.installSkipHandler(msg);

        // Reveal from ELAPSED TIME, not one char per tick: on a busy main
        // thread setInterval callbacks coalesce to one per frame, and a
        // per-tick crawl slows to the frame rate — with serial message
        // processing the whole log backs up behind it.
        let charIndex = 0;
        const startedAt = performance.now();
        this.currentInterval = setInterval(() => {
            if (charIndex >= msg.fullText.length) {
                this.finishMessage(msg);
                return;
            }

            const owed = Math.min(
                msg.fullText.length,
                Math.floor((performance.now() - startedAt) / 25),
            );
            if (owed <= charIndex) return;
            const char = msg.fullText[owed - 1];
            charIndex = owed;
            msg.displayText = msg.fullText.substring(0, charIndex);
            this.updateVisible();

            // Play speak sound on non-space, non-punctuation characters
            // (one blip per tick even when a late tick reveals several)
            if (char !== ' ' && char !== '.' && char !== ',' && char !== '!' && char !== '?') {
                this.playSpeak();
            }
        }, 25);
    }

    private finishMessage(msg: DisplayMessage): void {
        // The typewriter interval AND the any-key skip handler both call
        // this; firing twice forked processNext into parallel chains whose
        // intervals clobbered each other — the log froze on one line while
        // everything after it queued forever (classic repro: held B during
        // a petrify-orb message burst, since key REPEATS hit the skip
        // handler dozens of times)
        if (msg.done) return;
        msg.done = true;

        if (this.currentInterval) {
            clearInterval(this.currentInterval);
            this.currentInterval = undefined;
        }

        if (this.currentMessage === msg) this.currentMessage = undefined;
        msg.displayText = msg.fullText;
        msg.animating = false;
        this.updateVisible();
        this.removeSkipHandler();
        this.scheduleFade(msg);

        // Process next message after short gap
        setTimeout(() => this.processNext(), 50);
    }

    /** Fade a completed line out after it has had time to be read. */
    private scheduleFade(msg: DisplayMessage): void {
        msg.fadeTimeout = setTimeout(() => {
            msg.fading = true;
            this.updateVisible();
            // Remove from DOM after fade transition
            setTimeout(() => {
                this.removeFromVisible(msg.id);
            }, 500);
        }, 4000);
    }

    private installSkipHandler(msg: DisplayMessage): void {
        this.removeSkipHandler();
        this.skipHandler = (e: KeyboardEvent) => {
            // Don't skip on T key (used for preview toggle)
            if (e.key === 't' || e.key === 'T') return;
            // Held keys (B-run, arrows) auto-repeat — only a fresh press skips
            if (e.repeat) return;
            // Skip: instantly show full text
            if (this.currentInterval) {
                clearInterval(this.currentInterval);
                this.currentInterval = undefined;
            }
            this.finishMessage(msg);
        };
        this.document.addEventListener('keydown', this.skipHandler);
    }

    private removeSkipHandler(): void {
        if (this.skipHandler) {
            this.document.removeEventListener('keydown', this.skipHandler);
            this.skipHandler = undefined;
        }
    }

    private addToVisible(msg: DisplayMessage): void {
        const current = this.visibleMessages();
        // Keep last 3 completed + 1 animating
        const completed = current.filter(m => !m.animating);
        const kept = completed.slice(-3);
        this.visibleMessages.set([...kept, msg]);
    }

    private updateVisible(): void {
        // Trigger signal update by creating new array reference
        this.visibleMessages.set([...this.visibleMessages()]);
    }

    private removeFromVisible(id: number): void {
        this.visibleMessages.set(this.visibleMessages().filter(m => m.id !== id));
    }

    private playSpeak(): void {
        try {
            const scene = this.sceneService.getCurrentScene();
            if (scene?.sound?.isPlaying !== undefined) {
                scene.sound.play('textSpeak', { volume: 0.17 });
            }
        } catch {
            // Sound not loaded yet — ignore
        }
    }

    private cleanup(): void {
        if (this.currentInterval) {
            clearInterval(this.currentInterval);
        }
        this.removeSkipHandler();
        const msgs = this.visibleMessages();
        for (const msg of msgs) {
            if (msg.fadeTimeout) clearTimeout(msg.fadeTimeout);
        }
    }
}
