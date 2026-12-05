import { mapDexStatus } from './dex-status';

describe('move rules: dex status ids', () => {
    it("maps the dex's ids to the dungeon's statuses, and refuses the rest", () => {
        expect(mapDexStatus('flinch')).toBe('cringe');
        expect(mapDexStatus('partiallytrapped')).toBe('immobilized');
        expect(mapDexStatus('par')).toBe('paralysis');
        expect(mapDexStatus('protect')).toBeNull();
    });
});
