import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { cafeCountdownSpoken, cafeSecondsLeft } from '../../../lib/kitchen/zosma-cafe-view';

/**
 * - `offer`: the café is offered to this player (doc 75 §2.2), until
 *   `until`: Accept or Decline.
 * - `idle`: the head chef has been idle, and the café passes on at `until`
 *   unless they say they are still cooking.
 */
export type ZosmaCafePromptKind = 'offer' | 'idle';

export interface ZosmaCafePromptData {
    kind: ZosmaCafePromptKind;
    /** The deadline, on the relay's clock (epoch ms). */
    until: number;
    /** The relay's clock as this client best knows it (`ServerClock`). */
    now: () => number;
}

/** `accept` takes the offer (or says "still cooking"); `decline` lets it go. Escape and the X are neither. */
export type ZosmaCafePromptAnswer = 'accept' | 'decline';

/** Every 250 ms: often enough that the seconds shown never lag a whole second behind. */
const TICK_MS = 250;
/** How long the live region waits after opening before its first line. */
const SPEAK_DELAY_MS = 150;

/**
 * The Zosma café's two timed questions, opened unasked by
 * `ZosmaCafePromptsService` (as a prompt, so the press that was under the
 * player's thumb cannot answer it) and closed by it when the relay's
 * deadline goes.
 *
 * Never a time-only cue (WCAG 2.2.1, 1.3.3): the seconds left are printed
 * in words and spoken in a live region when the prompt opens and again at
 * 10 and 5 seconds (`cafeCountdownSpoken`), never every second. The offer
 * is ASSERTIVE (it is the player's turn now, and it lapses); the idle
 * question is polite. Both are `alertdialog`s, so a screen reader reads the
 * title and body as the prompt opens.
 *
 * Focus starts on the answer that keeps things as the player chose them:
 * Accept on an offer (they volunteered), "Still cooking" on the idle
 * question.
 */
@Component({
    selector: 'app-zosma-cafe-prompt-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <p class="body" [id]="'zosma-cafe-' + data.kind + '-body'">{{ body() }}</p>
            <p class="time" [id]="'zosma-cafe-' + data.kind + '-time'">{{ timeLine() }}</p>
            <p class="sr-only" [attr.aria-live]="data.kind === 'offer' ? 'assertive' : 'polite'" aria-atomic="true">
                {{ spoken() }}
            </p>
            <div class="actions" pmdDialogFooter>
                @if (data.kind === 'offer') {
                    <button type="button" libGameBtn class="accept" cdkFocusInitial (click)="answer('accept')">
                        {{ t('story.zosma.cafe.offer.accept') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="decline" (click)="answer('decline')">
                        {{ t('story.zosma.cafe.offer.decline') }}
                    </button>
                } @else {
                    <button type="button" libGameBtn class="accept" cdkFocusInitial (click)="answer('accept')">
                        {{ t('story.zosma.cafe.idle.stay') }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): type in rem (the player's own font size) over the phone's text floor, explicit line-heights. */
            app-pmd-dialog-frame {
                width: 380px;
            }
            .body,
            .time {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.5;
            }
            .time {
                color: var(--pmd-warn);
            }
            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class ZosmaCafePromptDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogRef = inject<DialogRef<ZosmaCafePromptAnswer>>(DialogRef);
    protected readonly data = inject<ZosmaCafePromptData>(DIALOG_DATA);

    private readonly now = signal(this.data.now());
    protected readonly seconds = computed(() => cafeSecondsLeft(this.data.until, this.now()) ?? 0);
    protected readonly title = computed(() =>
        this.t(this.data.kind === 'offer' ? 'story.zosma.cafe.offer.title' : 'story.zosma.cafe.idle.title'),
    );
    protected readonly body = computed(() =>
        this.t(this.data.kind === 'offer' ? 'story.zosma.cafe.offer.body' : 'story.zosma.cafe.idle.body'),
    );
    protected readonly timeLine = computed(() =>
        this.t(this.data.kind === 'offer' ? 'story.zosma.cafe.offer.time' : 'story.zosma.cafe.idle.time', {
            s: this.seconds(),
        }),
    );
    /** What the live region says: set only at a spoken mark, so it changes (and is read) only then. */
    protected readonly spoken = signal('');

    constructor() {
        const timer = setInterval(() => this.now.set(this.data.now()), TICK_MS);
        // The first line waits a beat: a live region filled in the same
        // render that creates it is not announced by every screen reader.
        let opening: ReturnType<typeof setTimeout> | undefined;
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            clearTimeout(opening);
        });
        let last: number | null = null;
        effect(() => {
            const s = this.seconds();
            untracked(() => {
                if (last === null) opening = setTimeout(() => this.spoken.set(this.timeLine()), SPEAK_DELAY_MS);
                else if (cafeCountdownSpoken(last, s)) this.spoken.set(this.timeLine());
                last = s;
            });
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected answer(answer: ZosmaCafePromptAnswer): void {
        this.dialogRef.close(answer);
    }
}
