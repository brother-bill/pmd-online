import type { SquareStationKey } from './square-stations';
import type { SquareV5Contract, SquareV5Lamp, SquareV5Object } from './square-v5-contract';
import { v5ObjectDepth } from './square-v5-layout';
import { GUILD_STAIRS_STATION, SQUARE_V5_GUILD_BANNER } from './square-guild-stairs';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { LampLightDef } from '../../../../shared/lib/lighting/lamp-lights';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';

/**
 * The square's station lights (owner playtest 2026-11-22): "The kecleon shop
 * is not lit up in any way which makes them feel unwelcoming. either a lamp
 * post or some other more elegant lighting system for their shop would be
 * nice. chansey also misses lights on their door which would be nice."
 *
 * v5's night is its light map (`SquareV5Night`): the contract's fourteen
 * street lamps and sixteen lit windows, nothing else. Measured on the live
 * contract (2026-11-22, the full night, `square-v5-station-lights.spec.ts`
 * holds the numbers), the Kecleon brothers, Sudowoodo, the bulletin board,
 * Ampharos in the plaza and the daily visitor all stood at the bare ambient,
 * and Chansey, Persian and the party post only in their door transom's
 * thin glow. So each gets light from something that is THERE:
 *
 * - **Lanterns hung on the art.** Not new art: the lantern on the square's
 *   own lamp post (`SQUARE_V5_LANTERN_SHEET`, the post the Guild Grounds'
 *   lamps are cut from too), cut off its post in two shapes. `bracket` is the
 *   arm and the lantern under it, hung from a post's side: the Kecleon
 *   stall's fence posts (one each side, hanging over the counter's two ends)
 *   and the bulletin board's post. (Sudowoodo's awning post had one until
 *   his stall moved to the player's base, owner playtest 2026-11-21.) `sconce` is the
 *   lantern on its hook, flat on a wall: one each side of the three counter
 *   houses' doors (Chansey's, Persian's, the party post's). Each is a lamp:
 *   it lights through the same `LampLightLayer` (its own seeded moment in
 *   the evening, its soft rise, its drift) and is a light in the map.
 * - **Spills.** The warm wash a lit stall or doorway throws on the ground in
 *   front of it, as bright as its brightest lantern, so the counter a player
 *   walks up to is lit and not only the keeper behind it.
 * - **Ampharos's tail** (`SquareGuildLight` carries it), which the shipped
 *   square drew as an emissive bloom the light map does not draw.
 * - **The plaza's north lamps reach further** (`SQUARE_V5_LAMP_REACH`), to
 *   the mouth where the daily visitor stands.
 *
 * Every row names the contract object it hangs on, as the contract places
 * it (`object`), and holds only while that object is still there: the
 * contract is authored outside this repo, and a re-export that moves a
 * house drops its lanterns rather than leaving them on the grass (the rule
 * `SQUARE_V5_COUNTER_FRONTS` and `SQUARE_V5_STATION_NUDGES` follow).
 *
 * Phaser-free: a spec lays the whole night out from a contract.
 */

/** The lamp sheet the lanterns are cut from: the hung-right post west of the storage (23×50). */
export const SQUARE_V5_LANTERN_SHEET = 'objects/lamp-w-hedge-s-208-393.png';

/** A rectangle of the lantern sheet, and where its flame is inside it. */
export interface SquareV5LanternCut {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly flame: MapPoint;
}

/**
 * The two cuts, measured off the sheet (2026-11-22). The post is columns
 * 4–11; its arm runs right from column 12 on rows 12–14 under a knob at
 * 17–20, and the lantern hangs from it on a hook (rows 15–16), its body
 * columns 14–21 and rows 17–26, the flame's middle at (17.5, 22.5).
 *
 * `bracket` starts at the arm's root (its first column touches the post a
 * row of the art hangs it from) and takes the post cap's last two pixels of
 * outline on row 11 with it, which read as the arm's collar. `sconce` is the
 * hook and the lantern only.
 */
export const SQUARE_V5_LANTERN_CUTS = {
    bracket: { x: 12, y: 11, w: 10, h: 16, flame: { x: 5.5, y: 11.5 } },
    sconce: { x: 14, y: 15, w: 8, h: 12, flame: { x: 3.5, y: 7.5 } },
} as const satisfies Record<string, SquareV5LanternCut>;

export type SquareV5LanternCutName = keyof typeof SQUARE_V5_LANTERN_CUTS;

/** The contract object a station light hangs on, as the contract places it. */
export type SquareV5LightAnchor = Pick<SquareV5Object, 'id' | 'x' | 'y' | 'footY'>;

export interface SquareV5Lantern {
    readonly id: string;
    /** Whose counter or door it lights. */
    readonly station: SquareStationKey;
    readonly object: SquareV5LightAnchor;
    /**
     * Which cut is hung, or `painted`: a lantern the object's own art already
     * paints, which only needs its light (`x`, `y` are then its flame and
     * nothing is drawn).
     */
    readonly cut: SquareV5LanternCutName | 'painted';
    /**
     * Mirrored: a bracket whose arm reaches LEFT from a post on its right, a
     * sconce on a door's right. Phaser flips an image inside its own frame,
     * so the cut still covers `x`..`x + w`.
     */
    readonly flip: boolean;
    /** The cut's top-left, world px. */
    readonly x: number;
    readonly y: number;
    /** Its light's radius in the map, world px. */
    readonly radius: number;
}

export interface SquareV5Spill {
    readonly id: string;
    readonly station: SquareStationKey;
    readonly object: SquareV5LightAnchor;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    /** The lanterns that throw it: it is as lit as the brightest of them. */
    readonly lanterns: readonly string[];
}

const KECLEON_YARD: SquareV5LightAnchor = { id: 'yard-256-248', x: 255, y: 247, footY: 260 };
const BOARD: SquareV5LightAnchor = { id: 'board', x: 839, y: 244, footY: 279 };
const DOME_COUNTER: SquareV5LightAnchor = { id: 'dome-counter', x: 604, y: 471, footY: 524 };
const DOME: SquareV5LightAnchor = { id: 'dome-body', x: 597, y: 362, footY: 472 };
/** The Lampkeepers' banner at the guild stairwell's north-east corner (doc 87 §3.5.5): the opening's lanterns hang on it. */
const GUILD_BANNER: SquareV5LightAnchor = SQUARE_V5_GUILD_BANNER;

/** A counter house's door: its middle column, measured off the art (the arch's outline either side). */
interface CounterDoor {
    readonly station: SquareStationKey;
    readonly name: string;
    readonly object: SquareV5LightAnchor;
    readonly centerX: number;
}

/**
 * The three counter houses share one door (2026-11-22, off the composed
 * square): an arch whose outline is the two columns 11–12 px either side of
 * the middle, rows 230–254, with seven columns of wall each side before the
 * trunk's edge. Chansey's is the one the owner asked for; Persian's and the
 * party post's are the same door at the same dark, and the ask was that no
 * counter keeper stands in it.
 */
const COUNTER_DOORS: readonly CounterDoor[] = [
    { station: 'team', name: 'chansey', object: { id: 'house-orange-784-256', x: 739, y: 119, footY: 256 }, centerX: 783.5 },
    { station: 'bank', name: 'persian', object: { id: 'house-green', x: 595, y: 143, footY: 256 }, centerX: 639.5 },
    { station: 'party', name: 'party', object: { id: 'house-teal', x: 347, y: 143, footY: 256 }, centerX: 391.5 },
];

/** A sconce's top row: the lantern's body on rows 239–248, the door's middle height. */
const SCONCE_TOP = 237;
/** Each sconce covers the arch's outer outline column, so it reads as part of the door frame. */
const SCONCE_LEFT_DX = -18.5;
const SCONCE_RIGHT_DX = 11.5;

function doorLanterns(door: CounterDoor): SquareV5Lantern[] {
    const at = (dx: number) => door.centerX + dx;
    return [
        { id: `${door.name}-door-w`, station: door.station, object: door.object, cut: 'sconce', flip: false, x: at(SCONCE_LEFT_DX), y: SCONCE_TOP, radius: 34 },
        { id: `${door.name}-door-e`, station: door.station, object: door.object, cut: 'sconce', flip: true, x: at(SCONCE_RIGHT_DX), y: SCONCE_TOP, radius: 34 },
    ];
}

/**
 * Every lantern, in the order the lamp layer schedules them (after the
 * contract's own lamps).
 *
 * The Kecleon stall (owner: "lanterns hung on the stall's own posts"): the
 * yard's side fences run down x 256–263 and 320–327 to the counter
 * (x 264–319, its top rows 241–250). Each bracket's arm comes off the fence
 * on rows 233–236, and its lantern hangs over the counter's end, rows
 * 239–248, either side of the brothers (who stand at x 284 and 300).
 *
 * The bulletin board: its right post is x 877–883 under the thatch (its eave
 * row 258); the lantern hangs outside it, toward the gate road it is read
 * from.
 *
 * Xatu's appraisal counter is the Kecleon stall's twin: fences down
 * x 613–620 and 676–683, the counter between them (top rows 505–514), Xatu
 * on the carpet behind it, so two brackets hang the same way. The dome
 * itself already PAINTS a lantern on a curled bracket at its west side
 * (rows 444–455): it was dark all night, and is lit where it hangs.
 *
 * The guild's stairs (doc 87 §3.5.5, owner 2026-12-15: two small lamps over
 * the opening, nothing painted lit): two sconces over the arch's top
 * corners, hung on the Lampkeepers' banner at the stairwell's north-east
 * corner, and their spill down the steps. They hold only while the
 * contract carries the banner (the H2 export). Dark until the guild's books
 * open (A1-3, doc 87 §3.3): the square holds their light out of the lamp
 * layer before that (`GUILD_STAIRS_BEAT`), and the lanterns themselves hang
 * dark.
 */
export const SQUARE_V5_LANTERNS: readonly SquareV5Lantern[] = [
    { id: 'kecleon-w', station: 'shop', object: KECLEON_YARD, cut: 'bracket', flip: false, x: 264, y: 233, radius: 44 },
    { id: 'kecleon-e', station: 'tmshop', object: KECLEON_YARD, cut: 'bracket', flip: true, x: 310, y: 233, radius: 44 },
    ...COUNTER_DOORS.flatMap(doorLanterns),
    { id: 'board-e', station: 'board', object: BOARD, cut: 'bracket', flip: false, x: 884, y: 258, radius: 52 },
    { id: 'xatu-w', station: 'appraisal', object: DOME_COUNTER, cut: 'bracket', flip: false, x: 621, y: 496, radius: 44 },
    { id: 'xatu-e', station: 'appraisal', object: DOME_COUNTER, cut: 'bracket', flip: true, x: 666, y: 496, radius: 44 },
    { id: 'dome-painted', station: 'appraisal', object: DOME, cut: 'painted', flip: false, x: 603.5, y: 450, radius: 40 },
    { id: 'portal-w', station: GUILD_STAIRS_STATION, object: GUILD_BANNER, cut: 'sconce', flip: false, x: 850, y: 440, radius: 44 },
    { id: 'portal-e', station: GUILD_STAIRS_STATION, object: GUILD_BANNER, cut: 'sconce', flip: true, x: 878, y: 440, radius: 44 },
];

/**
 * The spills: the Kecleon stall onto the carpet of path in front of its
 * counter, each counter house onto its doorstep and the counter in front of
 * it. (Sudowoodo's stall threw one onto the east road until it moved to the
 * player's base, 2026-11-21.)
 */
export const SQUARE_V5_SPILLS: readonly SquareV5Spill[] = [
    { id: 'kecleon-front', station: 'shop', object: KECLEON_YARD, x: 292, y: 266, radius: 46, lanterns: ['kecleon-w', 'kecleon-e'] },
    ...COUNTER_DOORS.map(door => ({
        id: `${door.name}-step`,
        station: door.station,
        object: door.object,
        x: door.centerX,
        y: 262,
        radius: 38,
        lanterns: [`${door.name}-door-w`, `${door.name}-door-e`],
    })),
    { id: 'xatu-front', station: 'appraisal', object: DOME_COUNTER, x: 648, y: 530, radius: 40, lanterns: ['xatu-w', 'xatu-e'] },
    { id: 'portal-steps', station: GUILD_STAIRS_STATION, object: GUILD_BANNER, x: 868, y: 472, radius: 44, lanterns: ['portal-w', 'portal-e'] },
];

/**
 * A contract lamp whose light reaches further than the contract gives it,
 * keyed on where the contract puts that light (it holds only while it is
 * still there). The two lamps at the plaza's north mouth (light at
 * (472.5, 208) and (534.5, 208)) stop 54 px out, short of the mouth where
 * the daily visitor stands (504, 268) by some 14 px either side; at 80 the
 * mouth is in both pools.
 *
 * The Dungeon Gate's two posts (owner playtest 2026-11-22: the east exit
 * wants "some indicator like a light" saying Set Out Exploring is that way)
 * are the same case. Their lights hang at (929.5, 254) and (929.5, 361),
 * 50 and 57 px from the middle of the gate's touch strip (932, 304), so at
 * the contract's 54 the mouth the chevrons are drawn on sat dark between
 * two lit lamps; at 80 it is in both pools.
 *
 * Croagunk's Swap Shop (doc 88 §5, `square-swap-shop.ts`) stands 48 px
 * from the plaza's south-east lamp (light at (534.5, 408)), at the edge of
 * its 54, where he read a third of his day art at night; at 80 he is in its
 * pool, as every keeper is (`square-v5-station-lights.spec.ts`).
 */
export const SQUARE_V5_LAMP_REACH: readonly { readonly id: string; readonly light: MapPoint; readonly radius: number }[] = [
    { id: 'n-plaza-w', light: { x: 472.5, y: 208 }, radius: 80 },
    { id: 'n-plaza-e', light: { x: 534.5, y: 208 }, radius: 80 },
    { id: 'gate-n', light: { x: 929.5, y: 254 }, radius: 80 },
    { id: 'gate-s', light: { x: 929.5, y: 361 }, radius: 80 },
    { id: 's-plaza-e', light: { x: 534.5, y: 408 }, radius: 80 },
];

/** A lamp's radius in the map: the contract's, or `SQUARE_V5_LAMP_REACH`'s while that row holds. */
export function v5LampRadius(lamp: Pick<SquareV5Lamp, 'id' | 'light' | 'radius'>): number {
    const reach = SQUARE_V5_LAMP_REACH.find(row => row.id === lamp.id && row.light.x === lamp.light.x && row.light.y === lamp.light.y);
    return reach?.radius ?? lamp.radius;
}

function anchored(contract: Pick<SquareV5Contract, 'objects'>, anchor: SquareV5LightAnchor): boolean {
    return contract.objects.some(o => o.id === anchor.id && o.x === anchor.x && o.y === anchor.y && o.footY === anchor.footY);
}

/**
 * The lanterns this contract can light: each one's object is where the row
 * expects it, and a hung one needs the lantern sheet among the contract's
 * objects (it is cut from it). A painted one needs only its object.
 */
export function v5Lanterns(contract: Pick<SquareV5Contract, 'objects'>): SquareV5Lantern[] {
    const sheet = contract.objects.some(object => object.sheet === SQUARE_V5_LANTERN_SHEET);
    return SQUARE_V5_LANTERNS.filter(lantern => (sheet || lantern.cut === 'painted') && anchored(contract, lantern.object));
}

/** The spills whose object holds and at least one of whose lanterns is hung. */
export function v5Spills(contract: Pick<SquareV5Contract, 'objects'>, lanterns: readonly SquareV5Lantern[]): SquareV5Spill[] {
    const hung = new Set(lanterns.map(lantern => lantern.id));
    return SQUARE_V5_SPILLS.filter(spill => anchored(contract, spill.object) && spill.lanterns.some(id => hung.has(id)));
}

/** A lantern's flame, world px: the cut's, mirrored with it (a painted one's is its own point). */
export function lanternFlame(lantern: Pick<SquareV5Lantern, 'cut' | 'flip' | 'x' | 'y'>): MapPoint {
    if (lantern.cut === 'painted') return { x: lantern.x, y: lantern.y };
    const cut = SQUARE_V5_LANTERN_CUTS[lantern.cut];
    return { x: lantern.x + (lantern.flip ? cut.w - cut.flame.x : cut.flame.x), y: lantern.y + cut.flame.y };
}

/** A hair over its object: a lantern draws on the post or wall it hangs from. */
export const SQUARE_V5_LANTERN_LIFT = 0.0002;

/** A lantern's depth: on its object's row (`v5ObjectDepth`), lifted over the object itself. */
export function v5LanternDepth(lantern: Pick<SquareV5Lantern, 'object'>): number {
    return v5ObjectDepth(lantern.object) + SQUARE_V5_LANTERN_LIFT;
}

/** The lanterns as the lamp layer schedules them: each a lamp whose light is its flame. */
export function lanternLampDefs(lanterns: readonly SquareV5Lantern[]): LampLightDef[] {
    return lanterns.map(lantern => {
        const flame = lanternFlame(lantern);
        return { id: `lantern:${lantern.id}`, x: flame.x, y: flame.y, light: flame };
    });
}

/** The lanterns as light sources, at a level and a reach each (their schedule's). */
export function v5LanternLights(
    lanterns: readonly SquareV5Lantern[],
    levels: readonly number[],
    reaches: readonly number[] = [],
): LightSource[] {
    const { lanternColour, lanternStrength } = BALANCE.lightMap;
    return lanterns.map((lantern, index) => {
        const flame = lanternFlame(lantern);
        return {
            id: `lantern:${lantern.id}`,
            x: flame.x,
            y: flame.y,
            radius: lantern.radius * (reaches[index] ?? 1),
            baseRadius: lantern.radius,
            colour: lanternColour,
            level: levels[index] ?? 0,
            strength: lanternStrength,
        };
    });
}

/** The spills as light sources: each as lit as the brightest of its lanterns. */
export function v5SpillLights(
    spills: readonly SquareV5Spill[],
    lanterns: readonly SquareV5Lantern[],
    levels: readonly number[],
): LightSource[] {
    const { spillColour, spillStrength } = BALANCE.lightMap;
    const level = new Map(lanterns.map((lantern, index) => [lantern.id, levels[index] ?? 0]));
    return spills.map(spill => ({
        id: `spill:${spill.id}`,
        x: spill.x,
        y: spill.y,
        radius: spill.radius,
        colour: spillColour,
        level: Math.max(0, ...spill.lanterns.map(id => level.get(id) ?? 0)),
        strength: spillStrength,
    }));
}

/** Where the guildmaster's light is now (`SquareGuildLight.light`), and how much of him shows. */
export interface SquareV5GuildGlow {
    readonly x: number;
    readonly y: number;
    readonly alpha: number;
}

/** Ampharos's tail as a light source, or none while nobody carries it. */
export function v5GuildGlowLight(glow: SquareV5GuildGlow | null): LightSource[] {
    if (!glow || !(glow.alpha > 0)) return [];
    const { radius, colour, strength } = BALANCE.lightMap.guildGlow;
    return [{ id: 'guild-glow', x: glow.x, y: glow.y, radius, colour, level: Math.min(1, glow.alpha), strength }];
}
