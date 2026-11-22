import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Scenes } from '../../enums/scenes';
import { BOSS_ARENAS } from './boss-arenas.config';
import {
    MAP_PREVIEW_ENTRIES,
    MAP_PREVIEW_GROUPS,
    MAP_PREVIEW_STEP_GROUPS,
    WALKABLE_NON_HOME_ZONES,
    filterMapPreviewEntries,
    mapPreviewEntry,
    mapPreviewPosition,
    mapPreviewRoute,
    mapPreviewStep,
    previewableInGroup,
} from './map-preview-registry';
import { CAMPS, HOME_ZONE_IDS } from '../terrain-registry';
import { ZONE_REGISTRY } from '../zones/zone-registry';

/**
 * The developer map browser's inventory (owner, 2026-10-22). These are the
 * table checks: every map kind is listed once, every camp and home zone is
 * a camp row, every arena painting a boss row, and every walkable zone map
 * in `public/maps` reachable from some row — so a new map from the asset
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

    it('previews every camp and every native home zone on the plot', () => {
        const camps = MAP_PREVIEW_ENTRIES.filter(entry => entry.target?.kind === 'camp')
            .map(entry => (entry.target as { terrain: string }).terrain);
        expect(camps).toEqual([...CAMPS.map(camp => camp.id), ...HOME_ZONE_IDS]);
        expect(HOME_ZONE_IDS.length).toBeGreaterThanOrEqual(20);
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
        const listed = [...HOME_ZONE_IDS, ...WALKABLE_NON_HOME_ZONES].sort();
        expect(listed).toEqual(onDisk);
        for (const slug of WALKABLE_NON_HOME_ZONES) {
            expect(MAP_PREVIEW_ENTRIES.some(entry => entry.target?.kind === 'zone' && entry.target.slug === slug)).toBe(true);
        }
    });

    it('lists the walkable Friend Areas as a group of their own', () => {
        expect(previewableInGroup('friend').map(entry => entry.id)).toEqual(WALKABLE_NON_HOME_ZONES.map(slug => `friend:${slug}`));
        expect(MAP_PREVIEW_ENTRIES.filter(entry => entry.group === 'other').some(entry => entry.target?.kind === 'zone')).toBe(false);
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
        expect(mapPreviewRoute({ kind: 'camp', terrain: 'snow' })).toEqual({ scene: Scenes.Plot, data: {}, terrain: 'snow' });
        expect(mapPreviewRoute({ kind: 'zone', slug: 'waterfall-lake' }))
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
            expect(camps.map(entry => entry.id)).not.toContain('camps:peak');
            expect(mapPreviewPosition(camps[6].id)).toEqual({ group: 'camps', index: 6, count: camps.length });
            expect(mapPreviewPosition('camps:peak')).toBeNull();
            expect(mapPreviewPosition('nope')).toBeNull();
        });

        it('steps within the group and wraps at both ends', () => {
            expect(mapPreviewStep(camps[0].id, 1)?.id).toBe(camps[1].id);
            expect(mapPreviewStep(camps[1].id, -1)?.id).toBe(camps[0].id);
            expect(mapPreviewStep(camps[0].id, -1)?.id).toBe(camps[camps.length - 1].id);
            expect(mapPreviewStep(camps[camps.length - 1].id, 1)?.id).toBe(camps[0].id);
            expect(mapPreviewStep('camps:peak', 1)).toBeNull();
        });

        it('offers every group with a previewable row as a category, and no other', () => {
            expect(MAP_PREVIEW_STEP_GROUPS).toEqual(MAP_PREVIEW_GROUPS.filter(group => group !== 'quest'));
            for (const group of MAP_PREVIEW_STEP_GROUPS) expect(previewableInGroup(group).length, group).toBeGreaterThan(0);
        });
    });
});
