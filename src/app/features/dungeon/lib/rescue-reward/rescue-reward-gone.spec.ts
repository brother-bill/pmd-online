import { describe, expect, it } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import {
    rescueCodeMissionId,
    rescueJobToMission,
    type RescueJob,
} from '../../services/rescue.service';
import type { RunMission } from '../../../../shared/lib/mission-ledger/run-missions';
import { rescueRewardGone, rescuesToRecheck } from './rescue-reward-gone';

/**
 * One rule for "another rescuer already took this shared SOS's reward item"
 * (#6019): the dungeon entrance (#6297) and each stairs of the run read it.
 */

const job = (extra: Partial<RescueJob> = {}): RescueJob => ({
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 3, seed: '987654',
    teamName: 'Team Fallen', leaderSpecies: 'Pikachu', status: 'claimed',
    createdAt: '2026-12-10T00:00:00Z', ...extra,
});

/** The mission as accepted, while the reward item was still there. */
const carried = rescueJobToMission(job());
const pointsOnly = rescueJobToMission(job({ rewardClaimed: true }));

interface Doc { status: string }
const own = (mission: Mission, status = 'accepted'): RunMission<Doc> => ({ mission, doc: { status } });

describe('rescueRewardGone', () => {
    it('is gone when the carried mission still promises an item and the job says it was taken', () => {
        expect(carried.reward.item).toBeTruthy();
        expect(rescueRewardGone(carried, job({ rewardClaimed: true }))).toBe(true);
    });

    it('is not gone while the job says the reward is still there', () => {
        expect(rescueRewardGone(carried, job({ rewardClaimed: false }))).toBe(false);
    });

    it('is not gone when an older server sends no rewardClaimed at all', () => {
        expect(rescueRewardGone(carried, job())).toBe(false);
    });

    it('is not gone for a mission that already pays points only', () => {
        expect(pointsOnly.reward.item).toBeUndefined();
        expect(rescueRewardGone(pointsOnly, job({ rewardClaimed: true }))).toBe(false);
    });

    it('is not gone with no carried mission', () => {
        expect(rescueRewardGone(undefined, job({ rewardClaimed: true }))).toBe(false);
    });
});

describe('rescuesToRecheck', () => {
    it("picks this device's accepted board rescue in this dungeon, with its job id", () => {
        const entry = own(carried);
        expect(rescuesToRecheck([entry], 'tiny-woods', new Set())).toEqual([{ entry, jobId: 42 }]);
    });

    it('never checks a code rescue: it has no server', () => {
        const code = { ...carried, id: rescueCodeMissionId('ABCDEFGHJKLMNPQRSTUV') };
        expect(rescuesToRecheck([own(code)], 'tiny-woods', new Set())).toEqual([]);
    });

    it("never checks a teammate's rescue: its owner reads it", () => {
        expect(rescuesToRecheck([{ mission: carried, doc: null }], 'tiny-woods', new Set())).toEqual([]);
    });

    it('skips a points-only rescue, one already found gone this run, another dungeon and a settled one', () => {
        expect(rescuesToRecheck([own(pointsOnly)], 'tiny-woods', new Set())).toEqual([]);
        expect(rescuesToRecheck([own(carried)], 'tiny-woods', new Set([carried.id]))).toEqual([]);
        expect(rescuesToRecheck([own(carried)], 'thunderwave-cave', new Set())).toEqual([]);
        expect(rescuesToRecheck([own(carried)], undefined, new Set())).toEqual([]);
        expect(rescuesToRecheck([own(carried, 'completed')], 'tiny-woods', new Set())).toEqual([]);
    });

    it('skips a request that is not a rescue', () => {
        const delivery: Mission = { ...carried, id: 'daily-delivery', kind: 'daily', type: 'deliver-item' };
        expect(rescuesToRecheck([own(delivery)], 'tiny-woods', new Set())).toEqual([]);
    });
});
