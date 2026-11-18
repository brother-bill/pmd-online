import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import type { RescuePostResult } from '../services/rescue.service';

describe('posting an SOS keeps the satchel', () => {
    it('never opens the item picker or consumes storage and freezes a null reward', async () => {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
        const post = vi.fn().mockResolvedValue({ kind: 'posted', job: { id: 42 } });
        const saveRunState = vi.fn();
        const consumeFromStorage = vi.fn();
        const open = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => true }, dungeonTurnStore: store, nameText: (key: string) => key,
            dialogService: { confirm: async () => true, open },
            run: { runSeed: () => 123, restedBellyBonus: () => 0, cafeMealOn: () => null },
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

    // api-time #552: 3 live calls or 10 a day answers 409 rescue-post-limit.
    // The run still freezes, as a code, and the code dialog says WHY the
    // board refused rather than claiming it could not be reached.
    it.each([
        [{ kind: 'post-limit' }, 'story.rescue.post-limit'],
        [{ kind: 'unavailable' }, "The board couldn't be reached"],
    ] as [RescuePostResult, string][])('freezes a %o post as a code and says why', async (posted, body) => {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
        const saveRunState = vi.fn();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => true }, dungeonTurnStore: store, nameText: (key: string) => key,
            dialogService: { confirm: async () => true, open },
            run: { runSeed: () => 123, restedBellyBonus: () => 0, cafeMealOn: () => null },
            rescue: { post: vi.fn().mockResolvedValue(posted) }, db: { saveRunState },
            saveService: { getProfile: async () => ({ teamName: 'Team' }) },
            rescueCodes: { sosCodeFor: () => 'SOSCODE' },
            trans: { instant: (key: string) => key },
            dungeonState: { getLootedTiles: () => [] },
            turnEngine: { getTurnsOnFloor: () => 0 },
            snapshotPartyVitals: () => [],
        }) as DungeonScene;
        expect(await DungeonScene.prototype['maybePostRescue'].call(scene, DUNGEON_REGISTRY[0])).toBe(true);
        expect(saveRunState).toHaveBeenCalledWith(expect.objectContaining({ rescueJobId: null, rescueCode: 'SOSCODE' }));
        const data = (open.mock.calls[0] as unknown as [unknown, { data: { show: { body: string } } }])[1].data;
        expect(data.show.body).toContain(body);
    });
});
