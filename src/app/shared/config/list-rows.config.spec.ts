import { BAG_ROW_ART_PX, MOVE_ROW_TINT } from './list-rows.config';

describe('list rows config (doc 85 §9 Q4)', () => {
    it('draws a move row by its edge and badge only, with no whole-row tint, until the owner answers Q4', () => {
        expect(MOVE_ROW_TINT).toBe(false);
    });
});

describe('the bag row’s art (doc 85 §9 Q2, owner 2026-12-20)', () => {
    it('draws the dungeon bag’s sprite in a 16 design px box', () => {
        expect(BAG_ROW_ART_PX).toBe(16);
    });
});
