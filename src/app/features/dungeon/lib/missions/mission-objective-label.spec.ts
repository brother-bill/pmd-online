import type { Mission } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { enInstant, esInstant } from '../../../../../testing/en-pack';
import { missionObjectiveLabel } from './mission-objective-label';

/** The HUD tracker's line: the five special jobs (#7152), and the plain ones beside them. */

function job(over: Partial<Mission>): Mission {
    return {
        id: 'daily-1',
        kind: 'daily',
        type: 'defeat-outlaw',
        dungeonId: 'tiny-woods',
        targetFloor: 5,
        client: 'Pichu',
        target: 'Zubat',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
        ...over,
    };
}

/** Staged on B3F, whatever `targetFloor` says: the caller resolves the floor. */
const label = (over: Partial<Mission>) => missionObjectiveLabel(job(over), 3, enInstant);

describe('missionObjectiveLabel', () => {
    it.each<[string, Partial<Mission>]>([
        ['Guard Pichu and defeat Zubat on B3F', { type: 'escort', variant: 'bodyguard' }],
        ['Carry the Deluxe Box off B3F', { type: 'find-item', variant: 'treasure-hunt', target: 'box_deluxe' }],
        ['Catch the thief Zubat on B3F', { variant: 'thief' }],
        ['Defeat Zubat and its gang on B3F', { variant: 'monster-house' }],
        ['Defeat the disguised outlaw Zubat on B3F', { variant: 'impostor' }],
    ])('a special job reads %s', (text, over) => {
        expect(label(over)).toBe(text);
    });

    it.each<[string, Partial<Mission>]>([
        ['Rescue Zubat on B3F', { type: 'rescue' }],
        ['Defeat outlaw Zubat on B3F', { type: 'defeat-outlaw' }],
        ['Deliver Oran Berry to Pichu on B3F', { type: 'deliver-item', target: 'oran_berry' }],
        ['Find Oran Berry on B3F (keep it to the exit)', { type: 'find-item', target: 'oran_berry' }],
        ['Find the item on B3F (keep it to the exit)', { type: 'find-item', target: undefined }],
        ['Escort Pichu to B3F', { type: 'escort' }],
        ['A request on B3F', { type: 'mystery' as Mission['type'] }],
    ])('a job with no variant still reads %s', (text, over) => {
        expect(label(over)).toBe(text);
    });

    it("names a job's item in the player's language", () => {
        const es = (over: Partial<Mission>) => missionObjectiveLabel(job(over), 3, esInstant);
        expect(es({ type: 'deliver-item', target: 'oran_berry' })).toContain('Baya Aranja');
        expect(es({ type: 'find-item', target: 'oran_berry' })).toContain('Baya Aranja');
    });

    it('a variant without the target it needs reads as the base job', () => {
        expect(label({ type: 'escort', variant: 'bodyguard', target: undefined })).toBe('Escort Pichu to B3F');
    });
});
