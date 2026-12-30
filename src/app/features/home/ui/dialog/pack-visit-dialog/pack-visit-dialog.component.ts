import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { CRAFTING_DIALOG } from '../../../../../core/dialogs/crafting.dialog';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CRAFTING_TABLE_STATION } from '../../../../../shared/config/crafting-table-piece';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import { StorySayService } from '../../../../story/services/story-say.service';
import { modelHomeRooms } from '../../../config/model-home-rooms';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { HomeVisitStore } from '../../../services/home-visit.store';
import { RoomSyncService } from '../../../services/room-sync.service';
import { BIG_HOME, setIn, type RoomBody } from '../../../view-3d/rooms/pack-room';
import { homeToVisit } from '../../../view-3d/rooms/pack-home-visit';
import type { PackRoomStageDeps } from '../../../view-3d/rooms/pack-room-stage';
import { RoomCoverComponent } from '../../rooms/room-cover/room-cover.component';
import { RoomIconComponent } from '../../rooms/room-icon/room-icon.component';
import { RoomViewComponent, type RoomPress } from '../../rooms/room-view/room-view.component';

/** Who walks in. */
export interface PackVisit {
    readonly leader: RoomBody;
}

/**
 * Someone else's home of the packs' furniture, to walk through. Its doors,
 * drawers, lamps and seats work, a Crafting Table is crafted at, who lives there can be talked to, and whoever
 * of the party is in there is seen with what they use; nothing can be moved,
 * and nothing is written at the owner's (doc 22 §6: visitors render, they never
 * write; what is crafted is the visitor's own). A host whose home has none of this furniture is visited
 * in the bare rooms their home starts with (`homeToVisit`), never in the old
 * ones. When the owner saves a change, the visitor is shown the home as it is
 * then; when the owner leaves the party, the visitor is let out.
 */
@Component({
    selector: 'app-pack-visit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, RoomCoverComponent, RoomIconComponent, RoomViewComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()" size="place" scroll="none">
            <div class="whole">
            <app-room-view framed="over" [name]="title()" [keysLabel]="t('packRooms.walk')" [keysText]="t('packRooms.visit.keys')" [kept]="kept" (pressed)="onPress($event)" (crafts)="craft()" />
            <div class="ways"><button type="button" libGameBtn variant="secondary" data-testid="visit-out" aria-keyshortcuts="Escape" (click)="goOut()"><app-room-icon name="out" />{{ t('packRooms.stay.out') }}</button></div>
            <app-room-cover [open]="ready()" [text]="t('packRooms.status.loading', { name: title() })" />
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: `
        :host { display: block; }
        .whole { position: relative; display: flex; height: 100%; }
        .ways { position: absolute; z-index: 3; top: var(--ui-space-3); left: var(--ui-space-3); }
        .ways button { display: flex; align-items: center; gap: 6px; background-color: var(--pmd-place-panel); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; --room-icon-size: 15px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
    `,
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
    private readonly home = computed(() => {
        const snapshot = this.visits.snapshot();
        const { kind, plotKey } = this.visits.visit() ?? {};
        // An authored neighbor's is authored too.
        return snapshot && ((kind === 'model' ? modelHomeRooms(plotKey!.slice('model:'.length)) : null) ?? homeToVisit(snapshot));
    }, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    /** Who lives there, as they were when the visitor came in: the room has them by their place in it. */
    private residents: readonly { readonly species: string; readonly shiny: boolean }[] = [];
    private readonly injector = inject(Injector);
    private readonly says = inject(StorySayService);
    private readonly manners = inject(HomeResidentsService);
    private readonly clock = inject(ServerClock);
    private readonly crashes = inject(CrashReportService);
    /** A resident talks, or the Crafting window is up. */
    private talking = false;
    private readonly dialogs = inject(DialogService);
    protected readonly kept: PackRoomStageDeps['kept'] = { read: () => this.home()?.pieces ?? null, write: () => undefined };

    /** It comes up out of black once its walls stand, as the player's own home does. */
    protected readonly ready = signal(false);
    private readonly cover = viewChild(RoomCoverComponent);
    private going = false;
    private gone = false;

    constructor() {
        effect(() => {
            const home = this.home();
            const view = this.view();
            // The visit ended, or its host left: there is no home to stand in.
            if (!home || this.visits.hostLeft()) untracked(() => void this.goOut());
            else if (view) untracked(() => void view.show(setIn(BIG_HOME, home.plan), stage => {
                this.residents = this.visits.snapshot()?.residents ?? [];
                stage.setBodies(this.leader, this.residents.map(({ species, shiny }) => ({ species, variant: spriteVariantFor({ species, shiny }) })), true);
                this.leaving.onDestroy(this.together.attach(stage, this.visits.plotKey()));
            }).then(() => view.drawn()).then(() => this.ready.set(true)));
        });
    }

    /** The dialog's close check: out by the door, whatever asked for it. */
    mayClose(): boolean {
        if (!this.gone) void this.goOut();
        return this.gone;
    }

    protected onPress({ spot }: RoomPress): void {
        if (spot?.kind === 'resident') void this.talk(spot.index).catch(this.crashes.reportRejection('PackVisitDialog.talk'));
    }

    /** One of who lives there says their line of the day, in the game's own story box; the keys go back to the room after it. */
    private async talk(index: number): Promise<void> {
        const resident = this.residents[index];
        if (!resident || this.talking || this.going) return;
        this.talking = true;
        const stage = this.view()?.stage;
        stage?.talkWith(true, index);
        const { species } = resident;
        const key = this.manners.spokenKey({ id: `guest-${index}-${species}`, species }, this.clock.gameDay(), each => this.t(each));
        try {
            await this.says.say([this.t(key)]);
        } finally {
            this.talking = false;
            stage?.talkWith(false, index);
            if (!this.gone) afterNextRender(() => this.view()?.focusKeys(), { injector: this.injector });
        }
    }

    /** At the host's table, with the visitor's own materials and level: nothing of the host's is touched. */
    protected async craft(): Promise<void> {
        if (this.talking || this.going) return;
        this.talking = true;
        try {
            await firstValueFrom(this.dialogs.openDialog(CRAFTING_DIALOG, { data: { station: CRAFTING_TABLE_STATION } }).closed, { defaultValue: undefined });
        } finally {
            this.talking = false;
            if (!this.gone) this.view()?.focusKeys();
        }
    }

    protected async goOut(): Promise<void> {
        if (this.going) return;
        this.going = true;
        await this.cover()?.drop();
        this.gone = true;
        this.ref.close();
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
