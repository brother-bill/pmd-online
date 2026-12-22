import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * The Vow page (doc 68 §3.4, #6487): "On a pick, the words are written
 * letter by letter into a page that slides into the Team Log, with a pen
 * sound, while the Partner's portrait watches."
 *
 * Two pieces, both driven by the story box (`StoryTextDialogComponent`), which
 * owns every press and the line that follows:
 *
 * - `VowPen`, the clock: it writes the answer one letter at a time, asks for
 *   a pen stroke while letters are being written, one at a time, finishes on the first press
 *   and sends the page away on the next, the typewriter's rule. Under Reduce
 *   motion it writes at once with a single stroke and the page does not
 *   slide.
 * - `StoryVowPageComponent`, the drawing: the page headed with the Team Log's
 *   title, the words written so far, and the watcher's face beside it. It
 *   has no control of its own: the box's ▼ is what reads on.
 */

/** Where the page is: writing, written and waiting for a press, sliding away, gone. */
export type VowPenPhase = 'writing' | 'written' | 'leaving' | 'done';

export interface VowPenOptions {
    /** The answer, already resolved: the option's label. */
    text: string;
    /** Reduce motion: the words at once, one stroke, no slide. */
    reduced: boolean;
    /** One letter's time (`BALANCE.vowPage.letterMs`). */
    letterMs: number;
    /** The slide away (`BALANCE.vowPage.slideMs`). */
    slideMs: number;
    /** How long one stroke's sound lasts (`BALANCE.vowPage.strokeMs`): the next waits for it, so they never pile up. */
    strokeMs: number;
    /** Play one pen stroke. */
    stroke: () => void;
    /** The page has gone: the box reads on. Called once. */
    done: () => void;
}

/**
 * The answer as the pen writes it: code points, not UTF-16 units, so a
 * letter outside the Basic Multilingual Plane is never written in halves.
 */
export function vowLetters(text: string): string[] {
    return Array.from(text);
}

/** A letter the pen draws a stroke for: anything but white space. */
function isStroke(letter: string): boolean {
    return /\S/u.test(letter);
}

export class VowPen {
    private readonly letters: string[];
    private readonly _shown = signal(0);
    private readonly _phase = signal<VowPenPhase>('writing');
    private writeTimer?: ReturnType<typeof setInterval>;
    private slideTimer?: ReturnType<typeof setTimeout>;

    /** Letters written so far. */
    readonly shown = this._shown.asReadonly();
    readonly phase = this._phase.asReadonly();

    constructor(private readonly options: VowPenOptions) {
        this.letters = vowLetters(options.text);
    }

    /**
     * Start writing. The count comes from ELAPSED time, as the text crawl's
     * does: a late tick on a busy main thread writes every letter it owes, so
     * the pen never falls behind the clock. One stroke's sound covers the
     * letters written while it lasts (`strokeMs`).
     */
    start(): void {
        this.stop();
        const total = this.letters.length;
        if (this.options.reduced || total === 0) {
            this._shown.set(total);
            this._phase.set('written');
            if (total > 0) this.options.stroke();
            return;
        }
        this._shown.set(0);
        this._phase.set('writing');
        const startedAt = performance.now();
        let strokedAt = -Infinity;
        this.writeTimer = setInterval(() => {
            const owed = Math.min(total, Math.floor((performance.now() - startedAt) / this.options.letterMs));
            const at = this._shown();
            if (owed <= at) return;
            this._shown.set(owed);
            if (performance.now() - strokedAt >= this.options.strokeMs && this.letters.slice(at, owed).some(isStroke)) {
                strokedAt = performance.now();
                this.options.stroke();
            }
            if (owed >= total) {
                this.stopWriting();
                this._phase.set('written');
            }
        }, this.options.letterMs);
    }

    /**
     * A press (A, Enter, Space, a tap): the first finishes the writing, the
     * next sends the page away. A press while it slides does nothing.
     */
    press(): void {
        const phase = this._phase();
        if (phase === 'writing') {
            this.stopWriting();
            this._shown.set(this.letters.length);
            this._phase.set('written');
            return;
        }
        if (phase !== 'written') return;
        if (this.options.reduced) {
            this.finish();
            return;
        }
        this._phase.set('leaving');
        this.slideTimer = setTimeout(() => this.finish(), this.options.slideMs);
    }

    /** Stop every timer without reading on (the box closing, a new line). */
    stop(): void {
        this.stopWriting();
        if (this.slideTimer !== undefined) {
            clearTimeout(this.slideTimer);
            this.slideTimer = undefined;
        }
    }

    private finish(): void {
        this.stop();
        if (this._phase() === 'done') return;
        this._phase.set('done');
        this.options.done();
    }

    private stopWriting(): void {
        if (this.writeTimer !== undefined) {
            clearInterval(this.writeTimer);
            this.writeTimer = undefined;
        }
    }
}

/**
 * The page itself. Screen space in a zoomed pane: real px, and an explicit
 * unitless line height on every run of text.
 *
 * A screen reader hears the words ONCE: the written letters are hidden from
 * it, and a visually hidden copy of the whole answer goes in with the page,
 * inside the box's polite live region, so the page is announced as it
 * appears ("Team Log", then the words) and never letter by letter.
 */
@Component({
    selector: 'app-story-vow-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            class="vow-page"
            [class.leaving]="leaving()"
            [class.still]="reduced()"
            [style.--vow-slide-ms]="slideMs() + 'ms'">
            <div class="vow-sheet">
                <p class="vow-title">{{ title() }}</p>
                <!-- The letters as they are written, and the rest of the
                     answer held in place unseen, so the page is its final
                     size from the first letter and nothing reflows as the
                     pen moves. Hidden from assistive tech: the copy below
                     is what a screen reader hears. -->
                <p class="vow-words" aria-hidden="true" [attr.lang]="lang()">
                    <span class="vow-written">{{ written() }}</span><span class="vow-unwritten">{{ unwritten() }}</span>
                </p>
                <p class="sr-only vow-said" [attr.lang]="lang()">{{ text() }}</p>
            </div>
            @if (watching()) {
                <!-- The watcher's face (the Partner): decoration, as the
                     box's own portrait is. -->
                <div class="vow-watcher" aria-hidden="true">
                    @if (watcherUrl(); as url) {
                        <img class="vow-watcher-image" [src]="url" [alt]="''" />
                    } @else if (watcherMissing()) {
                        <span class="vow-watcher-unknown">?</span>
                    }
                </div>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                margin-top: 10px;
            }

            /* The slide away, into the Team Log: up and toward the corner
               the hub menu opens from, shrinking as it goes. Reduce motion
               (still) never moves; the box reads on at the press instead. */
            .vow-page {
                display: flex;
                align-items: flex-start;
                gap: 12px;
                transform-origin: top right;
                transition:
                    transform var(--vow-slide-ms, 600ms) ease-in,
                    opacity var(--vow-slide-ms, 600ms) ease-in;
            }

            .vow-page.leaving {
                transform: translate(24px, -48px) scale(0.3) rotate(-6deg);
                opacity: 0;
            }

            .vow-page.still {
                transition: none;
            }

            /* Paper: a warm sheet with a ruled margin, dark ink on it (well
               over AA either way). */
            .vow-sheet {
                flex: 1 1 auto;
                min-width: 0;
                box-sizing: border-box;
                padding: 10px 14px 12px;
                background: #f3ead2;
                color: #2b2433;
                border-left: 4px solid #b9a77a;
                border-radius: 4px;
                box-shadow: 0 2px 0 rgba(0, 0, 0, 0.35);
            }

            .vow-title {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                letter-spacing: 0.06em;
                color: #5c4b2e;
            }

            /* The answer, in the player's hand: slanted, upright in
               Japanese where a synthesized slant reads badly. */
            .vow-words {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1.4;
                font-style: italic;
                white-space: pre-line;
            }

            .vow-words:lang(ja) {
                font-style: normal;
            }

            .vow-unwritten {
                visibility: hidden;
            }

            .vow-watcher {
                --vow-watcher-size: 56px;
                flex: none;
                display: grid;
                place-items: center;
                width: var(--vow-watcher-size);
                height: var(--vow-watcher-size);
                box-sizing: border-box;
                border: 3px solid #f8f8f8;
                border-radius: 6px;
                background: rgba(16, 24, 48, 0.95);
                overflow: hidden;
            }

            .vow-watcher-image {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .vow-watcher-unknown {
                /* Sized off the frame, as the box's own question-mark face is. */
                font-size: calc(var(--vow-watcher-size) * 0.55);
                line-height: 1;
                color: #f8f8f8;
                opacity: 0.85;
                user-select: none;
            }
        `,
    ],
})
export class StoryVowPageComponent {
    /** The Team Log's title, already translated. */
    readonly title = input.required<string>();
    /** The whole answer. */
    readonly text = input.required<string>();
    /** Letters written so far (`VowPen.shown`). */
    readonly shown = input.required<number>();
    /** The answer's own language when it is not the page's (`StoryChoiceOption.lang`). */
    readonly lang = input<string | null>(null);
    readonly leaving = input(false);
    readonly reduced = input(false);
    readonly slideMs = input(600);
    /** Someone watches (`StoryVow.watcher`): their face goes beside the page. */
    readonly watching = input(false);
    readonly watcherUrl = input<string | null>(null);
    /** The watcher has no face to show: the "?" face, as the box draws one. */
    readonly watcherMissing = input(false);

    private readonly letters = computed(() => vowLetters(this.text()));
    protected readonly written = computed(() => this.letters().slice(0, this.shown()).join(''));
    protected readonly unwritten = computed(() => this.letters().slice(this.shown()).join(''));
}
