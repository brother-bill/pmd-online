import { HubWorldScene } from './hub-world.scene';
import { rescueJobToMission } from '../../../dungeon/services/rescue.service';
import type { RescueJob } from '../../../dungeon/services/rescue.service';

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
    const run = (HubWorldScene.prototype as unknown as Record<string, (id: string) => Promise<{ seed: number; startJobId: number | null } | null>>)['claimedRescueSeed'];
    return { seed: run.call(scene, dungeonId), listOpen };
}

describe("a claimed rescue replays the fallen team's seed", () => {
    it('reads the seed off my live claim, and names it for the set-out signal', async () => {
        const h = seedFor([job()], []);
        expect(await h.seed).toEqual({ seed: 987654, startJobId: 42 });
        expect(h.listOpen).not.toHaveBeenCalled();
    });

    // `pmdStartRescue` once per claim: a claim that already set out (a
    // second entry after a faint) replays the seed and sends nothing.
    it('names no set-out signal for a claim that already started', async () => {
        expect(await seedFor([job({ startedAt: '2026-11-10T01:00:00Z' })], []).seed).toEqual({ seed: 987654, startJobId: null });
    });

    // api-time #552: a claim past its 6 hours is cleared off `mine`, and the
    // job goes back on the board. The rescuer still walks the same floors.
    it('finds a lapsed claim on the open board', async () => {
        const h = seedFor([], [job({ id: 7, seed: '1' }), job({ status: 'open' })]);
        // No live claim, so nothing to start: reaching the marker offers the claim again.
        expect(await h.seed).toEqual({ seed: 987654, startJobId: null });
    });

    it('has no seed when the job is gone, or for another dungeon', async () => {
        expect(await seedFor([], [job({ id: 7 })]).seed).toBeNull();
        expect(await seedFor([job()], [job()], 'mt-steel').seed).toBeNull();
    });
});

describe('setting out on a claimed rescue (pmdStartRescue)', () => {
    function launch(claim: { seed: number; startJobId: number | null } | null, start = vi.fn(async () => ({ kind: 'unsupported' as const }))) {
        const startRun = vi.fn();
        const changeScene = vi.fn(async () => undefined);
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            pendingSosState: async () => null,
            db: { listRunStates: async () => [] },
            claimedRescueSeed: async () => claim,
            run: { startRun, rerollFloorContents: vi.fn(), applyStoryDescent: vi.fn() },
            storyDirector: { bossBeatAt: async () => null },
            session: { isActive: () => false },
            rescue: { start },
            crashReports: { reportRejection: () => () => undefined },
            changeScene,
        });
        const run = (HubWorldScene.prototype as unknown as Record<string, (def: { id: string }) => Promise<void>>)['launchRun'];
        return { done: run.call(hub, { id: 'tiny-woods' }), start, startRun, changeScene };
    }

    it('signals once, on the claimed job, and enters whatever the answer (a 404 included)', async () => {
        const h = launch({ seed: 987654, startJobId: 42 });
        await h.done;
        expect(h.start).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, 987654);
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('sends nothing for an ordinary run, a code rescue or a claim already started', async () => {
        for (const claim of [null, { seed: 5, startJobId: null }]) {
            const h = launch(claim);
            await h.done;
            expect(h.start).not.toHaveBeenCalled();
            expect(h.changeScene).toHaveBeenCalledOnce();
        }
    });
});
