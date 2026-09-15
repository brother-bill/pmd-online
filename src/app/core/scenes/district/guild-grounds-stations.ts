import type { TownFeatureId } from '../../../shared/config/town-features';
import type { HubCastId } from '../../../shared/config/hub-chatter';
import type { DistrictDescriptor } from './district-descriptor';
import { Scenes } from '../../../shared/enums/scenes';
import { NORTH_BGM } from '../../../shared/config/music-registry';

/**
 * Who stands on the Guild Grounds (doc 32 §3, H2) — as data.
 *
 * Doc 32 §1 measured the square's clutter and §3 decided where each knot
 * goes; these are the eight rows that left. Nothing here is a coordinate
 * typed against a screenshot: every row names a point on `north.json`'s own
 * "Stations" object layer (the painted maps ship their anchors, unlike the
 * square), and `x`/`y` are only the fallback for a map that loses one.
 *
 * Kept in its own module, free of Phaser and of Angular, for the same reason
 * `hub-ambient-props.ts` is: `district-station-reach.spec.ts` walks every one
 * of these to prove it can be reached, and `district.scene.spec.ts` mounts the
 * descriptor below over the real map — importing the scene would drag the
 * whole graph into a jsdom worker.
 */

/** The Guild Grounds' station keys — the hub's own, carried over verbatim. */
export type NorthStationKey =
    | 'team'
    | 'megashop'
    | 'quiz'
    | 'dojo'
    | 'yard'
    | 'yard-chess'
    | 'yard-gummi'
    | 'yard-memory'
    | 'rps';

export interface DistrictStationDef {
    key: NorthStationKey;
    /**
     * Point name on the map's "Stations" object layer. PMDO's own names are
     * used where the place already exists on the painting (`shop` is the
     * market stall, `entrance_post_office` the guild tree-hut's door); the
     * rest were added to `north.json` by hand, marked as such.
     */
    anchor: string;
    /** Fallback position — only used if the map loses its anchor point. */
    x: number;
    y: number;
    /** i18n key for the walk-up label. */
    labelKey: string;
    /** Padded dex id of the keeper (omit for a table / a sign). */
    npcId?: string;
    /** Species name, for the sprite loader's cache key. */
    npcName?: string;
    /** Draw a table prop here (the Play Yard's three games, doc 26 §2). */
    table?: boolean;
    /**
     * Town feature owning this station (doc 19). Declared, not enforced:
     * the square renders a forgotten place only for rows that shipped with
     * one (today just `plot`), and the dojo keeps its OWN gate
     * (`isDojoUnlocked` — Act 1, or Silver rank). H2 is a move, so what is
     * gated here is exactly what was gated in the square; the signpost's
     * locked line reads the same gate the station does.
     */
    feature?: TownFeatureId;
    /**
     * Ambient-chatter identity (doc 20 §5). The cast id IS the station key
     * wherever the square already had one, so the moved neighbours keep
     * every line they had — see `district-chatter.ts`.
     */
    cast?: HubCastId;
}

/**
 * The Guild Grounds' eight stations (nine rows — the Play Yard is a notice
 * plus its three tables).
 *
 * Coordinates were picked by flooding the shipped obstacle layer from the
 * south gate, not by eye: every row below is stood-next-to from all eight
 * octants, ≥64px from every other station, and clear of the map's own 29
 * NPC placements. `district-station-reach.spec.ts` re-judges all of it.
 */
export const NORTH_STATIONS: readonly DistrictStationDef[] = [
    // The guild tree-hut's door IS the guild hall (doc 32 §3): Chansey's
    // desk moves onto PMDO's own `entrance_post_office` marker.
    {
        key: 'team',
        anchor: 'entrance_post_office',
        x: 416,
        y: 176,
        labelKey: 'story.district.north.station.team',
        npcId: '0113',
        npcName: 'Chansey',
        cast: 'team',
    },
    // Battle gear by the dojo: the mega-stone brother takes the market
    // stall PMDO already painted a Kecleon behind.
    {
        key: 'megashop',
        anchor: 'shop',
        x: 248,
        y: 520,
        labelKey: 'story.district.north.station.megashop',
        npcId: '0352',
        npcName: 'Kecleon',
        cast: 'megashop',
    },
    // Intake, by the guild tree — the first thing a new arrival walks past.
    {
        key: 'quiz',
        anchor: 'quiz',
        x: 352,
        y: 220,
        labelKey: 'story.district.north.station.quiz',
        npcId: '0202',
        npcName: 'Wobbuffet',
        cast: 'quiz',
    },
    // Training, on the plaza medallion at the centre of the grounds.
    {
        key: 'dojo',
        anchor: 'dojo',
        x: 404,
        y: 380,
        labelKey: 'story.district.north.station.dojo',
        npcId: '0105',
        npcName: 'Marowak',
        feature: 'dojo',
        cast: 'dojo',
    },
    // The Play Yard, on the east fenced lawn — the yard is literally fenced
    // on this painting, which is why doc 32 §3 sends it here.
    {
        key: 'yard',
        anchor: 'yard',
        x: 496,
        y: 256,
        labelKey: 'story.yard.station.notice',
        npcId: '0446',
        npcName: 'Munchlax',
    },
    {
        key: 'yard-chess',
        anchor: 'yard-chess',
        x: 592,
        y: 256,
        labelKey: 'story.yard.station.chess',
        table: true,
    },
    {
        key: 'yard-gummi',
        anchor: 'yard-gummi',
        x: 592,
        y: 336,
        labelKey: 'story.yard.station.gummi',
        table: true,
    },
    {
        key: 'yard-memory',
        anchor: 'yard-memory',
        x: 488,
        y: 328,
        labelKey: 'story.yard.station.memory',
        table: true,
    },
    // The hand game, on the west lawn: far enough from the notice that the
    // two prompts never overlap, which is the bug doc 32 §1 measured.
    {
        key: 'rps',
        anchor: 'rps',
        x: 224,
        y: 280,
        labelKey: 'story.rps.station.label',
        npcId: '0446',
        npcName: 'Munchlax',
    },
];

/**
 * The Guild Grounds, as data (doc 32 §2/§6 H2).
 *
 * `north.json` is PMDO's `base_camp_2` / `TownBase` converted 1:1 — the
 * painting IS the map — so the descriptor names the image and the camera
 * zoom, and every anchor comes off the map's own object layers. Rendered at
 * native 24px, zoom 3: 24→16 is a non-integer downscale that aliases every
 * fence and hedge (doc 32 §2).
 */
export const NORTH_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.DistrictNorth,
    // In-repo like the plot's: agents cannot upload to the CDN's
    // hand-managed `feature/` prefix, and the converter wrote it here.
    mapJson: 'maps/north.json',
    image: 'feature/district/north.png',
    zoom: 3,
    bgm: NORTH_BGM,
    presence: 'north',
    spawnDefault: { x: 160, y: 656 },
    spawns: {
        // Up the square's north road → in at the carved south opening.
        hub: 'spawn-south',
        // The map's other two roads are PMDO's, and lead nowhere yet (doc
        // 32 §6 parks the canyon/cliff maps). Their markers are listed so a
        // later district only has to add the exit.
        west: 'entrance_west',
        north: 'entrance_north',
    },
    exits: {
        /**
         * The carved south opening (doc 32 §2: `--carve south:112-208`).
         * There is no rect for it on the map — the carve clears the band and
         * mirrors a path slice in, it does not author a trigger — so this is
         * the plot's fallback-rect idiom: 96px wide across the road mouth, on
         * the bottom edge. Walking INTO it (downward) departs; standing in it
         * does not.
         */
        hub: {
            to: Scenes.HubWorld,
            spawnOnArrival: 'north',
            intent: 'down',
            rect: { x: 112, y: 680, w: 96, h: 16 },
            portal: 'district-hub-portal',
        },
    },
};
