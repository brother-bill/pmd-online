import type { Mission } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../testing/en-pack';
import { esInstant } from '../../../../../testing/es-pack';
import { missionTitle } from './mission-title';

/** A board job's title: the five special jobs (#7152), and the plain ones beside them. */

function job(over: Partial<Mission>): Mission {
    return {
        id: 'daily-1',
        kind: 'daily',
        type: 'defeat-outlaw',
        dungeonId: 'tiny-woods',
        targetFloor: 3,
        client: 'Pichu',
        target: 'Zubat',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
        ...over,
    };
}

const title = (over: Partial<Mission>) => missionTitle(job(over), enInstant);

describe('missionTitle', () => {
    it.each<[string, Partial<Mission>]>([
        ['Pichu: "Guard me from Zubat!"', { type: 'escort', variant: 'bodyguard' }],
        ['Pichu: "Bring out my treasure!"', { type: 'find-item', variant: 'treasure-hunt', target: 'box_deluxe' }],
        ['WANTED: Zubat, a thief on the run', { variant: 'thief' }],
        ['WANTED: Zubat and gang', { variant: 'monster-house' }],
        ['WANTED: Zubat, in disguise', { variant: 'impostor' }],
    ])('a special job reads %s', (text, over) => {
        expect(title(over)).toBe(text);
    });

    it.each<[string, Partial<Mission>]>([
        ['Pichu: "Please rescue Zubat!"', { type: 'rescue' }],
        ['WANTED: Zubat', { type: 'defeat-outlaw' }],
        ['Pichu: "Find my Oran Berry!"', { type: 'find-item', target: 'oran_berry' }],
        ['Pichu: "Deliver a Oran Berry!"', { type: 'deliver-item', target: 'oran_berry' }],
        ['Pichu: "Escort me, please!"', { type: 'escort' }],
    ])('a job with no variant still reads %s', (text, over) => {
        expect(title(over)).toBe(text);
    });

    it.each<[string, Partial<Mission>]>([
        ['Pichu: «¡Encuentra mi Baya Aranja!»', { type: 'find-item', target: 'oran_berry' }],
        ['Pichu: «¡Tráeme Baya Aranja!»', { type: 'deliver-item', target: 'oran_berry' }],
    ])('in Spanish the item is named in Spanish: %s', (text, over) => {
        expect(missionTitle(job(over), esInstant)).toBe(text);
    });

    it('a variant that does not fit its type, or lacks its target, reads as the base job', () => {
        expect(title({ type: 'rescue', variant: 'thief' })).toBe('Pichu: "Please rescue Zubat!"');
        expect(title({ type: 'escort', variant: 'bodyguard', target: undefined })).toBe('Pichu: "Escort me, please!"');
    });

    it('names a rescue code’s client in the player’s language', () => {
        expect(title({ type: 'escort', variant: 'bodyguard', client: 'A team far from home' })).toBe(
            `${enInstant('story.rescue_code.client.unknown')}: "Guard me from Zubat!"`,
        );
    });
});
