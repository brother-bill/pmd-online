import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import type { LightingProfile, WindowSeed } from '../../../../shared/lib/lighting/lighting.types';
import { LANDING_GROUND } from './landing-art';
import { LANDING_WATERLINE } from './landing-art.generated';
import { Scenes } from '../../../../shared/enums/scenes';
import { SOUTH_BGM } from '../../../../shared/config/music-registry';
import { SOUTH_HUB_SPAWN } from '../../config/town-arrivals';

/**
 * Who stands on the Landing (doc 32 §3, H3) — as data.
 *
 * Doc 32 §3 sends **water, mail and leisure** south, and this is the water
 * half of it: the pond, the trade post and the spring left the square for a
 * beach camp with a ferry dock on it, as the square's own keys (`pond`,
 * `post`, `spring`), because that was a MOVE: the dialogs, the gates, the
 * chatter cast and every i18n key under `story.square.pond.*` came along
 * unchanged. The trade post moved on again, to the Pelipper Post Office on
 * the Guild Grounds (doc 87 §2), and a courier took its place in the list.
 *
 * Every row names a point on `south.json`'s own "Stations" layer,
 * so nothing here is typed against a screenshot.
 * Kept free of Phaser and of Angular for the same reason
 * `guild-grounds-stations.ts` is: `district-station-reach.spec.ts` walks
 * every one of them to prove it can be reached.
 */

/**
 * The Landing's station keys: the square's own `pond` and `spring`, carried
 * over verbatim, and the courier who says where the post went (doc 87 §2.2).
 */
export type SouthStationKey = 'courier' | 'pond' | 'spring';

/**
 * What the Wingull courier says, the next one each time he is spoken to in a
 * visit: the Trade Post moved up north to the Pelipper Post Office on the
 * Guild Grounds (doc 87 §2.2). Walk-up lines, no dialog.
 */
export const COURIER_LINES: readonly string[] = [
    'story.district.south.courier.1',
    'story.district.south.courier.2',
    'story.district.south.courier.3',
];

/**
 * The Landing's three.
 *
 * Laid out along the walk: a player coming down the square's south road meets
 * the courier at the signpost, has the spring's island on the left hand, and
 * ends on the pier with a rod. Coordinates come off the map's own points
 * (`district-station-reach.spec.ts` floods it from `entrance_north`).
 */
export const SOUTH_STATIONS: readonly DistrictStationDef<SouthStationKey>[] = [
    // Wingull, the courier (doc 87 §2.2), by the camp's signpost: the first
    // body off the road, so a player who comes down for the post is told where
    // it went.
    {
        key: 'courier',
        anchor: 'courier',
        x: 556,
        y: 222,
        labelKey: 'story.district.south.station.courier',
        npcId: '0278',
        npcName: 'Wingull',
        // On open ground: walking into them trades places (`swappable` on `DistrictStationDef`).
        swappable: true,
    },
    // The water Pokémon at the water: Manaphy, on the island of the spring.
    {
        key: 'spring',
        anchor: 'spring',
        x: 792,
        y: 342,
        labelKey: 'story.district.south.station.spring',
        npcId: '0490',
        npcName: 'Manaphy',
        cast: 'spring',
        swappable: true,
    },
    // Whiscash, at the right-hand tip of the pier: the six fishing places a
    // side are along the arms (doc 108 §3), the middle is the player's, and
    // the elder has the end. Gated on `square.pond` exactly as it was in the
    // square, and the forgotten rendering moves with it: the elder is still
    // there, asleep and gray, not missing.
    {
        key: 'pond',
        anchor: 'pond',
        x: 656,
        y: 613,
        labelKey: 'story.district.south.station.pond',
        npcId: '0340',
        npcName: 'Whiscash',
        // On open ground: walking into them trades places (`swappable` on `DistrictStationDef`).
        swappable: true,
        feature: 'pond',
        forgottenAs: 'gray',
        cast: 'pond',
    },
];

/** An open beach: no painted windows or doors, and its lamps are `LANDING_LAMPS`. */
export const LANDING_OPENINGS: readonly WindowSeed[] = [];

/** The night is the light map's (`LandingNight`), as the square's is; the
 * shadows of what stands here are in the painting. */
export const LANDING_LIGHTING: LightingProfile = { lightMap: true };

/**
 * Where a festival is told: the water beside the pier, a little way out from
 * the beach. Every mark, lantern and camera look of both Lantern Festivals is
 * an offset from here (`act2-festival-cutscene.ts`). It is not Whiscash's
 * place: that is at the end of the pier, far from the crowd's sand.
 */
export const LANDING_FESTIVAL_POINT: MapPoint = { x: 480, y: 470 };
/** …and where Whiscash floats for it: in the bay beside the pair on the pier. */
export const LANDING_FESTIVAL_WHISCASH: MapPoint = { x: 540, y: 462 };

/** The first row of open water under the beach at `x`. */
export function landingWaterlineAt(x: number): number {
    const last = LANDING_WATERLINE.length - 1;
    const at = Math.min(Math.max(x / 16, 0), last);
    const left = Math.floor(at);
    const right = Math.min(left + 1, last);
    return Math.round(LANDING_WATERLINE[left] + (LANDING_WATERLINE[right] - LANDING_WATERLINE[left]) * (at - left));
}

/** The pier's six fishing places a side, nearest the middle first (doc 108 §3), and the row a body stands on to fish. */
export const PIER_FISHING = {
    left: [441, 418, 395, 372, 349, 326],
    right: [519, 542, 565, 588, 611, 634],
    y: 613,
} as const;

/**
 * The Landing, as data (doc 32 §2/§6 H3; the map of 2026-12-30).
 *
 * `south.json` is written by `scripts/landing-v2/pack.py`: the ground is one
 * still picture, and the sea (`LandingWater`), the pier, the island and all
 * that stands (`LandingScenery`) are drawn over it. At zoom 3 like every map
 * in town, so a Pokémon is the size it is in the square.
 */
export const SOUTH_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.DistrictSouth,
    mapJson: 'maps/south.json',
    image: LANDING_GROUND,
    zoom: 3,
    fitViewportWidth: true,
    lighting: LANDING_LIGHTING,
    bgm: SOUTH_BGM,
    presence: 'south',
    spawnDefault: { x: 480, y: 232 },
    spawnFacings: { hub: 'down' },
    spawns: {
        // Down the square's south road → in at the top of the beach path.
        hub: SOUTH_HUB_SPAWN,
        // The road west is closed: it has no arrival.
    },
    exits: {
        /**
         * The north opening, as wide as the road between the trees. Walking
         * INTO it (upward) departs; standing in it does not.
         */
        north_exit: {
            to: Scenes.HubWorld,
            spawnOnArrival: 'south',
            intent: 'up',
            portal: 'district-hub-portal',
        },
    },
};
