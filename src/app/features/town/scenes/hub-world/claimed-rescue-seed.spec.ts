import { HubWorldScene } from './hub-world.scene';
import { rescueJobToMission } from '../../../../core/services/rescue/rescue.service';
import type { RescueJob } from '../../../../core/services/rescue/rescue.service';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const job = (extra: Partial<RescueJob> = {}): RescueJob => ({
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '987654',
    teamName: 'Team Fallen', leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '2026-11-10T00:00:00Z', ...extra,
});

function seedFor(mine: RescueJob[], open: RescueJob[], dungeonId = 'tiny-woods') {
    const listOpen = vi.fn(async () => open);
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        save: { getMissions: async () => [{ id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(job()) }] },
        rescue: { listMine: async () => mine, listOpen },
        rescueCodes: { read: () => ({ ok: false }) },
    }) as HubWorldScene;
    const run = (HubWorldScene.prototype as unknown as Record<string, (id: string) => Promise<number | null>>)['claimedRescueSeed'];
    return { seed: run.call(scene, dungeonId), listOpen };
}

describe("a claimed rescue replays the fallen team's seed", () => {
    it('reads the seed off my live claim', async () => {
        const h = seedFor([job()], []);
        expect(await h.seed).toBe(987654);
        expect(h.listOpen).not.toHaveBeenCalled();
    });

    // api-time #552: a claim past its 6 hours is cleared off `mine`, and the
    // job goes back on the board. The rescuer still walks the same floors.
    it('finds a lapsed claim on the open board', async () => {
        const h = seedFor([], [job({ id: 7, seed: '1' }), job({ status: 'open' })]);
        expect(await h.seed).toBe(987654);
    });

    it('has no seed when the job is gone, or for another dungeon', async () => {
        expect(await seedFor([], [job({ id: 7 })]).seed).toBeNull();
        expect(await seedFor([job()], [job()], 'mt-steel').seed).toBeNull();
    });
});
