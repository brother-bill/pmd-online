import { describe, expect, it } from 'vitest';
import {
    describeStoryDevDiff,
    diffStoryDevRecords,
    emptyStoryDevRecord,
    storyDevDiffIsEmpty,
} from './story-dev-diff';
import type { StoryDevRecord } from './story-dev-diff';

/**
 * The what-changed readout after a story-browser jump (owner 2026-11-01):
 * the delta of two save records, newly-opened things first, everything the
 * jump took away listed too, and names where the ids would not read.
 */

const before: StoryDevRecord = {
    beats: ['act1.awakening', 'act1.tutorial'],
    flags: ['tutorial-child-found'],
    clears: [],
    dungeons: ['tiny-woods'],
    gates: [],
    rankTier: 1,
};

const after: StoryDevRecord = {
    beats: ['act1.awakening', 'act1.tutorial', 'act1.bidoof', 'act1.alakazam-sighting'],
    flags: ['tutorial-child-found', 'team-alakazam-intro', 'bossFirstMet.tiny-woods'],
    clears: ['tiny-woods'],
    dungeons: ['tiny-woods', 'thunderwave-cave', 'mt-steel'],
    gates: ['chat'],
    rankTier: 2,
};

describe('diffStoryDevRecords', () => {
    it('lists what each kind gained and lost, sorted, and the rank move', () => {
        const diff = diffStoryDevRecords(before, after);
        expect(diff.beats).toEqual({ added: ['act1.alakazam-sighting', 'act1.bidoof'], removed: [] });
        expect(diff.flags.added).toEqual(['bossFirstMet.tiny-woods', 'team-alakazam-intro']);
        expect(diff.clears).toEqual({ added: ['tiny-woods'], removed: [] });
        expect(diff.dungeons).toEqual({ added: ['mt-steel', 'thunderwave-cave'], removed: [] });
        expect(diff.gates).toEqual({ added: ['chat'], removed: [] });
        expect(diff.rank).toEqual({ before: 1, after: 2 });
        expect(storyDevDiffIsEmpty(diff)).toBe(false);
    });

    it('a jump backwards shows what the wipe took away', () => {
        const diff = diffStoryDevRecords(after, before);
        expect(diff.beats.removed).toEqual(['act1.alakazam-sighting', 'act1.bidoof']);
        expect(diff.dungeons.removed).toEqual(['mt-steel', 'thunderwave-cave']);
        expect(diff.gates.removed).toEqual(['chat']);
        expect(diff.rank).toEqual({ before: 2, after: 1 });
    });

    it('two equal records are an empty diff, whatever the order of the ids', () => {
        const shuffled: StoryDevRecord = { ...after, beats: [...after.beats].reverse(), dungeons: [...after.dungeons].reverse() };
        const diff = diffStoryDevRecords(after, shuffled);
        expect(storyDevDiffIsEmpty(diff)).toBe(true);
        expect(diff.rank).toBeNull();
    });
});

describe('describeStoryDevDiff', () => {
    it('reads newly-opened things first, named, then what went away', () => {
        const lines = describeStoryDevDiff(diffStoryDevRecords(before, after), {
            dungeon: id => ({ 'mt-steel': 'Mt. Steel', 'thunderwave-cave': 'Thunderwave Cave', 'tiny-woods': 'Tiny Woods' })[id] ?? id,
            gate: id => (id === 'chat' ? 'Quick Chat' : id),
        });
        expect(lines).toEqual([
            'Dungeons unlocked: Mt. Steel, Thunderwave Cave.',
            'Features opened: Quick Chat.',
            'Beats set: act1.alakazam-sighting, act1.bidoof.',
            'Flags set: bossFirstMet.tiny-woods, team-alakazam-intro.',
            'Clears recorded: Tiny Woods.',
            'Rank tier 1 to 2.',
        ]);
    });

    it('a backwards jump reads as locked, closed and cleared', () => {
        const lines = describeStoryDevDiff(diffStoryDevRecords(after, before));
        expect(lines[0]).toBe('Rank tier 2 to 1.');
        expect(lines).toContain('Dungeons locked again: mt-steel, thunderwave-cave.');
        expect(lines).toContain('Features closed again: chat.');
        expect(lines).toContain('Beats cleared: act1.alakazam-sighting, act1.bidoof.');
        expect(lines).toContain('Clears removed: tiny-woods.');
    });

    it('says so when nothing changed', () => {
        expect(describeStoryDevDiff(diffStoryDevRecords(emptyStoryDevRecord(), emptyStoryDevRecord()))).toEqual([
            'Nothing changed.',
        ]);
    });
});
