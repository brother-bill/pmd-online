import { describe, expect, it } from 'vitest';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { STORY_ROADS } from '../../../../shared/config/regions/regions.config';
import { BUILT_IN_STORY_CAMPAIGNS } from './index';
import {
    CAMPAIGN_ROUTE,
    currentRouteAct,
    isRouteRequired,
    isRouteStillRequired,
    requiredGroupsOf,
    requiredMet,
    routeActOf,
    routeActStates,
    routeBeats,
} from './campaign-route';

/**
 * `CAMPAIGN_ROUTE` (doc 69 §9, D2): derived from the campaign modules, and
 * held to the approved acts: 1 to 4 (Act 4, doc 71, approved 2026-11-03).
 * Adding an act here is a product decision, so this spec fails until the
 * owner makes it (doc 69 §12 risk 10).
 */

describe('CAMPAIGN_ROUTE (G5, R3)', () => {
    it('is exactly the four approved acts, in order, each a registered campaign', () => {
        expect(CAMPAIGN_ROUTE.map(act => act.act)).toEqual([1, 2, 3, 4]);
        const ids = BUILT_IN_STORY_CAMPAIGNS.map(c => c.id);
        for (const act of CAMPAIGN_ROUTE) expect(ids).toContain(act.campaignId);
    });

    it('every dungeon is real and placed in a region, and every required one is on its route', () => {
        for (const act of CAMPAIGN_ROUTE) {
            for (const id of act.dungeonIds) expect(getDungeonById(id), id).toBeDefined();
            for (const group of act.requiredGroups) for (const id of group) expect(act.dungeonIds).toContain(id);
            expect(act.stops.flatMap(stop => stop.dungeonIds).sort()).toEqual([...act.dungeonIds].sort());
        }
    });

    it("Act 1 is dungeons 1 to 10 with seven required (doc 68's 7 / 10)", () => {
        const act1 = CAMPAIGN_ROUTE[0];
        expect(act1.dungeonIds).toHaveLength(10);
        expect(act1.requiredGroups).toHaveLength(7);
        expect(isRouteRequired(act1, 'frosty-forest')).toBe(true);
        expect(act1.opensAfter).toBeNull();
    });

    it("Act 3's dragon choice is one group met by either side", () => {
        const act3 = CAMPAIGN_ROUTE[2];
        const choice = act3.requiredGroups.find(group => group.length > 1);
        expect(choice).toBeDefined();
        expect([...choice!].sort()).toEqual(['far-amp-plains', 'wyvern-hill']);
        const without = requiredMet(act3, () => false);
        const one = requiredMet(act3, id => id === 'wyvern-hill');
        const both = requiredMet(act3, id => id === 'wyvern-hill' || id === 'far-amp-plains');
        expect(one - without).toBe(1);
        expect(both).toBe(one);
        expect(routeActOf('wyvern-hill')?.act).toBe(3);
    });

    it('one dragon door stops being required once the other is cleared (player report 2026-12-19)', () => {
        const act3 = CAMPAIGN_ROUTE[2];
        const clearedOf = (...ids: string[]) => (id: string) => ids.includes(id);
        // Neither cleared: both are the act's (one of two).
        expect(isRouteStillRequired(act3, 'far-amp-plains', clearedOf())).toBe(true);
        expect(isRouteStillRequired(act3, 'wyvern-hill', clearedOf())).toBe(true);
        // Wyvern Hill cleared: Far Amp Plains is a side trip, Wyvern Hill stays required.
        expect(isRouteStillRequired(act3, 'far-amp-plains', clearedOf('wyvern-hill'))).toBe(false);
        expect(isRouteStillRequired(act3, 'wyvern-hill', clearedOf('wyvern-hill'))).toBe(true);
        // The mirror.
        expect(isRouteStillRequired(act3, 'wyvern-hill', clearedOf('far-amp-plains'))).toBe(false);
        // Both cleared: the act needs neither alone.
        expect(isRouteStillRequired(act3, 'far-amp-plains', clearedOf('wyvern-hill', 'far-amp-plains'))).toBe(false);
        // A sole requirement stays one whatever else is cleared, and an optional place never is.
        const sole = act3.requiredGroups.find(group => group.length === 1)![0];
        expect(isRouteStillRequired(act3, sole, () => true)).toBe(true);
        const optional = act3.dungeonIds.find(id => !isRouteRequired(act3, id))!;
        expect(isRouteStillRequired(act3, optional, () => false)).toBe(false);
    });

    it("Act 4 is the map's road: its eight doors, six required, opened by Act 3 and never the epilogue", () => {
        const act4 = CAMPAIGN_ROUTE[3];
        expect(act4.campaignId).toBe('act4');
        expect(act4.released).toBe(true);
        expect(act4.opensAfter).toBe('act3.complete');
        expect(act4.completionBeat).toBe('act4.complete');
        const road = STORY_ROADS.find(entry => entry.id === 'the-map-road')!;
        expect([...act4.dungeonIds].sort()).toEqual([...road.dungeonIds].sort());
        expect(act4.requiredGroups).toEqual([
            ['apple-woods'],
            ['rock-path'],
            ['side-path'],
            ['forest-path'],
            ['uproar-forest'],
            ['silent-chasm'],
        ]);
        expect(isRouteRequired(act4, 'tiny-meadow')).toBe(false);
        expect(routeActOf('silent-chasm')?.act).toBe(4);
        expect(CAMPAIGN_ROUTE.some(act => act.campaignId === 'act4-epilogue')).toBe(false);
    });

    it('reads groups from a gate: cleared is one, any of cleared is one, beats are skipped', () => {
        expect(
            requiredGroupsOf({
                kind: 'all',
                of: [
                    { kind: 'cleared', dungeonId: 'a' },
                    { kind: 'any', of: [{ kind: 'cleared', dungeonId: 'b' }, { kind: 'cleared', dungeonId: 'c' }] },
                    { kind: 'beat', beat: 'x' },
                ],
            } as never),
        ).toEqual([['a'], ['b', 'c']]);
    });

    it('act states: current until the completion beat, locked until the opening one', () => {
        const none = routeActStates(CAMPAIGN_ROUTE, () => false);
        expect(none.get(1)).toBe('current');
        if (CAMPAIGN_ROUTE[1].released) expect(none.get(2)).toBe('locked');
        expect(currentRouteAct(CAMPAIGN_ROUTE, none)?.act).toBe(1);
        const played = new Set(['act1.complete']);
        const after1 = routeActStates(CAMPAIGN_ROUTE, beat => played.has(beat) || beat === CAMPAIGN_ROUTE[1].opensAfter);
        expect(after1.get(1)).toBe('done');
        const all = routeActStates(CAMPAIGN_ROUTE, () => true);
        expect(currentRouteAct(CAMPAIGN_ROUTE, all)).toBeNull();
        expect(routeBeats()).toContain('act1.complete');
    });
});
