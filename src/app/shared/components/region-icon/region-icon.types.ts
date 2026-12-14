/**
 * The 15 region icons (doc 69 §8.2): the ten `REGIONS`, then the Pit, the
 * weekly raid, a Base Camp, and the Daily Descent and the Weekly Trial (doc
 * 87 §4.4). `region-icon.component.spec.ts` holds the
 * first ten to `REGIONS`, so a new region cannot ship without its icon.
 */
export const REGION_ICON_REGION_IDS = [
    'the-hometown-wilds',
    'the-sealed-coast',
    'the-spine-of-the-sky',
    'the-riven-hours',
    'the-northern-reach',
    'the-lantern-marches',
    'the-riftfall-isles',
    'the-sunless-span',
    'the-hollow-crown',
    'the-worlds-edge',
] as const;

export const REGION_ICON_SPECIAL_IDS = ['pit', 'raid', 'camp', 'daily', 'weekly'] as const;

export type RegionIconId =
    | (typeof REGION_ICON_REGION_IDS)[number]
    | (typeof REGION_ICON_SPECIAL_IDS)[number];

export const REGION_ICON_IDS: readonly RegionIconId[] = [...REGION_ICON_REGION_IDS, ...REGION_ICON_SPECIAL_IDS];

/** The sizes the icon is drawn at, in px (a multiple of 8, so the 32 grid stays crisp at 16 and 48). */
export type RegionIconSize = 16 | 24 | 32 | 48;
export const REGION_ICON_SIZES: readonly RegionIconSize[] = [16, 24, 32, 48];

/** The loop each icon plays on its own layers (CSS in the component). */
export type RegionIconAnim =
    | 'sway'
    | 'waves'
    | 'wind'
    | 'tick'
    | 'snow'
    | 'flicker'
    | 'bob'
    | 'overcast'
    | 'orbit'
    | 'twinkle'
    | 'ember'
    | 'flare'
    | 'campfire';

export interface RegionIconLayer {
    /** The CSS hook: `.layer-<name>`. */
    readonly name: string;
    /** Space-separated one-row runs, `<colour char><x>.<y>.<width>`. */
    readonly runs: string;
}

export interface RegionIconArt {
    readonly anim: RegionIconAnim;
    /** Colour char to hex. */
    readonly palette: Readonly<Record<string, string>>;
    /** Bottom first. */
    readonly layers: readonly RegionIconLayer[];
}

export interface RegionIconRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly fill: string;
}

/** Parse a layer's runs into rects. Throws on a malformed run (a spec catches it). */
export function parseRuns(runs: string, palette: Readonly<Record<string, string>>): RegionIconRect[] {
    if (!runs.trim()) return [];
    return runs
        .trim()
        .split(/\s+/)
        .map(run => {
            const match = /^(\D)(\d+)\.(\d+)\.(\d+)$/.exec(run);
            const fill = match ? palette[match[1]] : undefined;
            if (!match || !fill) throw new Error(`bad region icon run: ${run}`);
            return { x: Number(match[2]), y: Number(match[3]), w: Number(match[4]), fill };
        });
}
