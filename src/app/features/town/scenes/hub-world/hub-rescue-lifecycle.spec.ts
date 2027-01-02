import { Subject } from 'rxjs';
import { esInstant } from '../../../../../testing/es-pack';
import { HubWorldScene } from './hub-world.scene';
import type { CollapseLosses } from '../../../../core/services/save/collapse-hands';
import type { PmdRunState } from '../../../../core/services/database/database.service';

const state = { id: 'run', dungeonId: 'tiny-woods', rescueJobId: 42, status: 'awaiting-rescue',
    inventory: [{ itemKey: 'oran_berry', count: 4 }], rescueRewardItem: 'joy_seed', money: 100 } as PmdRunState;

describe('hub rescue lifecycle', () => {
    it('keeps unavailable SOS state and loot available for retry', async () => {
        const settleCollapse = vi.fn();
        const scene = { gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [] }, settleCollapse } as unknown as HubWorldScene;
        expect(await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state)).toBe('waiting');
        expect(settleCollapse).not.toHaveBeenCalled();
    });
    it('delegates cancelled collapse settlement to the durable save owner', async () => {
        const settleFrozenCollapse = vi.fn().mockResolvedValue(true);
        const confirm = vi.fn(async () => true);
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, scene: { isActive: () => true }, auth: { accountVersion: 1 }, save: { settleFrozenCollapse },
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [{ id: 42, status: 'cancelled' }] }, rescueCodes: { finishAllClear: async () => 'none' },
            dialogService: { confirm },
            trans: { instant: (key: string) => key },
        }) as HubWorldScene;
        expect(await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state)).toBe('expired');
        // Withdrawn is said as withdrawn, and the offer that came back is named.
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.rescue.ended.withdrawn-title',
            body: 'story.rescue.ended.withdrawn-body story.rescue.ended.offer-back',
        }));
        expect(settleFrozenCollapse).toHaveBeenCalledWith(state, expect.any(Function), expect.any(Function));
        const ownsAccount = settleFrozenCollapse.mock.calls[0][1] as () => boolean;
        expect(ownsAccount()).toBe(true);
        Object.assign(scene, { auth: { accountVersion: 2 } });
        expect(ownsAccount()).toBe(false);
    });

    it('names what the collapse took from the team\'s hands, between what it cost and the offer that came back', async () => {
        const confirm = vi.fn(async (_data: { body: string }) => true);
        const settleFrozenCollapse = async (_state: PmdRunState, _owned: () => boolean, onTaken: (losses: CollapseLosses) => void) => {
            onTaken({ hands: [{ itemId: 'power_band', name: 'Biscuit' }], fusions: [] });
            return true;
        };
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, scene: { isActive: () => true }, auth: { accountVersion: 1 }, save: { settleFrozenCollapse },
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [{ id: 42, status: 'expired' }] }, rescueCodes: { finishAllClear: async () => 'none' },
            dialogService: { confirm }, trans: { instant: (key: string) => key },
        }) as HubWorldScene;
        await HubWorldScene.prototype['resolveRescueStatus'].call(scene, state);
        expect(confirm.mock.calls[0][0].body)
            .toBe('story.rescue.ended.expired-body story.rescue.ended.held-lost story.rescue.ended.offer-back');
    });

    it('names the offer that came back in Spanish for a Spanish player', async () => {
        const confirm = vi.fn(async (_data: { body: string }) => true);
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, scene: { isActive: () => true }, auth: { accountVersion: 1 },
            save: { settleFrozenCollapse: async () => true },
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [{ id: 42, status: 'cancelled' }] }, rescueCodes: { finishAllClear: async () => 'none' },
            dialogService: { confirm },
            trans: { instant: esInstant },
        }) as HubWorldScene;
        await HubWorldScene.prototype['resolveRescueStatus'].call(scene, { ...state, rescueRewardItem: 'oran_berry' });
        expect(confirm.mock.calls[0][0].body).toContain('Baya Aranja');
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
            run: { isActive: () => false }, awaitRejoinFollow: async () => {}, rescueOffers: { reconcile: async () => {} },
            db: { listRunStates: async () => [state], clearRunState }, save: { mutateProfile, bankToStorage: vi.fn(), holdSosWallets: async () => {} },
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => { await gate; return [{ id: 42, status: 'cancelled' }]; } },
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

    it.each(['visit', 'account'] as const)('starts a new %s review while the old database read is pending', async change => {
        let releaseOld!: () => void;
        const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
        let releaseNew!: () => void;
        const newGate = new Promise<void>(resolve => { releaseNew = resolve; });
        let account = 1;
        const listRunStates = vi.fn()
            .mockImplementationOnce(async () => { await oldGate; return []; })
            .mockImplementationOnce(async () => { await newGate; return []; });
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: { get accountVersion() { return account; } }, scene: { isActive: () => true },
            run: { isActive: () => false }, awaitRejoinFollow: async () => {}, rescueOffers: { reconcile: async () => {} }, db: { listRunStates },
        }) as HubWorldScene;
        const old = HubWorldScene.prototype['resolveFrozenRun'].call(scene);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (change === 'visit') Object.assign(scene, { hubVisitId: 2 }); else account++;
        const next = HubWorldScene.prototype['resolveFrozenRun'].call(scene);
        await new Promise(resolve => setTimeout(resolve, 0));
        try {
            expect(listRunStates).toHaveBeenCalledTimes(2);
            releaseOld(); await old;
            expect(HubWorldScene.prototype['resolveFrozenRun'].call(scene)).toBe(next);
        } finally { releaseOld(); releaseNew(); await Promise.all([old, next]); }
    });


    it.each(['visit', 'account'] as const)('keeps a replacement %s review owned while the old dialog settles', async change => {
        const dialogs = [new Subject<undefined>(), new Subject<undefined>()];
        let account = 1;
        const open = vi.fn().mockReturnValueOnce({ closed: dialogs[0] }).mockReturnValueOnce({ closed: dialogs[1] });
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: { get accountVersion() { return account; } }, scene: { isActive: () => true },
            run: { isActive: () => false }, awaitRejoinFollow: async () => {}, rescueOffers: { reconcile: async () => {} },
            db: { listRunStates: async () => [{ ...state, status: 'active' }] }, dialogService: { open },
        }) as HubWorldScene;
        const old = HubWorldScene.prototype['resolveFrozenRun'].call(scene);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (change === 'visit') Object.assign(scene, { hubVisitId: 2 }); else account++;
        const next = HubWorldScene.prototype['resolveFrozenRun'].call(scene);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(open).toHaveBeenCalledTimes(2);
        dialogs[0].next(undefined); await old;
        expect(HubWorldScene.prototype['resolveFrozenRun'].call(scene)).toBe(next);
        dialogs[1].next(undefined); await next;
    });

});
