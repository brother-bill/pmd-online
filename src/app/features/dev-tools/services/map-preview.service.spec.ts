import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { Scenes } from '../../../shared/enums/scenes';
import { mapPreviewEntry, previewableInGroup } from '../../../shared/config/maps/map-preview-registry';
import type { MapPreviewEntry } from '../../../shared/config/maps/map-preview-registry';
import { DebugToolsService } from './debug-tools.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { SaveService } from '../../../core/services/save/save.service';
import { MapPreviewService } from './map-preview.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';

/**
 * The map browser's teleport and its no-persistence guarantee (owner,
 * 2026-10-22: "no story beats consumed, no save writes or progression
 * changes … and an obvious Return that puts the player back where they
 * were"). The scenes are stand-ins: what is asserted is which entry each
 * preview takes, what is snapshotted, and that Return puts the save back
 * before it walks home.
 */

function blob(money: number): PmdSaveBlob {
    return { profile: { money }, roster: [], bag: [], savedAt: `t${money}` } as unknown as PmdSaveBlob;
}

function make(opts: { gate?: boolean; origin?: string } = {}) {
    let save = blob(100);
    const calls: string[] = [];
    const scene = {
        scene: {
            key: opts.origin ?? Scenes.HubWorld,
            restart: vi.fn((data?: object) => calls.push(`restart ${JSON.stringify(data)}`)),
        },
        transitionTo: vi.fn(async (key: Scenes, data?: object) => {
            calls.push(`enter ${key} ${JSON.stringify(data)}`);
            scene.scene.key = key;
        }),
    };
    const importBlob = vi.fn(async (b: PmdSaveBlob) => {
        calls.push('restore');
        save = b;
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => opts.gate ?? true } },
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
            { provide: SyncService, useValue: { buildSaveBlob: async () => ({ ...save, savedAt: 'now' }) } },
            { provide: SaveService, useValue: { importBlob } },
        ],
    });
    return {
        service: TestBed.inject(MapPreviewService),
        state: TestBed.inject(MapPreviewStateService),
        scene,
        calls,
        importBlob,
        write: (money: number) => (save = blob(money)),
        read: () => save,
    };
}

const entry = (id: string): MapPreviewEntry => mapPreviewEntry(id)!;

describe('MapPreviewService', () => {
    it('is shut behind the developer-settings gate', async () => {
        const { service, scene } = make({ gate: false });
        expect(await service.preview(entry('town:guild-grounds'))).toBe('gate');
        expect(scene.transitionTo).not.toHaveBeenCalled();
    });

    it('refuses a row with no target, and a start from outside town', async () => {
        expect(await make().service.preview(entry('boss:surrounded-sea'))).toBe('no-target');
        const fromFloor = make({ origin: Scenes.Dungeon });
        expect(await fromFloor.service.preview(entry('town:landing'))).toBe('origin');
        expect(fromFloor.state.active()).toBe(false);
    });

    it("enters through the map's own scene, in preview mode", async () => {
        const { service, state, calls } = make();
        expect(await service.preview(entry('town:stadium'))).toBeNull();
        expect(calls).toEqual([`enter ${Scenes.Club} {"from":"${Scenes.DistrictNorth}"}`]);
        expect(state.active()).toBe(true);
        expect(service.entry()?.id).toBe('town:stadium');
    });

    it('stands a camp on its ground for the preview only, and restarts the plot from the plot', async () => {
        const { service, state, calls } = make({ origin: Scenes.Plot });
        await service.preview(entry('camps:cliff'));
        expect(state.terrain()).toBe('cliff');
        expect(calls).toEqual(['restart {}']);
    });

    it('keeps a camp\'s ground up while the next preview leaves the plot, and drops it at Return', async () => {
        const { service, state } = make({ origin: Scenes.Plot });
        await service.preview(entry('camps:cliff'));
        await service.preview(entry('cutscene:beach'));
        expect(service.entry()?.id).toBe('cutscene:beach');
        expect(state.terrain()).toBe('cliff');
        await service.preview(entry('camps:forest'));
        expect(state.terrain()).toBe('forest');
        await service.returnFromPreview();
        expect(state.terrain()).toBeNull();
    });

    it('shows a boss arena as a backdrop and the beach without its script', async () => {
        const { service, calls } = make();
        await service.preview(entry('boss:mt-thunder'));
        await service.preview(entry('cutscene:beach'));
        expect(calls).toEqual([
            `enter ${Scenes.MapPreview} {"image":"feature/zone/mt-thunder.png"}`,
            `enter ${Scenes.BeachIntro} {"preview":true}`,
        ]);
    });

    it('Return walks back to where the FIRST preview started, the preview over first', async () => {
        const { service, state, scene, calls } = make({ origin: Scenes.DistrictSouth });
        await service.preview(entry('town:cafe'));
        await service.preview(entry('camps:forest'));
        let activeAtEntry: boolean | null = null;
        scene.transitionTo.mockImplementationOnce(async (key: Scenes) => {
            activeAtEntry = state.active();
            calls.push(`enter ${key}`);
            scene.scene.key = key;
        });
        expect(await service.returnFromPreview()).toBe(true);
        expect(calls.at(-1)).toBe(`enter ${Scenes.DistrictSouth}`);
        expect(activeAtEntry).toBe(false);
        expect(state.terrain()).toBeNull();
        expect(await service.returnFromPreview()).toBe(false);
    });

    it('leaves an untouched save alone on Return', async () => {
        const { service, importBlob } = make();
        await service.preview(entry('town:landing'));
        await service.returnFromPreview();
        expect(importBlob).not.toHaveBeenCalled();
        expect(service.lastRestored()).toBe(false);
    });

    it('puts back a save something changed mid-preview, before walking home', async () => {
        const { service, calls, write, read } = make();
        await service.preview(entry('camps:cavestop'));
        write(250); // a day roll, a beat, a grant… anything the quiet layer missed
        await service.preview(entry('town:landing'));
        write(999);
        await service.returnFromPreview();
        expect((read().profile as unknown as { money: number }).money).toBe(100);
        expect(calls.slice(-2)).toEqual(['restore', `enter ${Scenes.HubWorld} {}`]);
        expect(service.lastRestored()).toBe(true);
    });

    describe('stepping from the banner (owner playtest 2026-11-21)', () => {
        const camps = previewableInGroup('camps');

        it('steps to the next and previous camp, wrapping, and keeps the first origin', async () => {
            const { service, calls } = make({ origin: Scenes.DistrictNorth });
            await service.preview(camps[0]);
            expect(service.position()).toEqual({ group: 'camps', index: 0, count: camps.length });
            expect(await service.step(1)).toBeNull();
            expect(service.entry()?.id).toBe(camps[1].id);
            await service.step(-1);
            await service.step(-1);
            expect(service.entry()?.id).toBe(camps[camps.length - 1].id);
            expect(service.position()?.index).toBe(camps.length - 1);
            await service.returnFromPreview();
            expect(calls.at(-1)).toBe(`enter ${Scenes.DistrictNorth} {}`);
        });

        it('does nothing outside a preview', async () => {
            const { service, scene } = make();
            expect(await service.step(1)).toBeNull();
            expect(scene.transitionTo).not.toHaveBeenCalled();
            expect(service.position()).toBeNull();
        });

        it('switches category to the map last previewed there, else its first', async () => {
            const { service } = make();
            await service.preview(camps[3]);
            await service.switchGroup('friend');
            expect(service.entry()?.id).toBe(previewableInGroup('friend')[0].id);
            await service.switchGroup('camps');
            expect(service.entry()?.id).toBe(camps[3].id);
            expect(await service.switchGroup('quest')).toBe('no-target');
            expect(service.entry()?.id).toBe(camps[3].id);
        });

        it('remembers the last map after Return, for the browser to open on', async () => {
            const { service } = make();
            expect(service.lastEntryId()).toBeNull();
            await service.preview(entry('town:landing'));
            await service.returnFromPreview();
            expect(service.lastEntryId()).toBe('town:landing');
        });
    });
});

describe('MapPreviewStateService', () => {
    it('holds deferred work until the preview ends, and runs it at once outside one', () => {
        TestBed.resetTestingModule();
        const state = TestBed.inject(MapPreviewStateService);
        const ran: string[] = [];
        state.whenInactive(() => ran.push('now'));
        state.begin('town:square');
        state.whenInactive(() => ran.push('held'));
        expect(ran).toEqual(['now']);
        state.end();
        state.end();
        expect(ran).toEqual(['now', 'held']);
    });
});
