import { describe, expect, it, vi } from 'vitest';
import type { AccessoryFit } from '@singularity/pmd-contracts';

import { parseAccessoryLook } from '../../../../shared/config/accessories.config';
import { DistrictScene } from './district.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';

/**
 * The player's own look above ground (parent #7316): the leader's saved
 * look, nudges and all, dresses the walker and goes out in presence. Driven
 * through the real `DistrictScene.applyLeaderAppearance` on a prototype
 * stand-in (`district-peer-card.spec.ts` does the same), so the bind and the
 * wire string are the shipped code. `HubWorldScene` extends `DistrictScene`
 * and does not override it, so the square is covered by the same method.
 */

type Apply = (ids: string[], fit: AccessoryFit) => void;

function standIn() {
    const setAccessories = vi.fn((ids: readonly string[]) => [...ids]);
    const updateLocalStatus = vi.fn();
    const release = vi.fn();
    const binds: { rosterId: string; apply: Apply }[] = [];
    const bind = vi.fn(async (_scene: unknown, rosterId: string, apply: Apply) => {
        binds.push({ rosterId, apply });
        return release;
    });
    const scene = Object.assign(Object.create(DistrictScene.prototype), {
        player: { driver: { setAccessories } },
        session: { updateLocalStatus },
        appearance: { bind },
    });
    const applyLeaderAppearance = (leader?: { id: string }) =>
        (Reflect.get(DistrictScene.prototype, 'applyLeaderAppearance') as (leader?: unknown) => Promise<void>).call(scene, leader);
    return { scene, setAccessories, updateLocalStatus, release, binds, bind, applyLeaderAppearance };
}

const HAT_NUDGE = { x: 2, y: -1, rotation: 15, layer: 'behind' } as const;

describe('the leader\'s own look in town (parent #7316)', () => {
    it('dresses the walker in the saved nudges and sends them in presence', async () => {
        const h = standIn();
        await h.applyLeaderAppearance({ id: 'leader-1' });
        expect(h.bind).toHaveBeenCalledOnce();
        expect(h.binds[0].rosterId).toBe('leader-1');

        h.binds[0].apply(['straw-hat', 'gold-pendant'], { hat: HAT_NUDGE });
        expect(h.setAccessories).toHaveBeenLastCalledWith(['straw-hat', 'gold-pendant'], { hat: HAT_NUDGE });
        expect(h.updateLocalStatus).toHaveBeenLastCalledWith({ accessories: 'straw-hat,gold-pendant,hat_2_-1_b_r15' });
        // What a peer reads back is what the walker wears.
        const sent = h.updateLocalStatus.mock.lastCall?.[0] as { accessories: string };
        expect(parseAccessoryLook(sent.accessories)).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit: { hat: HAT_NUDGE } });
    });

    it('a look with no nudge sends the legacy string', async () => {
        const h = standIn();
        await h.applyLeaderAppearance({ id: 'leader-1' });
        h.binds[0].apply(['straw-hat'], {});
        expect(h.setAccessories).toHaveBeenLastCalledWith(['straw-hat'], {});
        expect(h.updateLocalStatus).toHaveBeenLastCalledWith({ accessories: 'straw-hat' });
    });

    it('sends no nudge for a slot nothing is worn in', async () => {
        const h = standIn();
        await h.applyLeaderAppearance({ id: 'leader-1' });
        h.binds[0].apply(['gold-pendant'], { hat: HAT_NUDGE });
        expect(h.updateLocalStatus).toHaveBeenLastCalledWith({ accessories: 'gold-pendant' });
    });

    it('a live wardrobe change re-dresses and re-sends', async () => {
        const h = standIn();
        await h.applyLeaderAppearance({ id: 'leader-1' });
        h.binds[0].apply(['straw-hat'], {});
        h.binds[0].apply(['straw-hat'], { hat: { x: 0, y: 4, rotation: 0, layer: 'auto' } });
        expect(h.setAccessories).toHaveBeenCalledTimes(2);
        expect(h.updateLocalStatus).toHaveBeenLastCalledWith({ accessories: 'straw-hat,hat_0_4' });
    });

    it('no leader: the walker is bare and presence says so, with no bind', async () => {
        const h = standIn();
        await h.applyLeaderAppearance(undefined);
        expect(h.bind).not.toHaveBeenCalled();
        expect(h.setAccessories).toHaveBeenCalledExactlyOnceWith([]);
        expect(h.updateLocalStatus).toHaveBeenCalledExactlyOnceWith({ accessories: '' });
    });

    it('a new leader releases the last bind', async () => {
        const h = standIn();
        await h.applyLeaderAppearance({ id: 'leader-1' });
        await h.applyLeaderAppearance({ id: 'leader-2' });
        expect(h.release).toHaveBeenCalledOnce();
        expect(h.binds.map(bound => bound.rosterId)).toEqual(['leader-1', 'leader-2']);
    });

    it('the square takes the same bind (HubWorldScene does not override it)', () => {
        expect(Reflect.get(HubWorldScene.prototype, 'applyLeaderAppearance')).toBe(
            Reflect.get(DistrictScene.prototype, 'applyLeaderAppearance'),
        );
    });
});
