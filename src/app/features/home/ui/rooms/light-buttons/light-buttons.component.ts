import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { STAGE_TIMES, type StageTime } from '../../../../../shared/lib/three/stage-time';
import { RoomIconComponent } from '../room-icon/room-icon.component';

const LABELS: Readonly<Record<StageTime, string>> = {
    day: 'devTools.modelViewer.time.day',
    golden: 'devTools.modelViewer.time.golden',
    night: 'devTools.modelViewer.time.night',
};

/** The hour a room is seen at, as one button that goes on to the next: what glows shows at night. */
@Component({
    selector: 'app-light-buttons',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, RoomIconComponent],
    template: `
        <button type="button" libGameBtn variant="secondary" data-testid="room-light" [attr.data-time]="time()" [attr.aria-label]="name()" (click)="picked.emit(next())">
            <app-room-icon [name]="time()" />
        </button>
    `,
    styles: [
        `
            :host { display: flex; padding: 3px; border-radius: 6px; background: rgb(8 14 34 / 0.88); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            button { display: flex; align-items: center; justify-content: center; }
        `,
    ],
})
export class LightButtonsComponent {
    readonly time = input.required<StageTime>();
    readonly picked = output<StageTime>();

    protected readonly next = computed(() => STAGE_TIMES[(STAGE_TIMES.indexOf(this.time()) + 1) % STAGE_TIMES.length]);
    protected readonly name = computed(() => this.translations.instant('packRooms.light', { time: this.translations.instant(LABELS[this.time()]) as string }) as string);
    private readonly translations = inject(TranslationService);
}
