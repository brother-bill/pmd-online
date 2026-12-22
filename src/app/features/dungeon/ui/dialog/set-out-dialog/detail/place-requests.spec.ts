import type { Mission } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../../testing/es-pack';
import { DUNGEON_REGISTRY } from '../../../../../../shared/config/dungeon-registry';
import {
    hasNotices,
    placeRequests,
    regionRequestCounts,
    requestCounts,
    requestCountsSpoken,
    requestTitle,
    takenMissions,
} from './place-requests';

/**
 * Requests for this place (doc 69 §4 [P] 5, ticket G4) and the counts the
 * "with notices" filter and the row chips read.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const TINY = DUNGEON_REGISTRY[0].id;
const OTHER = DUNGEON_REGISTRY[1].id;

function mission(id: string, dungeonId: string, type = 'rescue'): Mission {
    return {
        id,
        type,
        client: 'Pidgey',
        target: 'Caterpie',
        dungeonId,
        targetFloor: 2,
        difficulty: 1,
    } as unknown as Mission;
}

describe('place requests (G4)', () => {
    const board = [mission('b1', TINY), mission('b2', TINY, 'escort'), mission('b3', OTHER)];
    const docs = [
        { id: 'b1', status: 'accepted', missionJson: mission('b1', TINY) },
        { id: 'story-x', status: 'accepted', missionJson: mission('story-x', TINY, 'defeat-outlaw') },
        { id: 'old', status: 'claimed', missionJson: mission('old', TINY) },
    ];

    it('taken first (by doc id, the Accepted row id), then untaken notices; each states itself in words', () => {
        const rows = placeRequests(t, TINY, board, docs);
        expect(rows.map(r => r.id)).toEqual(['taken:b1', 'taken:story-x', 'board:b2']);
        expect(rows.map(r => r.boardTab)).toEqual(['accepted', 'accepted', 'daily']);
        expect(rows[0].stateText).toBe(t('set_out.requests.state.taken'));
        expect(rows[2].stateText).toBe(t('set_out.requests.state.board'));
        expect(rows[0].title).toBe(t('set_out.requests.type.rescue', { client: 'Pidgey', target: 'Caterpie' }));
        expect(rows[1].title).toBe(t('set_out.requests.type.outlaw', { target: 'Caterpie' }));
        expect(rows[2].aria).toBe(
            t('set_out.requests.row_aria', { title: rows[2].title, detail: rows[2].detail, state: rows[2].stateText }),
        );
    });

    it('names the item of a find and a deliver request in the player\'s language', () => {
        const find = { ...mission('f', TINY, 'find-item'), target: 'oran_berry' } as Mission;
        const deliver = { ...mission('d', TINY, 'deliver-item'), target: 'oran_berry' } as Mission;
        expect(requestTitle(esInstant, find)).toBe('Encontrar Baya Aranja para Pidgey');
        expect(requestTitle(esInstant, deliver)).toBe('Entregar Baya Aranja a Pidgey');
        expect(requestTitle(t, find)).toContain('Oran Berry');
        // The row's spoken name carries the same title.
        expect(placeRequests(esInstant, TINY, [find], [])[0].aria).toContain('Encontrar Baya Aranja para Pidgey');
    });

    it('counts per place; a claimed doc is neither taken nor on the board', () => {
        const counts = requestCounts(board, docs);
        expect(counts.get(TINY)).toEqual({ story: 0, board: 1, taken: 2 });
        expect(counts.get(OTHER)).toEqual({ story: 0, board: 1, taken: 0 });
        expect(hasNotices(counts, TINY)).toBe(true);
        expect(hasNotices(counts, 'nowhere')).toBe(false);
        expect(takenMissions(docs).map(entry => entry.docId)).toEqual(['b1', 'story-x']);
    });

    describe('story quests count as requests (owner 2026-11-06)', () => {
        const quest = (dungeonId: string) => ({ mission: { dungeonId } });

        it('a story-only place has requests, counted as story', () => {
            const counts = requestCounts([], [], [quest(TINY)]);
            expect(counts.get(TINY)).toEqual({ story: 1, board: 0, taken: 0 });
            expect(hasNotices(counts, TINY)).toBe(true);
            expect(hasNotices(counts, OTHER)).toBe(false);
        });

        it('a board-only place counts no story', () => {
            const counts = requestCounts([mission('b3', OTHER)], [], [quest(TINY)]);
            expect(counts.get(OTHER)).toEqual({ story: 0, board: 1, taken: 0 });
            expect(hasNotices(counts, OTHER)).toBe(true);
        });

        it('a mixed place keeps each kind apart', () => {
            const counts = requestCounts(board, docs, [quest(TINY), quest(TINY)]);
            expect(counts.get(TINY)).toEqual({ story: 2, board: 1, taken: 2 });
            expect(counts.get(OTHER)).toEqual({ story: 0, board: 1, taken: 0 });
        });

        it('says the counts story first, and nothing for none', () => {
            expect(requestCountsSpoken(t, { story: 2, board: 1, taken: 2 })).toBe(
                [
                    t('set_out.row.story', { count: 2 }),
                    t('set_out.row.board', { count: 1 }),
                    t('set_out.row.taken', { count: 2 }),
                ].join(', '),
            );
            expect(requestCountsSpoken(t, { story: 1, board: 0, taken: 0 })).toBe(t('set_out.row.story', { count: 1 }));
            expect(requestCountsSpoken(t, null)).toBe('');
        });

        it('a map node sums its open places only, and has no pin without requests', () => {
            const counts = requestCounts(board, docs, [quest(TINY), quest(OTHER)]);
            expect(regionRequestCounts(counts, [TINY, OTHER], () => true)).toEqual({ story: 2, board: 2, taken: 2 });
            expect(regionRequestCounts(counts, [TINY, OTHER], id => id === OTHER)).toEqual({
                story: 1,
                board: 1,
                taken: 0,
            });
            expect(regionRequestCounts(counts, [TINY], () => false)).toBeNull();
            expect(regionRequestCounts(counts, ['nowhere'], () => true)).toBeNull();
        });
    });

    it.each<[string, Partial<Mission>]>([
        ['Guard Pidgey from Caterpie', { type: 'escort', variant: 'bodyguard' }],
        [
            "Bring out Pidgey's treasure, the Deluxe Box",
            { type: 'find-item', variant: 'treasure-hunt', target: 'box_deluxe' },
        ],
        ['Catch the thief Caterpie', { type: 'defeat-outlaw', variant: 'thief' }],
        ['Defeat Caterpie and its gang', { type: 'defeat-outlaw', variant: 'monster-house' }],
        ['Defeat the disguised outlaw Caterpie', { type: 'defeat-outlaw', variant: 'impostor' }],
    ])('a special job (#7152) reads %s', (text, over) => {
        expect(requestTitle(t, { ...mission('x', TINY), ...over })).toBe(text);
    });

    it.each<[string, Partial<Mission>]>([
        ['Escort Pidgey', { type: 'escort' }],
        ['Find a Oran Berry for Pidgey', { type: 'find-item', target: 'oran_berry' }],
        ['Drive off the outlaw Caterpie', { type: 'defeat-outlaw' }],
        ['Escort Pidgey', { type: 'escort', variant: 'thief' }],
    ])('a job with no variant, or one that does not fit, still reads %s', (text, over) => {
        expect(requestTitle(t, { ...mission('x', TINY), ...over })).toBe(text);
    });

    it('an unknown mission type falls back to the client name', () => {
        expect(requestTitle(t, mission('x', TINY, 'mystery'))).toBe('Pidgey');
    });
});
