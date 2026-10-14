import { TestBed } from '@angular/core/testing';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

describe('posting an SOS keeps the satchel', () => {
    it('never opens the item picker or consumes storage and freezes a null reward', async () => {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
        const post = vi.fn().mockResolvedValue({ id: 42 });
        const saveRunState = vi.fn();
        const consumeFromStorage = vi.fn();
        const open = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => true }, dungeonTurnStore: store,
            dialogService: { confirm: async () => true, open },
            run: { runSeed: () => 123, restedBellyBonus: () => 0 },
            rescue: { post }, db: { saveRunState },
            saveService: { getProfile: async () => ({ teamName: 'Team' }), consumeFromStorage },
            snapshotPartyVitals: () => [],
        }) as DungeonScene;
        expect(await DungeonScene.prototype['maybePostRescue'].call(scene, DUNGEON_REGISTRY[0])).toBe(true);
        expect(open).not.toHaveBeenCalled();
        expect(consumeFromStorage).not.toHaveBeenCalled();
        expect(post.mock.calls[0][0]).not.toHaveProperty('rewardItemId');
        expect(saveRunState).toHaveBeenCalledWith(expect.objectContaining({ inventory: [{ itemKey: 'oran_berry', count: 3 }], rescueRewardItem: null, rescueJobId: 42 }));
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 3 }]);
    });
});
