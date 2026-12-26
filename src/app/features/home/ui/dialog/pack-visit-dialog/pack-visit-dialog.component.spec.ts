import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HomePack } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeVisitStore } from '../../../services/home-visit.store';
import { RoomSyncService } from '../../../services/room-sync.service';
import { BIG_HOME, planOf, type PackRoomSet } from '../../../view-3d/rooms/pack-room';
import type { PackRoomStageDeps } from '../../../view-3d/rooms/pack-room-stage';
import { PACK_ROOM_STAGE_LOADER } from '../../rooms/room-view/room-view.component';
import { PackVisitDialogComponent } from './pack-visit-dialog.component';

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

const LEADER = { species: 'Eevee', variant: {} };
const PACK: HomePack = {
    rooms: [{ id: 1, x: 0, z: 0, w: 6, d: 5, kind: 'livingRoom', floor: 164, looks: { left: 269, back: 269, right: 269, front: 269 } }],
    ways: {}, pieces: [{ f: 1, n: 'R1_Sofa_1', x: 1, z: 1 }],
};

async function mount() {
    const snapshot = signal<{ pack?: HomePack; residents: readonly { species: string; shiny: boolean }[]; updatedAt?: string } | null>({ pack: PACK, residents: [{ species: 'Snorlax', shiny: true }] });
    const hostLeft = signal(false);
    const stage = { show: vi.fn(async (_set: PackRoomSet) => ({ kind: 'shown' })), setTime: vi.fn(), setBodies: vi.fn(), setDecorating: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
    const create = vi.fn((_deps: PackRoomStageDeps) => stage);
    const [close, detach] = [vi.fn(), vi.fn()];
    const attach = vi.fn((_stage: unknown, _home: string) => detach);
    TestBed.configureTestingModule({
        imports: [PackVisitDialogComponent],
        providers: [
            { provide: HomeVisitStore, useValue: { snapshot, hostLeft, visit: computed(() => ({ teamName: 'Team Bidoof' })), plotKey: () => 'host' } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: PACK_ROOM_STAGE_LOADER, useValue: async () => create },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: GraphicsSettingsService, useValue: { device: vi.fn(), settings: vi.fn(), limits: vi.fn(), cover: () => () => undefined } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false, touchButtonsHidden: () => false, scale: () => 1 } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => true } },
            { provide: DIALOG_DATA, useValue: { leader: LEADER } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(PackVisitDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await settle();
    return { root, stage, create, close, attach, detach, snapshot, hostLeft, settle, fixture, frame: () => fixture.debugElement.query(By.directive(PmdDialogFrameComponent)).componentInstance as PmdDialogFrameComponent };
}

describe('a visit to a home of the packs', () => {
    it('shows the host\'s rooms and who lives there, shared with whoever is in them, and nothing to change', async () => {
        const { root, stage, create, attach, detach, fixture, frame } = await mount();
        // A place, not a dialog: its name is only said, and there is a way out.
        expect(root.querySelector('h2')).toBeNull();
        expect(frame().label()).toBe('Team Bidoof\'s home');
        await vi.waitFor(() => expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(false));
        const [set] = stage.show.mock.lastCall!;
        expect(set.id).toBe(BIG_HOME.id);
        expect(planOf(set)!.rooms).toHaveLength(1);
        expect(create.mock.lastCall![0].kept.read(BIG_HOME.id)).toMatchObject([{ id: 'R1_Sofa_1', file: 1 }]);
        expect(stage.setBodies).toHaveBeenCalledWith(LEADER, [expect.objectContaining({ species: 'Snorlax' })]);
        expect(attach).toHaveBeenCalledExactlyOnceWith(stage, 'host');
        expect(stage.setDecorating).not.toHaveBeenCalled();
        fixture.destroy();
        expect(detach).toHaveBeenCalledOnce();
    });

    it('shows the rooms anew when the host changed them, and not for the rest of the home', async () => {
        const { stage, snapshot, settle, create } = await mount();
        snapshot.set({ pack: structuredClone(PACK), residents: [], updatedAt: 'later' });
        await settle();
        expect(stage.show).toHaveBeenCalledOnce();
        snapshot.set({ pack: { ...PACK, pieces: [] }, residents: [] });
        await settle();
        expect(stage.show).toHaveBeenCalledTimes(2);
        expect(create.mock.lastCall![0].kept.read(BIG_HOME.id)).toEqual([]);
    });

    it('lets the visitor out when the host leaves or the visit ends', async () => {
        const { close, hostLeft, settle } = await mount();
        expect(close).not.toHaveBeenCalled();
        hostLeft.set(true);
        await settle();
        await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
        TestBed.resetTestingModule();
        const ended = await mount();
        ended.snapshot.set(null);
        await ended.settle();
        await vi.waitFor(() => expect(ended.close).toHaveBeenCalledOnce());
    });

    it('goes outside once it is black in here, by its button or by whatever closes a dialog, and once', async () => {
        const { root, close, fixture } = await mount();
        expect(fixture.componentInstance.mayClose()).toBe(false);
        root.querySelector<HTMLButtonElement>('[data-testid="visit-out"]')!.click();
        expect(close).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
        expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(true);
        expect(fixture.componentInstance.mayClose()).toBe(true);
    });
});
