import { WORLD_ACTIONS } from '@singularity/pmd-contracts';
import { parsePlotDirty } from './parse';
import { PLOT_DIRTY_ACTION } from './protocol';

/**
 * `plotDirty` (doc 22 §6.4): a deed holder's "I saved" to the live host.
 * A party action only, inside Trystero's id cap, and validated like every
 * other channel before it reaches anything.
 */
describe('plotDirty', () => {
    it('is a party action inside the 12-byte id cap, and never a world one', () => {
        expect(new TextEncoder().encode(PLOT_DIRTY_ACTION).length).toBeLessThanOrEqual(12);
        for (const phase of Object.values(WORLD_ACTIONS)) expect(Object.keys(phase)).not.toContain(PLOT_DIRTY_ACTION);
    });

    it('takes a real slot and a version, and nothing else', () => {
        expect(parsePlotDirty({ slot: 2, version: 7 })).toEqual({ slot: 2, version: 7 });
        expect(parsePlotDirty({ slot: 0, version: 0, placed: ['ignored'] })).toEqual({ slot: 0, version: 0 });
    });

    it('drops anything a hostile peer could shape', () => {
        for (const raw of [
            null, 'plotDirty', [], {},
            { slot: 3, version: 1 }, { slot: -1, version: 1 }, { slot: 1.5, version: 1 },
            { slot: 1, version: -1 }, { slot: 1, version: Number.NaN }, { slot: 1, version: 2 ** 60 },
            { slot: '1', version: 1 },
        ]) {
            expect(parsePlotDirty(raw)).toBeNull();
        }
    });
});
