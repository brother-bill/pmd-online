import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rescueShortcutChance, rescueShortcutLength, rescueShortcutMaxSkipped, rescueShortcuts, type Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { CapRunKind } from '../progression/first-clear-cap';
import {
    firstBlockedFloor,
    rescueUnderWay,
    runMayHaveShortcuts,
    shortcutAtStairs,
    shortcutRankTier,
    storySceneFloors,
    type ShortcutJob,
    type ShortcutRun,
} from './rescue-shortcut';

const FLOORS = 50;
const EXPEDITION: ShortcutRun = { kind: 'expedition', storyDescent: false, cleared: true, hostFirstClear: false };

function job(id: string, type: Mission['type'], targetFloor: number, over: { kind?: Mission['kind']; done?: boolean } = {}): ShortcutJob {
    return { mission: { id, type, targetFloor, kind: over.kind ?? 'daily' }, done: over.done ?? false };
}
const sos = (id: string, floor: number, done = false) => job(id, 'rescue', floor, { kind: 'player-rescue', done });

describe('which runs may have shortcuts (doc 105 §3)', () => {
    const config = BALANCE.rescueShortcuts as { enabled: boolean };
    const shipped = config.enabled;
    beforeEach(() => { config.enabled = true; });
    afterEach(() => { config.enabled = shipped; });

    it('an expedition into a dungeon the whole team has cleared', () => {
        expect(runMayHaveShortcuts(EXPEDITION)).toBe(true);
    });

    it('never a dungeon this save, or anybody else in the party, has not cleared', () => {
        expect(runMayHaveShortcuts({ ...EXPEDITION, cleared: false })).toBe(false);
        expect(runMayHaveShortcuts({ ...EXPEDITION, hostFirstClear: true })).toBe(false);
    });

    it('never a dungeon the story has made shorter', () => {
        expect(runMayHaveShortcuts({ ...EXPEDITION, storyDescent: true })).toBe(false);
    });

    it.each(['pit', 'raid', 'seeded', 'dojo', 'story', 'tutorial'] satisfies CapRunKind[])('never a run of kind %s', kind => {
        expect(runMayHaveShortcuts({ ...EXPEDITION, kind })).toBe(false);
    });

    it('none at all while the switch is off', () => {
        config.enabled = false;
        expect(runMayHaveShortcuts(EXPEDITION)).toBe(false);
    });
});

it('ships switched on', () => {
    expect(BALANCE.rescueShortcuts.enabled).toBe(true);
});

describe('the odds by rank and by clears of the dungeon (doc 105 §4)', () => {
    const NORMAL = 1;
    const GOLD = 4;
    const DIAMOND = 5;
    const GUILDMASTER = 10;
    const percent = (rankTier: number, clears: number) => Math.round(rescueShortcutChance(shortcutRankTier(rankTier, clears)) * 100);

    it.each([
        // clears: 0, 9, 10, 14, 15, 20, 25, 30, 34, 35, 500
        ['Normal', NORMAL, [0, 0, 25, 25, 30, 35, 40, 45, 45, 50, 50]],
        ['Gold', GOLD, [0, 0, 25, 25, 30, 35, 40, 45, 45, 50, 50]],
        ['Diamond', DIAMOND, [25, 25, 25, 25, 30, 35, 40, 45, 45, 50, 50]],
        ['Hyper', 8, [40, 40, 40, 40, 45, 50, 50, 50, 50, 50, 50]],
        ['Guildmaster', GUILDMASTER, [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50]],
    ])('%s', (_name, tier, expected) => {
        expect([0, 9, 10, 14, 15, 20, 25, 30, 34, 35, 500].map(clears => percent(tier, clears))).toEqual(expected);
    });

    it('under ten clears are the rank\'s own, and never leave the ranks there are', () => {
        for (let tier = NORMAL; tier <= GUILDMASTER; tier++) {
            for (let clears = 0; clears <= 60; clears++) {
                const held = shortcutRankTier(tier, clears);
                if (clears < 10) expect(held).toBe(tier);
                // The wire takes 1 to 10 (`parseRunStart`), and the server allows for every rank there is
                expect(Number.isInteger(held) && held >= tier && held <= GUILDMASTER, `${tier}, ${clears}`).toBe(true);
            }
        }
    });

    it('a clear more keeps every shortcut a rescue under way had, in its place and as long', () => {
        let added = 0;
        for (let id = 0; id < 300; id++) {
            const rescue = { rescueId: `player-rescue-${id}`, targetFloor: 98 };
            let before = rescueShortcuts({ ...rescue, rankTier: NORMAL });
            for (let clears = 1; clears <= 40; clears++) {
                const now = rescueShortcuts({ ...rescue, rankTier: shortcutRankTier(NORMAL, clears) });
                expect(now).toEqual(expect.arrayContaining(before));
                added += now.length - before.length;
                before = now;
            }
        }
        expect(added).toBeGreaterThan(300);
    });
});

describe('which rescue the shortcuts are for (doc 105 §3)', () => {
    it.each([
        ['a player\'s SOS from the board', sos('rescue-42', 30)],
        ['a player\'s SOS by its code', sos('rescue-code-ABCDE', 30)],
        ['a rescue among the day\'s jobs', job('daily-2026-12-26-3', 'rescue', 30)],
    ])('%s, by its whole mission id', (_name, rescue) => {
        expect(rescueUnderWay([rescue], 1, FLOORS)).toEqual({ rescueId: rescue.mission.id, targetFloor: 30 });
    });

    it.each(['escort', 'deliver-item', 'defeat-outlaw', 'find-item'] as const)('never a job of type %s', type => {
        expect(rescueUnderWay([job('a', type, 30)], 1, FLOORS)).toBeNull();
    });

    it('never a story\'s own rescue, nor a run with no job', () => {
        expect(rescueUnderWay([job('story-a', 'rescue', 30, { kind: 'story' })], 1, FLOORS)).toBeNull();
        expect(rescueUnderWay([], 1, FLOORS)).toBeNull();
    });

    it('is the nearest one still to be done, then the next', () => {
        const near = sos('near', 25);
        const far = sos('far', 45);
        expect(rescueUnderWay([far, near], 3, FLOORS)?.rescueId).toBe('near');
        expect(rescueUnderWay([far, { ...near, done: true }], 25, FLOORS)?.rescueId).toBe('far');
        // On its floor it is still the nearest; once left behind it is out of reach
        expect(rescueUnderWay([far, near], 25, FLOORS)?.rescueId).toBe('near');
        expect(rescueUnderWay([far, near], 26, FLOORS)?.rescueId).toBe('far');
        expect(rescueUnderWay([near], 26, FLOORS)).toBeNull();
    });

    it('two on one floor give every member the same one, whatever the order', () => {
        expect(rescueUnderWay([sos('b', 30), sos('a', 30)], 1, FLOORS)?.rescueId).toBe('a');
        expect(rescueUnderWay([sos('a', 30), sos('b', 30)], 1, FLOORS)?.rescueId).toBe('a');
    });

    it('one past the dungeon\'s end waits on the last floor, where it is staged', () => {
        expect(rescueUnderWay([sos('a', 60)], 1, FLOORS)?.targetFloor).toBe(FLOORS);
    });
});

describe('the first floor that may not be passed (doc 105 §5)', () => {
    const rescue = { rescueId: 'sos', targetFloor: 50 };
    const blocked = (stairsFloor: number, jobs: ShortcutJob[], storyFloors: number[] = []) =>
        firstBlockedFloor({ stairsFloor, rescue, jobs: [sos('sos', 50), ...jobs], storyFloors, dungeonFloors: FLOORS });

    it('is none with the rescue alone', () => {
        expect(blocked(14, [])).toBeNull();
    });

    it.each(['rescue', 'escort', 'deliver-item', 'defeat-outlaw', 'find-item'] as const)('is the floor of another open job: %s', type => {
        expect(blocked(14, [job('other', type, 30)])).toBe(30);
    });

    it('is the nearest below these stairs, of jobs and story scenes alike', () => {
        const jobs = [job('a', 'escort', 40), job('b', 'find-item', 28), job('c', 'deliver-item', 9)];
        expect(blocked(14, jobs)).toBe(28);
        expect(blocked(14, jobs, [20])).toBe(20);
        expect(blocked(14, jobs, [14, 3])).toBe(28);
        expect(blocked(28, jobs)).toBe(40);
    });

    it('is not the floor of a job already done', () => {
        expect(blocked(14, [job('a', 'escort', 30, { done: true })])).toBeNull();
    });

    it('keeps a landing above it, and leaves no shortcut where fewer than 10 floors are left', () => {
        const shortcut = { stairsFloor: 14, lengthRoll: 0.999 };
        const run = { skippedFloors: 0, lastLandingFloor: null };
        const length = (jobs: ShortcutJob[]) => rescueShortcutLength(50, shortcut, { ...run, firstBlockedFloor: blocked(14, jobs) });
        expect(length([])).toBe(20);
        expect(length([job('a', 'escort', 27)])).toBe(11);
        expect(length([job('a', 'escort', 25)])).toBe(0);
    });
});

describe('the floors with a story scene (doc 105 §5)', () => {
    it('are the homes of the beats due in this dungeon', () => {
        expect(storySceneFloors(['act3.pachirisu-bound', 'act3.star-dreaming'], 'dark-crater')).toEqual([14]);
        expect(storySceneFloors(['act3.star-dreaming', 'act3.wingull-bound'], 'the-nightmare')).toEqual([6, 9]);
    });

    it('are none for a beat of the square, a boss or one this build does not know', () => {
        expect(storySceneFloors(['act3.darkrai', 'act1.vignette-bell', 'act9.unknown'], 'dark-crater')).toEqual([]);
        expect(storySceneFloors([], 'dark-crater')).toEqual([]);
    });
});

describe('the shortcut at one floor\'s stairs (doc 105 §4)', () => {
    /** An SOS from B50F with shortcuts at the stairs of B18F and B36F, at Diamond. */
    const run = {
        rankTier: 5, jobs: [sos('player-rescue-11', 50)], storyFloors: [], dungeonFloors: 56, skippedFloors: 0, lastLandingFloor: null,
    };
    const at = (stairsFloor: number, over: Partial<Parameters<typeof shortcutAtStairs>[0]> = {}) => shortcutAtStairs({ ...run, stairsFloor, ...over });

    it('is offered at those two floors and nowhere else', () => {
        const floors = Array.from({ length: 56 }, (_, i) => i + 1).filter(floor => at(floor));
        expect(floors).toEqual([18, 36]);
        expect(at(18)).toEqual({ stairsFloor: 18, landing: 30, skipped: 11, targetFloor: 50 });
    });

    it('is none below Diamond, with no rescue, or once the rescue is done', () => {
        expect(at(18, { rankTier: 4 })).toBeNull();
        expect(at(18, { jobs: [] })).toBeNull();
        expect(at(18, { jobs: [sos('player-rescue-11', 50, true)] })).toBeNull();
    });

    it('stops above a job or a story scene, and is none where that leaves too little', () => {
        const jobs = [...run.jobs, job('b', 'escort', 30)];
        expect(at(18, { jobs })?.landing).toBe(29);
        expect(at(18, { storyFloors: [30] })?.landing).toBe(29);
        expect(at(18, { storyFloors: [29] })).toBeNull();
    });

    it('counts what the run skipped and where it landed', () => {
        const most = rescueShortcutMaxSkipped(50);
        expect(at(36, { skippedFloors: 11, lastLandingFloor: 30 })!.skipped).toBeLessThanOrEqual(most - 11);
        expect(at(36, { skippedFloors: most - 9, lastLandingFloor: 20 })).toBeNull();
        expect(at(36, { skippedFloors: 11, lastLandingFloor: 34 })).toBeNull();
    });
});
