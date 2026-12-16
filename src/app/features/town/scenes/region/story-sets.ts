import { Scenes } from '../../../../shared/enums/scenes';
import { CAVESTOP_BGM, CLIFF_BGM } from '../../../../shared/config/music-registry';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictPoi } from '../district/district-poi';
import { REGION_PAINTINGS } from './region-paintings';

/**
 * The story sets (doc 70 §14.1): walkable maps for the Act 3 beats that had
 * no place of their own and were told over a still painting. Each is a
 * PixelLab painting with collision from a hand-drawn mask, staged in
 * `docs/reference/story-sets/` (`shared/config/maps/story-set-maps.spec.ts`
 * holds each map to its painting and its points to the floor).
 *
 * A set is a region scene with no region (`RegionScene`): a town map hands
 * it a beat (R85, `region-story-handoff.ts`), it tells the beat on its map,
 * records it and sends the player back where they stood. It has no board, no
 * trailhead and no Spring, is never a **Visit** on the gate (no region names
 * it; `REGION_SCENE_KEYS` lists it only so the dev `enterRegion` hook reaches
 * it) and sits in no world room. Its way out leads to the square, for a
 * player left standing on it when its scene could not be told.
 *
 * Phaser-free, so specs read it directly.
 */
export interface StorySetDef {
    /** The set's id: its presence `zoneId` is `set:<id>` (`storySetZoneId`). */
    setId: string;
    descriptor: DistrictDescriptor;
    pois: readonly DistrictPoi[];
}

/** The presence `zoneId` a story set sends: no region's, so nobody else's ghosts walk it, and no world room. */
export function storySetZoneId(setId: string): string {
    return `set:${setId}`;
}

/**
 * The top of Temporal Tower at dusk (A3-2a, doc 70 §14 item 4): a round stone
 * top above the clouds with a clock face inlaid in the middle, where the door
 * of dusk stands (`summit-set-cutscene.ts`). The painting is the dusk, so the
 * map wears no lighting cycle. The stair leaves south.
 */
export const TEMPORAL_SUMMIT_SET: StorySetDef = {
    setId: 'temporal-summit',
    descriptor: {
        key: Scenes.SetTemporalSummit,
        mapJson: 'maps/set-temporal-summit.json',
        image: REGION_PAINTINGS[Scenes.SetTemporalSummit],
        zoom: 3,
        // The region maps' camera (`region-maps.ts`): the 688×384 painting fills the view.
        wholeDevicePixelZoom: true,
        bgm: CLIFF_BGM,
        presence: 'zone',
        spawnDefault: { x: 344, y: 300 },
        stationsOnMap: true,
        spawnFacings: { gate: 'up' },
        exits: { stairs: { to: Scenes.HubWorld, spawnOnArrival: 'region', intent: 'down' } },
    },
    pois: [],
};

/**
 * Team Rascal's hideout behind the old mill (A3-3b, A3-4a, doc 70 §14 item
 * 7): the shelves along the back wall with every keepsake tagged, the
 * cushion and its bell at the right, the door in the front wall
 * (`hideout-set-cutscenes.ts`). The painting is by day, and the map wears
 * the lighting the region maps do. The door leads out, south, into the
 * square.
 */
export const HIDEOUT_SET: StorySetDef = {
    setId: 'hideout',
    descriptor: {
        key: Scenes.SetHideout,
        lighting: {},
        mapJson: 'maps/set-hideout.json',
        image: REGION_PAINTINGS[Scenes.SetHideout],
        zoom: 3,
        wholeDevicePixelZoom: true,
        bgm: CAVESTOP_BGM,
        presence: 'zone',
        spawnDefault: { x: 342, y: 232 },
        stationsOnMap: true,
        spawnFacings: { gate: 'up' },
        exits: { mill: { to: Scenes.HubWorld, spawnOnArrival: 'region', intent: 'down' } },
    },
    pois: [],
};

/** Every story set, for the specs that sweep them. */
export const STORY_SETS: readonly StorySetDef[] = [HIDEOUT_SET, TEMPORAL_SUMMIT_SET];
