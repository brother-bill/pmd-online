import { MOVE_ROW_TINT } from './list-rows.config';

describe('list rows config (doc 85 §9 Q4)', () => {
    it('draws a move row by its edge and badge only, with no whole-row tint, until the owner answers Q4', () => {
        expect(MOVE_ROW_TINT).toBe(false);
    });
});
