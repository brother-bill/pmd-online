import type { Mission } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../config/dungeon-registry';
import { hasNotices, placeRequests, requestCounts, requestTitle, takenMissions } from './place-requests';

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

    it('counts per place; a claimed doc is neither taken nor on the board', () => {
        const counts = requestCounts(board, docs);
        expect(counts.get(TINY)).toEqual({ board: 1, taken: 2 });
        expect(counts.get(OTHER)).toEqual({ board: 1, taken: 0 });
        expect(hasNotices(counts, TINY)).toBe(true);
        expect(hasNotices(counts, 'nowhere')).toBe(false);
        expect(takenMissions(docs).map(entry => entry.docId)).toEqual(['b1', 'story-x']);
    });

    it('an unknown mission type falls back to the client name', () => {
        expect(requestTitle(t, mission('x', TINY, 'mystery'))).toBe('Pidgey');
    });
});
