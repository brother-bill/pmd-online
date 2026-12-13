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

interface ClaimedSeed { seed: number; startJobId: number | null; rewardGone: boolean; job: RescueJob | null }

function seedFor(
    mine: RescueJob[],
    open: RescueJob[],
    dungeonId = 'tiny-woods',
    missions: { id: string; status: string; missionJson: unknown }[] = [
        { id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(job()) },
    ],
    read: () => unknown = () => ({ ok: false }),
) {
    const listOpen = vi.fn(async () => open);
    const listMine = vi.fn(async () => mine);
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        save: { getMissions: async () => missions },
        rescue: { listMine, listOpen },
        rescueCodes: { read },
    }) as HubWorldScene;
    const run = (HubWorldScene.prototype as unknown as Record<string, (id: string) => Promise<ClaimedSeed | null>>)['claimedRescueSeed'];
    return { seed: run.call(scene, dungeonId), listOpen, listMine };
}

/** The read without the job it returns, for the plain seed cases. */
const plain = async (seed: Promise<ClaimedSeed | null>) => {
    const value = await seed;
    if (!value) return value;
    const { job: _job, ...rest } = value;
    return rest;
};

describe("a claimed rescue replays the fallen team's seed", () => {
    it('reads the seed off my live claim, and names it for the set-out signal', async () => {
        const h = seedFor([job()], []);
        expect(await plain(h.seed)).toEqual({ seed: 987654, startJobId: 42, rewardGone: false });
        expect(h.listOpen).not.toHaveBeenCalled();
    });

    // `pmdStartRescue` once per claim: a claim that already set out (a
    // second entry after a faint) replays the seed and sends nothing.
    it('names no set-out signal for a claim that already started', async () => {
        expect(await plain(seedFor([job({ startedAt: '2026-11-10T01:00:00Z' })], []).seed))
            .toEqual({ seed: 987654, startJobId: null, rewardGone: false });
    });

    // api-time #552: a claim past its 6 hours is cleared off `mine`, and the
    // job goes back on the board. The rescuer still walks the same floors.
    it('finds a lapsed claim on the open board', async () => {
        const h = seedFor([], [job({ id: 7, seed: '1' }), job({ status: 'open' })]);
        // No live claim, so nothing to start: reaching the marker offers the claim again.
        expect(await plain(h.seed)).toEqual({ seed: 987654, startJobId: null, rewardGone: false });
    });

    it('has no seed when the job is gone, or for another dungeon', async () => {
        expect(await seedFor([], [job({ id: 7 })]).seed).toBeNull();
        expect(await seedFor([job()], [job()], 'mt-steel').seed).toBeNull();
    });
});

// A shared SOS pays its reward item to the first rescuer who finishes it
// (`rewardClaimed`). The rows `claimedRescueSeed` already reads carry that
// flag, so the entry knows before the run, with no request of its own.
describe('a carried rescue whose reward another rescuer took', () => {
    it('is rewardGone when the carried mission promises an item and the job says it was paid', async () => {
        const live = job({ rewardClaimed: true });
        const read = await seedFor([live], []).seed;
        expect(read).toEqual({ seed: 987654, startJobId: 42, rewardGone: true, job: live });
        // The job read back is what the mission is rebuilt from: points only.
        expect(rescueJobToMission(read!.job!).reward.item).toBeUndefined();
    });

    it('reads it off a lapsed claim on the open board too', async () => {
        expect((await seedFor([], [job({ status: 'open', rewardClaimed: true })]).seed)?.rewardGone).toBe(true);
    });

    it('is not rewardGone while the reward is there, or when the carried mission already pays points only', async () => {
        expect((await seedFor([job({ rewardClaimed: false })], []).seed)?.rewardGone).toBe(false);
        // An older server leaves the flag out: the reward is still there.
        expect((await seedFor([job()], []).seed)?.rewardGone).toBe(false);
        // Continued once already: the rewritten mission carries no item, so no second ask.
        const pointsOnly = [{ id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(job({ rewardClaimed: true })) }];
        expect((await seedFor([job({ rewardClaimed: true })], [], 'tiny-woods', pointsOnly).seed)?.rewardGone).toBe(false);
    });

    it('is never rewardGone for a rescue taken off a code, which has no server to ask', async () => {
        const code = [{ id: 'player-rescue-code-ABCDEFGH', status: 'accepted', missionJson: { dungeonId: 'tiny-woods', reward: { money: 0, rp: 10, item: 'joy_seed' } } }];
        const h = seedFor([job({ rewardClaimed: true })], [], 'tiny-woods', code, () => ({ ok: true, seed: 55, dungeon: { id: 'tiny-woods' } }));
        expect(await h.seed).toEqual({ seed: 55, startJobId: null, rewardGone: false, job: null });
        expect(h.listMine).not.toHaveBeenCalled();
    });
});

describe('setting out on a claimed rescue (pmdStartRescue)', () => {
    function launch(
        claim: ClaimedSeed | { seed: number; startJobId: number | null } | null,
        start = vi.fn(async () => ({ kind: 'unsupported' as const })),
        answer: string | undefined = undefined,
    ) {
        const startRun = vi.fn();
        const changeScene = vi.fn(async () => undefined);
        const sayStory = vi.fn(async () => (answer === undefined ? {} : { 'rescue-reward-gone': answer }));
        const refreshAcceptedMission = vi.fn(async () => true);
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            pendingSosState: async () => null,
            db: { listRunStates: async () => [] },
            claimedRescueSeed: async () => claim,
            run: { startRun, rerollFloorContents: vi.fn(), applyStoryDescent: vi.fn() },
            storyDirector: { bossBeatAt: async () => null },
            session: { isActive: () => false },
            rescue: { start },
            save: { refreshAcceptedMission },
            sayStory,
            storyText: (key: string) => key,
            crashReports: { reportRejection: () => () => undefined },
            changeScene,
        });
        const run = (HubWorldScene.prototype as unknown as Record<string, (def: { id: string }) => Promise<void>>)['launchRun'];
        return { done: run.call(hub, { id: 'tiny-woods' }), start, startRun, changeScene, sayStory, refreshAcceptedMission };
    }

    const gone = job({ rewardClaimed: true });

    it('asks Continue or Leave, once, when the reward is gone', async () => {
        const h = launch({ seed: 987654, startJobId: 42, rewardGone: true, job: gone }, undefined, 'leave');
        await h.done;
        expect(h.sayStory).toHaveBeenCalledExactlyOnceWith([{
            text: 'story.hub.rescue.reward-gone.line',
            choice: {
                id: 'rescue-reward-gone',
                options: [
                    { key: 'continue', label: 'story.hub.rescue.reward-gone.continue' },
                    { key: 'leave', label: 'story.hub.rescue.reward-gone.leave' },
                ],
            },
        }]);
    });

    it.each([['leave'], [undefined]])('Leave (%s) starts no run, sends no start and keeps the mission as it was', async answer => {
        const h = launch({ seed: 987654, startJobId: 42, rewardGone: true, job: gone }, undefined, answer);
        await h.done;
        expect(h.startRun).not.toHaveBeenCalled();
        expect(h.start).not.toHaveBeenCalled();
        expect(h.changeScene).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
    });

    it('Continue rewrites the mission to points only, then sets out and signals the start', async () => {
        const h = launch({ seed: 987654, startJobId: 42, rewardGone: true, job: gone }, undefined, 'continue');
        await h.done;
        expect(h.refreshAcceptedMission).toHaveBeenCalledExactlyOnceWith(rescueJobToMission(gone));
        expect(h.refreshAcceptedMission.mock.invocationCallOrder[0]).toBeLessThan(h.startRun.mock.invocationCallOrder[0]);
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, 987654);
        expect(h.start).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('Continue on a claim already started sets out with no start signal', async () => {
        const h = launch({ seed: 987654, startJobId: null, rewardGone: true, job: gone }, undefined, 'continue');
        await h.done;
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, 987654);
        expect(h.start).not.toHaveBeenCalled();
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('asks nothing while the reward is there', async () => {
        const h = launch({ seed: 987654, startJobId: 42, rewardGone: false, job: job() });
        await h.done;
        expect(h.sayStory).not.toHaveBeenCalled();
        expect(h.startRun).toHaveBeenCalledOnce();
    });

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
