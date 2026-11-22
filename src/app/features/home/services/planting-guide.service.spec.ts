import { TestBed } from '@angular/core/testing';
import { PLANTING_GUIDE_DIALOG } from '../../../core/dialogs/planting-guide.dialog';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { GardenService } from './garden.service';
import { PLANTING_GUIDE_SEEN_FLAG, PlantingGuideService } from './planting-guide.service';

describe('PlantingGuideService', () => {
    let flags: Record<string, boolean>;
    let hasCan: boolean;
    let openDialog: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        flags = {};
        hasCan = true;
        openDialog = vi.fn(() => ({ closed: { subscribe: vi.fn() } }));
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        getStoryFlag: vi.fn(async (flag: string) => flags[flag] === true),
                        setStoryFlag: vi.fn(async (flag: string, value = true) => {
                            flags[flag] = value;
                        }),
                    },
                },
                { provide: GardenService, useValue: { hasWateringCan: vi.fn(async () => hasCan) } },
                { provide: DialogService, useValue: { openDialog } },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    const service = () => TestBed.inject(PlantingGuideService);

    it('shows the guide the first time there is a can, then never again on this save', async () => {
        expect(await service().maybeShow()).toBe(true);
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(PLANTING_GUIDE_DIALOG);
        expect(flags[PLANTING_GUIDE_SEEN_FLAG]).toBe(true);

        expect(await service().maybeShow()).toBe(false);
        expect(await service().maybeShow()).toBe(false);
        expect(openDialog).toHaveBeenCalledOnce();
    });

    it('does nothing without a watering can, and leaves the flag for the day one turns up', async () => {
        hasCan = false;
        expect(await service().maybeShow()).toBe(false);
        expect(openDialog).not.toHaveBeenCalled();
        expect(flags[PLANTING_GUIDE_SEEN_FLAG]).toBeUndefined();

        hasCan = true;
        expect(await service().maybeShow()).toBe(true);
        expect(openDialog).toHaveBeenCalledOnce();
    });

    it('never shows on a save that has already seen it, can or no can', async () => {
        flags[PLANTING_GUIDE_SEEN_FLAG] = true;
        expect(await service().maybeShow()).toBe(false);
        expect(openDialog).not.toHaveBeenCalled();
    });

    it('opens one guide when the shop and the plot ask at once', async () => {
        const [first, second] = await Promise.all([service().maybeShow(), service().maybeShow()]);
        expect([first, second]).toEqual([true, true]);
        expect(openDialog).toHaveBeenCalledOnce();
    });

    it('show() opens it again whatever the flag says (the wiki)', () => {
        flags[PLANTING_GUIDE_SEEN_FLAG] = true;
        service().show();
        service().show();
        expect(openDialog).toHaveBeenCalledTimes(2);
        expect(openDialog).toHaveBeenCalledWith(PLANTING_GUIDE_DIALOG);
    });
});
