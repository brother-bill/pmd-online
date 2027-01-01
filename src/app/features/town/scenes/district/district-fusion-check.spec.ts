import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
import { DistrictScene } from './district.scene';

/**
 * A fusion that is no longer true ends on the way into town (doc 113 §4), but
 * never over a roster that is only part of what another device changed: a
 * partner still on its way would read as gone.
 */
function enter(whole: boolean, endFalseFusions = vi.fn(async () => 1)) {
    const reported = vi.fn();
    const scene = Object.assign(Object.create(DistrictScene.prototype), {
        rosterRows: { whole: () => whole }, save: { endFalseFusions }, crashReports: { reportRejection: (where: string) => () => reported(where) },
    });
    const done = (DistrictScene.prototype as unknown as Record<string, () => Promise<void>>)['endFalseFusionsAtEntry'].call(scene);
    return { done, endFalseFusions, reported };
}

describe('the fusion check on the way into town', () => {
    it('runs over a whole roster', async () => {
        const { done, endFalseFusions } = enter(true);
        await done;
        expect(endFalseFusions).toHaveBeenCalledTimes(1);
    });

    it('waits while a sync is only part of the way in', async () => {
        const { done, endFalseFusions } = enter(false);
        await done;
        expect(endFalseFusions).not.toHaveBeenCalled();
    });

    it('never keeps the player out of town', async () => {
        const { done, reported } = enter(true, vi.fn(() => Promise.reject(new Error('disk'))));
        await expect(done).resolves.toBeUndefined();
        expect(reported).toHaveBeenCalledWith('district/end-false-fusions');
    });
});
