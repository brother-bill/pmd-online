import { BAG_ROW_ART_PX, BAG_ROW_HEIGHT_PX, MOVE_ROW_TINT, rowTypeLength } from './list-rows.config';

describe('list rows config (doc 85 §9 Q4)', () => {
    it('draws a move row by its edge and badge only, with no whole-row tint, until the owner answers Q4', () => {
        expect(MOVE_ROW_TINT).toBe(false);
    });
});

describe('the bag row’s art and height (doc 85 §9 Q2)', () => {
    it('builds the recommended default until the owner answers Q2: 24 px art in a 36 px row', () => {
        expect(BAG_ROW_ART_PX).toBe(24);
        expect(BAG_ROW_HEIGHT_PX).toBe(36);
    });

    it('leaves the row room for its art', () => {
        expect(BAG_ROW_ART_PX).toBeLessThan(BAG_ROW_HEIGHT_PX);
    });

    it('states a length at the row’s type: px times the context’s font scale', () => {
        expect(rowTypeLength(BAG_ROW_HEIGHT_PX)).toBe('calc(36px * var(--ui-font-scale, 1))');
        expect(rowTypeLength(BAG_ROW_ART_PX)).toBe('calc(24px * var(--ui-font-scale, 1))');
    });
});
