import { describe, expect, it } from 'vitest';
import { DUNGEON_REGISTRY } from '../../features/dungeon/config/dungeon-registry';
import { dungeonCardRegion, loadingTitleFor } from './loading-titles';
import { PIT_NAME } from '../../features/dungeon/config/pit-config';
import { REGIONS } from '../../features/town/config/regions.config';

/** The loading card's region icon (doc 69 R4). */
describe('loading titles: region icons', () => {
    it("a dungeon floor's card carries its region; the Pit its own icon; an unknown name none", () => {
        expect(dungeonCardRegion(DUNGEON_REGISTRY[0].displayName)).toBe('the-hometown-wilds');
        expect(dungeonCardRegion(PIT_NAME)).toBe('pit');
        expect(dungeonCardRegion('Nowhere at all')).toBeUndefined();
    });

    it("a region's own map is named by the region, under its icon; a town scene has no icon", () => {
        const regions = REGIONS.map(region => (region.id === REGIONS[2].id ? { ...region, mapSceneKey: 'RegionMapScene' } : region));
        expect(loadingTitleFor('RegionMapScene', undefined, regions)).toEqual({
            place: { key: `${REGIONS[2].keyBase}.name` },
            regionId: REGIONS[2].id,
        });
        expect(loadingTitleFor('ClubScene')?.regionId).toBeUndefined();
    });
});
