import { TestBed } from '@angular/core/testing';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_RENOWN_KEY, readRenown, writeRenown, type RenownRecord } from '../lib/colosseum-renown';
import { ColosseumRenownService } from './colosseum-renown.service';

/**
 * The Renown service over a save (doc 64 §17.3): what an entry reads and
 * grants, and saving a choice. Earning is the run service's settle, in
 * `colosseum-run.service.spec.ts`.
 */
describe('ColosseumRenownService (doc 64 §17)', () => {
    const switchable = BALANCE.colosseum as { renownOpen: boolean };
    const shipped = switchable.renownOpen;
    let profile: PmdProfile;
    let writes: number;
    let saveFails: boolean;
    const markDirty = vi.fn();
    const grantMilestone = vi.fn<(milestone: string) => Promise<string[]>>();
    const reported = vi.fn<(where: string, error: unknown) => void>();

    beforeEach(() => {
        switchable.renownOpen = true;
        writes = 0;
        saveFails = false;
        markDirty.mockReset();
        grantMilestone.mockReset().mockResolvedValue([]);
        reported.mockReset();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        mutateProfile: async (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                            if (saveFails) throw new Error('save closed');
                            const out = fn(profile);
                            if (Object.keys(out.patch).length > 0) writes++;
                            profile = { ...profile, ...out.patch };
                            return out.result;
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty } },
                { provide: WardrobeOwnershipService, useValue: { grantMilestone } },
                {
                    provide: CrashReportService,
                    useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) },
                },
            ],
        });
    });

    afterEach(() => {
        switchable.renownOpen = shipped;
    });

    function saved(record: Partial<RenownRecord> | string): void {
        const value = typeof record === 'string' ? record : writeRenown({ points: 0, flags: 'painted', fans: false, ...record });
        profile = { money: 5, settings: { other: 'kept', [COLOSSEUM_RENOWN_KEY]: value } } as unknown as PmdProfile;
    }

    async function entered(): Promise<ColosseumRenownService> {
        const service = TestBed.inject(ColosseumRenownService);
        await service.enter();
        return service;
    }

    it('ships switched on', () => {
        expect(shipped).toBe(true);
    });

    it('reads the points, the open looks, the next one and the choices, and writes nothing', async () => {
        saved({ points: 120, flags: 'violet', fans: true });
        const service = await entered();
        expect(service.points()).toBe(120);
        expect(service.openLooks()).toEqual(['flags', 'medal', 'fans']);
        expect(service.nextLook()).toBe('laurel');
        expect(service.flags()).toBe('violet');
        expect(service.fans()).toBe(true);
        expect(service.unreadable()).toBe(false);
        expect(service.gain()).toBeNull();
        expect(writes).toBe(0);
    });

    it('shows no choice whose look is closed', async () => {
        saved({ points: 5, flags: 'gold', fans: true });
        const service = await entered();
        expect(service.flags()).toBe('painted');
        expect(service.fans()).toBe(false);
    });

    it('grants what the points owe on every entry, so a failed grant is tried again', async () => {
        saved({ points: 250 });
        const failure = new Error('town records closed');
        grantMilestone.mockRejectedValueOnce(failure);
        const service = await entered();
        await vi.waitFor(() => expect(reported).toHaveBeenCalledWith('colosseum-renown/grant', failure));
        expect(grantMilestone.mock.calls.flat()).toEqual(['colosseum-medal', 'colosseum-laurel']);
        await service.enter();
        expect(grantMilestone.mock.calls.flat()).toEqual(['colosseum-medal', 'colosseum-laurel', 'colosseum-medal', 'colosseum-laurel']);
        expect(reported).toHaveBeenCalledTimes(1);
    });

    it('grants nothing below the first worn look', async () => {
        saved({ points: 39 });
        await entered();
        expect(grantMilestone).not.toHaveBeenCalled();
    });

    it('saves a choice beside the other settings, and marks the save for sync', async () => {
        saved({ points: 100 });
        const service = await entered();
        expect(await service.choose({ flags: 'gold' })).toBe(true);
        expect(await service.choose({ fans: true })).toBe(true);
        expect(readRenown(profile.settings)).toEqual({ points: 100, flags: 'gold', fans: true });
        expect(profile.settings!['other']).toBe('kept');
        expect(profile.money).toBe(5);
        expect(service.flags()).toBe('gold');
        expect(service.fans()).toBe(true);
        expect(writes).toBe(2);
        expect(markDirty).toHaveBeenCalledTimes(2);
    });

    it('refuses a choice whose look is closed, on the save as it stands and not as last read', async () => {
        saved({ points: 100 });
        const service = await entered();
        saved({ points: 40 });
        expect(await service.choose({ fans: true })).toBe(false);
        expect(service.points()).toBe(40);
        expect(writes).toBe(0);
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('leaves an unreadable record alone, and says so', async () => {
        saved('not json');
        const service = await entered();
        expect(service.unreadable()).toBe(true);
        expect(service.points()).toBe(0);
        expect(service.openLooks()).toEqual([]);
        expect(await service.choose({ flags: 'gold' })).toBe(false);
        expect(profile.settings![COLOSSEUM_RENOWN_KEY]).toBe('not json');
        expect(grantMilestone).not.toHaveBeenCalled();
    });

    it('reports a save that fails, and does not break the entry', async () => {
        saved({ points: 100 });
        saveFails = true;
        const service = await entered();
        expect(await service.choose({ flags: 'gold' })).toBe(false);
        expect(reported.mock.calls.map(([where]) => where)).toEqual(['colosseum-renown/read', 'colosseum-renown/choose']);
        expect(service.flags()).toBe('painted');
    });

    it('does nothing with the switch off', async () => {
        switchable.renownOpen = false;
        saved({ points: 250, flags: 'gold', fans: true });
        const before = profile;
        const service = await entered();
        expect(await service.choose({ flags: 'teal' })).toBe(false);
        expect(service.points()).toBe(0);
        expect(service.openLooks()).toEqual([]);
        expect(service.flags()).toBe('painted');
        expect(service.fans()).toBe(false);
        expect(profile).toBe(before);
        expect(grantMilestone).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
    });
});
