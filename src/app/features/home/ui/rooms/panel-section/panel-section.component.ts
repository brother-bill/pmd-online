import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LibInfoTipComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { RoomIconComponent, type RoomIconName } from '../room-icon/room-icon.component';

/** One part of a side panel: its picture and name, what it is for behind an "i", and its controls. */
@Component({
    selector: 'app-panel-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibInfoTipComponent, RoomIconComponent],
    template: `
        <section class="card" [attr.aria-label]="label()">
            <div class="head">
                <span class="badge"><app-room-icon [name]="icon()" /></span>
                <h3 class="label">{{ label() }}</h3>
                @if (info(); as text) {
                    <lib-info-tip [label]="about()"><p>{{ text }}</p></lib-info-tip>
                }
                <span class="end"><ng-content select="[panelSectionEnd]" /></span>
            </div>
            <ng-content />
        </section>
    `,
    styles: [
        `
            :host { display: block; flex-shrink: 0; }
            .card { display: flex; flex-direction: column; gap: var(--ui-space-2); box-sizing: border-box; padding: 7px; border: 1px solid rgb(140 176 255 / 0.22); border-radius: var(--ui-radius-md); background: linear-gradient(180deg, rgb(74 104 190 / 0.24), rgb(20 30 66 / 0.35)); }
            .head { display: flex; align-items: center; gap: 6px; min-height: 18px; }
            .badge { display: inline-flex; padding: 3px; border-radius: 5px; background: linear-gradient(160deg, #3c5cb4, #263a7a); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25); --room-icon-size: 13px; }
            .label { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.25; }
            .end { margin-inline-start: auto; display: inline-flex; align-items: center; gap: 4px; }
        `,
    ],
})
export class PanelSectionComponent {
    readonly icon = input.required<RoomIconName>();
    readonly label = input.required<string>();
    /** What it does, for whoever asks. */
    readonly info = input('');
    private readonly translations = inject(TranslationService);

    protected about(): string {
        return this.translations.instant('packRooms.about', { name: this.label() }) as string;
    }
}
