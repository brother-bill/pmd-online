import type { TutorialSkipAction } from './tutorial-skip-controls.service';
import { Injectable, inject } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import type {
    StoryLine,
    StorySceneSkip,
    StorySpeaker,
    StoryTextData,
    StoryTextResult,
} from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryTextDialogComponent } from '../ui/dialog/story-text-dialog/story-text-dialog.component';

/** The config knobs a story box is opened with (the rest is this service's). */
export interface StorySayConfig {
    /** Cutscene dialogue is not dismissable; incidental flavour is. */
    disableClose?: boolean;
    backdropClass?: string;
    /** Offered once per channel (a scene), so pass it to `createSession`. */
    tutorialSkip?: TutorialSkipAction;
    /**
     * A Skip shown on every line of the box (a batch of reward scenes). Pass
     * the same object for every batch of one scene, or the box reopens.
     */
    sceneSkip?: StorySceneSkip;
}

/**
 * The one open story box.
 *
 * A cutscene is written as several `say()` batches with staging in between
 * — music swaps, a flash, a sprite walking on — and each batch used to be
 * its own CDK dialog. Close, reopen: `@angular/cdk/dialog` tears the
 * overlay out synchronously and the next one is only built on the following
 * task, so between two consecutive sentences the panel, the border and the
 * speaker's portrait were all *gone* for at least one painted frame. That is
 * the reported "the dialog box / sprite box all disappear for a frame and
 * then reappear". Fading the reopen (`.pmd-dialog-continuation`) softened
 * the reappearance and could do nothing about the hole.
 *
 * So consecutive batches share one box. The trick is that "consecutive" is
 * knowable without the caller declaring it: when a batch ends, the close is
 * *scheduled* rather than performed (`setTimeout(0)` — a macrotask, so it
 * lands after every microtask the awaiting caller is made of). A cutscene
 * that goes straight into its next line calls `say()` from that microtask
 * chain and cancels the close, and the box simply swaps its content. A
 * cutscene that awaits a flash, a walk or a camera pan does not, so the box
 * closes and the staging happens on a clear screen — which is the behaviour
 * those beats were written for.
 *
 * The box therefore has to stop closing itself, which is what
 * `StoryTextData.managed` says. Anything that opens `StoryTextDialogComponent`
 * directly keeps the old self-closing contract.
 *
 * ## …except where the pause IS the delivery
 *
 * "Yields to a task" is a good proxy for "staging happens next" and a bad
 * one for the short `director.wait()` a script puts BETWEEN two lines of one
 * conversation — the beat before AKHTOOP. lands in the awakening scene, the
 * held moment before a reply. Nothing is staged in those; the panel and the
 * speaker's face are supposed to sit there while the Partner glares. The
 * proxy closed the box anyway, and the reopen a few hundred ms later is the
 * reported portrait flicker.
 *
 * A proxy cannot tell those apart — only the script can, so the script says
 * so: `hold()` wraps a passage, and for its duration the close is not
 * scheduled at all. Release re-arms it, so a held passage that ends still
 * hands the next staging beat a clear screen.
 */
export interface StorySaySession {
    say(lines: (string | StoryLine)[], config?: StorySayConfig): Promise<StoryTextResult>;
    hold<T>(work: () => Promise<T>): Promise<T>;
    currentSpeaker(): StorySpeaker | null;
    close(): void;
    retire(): void;
}

class StorySayChannel implements StorySaySession {
    constructor(protected readonly dialogService: DialogService, private readonly action?: TutorialSkipAction) {}
    private retired = false;
    /**
     * A session is one scene: only its first box offers the tutorial skip, on
     * its first line, and every later box (reused or reopened) does not.
     */
    private skipOffered = false;
    private readonly oneShots = new Set<DialogRef<StoryTextResult, StoryTextDialogComponent>>();

    private ref: DialogRef<StoryTextResult, StoryTextDialogComponent> | null = null;
    private box: StoryTextDialogComponent | null = null;
    /** The config the live box was opened with — a mismatch reopens. */
    private openedWith: StorySayConfig = {};
    private closeHandle: ReturnType<typeof setTimeout> | null = null;
    /** Nesting depth of `hold()` — non-zero means "do not schedule a close". */
    private holds = 0;

    /**
     * Show a batch of dialogue lines; resolves with the choices made in it
     * (`{ [choiceId]: optionKey }`, empty when the batch had no choice).
     */
    async say(
        lines: (string | StoryLine)[],
        config: StorySayConfig = {},
    ): Promise<StoryTextResult> {
        if (this.retired) throw new Error('Story owner retired');
        config = { ...config, tutorialSkip: config.tutorialSkip ?? this.action };
        this.cancelScheduledClose();
        if (this.box && !this.box.idle()) {
            // A second batch arriving while the first is still being READ is
            // not a continuation — it is two callers talking at once (a
            // fire-and-forget `say()` overlapping an awaited one). Replacing
            // the lines would delete a sentence out from under the player, so
            // this keeps the old shape: a self-closing box stacked on top.
            return this.sayOneShot(lines, config);
        }
        const live = this.reusable(config) ? this.box : null;
        const box = live ?? this.reopen(config, lines);
        const owner = this.ref;
        // A new visit can replace this box while an old batch is settling.
        const picks = box ? await (live ? live.play(lines) : box.batch()) : {};
        if (this.ref === owner) this.scheduleClose();
        return picks;
    }

    /**
     * Run `work` with the story box held open — no close is scheduled while
     * it runs, however many tasks it yields to.
     *
     * This is how a script declares "the gap between these two lines is a
     * PAUSE, not staging": wrap the whole exchange (the wait, the emote, the
     * lines) and the panel and the portrait stay exactly where they are
     * across it, so an emotion swap on the same speaker is a swapped `src`
     * on a live `<img>` rather than a rebuilt dialog. Everything NOT wrapped
     * keeps the default, which is to close and let the staging own a clear
     * screen.
     *
     * Holds nest, and release is in a `finally` — a beat that throws (or a
     * `bounded()` deadline that fires) must not leave the box pinned open
     * for the rest of the scene.
     */
    async hold<T>(work: () => Promise<T>): Promise<T> {
        if (this.retired) throw new Error('Story owner retired');
        this.holds++;
        this.cancelScheduledClose();
        try {
            return await work();
        } finally {
            this.holds--;
            // Re-arm what the hold suppressed: the beat after a held passage
            // is staging again unless it, too, asks to be held.
            if (this.holds === 0) this.scheduleClose();
        }
    }

    /** One unmanaged box that closes itself — the pre-reuse behaviour. */
    private async sayOneShot(
        lines: (string | StoryLine)[],
        config: StorySayConfig,
    ): Promise<StoryTextResult> {
        const ref = this.dialogService.open<
            StoryTextDialogComponent,
            StoryTextData,
            StoryTextResult
        >(StoryTextDialogComponent, {
            data: { ...{ lines, sceneSkip: config.sceneSkip, ...this.skipOffer(config) } },
            disableClose: config.disableClose,
            backdropClass: config.backdropClass,
        });
        this.oneShots.add(ref);
        try { return (await firstValueFrom(ref.closed)) ?? {}; }
        finally { this.oneShots.delete(ref); }
    }

    /**
     * The speaker of the line the managed box is showing; null when no box is
     * open or the line has no speaker (a narrator). Read per frame by the
     * boss scene's camera, so it is a signal read, never a DOM query.
     */
    currentSpeaker(): StorySpeaker | null {
        return this.box?.speaker() ?? null;
    }

    /** Close the box now, if one is open (scene handoffs, cutscene ends). */
    close(): void {
        this.cancelScheduledClose();
        const ref = this.ref;
        this.forget();
        ref?.close(undefined);
    }

    /** Retire this channel only, including stacked one-shot boxes. */
    retire(): void {
        this.retired = true;
        this.close();
        for (const ref of this.oneShots) ref.close(undefined);
        this.oneShots.clear();
    }

    private reusable(config: StorySayConfig): boolean {
        return (
            this.box !== null &&
            this.openedWith.disableClose === config.disableClose &&
            this.openedWith.backdropClass === config.backdropClass &&
            this.openedWith.tutorialSkip === config.tutorialSkip &&
            this.openedWith.sceneSkip === config.sceneSkip
        );
    }

    /** Close whatever is open under a different config, then open a box. */
    private reopen(
        config: StorySayConfig,
        lines: (string | StoryLine)[],
    ): StoryTextDialogComponent | null {
        this.close();
        const ref = this.dialogService.open<
            StoryTextDialogComponent,
            StoryTextData,
            StoryTextResult
        >(StoryTextDialogComponent, {
            data: { ...{ lines, managed: true, sceneSkip: config.sceneSkip, ...this.skipOffer(config) } },
            disableClose: config.disableClose,
            backdropClass: config.backdropClass,
        });
        const box = ref.componentInstance;
        if (!box) return null;
        this.ref = ref;
        this.box = box;
        this.openedWith = config;
        ref.closed.subscribe(() => {
            if (this.box === box) this.forget();
        });
        return box;
    }

    /** The box's skip data; the first box handed the action spends the offer. */
    private skipOffer(config: StorySayConfig): Pick<StoryTextData, 'tutorialSkip' | 'tutorialSkipOffered'> {
        const offered = this.skipOffered;
        if (config.tutorialSkip) this.skipOffered = true;
        return { tutorialSkip: config.tutorialSkip, tutorialSkipOffered: offered };
    }

    private scheduleClose(): void {
        this.cancelScheduledClose();
        if (this.retired || this.holds > 0) return;
        const ref = this.ref;
        if (!ref) return;
        // A batch resolving is not proof that the box this service owns is
        // done: a stacked one-shot (`sayOneShot`) resolves while the managed
        // box underneath is still mid-sentence, and so does a held passage
        // released from outside the reading. Closing there would delete a
        // line out from under the player.
        if (this.box && !this.box.idle()) return;
        this.closeHandle = setTimeout(() => {
            this.closeHandle = null;
            if (this.ref !== ref) return;
            this.forget();
            ref.close(undefined);
        }, 0);
    }

    private cancelScheduledClose(): void {
        if (this.closeHandle === null) return;
        clearTimeout(this.closeHandle);
        this.closeHandle = null;
    }

    private forget(): void {
        this.ref = null;
        this.box = null;
        this.openedWith = {};
    }
}

/** Default callers keep their shared channel; participating tutorials receive
 * a separate ref/hold lifetime so retirement never closes another story. */
@Injectable({ providedIn: 'root' })
export class StorySayService extends StorySayChannel {
    constructor() { super(inject(DialogService)); }
    createSession(action?: TutorialSkipAction): StorySaySession {
        return new StorySayChannel(this.dialogService, action);
    }
}
