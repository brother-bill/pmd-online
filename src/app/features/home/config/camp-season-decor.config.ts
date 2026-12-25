import type { CampSeason } from '../../../shared/config/pack-seasons.config';

/**
 * What a season stands round each camp besides its plants (owner 2026-12-24:
 * "id like to see all the seasonal maps, and also its not decorated much"):
 * little scenes out of the packs, a snowman with his sled, pumpkins by the
 * hay, a bench between flower boxes. Every scene stands on a spot just
 * outside the yard where the walker can never be, so the yard, the walk and
 * every collider are the camp's own all year (`camp-3d-season-decor.spec.ts`
 * holds each spot to that). Data of the season's lazy chunk only.
 */

/** A decoration's half width, half depth and height, world units, as its file has it (`tools/season-tiers.mjs decor` prints them). */
export const DECOR_SIZE = {
    bench: [0.53, 0.25, 0.76],
    flower_box_pink: [0.31, 0.43, 0.56],
    flower_box_yellow: [0.34, 0.49, 0.49],
    bird_house: [0.21, 0.16, 1.21],
    tulip_pink: [0.15, 0.19, 0.6],
    tulip_red: [0.11, 0.1, 0.54],
    daisy: [0.2, 0.2, 0.43],
    lavender: [0.17, 0.18, 0.51],
    flowers: [0.58, 0.61, 0.18],
    flowers_blue: [0.53, 0.58, 0.18],
    beehive: [0.31, 0.36, 1.05],
    skep: [0.31, 0.31, 0.77],
    wheelbarrow: [0.28, 0.67, 0.6],
    planter: [0.49, 0.18, 0.57],
    sunflower: [0.31, 0.25, 1.3],
    picnic: [0.64, 0.61, 0.62],
    umbrella: [0.9, 0.9, 1.51],
    hammock: [1.06, 0.31, 1.09],
    pumpkins: [0.47, 0.38, 0.45],
    hay: [0.49, 0.4, 0.94],
    hay_square: [0.44, 0.26, 0.47],
    scarecrow: [0.43, 0.33, 1.65],
    leaves: [0.74, 0.68, 0.05],
    mushroom_red: [0.21, 0.26, 0.4],
    mushroom_brown: [0.22, 0.26, 0.28],
    lamp: [0.36, 0.12, 1.76],
    lantern: [0.13, 0.12, 0.41],
    log_pile: [0.47, 0.38, 0.7],
    chopping: [0.46, 0.4, 0.8],
    barrel: [0.3, 0.32, 0.67],
    snowman: [0.47, 0.33, 1.31],
    snowman_beanie: [0.44, 0.31, 1.19],
    sled: [0.24, 0.57, 0.24],
    snowballs: [0.28, 0.28, 0.36],
    lamp_snowy: [0.23, 0.22, 1.82],
    bench_snowy: [0.57, 0.27, 0.74],
    tree_lit: [0.77, 0.74, 2.15],
    stump_snowy: [0.4, 0.39, 0.38],
    pole_sign: [0.3, 0.24, 1.44],
    snow_pile: [0.59, 0.43, 0.19],
    pot: [0.56, 0.51, 0.94],
    dummy: [0.28, 0.28, 1.21],
    seat: [0.31, 0.32, 0.31],
} as const satisfies Readonly<Record<string, readonly [number, number, number]>>;
export type DecorId = keyof typeof DECOR_SIZE;

/**
 * One piece of a scene: what, where from the scene's middle (world units,
 * +z toward the lens), its turn in degrees, and whether it is a detail,
 * which the Low preset leaves out with the lawn's blades.
 */
export type DecorPiece = readonly [id: DecorId, x: number, z: number, yaw?: number, detail?: 'detail'];
export type DecorScene = readonly DecorPiece[];

/** How far a scene reaches from its middle, world units: what its spot keeps clear. */
export const DECOR_REACH = { wide: 1.4, small: 0.88 } as const;

/** Each camp's spots, painting px, the best seen first. */
export const DECOR_SPOTS: Readonly<Record<string, Readonly<Record<keyof typeof DECOR_REACH, readonly (readonly [number, number])[]>>>> = {
    cavestop: {
        wide: [[42, 66], [408, 54], [-6, 450]],
        small: [[48, 150], [450, 228], [468, 384], [108, 18], [420, 486]],
    },
    forest: {
        wide: [[462, 114], [42, 492], [420, 516]],
        small: [[0, 114], [72, 0], [-24, 54], [486, 372], [-6, 426], [222, -24], [288, -24]],
    },
    spring: {
        wide: [[126, 300], [120, 414], [120, 600], [492, 336], [492, 468]],
        small: [[132, 498], [456, 624], [198, 630], [378, 630], [474, 552], [522, 630], [42, 546]],
    },
    garden: {
        wide: [[54, 282], [54, 396], [390, 258], [372, 546], [396, 372]],
        small: [[72, 480], [48, 552], [108, 582], [300, 594], [6, 462], [-12, 330], [60, 198]],
    },
    cliff: {
        wide: [[180, 60], [552, 78], [312, 48], [426, 48], [72, 30]],
        small: [[156, 138], [96, 162], [624, 120], [504, 12], [240, 0], [648, 60], [360, -18]],
    },
    snow: {
        wide: [[102, 540], [504, 540], [102, 660], [36, 306], [564, 306]],
        small: [[480, 618], [42, 390], [558, 390], [36, 492], [534, 660], [24, 564], [576, 582]],
    },
    canyon: {
        wide: [[702, 84], [1026, 84], [1068, 186], [900, 60], [1140, 102]],
        small: [[774, 42], [1134, 234], [744, 534], [810, 534], [900, 534], [678, 534], [1050, 534]],
    },
};

/**
 * The Canyon's bank south of its yard, painting px: its broad trees
 * stood between the lens and the yard and covered half of it, so none is
 * drawn there with the packs on (owner: far fewer trees in a camp).
 */
export const CANYON_OPEN_BANK = { x: 640, y: 530, w: 512, h: 94 } as const;

interface DecorKit {
    readonly wide: readonly DecorScene[];
    readonly small: readonly DecorScene[];
}

/** Each season's scenes, and the Canyon's own, which no season changes. A camp stands them round its spots in turn, each camp from another one. */
export const DECOR_KITS: Readonly<Record<CampSeason | 'canyon', DecorKit>> = {
    spring: {
        wide: [
            [['bench', 0, -0.15], ['flower_box_pink', -0.75, 0.15, 90], ['flower_box_yellow', 0.65, 0.2, 90, 'detail'], ['daisy', 0, 0.6, 20, 'detail']],
            [['flowers', -0.45, 0.1], ['flowers_blue', 0.48, -0.15, 40, 'detail'], ['bird_house', 0.05, -0.75, 10], ['tulip_red', 0.4, 0.6, 0, 'detail'], ['tulip_pink', 0.1, 0.8, 60, 'detail']],
            [['wheelbarrow', 0.25, 0, 35], ['planter', -0.45, -0.55, 10], ['tulip_pink', -0.65, 0.35], ['tulip_red', -0.4, 0.6, 80, 'detail'], ['tulip_pink', -0.75, 0.05, 140, 'detail']],
            [['beehive', -0.3, -0.4, 15], ['skep', 0.5, -0.3], ['flowers', 0, 0.45, 0], ['lavender', -0.8, 0.2, 0, 'detail'], ['lavender', 0.85, 0.35, 70, 'detail']],
            [['tulip_red', -0.6, 0.1], ['tulip_pink', -0.3, -0.25, 40], ['tulip_red', 0, 0.2, 90], ['tulip_pink', 0.3, -0.2, 150], ['tulip_red', 0.6, 0.15, 200], ['flowers', 0, -0.5, 0, 'detail'], ['flowers_blue', 0.1, 0.55, 90, 'detail']],
        ],
        small: [
            [['flower_box_pink', 0, 0, 90], ['tulip_red', -0.45, 0.35, 0, 'detail']],
            [['tulip_pink', -0.25, 0], ['tulip_red', 0.1, 0.25, 40], ['tulip_pink', 0.3, -0.15, 100]],
            [['bird_house', 0, -0.2, 15], ['daisy', -0.35, 0.3, 0, 'detail'], ['daisy', 0.3, 0.3, 50, 'detail']],
            [['lavender', -0.3, 0], ['lavender', 0.05, 0.3, 60], ['lavender', 0.35, -0.1, 130], ['lavender', 0, -0.35, 200, 'detail']],
            [['flowers_blue', 0, 0]],
        ],
    },
    summer: {
        wide: [
            [['picnic', 0, 0], ['umbrella', 0, 0]],
            [['sunflower', -0.65, 0.1, 0], ['sunflower', -0.2, -0.3, 20], ['sunflower', 0.25, 0.05, -15], ['sunflower', 0.65, -0.3, 10], ['sunflower', -0.7, -0.5, 30, 'detail'], ['daisy', 0.1, 0.6, 0, 'detail'], ['daisy', -0.35, 0.65, 70, 'detail']],
            [['hammock', 0, -0.1], ['barrel', 0.55, 0.55, 0, 'detail'], ['daisy', -0.5, 0.6, 0, 'detail']],
            [['beehive', -0.35, -0.3, 15], ['skep', 0.45, -0.2], ['lavender', -0.75, 0.35], ['lavender', -0.45, 0.6, 60], ['lavender', 0.1, 0.6, 130, 'detail'], ['flowers', 0.35, 0.4, 0, 'detail']],
            [['wheelbarrow', 0.3, 0.05, -30], ['sunflower', -0.55, -0.4], ['sunflower', -0.15, -0.65, 25], ['planter', -0.5, 0.35, 10, 'detail']],
        ],
        small: [
            [['sunflower', -0.25, 0.05], ['sunflower', 0.25, -0.15, 25], ['daisy', 0.1, 0.4, 0, 'detail']],
            [['planter', 0, 0], ['daisy', -0.35, 0.4, 0, 'detail']],
            [['daisy', -0.3, 0.05], ['daisy', 0.05, 0.3, 40], ['daisy', 0.3, -0.1, 90], ['daisy', -0.05, -0.3, 160, 'detail']],
            [['skep', 0, -0.2], ['lavender', -0.4, 0.2, 0, 'detail'], ['lavender', 0.35, 0.25, 80, 'detail']],
            [['flowers', 0, 0]],
        ],
    },
    autumn: {
        wide: [
            [['scarecrow', 0, -0.4], ['pumpkins', -0.55, 0.3, 20], ['pumpkins', 0.55, 0.25, 150], ['hay_square', 0.6, -0.5, -20, 'detail'], ['leaves', 0, 0.35, 0, 'detail']],
            [['hay', -0.4, -0.25, 25], ['hay_square', 0.55, -0.1, -15], ['pumpkins', 0.1, 0.55, 0], ['lantern', 0.6, 0.45, 0, 'detail']],
            [['log_pile', -0.35, -0.25, 10], ['chopping', 0.55, 0.05, -30], ['mushroom_brown', -0.6, 0.5, 0], ['leaves', 0.1, 0.35, 90, 'detail']],
            [['lamp', -0.1, -0.45, 180], ['pumpkins', -0.4, 0.25, 0], ['barrel', 0.5, -0.05], ['mushroom_red', 0.2, 0.65, 40, 'detail'], ['leaves', 0, 0.25, 40, 'detail']],
            [['wheelbarrow', 0.3, 0, 40], ['pumpkins', -0.5, 0.35, 10], ['hay_square', -0.45, -0.45, 15], ['leaves', 0, 0.3, 160, 'detail']],
        ],
        small: [
            [['pumpkins', 0, 0, 15]],
            [['mushroom_red', -0.2, 0], ['mushroom_brown', 0.25, 0.15, 60], ['mushroom_red', 0.1, -0.35, 140, 'detail']],
            [['hay_square', 0, -0.2, 10], ['pumpkins', 0, 0.28, 170]],
            [['hay_square', 0.05, -0.15, -15], ['lantern', 0.35, 0.4, 0, 'detail'], ['mushroom_brown', -0.35, 0.35, 30, 'detail']],
            [['barrel', -0.2, -0.15], ['pumpkins', 0.15, 0.25, 30]],
        ],
    },
    winter: {
        wide: [
            [['snowman', 0.15, -0.15], ['sled', -0.65, 0.2, 25], ['snowballs', 0.7, 0.4], ['snow_pile', 0, -0.55, 0, 'detail']],
            [['lamp_snowy', -0.75, -0.2], ['bench_snowy', 0.2, -0.1], ['snow_pile', 0.35, 0.5, 30, 'detail']],
            [['tree_lit', 0, 0]],
            [['snowman_beanie', -0.35, -0.1, 15], ['snowman', 0.5, -0.2, -15], ['snowballs', 0, 0.6, 0, 'detail']],
            [['log_pile', -0.35, -0.2, 10], ['stump_snowy', 0.55, 0.1], ['lantern', 0.1, 0.5], ['snow_pile', -0.3, 0.55, 0, 'detail']],
        ],
        small: [
            [['snowballs', 0, 0.1], ['snow_pile', 0, -0.2, 0, 'detail']],
            [['pole_sign', 0, 0]],
            [['snowman_beanie', 0, 0]],
            [['lamp_snowy', 0, -0.1], ['snowballs', 0.35, 0.3, 0, 'detail']],
            [['stump_snowy', 0, 0], ['lantern', -0.45, 0.35, 0, 'detail']],
        ],
    },
    canyon: {
        wide: [
            [['pot', 0, 0], ['seat', -0.85, 0.2], ['seat', 0.85, 0.15, 40]],
            [['barrel', -0.35, -0.2], ['barrel', 0.3, -0.3, 60], ['wheelbarrow', 0.1, 0.35, 80, 'detail'], ['lantern', -0.75, 0.3, 0, 'detail']],
            [['dummy', -0.35, -0.2, 20], ['hay_square', 0.45, 0, -20], ['hay_square', 0.2, 0.55, 15, 'detail']],
            [['lamp', 0, -0.3, 180], ['log_pile', 0.45, 0.2, -15], ['barrel', -0.5, 0.25]],
            [['hay', -0.3, -0.2, 30], ['hay_square', 0.55, 0.1, -10], ['sunflower', 0.25, -0.65, 0, 'detail']],
        ],
        small: [
            [['barrel', -0.2, 0], ['lantern', 0.3, 0.2]],
            [['sunflower', -0.2, 0], ['sunflower', 0.2, -0.2, 20]],
            [['log_pile', 0, 0, 10]],
            [['flowers', 0, 0]],
        ],
    },
};

/** Which scene of a kit a camp starts from, so no two camps stand the same one in the same corner. */
const FROM: Readonly<Record<string, number>> = { cavestop: 0, forest: 1, spring: 2, garden: 3, cliff: 4, snow: 0, canyon: 0 };

/** One piece as it stands on a camp: its place in painting px and its turn in degrees. */
export interface CampDecor {
    readonly id: string;
    readonly kind: DecorId;
    readonly x: number;
    readonly y: number;
    readonly yaw: number;
    readonly rank: 'dressing' | 'detail';
}

/** A camp's decorations in `season` (`null`: a camp no season changes); `worldPerPx` turns a scene's units into the painting's. */
export function campDecor(terrain: string, season: CampSeason | null, worldPerPx: number, middle: number): readonly CampDecor[] {
    const spots = DECOR_SPOTS[terrain];
    if (!spots) return [];
    const kit = DECOR_KITS[season ?? 'canyon'];
    const from = FROM[terrain] ?? 0;
    return (Object.keys(DECOR_REACH) as (keyof typeof DECOR_REACH)[]).flatMap(size => spots[size].flatMap(([sx, sy], i) => {
        // Turned a little toward the yard, so the scenes look in on the camp.
        const turn = sx < middle ? 20 : -20;
        const cos = Math.cos((turn * Math.PI) / 180);
        const sin = Math.sin((turn * Math.PI) / 180);
        const scenes = kit[size];
        return scenes[(from + i) % scenes.length].map(([kind, x, z, yaw = 0, detail], n) => ({
            id: `decor-${size}-${i}-${n}`,
            kind,
            x: sx + (x * cos + z * sin) / worldPerPx,
            y: sy + (z * cos - x * sin) / worldPerPx,
            yaw: yaw + turn,
            rank: detail ?? 'dressing' as const,
        }));
    }));
}
