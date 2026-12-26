import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import { OwnLookService } from './own-look.service';

/**
 * Edit look's saves (#4561): through `AppearanceService.set`, one at a time,
 * the newest waiting look only, and the cloud save marked dirty after each.
 */
function setup() {
    const writes: { rosterId: string; ids: readonly string[]; done: (ok: boolean) => void }[] = [];
    const set = vi.fn(
        (rosterId: string, ids: readonly string[]) =>
            new Promise<string[]>((resolve, reject) =>
                writes.push({ rosterId, ids, done: ok => (ok ? resolve([...ids]) : reject(new Error('db closed'))) }),
            ),
    );
    // Edit look never writes a nudge: `setLook` is there so a call to it would show.
    const setLook = vi.fn();
    const markDirty = vi.fn();
    const load = vi.fn(async () => new Set(['top-hat']));
    TestBed.configureTestingModule({
        providers: [
            { provide: AppearanceService, useValue: { set, setLook } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: WardrobeOwnershipService, useValue: { load } },
        ],
    });
    return { looks: TestBed.inject(OwnLookService), set, setLook, markDirty, load, writes };
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('OwnLookService', () => {
    it('reads what the player owns from the save, and asks for the player card first', async () => {
        const h = setup();
        expect(await h.looks.owned()).toEqual(new Set(['top-hat']));
        expect(h.load).toHaveBeenCalledExactlyOnceWith({ askCard: true });
    });

    it('saves through the cosmetics service and marks the cloud save dirty', async () => {
        const h = setup();
        const saved = h.looks.wear('r1', ['straw-hat']);
        expect(h.set).toHaveBeenCalledWith('r1', ['straw-hat']);
        h.writes[0].done(true);
        expect(await saved).toBe(true);
        expect(h.markDirty).toHaveBeenCalledOnce();
    });

    it('leaves the saved nudge alone: ids only, through set, which keeps each worn slot\'s nudge (parent #7316)', async () => {
        const h = setup();
        const saved = h.looks.wear('r1', ['ribbon-hat', 'gold-pendant']);
        expect(h.set).toHaveBeenCalledOnce();
        expect(h.set.mock.calls[0]).toEqual(['r1', ['ribbon-hat', 'gold-pendant']]);
        h.writes[0].done(true);
        expect(await saved).toBe(true);
        expect(h.setLook).not.toHaveBeenCalled();
    });

    it('one write at a time, and only the newest look that waited is written', async () => {
        const h = setup();
        const first = h.looks.wear('r1', ['straw-hat']);
        const second = h.looks.wear('r1', ['top-hat']);
        const third = h.looks.wear('r1', []);
        expect(h.set).toHaveBeenCalledOnce();
        h.writes[0].done(true);
        await flush();
        expect(h.set).toHaveBeenCalledTimes(2);
        expect(h.set).toHaveBeenLastCalledWith('r1', []);
        h.writes[1].done(true);
        expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
        expect(h.markDirty).toHaveBeenCalledTimes(2);
    });

    it('a failed write resolves false, marks nothing, and the next look still goes', async () => {
        const h = setup();
        const failed = h.looks.wear('r1', ['straw-hat']);
        h.writes[0].done(false);
        expect(await failed).toBe(false);
        expect(h.markDirty).not.toHaveBeenCalled();
        const next = h.looks.wear('r1', ['top-hat']);
        h.writes[1].done(true);
        expect(await next).toBe(true);
    });

    it('settled() waits for every look asked for, one that fails included, and is there at once with none', async () => {
        const h = setup();
        await h.looks.settled();
        void h.looks.wear('r1', ['straw-hat']);
        void h.looks.wear('r1', ['top-hat']);
        let settled = false;
        const wait = h.looks.settled().then(() => (settled = true));
        h.writes[0].done(true);
        await flush();
        expect(settled).toBe(false);
        h.writes[1].done(false);
        await wait;
        expect(h.writes).toHaveLength(2);
        // …and the queue still runs after it.
        const next = h.looks.wear('r1', []);
        h.writes[2].done(true);
        expect(await next).toBe(true);
        await h.looks.settled();
    });

    it('never folds one leader\'s look into another\'s', async () => {
        const h = setup();
        void h.looks.wear('r1', ['straw-hat']);
        void h.looks.wear('r1', ['top-hat']);
        void h.looks.wear('r2', ['monocle']);
        h.writes[0].done(true);
        await flush();
        h.writes[1].done(true);
        await flush();
        expect(h.set.mock.calls.map(call => call[0])).toEqual(['r1', 'r1', 'r2']);
        expect(h.set.mock.calls[1][1]).toEqual(['top-hat']);
    });
});
