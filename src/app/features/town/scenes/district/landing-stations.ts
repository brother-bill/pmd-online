import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { LightingProfile, WindowSeed } from '../../../../shared/lib/lighting/lighting.types';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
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
 * Every row names a point on `south.json`'s own "Stations" layer (PMDO's
 * `base_camp` interactables), so nothing here is typed against a screenshot.
 * Kept free of Phaser and of Angular for the same reason
 * `guild-grounds-stations.ts` is: `district-station-reach.spec.ts` walks
 * every one of them to prove it can be reached.
 */

/**
 * The Landing's station keys: the square's own `pond` and `spring`, carried
 * over verbatim, and the courier who says where the post went (doc 87 §2.2),
 * on the counter the post left.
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
 * Laid out along the walk: a player coming down the square's south road
 * meets the courier at the camp, passes the spring on the centre plinth, and
 * ends on the dock with a rod. Coordinates come off the shipped obstacle
 * layer (`district-station-reach.spec.ts` floods it from `entrance_north`):
 * all three are stood-next-to, none is closer than 64px to another.
 */
export const SOUTH_STATIONS: readonly DistrictStationDef<SouthStationKey>[] = [
    // Wingull, the courier (doc 87 §2.2), on PMDO's camp signpost: the spot
    // Pelipper's Trade Post counter stood on until it moved into the
    // Pelipper Post Office (doc 87 §2.1), the first thing off the road, so a
    // player who comes down for the post is met where it was and told where
    // it went. Not at the pier's foot (Behavior (decided), doc 87 §2.5): the
    // pier is forty pixels of boards that are the pond's prompt, and the sand
    // at its foot is two townsfolk's, so a body there took the deck's upper
    // half from Whiscash. The signpost is a collider, so he is spoken to
    // across it and is not swappable.
    {
        key: 'courier',
        anchor: 'sign',
        x: 324,
        y: 220,
        labelKey: 'story.district.south.station.courier',
        npcId: '0278',
        npcName: 'Wingull',
    },
    // The water Pokémon at the water: Manaphy takes the centre plinth, which
    // is the one thing on this map that already looks like a shrine.
    {
        key: 'spring',
        anchor: 'statue_center',
        x: 252,
        y: 324,
        labelKey: 'story.district.south.station.spring',
        npcId: '0490',
        npcName: 'Manaphy',
        cast: 'spring',
    },
    // The dock. Whiscash is IN the water at the end of the pier, so the line
    // goes off the boards into the animated sea (doc 32 §2) rather than into
    // a river the square had to pretend was a pond. Gated on `square.pond`
    // exactly as it was in the square — and the forgotten rendering moves
    // with it: the elder is still there, asleep and gray, not missing.
    {
        key: 'pond',
        anchor: 'ferry',
        x: 252,
        y: 476,
        labelKey: 'story.district.south.station.pond',
        npcId: '0340',
        npcName: 'Whiscash',
        feature: 'pond',
        forgottenAs: 'gray',
        cast: 'pond',
    },
];

/** Inspected south.png (504×576) and all ten beach-waves.png frames.
 * This is an open palm grove: no painted windows, doors or lamps. The black
 * rectangle at the pier is missing decking, NEVER a luminous opening. */
export const LANDING_OPENINGS: readonly WindowSeed[] = [];

/** Sea_Cradle rings supply the two water pools; the four palm trunks supply
 * authored footprints. No flood-fill of foliage, shoreline or the pier gap. */
export const LANDING_LIGHTING: LightingProfile = {
    pools: [
        { x: 176, y: 500, width: 48, height: 20, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 344, y: 520, width: 48, height: 20, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
    ],
    buildingShadows: [
        { points: [{ x: 125, y: 191 }, { x: 141, y: 191 }, { x: 141, y: 198 }, { x: 125, y: 198 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 361, y: 191 }, { x: 377, y: 191 }, { x: 377, y: 198 }, { x: 361, y: 198 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 22, y: 381 }, { x: 38, y: 381 }, { x: 38, y: 388 }, { x: 22, y: 388 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 467, y: 381 }, { x: 483, y: 381 }, { x: 483, y: 388 }, { x: 467, y: 388 }], height: 0.5, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
    ],
};

/**
 * The patch of sea a forgotten pond loses its colour over (owner playtest
 * 2026-11-03: "no gray on the water"). A soft ellipse round the end of the
 * pier — Whiscash's spot (252, 476) and the water either side of the boards
 * — not the whole bottom band: the rest of the beach still remembers.
 */
export const POND_WASH_REGION = { x: 252, y: 494, radiusX: 88, radiusY: 54 } as const;

/**
 * The pier deck, which the painting does not have.
 *
 * PMDO draws `base_camp`'s dock deck as its own entity, and the converter
 * carried the pier's posts and legs but not the boards between them — so
 * both `south.png` AND every frame of `beach-waves.png` have an opaque black
 * rectangle at x 224–280, y 440–472, which is precisely the walkable end of
 * the pier the fishing station stands on (measured off the shipped art,
 * 2026-09-15). The CDN's `feature/` prefix is hand-managed and cannot be
 * re-cut from here, so the scene lays the boards itself: `slice` is a strip
 * of the painting's OWN plank pixels — the posts at the shore end — tiled
 * down the hole. Same palette, same grain, no new asset.
 */
export const PIER_DECK: { slice: MapRect; deck: MapRect } = {
    slice: { x: 224, y: 432, w: 56, h: 8 },
    deck: { x: 224, y: 440, w: 56, h: 32 },
};

/**
 * The frame name the plank slice is cut under, on the map's own texture.
 *
 * Named here rather than inline in the scene so `district.scene.spec.ts` can
 * re-enter the Landing over a warm texture and assert what the painting draws
 * the second time — the cut and the map draw are one round trip, and the bug
 * they had only exists across two visits.
 */
export function pierPlankFrame(belowTextureKey: string): string {
    return `${belowTextureKey}-pier-plank`;
}

/**
 * What floats on the sea (doc 30 §3.2, A6 — moved here by doc 32 §6 H3).
 *
 * `Sea_Cradle.None` is the shimmer ring that used to sit on the square's
 * river beside Whiscash. It came south with him, onto water that actually
 * moves: two rings either side of the pier, out where the sea band is
 * genuinely water — every one of these points is inside the map's own sea
 * collider, which is what `district-station-reach.spec.ts` checks, because a
 * cradle on the sand is the bug this table can have.
 *
 * Mounted through `mountMapDecorations` with the map's own flower beds, so
 * each ring's index is its animation phase and the two are visibly out of
 * step without a random draw anywhere.
 */
export const SOUTH_SEA_PROPS: readonly { name: string; x: number; y: number }[] = [
    { name: 'Sea_Cradle', x: 176, y: 500 },
    { name: 'Sea_Cradle', x: 344, y: 520 },
];

/**
 * The Landing, as data (doc 32 §2/§6 H3).
 *
 * `south.json` is PMDO's `base_camp` / `BaseCamp` converted 1:1 — the
 * painting IS the map — plus the one thing no other map in town has: an
 * `animLayers` entry for the 10-frame sea filling the bottom band. Native
 * 24px at zoom 3, like the Guild Grounds.
 */
export const SOUTH_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.DistrictSouth,
    // In-repo like the plot's and the north's: agents cannot upload to the
    // CDN's hand-managed `feature/` prefix, and the converter wrote it here.
    mapJson: 'maps/south.json',
    image: 'feature/district/south.png',
    zoom: 3,
    fitViewportWidth: true,
    lighting: LANDING_LIGHTING,
    bgm: SOUTH_BGM,
    presence: 'south',
    spawnDefault: { x: 252, y: 258 },
    spawnFacings: { hub: 'down' },
    spawns: {
        // Down the square's south road → in at the top of the beach path.
        hub: SOUTH_HUB_SPAWN,
        // PMDO's other two roads lead nowhere yet (doc 32 §6 parks the canyon
        // riverside and the cliff picnic maps, both E–W corridors), and their
        // markers are deliberately NOT listed here: `entrance_west` and
        // `entrance_east` sit inside the log piles PMDO stacked beside each
        // opening (28×32 colliders at x 8 and x 470, y 240 — measured, and
        // `district-station-reach.spec.ts` says so). Whoever wires those
        // roads picks a point on the road itself; pointing an arrival at a
        // woodpile now would only bank the mistake.
    },
    exits: {
        /**
         * The north opening, as the converter emitted it — narrowed in
         * `south.json` to the 56px gap the tree band actually leaves
         * (x 224–280), because a full-width band at the top edge would send
         * a player home from anywhere along the tree line. Walking INTO it
         * (upward) departs; standing in it does not, which matters here:
         * `entrance_north` is inside the rect, so arrivals land in it.
         */
        north_exit: {
            to: Scenes.HubWorld,
            spawnOnArrival: 'south',
            intent: 'up',
            portal: 'district-hub-portal',
        },
    },
};
