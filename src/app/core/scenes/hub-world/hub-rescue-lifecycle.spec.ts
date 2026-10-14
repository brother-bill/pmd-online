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
            hubVisitId: 1, auth: { accountVersion: 1 }, scene: { isActive: () => true },
            db: { clearRunState, listRunStates: async () => [state] }, rescue: { listMine: async () => [{ id: 42, status: 'cancelled' }] },
            dialogService: { confirm: async () => true },
        }) as HubWorldScene;
        expect(await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state)).toBe('expired');
        expect(money).toBeLessThan(200);
        expect(bankToStorage).toHaveBeenCalledWith('oran_berry', 2);
        expect(bankToStorage).toHaveBeenCalledWith('joy_seed', 1);
        expect(clearRunState).toHaveBeenCalledExactlyOnceWith('tiny-woods');
    });

    it.each(['account', 'visit', 'shutdown'] as const)('retires a pending review before writes after %s replacement', async change => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let account = 1;
        let active = true;
        const mutateProfile = vi.fn();
        const clearRunState = vi.fn();
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: { get accountVersion() { return account; } }, scene: { isActive: () => active },
            run: { isActive: () => false }, awaitRejoinFollow: async () => {},
            db: { listRunStates: async () => [state], clearRunState }, save: { mutateProfile, bankToStorage: vi.fn() },
            rescue: { listMine: async () => { await gate; return [{ id: 42, status: 'cancelled' }]; } },
            dialogService: { confirm: async () => true },
        }) as HubWorldScene;
        const review = HubWorldScene.prototype['resolveFrozenRun'].call(scene);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (change === 'account') account++;
        else if (change === 'visit') Object.assign(scene, { hubVisitId: 2 });
        else active = false;
        release(); await review;
        expect(mutateProfile).not.toHaveBeenCalled();
        expect(clearRunState).not.toHaveBeenCalled();
    });

    it('does not refund or clear a replacement account after the monetary await', async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let account = 1;
        const bankToStorage = vi.fn();
        const clearRunState = vi.fn();
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: { get accountVersion() { return account; } }, scene: { isActive: () => true },
            db: { listRunStates: async () => [state], clearRunState },
            save: { mutateProfile: async (mutate: (profile: { money: number }) => { patch: { money?: number }; result: number }) => {
                await gate;
                expect(mutate({ money: 200 })).toEqual({ patch: {}, result: 0 });
            }, bankToStorage },
        }) as HubWorldScene;
        const settlement = HubWorldScene.prototype['settleCollapse'].call(scene, state);
        await new Promise(resolve => setTimeout(resolve, 0));
        account++; release();
        expect(await settlement).toBe(false);
        expect(bankToStorage).not.toHaveBeenCalled();
        expect(clearRunState).not.toHaveBeenCalled();
    });
});
