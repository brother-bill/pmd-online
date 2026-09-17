import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { CasinoTableComponent } from './casino-table.component';
import { CoinFlipDialogComponent } from '../coin-flip-dialog/coin-flip-dialog.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';

@Component({
    selector: 'app-casino-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, CasinoTableComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('title')">
            <h2 class="title">{{ t('title') }}</h2>
            <p>{{ t('intro') }}</p>
            <button type="button" class="pmd-button" (click)="openCoin()">{{ t('meowth') }}</button>
            <app-casino-table />
            <button type="button" class="pmd-button" pmdDialogFooter (click)="dialogRef.close()">
                {{ t('leave') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }
            .title {
                font-size: calc(18px * var(--ui-font-scale, 1));
                margin: 0 0 8px;
            }
            p {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
                margin: 0 0 8px;
            }
            app-casino-table {
                margin-top: 12px;
            }
        `,
    ],
})
export class CasinoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    protected openCoin(): void {
        this.dialogRef.close();
        this.dialogs.open(CoinFlipDialogComponent);
    }

    protected t(key: string): string {
        const value = this.trans.instant(`story.casino.${key}`);
        return typeof value === 'string' ? value : key;
    }
}
