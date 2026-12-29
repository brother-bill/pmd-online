import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import type { JirachiWeekState } from '../../../story/lib/jirachi-week';
import { FESTIVAL_PUSH_CHOICE_ID } from './festival-push';
import { JIRACHI } from './jirachi-week-cutscene';
import { FESTIVAL_PUSH_LINE } from './festival-push-cutscene';

/**
 * The square's Lantern Festival push (#5705), on the scene: while Jirachi's
 * Week day 4 is due, Jirachi says so from the stone and the player is
 * offered the walk to the Landing. The decision table is
 * `festival-push.spec.ts`'s; this is the wiring around it.
 *
 * Private methods are driven through `HubWorldScene.prototype[...].call`, as
 * `hub-story-moments.spec.ts` does: a real HubWorldScene needs a Phaser game.
 */

const DUE: JirachiWeekState = { played: 3, next: 4, waiting: null, clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
const TOMORROW: JirachiWeekState = { ...DUE, waiting: 'tomorrow' };
const PLAYED: JirachiWeekState = { ...DUE, played: 4, next: 5, waiting: 'tomorrow' };

function makeScene(options: { week?: JirachiWeekState | null; answer?: boolean; arrivedFrom?: string } = {}) {
    const director = fakeStoryDirector({ week: options.week === undefined ? DUE : options.week, today: '2026-12-06' });
    const choices = new Map<string, string>();
    const said: string[] = [];
    const speakers: unknown[] = [];
    const crashReports = fakeCrashReports();
    const confirm = vi.fn(async () => options.answer ?? true);
    const sceneDirector = { panTo: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) };
    const script = {
        cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } },
        as: (speaker: unknown) => (key: string) => {
            speakers.push(speaker);
            return key;
        },
    };
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        hubVisitId: 1,
        festivalPushVisit: -1,
        arrivedFrom: options.arrivedFrom,
        scene: { key: Scenes.HubWorld, isActive: () => true },
        db: { saveGeneration: 0 },
        auth: { accountVersion: 0, isSignedIn: () => false },
        cutsceneActive: false,
        dialogBusy: false,
        dialogService: { hasOpenDialogs: () => false, confirm },
        run: { isActive: () => false },
        storyDirector: director,
        storyState: {
            getChoice: vi.fn(async (id: string) => choices.get(id) ?? null),
            setChoiceOwned: vi.fn(async (id: string, value: string, owned: () => boolean) => {
                if (!owned()) return false;
                choices.set(id, value);
                return true;
            }),
            speciesName: (species: string) => species,
        },
        trans: { instant: (key: string) => key },
        buildStoryScript: async () => script,
        buildLeaderStandInScript: async () => script,
        runStoryScene: vi.fn(async (_script: unknown, _portraits: unknown, play: () => Promise<unknown>) => play()),
        sceneStage: { spawn: vi.fn(async () => null) },
        sceneDirector,
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        layout: { jirachiStone: { x: 400, y: 200 } },
        player: { sprite: { x: 300, y: 260 } },
        effectiveReducedMotion: () => true,
        restoreCameraFollow: vi.fn(),
        transitionTo: vi.fn(async () => undefined),
        crashReports,
    }) as HubWorldScene & Record<string, unknown>;
    return { scene, director, choices, said, speakers, confirm, crashReports, sceneDirector };
}

const call = (scene: HubWorldScene, method: string, ...args: unknown[]) =>
    (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

const push = (scene: HubWorldScene) => call(scene, 'maybePushFestival') as Promise<'none' | 'stayed' | 'left'>;

/** A new square visit (`resetVisitState` bumps the id), from wherever `from` says. */
function enterAgain(scene: HubWorldScene & Record<string, unknown>, from?: string): void {
    scene['hubVisitId'] = (scene['hubVisitId'] as number) + 1;
    scene['arrivedFrom'] = from;
}

describe('HubWorldScene: the Lantern Festival push', () => {
    it('when day 4 is due, Jirachi says so from the stone and the offer appears', async () => {
        const { scene, said, speakers, confirm, choices } = makeScene({ answer: false });

        expect(await push(scene)).toBe('stayed');

        expect(scene['runStoryScene']).toHaveBeenCalledOnce();
        expect(said).toEqual([FESTIVAL_PUSH_LINE]);
        expect(speakers).toContainEqual(expect.objectContaining({ species: JIRACHI.species, dexNo: JIRACHI.dexNo }));
        expect(confirm).toHaveBeenCalledOnce();
        expect(confirm).toHaveBeenCalledWith({
            title: 'story.act2.jirachi.festival_offer.title',
            body: 'story.act2.jirachi.festival_offer.body',
            confirmLabel: 'story.act2.jirachi.festival_offer.yes',
            cancelLabel: 'story.act2.jirachi.festival_offer.no',
        });
        // The game day is saved, so a reload is not the day's first entry.
        expect(choices.get(FESTIVAL_PUSH_CHOICE_ID)).toBe('2026-12-06');
        // No stays in the square.
        expect(scene['transitionTo']).not.toHaveBeenCalled();
    });

    it('Yes takes the south road to the Landing, landing where the road lands', async () => {
        const { scene } = makeScene({ answer: true });

        expect(await push(scene)).toBe('left');

        expect(scene['transitionTo']).toHaveBeenCalledOnce();
        expect(scene['transitionTo']).toHaveBeenCalledWith(Scenes.DistrictSouth, { from: 'hub' });
    });

    it('under reduced motion, the camera cuts to the stone and back', async () => {
        const { scene, sceneDirector } = makeScene({ answer: false });
        await push(scene);
        expect(sceneDirector.panTo.mock.calls.map(call => (call as unknown[])[1])).toEqual([0, 0]);
        expect(scene['restoreCameraFollow']).toHaveBeenCalled();
    });

    it('never pushes twice in one visit, nor on a later walk-in the same day; again after a dungeon run', async () => {
        const { scene, confirm } = makeScene({ answer: false });

        expect(await push(scene)).toBe('stayed');
        expect(await push(scene)).toBe('none');

        enterAgain(scene, 'south');
        expect(await push(scene)).toBe('none');

        enterAgain(scene, 'dungeon');
        expect(await push(scene)).toBe('stayed');
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('pushes on the first entry of the next game day', async () => {
        const { scene, director, confirm } = makeScene({ answer: false });
        await push(scene);
        director.clock.today = '2026-12-07';
        enterAgain(scene, 'north');
        expect(await push(scene)).toBe('stayed');
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    for (const [title, week] of [
        ['day 4 is tomorrow', TOMORROW],
        ['day 4 has played', PLAYED],
        ['there is no Act 2', null],
    ] as const) {
        it(`offers nothing when ${title}`, async () => {
            const { scene, confirm, choices } = makeScene({ week, arrivedFrom: 'dungeon' });
            expect(await push(scene)).toBe('none');
            expect(scene['runStoryScene']).not.toHaveBeenCalled();
            expect(confirm).not.toHaveBeenCalled();
            expect(choices.size).toBe(0);
        });
    }
});

describe('HubWorldScene entry flow: where the push sits', () => {
    /** The square's entry with every step before the beat a no-op. */
    function entry(beat: string | null, festival: 'none' | 'stayed' | 'left') {
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1,
            scene: { key: Scenes.HubWorld, isActive: () => true },
            mapPreview: { active: () => false },
            arrivalFollow: null,
            run: { isActive: () => false },
            homeDeeds: { healGrantedPlot: vi.fn(async () => {}), recoverInterruptedPurchase: vi.fn(async () => null) },
            save: { ensureCampLedger: vi.fn(async () => {}), pruneFreedPokemonRecords: vi.fn(async () => 0) },
            awaitRejoinFollow: vi.fn(async () => {}),
            db: { listRunStates: vi.fn(async () => []) },
            resolveFrozenRun: vi.fn(async () => {}),
            rescueThanks: { recoverSends: vi.fn(async () => {}), receivePending: vi.fn(async () => []), announceHeld: vi.fn(async () => {}) },
            gifts: { takeArrivals: vi.fn(async () => []), dismissArrivalNotice: vi.fn() },
            bagExtras: { moveOnArrival: vi.fn(async () => {}), returnBoosts: vi.fn(async () => {}) },
            grants: { drain: vi.fn(async () => {}) },
            eggHatch: { deliverOwedItems: vi.fn(async () => {}), noticeIfReady: vi.fn(async () => false) },
            rosterCapNotice: { noticeIfNear: vi.fn(async () => false) },
            registerList: { prepare: vi.fn(async () => false) },
            taughtRecipesNotice: { noticeIfTaught: vi.fn(async () => false) },
            guildNight: { enteredSquare: vi.fn(async () => undefined) },
            refreshOldWell: vi.fn(async () => {}),
            refreshJirachiSleeper: vi.fn(async () => {}),
            refreshChalkStar: vi.fn(async () => {}),
            refreshSquareWeather: vi.fn(async () => {}),
            maybePlayStoryCutscenes: vi.fn(async () => beat),
            maybePushFestival: vi.fn(async () => festival),
            maybeAskTeamName: vi.fn(async () => {}),
            maybeAskForHome: vi.fn(async () => {}),
            crashReports: fakeCrashReports(),
        }) as HubWorldScene & Record<string, ReturnType<typeof vi.fn>>;
        return { scene, run: () => call(scene, 'performHubEntryFlow') as Promise<void> };
    }

    it('is not asked on an entry another story beat played on', async () => {
        const { scene, run } = entry('act2.jirachi-day-3', 'none');
        await run();
        expect(scene['maybePushFestival']).not.toHaveBeenCalled();
    });

    it('is asked on a quiet entry, before the team-name prompt, which keeps when it pushed', async () => {
        const quiet = entry(null, 'none');
        await quiet.run();
        expect(quiet.scene['maybePushFestival']).toHaveBeenCalledOnce();
        expect(quiet.scene['maybeAskTeamName']).toHaveBeenCalledOnce();

        const pushed = entry(null, 'stayed');
        await pushed.run();
        expect(pushed.scene['maybePushFestival']).toHaveBeenCalledOnce();
        expect(pushed.scene['maybeAskTeamName']).not.toHaveBeenCalled();
        expect(pushed.scene['maybeAskForHome']).not.toHaveBeenCalled();
    });
});
