import { WIKI_SECTIONS } from '../wiki.content';
import { linkedMove, moveFragment, MOVES_SECTION_ID } from './move-link';

describe('a move’s address in the reader', () => {
    it('sits in the Moves section, the one that draws the list', () => {
        expect(WIKI_SECTIONS.filter(section => section.tool === 'move-list').map(section => section.id)).toEqual([MOVES_SECTION_ID]);
    });

    it('is read back as it was written, and is nothing for any other fragment', () => {
        expect(moveFragment('flamethrower')).toBe('moves?move=flamethrower');
        expect(linkedMove(moveFragment('flamethrower'))).toBe('flamethrower');
        for (const other of ['', 'moves', 'moves?', 'moves?move=', 'moves?type=fire', 'battle', 'damage-calculator?move=ember']) {
            expect(linkedMove(other), other).toBeNull();
        }
    });
});
