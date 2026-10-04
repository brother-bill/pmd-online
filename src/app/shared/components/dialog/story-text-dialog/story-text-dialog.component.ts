import type { ElementRef } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    afterRenderEffect,
    computed,
    inject,
    signal,
    untracked,
    viewChildren,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { PortraitVariant } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import type { RankBadgeView } from '../../../config/rank.config';

/** A speaking character, drawn as a PMD portrait beside the text box. */
export interface StorySpeaker {
    /** National dex number (portrait id, e.g. Bidoof = 399). */
    dexNo: number;
    /** Portrait trait/emotion (Normal, Angry, Happy, ...). Missing traits fall back. */
    emotion?: string;
    name?: string;
}

/** One selectable option of an inline choice (doc 14 §4). */
export interface StoryChoiceOption {
    /** Recorded option key ('take', 'refuse', 'name', …). */
    key: string;
    /** Already-resolved display label. */
    label: string;
}

/**
 * An inline dialog choice (doc 13 §8). Rendered after the prompt line
 * finishes typing; the pick lands in the dialog's close result as
 * `{ [id]: optionKey }`. Never branches the plot — later lines read it.
 */
export interface StoryChoice {
    id: string;
    options: StoryChoiceOption[];
}

/**
 * One dialogue box. Plain strings still work (no portrait). Inline
 * `[item]...[/item]` renders in the special-item color.
 */
export interface StoryLine {
    text: string;
    speaker?: StorySpeaker;
    /**
     * A rank badge drawn above the line — the rank-up ceremony (doc 04
     * §Badges), which is the one place this box shows a team's rank rather
     * than someone's face. Decorative: the line under it always names the
     * tier in words, so the badge would otherwise be announced twice.
     */
    badge?: RankBadgeView | null;
    /** Attach a choice: the line is the prompt, options render below it. */
    choice?: StoryChoice;
}

export interface StoryTextData {
    /** Dialogue boxes shown one at a time; advance with click/Space/Enter. */
    lines: (string | StoryLine)[];
    /**
     * Someone else owns this box's lifetime — `StorySayService`. The box
     * stops self-closing when it runs out of lines and waits for the next
     * batch instead, which is what keeps a cutscene's consecutive `say()`
     * calls inside ONE panel (see that service for why).
     */
    managed?: boolean;
}

/** Close result: every choice made, keyed by choice id (empty when none). */
export type StoryTextResult = Record<string, string>;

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
 *
 * ## Nothing here may blink
 *
 * A scripted scene is a sequence of small changes to ONE panel — the line
 * swaps, the emotion swaps, the speaker swaps — and every one of them used
 * to tear something down and build it back:
 *
 * - the portrait lived inside `@if (portraitUrl())`, so the framed 80px box
 *   vanished for as long as the next image took to resolve. Even a cache hit
 *   costs a microtask, i.e. a rendered frame, so *every* emotion swap
 *   flashed an empty corner where a face had been. The box is now painted
 *   whenever someone is speaking and only its CONTENT swaps, the swap takes
 *   the synchronous path when the bitmap is already decoded (it usually is —
 *   the previous line prefetched it), and an emotion change on the SAME
 *   speaker keeps the current face up until the new one is ready rather than
 *   blanking. A change of speaker does blank, because the alternative is
 *   putting the wrong face beside the line.
 * - a cutscene runs several `say()` batches with effects in between, and
 *   each batch was its own CDK dialog: close, one or more frames of nothing,
 *   reopen. `StorySayService` keeps a single box open across batches that
 *   follow each other immediately (`managed`), so consecutive lines never
 *   close and reopen the panel.
 *
 * ## Exactly as many tab stops as there are choices
 *
 * The frame used to carry `tabindex="0"`, which made the panel BORDER a tab
 * stop of its own — the reported "third tabbable element" next to a
 * two-option prompt, and a stop with no role and no name. The advance
 * affordance is a real `<button>` (the ▼) instead, so:
 *
 * - no choice on screen → one stop, the ▼, named and announced. It is also
 *   what the gamepad's A finds (`DialogService` clicks the single control in
 *   the pane) and what a screen reader can operate.
 * - a choice on screen → the ▼ is gone and the stops are the options,
 *   one each.
 *
 * The options are plain buttons in a named group, not the `role="listbox"` /
 * `role="option"` pair they used to claim. That claim was never true: a
 * listbox owns its arrow keys and parks `tabindex="-1"` on everything but
 * the active option, and this widget did neither — it relied (and still
 * relies) on `DialogService`'s roving walk, which is also what makes W/A/S/D
 * and the d-pad work here. Picking an option ADVANCES the story rather than
 * selecting a value, which is what a button is for anyway. The visible ▶
 * cursor follows real DOM focus, so the walk and the cursor cannot drift
 * apart the way they did while the cursor was a separate index.
 */
@Component({
    selector: 'app-story-text-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, RankBadgeComponent],
    template: `
        <!--
            Keyboard advance lives ONLY on the document HostListener below.
            Template keydown bindings here would double-fire with it (the
            box is focused), force-completing every line the moment it
            starts typing — keyboard users never saw the crawl.
        -->
        <app-pmd-dialog-frame
            class="story-box"
            [label]="t('story.box.label')"
            aria-live="polite"
            (click)="advance()">
            @if (speaker(); as who) {
                <!-- Painted for as long as someone is speaking, image or no
                     image: this box holding its place IS the fix for the
                     jarring swap. aria-hidden because the speaker is named
                     in the line's own text. -->
                <div class="portrait-frame" aria-hidden="true">
                    <div class="portrait">
                        @if (portraitUrl(); as url) {
                            <img class="portrait-image" [src]="url" [alt]="''" />
                        }
                    </div>
                    @if (who.name; as name) {
                        <span class="speaker-name">{{ name }}</span>
                    }
                </div>
            }
            @if (badge(); as rank) {
                <!-- The rank-up ceremony's badge. Sits above the line rather
                     than inside it: the text types out, and a glyph that
                     appears one character at a time is not a badge. -->
                <p class="line-badge">
                    <app-rank-badge [rank]="rank" [decorative]="true" />
                </p>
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
            @if (choiceVisible()) {
                <div class="choice-list" role="group" [attr.aria-label]="t('story.box.choices')">
                    @for (opt of currentChoice()!.options; track opt.key; let i = $index) {
                        <button
                            #optionEl
                            type="button"
                            class="choice-option"
                            [class.focused]="focusedOption() === i"
                            (focus)="focusedOption.set(i)"
                            (click)="pickAt(i); $event.stopPropagation()">
                            <span class="choice-cursor" aria-hidden="true">{{
                                focusedOption() === i ? '▶' : ''
                            }}</span>
                            {{ opt.label }}
                        </button>
                    }
                </div>
            } @else if (!idle()) {
                <button
                    type="button"
                    class="advance-hint"
                    [class.ready]="typingDone()"
                    [attr.aria-label]="t('story.box.advance')"
                    (click)="advance(); $event.stopPropagation()">
                    <span aria-hidden="true">▼</span>
                </button>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .story-box {
                /* FIXED width: the box must not grow/shrink per line length
                   (short lines jittered the frame). Always the full design
                   width, clamped to the visible viewport minus edge padding
                   (dvw × zoom-inv: zoom multiplies viewport units). */
                width: 640px;
                /* 32px breathing room per side — full-bleed boxes read as
                   touching the screen edges on phones */
                max-width: calc((100dvw - 64px) * var(--ui-dialog-zoom-inv, 0.3333));
                /* Slightly more see-through than the frame default: the
                   scene stays readable behind scripted dialogue */
                --pmd-dialog-frame-bg: rgba(16, 24, 48, 0.95);
                padding: 16px 20px 20px;
                --pmd-dialog-pad-x: 20px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                cursor: pointer;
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

            /* The RESERVED box. Its size, border and fill belong to the frame
               and never to the image, so a portrait that is still decoding
               (or a species with no portrait at all) leaves a painted panel
               rather than a hole — and nothing below it moves when the image
               finally lands. */
            .portrait {
                width: 80px;
                height: 80px;
                box-sizing: border-box;
                border: 3px solid #f8f8f8;
                border-radius: 6px;
                background: rgba(16, 24, 48, 0.95);
                overflow: hidden;
            }

            .portrait-image {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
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

            /* Twice the line's size: this is the ceremony, not a bullet. */
            .line-badge {
                margin: 0 0 0.2em;
                font-size: 2em;
                line-height: 1;
            }

            .item-text {
                color: var(--pmd-gold);
                text-shadow: 0 0 6px rgba(255, 200, 60, 0.55);
            }

            /* A real control, not decoration: it is the one tab stop while no
               choice is showing, so pad A, a screen reader and Tab all reach
               the same "read on" affordance. Padding is deliberately NOT
               declared — the pane's --pmd-ring-clearance floor applies, which
               is what keeps the focus ring off the glyph. */
            .advance-hint {
                position: absolute;
                /* 6px in from where the bare glyph used to sit: the pane's
                   --pmd-ring-clearance floor gives this control 6px of
                   padding (that is what the focus ring is drawn in), so the
                   offsets come off to land the ▼ where it always was. */
                right: 6px;
                bottom: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                background: none;
                border: none;
                color: inherit;
                font-family: inherit;
                font-size: inherit;
                line-height: 1;
                cursor: pointer;
                /* Dimmed while the line is still typing: the glyph then means
                   "skip the crawl" rather than "more to come". Not dimmer
                   than this — it is a real control now, and 1.4.11 measures
                   what a control is identified by. */
                opacity: 0.7;
            }

            .advance-hint.ready {
                opacity: 1;
                animation: bob 0.8s ease-in-out infinite;
            }

            .choice-list {
                display: flex;
                flex-direction: column;
                gap: 2px;
                margin-top: 10px;
                border-top: 2px solid rgba(248, 248, 248, 0.35);
                padding-top: 8px;
            }

            .choice-option {
                display: flex;
                align-items: center;
                gap: 6px;
                background: none;
                border: none;
                color: #d8d8d8;
                font-family: inherit;
                font-size: inherit;
                text-align: left;
                padding: 6px;
                cursor: pointer;
                border-radius: 4px;
            }

            .choice-option.focused {
                color: var(--pmd-gold);
            }

            /* No focus ring here: the one dialog selection indicator lives in
               styles.scss (.pmd-dialog-pane :focus). This copy drew at
               outline-offset: 1px, i.e. outside the border box, where the
               frame's scroll container clipped it away. */

            .choice-cursor {
                width: 1em;
                color: var(--pmd-gold);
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
    private readonly dialogRef = inject<DialogRef<StoryTextResult>>(DialogRef);
    private readonly data = inject<StoryTextData>(DIALOG_DATA);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly trans = inject(TranslationService);
    private readonly documentRef = inject(DOCUMENT);

    /** The batch on screen. Replaced wholesale by `play()` (see `managed`). */
    private readonly lines = signal<(string | StoryLine)[]>(this.data.lines);
    private readonly index = signal(0);
    protected readonly portraitUrl = signal<string | null>(null);
    /** dexNo whose face is currently painted — "did the speaker change?". */
    private shownDexNo: number | null = null;

    /** Choices made so far — becomes the dialog's close result. */
    private picks: StoryTextResult = {};
    protected readonly focusedOption = signal(0);

    /**
     * Managed box that has read out its batch and is waiting for the next
     * one (or for `StorySayService` to close it). The panel stays exactly as
     * it is — the alternative, closing it, is the blink this exists to
     * remove — it just stops offering "read on".
     *
     * Public because it is also the owner's "may I hand you the next batch?"
     * test: a box still being read must not have its lines replaced under
     * the player (see `StorySayService.say`).
     */
    readonly idle = signal(false);

    /** Resolver for the batch currently being read. */
    private settleBatch: ((picks: StoryTextResult) => void) | null = null;
    private batchPromise = this.newBatch();

    /** Characters revealed so far by the typewriter (per line). */
    private readonly typed = signal(0);
    private typeTimer?: ReturnType<typeof setInterval>;
    private static readonly CHAR_MS = 25;

    private readonly optionEls = viewChildren<ElementRef<HTMLButtonElement>>('optionEl');

    private readonly currentLine = computed<StoryLine>(() => {
        const raw = this.lines()[this.index()] ?? '';
        return typeof raw === 'string' ? { text: raw } : raw;
    });

    protected readonly speaker = computed(() => this.currentLine().speaker ?? null);

    /** This line's rank badge, when it is a rank-up line (doc 04 §Badges). */
    protected readonly badge = computed(() => this.currentLine().badge ?? null);

    protected readonly currentChoice = computed(() => this.currentLine().choice ?? null);

    /** Options render only once the prompt line finishes typing (doc 14 §4). */
    protected readonly choiceVisible = computed(
        () => this.currentChoice() !== null && this.typingDone(),
    );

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
        inject(DestroyRef).onDestroy(() => {
            this.stopTyping();
            // Never strand a caller awaiting a batch: a scene handoff closes
            // every dialog (DialogService.closeAll) and this box goes with it.
            this.settleBatch?.(this.picks);
            this.settleBatch = null;
        });
        // A choice that appears must also be FOCUSED, or the first pad press
        // is spent walking into a list the player is already looking at — and
        // a screen reader is told nothing at all. Re-runs on cursor moves,
        // where focusing the already-focused option is a no-op.
        afterRenderEffect(() => {
            if (!this.choiceVisible()) return;
            const index = this.focusedOption();
            untracked(() => {
                const el = this.optionEls()[index]?.nativeElement;
                if (el && this.documentRef.activeElement !== el) el.focus();
            });
        });
        this.showLine();
    }

    /**
     * Read out another batch of lines in this same open box. Resolves with
     * the choices made during THAT batch (a fresh record — batches are
     * separate answers to separate prompts).
     */
    play(lines: (string | StoryLine)[]): Promise<StoryTextResult> {
        this.settleBatch?.(this.picks);
        this.picks = {};
        this.batchPromise = this.newBatch();
        this.idle.set(false);
        this.lines.set(lines);
        this.index.set(0);
        this.focusedOption.set(0);
        this.showLine();
        return this.batchPromise;
    }

    /** The batch currently being read (the one `DIALOG_DATA` started). */
    batch(): Promise<StoryTextResult> {
        return this.batchPromise;
    }

    @HostListener('document:keydown.enter', ['$event'])
    @HostListener('document:keydown.space', ['$event'])
    onKey(event: Event): void {
        // Space must not scroll the page behind the dialog
        event.preventDefault();
        if (this.choiceVisible()) {
            this.pickAt(this.focusedOption());
            return;
        }
        this.advance();
    }

    protected advance(): void {
        if (this.idle()) return;
        // First interaction skips the typewriter; the next one advances
        if (this.typed() < this.totalChars()) {
            this.stopTyping();
            this.typed.set(this.totalChars());
            return;
        }
        // An open choice owns advancement — the box click must not skip it
        if (this.choiceVisible()) return;
        this.advanceLine();
    }

    /** Record the pick, then move on — one pick per prompt line. */
    protected pickAt(optionIndex: number): void {
        const choice = this.currentChoice();
        if (!choice || !this.typingDone()) return;
        const option = choice.options[optionIndex];
        if (!option || this.picks[choice.id] !== undefined) return;
        this.picks[choice.id] = option.key;
        this.soundFx.play('textSpeak', { volume: UI_SFX_VOLUME.textConfirm });
        this.advanceLine();
    }

    private advanceLine(): void {
        const next = this.index() + 1;
        if (next >= this.lines().length) {
            const picks = { ...this.picks };
            this.settleBatch?.(picks);
            this.settleBatch = null;
            // An unmanaged box IS its own batch: closing is how it answers.
            if (this.data.managed) this.idle.set(true);
            else this.dialogRef.close(picks);
            return;
        }
        this.index.set(next);
        this.focusedOption.set(0);
        this.showLine();
    }

    /** Start the next line: portrait first (synchronously where it can be). */
    private showLine(): void {
        this.applyPortrait();
        this.startTyping();
    }

    private newBatch(): Promise<StoryTextResult> {
        return new Promise<StoryTextResult>(resolve => {
            this.settleBatch = resolve;
        });
    }

    /**
     * PMD text crawl with the speak blip, mirroring the dungeon message log.
     * Reveal count comes from ELAPSED TIME, not one-char-per-tick: on a
     * busy main thread (heavy scene, slow CI runner) setInterval callbacks
     * coalesce to one per frame, and a per-tick crawl slows to the frame
     * rate — a late tick must reveal every character it owes.
     */
    private startTyping(): void {
        this.stopTyping();
        this.typed.set(0);
        const flat = this.fullParts()
            .map(p => p.text)
            .join('');
        const startedAt = performance.now();
        this.typeTimer = setInterval(() => {
            const owed = Math.min(
                flat.length,
                Math.floor((performance.now() - startedAt) / StoryTextDialogComponent.CHAR_MS),
            );
            const at = this.typed();
            if (owed <= at) return;
            this.typed.set(owed);
            // Unlike the message log, '.' still blips — dramatic ellipsis
            // lines ("......") must stay audible. One blip per tick even
            // when a late tick reveals several characters.
            const char = flat[owed - 1];
            if (char !== ' ' && char !== ',' && char !== '!' && char !== '?') {
                this.soundFx.play('textSpeak', { volume: UI_SFX_VOLUME.textSpeak });
            }
            if (owed >= flat.length) this.stopTyping();
        }, StoryTextDialogComponent.CHAR_MS);
    }

    private stopTyping(): void {
        if (this.typeTimer) {
            clearInterval(this.typeTimer);
            this.typeTimer = undefined;
        }
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Put the current line's face in the reserved box.
     *
     * Order matters and is the whole point: the synchronous path runs first
     * so a portrait that is already resolved and decoded is on screen in the
     * SAME tick the line changed. Only a genuine miss goes async, and only a
     * change of SPEAKER blanks the box while it does — an emotion swap on the
     * same speaker keeps the face it has, because a face held a beat too long
     * is invisible and a hole is not.
     */
    private applyPortrait(): void {
        const speaker = this.speaker();
        if (!speaker) {
            this.portraitUrl.set(null);
            this.shownDexNo = null;
            return;
        }
        if (!this.applyPortraitSync(speaker)) {
            if (speaker.dexNo !== this.shownDexNo) this.portraitUrl.set(null);
            void this.loadPortrait();
        }
        this.shownDexNo = speaker.dexNo;
        // Prefetch the NEXT line's portrait while this one is on screen, so
        // the swap after it can take the synchronous path above. Fired from
        // here rather than from the async load, or a line that resolved
        // instantly would prefetch nothing and break the chain it depends on.
        void this.prefetchPortraitAt(this.index() + 1);
    }

    /** True when the face could be shown without waiting on anything. */
    private applyPortraitSync(speaker: StorySpeaker): boolean {
        const id = String(speaker.dexNo).padStart(4, '0');
        try {
            const memo = this.portraits.peekTraitsForVariant(id);
            if (!memo?.variant) return false;
            const trait = this.resolveTrait(speaker.emotion, memo.variant.traits);
            if (!this.portraits.isImageCached(id, memo.variant, trait)) return false;
            this.portraitUrl.set(this.portraits.buildImageUrl(id, memo.variant, trait));
            return true;
        } catch {
            // A loader that cannot answer synchronously is not an error here;
            // the async path below is the answer.
            return false;
        }
    }

    private async loadPortrait(): Promise<void> {
        const speaker = this.speaker();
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
    }

    private async prefetchPortraitAt(index: number): Promise<void> {
        const raw = this.lines()[index];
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

    private resolveTrait(requested: string | undefined, traits: PortraitVariant['traits']): string {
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
