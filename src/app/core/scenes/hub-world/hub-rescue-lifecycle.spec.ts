import { HubWorldScene } from './hub-world.scene';
import type { PmdRunState } from '../../services/database/database.service';

const state = { id: 'run', dungeonId: 'tiny-woods', rescueJobId: 42, status: 'awaiting-rescue',
    inventory: [{ itemKey: 'oran_berry', count: 4 }], rescueRewardItem: 'joy_seed', money: 100 } as PmdRunState;

describe('hub rescue lifecycle', () => {
    it('keeps unavailable SOS state and loot available for retry', async () => {
        const settleCollapse = vi.fn();
        const scene = { rescue: { listMine: async () => [] }, settleCollapse } as unknown as HubWorldScene;
        expect(await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state)).toBe('waiting');
        expect(settleCollapse).not.toHaveBeenCalled();
    });
    it('settles a cancelled SOS using the existing penalty and legacy attached-item refund', async () => {
        let money = 200;
        const bankToStorage = vi.fn();
        const clearRunState = vi.fn();
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            save: { mutateProfile: async (mutate: (current: { money: number }) => { patch: { money?: number } }) => {
                money = mutate({ money }).patch.money ?? money;
            }, bankToStorage },
            db: { clearRunState }, rescue: { listMine: async () => [{ id: 42, status: 'cancelled' }] },
            dialogService: { confirm: async () => true },
        }) as HubWorldScene;
        expect(await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state)).toBe('expired');
        expect(money).toBeLessThan(200);
        expect(bankToStorage).toHaveBeenCalledWith('oran_berry', 2);
        expect(bankToStorage).toHaveBeenCalledWith('joy_seed', 1);
        expect(clearRunState).toHaveBeenCalledExactlyOnceWith('tiny-woods');
    });
});
