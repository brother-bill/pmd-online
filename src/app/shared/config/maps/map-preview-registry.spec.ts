import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Scenes } from '../../enums/scenes';
import { BOSS_ARENAS } from './boss-arenas.config';
import {
    FRIEND_AREA_MAP_SLUGS,
    MAP_PREVIEW_ENTRIES,
    MAP_PREVIEW_GROUPS,
    MAP_PREVIEW_GROUP_LABEL_KEYS,
    MAP_PREVIEW_STEP_GROUPS,
    filterMapPreviewEntries,
    mapPreviewEntry,
    mapPreviewPosition,
    mapPreviewRoute,
    mapPreviewStep,
    previewableInGroup,
} from './map-preview-registry';
import { CAMPS } from '../terrain-registry';
import { ZONE_REGISTRY } from '../zones/zone-registry';
import { FRIEND_AREA_SLUGS } from '../../lib/camp-housing/camps.config';
import { mapsOfKind } from './map-kinds';
import EN from '../../../../../public/i18n/en.json';

/**
 * The developer map browser's inventory (owner, 2026-10-22). These are the
 * table checks: every map kind is listed once, the seven base camps are
 * the camp rows and nothing else is, every Friend Area is a friend row,
 * every arena painting a boss row, and every walkable zone map in
 * `public/maps` reachable from some row — so a new map from the asset
 * pipeline cannot slip in unlisted.
 */
describe('map preview registry', () => {
    it('has unique ids, every group populated', () => {
        const ids = MAP_PREVIEW_ENTRIES.map(entry => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const group of MAP_PREVIEW_GROUPS) {
            expect(MAP_PREVIEW_ENTRIES.some(entry => entry.group === group), group).toBe(true);
        }
    });

    it('lists the town: square, both districts, the Stadium and the café, all previewable', () => {
        const town = MAP_PREVIEW_ENTRIES.filter(entry => entry.group === 'town' && entry.target);
        expect(town.map(entry => entry.target!.kind === 'scene' && entry.target!.scene)).toEqual([
            Scenes.HubWorld,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
            Scenes.Club,
            Scenes.Restaurant,
        ]);
    });

    it('lists exactly the seven base camps as base camps, each previewed on the plot', () => {
        const camps = MAP_PREVIEW_ENTRIES.filter(entry => entry.group === 'camps');
        expect(camps.map(entry => entry.id)).toEqual(CAMPS.map(camp => `camps:${camp.id}`));
        expect(camps).toHaveLength(7);
        expect(camps.map(entry => entry.target)).toEqual(CAMPS.map(camp => ({ kind: 'base-camp', terrain: camp.id })));
        expect(mapsOfKind('base-camp')).toEqual(CAMPS.map(camp => camp.id));
    });

    it('stands the plot, and so a house, on a base camp only (owner playtest 2026-11-21)', () => {
        // "it has a home appearing on these many maps": a Friend Area is
        // where a recruit lives, so nothing previews one on the plot.
        const onPlot = MAP_PREVIEW_ENTRIES.filter(entry => entry.target && mapPreviewRoute(entry.target).scene === Scenes.Plot
            && entry.target.kind !== 'scene');
        expect(onPlot.every(entry => entry.group === 'camps')).toBe(true);
        expect(onPlot).toHaveLength(7);
        expect(MAP_PREVIEW_ENTRIES.some(entry => /native home/i.test(entry.name))).toBe(false);
    });

    it('lists every Friend Area as a friend row, in the zone scene', () => {
        const friends = MAP_PREVIEW_ENTRIES.filter(entry => entry.group === 'friend');
        expect(friends.map(entry => entry.id)).toEqual(FRIEND_AREA_MAP_SLUGS.map(slug => `friend:${slug}`));
        expect([...FRIEND_AREA_MAP_SLUGS]).toEqual([...FRIEND_AREA_SLUGS]);
        expect(friends).toHaveLength(57);
        for (const entry of friends) {
            expect(entry.target?.kind, entry.id).toBe('friend-area');
            expect(mapPreviewRoute(entry.target!).scene, entry.id).toBe(Scenes.Zone);
        }
        expect(MAP_PREVIEW_ENTRIES.filter(entry => entry.group !== 'friend').some(entry => entry.target?.kind === 'friend-area')).toBe(false);
    });

    it('reaches every walkable zone map in public/maps', () => {
        const entries = readdirSync('public/maps');
        // Not every entry is a map: the camp heightmaps (#3303) are a folder
        // of PNGs beside them, which the filter below has to skip.
        expect(entries).toContain('heightmaps');
        const onDisk = entries
            .filter(file => /^zone-.*\.json$/.test(file))
            .map(file => file.slice('zone-'.length, -'.json'.length))
            .sort();
        expect([...FRIEND_AREA_MAP_SLUGS].sort()).toEqual(onDisk);
    });

    it('labels each group from en.json: Base camps and Friend areas, by those names', () => {
        const label = (key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], EN);
        for (const group of MAP_PREVIEW_GROUPS) expect(typeof label(MAP_PREVIEW_GROUP_LABEL_KEYS[group]), group).toBe('string');
        expect(label(MAP_PREVIEW_GROUP_LABEL_KEYS.camps)).toBe('Base camps');
        expect(label(MAP_PREVIEW_GROUP_LABEL_KEYS.friend)).toBe('Friend areas');
    });

    it('files the alternate Seafloor Cave painting and peak under Other, not as a camp or a Friend Area', () => {
        expect(mapPreviewEntry('other:seafloor-cave-glowing')?.note).toContain('Seafloor Cave');
        expect(mapPreviewEntry('other:peak')?.target).toBeNull();
        expect(mapPreviewEntry('camps:peak')).toBeUndefined();
    });

    it('has a boss row for every arena painting, previewed as a backdrop only', () => {
        const arenaSlugs = new Set(ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena').map(zone => zone.slug));
        for (const slug of Object.values(BOSS_ARENAS)) expect(arenaSlugs.has(slug!)).toBe(true);
        for (const slug of arenaSlugs) {
            const row = mapPreviewEntry(`boss:${slug}`);
            expect(row?.group, slug).toBe('boss');
            expect(row?.target?.kind, slug).toBe('backdrop');
        }
    });

    it('shows the beach as its stage only, never its script', () => {
        const beach = mapPreviewEntry('cutscene:beach');
        expect(beach?.target).toEqual({ kind: 'scene', scene: Scenes.BeachIntro, data: { preview: true } });
    });

    it('says why a row cannot be previewed', () => {
        for (const entry of MAP_PREVIEW_ENTRIES.filter(row => !row.target)) {
            expect(entry.note, entry.id).toBeTruthy();
        }
        // The fights, the dojo and the quest floors are dungeon floors.
        expect(mapPreviewEntry('boss:surrounded-sea')?.target).toBeNull();
        expect(mapPreviewEntry('boss:marowak-dojo')?.target).toBeNull();
        expect(MAP_PREVIEW_ENTRIES.filter(row => row.group === 'quest').every(row => !row.target)).toBe(true);
    });

    it('backdrops point at registry paintings', () => {
        const images = new Set(ZONE_REGISTRY.map(zone => zone.image));
        for (const entry of MAP_PREVIEW_ENTRIES) {
            if (entry.target?.kind === 'backdrop') expect(images.has(entry.target.image), entry.id).toBe(true);
        }
    });

    it('filters by group and by text', () => {
        expect(filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, 'town', '').every(entry => entry.group === 'town')).toBe(true);
        const hits = filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, 'all', 'GUILD grounds');
        expect(hits.map(entry => entry.id)).toContain('town:guild-grounds');
        expect(filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, 'boss', 'guild grounds')).toEqual([]);
    });

    it('routes each kind to its scene', () => {
        expect(mapPreviewRoute({ kind: 'base-camp', terrain: 'snow' })).toEqual({ scene: Scenes.Plot, data: {}, terrain: 'snow' });
        expect(mapPreviewRoute({ kind: 'friend-area', slug: 'waterfall-lake' }))
            .toEqual({ scene: Scenes.Zone, data: { slug: 'waterfall-lake' }, terrain: null });
        expect(mapPreviewRoute({ kind: 'backdrop', image: 'feature/zone/mt-thunder.png' }))
            .toEqual({ scene: Scenes.MapPreview, data: { image: 'feature/zone/mt-thunder.png' }, terrain: null });
        expect(mapPreviewRoute({ kind: 'scene', scene: Scenes.Club, data: { from: Scenes.DistrictNorth } }))
            .toEqual({ scene: Scenes.Club, data: { from: Scenes.DistrictNorth }, terrain: null });
    });

    describe('stepping (the preview banner, owner playtest 2026-11-21)', () => {
        const camps = previewableInGroup('camps');

        it('counts only previewable rows, in list order', () => {
            expect(camps.every(entry => entry.group === 'camps' && entry.target)).toBe(true);
            expect(camps).toHaveLength(7);
            expect(mapPreviewPosition(camps[6].id)).toEqual({ group: 'camps', index: 6, count: camps.length });
            expect(mapPreviewPosition('other:peak')).toBeNull();
            expect(mapPreviewPosition('nope')).toBeNull();
        });

        it('steps within the group and wraps at both ends', () => {
            expect(mapPreviewStep(camps[0].id, 1)?.id).toBe(camps[1].id);
            expect(mapPreviewStep(camps[1].id, -1)?.id).toBe(camps[0].id);
            expect(mapPreviewStep(camps[0].id, -1)?.id).toBe(camps[camps.length - 1].id);
            expect(mapPreviewStep(camps[camps.length - 1].id, 1)?.id).toBe(camps[0].id);
            expect(mapPreviewStep('other:peak', 1)).toBeNull();
        });

        it('offers every group with a previewable row as a category, and no other', () => {
            expect(MAP_PREVIEW_STEP_GROUPS).toEqual(MAP_PREVIEW_GROUPS.filter(group => group !== 'quest'));
            for (const group of MAP_PREVIEW_STEP_GROUPS) expect(previewableInGroup(group).length, group).toBeGreaterThan(0);
        });
    });
});
