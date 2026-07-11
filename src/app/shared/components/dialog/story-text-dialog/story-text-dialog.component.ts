import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';

/** A speaking character, drawn as a PMD portrait beside the text box. */
export interface StorySpeaker {
    /** National dex number (portrait id, e.g. Bidoof = 399). */
    dexNo: number;
    /** Portrait trait/emotion (Normal, Angry, Happy, ...). Missing traits fall back. */
    emotion?: string;
    name?: string;
}

/**
 * One dialogue box. Plain strings still work (no portrait). Inline
 * `[item]...[/item]` renders in the special-item color.
 */
export interface StoryLine {
    text: string;
    speaker?: StorySpeaker;
}

export interface StoryTextData {
    /** Dialogue boxes shown one at a time; advance with click/Space/Enter. */
    lines: (string | StoryLine)[];
}

/** Requested emotions that SpriteCollab portraits name differently. */
const EMOTION_ALIASES: Record<string, string[]> = {
    cheerful: ['Joyous', 'Happy', 'Inspired'],
    happy: ['Happy', 'Joyous'],
    angry: ['Angry', 'Determined', 'Shouting'],
    sad: ['Sad', 'Crying', 'Worried'],
    surprised: ['Surprised', 'Shouting'],
};

/**
 * PMD-style scripted dialogue box (doc 03 §1 boss interactions, reusable
 * for story quests). Blocks until the last line is advanced. Speaker
 * portraits render top-right of the box, PMD-style.
 */
@Component({
    selector: 'app-story-text-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!--
            Keyboard advance lives ONLY on the document HostListener below.
            Template keydown bindings here would double-fire with it (the
            box is focused), force-completing every line the moment it
            starts typing — keyboard users never saw the crawl.
        -->
        <div
            class="story-box"
            role="dialog"
            aria-live="polite"
            tabindex="0"
            (click)="advance()">
            @if (portraitUrl(); as url) {
                <div class="portrait-frame" aria-hidden="true">
                    <img class="portrait" [src]="url" [alt]="''" />
                    @if (speakerName(); as name) {
                        <span class="speaker-name">{{ name }}</span>
                    }
                </div>
            }
            <p class="story-line">
                @for (part of parts(); track $index) {
                    @if (part.item) {
                        <span class="item-text">{{ part.text }}</span>
                    } @else {
                        <span>{{ part.text }}</span>
                    }
                }
            </p>
            @if (typingDone()) {
                <span class="advance-hint" aria-hidden="true">▼</span>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .story-box {
                min-width: 420px;
                max-width: 640px;
                background: rgba(16, 24, 48, 0.95);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 16px 20px 20px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                font-size: calc(16px * var(--ui-font-scale, 1));
                cursor: pointer;
                position: relative;
                image-rendering: pixelated;
            }

            .portrait-frame {
                position: absolute;
                right: 8px;
                top: -96px;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
            }

            .portrait {
                width: 80px;
                height: 80px;
                image-rendering: pixelated;
                border: 3px solid #f8f8f8;
                border-radius: 6px;
                background: rgba(16, 24, 48, 0.95);
            }

            .speaker-name {
                font-size: calc(11px * var(--ui-font-scale, 1));
                background: rgba(16, 24, 48, 0.95);
                border: 2px solid #f8f8f8;
                border-radius: 4px;
                padding: 1px 6px;
                white-space: nowrap;
            }

            .story-line {
                margin: 0;
                line-height: 1.5;
                min-height: 1.5em;
            }

            .item-text {
                color: #ffd76a;
                text-shadow: 0 0 6px rgba(255, 200, 60, 0.55);
            }

            .advance-hint {
                position: absolute;
                right: 12px;
                bottom: 6px;
                animation: bob 0.8s ease-in-out infinite;
            }

            @keyframes bob {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(3px);
                }
            }
        `,
    ],
})
export class StoryTextDialogComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<StoryTextData>(DIALOG_DATA);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly soundFx = inject(LibSoundFxService);

    private readonly index = signal(0);
    protected readonly portraitUrl = signal<string | null>(null);

    /** Characters revealed so far by the typewriter (per line). */
    private readonly typed = signal(0);
    private typeTimer?: ReturnType<typeof setInterval>;
    private static readonly CHAR_MS = 25;

    private readonly currentLine = computed<StoryLine>(() => {
        const raw = this.data.lines[this.index()] ?? '';
        return typeof raw === 'string' ? { text: raw } : raw;
    });

    protected readonly speakerName = computed(() => this.currentLine().speaker?.name ?? null);

    /** `[item]...[/item]` segments rendered in the special-item color. */
    private readonly fullParts = computed(() => {
        const text = this.currentLine().text;
        const parts: { text: string; item: boolean }[] = [];
        const re = /\[item\](.*?)\[\/item\]/g;
        let last = 0;
        for (let m = re.exec(text); m; m = re.exec(text)) {
            if (m.index > last) parts.push({ text: text.slice(last, m.index), item: false });
            parts.push({ text: m[1], item: true });
            last = m.index + m[0].length;
        }
        if (last < text.length) parts.push({ text: text.slice(last), item: false });
        return parts.length ? parts : [{ text, item: false }];
    });

    private readonly totalChars = computed(() =>
        this.fullParts().reduce((n, p) => n + p.text.length, 0),
    );

    protected readonly typingDone = computed(() => this.typed() >= this.totalChars());

    /** The typewriter's currently visible slice of each segment. */
    protected readonly parts = computed(() => {
        let budget = this.typed();
        return this.fullParts().map(p => {
            const take = Math.max(0, Math.min(p.text.length, budget));
            budget -= take;
            return { text: p.text.slice(0, take), item: p.item };
        });
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopTyping());
        void this.loadPortrait();
        this.startTyping();
    }

    @HostListener('document:keydown.enter', ['$event'])
    @HostListener('document:keydown.space', ['$event'])
    onKey(event: Event): void {
        // Space must not scroll the page behind the dialog
        event.preventDefault();
        this.advance();
    }

    protected advance(): void {
        // First interaction skips the typewriter; the next one advances
        if (this.typed() < this.totalChars()) {
            this.stopTyping();
            this.typed.set(this.totalChars());
            return;
        }
        const next = this.index() + 1;
        if (next >= this.data.lines.length) {
            this.dialogRef.close();
            return;
        }
        this.index.set(next);
        void this.loadPortrait();
        this.startTyping();
    }

    /** PMD text crawl with the speak blip, mirroring the dungeon message log. */
    private startTyping(): void {
        this.stopTyping();
        this.typed.set(0);
        const flat = this.fullParts()
            .map(p => p.text)
            .join('');
        this.typeTimer = setInterval(() => {
            const at = this.typed();
            if (at >= flat.length) {
                this.stopTyping();
                return;
            }
            const char = flat[at];
            this.typed.set(at + 1);
            // Unlike the message log, '.' still blips — dramatic ellipsis
            // lines ("......") must stay audible
            if (char !== ' ' && char !== ',' && char !== '!' && char !== '?') {
                this.soundFx.play('textSpeak', { volume: 0.05 });
            }
        }, StoryTextDialogComponent.CHAR_MS);
    }

    private stopTyping(): void {
        if (this.typeTimer) {
            clearInterval(this.typeTimer);
            this.typeTimer = undefined;
        }
    }

    private async loadPortrait(): Promise<void> {
        const speaker = this.currentLine().speaker;
        if (!speaker) {
            this.portraitUrl.set(null);
            return;
        }
        const shownIndex = this.index();
        const id = String(speaker.dexNo).padStart(4, '0');
        try {
            const { variant } = await this.portraits.getTraitsForVariant(id);
            if (!variant) {
                if (this.index() === shownIndex) this.portraitUrl.set(null);
                return;
            }
            const trait = this.resolveTrait(speaker.emotion, variant.traits);
            await this.portraits.preloadTraits(id, variant, [trait]);
            // Ignore stale loads if the user already advanced past this line
            if (this.index() === shownIndex) {
                this.portraitUrl.set(this.portraits.buildImageUrl(id, variant, trait));
            }
        } catch {
            if (this.index() === shownIndex) this.portraitUrl.set(null);
        }

        // Prefetch the next line's portrait while this one is on screen so
        // speaker swaps never wait on the network mid-dialogue
        void this.prefetchPortraitAt(shownIndex + 1);
    }

    private async prefetchPortraitAt(index: number): Promise<void> {
        const raw = this.data.lines[index];
        const speaker = typeof raw === 'string' ? undefined : raw?.speaker;
        if (!speaker) return;
        const id = String(speaker.dexNo).padStart(4, '0');
        try {
            const { variant } = await this.portraits.getTraitsForVariant(id);
            if (!variant) return;
            const trait = this.resolveTrait(speaker.emotion, variant.traits);
            await this.portraits.preloadTraits(id, variant, [trait]);
        } catch {
            // Best-effort prefetch only
        }
    }

    private resolveTrait(requested: string | undefined, traits: string[]): string {
        if (traits.length === 0) return 'Normal';
        const find = (name: string) => traits.find(t => t.toLowerCase() === name.toLowerCase());
        if (requested) {
            const exact = find(requested);
            if (exact) return exact;
            for (const alias of EMOTION_ALIASES[requested.toLowerCase()] ?? []) {
                const hit = find(alias);
                if (hit) return hit;
            }
        }
        return find('Normal') ?? traits[0];
    }
}
