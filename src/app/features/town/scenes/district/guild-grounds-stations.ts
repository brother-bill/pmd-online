import { GUILD_GROUNDS_LIGHTING } from './guild-grounds-lighting';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_BGM } from '../../../../shared/config/music-registry';
import { NORTH_HUB_SPAWN } from '../../config/town-arrivals';

/**
 * Who stands on the Guild Grounds (doc 32 §3, H2) — as data.
 *
 * Doc 32 §1 measured the square's clutter and §3 decided where each knot
 * goes; these are the rows that left — seven of the original eight, since the
 * owner's 2026-09-15 playtest sent Chansey's register home to the square and
 * left the Pelipper building's door behind (`postoffice` since doc 87 §2). Nothing here is a coordinate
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
 * `postoffice` is the Pelipper building's door (PMDO's post office, a
 * Pelipper roof). It was `team` until the owner's playtest (2026-09-15) sent
 * Chansey's register back to the square, and the door is a station rather
 * than a hole in the table because a painted door with a walk-up prompt that
 * vanished is a dead door. It opened the Team Log until R83, led down into
 * the guild hall as `guildhall` until the guild's stairs opened under the
 * square (doc 87 §3), and leads into the Pelipper Post Office now (doc 87
 * §2, G-5).
 */
export type NorthStationKey =
    | 'postoffice'
    | 'megashop'
    | 'relearner'
    | 'studio'
    | 'swapshop'
    | 'quiz'
    | 'dojo'
    | 'yard'
    | 'yard-chess'
    | 'yard-gummi'
    | 'yard-memory'
    | 'casino'
    | 'rps'
    | 'stadium'
    | 'restaurant'
    | 'colosseum';

/**
 * The Guild Grounds' stations (the Play Yard is a notice plus its
 * three tables, and the Pelipper building is a door with no keeper).
 *
 * Coordinates were picked by flooding the shipped obstacle layer from the
 * south gate, not by eye: every row below is stood-next-to from all eight
 * octants, ≥64px from every other station, and clear of the map's own 29
 * NPC placements. `district-station-reach.spec.ts` re-judges all of it.
 */
export const NORTH_STATIONS: readonly DistrictStationDef<NorthStationKey>[] = [
    // The Pelipper building's door, on PMDO's own `entrance_post_office`
    // marker.
    //
    // H2 stood Chansey's register here; the owner's playtest (2026-09-15)
    // sent the register back to the square, because parties are made and
    // dispatched at the dungeon gate. What is left is the DOOR — no keeper,
    // and deliberately still a station: a door whose prompt disappeared with
    // the clerk reads as scenery.
    //
    // From R83 it led down into the guild hall. Since doc 87 §2 (G-5) it is
    // what PMDO painted it as, the post office: it leads into the Pelipper
    // Post Office (`Scenes.PostOffice`), where the Trade Post moved from the
    // Landing, and the guild is down the stairs in the square (§3).
    {
        key: 'postoffice',
        anchor: 'entrance_post_office',
        x: 416,
        y: 176,
        labelKey: 'story.district.north.station.postoffice',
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
        // Behind the stall's counter, on its carpet (owner 2026-10-27): his
        // shadow (drawn ~4px under the sprite's y) lands under the counter's
        // top (y 512–522), and the counter (x 224–271, its top outline at
        // y 512 to its bottom one at 531) is drawn over his feet.
        behindCounter: { keeperDy: -8, front: { x: 224, y: 512, w: 48, h: 20 } },
    },
    // The move relearner and egg-move tutor (doc 30 §1.5), on PMDO's own
    // `tutor` marker — the one anchor on this painting that already MEANT
    // this, sitting unclaimed since the map was converted. Nothing was added
    // to `north.json` for it and the obstacle fixture is untouched: the
    // reach spec has been flooding this point from both gates since H2.
    //
    // It is a COUNTER, and that is the one thing about it that needs saying
    // out loud. The painting puts a stall here, so the marker is inside the
    // obstacle layer: the four southern octants can be stood in, the nearest
    // ground is 9px away, and `swappable` is therefore absent — exactly the
    // shape of the mega-stone Kecleon at `shop`, and checked by the same
    // both-ways assertion in `district-station-reach.spec.ts`.
    //
    // Electivire because Explorers of Sky's relearner IS Electivire, and
    // because the brief's rule is a keeper species nobody else on this map
    // wears (owner 2026-09-20's duplicate-Munchlax report, #445): the
    // Grounds already hold Kecleon, Wobbuffet, Marowak, Munchlax, Meowth,
    // Loudred and Bellossom, and he is none of them.
    {
        key: 'relearner',
        anchor: 'tutor',
        x: 360,
        y: 536,
        labelKey: 'story.relearner.station',
        npcId: '0466',
        npcName: 'Electivire',
        // Behind the counter, in front of its backboard (owner 2026-10-27):
        // his shadow (~6px under the sprite's y) under the counter's top
        // (y 528–538), the counter (x 336–383, y 528–547) drawn over his feet.
        behindCounter: { keeperDy: -9, front: { x: 336, y: 528, w: 48, h: 20 } },
    },
    // Smeargle's Look Studio (owner 2026-11-22), on PMDO's own `swap`
    // marker: the swap stall, the tutor stall's twin 112 px east, which
    // stood empty with Sableye in front of it ("a counter this game does
    // not have"). It moved here from the square, where Smeargle stood
    // behind the counter of a house drawn for Ampharos's guild
    // (`records/handoffs/2026-11-22-smeargle-building.md`). `[E]` across the
    // counter is one greeting and then the player's own card, open in Edit
    // look (`DistrictScene.visitLookStudio`).
    //
    // A COUNTER, Electivire's shape: the counter's outline runs x 448..495,
    // y 528..547, and the obstacle layer already blocks y 528..544 there,
    // so the marker is inside it, the player is served from the road
    // below, and `swappable` is absent. 112 px from the relearner. Sableye,
    // PMDO's swap keeper, now stands on the road beside the row
    // (`north.json`'s NPCs layer), saying what he always said.
    {
        key: 'studio',
        anchor: 'swap',
        x: 472,
        y: 536,
        labelKey: 'story.district.north.station.studio',
        npcId: '0235',
        npcName: 'Smeargle',
        cast: 'studio',
        // Behind the counter, as Electivire stands behind his twin: his
        // shadow under the counter's top (y 528–538), the counter (x
        // 448–495, y 528–547) drawn over his feet.
        behindCounter: { keeperDy: -9, front: { x: 448, y: 528, w: 48, h: 20 } },
    },
    // Croagunk's Swap Shop (doc 88 §5, §8 EX-2c), on PMDO's own `music`
    // marker: the music stall on the north road, west of the post office.
    // Kricketune only ever talked in front of it, so the counter stood empty
    // until the owner sent Croagunk here from the square (2026-12-21). He
    // stands on the verge east of the stall now with Nosepass still beside
    // him, their lines kept (`north.json`'s NPCs layer, `Music_Owner` and
    // `Locator_Owner`). Nosepass had to come along: the road is the only way
    // to this counter, and from (224,176) he took half the ground its prompt
    // is offered from (`townsfolk-reach.spec.ts` asks for 65% of it).
    //
    // A COUNTER, Electivire's and Smeargle's shape on another road: its
    // outline runs x 224..271, y 144..163, and the obstacle layer blocks
    // y 144..160 there, so the marker is inside it, the player is served
    // from the road below, and `swappable` is absent.
    {
        key: 'swapshop',
        anchor: 'music',
        x: 248,
        y: 152,
        labelKey: 'story.swapshop.station',
        npcId: '0453',
        npcName: 'Croagunk',
        // As his two twins stand behind theirs: his shadow under the
        // counter's top, the counter drawn over his feet.
        behindCounter: { keeperDy: -9, front: { x: 224, y: 144, w: 48, h: 20 } },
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
    //
    // THE Munchlax. He was one of three until the owner's 2026-09-20 report
    // ("some duplicate pokemon share dialog that doesn't make sense"): the
    // square's party post and the hand game two lawns west were both him as
    // well, so one species fronted a multiplayer lobby and two unrelated
    // games. The yard is the station that keeps him, because every other
    // piece of him is already nailed here — the opening cutscene he hosts
    // (doc 26 §6), the table persona and its `yardMunchlaxCaptureBias`, the
    // `yard` town feature's `keeper`, and Marowak's grudge next door about
    // him calling the dojo mat a game. The other two were re-cast (Chimecho
    // at the square's party post, Loudred on the hand game below).
    //
    // `cast: 'yard'` is new and is the other half of the fix: his ambient
    // lines used to hang off the `party` cast id — the only Munchlax that
    // HAD one — so the multiplayer-lobby keeper stood in the square saying
    // "which table were you going to sit at". The lines did not move maps,
    // they moved mouths.
    {
        key: 'yard',
        anchor: 'yard',
        x: 496,
        y: 256,
        labelKey: 'story.yard.station.notice',
        npcId: '0446',
        npcName: 'Munchlax',
        cast: 'yard',
        // On open lawn with no counter in front of them, so a walk-up walked
        // straight THROUGH them; pushing into one now trades places (see
        // `swappable` on `DistrictStationDef`).
        swappable: true,
    },
    // ── the Play Yard's three boards, and who is sitting at them ──
    //
    // The tables used to be empty every minute of the game except one: the
    // opening cutscene staged Alakazam and Bidoof, then destroyed its whole
    // cast on the way out (`yard-opening-cutscene.ts`), so a player walked
    // away from the scene that promised "somebody is always playing here"
    // into a lawn with three unattended boards on it.
    //
    // `sitter` is that cast made permanent (see `StationSitter`), and the
    // cutscene now READS these seats rather than typing its own: the offsets
    // below are the ones it used to carry, so the staging a player watched is
    // exactly the tableau they are left with when the camera hands back.
    //
    // All three sit on the table's west side facing `right`, at the board's
    // near corner — the chair PMDO's stump table already suggests, and the
    // side that leaves the eastern approach (which is where a player arriving
    // from the notice board walks in from) clear.
    //
    // Each sitter also TALKS (`talk`, ticket #1887): "Talk to <species>" at
    // their seat, beside the table's own prompt. Nearest wins, so the table
    // keeps the board and its east side and the sitter answers from theirs —
    // the default the owner was asked about (a seated player at a table gets
    // the game, not the sitter's line), held by `townsfolk-reach.spec.ts`.
    {
        key: 'yard-chess',
        anchor: 'yard-chess',
        x: 592,
        y: 256,
        labelKey: 'story.yard.station.chess',
        table: true,
        // The wall you eventually want to hit (doc 26 §6) — three plies and a
        // node ceiling, the yard's one hard persona, and the only seat in the
        // yard whose occupant the opening scene bothers to introduce as a
        // threat.
        sitter: {
            npcId: '0065',
            npcName: 'Alakazam',
            dx: -24,
            dy: 8,
            facing: 'right',
            // He answers from his own side of the board; the table's prompt
            // still wins from the table's (`townsfolk-reach.spec.ts`).
            talk: {
                lines: [
                    'story.townsfolk.yard.chess.1',
                    'story.townsfolk.yard.chess.2',
                    'story.townsfolk.yard.chess.3',
                ],
            },
        },
    },
    {
        key: 'yard-gummi',
        anchor: 'yard-gummi',
        x: 592,
        y: 336,
        labelKey: 'story.yard.station.gummi',
        table: true,
        // The gentlest seat at the table and the one a new player should meet
        // first (`yard-personas.ts`) — mid-game before the player ever says
        // hello, which is the opening's whole argument staged rather than
        // stated.
        sitter: {
            npcId: '0399',
            npcName: 'Bidoof',
            dx: -22,
            dy: 8,
            facing: 'right',
            talk: {
                lines: [
                    'story.townsfolk.yard.gummi.1',
                    'story.townsfolk.yard.gummi.2',
                    'story.townsfolk.yard.gummi.3',
                ],
            },
        },
    },
    {
        key: 'yard-memory',
        anchor: 'yard-memory',
        x: 488,
        y: 328,
        labelKey: 'story.yard.station.memory',
        table: true,
        // Chatot, and the pick needs its sentence.
        //
        // The obvious choice was Wobbuffet: he is Concentration's authored
        // third seat, "remembers about half of what he sees". He is also the
        // quiz tent's keeper 170px north-west of this table — at zoom 3 both
        // are on screen at once, which is precisely the duplicate the owner
        // reported on 2026-09-20 ("some duplicate pokemon share dialog that
        // doesn't make sense"). Munchlax fronts the notice board and Alakazam
        // and Bidoof are seated above, so the last yard persona nobody else
        // on this map wears is Chatot.
        //
        // He does not deal into Concentration (`YARD_PERSONAS` gives him
        // chess and gummi), and that is fine for what this is: a sitter is
        // scenery, not an opponent list. A loud bird leaning over somebody
        // else's memory game, waiting for a seat, is in character for the one
        // persona the yard describes as greedy and unable to keep quiet.
        sitter: {
            npcId: '0441',
            npcName: 'Chatot',
            dx: -22,
            dy: 8,
            facing: 'right',
            // Leaning over a game he is not in, waiting for a seat — so
            // his lines are about the seat, not the game.
            talk: {
                lines: [
                    'story.townsfolk.yard.memory.1',
                    'story.townsfolk.yard.memory.2',
                    'story.townsfolk.yard.memory.3',
                ],
            },
        },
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
    //
    // Loudred since 2026-09-20. This was a SECOND Munchlax, 272 px from the
    // first one — at zoom 3 both are on screen at once, so the yard host and
    // the hand-game opponent were visibly the same person standing in two
    // places. Doc 21 §4's mechanic survives the re-cast intact because it was
    // never about Munchlax specifically: the tell works when the opponent
    // CANNOT keep the throw to himself, and Loudred physically cannot say
    // anything quietly. `rpsTellBias` is unchanged.
    {
        key: 'rps',
        anchor: 'rps',
        x: 224,
        y: 280,
        labelKey: 'story.rps.station.label',
        npcId: '0294',
        npcName: 'Loudred',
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
    // 2026-10-21: (76,512) → (106,512), the middle of that lawn (x 66…148).
    // The lit arch became a whole building (`club-marquee.ts`), and at 76 its
    // roof stood half inside the tree crowns ("not aligned that well with the
    // map", owner). Centred, the 80px roof fills the lawn from 66 to 146 and
    // touches neither the trees nor the path; the door marker moved with it.
    //
    // Bellossom is the star dancer rather than a pick of taste: hers is one of
    // the few sheets that actually carries a `Dance` animation, which is what
    // the floor plays (see `club-stage.ts`).
    {
        key: 'stadium',
        anchor: 'stadium',
        x: 106,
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
    // Spinda's Café (doc 45 §5) — the door, with Spinda standing in it.
    //
    // Another ADDED marker, on the Stadium's terms and picked with the
    // Stadium's harness: every point of the north-east lawn was flooded from
    // both arrivals, and (800,122) is the one that clears all of it at once —
    // eight of eight approach octants from `spawn-south` AND `entrance_west`,
    // a clear straight lane down from the north gate, 72px from the nearest
    // painted townsfolk (`NPC_Broke`, `NPC_Nonbeliever`), 240px from the
    // nearest other station, and — the one the harness cannot read and a
    // human had to — a 96×72 facade box above it with NO townsfolk, prop or
    // marker inside it. The doc's first guess (≈750,160) fails that last
    // one: its facade would stand on `NPC_Broke` and the picnic ground's
    // stump chairs. Here the building backs into the tree line exactly as
    // the club's marquee does on the west lawn, and the lawn in front of it
    // is PMDO's own picnic ground, whose two stump tables become the café's
    // outdoor seating (`restaurant-facade.ts`).
    //
    // Shuckle's painted juice counter (`juice`, 584,152) is the same lawn's
    // west end: the food end of town, without a word of dialogue.
    //
    // `pnpm run emit:map-obstacles north` was re-run for the two markers.
    {
        key: 'restaurant',
        anchor: 'restaurant',
        x: 800,
        y: 122,
        labelKey: 'story.square.restaurant.name',
        npcId: '0327',
        npcName: 'Spinda',
        feature: 'restaurant',
        // The café shut is Spinda at a dark door, not an empty lawn: the
        // facade is there either way, and a keeper tinted out in front of it
        // is doc 19's "the town forgot" rather than a missing building.
        forgottenAs: 'gray',
        // Open lawn in front of the door, the Bellossom case.
        swappable: true,
    },
    // Marowak's Colosseum gate (doc 64 §7): east of the plaza. Hitmonchan
    // calls the gates, because Marowak himself stays on the medallion with
    // the dojo. Gated with the dojo (its host).
    //
    // 2026-10-26: (688,440) on the east road → (770,352), the gate step of
    // the arena building on the east lawn (`colosseum-building.ts`; owner:
    // "a COLOSSEUM BUILDING outside it in the overworld"). The road spot
    // could not take a building: the road is the east side's only north-
    // south way through. The lawn east of it is a pocket nothing routes
    // through, 80px of open grass lies south of the gate, and
    // `colosseum-building.spec.ts` floods the map with the arena's solid
    // footprint standing. Without the building (the arena still dark) the
    // marker is open lawn, eight octants, like before.
    //
    // `pnpm run emit:map-obstacles north` was re-run for both markers.
    {
        key: 'colosseum',
        anchor: 'colosseum',
        x: 770,
        y: 352,
        labelKey: 'story.colosseum.station',
        npcId: '0107',
        npcName: 'Hitmonchan',
        feature: 'dojo',
        // On the open road: a walk-up would otherwise walk through him.
        swappable: true,
    },
];

/**
 * Smeargle's greetings at the look studio (`studio`), the next one each time
 * he is spoken to in a visit (`DistrictScene.visitLookStudio`). Each one ends
 * in his signature, and each one is the whole talk: the player's own card,
 * open in Edit look, follows it.
 */
export const STUDIO_GREETINGS: readonly string[] = [
    'story.district.north.studio.greeting.1',
    'story.district.north.studio.greeting.2',
    'story.district.north.studio.greeting.3',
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
    lighting: GUILD_GROUNDS_LIGHTING,
    // In-repo like the plot's: agents cannot upload to the CDN's
    // hand-managed `feature/` prefix, and the converter wrote it here.
    mapJson: 'maps/north.json',
    image: 'feature/district/north-v3.png',
    zoom: 3,
    bgm: NORTH_BGM,
    presence: 'north',
    spawnDefault: { x: 160, y: 656 },
    spawnFacings: {
        hub: 'up',
        // Coming back OUT of a door: face away from it, down the lawn, which
        // is the way the player was looking when they walked in.
        [Scenes.Club]: 'down',
        [Scenes.PersonalityQuiz]: 'down',
        [Scenes.Restaurant]: 'down',
        [Scenes.Colosseum]: 'down',
        [Scenes.PostOffice]: 'down',
    },
    spawns: {
        // Up the square's north road → in at the carved south opening.
        hub: NORTH_HUB_SPAWN,
        // PMDO's other two roads lead nowhere yet (doc 32 §6 parks the
        // canyon and cliff maps), and their markers are deliberately NOT
        // listed here: `entrance_west` and `entrance_north` now sit inside
        // the log piles that close each road (`guild-grounds-pois.ts`,
        // `road-west` and `road-north`), the Landing's rule. Whoever wires
        // those roads moves the piles and picks a point on the road itself.
        // The two rooms this map has doors into. Both hand back with
        // `{ from: <their scene key> }` — `ClubScene.leave()` and the quiz's
        // `returnTo` — and without these rows both landed on `spawnDefault`,
        // which is the south edge of the map: a player who left the stadium
        // on the west lawn was walked all the way back from the gate, and a
        // tent retake ended in the square's road mouth.
        //
        // `stadium-door` is ON the map (id 278, `north.json`'s Stations
        // layer): (106,572), 60px due south of Bellossom's post, on the town
        // road below the lawn and facing away down it. OUTSIDE the 56px
        // walk-up radius, deliberately — it used to be a fallback at
        // (76,544), 32px from the post and inside the radius "so the door
        // still offers itself", and that is the half of the 2026-09-23
        // soft-lock this row can fix: the press that left the room was still
        // held when the grounds came up, and a door in range took it
        // (`InteractEdge` is the other half, for every map). One step north
        // and the prompt is back.
        [Scenes.Club]: 'stadium-door',
        // Out of the café and onto the picnic lawn, 58px south of Spinda's
        // post — outside the walk-up radius for the `stadium-door` reason (a
        // press held from inside must not walk you straight back in), one
        // step from being back in it.
        [Scenes.Restaurant]: 'restaurant-door',
        // Out of the arena: on the lawn 66px south of Hitmonchan's gate
        // step, outside the walk-up radius for the `stadium-door` reason,
        // and short of the painted stump below it.
        [Scenes.Colosseum]: 'colosseum-gate',
        // The tent's name is still the square's idiom (see
        // `spawnFallbacks`): a name for a re-cut of `north.json` to honour,
        // and the point below until it does.
        [Scenes.PersonalityQuiz]: 'quiz-tent',
        // Out of the Pelipper Post Office's door (doc 87 §2): on the lawn
        // below it, outside the walk-up radius for the `stadium-door`
        // reason. A name for a re-cut of `north.json` to honour, and the
        // fallback point below until it does.
        [Scenes.PostOffice]: 'post-office-door',
    },
    spawnFallbacks: {
        // Out of the tent and onto the lawn below it: 28px south of
        // Wobbuffet's post, facing away, close enough that the `[E]` prompt
        // is right there for a second retake.
        [Scenes.PersonalityQuiz]: { x: 352, y: 248 },
        // 64px due south of the door's marker (`entrance_post_office`), so
        // just out of its 56px prompt, and as far from the quiz tent's and
        // the yard notice's (67px and 81px).
        [Scenes.PostOffice]: { x: 416, y: 240 },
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
