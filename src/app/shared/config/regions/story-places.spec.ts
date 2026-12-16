import { emptyGateSnapshot } from '../../lib/progression-gate/gate';
import {
    EVENSONG_PLACE_ID,
    STORY_PLACE_GATES,
    STORY_PLACE_LOCKED_KEYS,
    STORY_PLACE_NAME_KEYS,
    storyPlaceOpen,
} from './story-places';

describe('story places', () => {
    it('opens Evensong only once epilogue.evensong is stamped', () => {
        const snapshot = emptyGateSnapshot();
        expect(storyPlaceOpen(EVENSONG_PLACE_ID, snapshot)).toBe(false);
        expect(storyPlaceOpen(EVENSONG_PLACE_ID, { ...snapshot, beats: new Set(['act4.epilogue.complete']) })).toBe(false);
        expect(storyPlaceOpen(EVENSONG_PLACE_ID, { ...snapshot, beats: new Set(['epilogue.evensong']) })).toBe(true);
    });

    it('never opens an id that is not a story place', () => {
        const snapshot = { ...emptyGateSnapshot(), beats: new Set(['epilogue.evensong']) };
        expect(storyPlaceOpen('nowhere', snapshot)).toBe(false);
        expect(storyPlaceOpen('toString', snapshot)).toBe(false);
    });

    it('gives every story place a name, a gate and a locked reason', () => {
        const ids = Object.keys(STORY_PLACE_NAME_KEYS);
        expect(Object.keys(STORY_PLACE_GATES).sort()).toEqual([...ids].sort());
        expect(Object.keys(STORY_PLACE_LOCKED_KEYS).sort()).toEqual([...ids].sort());
    });
});
