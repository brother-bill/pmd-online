import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TutorialRewardService } from './tutorial-reward.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TUTORIAL_REWARD } from '../config/tutorial.config';
import { tiersCrossed } from '../../../shared/lib/dungeon/progression';

function setup() {
    const grant = vi.fn(async () => 'bag');
    const claimStoryReward = vi.fn(async () => ({ claimed: true, crossed: tiersCrossed(0, TUTORIAL_REWARD.rp) }));
    TestBed.configureTestingModule({ providers: [
        { provide: ItemGrantService, useValue: { grant } },
        { provide: SaveService, useValue: { claimStoryReward } },
    ] });
    return { service: TestBed.inject(TutorialRewardService), grant, claimStoryReward };
}

afterEach(() => TestBed.resetTestingModule());

describe('TutorialRewardService', () => {
    it('pays under the receipts the square always used, and reports the ranks crossed', async () => {
        const { service, grant, claimStoryReward } = setup();
        expect(await service.pay(() => true)).toEqual(tiersCrossed(0, TUTORIAL_REWARD.rp));
        expect(grant.mock.calls).toEqual(TUTORIAL_REWARD.materials.map(material => [
            { id: `story:act1.tutorial:${material.itemId}`, ...material },
        ]));
        expect(claimStoryReward).toHaveBeenCalledExactlyOnceWith('tutorial-reward-paid', TUTORIAL_REWARD.money, TUTORIAL_REWARD.rp);
        expect(claimStoryReward.mock.invocationCallOrder[0]).toBeGreaterThan(grant.mock.invocationCallOrder.at(-1)!);
    });

    it('stops before the claim, and answers null, once the caller has gone', async () => {
        const { service, grant, claimStoryReward } = setup();
        let alive = true;
        grant.mockImplementationOnce(async () => { alive = false; return 'bag'; });
        expect(await service.pay(() => alive)).toBeNull();
        expect(grant).toHaveBeenCalledOnce();
        expect(claimStoryReward).not.toHaveBeenCalled();
    });
});
