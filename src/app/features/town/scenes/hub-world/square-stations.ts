import { SQUARE_LIGHTING } from './square-lighting';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TM_KECLEON_VARIANT_ID } from '../../../../shared/config/shops/kecleon-shop.config';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor, DistrictExit } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { PaintedWaterSpec } from '../../../../core/scenes/district-kit/district-painted-water';
import { Scenes } from '../../../../shared/enums/scenes';
import { HUB_BGM, NIGHT_TOWN_BGM } from '../../../../shared/config/music-registry';
import { SQUARE_SPAWN_DEFAULT } from '../../config/town-arrivals';
import type { ColumnEvent } from '../../../../shared/config/column-vfx.config';
import {
    GUILD_STAIRS_STATION,
    SQUARE_GUILD_STAIRS,
    SQUARE_GUILD_STAIRS_ARRIVAL,
    SQUARE_GUILD_STAIRS_ARRIVAL_FACING,
} from './square-guild-stairs';
import { SQUARE_SWAP_SHOP, SWAP_SHOP_KEEPER, SWAP_SHOP_STATION } from './square-swap-shop';

/**
 * Pokémon Square after the move (doc 32 §3, H4) — as data.
 *
 * Doc 32 §1 measured the clutter: 24 stations on 59×44 tiles, with the four
 * Kecleon brothers 17 px apart behind one counter and Munchlax and Pelipper
 * sharing a tile. §3 sent training and guild business north (H2), water and
 * mail south (H3) and home goods west with the homes (this ticket), and what
 * is left is the daily loop — board → shops → storage → gate — plus the
 * charter guild, the two daily hooks and the three roads out.
 *
 * Kept in its own module, free of Phaser and of Angular, exactly as
 * `guild-grounds-stations.ts` and `landing-stations.ts` are:
 * `hub-station-reach.spec.ts` walks every row below against the shipped
 * obstacle layer and `hub-ambient-props.spec.ts` measures the scenery against
 * it. Both used to read these coordinates by REGEX out of the scene source —
 * the square was the only map whose table lived inside a Phaser class — and
 * they import it now.
 */

/**
 * The square's station keys.
 *
 * Fourteen. The twelve doc 32 §3 left here were none of them renamed: the ones that went north
 * (`district/guild-grounds-stations.ts`) and the three that went south
 * (`district/landing-stations.ts`) kept their keys, their dialogs, their
 * gates and their chatter cast, because doc 32 §3 is a MOVE.
 *
 * `wareshop` came back to the square once and has left it again. H4 had
 * sent Kecleon's furniture counter west onto the plot, beside the homes; the
 * owner took that stall off the base (2026-10-13) and handed the same shop to
 * Sudowoodo on the square's east side; and the owner's playtest of
 * 2026-11-21 sent Sudowoodo and his stall out to the player's own base camp,
 * on the ground the west road arrives on (`features/home/config/wares-stall.ts`).
 * The shop is the plot's `wares` walk-up now; the live contract's leftovers
 * for it are dropped as it is read (`SQUARE_V5_RETIRED`).
 *
 * `stairs` is the Lampkeepers' Guild's way down into its hall, east of
 * Ampharos's shop (doc 87 §3, #6236, `square-guild-stairs.ts`).
 *
 * `swapshop` is the newest (doc 88 §8 EX-2c, #7092): Croagunk's Swap Shop,
 * which trades exclusive items (`square-swap-shop.ts`).
 *
 * `team` is back (owner playtest 2026-09-15, doc 32 §3): H2 sent Chansey's
 * register to the guild tree-hut door and the owner sent it home, because
 * parties are made and dispatched at the dungeon gate and that is where the
 * desk that signs them off belongs.
 */
export type SquareStationKey =
    | 'gate'
    | 'shop'
    | 'tmshop'
    | 'storage'
    | 'board'
    | 'party'
    | 'team'
    | 'bank'
    | 'guild'
    | 'plot'
    | 'appraisal'
    | 'visitor'
    | typeof GUILD_STAIRS_STATION
    | typeof SWAP_SHOP_STATION;

/**
 * Where the day's visitor stands (doc 20 §8) — the north rim of the
 * crossroads medallion, the one spot in the square everybody walks past on
 * the way to everywhere else.
 *
 * Not in `SQUARE_STATIONS` because the row cannot exist until the daily cycle
 * has resolved who is visiting; the scene pushes it in at runtime and the
 * reach spec measures this point.
 */
export const VISITOR_POINT: MapPoint = { x: 505, y: 268 };

/**
 * Ampharos's guild desk on the shipped square (5327.png, the fallback): the
 * doorstep of the south-east leaf house, beside the clay pot (owner
 * 2026-11-22). It is the same house the v5 art draws as Ampharos's guild,
 * where the contract's `stations.guild` stands him behind his counter at
 * (760,479). See the `guild` row below.
 */
export const SQUARE_GUILD_DOORSTEP: MapPoint = { x: 752, y: 474 };

/**
 * Where the guild desk stood until 2026-11-22: out on the crossroads stone's
 * south-west rim, a keeper walked through. Both the shipped table and the
 * r5 export (`square-v5.json`'s `stations.guild`) put it here, and the LIVE
 * contract keeps it until the operator uploads the re-export with
 * (760,479). While a contract still says this point, the square treats him
 * as what he is there (`v4Stations`: walked into, `swappable`;
 * `v4PresenceAnchors`: paired with the same crossroads point on the wire).
 * A contract with any other point is read as it is. Delete this, and the
 * two reads of it, once the live contract has moved.
 */
export const SQUARE_GUILD_CROSSROADS: MapPoint = { x: 476, y: 340 };

/**
 * The counters in the square.
 *
 * Every coordinate was read off the live painting (`?debug` click logger,
 * then the art itself at 8× with a 10 px grid) and then held to the shipped
 * `obstacles` layer by `hub-station-reach.spec.ts`: walkable from the spawn,
 * approachable from every side unless it is a counter you are served across,
 * and — doc 32 §3's closing line — none closer than 64 px to another, the two
 * Kecleon brothers excepted (they share one stall; see `shop`/`tmshop`).
 *
 * `anchor` names a point on a "Stations" object layer the square does not
 * have (`stationsOnMap: false` below, verified by the same spec), so these
 * coordinates ARE the source today. The names are picked anyway so that a
 * later re-cut of the map can override them the way every other map does.
 */
export const SQUARE_STATIONS: readonly DistrictStationDef<SquareStationKey>[] = [
    // The loop's exit, on the east road — the dungeon departure point.
    {
        key: 'gate',
        anchor: 'gate',
        x: 881,
        y: 318,
        labelKey: 'story.square.station.gate',
    },
    // The loop's start — and, since W1, a board rather than a bush.
    //
    // (430,400) stood it ON the hedge the painting runs down the west side of
    // the crossroads: with the obstacle layer re-cut from the painting that
    // spot is inside a collider, unapproachable from the east, and what the
    // owner saw there was "a bush" (playtest 2026-09-15) because the hedge
    // was the only thing drawn under the label. This is the crossroads' south
    // arm — open plaza, clear of both hedge rows, 8 approach octants, 67px
    // from the guild — and `HubWorldScene.decorateStation` stands the
    // `Mission_Board.None` art on it.
    //
    // Then out of the middle altogether (owner 2026-10-21): "move the bulletin
    // board somewhere else in the plaza. not in the middle area, but closer to
    // the dungeon gate on the right … to the right of blissey … not in the way
    // of the path. More on the grass in front of the tree is fine." So it
    // stands on the grass strip between the east road and the big tree east
    // of Chansey's register, its back to the trunk, feet on the verge: 83px
    // from the register, 67px from where Sudowoodo stood until 2026-11-21, and 40px up and left of the
    // gate's point — the one pair under 64px, declared in
    // `hub-station-reach.spec.ts`, where the road in front of the board names
    // the board and the updraft names the gate. Its legs are a collider
    // (`bulletin-board` in the map's obstacles), so it is read from the road
    // like a counter rather than walked through.
    //
    // Its prompt is sized to the board (owner playtest 2026-11-22: walking to
    // the east edge said "press E" for the board, not the gate): 24 px round
    // this point, not the map's 56 (`BALANCE.squarePromptReachPx`).
    {
        key: 'board',
        anchor: 'board',
        x: 850,
        y: 292,
        labelKey: 'story.square.station.board',
        promptReachPx: BALANCE.squarePromptReachPx.board,
    },
    // The loop's middle, and TWO brothers behind the north-west stall again
    // (owner playtest 2026-09-15): "The TM Kecleon store should also be next
    // to the Kecleon shop in its old position."
    //
    // H4 had sent the TM counter to the square's other painted stall, in the
    // south-east quadrant, because the carpet here is only 41 px wide (world
    // x 279–320) and doc 32 §3 asked for 64 px between stations. The owner's
    // correction is that the bug §1 measured was FOUR keepers on that carpet,
    // not two — so the pair comes back, as far apart as the art allows:
    //
    // - The painting puts a sack on the carpet's west end (world x 265–280)
    //   and a barrel on its east (305–314). The clear strip between them is
    //   x 280–305, and these two stand at its ends, 24 px apart.
    // - The street in front of the counter is an alcove the same width: a
    //   16 px body can stand at x 281…305, centre 293. The brothers' midpoint
    //   is 293, so nearest-wins splits the frontage in half — walk to
    //   the west wall and it is `shop`, to the east wall and it is `tmshop`,
    //   by ~8 px of margin either way. `hub-station-reach.spec.ts` measures
    //   that split and `e2e/tests/kecleon-brothers.spec.ts` walks it.
    // - Both one pixel right of where they first stood, 280 and 304 (owner
    //   playtest 2026-11-20: "the kecleons in the shop in the pokemon square,
    //   should both be moved 1 pixel to the right"). Square v5, the square
    //   every player stands in, takes the same pixel from
    //   `SQUARE_V5_STATION_NUDGES`; `kecleon-nudge.spec.ts` pins both.
    {
        key: 'shop',
        anchor: 'shop',
        x: 281,
        y: 237,
        labelKey: 'story.square.station.shop',
        npcId: '0352',
        npcName: 'Kecleon',
        cast: 'shop',
    },
    // …and his purple brother, back by the spot he kept until H4 (x 303):
    // 304 from 2026-09-15, 305 since the owner's pixel on 2026-11-20.
    {
        key: 'tmshop',
        anchor: 'tmshop',
        x: 305,
        y: 237,
        labelKey: 'story.square.station.tmshop',
        npcId: '0352',
        npcName: 'Kecleon',
        npcVariant: TM_KECLEON_VARIANT_ID,
        cast: 'tmshop',
    },
    {
        key: 'storage',
        anchor: 'storage',
        x: 324,
        y: 484,
        labelKey: 'story.square.station.storage',
        npcId: '0115',
        npcName: 'Kangaskhan',
        cast: 'storage',
    },
    // Banking before a run: the left of the two north-east counters.
    {
        key: 'bank',
        anchor: 'bank',
        x: 653,
        y: 259,
        labelKey: 'story.square.station.bank',
        npcId: '0053',
        npcName: 'Persian',
        cast: 'bank',
    },
    // Party forming happens at the gate end of the square (doc 32 §3).
    //
    // Chimecho since the owner's 2026-09-20 report. This post was Munchlax,
    // and so were the Play Yard notice and the hand game two maps north —
    // one species fronting a multiplayer lobby and two unrelated games, which
    // is why his ambient lines read as bleeding between them. He keeps the
    // yard (see `guild-grounds-stations.ts`); the lobby gets the keeper the
    // job already implies — the Assembly is where a team is put together, and
    // Chimecho is who puts it together.
    {
        key: 'party',
        anchor: 'party',
        x: 388,
        y: 264,
        labelKey: 'story.square.station.party',
        npcId: '0358',
        npcName: 'Chimecho',
        cast: 'party',
        // The one keeper in the square standing in a POCKET rather than in
        // the open: the alcove in front of the party post is 16px of
        // standable centres — one walker body — so Munchlax was something a
        // player physically walked through on the way to the counter recess
        // behind him. `hub-station-reach.spec.ts` measures both the pocket
        // and the fact that his post is standable ground.
        swappable: true,
        // 96 px from the TM counter on v5: a 56 px zone reached over it.
        promptReachPx: BALANCE.squarePromptReachPx.party,
    },
    // Chansey's Team Register, back on the east road (owner playtest
    // 2026-09-15): "It makes sense to move the Team Register chansey back to
    // their original spot near the dungeon entrance since that's where
    // parties are usually made/dispatched." H2 had moved the desk to the
    // guild tree-hut door on the Guild Grounds; this is the pre-H2 spot,
    // behind the open-air counter the painting draws in front of the east
    // house, 108 px up the road from the gate. The Munchlax party post stays
    // where H4 put it — the two are 385 px apart and neither moved for the
    // other.
    {
        key: 'team',
        anchor: 'team',
        x: 773,
        y: 260,
        labelKey: 'story.square.station.team',
        npcId: '0113',
        npcName: 'Chansey',
        cast: 'team',
    },
    // Lampkeepers' Guild (doc 15 A1-4): Ampharos's desk, at the house drawn
    // for it (owner 2026-11-22). The square v4/v5 art draws the south-east
    // house as Ampharos (his head for a roof, his tail light on top, the
    // contract's `guild-ampharos` and `counter-lampkeepers`), while this
    // table kept him out on the crossroads at (476,340), walked through, so
    // the house stood empty (`records/handoffs/2026-11-22-smeargle-building.md`).
    // On v5 the contract's `stations.guild` puts him behind that counter,
    // (760,479). This point is the shipped square's (5327.png, the
    // fallback), which draws a plain leaf house there and no counter: its
    // doorstep beside the clay pot, inside the fenced yard, where Smeargle
    // stood before he left for the Guild Grounds. It is also the guild's
    // anchor in the presence map, so a peer at the desk on one square
    // stands at it on the other.
    //
    // He used to be found by being in the way: a fresh entry lands on the
    // crossroads, and so did he. Now Team Alakazam's scene (A1-3, the beat
    // that opens the guild's books) ends with the camera on his desk and the
    // Partner saying where it is (`team-alakazam-cutscene.ts`).
    {
        key: 'guild',
        anchor: 'guild',
        x: SQUARE_GUILD_DOORSTEP.x,
        y: SQUARE_GUILD_DOORSTEP.y,
        labelKey: 'story.square.station.guild',
        npcId: '0181',
        npcName: 'Ampharos',
        cast: 'guild',
        // Served across something on both squares, so never walked into (no
        // `swappable`): on v5 across his counter, and here across the fence
        // round the south-east yard, from the sand to its south-west (the
        // nearest ground a player stands on is ~32 px off, inside his reach).
        // A zone of its own size: on v5 it reaches the counter's frontage
        // (25 px below him) and stops short of Xatu's (112 px west).
        promptReachPx: BALANCE.squarePromptReachPx.guild,
    },
    // Xatu's appraisal (doc 30 §1.3.4) — the counter that opens the deposit
    // boxes a team carries out of a dungeon. EoS keeps him at the Treasure
    // Town crossroads with the rest of the daily loop, so he stays on this
    // map, at the red-domed house in the south-east plaza.
    //
    // Behind his counter, on the carpet (owner 2026-09-23: "above the carpet,
    // where the other station keepers stand at their stations"). He stood at
    // (628,512), out on the sand in front of the counter and 25px west of its
    // centre line, with the counter between him and the carpet the painting
    // laid for him. Held to the painting the way the others are: Persian and
    // Chansey stand on their counters' centre line 4–5px above the counter's
    // top edge, and the Kecleon brothers 3px above theirs. This counter runs
    // world x 626–680 with its top edge at y 480, and the carpet behind it
    // x 633–673, y 456–480 — so x 653 (the centre of both) and y 476.
    //
    // That makes him the sixth counter keeper served ACROSS a counter, and
    // `hub-station-reach.spec.ts` holds him to their rules: inside the
    // obstacle layer (so not `swappable`), and approached from the street in
    // front of the counter rather than from all eight sides. 158px from the
    // nearest station (the bulletin board).
    {
        key: 'appraisal',
        anchor: 'appraisal',
        x: 653,
        y: 476,
        labelKey: 'story.square.station.appraisal',
        npcId: '0178',
        npcName: 'Xatu',
    },
    // The Lampkeepers' Guild's stairs down into its hall (doc 87 §3, #6236):
    // on this square, the forest's edge south of the gate road (the grass
    // east of the shop is walled-off forest here), with no stairs painted,
    // so pressing the prompt goes down; on v5, the
    // stair head of the stairwell drawn east of Ampharos's shop
    // (`SQUARE_V5_GUILD_STAIRS`, placed from code like the desk). No keeper:
    // the hole is the station. Dark, with its own line, until Team Alakazam's
    // scene opens the guild's books (A1-3, `GUILD_STAIRS_BEAT`).
    {
        key: GUILD_STAIRS_STATION,
        anchor: GUILD_STAIRS_STATION,
        x: SQUARE_GUILD_STAIRS.x,
        y: SQUARE_GUILD_STAIRS.y,
        labelKey: 'story.square.station.stairs',
    },
    // Croagunk's Swap Shop (doc 88 §5, EX-2c): exclusive items in, a rarer
    // one out. On open grass, so walked round on every side and walked into
    // like Chimecho (`swappable`); each square's point and why it is there
    // are `square-swap-shop.ts`'s.
    {
        key: SWAP_SHOP_STATION,
        anchor: SWAP_SHOP_STATION,
        x: SQUARE_SWAP_SHOP.x,
        y: SQUARE_SWAP_SHOP.y,
        labelKey: 'story.square.station.swapshop',
        npcId: SWAP_SHOP_KEEPER.npcId,
        npcName: SWAP_SHOP_KEEPER.npcName,
        swappable: true,
        promptReachPx: BALANCE.squarePromptReachPx.swapshop,
    },
    // The west road's signpost — a forgotten place until Persian hands the
    // deed over (doc 19). The prompt name comes from the feature's own subtree.
    //
    // It stood at (170,520) while the west road's mouth was up by the bushes.
    // W1 moved the mouth down into the fence gap the painting actually leaves
    // (see `SQUARE_ROADS`), and re-cut the obstacles from the painting — which
    // left (170,520) inside the south-west tree line, 119px from the nearest
    // ground a player can stand on. A signpost nobody can read is a signpost
    // that did not ship, so it moves to the road it points down: the north
    // verge of the west road, in the mouth of the fence gap.
    {
        key: 'plot',
        anchor: 'plot',
        x: 60,
        y: 300,
        labelKey: 'story.square.plot.name',
        feature: 'plot',
    },
];

/**
 * The wayfinding words at a road's mouth (doc 32 §4).
 *
 * This is SIGNAGE, not a walk-up label: it names a place you cannot yet see
 * from a road you are standing on, so it has to be readable from the road.
 * The counters' names are the opposite case and appear only within reach —
 * see `DistrictScene.promptAnchor`.
 *
 * The locked line reads the SAME gate the station behind it reads, so a sign
 * can never claim a door is shut that opens.
 */
export interface RoadSignpost {
    /** Where the TITLE's baseline sits; the other lines stack under it. */
    x: number;
    y: number;
    titleKey: string;
    bodyKey: string;
    /** Line shown when something down this road is still shut. */
    lockedKey?: string;
    /** The live gate, asked of the scene — never a cached flag. */
    isLocked?(gates: SquareRoadGates): Promise<boolean>;
    /**
     * How the lines are set, when not the shipped square's (gold 12 px
     * title, white 8 px lines, 12 px apart, over its dark board). v3 paints
     * a pale plank 25 px tall, so its text is smaller and dark.
     */
    face?: SignpostFace;
}

/** Text sizes (world px) and colours for a signpost's lines. */
export interface SignpostFace {
    titlePx: number;
    linePx: number;
    /** From one line's baseline to the next's. */
    lineStepPx: number;
    titleColour: string;
    lineColour: string;
    lockedColour: string;
    /** The outline round each glyph; absent: world text's own dark one. */
    stroke?: { colour: string; thickness: number };
}

/** The shipped square's signpost text: on its dark painted board. */
export const DARK_BOARD_FACE: SignpostFace = {
    titlePx: 12,
    linePx: 8,
    lineStepPx: 12,
    titleColour: '#ffd54f',
    lineColour: '#ffffff',
    lockedColour: '#8892a8',
};

/** What a signpost may ask the square about the districts behind it. */
export interface SquareRoadGates {
    isNorthGateShut(): Promise<boolean>;
    isSouthGateShut(): Promise<boolean>;
}

/**
 * One road leaving the square (doc 22 §2 T2a, doc 32 §4).
 *
 * The west road, the north road and the south road are the same seven facts,
 * so they are one table and one handler rather than three copies of
 * `createPlotGate`. The trigger rect, the walking intent, the destination and
 * the portal column are the shared `DistrictExit`'s (built below); what is
 * extra here is what the SQUARE has that the districts do not — a road that
 * can be shut, with a keeper's line and a gray sign, and a signpost.
 */
export interface SquareRoad {
    /** "Exits" rect name on the map; also this road's id. */
    name: string;
    exit: DistrictExit & { rect: MapRect; intent: NonNullable<DistrictExit['intent']> };
    /** Where the player lands coming back; a "Stations" point overrides it. */
    returnSpawn: MapPoint;
    returnSpawnAnchor: string;
    returnFacing: NonNullable<DistrictExit['intent']>;
    /** Story beat that opens the road. Absent = always walkable. */
    beat?: string;
    /** What the town says while the road is shut. */
    closedLineKey?: string;
    /** Stand a gray `Sign.None` this far right of the mouth while shut. */
    forgottenSignOffsetX?: number;
    signpost?: RoadSignpost;
}

/** How far off a shut road's mouth the closed line re-arms. */
export const ROAD_REARM_DISTANCE = 96;

const PLOT_PORTAL: ColumnEvent = 'hub-plot-portal';
const NORTH_PORTAL: ColumnEvent = 'hub-north-portal';
const SOUTH_PORTAL: ColumnEvent = 'hub-south-portal';

export const SQUARE_ROADS: readonly SquareRoad[] = [
    {
        name: 'plot',
        exit: {
            to: Scenes.Plot,
            spawnOnArrival: 'hub',
            intent: 'left',
            // In the FENCE GAP, which is what the painting says the way west
            // is (owner playtest 2026-09-15: "the hitbox for it needs to be
            // shifted down between the fences instead of by the bush. It's
            // misaligned center").
            //
            // The west edge carries two painted fences — one at y 273–290,
            // one at y 337–353 — with the road running out between them. The
            // old rect (y 200–272) sat above the upper fence, beside the row
            // of three round bushes, which is exactly the bush the owner
            // walked into. The gap is y 290–337; this is centred in it, and
            // `returnSpawn` lands on the road's own middle.
            rect: { x: 0, y: 292, w: 12, h: 44 },
            portal: PLOT_PORTAL,
        },
        returnSpawn: { x: 20, y: 306 },
        returnSpawnAnchor: 'spawn-west',
        returnFacing: 'right',
        beat: 'square.plot',
        closedLineKey: 'story.home.closed.1',
        forgottenSignOffsetX: 24,
    },
    {
        // The north road to the Guild Grounds (doc 32 §2/§4). The square's
        // painting has always had this road and never used it; the walkable
        // band at the top edge is x 472–540 (same BFS), so the trigger is the
        // mouth of it. Never gated: the district's own stations keep their
        // gates and the signpost says which are shut.
        name: 'north',
        exit: {
            to: Scenes.DistrictNorth,
            spawnOnArrival: 'hub',
            intent: 'up',
            rect: { x: 472, y: 0, w: 68, h: 16 },
            portal: NORTH_PORTAL,
        },
        returnSpawn: { x: 506, y: 96 },
        returnSpawnAnchor: 'spawn-north',
        returnFacing: 'down',
        signpost: {
            // The painting already stands a signpost here (world ~542,66) —
            // this hangs the words on it rather than a second prop in the
            // grass. Lines stack UPWARD of the art, which starts at y 55.
            x: 542,
            y: 30,
            titleKey: 'story.district.north.sign.title',
            bodyKey: 'story.district.north.sign.body',
            lockedKey: 'story.district.north.sign.locked',
            isLocked: gates => gates.isNorthGateShut(),
        },
    },
    {
        // The south road to the Landing (doc 32 §2/§4, H3) — the square's
        // other unused painted road. The sand runs from the crossroads down
        // to the bottom edge between two rails (the colliders at x 490–504
        // and x 544–560), so the mouth is the 40 px of road between them.
        name: 'south',
        exit: {
            to: Scenes.DistrictSouth,
            spawnOnArrival: 'hub',
            intent: 'down',
            rect: { x: 504, y: 688, w: 40, h: 16 },
            portal: SOUTH_PORTAL,
        },
        returnSpawn: { x: 524, y: 656 },
        returnSpawnAnchor: 'spawn-south',
        returnFacing: 'up',
        signpost: {
            // No painted signpost on this road (the north one has the only
            // sign art in the square), so the words hang on the grass west of
            // the road head, clear of the hedge row on its east side and
            // above the tree line that starts at y 573.
            x: 482,
            y: 552,
            titleKey: 'story.district.south.sign.title',
            bodyKey: 'story.district.south.sign.body',
            lockedKey: 'story.district.south.sign.locked',
            isLocked: gates => gates.isSouthGateShut(),
        },
    },
];

/**
 * Home from a region map (doc 68 §5): the region's road home arrives
 * `from: 'region'`, which stands the walker on the road just west of the
 * Dungeon Gate it left by, facing into town, rather than in the square's
 * middle. West of the gate's leave strip (`GATE_LEAVE_WEST_PX`), so the
 * gate does not open on arrival.
 */
export const REGION_ARRIVAL_WEST_PX = 44;

/** The arrival point a region's road home lands on, for a gate at `gate`. */
export function regionArrival(gate: { x: number; y: number }): { x: number; y: number } {
    return { x: Math.round(gate.x - REGION_ARRIVAL_WEST_PX), y: Math.round(gate.y) };
}

const SQUARE_GATE = SQUARE_STATIONS.find(station => station.key === 'gate')!;

/** The square's painting, CDN-relative: the map, and the river's source. */
const SQUARE_PAINTING = 'feature/hub-world/5327.png';

/**
 * Pokémon Square, as data (doc 32 §6 H4).
 *
 * The district shape since #1887 (2026-10-12): `square.json` names
 * `5327.png` in one "Below Player" image layer and `DistrictScene` draws it
 * once with `add.image`, at its real 944×704, under the same zoom 3 as every
 * other outdoor map. It used to be the last tile map in town: the painting
 * cut into 2,596 quads of 16px at zoom 4, whose edges landed between device
 * pixels under the fractional scale a device-pixel canvas adds, and showed
 * as white hairlines along the tile grid. Measured, the painting is native
 * 1:1 pixel art (157 colours, every channel a multiple of 8, no 2x2
 * structure), so drawing it as one quad loses nothing.
 *
 * The map is IN THE REPO since W1 (`public/maps/square.json`, the same shelf
 * the districts sit on). It used to be fetched from the CDN's
 * hand-managed `feature/` prefix, which meant the square was the one map in
 * town whose hitboxes could not be read in a diff or changed in a commit —
 * and the square is the map every playtest starts on. The PAINTING stays on
 * the CDN (`image`): it is 350KB of art, and art belongs there.
 *
 * What is still the square's alone is that it ships no "Stations" object
 * layer at all (`stationsOnMap: false`), so every arrival and every station
 * falls back to the coordinates in this file.
 */
export const HUB_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.HubWorld,
    lighting: SQUARE_LIGHTING,
    mapJson: 'maps/square.json',
    image: SQUARE_PAINTING,
    /** The districts' framing (doc 32 §2); was 4 until #1887 ("too zoomed in"). */
    zoom: 3,
    bgm: HUB_BGM,
    /** After dark (the lighting clock's `night`), the owner's Night Town (2026-11-29). */
    nightBgm: NIGHT_TOWN_BGM,
    presence: 'hub',
    stationsOnMap: false,
    /** First visit, and anything with no road behind it: the square's middle. */
    spawnDefault: SQUARE_SPAWN_DEFAULT,
    spawns: {
        ...Object.fromEntries(SQUARE_ROADS.map(road => [road.name, road.returnSpawnAnchor])),
        // No map names this point, so the fallback below always answers (a
        // map's own `spawn` would otherwise win).
        region: 'region-arrival',
        // Up the guild's stairs from its hall (doc 87 §3.2): the square's
        // first interior arrival, at the stair head, facing out.
        [Scenes.GuildHall]: 'guild-stairs-arrival',
    },
    spawnFallbacks: {
        ...Object.fromEntries(SQUARE_ROADS.map(road => [road.name, road.returnSpawn])),
        region: regionArrival(SQUARE_GATE),
        [Scenes.GuildHall]: SQUARE_GUILD_STAIRS_ARRIVAL,
    },
    spawnFacings: {
        ...Object.fromEntries(SQUARE_ROADS.map(road => [road.name, road.returnFacing])),
        region: 'left',
        [Scenes.GuildHall]: SQUARE_GUILD_STAIRS_ARRIVAL_FACING,
    },
    exits: Object.fromEntries(SQUARE_ROADS.map(road => [road.name, road.exit])),
};

/**
 * The square's river (W6) — "it would be nice if we could animate the water
 * in the main hub world section (to the left of the kecleon shop and runs
 * down the map)" (owner, 2026-09-15).
 *
 * Every number here was measured off the shipped 944×704 painting and is
 * locked by `square-river.spec.ts`; `district-painted-water.ts` says what the
 * fields mean and why the water is cut from the painting rather than fetched.
 *
 * - **mask** — hue 175…215° at saturation ≥ 0.55 and lightness ≥ 0.35 is the
 *   river's lit surface and nothing else on the map. Two neighbours in that
 *   hue family have to be kept out and each is excluded by a different floor:
 *   the shade band along the far bank (and the shadow under the north ledge)
 *   is rgb 72,120,144 → s 0.33, and the dark water line against the near bank
 *   is rgb 24,96,120 → l 0.28. Run over the shipped painting the threshold
 *   alone comes back as exactly TWO regions — the reach above the bridge and
 *   the reach below it — and the erosion is then purely the shoreline guard,
 *   leaving 14608px whose every pixel is one of the water's own four colours.
 * - **surface** — the painting's flat cyan, beneath glints that fade in place.
 * - **above** — the bridge and the shadow it casts on the water, re-laid over
 *   the moving surface. The mask already spares both (wood is not blue, and
 *   the cast shadow is the same desaturated slate as the bank), so this is
 *   belt AND braces: it puts the bridge above the water by depth, so a later
 *   widening of the colour window cannot walk the river over it.
 */
export const SQUARE_RIVER: PaintedWaterSpec = {
    textureKey: belowTextureKey(HUB_DESCRIPTOR),
    imageUrl: SQUARE_PAINTING,
    mask: {
        hue: [175, 215],
        minSaturation: 0.55,
        minLightness: 0.35,
        maxLightness: 0.95,
        erode: 1,
        minRegionPx: 64,
    },
    surface: [0, 192, 248],
    above: [{ x: 107, y: 296, w: 84, h: 65 }],
};
