import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../../story/config/story-runs.config';
import { runDisplayName, storyRunDisplayName } from '../../../story/config/run-display-name';

/**
 * A reload returns the player to the SAME story run (R73). The owner chased
 * Team Rascal into the Back Lanes, reloaded on floor 2, and the square
 * offered "some other dungeon": story runs were never quicksaved, and the
 * board deleted any row whose id was not a registry dungeon's, so what it
 * showed was an older parked expedition.
 *
 * Now a story run parks under its own id like an expedition, is offered
 * first on the board under its own name, and Resume rebuilds it through
 * `launchStoryRun`, never the gate's `launchFrozenRun`.
 */

const CHASE = STORY_RUNS[RASCAL_CHASE_ID];
const REGISTRY = DUNGEON_REGISTRY[0];

function parked(dungeonId: string, floorNumber: number, runSeed = 4242): PmdRunState {
    return {
        id: dungeonId,
        dungeonId,
        runSeed,
        floorNumber,
        belly: 61,
        inventory: [{ itemKey: 'apple', count: 2 }],
        status: 'active',
        updatedAt: '2026-11-28T00:00:00.000Z',
    };
}

describe('a story run parks and comes back as itself (R73)', () => {
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    afterEach(() => TestBed.resetTestingModule());

    it('quicksaves under its own id, with its seed and floor, and nothing of a registry dungeon', async () => {
        run.startStoryRun(RASCAL_CHASE_ID, 777);
        const saveRunState = vi.fn(async (_state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {});
        const scene = {
            run,
            dungeonTurnStore: store,
            db: { saveRunState },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            snapshotPartyVitals: () => [],
        } as unknown as DungeonScene;
        await DungeonScene.prototype['quicksaveRun'].call(scene);
        expect(saveRunState).toHaveBeenCalledOnce();
        const state = saveRunState.mock.calls[0][0];
        expect(state).toMatchObject({
            dungeonId: RASCAL_CHASE_ID,
            runSeed: 777,
            floorNumber: store.floorNumber(),
            status: 'active',
            rescueJobId: null,
            storyDescentBeat: null,
        });
    });

    function hubFor(states: PmdRunState[] = [], company = false) {
        const changeScene = vi.fn(async () => undefined);
        const startPartyRun = vi.fn(async (_id: string, _resume?: { floor: number }) => undefined);
        const hub = {
            run,
            db: { listRunStates: vi.fn(async () => states) },
            session: { isActive: () => company, hasCompany: () => company },
            resumeWithParty: async () => false,
            sentHomeLeads: async () => false,
            startPartyRun,
            packForRun: vi.fn(async () => undefined),
            settleFloorBoosts: vi.fn(async () => undefined),
            changeScene,
        } as unknown as HubWorldScene;
        const launch = (id: string, state?: PmdRunState) =>
            (HubWorldScene.prototype['launchStoryRun'] as (this: HubWorldScene, id: string, state?: PmdRunState) => Promise<void>)
                .call(hub, id, state);
        return { hub, changeScene, launch, startPartyRun };
    }

    it('solo, nothing is sent to a party', async () => {
        const { launch, startPartyRun } = hubFor();
        await launch(RASCAL_CHASE_ID);
        expect(startPartyRun).not.toHaveBeenCalled();
        expect(run.partyRun()).toBe(false);
    });

    it('with company the run start goes to the party, and it is a party run (doc 68 §3.2 item 5b)', async () => {
        run.notePartyPresence(true);
        const { launch, startPartyRun, changeScene } = hubFor([], true);
        await launch(RASCAL_CHASE_ID);
        expect(startPartyRun).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID, undefined, { parked: undefined });
        expect(run.partyRun()).toBe(true);
        expect(changeScene).toHaveBeenCalledOnce();
    });

    it('with company a parked chase is resumed for the party on its parked floor', async () => {
        run.notePartyPresence(true);
        const { launch, startPartyRun } = hubFor([], true);
        await launch(RASCAL_CHASE_ID, parked(RASCAL_CHASE_ID, 2));
        expect(startPartyRun).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID, { floor: 2 }, { parked: parked(RASCAL_CHASE_ID, 2) });
        expect(run.consumeResume()!.floor).toBe(2);
    });

    it('Resume rebuilds the chase from its parked seed, on its parked floor, through the story run path', async () => {
        const { changeScene, launch } = hubFor();
        await launch(RASCAL_CHASE_ID, parked(RASCAL_CHASE_ID, 2));
        expect(run.storyRun()).toBe(CHASE);
        expect(run.isStoryRun()).toBe(true);
        expect(run.runSeed()).toBe(4242);
        expect(run.missionPlan()).toBeNull();
        const resume = run.consumeResume()!;
        expect(resume).toMatchObject({ floor: 2, belly: 61, inventory: [{ itemKey: 'apple', count: 2 }] });
        expect(changeScene).toHaveBeenCalledOnce();
    });

    it('a parked floor past the run\'s depth comes back on its last floor', async () => {
        const { launch } = hubFor();
        await launch(RASCAL_CHASE_ID, parked(RASCAL_CHASE_ID, CHASE.def.floors + 1));
        expect(run.consumeResume()!.floor).toBe(CHASE.def.floors);
    });

    it('saying "go" to the chase again with one parked resumes it rather than overwrite it', async () => {
        const { launch } = hubFor([parked(REGISTRY.id, 5, 1), parked(RASCAL_CHASE_ID, 2, 99)]);
        await launch(RASCAL_CHASE_ID);
        expect(run.runSeed()).toBe(99);
        expect(run.consumeResume()!.floor).toBe(2);
    });

    it('a fresh chase with nothing parked starts on floor 1 with no resume', async () => {
        const { launch } = hubFor([parked(REGISTRY.id, 5, 1)]);
        await launch(RASCAL_CHASE_ID);
        expect(run.storyRun()).toBe(CHASE);
        expect(run.consumeResume()).toBeNull();
    });
});

describe('the expedition board offers a parked story run first (R73)', () => {
    function boardHub(states: PmdRunState[], spentBeats: string[] = []) {
        const opened: PmdRunState[][] = [];
        const cleared: string[] = [];
        const returned: PmdRunState['inventory'] = [];
        const said: string[][] = [];
        let answer: unknown;
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 1,
            auth: { accountVersion: 1 },
            scene: { isActive: () => true },
            awaitRejoinFollow: async () => undefined, rescueOffers: { reconcile: async () => {} },
            run: { isActive: () => false },
            db: {
                listRunStates: async () => states.filter(state => !cleared.includes(state.dungeonId)),
                clearRunState: async (id: string) => { cleared.push(id); },
            },
            save: {
                returnParkedItems: async (state: PmdRunState) => { returned.push(...state.inventory); },
                creditParkedRunMoney: async () => false,
            },
            sayStory: async (lines: string[]) => { said.push(lines); },
            storyText: (key: string) => key,
            runDisplayName: (id: string) => id,
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [] },
            storyState: { hasBeat: async (beat: string) => spentBeats.includes(beat) },
            dialogService: {
                open: (_component: unknown, config: { data: { rows: { state: PmdRunState }[] } }) => {
                    opened.push(config.data.rows.map(row => row.state));
                    return { closed: of(answer) };
                },
            },
            launchStoryRun: vi.fn(async () => undefined),
            launchFrozenRun: vi.fn(async () => undefined),
        }) as Record<string, ReturnType<typeof vi.fn>>;
        const review = (result?: unknown) => {
            answer = result;
            return (HubWorldScene.prototype['reviewFrozenRuns'] as (this: unknown) => Promise<void>).call(hub);
        };
        return { hub, opened, cleared, returned, said, review };
    }

    it('keeps the story run\'s row, first, above an older expedition', async () => {
        const chase = parked(RASCAL_CHASE_ID, 2);
        const older = parked(REGISTRY.id, 5);
        const { opened, cleared, review } = boardHub([older, chase]);
        await review(undefined);
        expect(cleared).toEqual([]);
        expect(opened[0]).toEqual([chase, older]);
    });

    it('Resume on it goes through launchStoryRun with the parked state, never the gate\'s resume', async () => {
        const chase = parked(RASCAL_CHASE_ID, 2);
        const { hub, review } = boardHub([chase]);
        await review({ action: 'resume', state: chase });
        expect(hub['launchStoryRun']).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID, chase);
        expect(hub['launchFrozenRun']).not.toHaveBeenCalled();
    });

    it('retires a parked story run whose scene has already played, and an unknown id, each bag back home and said', async () => {
        const chase = { ...parked(RASCAL_CHASE_ID, 2), inventory: [{ itemKey: 'oran_berry', count: 3 }] };
        const gone = { ...parked('no-such-dungeon', 3), inventory: [{ itemKey: 'reviver_seed', count: 1, sticky: true }] };
        const { opened, cleared, returned, said, review } = boardHub([chase, gone], [CHASE.beat]);
        await review(undefined);
        expect(cleared).toEqual([RASCAL_CHASE_ID, 'no-such-dungeon']);
        expect(opened).toEqual([]);
        // Discord report 2026-12-09: these rows were cleared with the bag in them
        expect(returned).toEqual([
            { itemKey: 'oran_berry', count: 3 },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ]);
        expect(said).toEqual([[
            'story.hub.parked.retired.spent', 'story.hub.parked.retired.items',
            'story.hub.parked.retired.unknown', 'story.hub.parked.retired.items',
        ]]);
    });

    it('names it by its own name, never its raw id', () => {
        expect(storyRunDisplayName(RASCAL_CHASE_ID)).toBe('The Back Lanes');
        expect(runDisplayName(RASCAL_CHASE_ID, { boss: 'Rayquaza' } as never)).toBe('The Back Lanes');
        expect(storyRunDisplayName(REGISTRY.id)).toBeNull();
    });
});

/**
 * A story run left for later is started from the gate's Story tab (R74):
 * the gate closes with `{ kind: 'story-run' }`, and the square launches it
 * through `launchStoryRun` (which resumes a parked one), never `launchRun`.
 * Solo or in a party, as from the square (#6488).
 */
describe("the gate's Story tab starts a story run left for later (R74)", () => {
    function gateHub(options: { company: boolean }) {
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            selectOpen: false,
            cutsceneActive: false,
            dialogService: { hasOpenDialogs: () => false },
            worldMap: {
                isOpen: () => false,
                openGate: async () => ({ kind: 'story-run', runId: RASCAL_CHASE_ID }),
            },
            hubMenu: { open: () => false },
            chat: { inputCaptured: () => false },
            gallery: { open: () => false },
            progress: { whenLoaded: async () => undefined },
            layoutSeeds: { prepareFresh: vi.fn() },
            seededAttempts: { prepareToday: vi.fn() },
            pitGate: { cancel: vi.fn() },
            db: { listRunStates: async () => [] },
            session: { isActive: () => options.company, hasCompany: () => options.company },
            launchStoryRun: vi.fn(async () => undefined),
            launchRun: vi.fn(async () => undefined),
            launchPit: vi.fn(async () => undefined),
            launchRaid: vi.fn(async () => undefined),
        });
        const open = async () => {
            await (HubWorldScene.prototype['openDungeonSelect'] as (this: unknown) => Promise<void>).call(hub);
            // The gate's answer is handled after it closes.
            for (let i = 0; i < 5; i++) await Promise.resolve();
        };
        return { hub, open };
    }

    it('solo: the chase launches as the story run, never as a registry place', async () => {
        const { hub, open } = gateHub({ company: false });
        await open();
        expect(hub.launchStoryRun).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID);
        expect(hub.launchRun).not.toHaveBeenCalled();
        expect(hub.selectOpen).toBe(false);
    });

    it('asks for the next fresh expedition seed as the gate opens (doc 87 §9.2.3)', async () => {
        const { hub, open } = gateHub({ company: false });
        await open();
        expect(hub.layoutSeeds.prepareFresh).toHaveBeenCalledOnce();
        // And today's released seeds (doc 87 §5.2, SR-5).
        expect(hub.seededAttempts.prepareToday).toHaveBeenCalledOnce();
    });

    it('in a party the chase launches the same way, as the party\'s story run (#6488)', async () => {
        const { hub, open } = gateHub({ company: true });
        await open();
        expect(hub.launchStoryRun).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID);
        expect(hub.launchRun).not.toHaveBeenCalled();
    });
});
