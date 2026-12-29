import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService, type MovedExtra } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { PIT_ID } from '../../../shared/config/pit-config';
import { BagExtrasDialogComponent } from '../ui/dialog/bag-extras-dialog/bag-extras-dialog.component';
import { BagExtrasService } from './bag-extras.service';

const MOVED: MovedExtra[] = [{ itemId: 'reviver_seed', qty: 89, locked: 0 }, { itemId: 'oran_berry', qty: 4, locked: 1 }];

function setup(moved: MovedExtra[]) {
    const open = vi.fn(() => ({ closed: of(undefined) }));
    const markDirty = vi.fn();
    const setOut = vi.fn(async (_inRun: readonly unknown[]) => moved);
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { moveBagExtrasToStorage: async () => moved, moveSetOutExtrasToStorage: setOut } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: DialogService, useValue: { open } },
        ],
    });
    return {
        open, markDirty, setOut,
        arrive: (alive = true) => TestBed.inject(BagExtrasService).moveOnArrival(() => alive),
        leave: (parked: PmdRunState | null = null, alive = true) => TestBed.inject(BagExtrasService).moveOnSetOut(parked, () => alive),
    };
}

describe('BagExtrasService', () => {
    it('one message lists everything that moved, and the save is sent', async () => {
        const { open, markDirty, arrive } = setup(MOVED);
        await arrive();
        expect(open).toHaveBeenCalledExactlyOnceWith(BagExtrasDialogComponent, { data: { moved: MOVED, why: 'slots' } });
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('a bag inside its limits says and sends nothing', async () => {
        const { open, markDirty, arrive } = setup([]);
        await arrive();
        expect(open).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('a visit that ended first shows no message over the next scene, and still sends the save', async () => {
        const { open, markDirty, arrive } = setup(MOVED);
        await arrive(false);
        expect(open).not.toHaveBeenCalled();
        expect(markDirty).toHaveBeenCalledOnce();
    });

    describe('permanent boosts above the limit', () => {
        function boosts(moved: MovedExtra[], lowered = moved.length > 0) {
            const open = vi.fn(() => ({ closed: of(undefined) }));
            const markDirty = vi.fn();
            const told = vi.fn(async () => undefined);
            TestBed.configureTestingModule({
                providers: [
                    { provide: SaveService, useValue: { returnExtraBoosts: async () => lowered, untoldBoostReturns: async () => moved, boostReturnsTold: told } },
                    { provide: SyncService, useValue: { markDirty } },
                    { provide: DialogService, useValue: { open } },
                ],
            });
            return { open, markDirty, told, run: (alive = true) => TestBed.inject(BagExtrasService).returnBoosts(() => alive) };
        }

        it('one message lists what came back, and it is not said again', async () => {
            const h = boosts(MOVED);
            await h.run();
            expect(h.open).toHaveBeenCalledExactlyOnceWith(BagExtrasDialogComponent, { data: { moved: MOVED, why: 'boost-limit' } });
            expect(h.told).toHaveBeenCalledOnce();
            expect(h.markDirty).toHaveBeenCalled();
        });

        it('a visit that ended first keeps the message for the next, and still sends the save', async () => {
            const h = boosts(MOVED);
            await h.run(false);
            expect(h.open).not.toHaveBeenCalled();
            expect(h.told).not.toHaveBeenCalled();
            expect(h.markDirty).toHaveBeenCalledOnce();
        });

        it('a boost that came down for nothing is sent, and says nothing', async () => {
            const h = boosts([], true);
            await h.run();
            expect(h.markDirty).toHaveBeenCalledOnce();
            expect(h.open).not.toHaveBeenCalled();
        });
    });

    describe('setting out, bag limits on', () => {
        useBagLimits(true);
        const parked = (dungeonId: string) => ({ dungeonId, inventory: [{ itemKey: 'reviver_seed', count: 4 }] }) as unknown as PmdRunState;

        it('one message lists what stays behind, and why', async () => {
            const { open, markDirty, setOut, leave } = setup(MOVED);
            await leave();
            expect(setOut).toHaveBeenCalledExactlyOnceWith([]);
            expect(open).toHaveBeenCalledExactlyOnceWith(BagExtrasDialogComponent, { data: { moved: MOVED, why: 'set-out' } });
            expect(markDirty).toHaveBeenCalledOnce();
        });

        it('a bag with one stack of everything leaves without a word', async () => {
            const { open, leave } = setup([]);
            await leave();
            expect(open).not.toHaveBeenCalled();
        });

        it('counts what a parked run holds, and leaves the town bag alone for a parked Pit run', async () => {
            const { setOut, leave } = setup(MOVED);
            await leave(parked(PIT_ID));
            expect(setOut).not.toHaveBeenCalled();
            await leave(parked('tiny-woods'));
            expect(setOut).toHaveBeenCalledExactlyOnceWith([{ itemKey: 'reviver_seed', count: 4 }]);
        });
    });

    describe('bag limits off', () => {
        useBagLimits(false);

        it('setting out moves nothing', async () => {
            const { setOut, leave } = setup(MOVED);
            await leave();
            expect(setOut).not.toHaveBeenCalled();
        });
    });
});
