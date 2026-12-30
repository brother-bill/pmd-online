import { HubWorldScene } from './hub-world.scene';
import { rescueJobToMission } from '../../../dungeon/services/rescue.service';
import type { RescueJob } from '../../../dungeon/services/rescue.service';
import { offlineSeeds, saltedSeeds, type RunSeeds } from '../../../../shared/lib/run-seeds/run-seeds';
import type { LayoutSeedRefusal } from '../../../dungeon/services/layout-seed.service';
import { GatheringLineService } from '../../services/gathering-line.service';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const job = (extra: Partial<RescueJob> = {}): RescueJob => ({
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '987654',
    teamName: 'Team Fallen', leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '2026-11-10T00:00:00Z', ...extra,
});

interface ClaimedSeed { seeds: RunSeeds | LayoutSeedRefusal; startJobIds: number[] | null; rewardGone: boolean; job: RescueJob | null }

/** The stand-in server's answer for a salted code: its layout seed, or a refusal. */
type LayoutAnswer = 'answers' | LayoutSeedRefusal;
const layoutFor = (publicSeed: number) => (publicSeed ^ 0x5a5a5a5a) | 0;
const layoutSeeds = (answer: LayoutAnswer = 'answers') => ({
    resolveCode: vi.fn(async (code: { seed: number; offline: boolean }) => {
        if (code.offline) return offlineSeeds(code.seed);
        return answer === 'answers' ? saltedSeeds(code.seed, layoutFor(code.seed)) : answer;
    }),
});

function seedFor(
    mine: RescueJob[],
    open: RescueJob[],
    dungeonId = 'tiny-woods',
    missions: { id: string; status: string; missionJson: unknown }[] = [
        { id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(job()) },
    ],
    read: () => unknown = () => ({ ok: false }),
    layout: LayoutAnswer = 'answers',
) {
    const listOpen = vi.fn(async () => open);
    const listMine = vi.fn(async () => mine);
    const gatheringLine = new GatheringLineService();
    const during = vi.spyOn(gatheringLine, 'during');
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        save: { getMissions: async () => missions },
        rescue: { listMine, listOpen },
        rescueCodes: { read },
        layoutSeeds: layoutSeeds(layout),
        gatheringLine,
    }) as HubWorldScene;
    const run = (HubWorldScene.prototype as unknown as Record<string, (id: string) => Promise<ClaimedSeed | null>>)['claimedRescueSeed'];
    return { seed: run.call(scene, dungeonId), listOpen, listMine, during, gatheringLine };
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
        expect(await plain(h.seed)).toEqual({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: false });
        expect(h.listOpen).not.toHaveBeenCalled();
    });

    // `pmdStartRescue` once per claim: a claim that already set out (a
    // second entry after a faint) replays the seed and sends nothing.
    it('names no set-out signal for a claim that already started', async () => {
        expect(await plain(seedFor([job({ startedAt: '2026-11-10T01:00:00Z' })], []).seed))
            .toEqual({ seeds: offlineSeeds(987654), startJobIds: [], rewardGone: false });
    });

    // Discord 2026-12-24: one seed is played, but every rescue carried here is
    // staged on its floors. The ones never started lapsed at their start-by
    // time while the rescuer was on the way.
    const carrying = (...ids: number[]) => ids.map(id => (
        { id: `player-rescue-${id}`, status: 'accepted', missionJson: rescueJobToMission(job({ id })) }
    ));

    it('names every carried rescue in this dungeon for the set-out signal', async () => {
        const mine = [job(), job({ id: 43, seed: '1' }), job({ id: 44, seed: '2' })];
        expect(await plain(seedFor(mine, [], 'tiny-woods', carrying(42, 43, 44)).seed))
            .toEqual({ seeds: offlineSeeds(987654), startJobIds: [42, 43, 44], rewardGone: false });
    });

    it('names only the claims that are live, carried, in this dungeon and not started', async () => {
        const mine = [
            job({ startedAt: '2026-11-10T01:00:00Z' }),
            job({ id: 43 }),
            job({ id: 44, status: 'rescued' }),
            job({ id: 45, dungeonId: 'mt-steel' }),
            job({ id: 46 }),
        ];
        expect((await seedFor(mine, [], 'tiny-woods', carrying(42, 43, 44, 45)).seed)?.startJobIds).toEqual([43]);
    });

    // api-time #552: a claim past its 6 hours is cleared off `mine`, and the
    // job goes back on the board. The rescuer still walks the same floors.
    it('finds a lapsed claim on the open board', async () => {
        const h = seedFor([], [job({ id: 7, seed: '1' }), job({ status: 'open' })]);
        // No live claim, so nothing to start: reaching the marker offers the claim again.
        expect(await plain(h.seed)).toEqual({ seeds: offlineSeeds(987654), startJobIds: [], rewardGone: false });
    });

    it('has no seed when the job is gone, or for another dungeon', async () => {
        expect(await seedFor([], [job({ id: 7 })]).seed).toBeNull();
        expect(await seedFor([job()], [job()], 'mt-steel').seed).toBeNull();
    });
});

// `mine` is every job the account posted OR claimed, newest first. Only a
// rescue claimed AND carried here is staged on the floors, so only its seed
// may be played: on another job's floors the fallen team is not there.
describe('the seed is the carried rescue\'s, not any claimed call in the dungeon (#7798)', () => {
    const own = job({ id: 50, seed: '111', postedByMe: true });
    const carried = job({ postedByMe: false });
    const carrying = (...ids: number[]) => ids.map(id => (
        { id: `player-rescue-${id}`, status: 'accepted', missionJson: rescueJobToMission(job({ id })) }
    ));

    it('passes over my own SOS that somebody else claimed', async () => {
        const read = await seedFor([own, carried], []).seed;
        expect(read).toEqual({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: false, job: carried });
    });

    it('passes over a claim whose mission is not carried, with no postedByMe from an older server', async () => {
        expect((await seedFor([job({ id: 50, seed: '111' }), job()], []).seed)?.seeds).toEqual(offlineSeeds(987654));
    });

    it('still finds a lapsed carried claim on the open board behind my own claimed SOS', async () => {
        const h = seedFor([own], [job({ status: 'open' })]);
        expect(await plain(h.seed)).toEqual({ seeds: offlineSeeds(987654), startJobIds: [], rewardGone: false });
        expect(h.listOpen).toHaveBeenCalledOnce();
    });

    it('has no seed when my own SOS is the only claimed call left', async () => {
        expect(await seedFor([own], []).seed).toBeNull();
    });

    it('never plays or starts my own SOS, even with a mission for it in the save', async () => {
        const h = seedFor([own, carried], [], 'tiny-woods', carrying(50, 42));
        expect(await plain(h.seed)).toEqual({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: false });
    });

    it('takes the first of two carried rescues in the order the board answers', async () => {
        const newer = job({ id: 43, seed: '222', postedByMe: false });
        expect((await seedFor([newer, carried], [], 'tiny-woods', carrying(42, 43)).seed)?.seeds).toEqual(offlineSeeds(222));
    });
});

// The claim read is HTTP on the live square, before the handoff: the
// "Gathering the party…" line is held over it (doc 66 §4), and only over a
// read that actually goes out.
describe('the gathering line over the claim read', () => {
    it('holds the line over both board reads, and lets it go once they answer', async () => {
        const h = seedFor([], [job({ status: 'open' })]);
        await h.seed;
        expect(h.during).toHaveBeenCalledTimes(2);
        expect(h.gatheringLine.visible()).toBe(false);
    });

    it('raises nothing when no rescue is carried, or for a code rescue', async () => {
        const none = seedFor([job()], [], 'tiny-woods', []);
        expect(await none.seed).toBeNull();
        expect(none.during).not.toHaveBeenCalled();
        const code = [{ id: 'player-rescue-code-ABCDEFGH', status: 'accepted', missionJson: { dungeonId: 'tiny-woods' } }];
        const offline = seedFor([], [], 'tiny-woods', code, () => ({ ok: true, seed: 55, code: { offline: true }, dungeon: { id: 'tiny-woods' } }));
        await offline.seed;
        expect(offline.during).not.toHaveBeenCalled();
    });
});

// A shared SOS pays its reward item to the first rescuer who finishes it
// (`rewardClaimed`). The rows `claimedRescueSeed` already reads carry that
// flag, so the entry knows before the run, with no request of its own.
describe('a carried rescue whose reward another rescuer took', () => {
    it('is rewardGone when the carried mission promises an item and the job says it was paid', async () => {
        const live = job({ rewardClaimed: true });
        const read = await seedFor([live], []).seed;
        expect(read).toEqual({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: true, job: live });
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
        const h = seedFor([job({ rewardClaimed: true })], [], 'tiny-woods', code, () => ({ ok: true, seed: 55, code: { offline: true }, dungeon: { id: 'tiny-woods' } }));
        expect(await h.seed).toEqual({ seeds: offlineSeeds(55), startJobIds: null, rewardGone: false, job: null });
        expect(h.listMine).not.toHaveBeenCalled();
    });
});

// Doc 87 §9.2.3: an SOS code carries the fallen run's PUBLIC seed. An
// offline one is its own layout seed; a salted one asks the server, and
// with no answer the rescue is refused by name at the gate.
describe('a code rescue and the layout salt', () => {
    const code = [{ id: 'player-rescue-code-ABCDEFGH', status: 'accepted', missionJson: { dungeonId: 'tiny-woods' } }];
    const reading = (offline: boolean) => () => ({ ok: true, seed: 55, code: { offline }, dungeon: { id: 'tiny-woods' } });

    it('plays a salted code on the layout seed the server answers', async () => {
        expect((await seedFor([], [], 'tiny-woods', code, reading(false)).seed)?.seeds).toEqual(saltedSeeds(55, layoutFor(55)));
    });

    it('plays an offline code as it is, whatever the server says', async () => {
        expect((await seedFor([], [], 'tiny-woods', code, reading(true), 'seed-unreachable').seed)?.seeds).toEqual(offlineSeeds(55));
    });

    it('carries the refusal for a salted code nothing answered for', async () => {
        for (const refusal of ['seed-unreachable', 'seed-retired'] as const) {
            expect((await seedFor([], [], 'tiny-woods', code, reading(false), refusal).seed)?.seeds).toBe(refusal);
        }
    });
});

describe('several board rescues carried into one dungeon', () => {
    const missions = [42, 43, 44, 45].map(id => ({ id: `player-rescue-${id}`, status: 'accepted', missionJson: rescueJobToMission(job({ id })) }));

    it('names every live claim that has not started, and nobody else\'s', async () => {
        const h = seedFor(
            [job(), job({ id: 43 }), job({ id: 44, startedAt: '2026-11-10T01:00:00Z' }), job({ id: 45, status: 'rescued' }), job({ id: 99 })],
            [], 'tiny-woods', missions,
        );
        expect((await h.seed)?.startJobIds).toEqual([42, 43]);
    });
});

describe('setting out on a claimed rescue (pmdStartRescue)', () => {
    function launch(
        claim: ClaimedSeed | { seeds: RunSeeds | LayoutSeedRefusal; startJobIds: number[] | null } | null,
        start = vi.fn(async () => ({ kind: 'unsupported' as const })),
        answer: string | undefined = undefined,
    ) {
        const startRun = vi.fn();
        const takeFresh = vi.fn(async () => saltedSeeds(1234, layoutFor(1234)));
        const changeScene = vi.fn(async () => undefined);
        const sayStory = vi.fn(async () => (answer === undefined ? {} : { 'rescue-reward-gone': answer }));
        const refreshAcceptedMission = vi.fn(async () => true);
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            pendingSosState: async () => null,
            db: { listRunStates: async () => [] },
            claimedRescueSeed: async () => claim,
            guildRegistry: { requestRunNumber: async () => 'no-answer' },
            gatheringLine: new GatheringLineService(),
            run: { startRun, setCoatSalt: vi.fn(), runSeed: () => 1, runInstanceId: () => 'run', rerollFloorContents: vi.fn(), applyStoryDescent: vi.fn(), hasPinnedSeed: () => false },
            layoutSeeds: { takeFresh },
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
        return { done: run.call(hub, { id: 'tiny-woods' }), start, startRun, takeFresh, changeScene, sayStory, refreshAcceptedMission };
    }

    const gone = job({ rewardClaimed: true });

    it('asks Continue or Leave, once, when the reward is gone', async () => {
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: true, job: gone }, undefined, 'leave');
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
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: true, job: gone }, undefined, answer);
        await h.done;
        expect(h.startRun).not.toHaveBeenCalled();
        expect(h.start).not.toHaveBeenCalled();
        expect(h.changeScene).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
    });

    it('Continue rewrites the mission to points only, then sets out and signals the start', async () => {
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: true, job: gone }, undefined, 'continue');
        await h.done;
        expect(h.refreshAcceptedMission).toHaveBeenCalledExactlyOnceWith(rescueJobToMission(gone));
        expect(h.refreshAcceptedMission.mock.invocationCallOrder[0]).toBeLessThan(h.startRun.mock.invocationCallOrder[0]);
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, offlineSeeds(987654));
        expect(h.start).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('Continue on a claim already started sets out with no start signal', async () => {
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [], rewardGone: true, job: gone }, undefined, 'continue');
        await h.done;
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, offlineSeeds(987654));
        expect(h.start).not.toHaveBeenCalled();
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('asks nothing while the reward is there', async () => {
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [42], rewardGone: false, job: job() });
        await h.done;
        expect(h.sayStory).not.toHaveBeenCalled();
        expect(h.startRun).toHaveBeenCalledOnce();
    });

    it('signals once, on the claimed job, and enters whatever the answer (a 404 included)', async () => {
        const h = launch({ seeds: offlineSeeds(987654), startJobIds: [42] });
        await h.done;
        expect(h.start).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, offlineSeeds(987654));
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('sends nothing for an ordinary run, a code rescue or a claim already started', async () => {
        for (const claim of [null, { seeds: offlineSeeds(5), startJobIds: [] }]) {
            const h = launch(claim);
            await h.done;
            expect(h.start).not.toHaveBeenCalled();
            expect(h.changeScene).toHaveBeenCalledOnce();
        }
    });

    it('starts a fresh run on the salted seeds the gate asked for, and a rescue on its own (doc 87 §9.2.3)', async () => {
        const fresh = launch(null);
        await fresh.done;
        expect(fresh.takeFresh).toHaveBeenCalledOnce();
        expect(fresh.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, saltedSeeds(1234, layoutFor(1234)));
        const rescue = launch({ seeds: saltedSeeds(55, 66), startJobIds: [] });
        await rescue.done;
        expect(rescue.takeFresh).not.toHaveBeenCalled();
        expect(rescue.startRun).toHaveBeenCalledWith({ id: 'tiny-woods' }, saltedSeeds(55, 66));
    });

    it('refuses a salted code rescue the server gave no layout seed for, by name', async () => {
        for (const [refusal, line] of [
            ['seed-unreachable', 'story.hub.seed.unreachable.1'],
            ['seed-retired', 'story.hub.seed.retired.1'],
        ] as const) {
            const h = launch({ seeds: refusal, startJobIds: [] });
            await h.done;
            expect(h.sayStory).toHaveBeenCalledExactlyOnceWith([line]);
            expect(h.startRun).not.toHaveBeenCalled();
            expect(h.changeScene).not.toHaveBeenCalled();
        }
    });
});
