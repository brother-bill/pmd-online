import { describe, expect, it } from 'vitest';
import { dungeonIdsInRegion, REGIONS } from '../../../../../shared/config/regions/regions.config';
import { PIT_ID } from '../../../../../shared/config/pit-config';
import { inBoardRegion, scopeToRegion } from './region-board-scope';

const [HOME, COAST] = [REGIONS[0].id, REGIONS[1].id];
const homeDungeon = dungeonIdsInRegion(HOME)[0];
const coastDungeon = dungeonIdsInRegion(COAST)[0];

interface Posting { readonly id: string; readonly dungeonId: string }
const postings: readonly Posting[] = [
    { id: 'a', dungeonId: homeDungeon },
    { id: 'b', dungeonId: coastDungeon },
    { id: 'c', dungeonId: homeDungeon },
    { id: 'd', dungeonId: PIT_ID },
    { id: 'e', dungeonId: 'no-such-dungeon' },
];
const ids = (list: readonly Posting[]) => list.map(p => p.id);

describe('region board scope (doc 68 §5)', () => {
    it('is the square board, unchanged, with no region', () => {
        expect(scopeToRegion(postings, undefined, p => p.dungeonId)).toBe(postings);
        expect(inBoardRegion(PIT_ID, undefined)).toBe(true);
    });

    it("keeps only the postings whose dungeon is in the region, in the square's order", () => {
        expect(ids(scopeToRegion(postings, HOME, p => p.dungeonId))).toEqual(['a', 'c']);
        expect(ids(scopeToRegion(postings, COAST, p => p.dungeonId))).toEqual(['b']);
    });

    it('shows no dungeon outside every region: the Pit, an unknown id', () => {
        for (const region of REGIONS) {
            expect(inBoardRegion(PIT_ID, region.id)).toBe(false);
            expect(inBoardRegion('no-such-dungeon', region.id)).toBe(false);
        }
    });

    it('puts every placed dungeon on exactly one region board', () => {
        for (const region of REGIONS) {
            for (const id of dungeonIdsInRegion(region.id)) {
                expect(REGIONS.filter(r => inBoardRegion(id, r.id)).map(r => r.id)).toEqual([region.id]);
            }
        }
    });

    it('shows nothing for a region id the config does not know', () => {
        expect(scopeToRegion(postings, 'no-such-region', p => p.dungeonId)).toEqual([]);
    });
});
