import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** What the card says: all keys, resolved here. */
export interface ActCompleteData {
    /** "Act 2: The Toll". */
    titleKey: string;
    /** The act's three biggest moments, in small type (doc 68 §3.6). */
    momentKeys: readonly string[];
    /** What is next: the next act's pointer, or "a future update". */
    nextKey: string;
}

/** Act 2's card (doc 68 §3.6), opened by the square after A2-5d. */
export const ACT2_COMPLETE_CARD: ActCompleteData = {
    titleKey: 'story.campaign.act2.card.title',
    momentKeys: ['story.campaign.act2.card.moment.1', 'story.campaign.act2.card.moment.2', 'story.campaign.act2.card.moment.3'],
    // Act 3 is released (doc 70, 2026-11-03): its first scene waits in the square.
    nextKey: 'story.campaign.act2.card.next',
};

/**
 * Act 3's card (doc 70 A3-7e), opened by the square after the map, over
 * Tyranitar walking home. Its last line points at Act 4 (`act4NextKey`)
 * only once an Act 4 campaign is released; until then, a future update.
 */
export const ACT3_COMPLETE_CARD: ActCompleteData = {
    titleKey: 'story.campaign.act3.card.title',
    momentKeys: ['story.campaign.act3.card.moment.1', 'story.campaign.act3.card.moment.2', 'story.campaign.act3.card.moment.3'],
    nextKey: 'story.campaign.card.next.later',
};

/** "Act 4 is waiting. Talk to Tyranitar in the square." (doc 70 A3-7e), for when Act 4 ships. */
export const ACT3_CARD_NEXT_ACT4_KEY = 'story.campaign.act3.card.next';

/** Act 3's card, pointing at Act 4 when (and only when) Act 4 is released. */
export function act3CompleteCard(act4Released: boolean): ActCompleteData {
    return act4Released ? { ...ACT3_COMPLETE_CARD, nextKey: ACT3_CARD_NEXT_ACT4_KEY } : ACT3_COMPLETE_CARD;
}

/**
 * The act-complete card (doc 68 §3.6): "ACT 2: THE TOLL", then "Complete",
 * the act's three biggest moments in small type, and one line that says
 * whether there is more story to unlock. A plain dialog over the held
 * frame: the title is the dialog's name, the moments a list, and the one
 * button takes focus, so a screen reader hears the whole card and a pad
 * press closes it.
 */
@Component({
    selector: 'app-act-complete-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t(data.titleKey)">
            <h2 class="title" pmdDialogHeader>{{ t(data.titleKey) }}</h2>
            <div class="card">
                <p class="complete">
                    <span aria-hidden="true">🔆</span>
                    {{ t('story.campaign.card.complete') }}
                </p>
                <ul class="moments" [attr.aria-label]="t('story.campaign.card.moments')">
                    @for (key of data.momentKeys; track key) {
                        <li>{{ t(key) }}</li>
                    }
                </ul>
                <p class="next">{{ t(data.nextKey) }}</p>
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('story.campaign.card.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }

            .card {
                text-align: center;
            }

            /* In the header row beside the X, centred like the card below. */
            .title {
                margin: 0;
                text-align: center;
                font-size: calc(20px * var(--ui-font-scale, 1));
                letter-spacing: 0.06em;
                text-transform: uppercase;
            }

            .complete {
                margin: 0 0 12px;
                font-size: calc(15px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            .moments {
                list-style: none;
                margin: 0 0 14px;
                padding: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.6;
                opacity: 0.9;
            }

            .next {
                margin: 0 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .actions {
                display: flex;
                justify-content: center;
            }
        `,
    ],
})
export class ActCompleteDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<ActCompleteData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    /** Key → prose; a missing key renders AS the key (authors see gaps). */
    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
