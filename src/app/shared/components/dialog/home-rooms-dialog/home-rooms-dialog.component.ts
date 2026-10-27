import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { RoomLayout } from '../../../lib/home/placement';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface HomeRoomsData {
    rooms: RoomLayout[];
    currentId: string;
}

/** The shared threshold serves every room, for owners and visitors alike. */
@Component({
    selector: 'app-home-rooms-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.home.room.travel')">
            <h2 class="title">{{ t('story.home.room.travel') }}</h2>
            @for (room of data.rooms; track room.id) {
                <button type="button" libGameBtn variant="secondary"
                    [disabled]="room.id === data.currentId" (click)="ref.close(room.id)">
                    {{ roomName(room.id) }} ({{ room.w }} × {{ room.h }})
                </button>
            }
            <button type="button" libGameBtn variant="secondary" (click)="ref.close('outside')">
                {{ t('story.home.plot.leave') }}
            </button>
            <button type="button" libGameBtn variant="secondary" pmdDialogFooter (click)="ref.close()">
                {{ t('story.home.residents.done') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 320px; }
        h2.title { margin: 0 0 8px; font-size: calc(16px * var(--ui-font-scale, 1)); }
        button { margin: 4px 0; padding: 8px 12px;
            font-size: calc(12px * var(--ui-font-scale, 1)); line-height: 1.3; }
    `],
})
export class HomeRoomsDialogComponent {
    protected readonly data = inject<HomeRoomsData>(DIALOG_DATA);
    protected readonly ref = inject<DialogRef<string>>(DialogRef);
    private readonly trans = inject(TranslationService);
    protected roomName(id: string): string {
        return this.t(`story.home.room.${id}`);
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
