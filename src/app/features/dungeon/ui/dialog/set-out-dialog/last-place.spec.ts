import { describe, expect, it } from 'vitest';
import { CAMPAIGN_ROUTE, type RouteActState } from '../../../../story/lib/campaigns/campaign-route';
import { lastPlace, lastPlaceAct, lastPlaceItemId } from './last-place';
import { actItemId } from './set-out-rows';

const OPEN = { isUnlocked: () => true, isRegionArrived: () => true };
const TINY = { dungeonId: 'tiny-woods', regionId: 'the-hometown-wilds' };

describe('the dungeon the gate opens on (owner 2026-12-23)', () => {
    it('is the last one entered, with its region', () => {
        expect(lastPlace('tiny-woods', OPEN)).toEqual(TINY);
    });

    it('is nothing when there is none, it is gone, it is locked or its region is shut', () => {
        expect(lastPlace(undefined, OPEN)).toBeNull();
        expect(lastPlace('a-dungeon-no-longer-here', OPEN)).toBeNull();
        expect(lastPlace('tiny-woods', { ...OPEN, isUnlocked: () => false })).toBeNull();
        expect(lastPlace('tiny-woods', { ...OPEN, isRegionArrived: () => false })).toBeNull();
    });

    it('is under the act in progress first, else the latest act done, never a locked one', () => {
        const acts = CAMPAIGN_ROUTE.slice(0, 3).map(act => ({ ...act, dungeonIds: ['tiny-woods'] }));
        const pick = (...states: RouteActState[]) => lastPlaceAct(TINY, acts, act => states[acts.indexOf(act as never)]);
        expect(pick('done', 'current', 'locked')).toBe(acts[1]);
        expect(pick('done', 'done', 'locked')).toBe(acts[1]);
        expect(pick('locked', 'soon', 'locked')).toBeNull();
        expect(lastPlaceAct(TINY, [{ ...acts[0], dungeonIds: [] }], () => 'current')).toBeNull();
        expect(lastPlaceAct(null, acts, () => 'current')).toBeNull();
    });

    it("names its row: its act's copy on Story, its own in Free Exploration", () => {
        expect(lastPlaceItemId(TINY, CAMPAIGN_ROUTE[0])).toBe(`${actItemId(CAMPAIGN_ROUTE[0])}/tiny-woods`);
        expect(lastPlaceItemId(TINY, null)).toBe('tiny-woods');
    });
});
