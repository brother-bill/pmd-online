import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, untracked, viewChild } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import { HomeVisitStore } from '../../../services/home-visit.store';
import { RoomSyncService } from '../../../services/room-sync.service';
import { BIG_HOME, setIn, type RoomBody } from '../../../view-3d/rooms/pack-room';
import { visitedHome } from '../../../view-3d/rooms/pack-home-visit';
import type { PackRoomStageDeps } from '../../../view-3d/rooms/pack-room-stage';
import { RoomViewComponent } from '../../rooms/room-view/room-view.component';

/** Who walks in. */
export interface PackVisit {
    readonly leader: RoomBody;
}

/**
 * Someone else's home of the packs' furniture, to walk through. Its doors,
 * drawers, lamps and seats work, and whoever of the party is in there is seen
 * with what they use; nothing can be moved, and nothing is written, here or
 * at the owner's (doc 22 §6: visitors render, they never write). When the
 * owner saves a change, the visitor is shown the home as it is then; when
 * the owner leaves the party, the visitor is let out.
 */
@Component({
    selector: 'app-pack-visit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, RoomViewComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()" size="screen" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <app-room-view [name]="title()" [keysLabel]="t('packRooms.walk')" [keysText]="t('packRooms.visit.keys')" [kept]="kept" />
        </app-pmd-dialog-frame>
    `,
    styles: [':host { display: block; } app-room-view { height: 100%; }'],
})
export class PackVisitDialogComponent {
    private readonly visits = inject(HomeVisitStore);
    private readonly ref = inject<DialogRef<unknown>>(DialogRef);
    private readonly together = inject(RoomSyncService);
    private readonly leaving = inject(DestroyRef);
    private readonly translations = inject(TranslationService);
    private readonly leader = inject<PackVisit>(DIALOG_DATA).leader;
    private readonly view = viewChild(RoomViewComponent);

    protected readonly title = computed(() => this.t('packRooms.visit.title', { team: this.visits.visit()?.teamName || (this.visits.snapshot()?.teamName ?? '') }));
    /** The host sends their whole home again for any change to it: only one to these rooms shows them anew. */
    private readonly pack = computed(() => this.visits.snapshot()?.pack ?? null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    private readonly home = computed(() => {
        const pack = this.pack();
        return pack && visitedHome(pack);
    });
    protected readonly kept: PackRoomStageDeps['kept'] = { read: () => this.home()?.pieces ?? null, write: () => undefined };

    constructor() {
        effect(() => {
            const home = this.home();
            const view = this.view();
            // The visit ended, or its host left: there is no home to stand in.
            if (!home || this.visits.hostLeft()) untracked(() => this.ref.close());
            else if (view) untracked(() => void view.show(setIn(BIG_HOME, home.plan), stage => {
                stage.setBodies(this.leader, (this.visits.snapshot()?.residents ?? []).map(({ species, shiny }) => ({ species, variant: spriteVariantFor({ species, shiny }) })));
                this.leaving.onDestroy(this.together.attach(stage, this.visits.plotKey()));
            }));
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
