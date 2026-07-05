import {
    RESCUE_REWARD_RP,
    rescueJobIdFrom,
    rescueJobToMission,
    rescueMissionId,
} from './rescue.service';
import type { RescueJob } from './rescue.service';

const job = (overrides: Partial<RescueJob> = {}): RescueJob => ({
    id: 42,
    dungeonId: 'miracle-sea',
    dungeonIndex: 32,
    floor: 3,
    seed: '123456789',
    teamName: 'Team Poképals',
    leaderSpecies: 'Pikachu',
    status: 'open',
    createdAt: '2026-07-04T00:00:00.000Z',
    ...overrides,
});

describe('rescue mission mapping (doc 05 §4)', () => {
    it('round-trips the job id through the mission id', () => {
        expect(rescueMissionId(42)).toBe('player-rescue-42');
        expect(rescueJobIdFrom('player-rescue-42')).toBe(42);
        expect(rescueJobIdFrom('daily-2026-07-04-3')).toBeNull();
        expect(rescueJobIdFrom('player-rescue-nope')).toBeNull();
    });

    it('maps a job onto the shared mission runtime', () => {
        const mission = rescueJobToMission(job());
        expect(mission.kind).toBe('player-rescue');
        expect(mission.type).toBe('rescue');
        expect(mission.dungeonId).toBe('miracle-sea');
        expect(mission.targetFloor).toBe(3);
        expect(mission.client).toBe('Team Poképals');
        // target doubles as the fallen-team marker sprite in-dungeon
        expect(mission.target).toBe('Pikachu');
        expect(mission.reward.rp).toBe(RESCUE_REWARD_RP);
        expect(mission.reward.money).toBe(0);
    });

    it('clamps boss-floor collapses onto the last regular floor', () => {
        expect(rescueJobToMission(job({ floor: 6 })).targetFloor).toBe(5);
    });

    it('bands difficulty by unlock index', () => {
        expect(rescueJobToMission(job({ dungeonIndex: 1 })).difficulty).toBe(1);
        expect(rescueJobToMission(job({ dungeonIndex: 104 })).difficulty).toBe(5);
    });
});
