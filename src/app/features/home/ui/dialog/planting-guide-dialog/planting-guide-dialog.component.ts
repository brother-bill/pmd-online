import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PLANTING_GUIDE_DIALOG } from '../../../../../core/dialogs/planting-guide.dialog';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { plantingGuideNumbers } from '../../../lib/planting-timelapse';
import { PlantingTimelapseComponent } from '../../planting-timelapse/planting-timelapse.component';

/** The wiki section the guide's "Read more" opens (`wiki.content.ts`, "Growing flowers"). */
export const PLANTING_GUIDE_WIKI_SECTION = 'flowers';

/**
 * How a flower bed grows (#4607, owner: "when getting a watering can for the
 * first time, maybe showing a preview in the dialog of how flowers works /
 * transitions / time lapse and points to the wiki if more info is needed").
 *
 * Five short rules, each quoting the garden's own numbers
 * (`plantingGuideNumbers`), the time-lapse, and "Read more in the Wiki",
 * which closes the guide and opens the handbook at its flowers page. Closing
 * is the frame's X (or B / Escape), the one Close every dialog has (#3392).
 *
 * Opened by key (`PLANTING_GUIDE_DIALOG`), never imported: the shop that
 * sells the can is another feature, and `PlantingGuideService` decides when.
 */
@Component({
    selector: 'app-planting-guide-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PlantingTimelapseComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.home.garden.guide.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.garden.guide.title') }}</h2>
            <p class="intro">{{ t('story.home.garden.guide.intro') }}</p>
            <ul class="rules">
                <li>{{ t('story.home.garden.guide.rule.plant') }}</li>
                <li>{{ t('story.home.garden.guide.rule.grow', { hours: numbers.growHours }) }}</li>
                <li>{{ t('story.home.garden.guide.rule.water', { hours: numbers.boostHours }) }}</li>
                <li>{{ t('story.home.garden.guide.rule.watered') }}</li>
                <li>{{ t('story.home.garden.guide.rule.wilt', { days: numbers.wiltDays }) }}</li>
            </ul>
            <app-planting-timelapse />
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" class="more" (click)="readMore()">
                    {{ t('story.home.garden.guide.more') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            h2.title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .intro,
            .rules {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .rules {
                padding-left: 20px;
            }

            .actions {
                display: flex;
                justify-content: center;
                padding-top: 8px;
            }

            .more {
                padding: 8px 12px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
        `,
    ],
})
export class PlantingGuideDialogComponent {
    static readonly dialogKey = PLANTING_GUIDE_DIALOG;

    private readonly ref = injectDialogRef(PLANTING_GUIDE_DIALOG);
    private readonly trans = inject(TranslationService);
    private readonly handbook = inject(HANDBOOK);
    private readonly crashReports = inject(CrashReportService);

    protected readonly numbers = plantingGuideNumbers();

    /** Close the guide, then open the handbook at its flowers page. */
    readMore(): void {
        this.ref.close();
        this.handbook
            .openJournal(PLANTING_GUIDE_WIKI_SECTION)
            .catch(this.crashReports.reportRejection('PlantingGuideDialog.readMore'));
    }

    protected t(key: string, params?: Record<string, number | string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

/** `PLANTING_GUIDE_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function providePlantingGuideDialog(): Provider {
    return provideDialog(PlantingGuideDialogComponent);
}
