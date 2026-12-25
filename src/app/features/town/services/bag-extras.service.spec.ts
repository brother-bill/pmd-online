import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService, type MovedExtra } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BagExtrasDialogComponent } from '../ui/dialog/bag-extras-dialog/bag-extras-dialog.component';
import { BagExtrasService } from './bag-extras.service';

const MOVED: MovedExtra[] = [{ itemId: 'reviver_seed', qty: 89, locked: 0 }, { itemId: 'oran_berry', qty: 4, locked: 1 }];

function setup(moved: MovedExtra[]) {
    const open = vi.fn(() => ({ closed: of(undefined) }));
    const markDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { moveBagExtrasToStorage: async () => moved } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: DialogService, useValue: { open } },
        ],
    });
    return { open, markDirty, arrive: (alive = true) => TestBed.inject(BagExtrasService).moveOnArrival(() => alive) };
}

describe('BagExtrasService', () => {
    it('one message lists everything that moved, and the save is sent', async () => {
        const { open, markDirty, arrive } = setup(MOVED);
        await arrive();
        expect(open).toHaveBeenCalledExactlyOnceWith(BagExtrasDialogComponent, { data: { moved: MOVED } });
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
});
