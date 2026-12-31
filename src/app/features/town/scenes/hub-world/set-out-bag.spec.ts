import { afterEach, describe, expect, it, vi } from 'vitest';

import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { HubWorldScene } from './hub-world.scene';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { STORY_RUNS } from '../../../story/config/story-runs.config';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * Every way out of the square into a dungeon that carries the town bag packs
 * it first (`packForRun`, doc 104 §7): once, after the run started, so nothing
 * can refuse it any more, and before the party is told, so nobody waits
 * underground while this player reads what stays behind.
 *
 * The real launches over a stand-in square, which logs their order.
 */
const DUNGEON = DUNGEON_REGISTRY[0];
const STORY_ID = Object.keys(STORY_RUNS)[0];
const WEEK = { weekKey: '2026-W52', raid: { boss: 'Kyogre' } };

const parked = (dungeonId: string): PmdRunState => ({
    id: dungeonId, dungeonId, runSeed: 7, floorNumber: 3, belly: 60, status: 'active', updatedAt: '2026-12-25T00:00:00.000Z',
    inventory: [{ itemKey: 'reviver_seed', count: 4 }],
}) as PmdRunState;

function square(states: PmdRunState[] = []) {
    const order: string[] = [];
    const log = (what: string, answer?: unknown) => vi.fn(async () => { order.push(what); return answer; });
    const starts = new Set(['startRun', 'startPitRun', 'startRaidRun', 'startStoryRun']);
    // A run that takes every order; starting it is logged
    const run = new Proxy({}, {
        get: (_run, key) => (...args: unknown[]) => {
            if (starts.has(String(key))) order.push('started');
            if (starts.has(String(key))) return true;
            if (key === 'totalFloors') return 9;
            if (key === 'peekResumeFloor') return 3;
            return ['isActive', 'leftThisSession', 'hasPinnedSeed', 'isArenaFloor'].includes(String(key)) ? false : args.length ? undefined : null;
        },
    });
    const moveOnSetOut = vi.fn(async (_parked: PmdRunState | null, alive: () => boolean) => {
        order.push('packed');
        expect(alive()).toBe(true);
    });
    const reportRejection = vi.fn((_where: string) => () => undefined);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1,
        scene: { isActive: () => true },
        run,
        db: { listRunStates: async () => states },
        bagExtras: { moveOnSetOut },
        crashReports: { reportRejection },
        session: { isActive: () => true, hasCompany: () => true, supportsPitOrder: () => true, broadcastRunStart: () => { order.push('party told'); } },
        storyClock: { gameDay: () => '2027-01-04' },
        startPartyRun: log('party told'),
        guildRegistry: { requestRunNumber: async () => 'no-answer' },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        settleFloorBoosts: vi.fn(async () => undefined),
        floorExtras: () => ({}),
        pitPartyReady: async () => true,
        claimedRescueSeed: async () => null,
        layoutSeeds: { takeFresh: async () => ({ publicSeed: 1, layoutSeed: 1, layoutSource: 'offline' }) },
        storyDirector: { bossBeatAt: async () => null },
        raidSchedule: { resolve: async () => WEEK },
        signalCarriedRescues: vi.fn(),
        closeGateUi: vi.fn(),
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
        changeScene: log('left'),
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
    return { order, call, moveOnSetOut, reportRejection };
}

type Square = ReturnType<typeof square>;
const follow = (dungeonId: string): Partial<RunStartPayload> => ({ dungeonId, runSeed: 7, floor: 3, runId: 'r' });
const expedition = parked(DUNGEON.id);
const raid = { ...parked(RAID_ID), raidWeekKey: WEEK.weekKey };
const story = parked(STORY_ID);
const pit = parked(PIT_ID);

const STARTS: { name: string; go: (s: Square) => Promise<unknown>; states?: PmdRunState[]; packs: PmdRunState | null }[] = [
    { name: 'a dungeon', go: s => s.call('launchRun', DUNGEON), packs: null },
    { name: 'the Pit', go: s => s.call('launchPit'), packs: null },
    { name: 'the raid', go: s => s.call('launchRaid'), packs: null },
    { name: 'a story run', go: s => s.call('launchStoryRun', STORY_ID), packs: null },
    { name: 'a parked dungeon run', go: s => s.call('launchFrozenRun', DUNGEON, expedition), packs: expedition },
    { name: 'a parked raid', go: s => s.call('launchFrozenRaid', raid), packs: raid },
    { name: 'a parked story run', go: s => s.call('launchStoryRun', STORY_ID, story), packs: story },
];
const FOLLOWS: typeof STARTS = [
    { name: 'the party', go: s => s.call('followPartyRun', follow(DUNGEON.id)), packs: null },
    { name: 'the party into our own parked run', states: [expedition], go: s => s.call('followPartyRun', follow(DUNGEON.id)), packs: expedition },
    // The service leaves the bag alone for it (`bag-extras.service.spec.ts`)
    { name: 'the party into our own parked Pit run', states: [pit], go: s => s.call('followPartyRun', follow(PIT_ID)), packs: pit },
];

afterEach(() => vi.restoreAllMocks());

describe('setting out packs the bag, bag limits on', () => {
    useBagLimits(true);

    it.each(STARTS)('$name: after it started, before the party is told', async ({ go, packs }) => {
        const s = square();
        await go(s);
        expect(s.order).toEqual(['started', 'packed', 'party told', 'left']);
        expect(s.moveOnSetOut).toHaveBeenCalledExactlyOnceWith(packs, expect.any(Function));
    });

    it.each(FOLLOWS)('following $name: before leaving the square', async ({ go, states, packs }) => {
        const s = square(states);
        await go(s);
        expect(s.order).toEqual(['started', 'packed', 'left']);
        expect(s.moveOnSetOut).toHaveBeenCalledExactlyOnceWith(packs, expect.any(Function));
    });

    it('a move that fails is reported, and the team still leaves', async () => {
        const s = square();
        s.moveOnSetOut.mockRejectedValueOnce(new Error('write refused'));
        await s.call('launchRun', DUNGEON);
        expect(s.reportRejection).toHaveBeenCalledExactlyOnceWith('hub/set-out-bag');
        expect(s.order.at(-1)).toBe('left');
    });
});

describe('bag limits off', () => {
    useBagLimits(false);

    it('nothing is packed', async () => {
        const s = square();
        await s.call('launchRun', DUNGEON);
        expect(s.moveOnSetOut).not.toHaveBeenCalled();
        expect(s.order).toEqual(['started', 'party told', 'left']);
    });
});
