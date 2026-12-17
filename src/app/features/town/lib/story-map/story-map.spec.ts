import { describe, expect, it, vi } from 'vitest';
import { WORLD_MAP, getWorldMapNode } from '../../../../shared/config/town/world-map.config';
import { REGION_PAINTINGS } from '../../scenes/region/region-paintings';
import { Scenes } from '../../../../shared/enums/scenes';
import {
    STORY_MAP_GRAY_RADIUS,
    resolveStoryMap,
    storyMapCueKeysMissing,
    storyMapCues,
    storyMapPainting,
    storyMapPlaceKey,
    storyMapPoint,
    storyMapRoutePath,
    storyMapSummary,
    type StoryMapStage,
    type StoryMapView,
} from './story-map';

/**
 * A cutscene's map as data (`story-map.ts`): where each mark lands on the
 * world map's stage, the route along the gate's own road curves, the
 * close-up from the six region maps' paintings, the view said in words, and
 * the step keyed by line.
 */
describe('story map views', () => {
    it('puts a place where the gate map draws it: a region on its node, the town on the square', () => {
        const coast = getWorldMapNode('the-sealed-coast')!;
        expect(storyMapPoint('the-sealed-coast')).toEqual({ id: 'the-sealed-coast', x: coast.x, y: coast.y });
        expect(storyMapPoint('square')).toEqual({ id: 'square', ...WORLD_MAP.squareAnchor });
    });

    it('draws a route through each place in order, one road curve a leg, one pen stroke', () => {
        const path = storyMapRoutePath(['square', 'the-hometown-wilds', 'the-sealed-coast'])!;
        expect(path.match(/M /g)).toHaveLength(1);
        expect(path.match(/Q /g)).toHaveLength(2);
        expect(path.startsWith(`M ${WORLD_MAP.squareAnchor.x} ${WORLD_MAP.squareAnchor.y} `)).toBe(true);
        const coast = getWorldMapNode('the-sealed-coast')!;
        expect(path.endsWith(`${coast.x} ${coast.y}`)).toBe(true);
        expect(storyMapRoutePath(['square'])).toBeNull();
    });

    it('finds a close-up only where the region has a map of its own (the six region maps)', () => {
        expect(storyMapPainting('the-sealed-coast')).toBe('feature/region/saltlight.png');
        expect(storyMapPainting('the-hollow-crown')).toBe('feature/region/harrowfield.png');
        // No region map: no close-up, rather than a blank frame.
        expect(storyMapPainting('the-lantern-marches')).toBeNull();
        expect(storyMapPainting('square')).toBeNull();
        const regions = ['the-sealed-coast', 'the-spine-of-the-sky', 'the-riven-hours', 'the-northern-reach', 'the-hollow-crown', 'the-worlds-edge'] as const;
        // Every region map's painting, and not Evensong's or a story set's, which no region has.
        const notRegions: readonly string[] = [Scenes.RegionEvensong, Scenes.SetTemporalSummit, Scenes.SetHideout];
        const regionPaintings = Object.entries(REGION_PAINTINGS).filter(([scene]) => !notRegions.includes(scene)).map(([, path]) => path);
        expect(regions.map(storyMapPainting).sort()).toEqual(regionPaintings.sort());
    });

    it('resolves every mark, gray spreading, still or pulling back', () => {
        const view: StoryMapView = {
            id: 'test',
            title: 'alakazam',
            highlight: ['the-riven-hours'],
            pins: [
                { at: 'square', kind: 'here' },
                { at: 'the-worlds-edge', kind: 'unknown' },
            ],
            gray: ['the-northern-reach'],
            graySpreads: true,
            grayRecedes: ['the-sealed-coast', 'the-northern-reach'],
            route: ['the-spine-of-the-sky', 'the-riven-hours'],
            closeUp: 'the-riven-hours',
        };
        const resolved = resolveStoryMap(view);
        expect(resolved.highlights.map(point => point.id)).toEqual(['the-riven-hours']);
        expect(resolved.pins.map(pin => `${pin.kind}:${pin.id}`)).toEqual(['here:square', 'unknown:the-worlds-edge']);
        // A place both gray and receding is gray: the recede is for what the view no longer marks.
        expect(resolved.gray.map(patch => `${patch.motion}:${patch.id}`)).toEqual(['spread:the-northern-reach', 'recede:the-sealed-coast']);
        expect(resolved.gray.every(patch => patch.r === STORY_MAP_GRAY_RADIUS)).toBe(true);
        expect(resolved.route).toBe(storyMapRoutePath(view.route!));
        expect(resolved.closeUp).toEqual({ place: 'the-riven-hours', painting: 'feature/region/halfturn.png' });
        expect(resolveStoryMap({ id: 'plain', title: 'gate', closeUp: 'the-lantern-marches' }).closeUp).toBeNull();
    });

    it('says the whole view in words, in reading order', () => {
        const summary = storyMapSummary(
            {
                id: 'test',
                title: 'alakazam',
                pins: [
                    { at: 'square', kind: 'here' },
                    { at: 'the-sealed-coast', kind: 'goal' },
                    { at: 'the-worlds-edge', kind: 'unknown' },
                ],
                highlight: ['the-sealed-coast'],
                gray: ['the-northern-reach', 'the-hollow-crown'],
                graySpreads: true,
                grayRecedes: ['the-spine-of-the-sky'],
                route: ['square', 'the-hometown-wilds', 'the-sealed-coast'],
                closeUp: 'the-spine-of-the-sky',
            },
            { name: place => place, title: title => `title:${title}`, list: names => names.join('+') },
        );
        expect(summary).toEqual([
            { key: 'world_map.story_map.summary.title', params: { title: 'title:alakazam' } },
            { key: 'world_map.story_map.summary.here', params: { places: 'square' } },
            // Highlighted and pinned as a goal: said once.
            { key: 'world_map.story_map.summary.marked', params: { places: 'the-sealed-coast' } },
            { key: 'world_map.story_map.summary.route', params: { from: 'square', to: 'the-sealed-coast' } },
            { key: 'world_map.story_map.summary.unknown', params: { places: 'the-worlds-edge' } },
            { key: 'world_map.story_map.summary.gray_spreads', params: { places: 'the-northern-reach+the-hollow-crown' } },
            { key: 'world_map.story_map.summary.recedes', params: { places: 'the-spine-of-the-sky' } },
            { key: 'world_map.story_map.summary.close_up', params: { place: 'the-spine-of-the-sky' } },
        ]);
    });

    it("names a region by its gate name and the town by the town's own key", () => {
        expect(storyMapPlaceKey('the-sealed-coast')).toBe('dungeon_select.region.the-sealed-coast.name');
        expect(storyMapPlaceKey('square')).toBe('world_map.story_map.square');
    });
});

describe('the map step, by line key', () => {
    const table = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
    const view: StoryMapView = { id: 'v', title: 'gate' };

    it('cues a view and a hide on the lines that name them, by position in the table', () => {
        const map: StoryMapStage = { show: vi.fn(), hide: vi.fn() };
        const cues = storyMapCues(map, table, { b: view, c: 'hide' });
        expect(Object.keys(cues)).toEqual(['1', '2']);
        cues[1]();
        expect(map.show).toHaveBeenCalledWith(view);
        cues[2]();
        expect(map.hide).toHaveBeenCalled();
    });

    it('cues nothing without a map, and names the keys a table does not hold', () => {
        expect(storyMapCues(undefined, table, { b: view })).toEqual({});
        expect(storyMapCueKeysMissing(table, { b: view, z: 'hide' })).toEqual(['z']);
    });
});
