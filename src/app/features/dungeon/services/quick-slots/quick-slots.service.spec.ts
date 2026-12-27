import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SaveService } from '../../../../core/services/save/save.service';
import { QUICK_SLOTS_SETTING, QUICK_SLOT_COUNT } from '../../../../shared/lib/quick-slots/quick-slots';
import { QUICK_SLOTS_WHERE, QuickSlotsService } from './quick-slots.service';

/**
 * The quick-slot store over the real `SaveService` (#6105): the assignment
 * is one string in the profile's synced settings bag, written there by
 * `assign` / `clear` and read back by `load`.
 */
function setup(settings?: Record<string, unknown>) {
    const db = fakeDatabaseService({
        profile: [
            {
                id: 'main',
                teamName: 'Rescue Team',
                money: 0,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '2026-12-01T00:00:00.000Z',
                ...(settings ? { settings } : {}),
            },
        ],
    });
    const reported: { where: string; error: unknown }[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db.service },
            {
                provide: CrashReportService,
                useValue: {
                    reportRejection: (where: string) => (error: unknown) => {
                        reported.push({ where, error });
                    },
                },
            },
        ],
    });
    return { service: TestBed.inject(QuickSlotsService), save: TestBed.inject(SaveService), reported };
}

/** Eight slots from a partial list, the rest empty. */
function slotsOf(...ids: (string | null)[]): (string | null)[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => ids[i] ?? null);
}

afterEach(() => TestBed.resetTestingModule());

describe('QuickSlotsService', () => {
    it('starts with every slot empty and reads a save that never assigned one as empty', async () => {
        const { service } = setup();
        expect(service.slots()).toEqual(slotsOf());
        await service.load();
        expect(service.slots()).toEqual(slotsOf());
    });

    it('loads the assignment the save holds', async () => {
        const { service } = setup({ [QUICK_SLOTS_SETTING]: 'oran_berry,,,,,,,reviver_seed' });
        await service.load();
        expect(service.slots()).toEqual(slotsOf('oran_berry', null, null, null, null, null, null, 'reviver_seed'));
    });

    it('loads a damaged value as every slot empty', async () => {
        const { service } = setup({ [QUICK_SLOTS_SETTING]: 'oran_berry,oops' });
        await service.load();
        expect(service.slots()).toEqual(slotsOf());
    });

    it('assigns at once, writes into profile.settings, and a later load reads it back', async () => {
        const { service, save } = setup({ other: 'kept' });
        await service.load();
        const written = service.assign(2, 'oran_berry');
        // Optimistic: the slot shows before the write lands.
        expect(service.slots()).toEqual(slotsOf(null, null, 'oran_berry'));
        await written;
        const profile = await save.getProfile();
        expect(profile.settings?.[QUICK_SLOTS_SETTING]).toBe(',,oran_berry,,,,,');
        // The rest of the settings bag is untouched.
        expect(profile.settings?.['other']).toBe('kept');

        TestBed.resetTestingModule();
        // A fresh store over the same save: what `load()` sees on the next entry.
        const reread = setup(profile.settings);
        await reread.service.load();
        expect(reread.service.slots()).toEqual(slotsOf(null, null, 'oran_berry'));
    });

    it('moves an item to its new slot, and clears a slot', async () => {
        const { service, save } = setup();
        await service.assign(0, 'oran_berry');
        await service.assign(1, 'reviver_seed');
        await service.assign(4, 'oran_berry');
        expect(service.slots()).toEqual(slotsOf(null, 'reviver_seed', null, null, 'oran_berry'));
        await service.clear(1);
        expect(service.slots()).toEqual(slotsOf(null, null, null, null, 'oran_berry'));
        expect((await save.getProfile()).settings?.[QUICK_SLOTS_SETTING]).toBe(',,,,oran_berry,,,');
    });

    it('a change before the first load keeps the slots the save already held', async () => {
        const { service, save } = setup({ [QUICK_SLOTS_SETTING]: 'oran_berry,,,,,,,' });
        await service.assign(3, 'reviver_seed');
        expect(service.slots()).toEqual(slotsOf('oran_berry', null, null, 'reviver_seed'));
        expect((await save.getProfile()).settings?.[QUICK_SLOTS_SETTING]).toBe('oran_berry,,,reviver_seed,,,,');
    });

    it('picks up a restore the next time it loads', async () => {
        const { service, save } = setup();
        await service.assign(0, 'oran_berry');
        await save.mutateProfile(current => ({
            patch: { settings: { ...current.settings, [QUICK_SLOTS_SETTING]: ',,,,,,,gravelerock' } },
            result: null,
        }));
        expect(service.slots()).toEqual(slotsOf('oran_berry'));
        await service.load();
        expect(service.slots()).toEqual(slotsOf(null, null, null, null, null, null, null, 'gravelerock'));
    });

    it('a load still in flight never puts back a slot changed after it began', async () => {
        const { service } = setup({ [QUICK_SLOTS_SETTING]: 'oran_berry,,,,,,,' });
        const loading = service.load();
        const written = service.assign(0, 'reviver_seed');
        await Promise.all([loading, written]);
        expect(service.slots()).toEqual(slotsOf('reviver_seed'));
    });

    it('reports a failed write to the crash report and never rejects', async () => {
        const { service, save, reported } = setup();
        const failure = new Error('save closed');
        vi.spyOn(save, 'mutateProfile').mockRejectedValue(failure);
        await expect(service.assign(0, 'oran_berry')).resolves.toBeUndefined();
        await expect(service.clear(0)).resolves.toBeUndefined();
        expect(reported).toEqual([
            { where: QUICK_SLOTS_WHERE, error: failure },
            { where: QUICK_SLOTS_WHERE, error: failure },
        ]);
        expect(QUICK_SLOTS_WHERE).toBe('quick-slots');
    });

    it('hands a press from outside the bar (the item wheel) to its listeners at once, and drops a slot that is not one', () => {
        const { service } = setup();
        const heard: number[] = [];
        const sub = service.presses.subscribe(slot => heard.push(slot));
        service.press(2);
        // Synchronous: the wheel clears the wheel flag, presses, and the
        // ground menu has answered before `press` returns.
        expect(heard).toEqual([2]);
        service.press(QUICK_SLOT_COUNT);
        service.press(-1);
        service.press(1.5);
        service.press(7);
        expect(heard).toEqual([2, 7]);
        sub.unsubscribe();
        // Pressing never touches the assignment.
        expect(service.slots()).toEqual(slotsOf());
    });
});
