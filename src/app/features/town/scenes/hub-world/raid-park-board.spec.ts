import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { ExpeditionRow } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { RAID_ID } from '../../../../shared/config/raid-config';
import type { ResolvedRaidWeek } from '../../../dungeon/services/raid-schedule.service';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';

/**
 * A Rest in the weekly raid parks it under `RAID_ID` ('weekly-raid'), and
 * the parked run carries the player's WHOLE bag (entering moves the home
 * bag into the run). The square's expedition board deleted every park whose
 * id was neither a registry dungeon's nor the pit's, so a Rest, or a reload
 * or a dropped tab mid-raid, came home to no resume prompt and an empty bag
 * (Discord dec7, 2026-12-06, the Kyogre raid).
 *
 * The board now keeps the raid's row, names it for its boss, resumes it
 * through the raid's own week gate, and an Abandon banks its bag as every
 * other park's does.
 */

const WEEK: ResolvedRaidWeek = {
    weekKey: '2026-W49',
    raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
    source: 'server',
};

function parkedRaid(overrides: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: RAID_ID,
        dungeonId: RAID_ID,
        runSeed: 31337,
        floorNumber: 6,
        belly: 70,
        inventory: [
            { itemKey: 'oran-berry', count: 4 },
            { itemKey: 'reviver-seed', count: 1 },
        ],
        money: 500,
        status: 'active',
        updatedAt: '2026-12-06T00:00:00.000Z',
        raidWeekKey: WEEK.weekKey,
        ...overrides,
    };
}

function boardHub(states: PmdRunState[]) {
    const opened: ExpeditionRow[][] = [];
    const cleared: string[] = [];
    const banked: PmdRunState['inventory'] = [];
    const earned: number[] = [];
    const returned: PmdRunState['inventory'] = [];
    let answer: unknown;
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        hubVisitId: 1,
        auth: { accountVersion: 1 },
        scene: { isActive: () => true },
        awaitRejoinFollow: async () => undefined,
        rescueOffers: { reconcile: async () => {} },
        run: { isActive: () => false },
        db: {
            listRunStates: async () => states.filter(state => !cleared.includes(state.dungeonId)),
            clearRunState: async (id: string) => { cleared.push(id); },
        },
        save: {
            returnParkedItems: async (state: PmdRunState, to: 'bag' | 'storage') => {
                (to === 'bag' ? returned : banked).push(...state.inventory);
            },
            creditParkedRunMoney: async (state: PmdRunState) => { if (state.money) earned.push(state.money); },
            holdSosWallets: async () => {},
        },
        sayStory: vi.fn(async () => undefined),
        runDisplayName: (id: string) => id,
        gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [] },
        storyState: { hasBeat: async () => false },
        raidSchedule: { current: () => WEEK, localWeek: () => WEEK },
        storyText: (key: string, params?: Record<string, string>) => (params?.['boss'] ? `${params['boss']} Raid` : key),
        dialogService: {
            open: (_component: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                opened.push(config.data.rows);
                const result = answer;
                answer = undefined; // the board reopens after an abandon; Later then
                return { closed: of(result) };
            },
        },
        launchFrozenRaid: vi.fn(async () => undefined),
        launchFrozenRun: vi.fn(async () => undefined),
        launchFrozenPit: vi.fn(),
        launchStoryRun: vi.fn(async () => undefined),
    });
    const review = (result?: unknown) => {
        answer = result;
        return (HubWorldScene.prototype['reviewFrozenRuns'] as (this: unknown) => Promise<void>).call(hub);
    };
    return { hub: hub as Record<string, ReturnType<typeof vi.fn>>, opened, cleared, banked, earned, returned, review };
}

describe('a parked raid on the expedition board (dec7: Rest wiped the bag)', () => {
    it('keeps the row, bag and all, named for its boss, never its raw id', async () => {
        const raid = parkedRaid();
        const { opened, cleared, review } = boardHub([raid]);
        await review(undefined);
        expect(cleared).toEqual([]);
        expect(opened).toHaveLength(1);
        expect(opened[0]).toEqual([{ state: raid, name: 'Kyogre Raid' }]);
    });

    it('lists it beside a parked expedition, and retires an unknown id with its bag and Poké handed back', async () => {
        const raid = parkedRaid();
        const other = { ...parkedRaid(), id: DUNGEON_REGISTRY[0].id, dungeonId: DUNGEON_REGISTRY[0].id, raidWeekKey: undefined };
        const { hub, opened, cleared, returned, earned, review } = boardHub([raid, other, parkedRaid({ id: 'gone', dungeonId: 'no-such-dungeon' })]);
        await review(undefined);
        expect(cleared).toEqual(['no-such-dungeon']);
        expect(returned).toEqual([
            { itemKey: 'oran-berry', count: 4 },
            { itemKey: 'reviver-seed', count: 1 },
        ]);
        expect(earned).toEqual([500]);
        expect(hub['sayStory']).toHaveBeenCalledOnce();
        expect(opened[0].map(row => row.state.dungeonId)).toEqual([RAID_ID, DUNGEON_REGISTRY[0].id]);
    });

    it('Resume goes through the raid path with the parked state, never the gate\'s expedition resume', async () => {
        const raid = parkedRaid();
        const { hub, review } = boardHub([raid]);
        await review({ action: 'resume', state: raid });
        expect(hub['launchFrozenRaid']).toHaveBeenCalledExactlyOnceWith(raid);
        expect(hub['launchFrozenRun']).not.toHaveBeenCalled();
    });

    it('Abandon banks the whole bag to storage and credits the locked Poké before clearing the park', async () => {
        const raid = parkedRaid();
        const { cleared, banked, earned, review } = boardHub([raid]);
        await review({ action: 'abandon', state: raid });
        expect(banked).toEqual([
            { itemKey: 'oran-berry', count: 4 },
            { itemKey: 'reviver-seed', count: 1 },
        ]);
        expect(earned).toEqual([500]);
        expect(cleared).toEqual([RAID_ID]);
    });
});

describe("a parked raid from a past week (the week gate's stale case)", () => {
    function raidHub() {
        const cleared: string[] = [];
        const banked: PmdRunState['inventory'] = [];
        const earned: number[] = [];
        const said: string[][] = [];
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            bagExtras: { moveOnSetOut: async () => undefined },
            raidSchedule: { resolve: async () => WEEK },
            run: { startRaidRun: vi.fn(() => true), setResume: vi.fn(), rerollFloorContents: vi.fn(), contentsSalt: () => null },
            settleFloorBoosts: vi.fn(async () => undefined),
            db: { clearRunState: async (id: string) => { cleared.push(id); } },
            save: {
                returnParkedItems: async (state: PmdRunState) => { banked.push(...state.inventory); },
                creditParkedRunMoney: async (state: PmdRunState) => { if (state.money) earned.push(state.money); },
            holdSosWallets: async () => {},
            },
            session: { isActive: () => false },
            storyText: (key: string) => key,
            sayStory: async (lines: string[]) => { said.push(lines); },
            changeScene: vi.fn(async () => undefined),
        });
        const launch = (state: PmdRunState) =>
            (HubWorldScene.prototype['launchFrozenRaid'] as (this: unknown, state: PmdRunState) => Promise<void>).call(hub, state);
        const run = (hub as { run: { rerollFloorContents: ReturnType<typeof vi.fn> } }).run;
        return { hub: hub as Record<string, { startRaidRun?: unknown } & ReturnType<typeof vi.fn>>, run, cleared, banked, earned, said, launch };
    }

    it('banks the bag and the Poké, retires the park, and says where they went', async () => {
        const { run, cleared, banked, earned, said, launch } = raidHub();
        await launch(parkedRaid({ raidWeekKey: '2026-W48' }));
        // Nothing resumes, so no visit rolls fresh items
        expect(run.rerollFloorContents).not.toHaveBeenCalled();
        expect(banked).toEqual([
            { itemKey: 'oran-berry', count: 4 },
            { itemKey: 'reviver-seed', count: 1 },
        ]);
        expect(earned).toEqual([500]);
        expect(cleared).toEqual([RAID_ID]);
        expect(said).toEqual([['story.hub.raid.stale.1', 'story.hub.raid.stale.2', 'story.hub.raid.stale.banked']]);
    });

    it('an empty park says nothing about storage', async () => {
        const { said, launch } = raidHub();
        await launch(parkedRaid({ raidWeekKey: '2026-W48', inventory: [], money: 0 }));
        expect(said).toEqual([['story.hub.raid.stale.1', 'story.hub.raid.stale.2']]);
    });

    it("this week's park resumes, and nothing is banked", async () => {
        const { hub, run, banked, cleared, launch } = raidHub();
        await launch(parkedRaid());
        expect(banked).toEqual([]);
        expect(cleared).toEqual([]);
        expect(hub['changeScene']).toHaveBeenCalledOnce();
        // A resume rolls the parked floors' items and shiny coats again
        // (`floor-contents.ts`, owner 2026-12-06)
        expect(run.rerollFloorContents).toHaveBeenCalledOnce();
    });
});

/**
 * The other half of the dec7 report: home from Save & leave, a 500 Poké
 * rescue thank-you notice came up where the resume prompt should have been.
 * The board had deleted the raid's park, so the first thing left to own the
 * screen was the thank-you. The square's entry runs the board before any
 * notice about somebody else, which only ever follows it: after Later, or
 * never when Resume leaves. The team's own finished jobs come before both
 * (owner 2026-12-27).
 */
describe('home with a parked raid: the board comes before any rescue thank-you', () => {
    /** The square's real entry flow over `boardHub`, with the board answered by `answer`. */
    function enteringHub(answer: (raid: PmdRunState) => unknown) {
        const raid = parkedRaid();
        const { hub } = boardHub([raid]);
        const order: string[] = [];
        let active = true;
        let running = false;
        Object.assign(hub, {
            scene: { isActive: () => active },
            run: { isActive: () => running },
            mapPreview: { active: () => false },
            homeDeeds: { healGrantedPlot: async () => {}, recoverInterruptedPurchase: async () => 'none' },
            crashReports: { reportRejection: () => () => undefined },
            dialogService: {
                open: (_component: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                    order.push(`board:${config.data.rows.map(row => row.name ?? row.state.dungeonId).join(',')}`);
                    return { closed: of(answer(raid)) };
                },
            },
            rescueTurnIn: { turnInCompleted: async () => [] },
            arrivalTurnIn: { turnInFinished: async () => { order.push('jobs'); return []; } },
            launchFrozenRaid: vi.fn(async () => {
                order.push('resume');
                running = true;
            }),
            rescueThanks: {
                recoverSends: async () => {},
                receivePending: async () => [{ fromName: 'Ash', teamName: 'Team Go', gift: { kind: 'poke', amount: 500 } }],
                announceHeld: async () => undefined,
                announce: async () => {
                    order.push('thanks');
                    // Nothing after the thank-you is this spec's business.
                    active = false;
                },
            },
        });
        (hub['save'] as unknown as Record<string, unknown>)['ensureCampLedger'] = async () => {};
        (hub['save'] as unknown as Record<string, unknown>)['pruneFreedPokemonRecords'] = async () => 0;
        const enter = () => (HubWorldScene.prototype['performHubEntryFlow'] as (this: unknown) => Promise<void>).call(hub);
        return { order, enter };
    }

    it('Later: the raid row is on the board, and the thank-you follows it', async () => {
        const { order, enter } = enteringHub(() => undefined);
        await enter();
        expect(order).toEqual(['jobs', 'board:Kyogre Raid', 'thanks']);
    });

    it('Resume: the raid is resumed and no thank-you is shown on the way out', async () => {
        const { order, enter } = enteringHub(raid => ({ action: 'resume', state: raid }));
        await enter();
        expect(order).toEqual(['jobs', 'board:Kyogre Raid', 'resume']);
    });
});
