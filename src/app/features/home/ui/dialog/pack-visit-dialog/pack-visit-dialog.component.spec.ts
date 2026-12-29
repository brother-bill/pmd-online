import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HomePack } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { StorySayService } from '../../../../story/services/story-say.service';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { modelHomeRooms } from '../../../config/model-home-rooms';
import { AssetService } from '../../../../../core/services/asset.service';
import { CRAFTING_DIALOG } from '../../../../../core/dialogs/crafting.dialog';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { ScreenNoticeService } from '../../../../../core/services/screen-notice/screen-notice.service';
import { graphicsPreset } from '../../../../../shared/lib/graphics/graphics-settings';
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

async function mount(visit: { kind?: string; plotKey?: string } = {}) {
    const says = vi.fn<(lines: string[]) => Promise<object>>(async () => ({}));
    const spokenKey = vi.fn((_who: { id: string; species: string }, _day: string) => 'story.home.resident.fond.1');
    const snapshot = signal<{ tier: number; pack?: HomePack; residents: readonly { species: string; shiny: boolean }[]; updatedAt?: string } | null>({ tier: 1, pack: PACK, residents: [{ species: 'Snorlax', shiny: true }] });
    const hostLeft = signal(false);
    const stage = { show: vi.fn(async (_set: PackRoomSet) => ({ kind: 'shown' })), setTime: vi.fn(), setGraphics: vi.fn(), setBodies: vi.fn(), talkWith: vi.fn(), setDecorating: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
    const create = vi.fn((_deps: PackRoomStageDeps) => stage);
    const [close, detach] = [vi.fn(), vi.fn()];
    const crafted = new Subject<undefined>();
    const openDialog = vi.fn((_key: unknown, _config: unknown) => ({ closed: crafted }));
    const attach = vi.fn((_stage: unknown, _home: string) => detach);
    TestBed.configureTestingModule({
        imports: [PackVisitDialogComponent],
        providers: [
            { provide: HomeVisitStore, useValue: { snapshot, hostLeft, visit: computed(() => ({ teamName: 'Team Bidoof', ...visit })), plotKey: () => 'host' } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: StorySayService, useValue: { say: says } },
            { provide: HomeResidentsService, useValue: { spokenKey } },
            { provide: ServerClock, useValue: { gameDay: () => '2026-12-27' } },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            { provide: PACK_ROOM_STAGE_LOADER, useValue: async () => create },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false, touchButtonsHidden: () => false, scale: () => 1 } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => true, openDialog } },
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
    return { says, spokenKey, openDialog, crafted, root, stage, create, close, attach, detach, snapshot, hostLeft, settle, fixture, frame: () => fixture.debugElement.query(By.directive(PmdDialogFrameComponent)).componentInstance as PmdDialogFrameComponent };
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
        expect(stage.setBodies).toHaveBeenCalledWith(LEADER, [expect.objectContaining({ species: 'Snorlax' })], true);
        expect(attach).toHaveBeenCalledExactlyOnceWith(stage, 'host');
        expect(stage.setDecorating).not.toHaveBeenCalled();
        fixture.destroy();
        expect(detach).toHaveBeenCalledOnce();
    });

    it('lets them craft at the host\'s table, and gives the room its keys back after', async () => {
        const { root, create, openDialog, crafted, settle } = await mount();
        create.mock.lastCall![0].onCraft!();
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(CRAFTING_DIALOG, { data: { station: 'table' } });
        (document.activeElement as HTMLElement).blur();
        crafted.next(undefined);
        await settle();
        expect(document.activeElement).toBe(root.querySelector('[data-testid="pack-room-walk"]'));
    });

    it('steps the video quality down while the rooms draw slowly, says so once, and draws what it is given', async () => {
        const { create, stage, settle } = await mount();
        const graphics = TestBed.inject(GraphicsSettingsService);
        const said = vi.spyOn(TestBed.inject(ScreenNoticeService), 'show');
        const deps = create.mock.lastCall![0];
        const card = { gpu: 'NVIDIA GeForce GTX 1050', memoryGb: 8, mobile: false };
        graphics.recordAutoGuess(card);
        graphics.recordAutoProbe(50, card);
        const before = graphics.settings();
        expect(deps.graphics(card.gpu)).toBe(before);
        const clock = vi.spyOn(performance, 'now');
        // Eleven seconds at 20 frames each.
        for (let i = 0; i < 220; i++) {
            clock.mockReturnValue(1000 + i * 50);
            deps.onFrame!();
        }
        clock.mockRestore();
        expect(graphics.settings()).toEqual(graphicsPreset('low'));
        expect(before).not.toEqual(graphicsPreset('low'));
        expect(said).toHaveBeenCalledOnce();
        await settle();
        expect(stage.setGraphics).toHaveBeenLastCalledWith(graphicsPreset('low'));
    });

    it('shows the rooms anew when the host changed them, and not for the rest of the home', async () => {
        const { stage, snapshot, settle, create } = await mount();
        snapshot.set({ tier: 1, pack: structuredClone(PACK), residents: [], updatedAt: 'later' });
        await settle();
        expect(stage.show).toHaveBeenCalledOnce();
        snapshot.set({ tier: 1, pack: { ...PACK, pieces: [] }, residents: [] });
        await settle();
        expect(stage.show).toHaveBeenCalledTimes(2);
        expect(create.mock.lastCall![0].kept.read(BIG_HOME.id)).toEqual([]);
    });

    it('shows the rooms their level starts with once the host sends no furnished home, and lets nobody out for it', async () => {
        const { stage, snapshot, settle, create, close } = await mount();
        snapshot.set({ tier: 2, residents: [] });
        await settle();
        expect(planOf(stage.show.mock.lastCall![0])!.rooms).toHaveLength(4);
        expect(create.mock.lastCall![0].kept.read(BIG_HOME.id)).toEqual([]);
        snapshot.set({ tier: 0, pack: { ...PACK, pieces: [PACK.pieces[0], PACK.pieces[0]] }, residents: [] });
        await settle();
        expect(planOf(stage.show.mock.lastCall![0])!.rooms).toHaveLength(1);
        expect(close).not.toHaveBeenCalled();
    });

    it('shows an authored neighbor in the rooms that were furnished for them', async () => {
        const { stage, snapshot, settle, create } = await mount({ kind: 'model', plotKey: 'model:bidoof' });
        snapshot.set({ tier: 1, residents: [] });
        await settle();
        const { plan, pieces } = modelHomeRooms('bidoof')!;
        expect(planOf(stage.show.mock.lastCall![0])).toEqual(plan);
        expect(create.mock.lastCall![0].kept.read(BIG_HOME.id)).toEqual(pieces);
    });

    it('says the line of the day of whoever lives there and is pressed, one at a time', async () => {
        const { stage, create, says, spokenKey, settle } = await mount();
        const at = { x: 10, y: 10 };
        let read = (_: object): void => undefined;
        says.mockImplementation(() => new Promise(done => { read = done; }));
        const { onSpot } = create.mock.lastCall![0];
        onSpot({ kind: 'floor', room: 1 }, at, false);
        expect(says).not.toHaveBeenCalled();
        onSpot({ kind: 'resident', index: 0 }, at, false);
        onSpot({ kind: 'resident', index: 0 }, at, false);
        await settle();
        expect(spokenKey.mock.lastCall!.slice(0, 2)).toEqual([{ id: 'guest-0-Snorlax', species: 'Snorlax' }, '2026-12-27']);
        expect(says).toHaveBeenCalledExactlyOnceWith(['You came back. Everyone always says they will.']);
        expect(stage.talkWith.mock.calls).toEqual([[true, 0]]);
        read({});
        await settle();
        expect(stage.talkWith).toHaveBeenLastCalledWith(false, 0);
        onSpot({ kind: 'resident', index: 7 }, at, false);
        expect(says).toHaveBeenCalledOnce();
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
