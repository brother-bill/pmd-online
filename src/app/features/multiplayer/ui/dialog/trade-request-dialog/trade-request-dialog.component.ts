import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** What the asked player chose. ESC, B or a scene handoff closes with neither, which reads as a decline. */
export type TradeRequestAnswer = 'look' | 'decline';

export interface TradeRequestDialogData {
    /** The asker's team name, as their party row shows it. */
    readonly name: string;
}

/**
 * A party member asks to trade (doc 54 §6.2). A dialog rather than a toast,
 * so keyboard, pad and touch all reach it: two native buttons in the dialog
 * frame, which `DialogService` drives from a pad. It opens unasked, mid-play,
 * so `TradePromptService` opens it as an `alertdialog` prompt
 * (`ConfirmGrace`), and focus starts on No thanks, exactly as the party
 * invite's does: a press that reaches it unread opens nothing.
 *
 * The body restates the request before the buttons: who wants to trade,
 * what Look does (it only opens the table, and nothing moves until both
 * players press Ready), and the clock. Unanswered, it closes itself as a
 * decline after `askTimeoutMs`, the same clock the asker's side gives up
 * on, and the body says so up front.
 */
@Component({
    selector: 'app-trade-request-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.trade.request.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.trade.request.title') }}</h2>
            <!-- Who, what happens next, and how long this waits: the
                 three things a player needs before answering a prompt that
                 opened unasked. -->
            <p class="body who">{{ t('story.trade.request.body', { name: data.name }) }}</p>
            <p class="body next">{{ t('story.trade.request.next', { name: data.name }) }}</p>
            <p class="body hint">{{ t('story.trade.request.timeout', { seconds: timeoutSeconds }) }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" class="look" (click)="answer('look')">
                    {{ t('story.trade.request.look') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="decline" cdkFocusInitial (click)="answer('decline')">
                    {{ t('story.trade.request.decline') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 380px;
            }

            .body {
                margin: 0 0 10px;
                font-size: 13px;
                line-height: 1.5;
            }

            .hint {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class TradeRequestDialogComponent {
    private readonly trans = inject(TranslationService);
    protected readonly dialogRef = inject<DialogRef<TradeRequestAnswer>>(DialogRef);
    protected readonly data = inject<TradeRequestDialogData>(DIALOG_DATA);
    protected readonly timeoutSeconds = Math.round(BALANCE.trade.askTimeoutMs / 1000);

    constructor() {
        const timer = setTimeout(() => this.answer('decline'), BALANCE.trade.askTimeoutMs);
        inject(DestroyRef).onDestroy(() => clearTimeout(timer));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected answer(answer: TradeRequestAnswer): void {
        this.dialogRef.close(answer);
    }
}
