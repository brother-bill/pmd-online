import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictExit } from '../../../../core/scenes/district-kit/district-descriptor';
import { Scenes } from '../../../../shared/enums/scenes';

/**
 * The Lampkeepers' Guild's way in from the square (doc 87 §3, ticket G-3,
 * #6236): a stairwell in the grass east of Ampharos's shop, going down into
 * the guild hall (owner, 2026-12-15: H2, natural earth, §3.5).
 *
 * The owner: "Next to Ampharos, there is a hole/tunnel going underground …
 * Use it as the guild entrance. Make it pretty: large, a staircase, lit up.
 * The story must reference the hole or make sense of it."
 *
 * Everything here is placed from code, the way `SQUARE_GUILD_DOORSTEP` is:
 * the v5 contract is authored outside this repo and only moves when the
 * operator uploads a re-export. So the station, its arrival, its walk-into
 * strip and the hole's walls are this file's, and each square places its own
 * (doc 87 §3.5.6):
 *
 * - **v5** draws the stairwell (the hole x 836 to 900, y 440 to 504, five
 *   steps falling away north into a black arch) and the Lampkeepers' banner
 *   (`guild-portal-banner`). The live contract draws both: the H2 re-export
 *   is live (re-copied into `square-v5.json`'s fixture on 2026-12-18). The
 *   station stands at the stair head on the hole's south rim. A contract
 *   that does not carry the banner (an older export, a local folder) gets
 *   no stairs drawn: the station and its prompt are there, and pressing it
 *   goes down, as on the fallback.
 * - **5327** (the fallback) gets the station and its prompt, and no new
 *   art; pressing it goes down. Its painting has forest east of the shop,
 *   and the doc's "about (850, 440)" is inside it (the nearest the walker can
 *   stand is 113 px off, `hub-station-reach.spec.ts`), so the station stands
 *   on the forest's edge south of the gate road, north-east of the shop,
 *   where the road can reach its prompt (`SQUARE_GUILD_STAIRS`).
 *
 * Phaser-free: the reach specs and the layout read it directly. It names the
 * contract's shapes structurally (`ContractObjectSpot`) rather than
 * importing them: `square-stations.ts` imports this file, and the contract's
 * module imports that one.
 */

/** A contract object's identity and place, as the v5 contract carries it (`SquareV5Object`'s fields). */
export interface ContractObjectSpot {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly footY: number;
}

/** The station's key in `SQUARE_STATIONS`, and its presence anchor's name. */
export const GUILD_STAIRS_STATION = 'stairs' as const;

/** The square's exit down the stairs (v5 with the stairwell drawn), by name. */
export const GUILD_STAIRS_EXIT = 'guild-stairs';

/**
 * The fallback square's point (5327.png): the forest's edge south of the
 * gate road, north-east of Ampharos's house (doc 87 §3.5.6 asked for the
 * grass east of his fence, which 5327 paints as walled-off forest). Its
 * prompt is reached from the road a step north; 122 px from his doorstep
 * (752, 474), and clear of the register's, the board's and the gate's.
 */
export const SQUARE_GUILD_STAIRS: MapPoint = { x: 808, y: 352 };

/**
 * Where coming up the stairs lands on the fallback: on the gate road, a step
 * north of the station (which stands in the trees), facing up the road away
 * from them. v5 lands on its own stair head (`SQUARE_V5_GUILD_STAIRS`).
 */
export const SQUARE_GUILD_STAIRS_ARRIVAL: MapPoint = { x: 808, y: 308 };

/** The fallback's arrival faces up the road, away from the stairs in the trees. */
export const SQUARE_GUILD_STAIRS_ARRIVAL_FACING = 'up' as const;

/** The stairwell on v5, as the H2 export draws it: the hole's box, on the native 8 px grid. */
export const SQUARE_V5_GUILD_HOLE: MapRect = { x: 836, y: 440, w: 64, h: 64 };

/**
 * The bottom step, nearest the player (48 px wide, the widest of the five):
 * walking up into it goes down. A strip as deep as one step, so a walker
 * held up against the step above stands in it.
 */
export const SQUARE_V5_GUILD_STEP: MapRect = { x: 844, y: 496, w: 48, h: 8 };

/**
 * v5's point: the stair head, a step south of the hole's rim on the line of
 * the steps' middle (x 868), where the doc's captures stood the player.
 * 112 px from the guild desk (760, 479).
 */
export const SQUARE_V5_GUILD_STAIRS: MapPoint = { x: 868, y: 508 };

/**
 * The banner the H2 export stands at the hole's north-east corner (doc 87
 * §3.5.2): the Lampkeepers' mark, and what the opening's two lanterns hang
 * on (`square-v5-station-lights.ts`). Its being in the contract, where the
 * export put it, is how the square knows the stairwell is drawn: the banner
 * and the hole come in the same base and atlas.
 */
export const SQUARE_V5_GUILD_BANNER: ContractObjectSpot = {
    id: 'guild-portal-banner',
    x: 908,
    y: 400,
    footY: 449,
};

/** Does this contract draw the stairwell (the H2 export's banner, where it put it)? */
export function v5GuildStairsDrawn(contract: { readonly objects: readonly ContractObjectSpot[] }): boolean {
    const b = SQUARE_V5_GUILD_BANNER;
    return contract.objects.some(o => o.id === b.id && o.x === b.x && o.y === b.y && o.footY === b.footY);
}

/**
 * The stairwell's walls, as colliders: the whole hole but the bottom step's
 * strip, so a walker comes at the stairs only from the south, onto the
 * bottom step, and never over the drop from the grass at its sides or back.
 */
export function v5GuildStairsColliders(): MapRect[] {
    const hole = SQUARE_V5_GUILD_HOLE;
    const step = SQUARE_V5_GUILD_STEP;
    return [
        { x: hole.x, y: hole.y, w: hole.w, h: step.y - hole.y },
        { x: hole.x, y: step.y, w: step.x - hole.x, h: step.h },
        { x: step.x + step.w, y: step.y, w: hole.x + hole.w - (step.x + step.w), h: step.h },
    ];
}

/** The walk-into exit down the stairs (doc 87 §3.2): up into the bottom step goes down to the hall. */
export const GUILD_STAIRS_DOWN: DistrictExit & { rect: MapRect } = {
    to: Scenes.GuildHall,
    spawnOnArrival: Scenes.HubWorld,
    intent: 'up',
    rect: SQUARE_V5_GUILD_STEP,
};

/** v5's arrival up the stairs: on the stair head, facing out into the square, away from the hole. */
export const GUILD_STAIRS_ARRIVAL_FACING = 'down' as const;

/** The beat that lights the stairs (doc 87 §3.3): A1-3, Team Alakazam's scene, which opens the guild's books. */
export const GUILD_STAIRS_BEAT = 'act1.alakazam-sighting';

/** What the dark hole says before the guild's books open (doc 87 §3.3), walked into or pressed. */
export const GUILD_STAIRS_DARK_LINE = 'story.square.stairs.dark';

/**
 * The lamp-layer ids of the stairs' two lanterns (`SQUARE_V5_LANTERNS`'
 * `portal-w` and `portal-e`, as `lanternLampDefs` names them).
 */
export const GUILD_STAIRS_LAMP_IDS: readonly string[] = ['lantern:portal-w', 'lantern:portal-e'];

/** Is this lamp one of the stairs' lanterns, held dark because the guild's books are not open yet? */
export function guildStairsLampHeld(id: string, lit: boolean): boolean {
    return !lit && GUILD_STAIRS_LAMP_IDS.includes(id);
}
