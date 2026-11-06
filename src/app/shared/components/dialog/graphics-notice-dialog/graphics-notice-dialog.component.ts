import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { graphicsNoticeKeys, type GraphicsAdvice } from '../../../lib/rendering/graphics-advice';

/** Which browser's steps, and whether the renderer looks CPU-drawn (`graphics-advice.ts`). */
export type GraphicsNoticeData = GraphicsAdvice;

/**
 * The one-time "turn on graphics acceleration" notice (owner playtest
 * 2026-10-21), shown the first time a browser reaches the main menu by
 * `GraphicsNoticeService`, with the steps for the player's own browser. One
 * button; ESC, B or a tap outside close it too, since it asks nothing of the
 * player.
 */
@Component({
    selector: 'app-graphics-notice-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t(keys.title)">
            <h2 class="title" pmdDialogHeader>{{ t(keys.title) }}</h2>
            <p class="body" [class.warn]="data.software">{{ t(keys.body) }}</p>
            <p class="body how">{{ t(keys.howTo) }}</p>
            <ul class="steps">
                @for (step of keys.steps; track step) {
                    <li>{{ t(step) }}</li>
                }
            </ul>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('title.graphics.dialog.ok') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 440px;
            }

            .body {
                margin: 0 0 10px;
                font-size: 13px;
                line-height: 1.2;
            }

            .warn {
                color: var(--pmd-warn);
            }

            .how {
                margin-bottom: 4px;
            }

            .steps {
                margin: 0 0 12px;
                padding-left: 18px;
                font-size: 12px;
                line-height: 1.2;
            }

            .steps li + li {
                margin-top: 6px;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class GraphicsNoticeDialogComponent {
    private readonly trans = inject(TranslationService);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<GraphicsNoticeData>(DIALOG_DATA);
    protected readonly keys = graphicsNoticeKeys(this.data);

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
