import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { STAGE_TIMES, type StageTime } from '../../../../../shared/lib/three/stage-time';
import { RoomIconComponent } from '../room-icon/room-icon.component';

const LABELS: Readonly<Record<StageTime, string>> = {
    day: 'devTools.modelViewer.time.day',
    golden: 'devTools.modelViewer.time.golden',
    night: 'devTools.modelViewer.time.night',
};

/** The hour a room is seen at, as icons in a corner of its picture: what glows shows at night. */
@Component({
    selector: 'app-light-buttons',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective, RoomIconComponent],
    template: `
        <div class="bar" libRovingToolbar [attr.aria-label]="t('devTools.modelViewer.time.group')">
            @for (option of times; track option) {
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    libRovingToolbarItem
                    [attr.data-time]="option"
                    [attr.aria-label]="t(labels[option])"
                    [attr.aria-pressed]="time() === option"
                    (click)="picked.emit(option)">
                    <app-room-icon [name]="option" />
                </button>
            }
        </div>
    `,
    styles: [
        `
            .bar { display: flex; gap: 2px; padding: 3px; border-radius: 6px; background: rgb(8 14 34 / 0.88); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            .bar button { display: flex; align-items: center; justify-content: center; }
        `,
    ],
})
export class LightButtonsComponent {
    readonly time = input.required<StageTime>();
    readonly picked = output<StageTime>();

    protected readonly times = STAGE_TIMES;
    protected readonly labels = LABELS;
    private readonly translations = inject(TranslationService);

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }
}
