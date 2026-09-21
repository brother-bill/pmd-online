import type { DistrictDescriptor } from './district-descriptor';
import type { DistrictStationDef } from './district-stations';
import { Scenes } from '../../../shared/enums/scenes';
import { NORTH_BGM } from '../../../shared/config/music-registry';

/**
 * Who stands on the Guild Grounds (doc 32 §3, H2) — as data.
 *
 * Doc 32 §1 measured the square's clutter and §3 decided where each knot
 * goes; these are the rows that left — seven of the original eight, since the
 * owner's 2026-09-15 playtest sent Chansey's register home to the square and
 * left the tree-hut door behind as `guildhall`. Nothing here is a coordinate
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

/**
 * The Guild Grounds' station keys — the hub's own, carried over verbatim,
 * plus the one that is this map's alone.
 *
 * `guildhall` is the tree-hut door. It was `team` until the owner's playtest
 * (2026-09-15) sent Chansey's register back to the square, and the door is a
 * station rather than a hole in the table because a painted door with a
 * walk-up prompt that vanished is a dead door: doc 32 §3's correction keeps
 * "the guild" here and has it open what the guild actually holds for you, the
 * Team Log.
 */
export type NorthStationKey =
    | 'guildhall'
    | 'megashop'
    | 'quiz'
    | 'dojo'
    | 'yard'
    | 'yard-chess'
    | 'yard-gummi'
    | 'yard-memory'
    | 'casino'
    | 'rps'
    | 'stadium';

/**
 * The Guild Grounds' stations (nine rows — the Play Yard is a notice plus its
 * three tables, and the guild tree-hut is a door with no keeper).
 *
 * Coordinates were picked by flooding the shipped obstacle layer from the
 * south gate, not by eye: every row below is stood-next-to from all eight
 * octants, ≥64px from every other station, and clear of the map's own 29
 * NPC placements. `district-station-reach.spec.ts` re-judges all of it.
 */
export const NORTH_STATIONS: readonly DistrictStationDef<NorthStationKey>[] = [
    // The guild tree-hut's door, on PMDO's own `entrance_post_office` marker.
    //
    // H2 stood Chansey's register here; the owner's playtest (2026-09-15)
    // sent the register back to the square, because parties are made and
    // dispatched at the dungeon gate. What is left is the DOOR — no keeper,
    // and deliberately still a station: the guild hall is the one building on
    // this map a player walks up to, and a door whose prompt disappeared with
    // the clerk reads as scenery. The walk-up prompt still names the guild.
    {
        key: 'guildhall',
        anchor: 'entrance_post_office',
        x: 416,
        y: 176,
        labelKey: 'story.district.north.station.guildhall',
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
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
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
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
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
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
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
    // Meowth's casino, on the east edge of the Play Yard's existing tables.
    // This open lawn has eight approach directions and keeps prompts ≥64px apart.
    {
        key: 'casino',
        anchor: 'casino',
        x: 664,
        y: 336,
        labelKey: 'story.casino.station',
        npcId: '0052',
        npcName: 'Meowth',
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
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
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
    },
    // The Stadium — the rave club (doc 26 §10, doc 32 §7).
    //
    // Its anchor is a marker ADDED to `north.json`'s Stations layer rather
    // than one of the painting's own, which is a departure from every row
    // above and worth the sentence. The map ships eleven unclaimed markers and
    // only three clear the spec's bar: `stump_table` (a duplicated name, so
    // `find()` silently picks one of two), `mission_board` (already means
    // something else) and the two entrances.
    //
    // ## It moved, and why the first spot was wrong
    //
    // It shipped at (224,616) — chosen by flooding the obstacle layer from the
    // south arrival and taking the nearest legal spot clear of the map's own
    // 29 painted townsfolk. "Nearest to where the player lands" turned out to
    // be the wrong objective: it put the club's door, and then its whole lit
    // facade, in the corridor every player walks up (owner 2026-09-20: "The
    // stadium should be moved somewhere better in the north hub. maybe on the
    // west edge of the room instead of being in the middle of the room
    // pathing").
    //
    // (76,512) is the west lawn — the pocket bounded by the tree cluster on
    // the west (x≤69), the north-south path on the east (x≥150) and the town
    // road on the south (y≥561). Nothing routes through it, and the marquee's
    // west shoulder tucks into the tree line instead of floating in grass.
    // Re-picked with the same harness the first one was, and better on every
    // axis the specs read: eight of eight approach octants from BOTH the south
    // arrival and the west gate, 172px from the nearest other station (was
    // 85), 106px from the nearest townsfolk (was 85). One thing the harness
    // does not check and a human has to — the lane north from the road at this
    // x is clear, so walking up to the club is a straight line rather than a
    // detour around the mission board's invisible collider at x 88–128.
    //
    // `pnpm run emit:map-obstacles north` was re-run, so the fixture the reach
    // specs flood carries the moved marker.
    //
    // Bellossom is the star dancer rather than a pick of taste: hers is one of
    // the few sheets that actually carries a `Dance` animation, which is what
    // the floor plays (see `club-stage.ts`).
    {
        key: 'stadium',
        anchor: 'stadium',
        x: 76,
        y: 512,
        // The BARE NAME, not the club's own `prompt` key: `DistrictScene`
        // renders `[E] <label>` itself, and `club.prompt` already carries an
        // `[E]` for use inside the club, so pointing here at that key printed
        // "[E] [E] Dance with the star".
        labelKey: 'story.rhythm.club.station',
        npcId: '0182',
        npcName: 'Bellossom',
        // Open floor, no counter — a walk-up walked straight THROUGH her.
        // The both-ways rule in `district-station-reach.spec.ts` requires any
        // keeper on walkable ground to say so, and it caught this one.
        swappable: true,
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
    image: 'feature/district/north-v2.png',
    zoom: 3,
    bgm: NORTH_BGM,
    presence: 'north',
    spawnDefault: { x: 160, y: 656 },
    spawnFacings: { hub: 'up', west: 'right', north: 'down' },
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
