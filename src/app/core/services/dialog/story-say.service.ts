import { Injectable, inject } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { DialogService } from './dialog.service';
import type {
    StoryLine,
    StoryTextData,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';

/** The config knobs a story box is opened with (the rest is this service's). */
export interface StorySayConfig {
    /** Cutscene dialogue is not dismissable; incidental flavour is. */
    disableClose?: boolean;
    backdropClass?: string;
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
 */
@Injectable({ providedIn: 'root' })
export class StorySayService {
    private readonly dialogService = inject(DialogService);

    private ref: DialogRef<unknown> | null = null;
    private box: StoryTextDialogComponent | null = null;
    /** The config the live box was opened with — a mismatch reopens. */
    private openedWith: StorySayConfig = {};
    private closeHandle: ReturnType<typeof setTimeout> | null = null;

    /**
     * Show a batch of dialogue lines; resolves with the choices made in it
     * (`{ [choiceId]: optionKey }`, empty when the batch had no choice).
     */
    async say(
        lines: (string | StoryLine)[],
        config: StorySayConfig = {},
    ): Promise<StoryTextResult> {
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
        let picks: StoryTextResult;
        if (live) {
            picks = await live.play(lines);
        } else {
            const box = this.reopen(config, lines);
            // The fresh box already holds this batch (it came in through
            // DIALOG_DATA), so it is waited on rather than told again.
            picks = box ? await box.batch() : {};
        }
        this.scheduleClose();
        return picks;
    }

    /** One unmanaged box that closes itself — the pre-reuse behaviour. */
    private async sayOneShot(
        lines: (string | StoryLine)[],
        config: StorySayConfig,
    ): Promise<StoryTextResult> {
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: { lines },
                disableClose: config.disableClose,
                backdropClass: config.backdropClass,
            },
        );
        const picks = (await firstValueFrom(ref.closed)) as unknown as
            | StoryTextResult
            | undefined;
        return picks ?? {};
    }

    /** Close the box now, if one is open (scene handoffs, cutscene ends). */
    close(): void {
        this.cancelScheduledClose();
        const ref = this.ref;
        this.forget();
        ref?.close(undefined);
    }

    private reusable(config: StorySayConfig): boolean {
        return (
            this.box !== null &&
            this.openedWith.disableClose === config.disableClose &&
            this.openedWith.backdropClass === config.backdropClass
        );
    }

    /** Close whatever is open under a different config, then open a box. */
    private reopen(
        config: StorySayConfig,
        lines: (string | StoryLine)[],
    ): StoryTextDialogComponent | null {
        this.close();
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: { lines, managed: true },
                disableClose: config.disableClose,
                backdropClass: config.backdropClass,
            },
        ) as unknown as DialogRef<unknown>;
        const box = (ref.componentInstance ?? null) as StoryTextDialogComponent | null;
        if (!box) return null;
        this.ref = ref;
        this.box = box;
        this.openedWith = config;
        ref.closed.subscribe(() => {
            if (this.box === box) this.forget();
        });
        return box;
    }

    private scheduleClose(): void {
        this.cancelScheduledClose();
        const ref = this.ref;
        if (!ref) return;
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
