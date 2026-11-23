import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { OnlineUnavailableComponent } from '../../online-unavailable/online-unavailable.component';

/**
 * How a dialog says it is ONLY a server feature: the Trade Post, the gift
 * mailbox, home visits, parties. `DialogService.open` reads it, and in a
 * build with no server (`ONLINE_FEATURES` false) opens
 * {@link OnlineUnavailableDialogComponent} in its place, titled with
 * `titleKey`, so the online dialog is never even built and asks nothing.
 *
 * A dialog that is partly local (the bulletin board, the Kecleon shop,
 * storage) is not marked: it shows `app-online-unavailable` in its online
 * part instead.
 */
export interface OnlineOnlyDialog {
    readonly onlineOnly: { readonly titleKey: string };
}

/** The mark on `component`, or null when it has none. */
export function onlineOnlyMark(component: unknown): OnlineOnlyDialog['onlineOnly'] | null {
    const mark = (component as Partial<OnlineOnlyDialog> | null | undefined)?.onlineOnly;
    return mark && typeof mark.titleKey === 'string' ? mark : null;
}

export interface OnlineUnavailableDialogData {
    /** The feature's own title (`story.market.title`), so the player sees what they opened. */
    titleKey: string;
}

/**
 * What an online-only dialog is in the community build: its title, the
 * "online features are not available in this build" notice, and Close.
 * Closes with no result, as the dialog it stands in for does on Escape.
 */
@Component({
    selector: 'app-online-unavailable-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, OnlineUnavailableComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <app-online-unavailable class="body" />
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('online_unavailable.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .body {
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class OnlineUnavailableDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly data = inject<OnlineUnavailableDialogData | null>(DIALOG_DATA, { optional: true });

    protected readonly title = this.t(this.data?.titleKey ?? 'online_unavailable.title');

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
