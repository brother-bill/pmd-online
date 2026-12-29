import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { boardEgg, generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { HubWorldScene } from './hub-world.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import type { BoardCompletionOutcome } from '../../../../core/services/sync/board-completion';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import type { RankTier } from '../../../../shared/config/rank.config';
import { DUNGEON_SPAWN_TABLES } from '../../../dungeon/config/dungeon-spawn-tables.generated';
import { DungeonSpawnTablesService, type DungeonSpawnTables } from '../../../dungeon/services/dungeon-spawn-tables.service';
import { claimRewardScene, dailyThanksKey } from '../../../dungeon/lib/missions/claim-reward-scene';
import type { RewardSceneSpec } from '../../../story/lib/reward-scene';
import { getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { ArrivalTurnInService } from '../../services/mission-turn-in/arrival-turn-in.service';
import { BoardRecruitOfferService } from '../../services/mission-turn-in/board-recruit-offer.service';
import { boardDust } from '../../lib/missions/board-dust';
import { boardRecruit } from '../../lib/missions/board-recruit';
import { MissionPayoutService, type MissionPayment } from '../../services/mission-turn-in/mission-payout.service';
import type { TurnInSummaryData } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { RELEASED_PIT_ROW } from '../../../../../testing/parked-rows.fixture';

/**
 * Finished daily jobs and story quests turn in on arrival in the square
 * (doc 82 §2–§8, child 4).
 *
 * The first half is the step's place in `performHubEntryFlow`, driven
 * through the prototype as the other entry-flow specs do (a real
 * HubWorldScene needs a Phaser game). The second is the step itself:
 * `ArrivalTurnInService` over the real `MissionTurnInService`, with the
 * save, the server, the payout and the screens stood in. The payout's
 * pay-once across a reload is `mission-claim-reload.spec.ts`'s; the stand-in
 * here keeps its rule (a doc pays once, by its status).
 */

type Hub = HubWorldScene & Record<string, unknown>;

function call(scene: Hub, method: string): Promise<void> {
    return (HubWorldScene.prototype as unknown as Record<string, (this: Hub) => Promise<void>>)[method].call(scene);
}

describe('the square entry: where the turn-in step sits', () => {
    function entry(options: { leavesAtFrozenRun?: boolean; rejoins?: boolean; mapPreview?: boolean; guildTour?: boolean; turnInThrows?: boolean; eggNotice?: boolean; eggThrows?: boolean; capThrows?: boolean; bagExtrasThrow?: boolean; recipesThrow?: boolean; stairsLit?: boolean; newsThrows?: boolean } = {}) {
        const order: string[] = [];
        let running = false;
        const crashReports = fakeCrashReports();
        const player = { inputLocked: false };
        const turnInFinished = vi.fn(async (host: { alive: () => boolean; holdWalker: (held: boolean) => void }) => {
            order.push('turn-in');
            if (options.turnInThrows) throw new Error('turn-in broke');
            host.holdWalker(true);
            order.push(`held:${player.inputLocked}`);
            host.holdWalker(false);
            return [];
        });
        const noticeIfReady = vi.fn(async () => {
            if (options.eggThrows) throw new Error('egg broke');
            return options.eggNotice ?? false;
        });
        const noticeIfNear = vi.fn(async () => {
            order.push('roster-cap');
            if (options.capThrows) throw new Error('cap broke');
            return false;
        });
        const noticeIfTaught = vi.fn(async () => {
            order.push('recipes');
            if (options.recipesThrow) throw new Error('recipes broke');
            return false;
        });
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 1,
            scene: { key: Scenes.HubWorld, isActive: () => true },
            mapPreview: { active: () => options.mapPreview ?? false },
            arrivalFollow: null,
            arrivalSetOut: null,
            arrivalGuildTour: options.guildTour ? {} : null,
            continueGuildTour: vi.fn(async () => { order.push('guild-tour'); }),
            player,
            run: { isActive: () => running },
            homeDeeds: { healGrantedPlot: async () => {}, recoverInterruptedPurchase: async () => null },
            save: { ensureCampLedger: async () => {}, pruneFreedPokemonRecords: async () => 0 },
            awaitRejoinFollow: async () => {
                order.push('rejoin');
                if (options.rejoins) running = true;
            },
            db: { listRunStates: async () => [] },
            resolveFrozenRun: vi.fn(async () => {
                order.push('frozen-run');
                if (options.leavesAtFrozenRun) running = true;
            }),
            rescueTurnIn: { turnInCompleted: async () => { order.push('rescues'); return []; } },
            rescueThanks: { recoverSends: async () => {}, receivePending: async () => { order.push('thanks'); return []; }, announceHeld: async () => {} },
            gifts: { takeArrivals: async () => { order.push('gifts'); return []; }, dismissArrivalNotice: () => {} },
            arrivalTurnIn: { turnInFinished },
            bagExtras: {
                moveOnArrival: async () => {
                    order.push('bag-extras');
                    if (options.bagExtrasThrow) throw new Error('bag extras broke');
                },
                returnBoosts: async () => undefined,
            },
            grants: { drain: vi.fn(async () => { order.push('drain'); }) },
            furnitureConversion: { run: async () => undefined },
            eggHatch: { deliverOwedItems: async () => { order.push('eggs'); }, noticeIfReady },
            rosterCapNotice: { noticeIfNear },
            registerList: { prepare: async () => { order.push('register-list'); return false; } },
            taughtRecipesNotice: { noticeIfTaught },
            guildNight: { enteredSquare: async () => void order.push('guild-night') },
            guildStairsLit: options.stairsLit ?? false,
            guildNews: {
                noticeIfNews: async () => {
                    order.push('guild-news');
                    if (options.newsThrows) throw new Error('guild news broke');
                    return false;
                },
            },
            refreshOldWell: vi.fn(async () => { order.push('old-well'); }),
            refreshLanternWall: vi.fn(async () => {}),
            refreshJirachiSleeper: vi.fn(async () => {}),
            refreshChalkStar: vi.fn(async () => {}),
            refreshSquareWeather: vi.fn(async () => {}),
            maybePlayStoryCutscenes: vi.fn(async () => { order.push('beat'); return 'some-beat'; }),
            crashReports,
        }) as unknown as Hub;
        return { scene, order, turnInFinished, noticeIfNear, crashReports, run: () => call(scene, 'performHubEntryFlow') };
    }

    // Until 2026-12-27 the frozen-run review came first, and the jobs after the
    // gifts: a Resume at the board left every finished job unpaid (owner).
    it('after a reload\'s rejoin and the rescues; before the frozen-run review, the thank-yous and gifts, the extra copies, the drain, the Eggs, the taught recipes, the roster cap, guild night, the Old Well and the story beat, then the recipes again', async () => {
        const { order, run } = entry();
        await run();
        expect(order).toEqual(['rejoin', 'rescues', 'turn-in', 'held:true', 'frozen-run', 'thanks', 'gifts', 'bag-extras', 'drain', 'eggs', 'recipes', 'roster-cap', 'guild-night', 'old-well', 'beat', 'old-well', 'recipes', 'register-list']);
    });

    it('a bag move that throws is reported, and what is owed is still placed', async () => {
        const { crashReports, order, run } = entry({ bagExtrasThrow: true });
        await run();
        expect(crashReports.wheres()).toEqual(['hub/bag-extras']);
        expect(order).toContain('drain');
    });

    it('the roster cap notice waits for another entry when the Egg has said its own', async () => {
        const { noticeIfNear, order, run } = entry({ eggNotice: true });
        await run();
        expect(noticeIfNear).not.toHaveBeenCalled();
        expect(order).toContain('beat');
    });

    it('the Guild line comes after all but the register list, once the stairs to the Guild Roll are lit, and one that throws is reported', async () => {
        const lit = entry({ stairsLit: true });
        await lit.run();
        expect(lit.order.slice(-2)).toEqual(['guild-news', 'register-list']);
        const dark = entry();
        await dark.run();
        expect(dark.order).not.toContain('guild-news');
        const broken = entry({ stairsLit: true, newsThrows: true });
        await broken.run();
        await vi.waitFor(() => expect(broken.crashReports.wheres()).toEqual(['hub/guild-news']));
    });

    it('an Egg step that throws does not cost the roster cap notice, and one that throws itself is reported', async () => {
        const { crashReports, order, run } = entry({ eggThrows: true, capThrows: true });
        await run();
        expect(crashReports.wheres()).toEqual(['hub/egg-hatch', 'hub/roster-cap-notice']);
        expect(order.slice(order.indexOf('roster-cap'))).toEqual(['roster-cap', 'guild-night', 'old-well', 'beat', 'old-well', 'recipes', 'register-list']);
    });

    it('a taught-recipes notice that throws is reported each time, and the entry carries on', async () => {
        const { crashReports, order, run } = entry({ recipesThrow: true });
        await run();
        expect(crashReports.wheres()).toEqual(['hub/taught-recipes', 'hub/taught-recipes']);
        expect(order.slice(order.indexOf('recipes'))).toEqual(['recipes', 'roster-cap', 'guild-night', 'old-well', 'beat', 'old-well', 'recipes', 'register-list']);
    });

    it('holds the walker while it works and hands it back', async () => {
        const { scene, run } = entry();
        await run();
        expect((scene['player'] as { inputLocked: boolean }).inputLocked).toBe(false);
    });

    it('has paid every finished job by the time a run is resumed at the frozen-run review, and nothing follows it', async () => {
        const resumed = entry({ leavesAtFrozenRun: true });
        await resumed.run();
        expect(resumed.order).toEqual(['rejoin', 'rescues', 'turn-in', 'held:true', 'frozen-run']);
    });

    it('is skipped by an early return: a rejoin that went back underground, a map preview, the guild tour', async () => {
        const rejoined = entry({ rejoins: true });
        await rejoined.run();
        expect(rejoined.order).toEqual(['rejoin']);

        const preview = entry({ mapPreview: true });
        await preview.run();
        expect(preview.turnInFinished).not.toHaveBeenCalled();

        const tour = entry({ guildTour: true });
        await tour.run();
        expect(tour.order).toEqual(['guild-tour']);
        expect(tour.turnInFinished).not.toHaveBeenCalled();
    });

    it("a step that throws is reported as hub/turn-in, and the entry carries on to the board, the drain and the beat", async () => {
        const { order, crashReports, run } = entry({ turnInThrows: true });
        await run();
        expect(crashReports.wheres()).toEqual(['hub/turn-in']);
        expect(order.slice(order.indexOf('turn-in'))).toEqual(['turn-in', 'frozen-run', 'thanks', 'gifts', 'bag-extras', 'drain', 'eggs', 'recipes', 'roster-cap', 'guild-night', 'old-well', 'beat', 'old-well', 'recipes', 'register-list']);
    });
});

describe('the expedition board and the turn-ins of the same entry', () => {
    /** The square's real entry and review over one saved Pit run, its jobs held until `turnedIn`. */
    function arriving() {
        let turnedIn!: () => void;
        const held = new Promise<void>(resolve => { turnedIn = resolve; });
        const board = new Subject<undefined>();
        const open = vi.fn((_component: unknown, _config: { data: { rows: { state: { dungeonId: string } }[] } }) => ({ closed: board }));
        let active = true;
        const crashReports = fakeCrashReports();
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 1,
            auth: { accountVersion: 1 },
            scene: { key: Scenes.HubWorld, isActive: () => active },
            mapPreview: { active: () => false },
            trackDebugLifecycle: (work: Promise<void>) => work,
            run: { isActive: () => false },
            awaitRejoinFollow: async () => {},
            homeDeeds: { healGrantedPlot: async () => {}, recoverInterruptedPurchase: async () => null },
            save: { ensureCampLedger: async () => {}, pruneFreedPokemonRecords: async () => 0 },
            db: { listRunStates: async () => [RELEASED_PIT_ROW] },
            rescueOffers: { reconcile: async () => {} },
            rescueTurnIn: { turnInCompleted: async () => [] },
            arrivalTurnIn: { turnInFinished: vi.fn(() => held.then(() => [])) },
            dialogService: { open },
            // Nothing after the board is this spec's business.
            rescueThanks: { recoverSends: async () => { active = false; } },
            crashReports,
        }) as unknown as Hub;
        return { scene, open, crashReports, turnedIn, later: () => board.next(undefined) };
    }
    const settled = () => new Promise(resolve => setTimeout(resolve, 0));

    it('a review asked for at the bulletin board meanwhile waits, and the board then opens once', async () => {
        const { scene, open, crashReports, turnedIn, later } = arriving();
        const entry = call(scene, 'runHubEntryFlow');
        // Asked at once, and again under the reward scenes
        void call(scene, 'resolveFrozenRun');
        await settled();
        void call(scene, 'resolveFrozenRun');
        await settled();
        expect((scene['arrivalTurnIn'] as { turnInFinished: unknown }).turnInFinished).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();

        turnedIn();
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        expect(open.mock.calls[0][1].data.rows.map(row => row.state.dungeonId)).toEqual(['the-pit']);
        later();
        await entry;
        expect(open).toHaveBeenCalledOnce();
        expect(crashReports.wheres()).toEqual([]);
    });

    it('an entry that ends before its turn-ins keeps no later review waiting', async () => {
        const { scene, open, later } = arriving();
        Object.assign(scene, { mapPreview: { active: () => true } });
        await call(scene, 'runHubEntryFlow');
        const review = call(scene, 'resolveFrozenRun');
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        later();
        await review;
    });
});

const TODAY = '2026-11-10';
const TWO_DAYS_AGO = '2026-11-08';

/** A posting from `boardDate`'s board under an id whose notice does, or does not, carry an Egg. */
function dailyDoc(boardDate: string, n: number, egg = false, acceptedAt = `${boardDate}T0${n}:00:00.000Z`): PmdMissionDoc {
    const base = generateDailyBoard(boardDate)[0];
    for (let i = 0; ; i++) {
        const mission = { ...base, id: `daily-${boardDate}-${n}-${i}` };
        if (boardEgg(mission) !== egg) continue;
        return {
            id: mission.id,
            boardDate,
            missionJson: mission as unknown as Record<string, unknown>,
            status: 'completed',
            progress: {},
            acceptedAt,
        };
    }
}

function questDoc(questId: string, acceptedAt: string): PmdMissionDoc {
    const mission = storyQuestToMission(getStoryQuest(questId)!);
    return {
        id: mission.id,
        // A story quest is on no daily board.
        boardDate: '',
        missionJson: mission as unknown as Record<string, unknown>,
        status: 'completed',
        progress: {},
        acceptedAt,
    };
}

/** A finished daily rescue whose "???" is the rescued client (`board-recruit.ts`). */
function recruitDoc(n: number, target: string): PmdMissionDoc {
    const base: Mission = { ...generateDailyBoard(TODAY)[0], type: 'rescue', target };
    for (let i = 0; ; i++) {
        const mission = { ...base, id: `daily-${TODAY}-${n}-r${i}` };
        if (boardRecruit(mission) === null) continue;
        return {
            id: mission.id,
            boardDate: TODAY,
            missionJson: mission as unknown as Record<string, unknown>,
            status: 'completed',
            progress: {},
            acceptedAt: `${TODAY}T0${n}:00:00.000Z`,
        };
    }
}

function rescueDoc(): PmdMissionDoc {
    return { ...dailyDoc(TODAY, 9), id: 'player-rescue-42', boardDate: '', acceptedAt: '2026-11-10T00:00:00.000Z' };
}

/** Each server word, held until the spec answers it. */
interface Pending {
    missionId: string;
    answer: (outcome: BoardCompletionOutcome) => void;
}

describe('ArrivalTurnInService: the turn-in on arrival', () => {
    afterEach(() => TestBed.resetTestingModule());

    function arrival(
        rows: PmdMissionDoc[],
        options: { holdServer?: boolean; tables?: () => Promise<DungeonSpawnTables>; crossed?: RankTier[]; skipInScene?: number; recordMissedClaims?: () => Promise<void> } = {},
    ) {
        const order: string[] = [];
        const pending: Pending[] = [];
        const paidIds: string[] = [];
        const asked: string[] = [];
        const scenes: RewardSceneSpec[] = [];
        const summaries: TurnInSummaryData[] = [];
        const crashReports = fakeCrashReports();
        let alive = true;
        let afterPay: (id: string) => void = () => {};
        const walker = { held: false, history: [] as boolean[] };
        const completeBoardMission = vi.fn((boardDate: string, missionId: string) => {
            asked.push(missionId);
            if (!options.holdServer) return Promise.resolve<BoardCompletionOutcome>({ kind: 'recorded', credited: true });
            return new Promise<BoardCompletionOutcome>(answer => pending.push({ missionId, answer }));
        });
        const pay = vi.fn(async (doc: Pick<PmdMissionDoc, 'id'>, mission: Mission): Promise<MissionPayment | null> => {
            // The payout's own rule: only a completed doc pays, once.
            const row = rows.find(candidate => candidate.id === doc.id);
            if (!row || row.status !== 'completed') return null;
            row.status = 'claimed';
            paidIds.push(doc.id);
            order.push(`pay:${doc.id}`);
            afterPay(doc.id);
            const itemIds = mission.reward.item ? [mission.reward.item] : [];
            return { itemIds, itemNames: itemIds, crossed: options.crossed ?? [], egg: null };
        });
        const showRankUps = vi.fn(async (crossed: readonly RankTier[]) => { order.push(`rank-ups:${crossed.length}`); });
        const askRecruit = vi.fn(async (offer: { species: string }) => {
            order.push(`recruit-ask:${offer.species}:walker-held=${walker.held}`);
            return 'declined' as const;
        });
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        getMissions: async () => rows.map(row => ({ ...row })),
                        abandonMission: vi.fn(async (id: string) => {
                            rows.splice(rows.findIndex(row => row.id === id), 1);
                        }),
                    },
                },
                { provide: SyncService, useValue: { completeBoardMission } },
                { provide: ServerClock, useValue: { gameDay: () => TODAY } },
                { provide: MissionPayoutService, useValue: { pay, showRankUps } },
                { provide: BoardRecruitOfferService, useValue: { ask: askRecruit } },
                { provide: DungeonSpawnTablesService, useValue: { load: options.tables ?? (async () => DUNGEON_SPAWN_TABLES) } },
                {
                    provide: StoryQuestService,
                    useValue: {
                        recordClaim: async () => {},
                        recordMissedClaims: options.recordMissedClaims ?? (async () => {}),
                        lines: (keys: readonly string[]) => [...keys],
                        lineParams: async () => ({}),
                    },
                },
                {
                    provide: RewardSceneService,
                    useValue: {
                        play: vi.fn(async (spec: RewardSceneSpec) => {
                            order.push('scene');
                            scenes.push(spec);
                            // The player presses the box's Skip in this scene (1-based).
                            if (scenes.length === options.skipInScene) spec.skip?.skip();
                            // A story scene hands the walker back when it ends.
                            walker.held = false;
                        }),
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        open: vi.fn((_component: unknown, config: { data: TurnInSummaryData }) => {
                            order.push(`summary:walker-held=${walker.held}`);
                            summaries.push(config.data);
                            return { closed: of(undefined) };
                        }),
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key) } },
                { provide: CrashReportService, useValue: crashReports },
            ],
        });
        const service = TestBed.inject(ArrivalTurnInService);
        const notices = TestBed.inject(ScreenNoticeService);
        const run = () =>
            service.turnInFinished({
                alive: () => alive,
                holdWalker: held => {
                    walker.held = held;
                    walker.history.push(held);
                },
            });
        return {
            run,
            order,
            pending,
            paidIds,
            asked,
            scenes,
            summaries,
            notices,
            walker,
            pay,
            showRankUps,
            askRecruit,
            completeBoardMission,
            crashReports,
            end: () => { alive = false; },
            revive: () => { alive = true; },
            onPay: (hook: (id: string) => void) => { afterPay = hook; },
        };
    }

    it('nothing finished: no status line, no dialog, the walker never held', async () => {
        const accepted: PmdMissionDoc = { ...dailyDoc(TODAY, 1), status: 'accepted' };
        const h = arrival([accepted, { ...rescueDoc() }]);
        expect(await h.run()).toEqual([]);
        expect(h.notices.current()).toBeNull();
        expect(h.summaries).toEqual([]);
        expect(h.walker.history).toEqual([]);
        expect(h.completeBoardMission).not.toHaveBeenCalled();
    });

    it('a quest beat repair that throws is reported, and the finished job is still turned in', async () => {
        const job = dailyDoc(TODAY, 1);
        const h = arrival([job], { recordMissedClaims: async () => { throw new Error('repair broke'); } });
        await h.run();
        expect(h.crashReports.wheres()).toEqual(['hub/quest-beats']);
        expect(h.paidIds).toEqual([job.id]);
    });

    it("asks the server about every job at once, saying how many; pays oldest first once the words are back", async () => {
        const older = dailyDoc(TODAY, 1);
        const newer = dailyDoc(TODAY, 2);
        const h = arrival([newer, older], { holdServer: true });
        const done = h.run();
        await vi.waitFor(() => expect(h.pending).toHaveLength(2));
        // Both words out before either answered, and nothing paid yet.
        expect(h.pending.map(word => word.missionId)).toEqual([older.id, newer.id]);
        expect(h.pay).not.toHaveBeenCalled();
        expect(h.notices.current()?.text).toBe('story.turn-in-summary.notice.many {"count":2}');
        expect(h.walker.held).toBe(true);
        // The newer job's word comes back first; payment still goes in age order.
        h.pending[1].answer({ kind: 'recorded', credited: false });
        h.pending[0].answer({ kind: 'unsent' });
        await done;
        expect(h.paidIds).toEqual([older.id, newer.id]);
        expect(h.notices.current()).toBeNull();
        expect(h.summaries).toHaveLength(1);
        expect(h.summaries[0].rows.map(row => row.paid)).toEqual([true, true]);
        expect(h.walker.held).toBe(false);
    });

    it('one job says "1 job"', async () => {
        const h = arrival([dailyDoc(TODAY, 1)], { holdServer: true });
        const done = h.run();
        await vi.waitFor(() => expect(h.pending).toHaveLength(1));
        expect(h.notices.current()?.text).toBe('story.turn-in-summary.notice.one');
        h.pending[0].answer({ kind: 'unsent' });
        await done;
    });

    it('an expired daily job comes off the list unpaid, with a row saying so; the other job still pays', async () => {
        const stale = dailyDoc(TWO_DAYS_AGO, 1);
        const fresh = dailyDoc(TODAY, 2);
        const rows = [stale, fresh];
        const h = arrival(rows);
        const results = await h.run();
        expect(results.map(result => [result.doc.id, result.outcome.kind])).toEqual([
            [stale.id, 'expired'],
            [fresh.id, 'paid'],
        ]);
        expect(h.asked).toEqual([fresh.id]);
        expect(rows.map(row => row.id)).toEqual([fresh.id]);
        expect(h.summaries[0].rows.map(row => [row.lines.map(line => line.text), row.paid])).toEqual([
            [['story.turn-in-summary.expired'], false],
            [expect.arrayContaining([expect.stringContaining('story.turn-in-summary.paid')]), true],
        ]);
    });

    it("an Egg whose spawn table could not be read: the job is left finished for the board, and its row says so", async () => {
        const eggJob = dailyDoc(TODAY, 1, true);
        const plain = dailyDoc(TODAY, 2, false);
        const rows = [eggJob, plain];
        const h = arrival(rows, { tables: () => Promise.reject(new Error('chunk failed')) });
        await h.run();
        expect(h.asked).toEqual([plain.id]);
        expect(h.paidIds).toEqual([plain.id]);
        expect(rows.find(row => row.id === eggJob.id)?.status).toBe('completed');
        expect(h.summaries[0].rows[0]).toEqual(expect.objectContaining({ lines: [{ text: 'story.turn-in-summary.egg-unreadable' }], paid: false }));
        expect(h.crashReports.wheres()).toEqual(['board/egg-tables']);
    });

    it("a story quest's scene reads its outro and hands over its rewards; the ONE summary follows, then every tier's rank-up", async () => {
        const quest = getStoryQuest('whismur-lost-sibling')!;
        const story = questDoc('whismur-lost-sibling', '2026-11-09T00:00:00.000Z');
        const job = dailyDoc(TODAY, 1);
        const h = arrival([job, story], { crossed: [RANK_TIERS[1]] });
        await h.run();
        expect(h.order).toEqual([`pay:${story.id}`, `pay:${job.id}`, 'scene', 'scene', 'summary:walker-held=true', 'rank-ups:2']);
        expect(h.scenes[0].narration).toEqual(quest.outro);
        expect(h.scenes[0].rewards).toEqual(claimRewardScene(storyQuestToMission(quest)).rewards);
        expect(h.scenes[0].rewards.length).toBeGreaterThan(0);
        expect(h.showRankUps).toHaveBeenCalledExactlyOnceWith([RANK_TIERS[1], RANK_TIERS[1]]);
        expect(h.walker.held).toBe(false);
    });

    it("a top-rank job's scene hands over the type Dust it paid (doc 88 §5)", async () => {
        const base = dailyDoc(TODAY, 1);
        let mission = base.missionJson as unknown as Mission;
        const carrier: Mission = { ...mission, type: 'find-item', client: 'Wooper', difficulty: 5 };
        for (let i = 0; boardDust(mission) === null; i++) mission = { ...carrier, id: `daily-${TODAY}-1-d${i}` };
        const dust = boardDust(mission)!;
        const h = arrival([{ ...base, id: mission.id, missionJson: mission as unknown as Record<string, unknown> }]);
        await h.run();
        expect(h.pay).toHaveBeenCalledExactlyOnceWith(expect.anything(), mission, expect.objectContaining({ dust }));
        expect(h.scenes[0].rewards).toEqual(claimRewardScene(mission, undefined, undefined, { dust }).rewards);
        expect(h.scenes[0].rewards).toContainEqual({ kind: 'item', itemId: dust });
    });

    it('two daily jobs and a story quest: three scenes, oldest first, each its own client and rewards, then the summary (owner 2026-12-19)', async () => {
        const story = questDoc('whismur-lost-sibling', '2026-11-09T00:00:00.000Z');
        const first = dailyDoc(TODAY, 1);
        const second = dailyDoc(TODAY, 2);
        const h = arrival([second, story, first]);
        await h.run();
        expect(h.order).toEqual([
            `pay:${story.id}`, `pay:${first.id}`, `pay:${second.id}`,
            'scene', 'scene', 'scene',
            'summary:walker-held=true',
            'rank-ups:0',
        ]);
        const missions = [story, first, second].map(doc => doc.missionJson as unknown as Mission);
        for (const [i, mission] of missions.entries()) {
            const expected = claimRewardScene(mission, i === 0 ? getStoryQuest('whismur-lost-sibling')!.outro : undefined);
            expect(h.scenes[i].thankers).toEqual(expected.thankers);
            expect(h.scenes[i].rewards).toEqual(expected.rewards);
        }
        expect(h.scenes[1].thankers[0].lines).toEqual([{ key: dailyThanksKey(first.id) }]);
        expect(h.scenes[2].thankers[0].lines).toEqual([{ key: dailyThanksKey(second.id) }]);
        // Presentation only: no scene is handed a grant; every job was paid before the first.
        expect(h.scenes.every(scene => scene.grant === undefined)).toBe(true);
        expect(h.pay).toHaveBeenCalledTimes(3);
        // One Skip for the whole batch.
        expect(new Set(h.scenes.map(scene => scene.skip)).size).toBe(1);
        expect(h.summaries[0].rows.map(row => row.paid)).toEqual([true, true, true]);
    });

    it('Skip in the first scene plays no more scenes, and the summary and rank-ups still follow', async () => {
        const story = questDoc('whismur-lost-sibling', '2026-11-09T00:00:00.000Z');
        const first = dailyDoc(TODAY, 1);
        const second = dailyDoc(TODAY, 2);
        const h = arrival([story, first, second], { skipInScene: 1, crossed: [RANK_TIERS[1]] });
        await h.run();
        expect(h.order).toEqual([
            `pay:${story.id}`, `pay:${first.id}`, `pay:${second.id}`,
            'scene',
            'summary:walker-held=true',
            'rank-ups:3',
        ]);
        expect(h.paidIds).toEqual([story.id, first.id, second.id]);
        expect(h.summaries[0].rows).toHaveLength(3);
        expect(h.walker.held).toBe(false);
    });

    it('a daily rescue whose "???" is its client: the client asks to join only after the summary and rank-ups (owner 2026-12-21)', async () => {
        const plain = dailyDoc(TODAY, 1);
        const rescue = recruitDoc(2, 'Togepi');
        const h = arrival([rescue, plain], { crossed: [RANK_TIERS[1]] });
        await h.run();
        expect(h.order).toEqual([
            `pay:${plain.id}`,
            `pay:${rescue.id}`,
            'scene',
            'scene',
            'summary:walker-held=true',
            'rank-ups:2',
            'recruit-ask:Togepi:walker-held=true',
        ]);
        expect(h.askRecruit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ missionId: rescue.id, species: 'Togepi' }));
        expect(h.walker.held).toBe(false);
    });

    it('a visit that ends before the ask asks nothing', async () => {
        const ended = arrival([recruitDoc(3, 'Pichu')]);
        ended.showRankUps.mockImplementation(async () => { ended.end(); });
        await ended.run();
        expect(ended.askRecruit).not.toHaveBeenCalled();
    });

    it('a job that did not pay (expired) never asks', async () => {
        const stale = recruitDoc(4, 'Azurill');
        const tooLate = arrival([{ ...stale, boardDate: TWO_DAYS_AGO }]);
        await tooLate.run();
        expect(tooLate.askRecruit).not.toHaveBeenCalled();
    });

    it('leaves finished rescues to their own pass', async () => {
        const rescue = rescueDoc();
        const h = arrival([rescue, dailyDoc(TODAY, 1)]);
        const results = await h.run();
        expect(results.map(result => result.doc.id)).not.toContain(rescue.id);
        expect(h.pay.mock.calls.map(([doc]) => doc.id)).not.toContain(rescue.id);
        expect(h.summaries[0].rows).toHaveLength(1);
    });

    it('a visit that ends mid-step (a reload) pays nothing more and shows nothing; the next entry pays the rest, each job once', async () => {
        const first = dailyDoc(TODAY, 1);
        const second = dailyDoc(TODAY, 2);
        const rows = [first, second];
        const h = arrival(rows);
        h.onPay(() => h.end());
        await h.run();
        // Both words went out; only the first job was paid before the visit ended.
        expect(h.asked).toEqual([first.id, second.id]);
        expect(h.paidIds).toEqual([first.id]);
        expect(h.summaries).toEqual([]);
        expect(h.showRankUps).not.toHaveBeenCalled();
        expect(h.walker.held).toBe(false);

        // The next entry: the first job is claimed, the second still finished.
        h.onPay(() => {});
        h.revive();
        await h.run();
        expect(h.paidIds).toEqual([first.id, second.id]);
        expect(h.asked).toEqual([first.id, second.id, second.id]);
        expect(h.summaries).toHaveLength(1);
        expect(h.summaries[0].rows).toHaveLength(1);
        expect(rows.map(row => row.status)).toEqual(['claimed', 'claimed']);
    });

    it('a turn-in that throws is reported and left for the board; the others still pay', async () => {
        const broken = dailyDoc(TODAY, 1);
        const fine = dailyDoc(TODAY, 2);
        const h = arrival([broken, fine]);
        h.completeBoardMission.mockImplementationOnce(() => Promise.reject(new Error('socket hung up')));
        const results = await h.run();
        expect(results.map(result => result.outcome.kind)).toEqual(['failed', 'paid']);
        expect(h.crashReports.wheres()).toEqual(['hub/turn-in']);
        expect(h.summaries[0].rows[0]).toEqual(expect.objectContaining({ lines: [{ text: 'story.turn-in-summary.failed' }], paid: false }));
    });
});
