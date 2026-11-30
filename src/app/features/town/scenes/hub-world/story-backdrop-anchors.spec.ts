import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import { STORY_BACKDROPS, STORY_BACKDROP_STAND_INS, type StoryBackdrop } from '../../../story/scenes/story-backdrops';
import { ACT1_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act1';
import { ACT2_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act4';
import { decodePng, type RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { CLASH_STAGING } from './act2-shore-cutscenes';
import { HALFTURN_STAGING, HOUR_BEFORE_STAGING, HOUR_BEFORE_VISIT_STAGING, NIB_STAGING, STASH_BELL, STASH_STAGING } from './act3-square-cutscenes';
import { CHARIZARD_GOES_STAGING, OBSERVATORY_STAGING, RETURNS_STAGING } from './act3-north-cutscenes';
import { SUMMIT_BACKDROP, SUMMIT_STAGING } from '../../../story/scenes/summit-staging';
import {
    EVENSONG_LAMPS,
    HARROWFIELD_STAGING,
    LASTLIGHT_BOARD_AT,
    LASTLIGHT_STAGING,
    MASKS_ON_THE_ROAD,
    NAMES_STAGING,
    RETURN_HILL_STAGING,
    THREE_SEATS_STAGING,
} from './act4-square-cutscenes';
import { SALTLIGHT_EPILOGUE_STAGING } from '../district/act2-saltlight-epilogue';
import { SALTLIGHT_STAGING } from '../district/act2-landing-cutscenes';

/**
 * Every point a story beat pins something at on a painting (painting px),
 * held against the committed native PNG it is drawn on
 * (`docs/reference/story-backdrops/`, byte for byte as the CDN serves it;
 * `story-backdrops.spec.ts` holds the hashes):
 *
 * - something that stands (a prop, a walker) stands on floor: a pixel of
 *   one of the colors its painting paints the ground in, never a wall,
 *   a roof, an outline, the sky or the water;
 * - a swimmer is on the painting's water, and a flier is anywhere in frame;
 * - on a painting whose floor is all under the story box (`FLOORLESS`), a
 *   cast that stands stands in front of the painting instead: its feet on
 *   the box's top edge, so its middle in the band just above it;
 * - every one of them rests above the story box, which covers the screen's
 *   bottom quarter (the painting's bottom 45 rows at 16:9).
 *
 * Exits are not checked: they are where an actor leaves the frame to.
 */
const STAGING = join(import.meta.dirname, '../../../../../../docs/reference/story-backdrops/staging');
const WIDTH = 320;
const HEIGHT = 180;
const STORY_BOX_TOP = HEIGHT * 0.75;

type Rgb = readonly [number, number, number];

/**
 * The colors each painting paints its ground in, read off the PNG (the
 * palettes are flat, so each is an exact pixel value). Only the paintings
 * something stands on need a row.
 */
const FLOOR: Partial<Record<StoryBackdrop, readonly Rgb[]>> = {
    // The road's two pale stones and the grass either side of it.
    lastlight: [
        [108, 127, 137],
        [83, 102, 117],
        [56, 78, 101],
    ],
    // The lane down from the tower, and its grass verge.
    'partner-town-dusk': [
        [90, 69, 85],
        [58, 58, 50],
    ],
    // The headland's rock, lit and shaded (Groudon's side of the Clash).
    'sealed-coast-clash': [
        [221, 104, 38],
        [174, 52, 25],
        [181, 75, 33],
        [181, 66, 32],
        [158, 53, 28],
        [130, 29, 18],
    ],
    // The camp's snow, lit and in the tents' shade (A3-7c's team, and the
    // summit's two while it stands in for the summit, `STORY_BACKDROP_STAND_INS`).
    observatory: [
        [241, 251, 254],
        [228, 246, 253],
        [166, 202, 228],
    ],
    // The summit's snow ledge, its two whites and its blue shade (A3-7d, A3-7e).
    'vast-ice-summit': [
        [251, 254, 251],
        [246, 252, 250],
        [192, 223, 246],
    ],
    // The cliff path up to the lighthouse, lit and in shade (A2-5e's Ampharos),
    // and the beach's sand below the huts (A2-1a's pair and Corsola).
    'saltlight-dusk': [
        [110, 70, 71],
        [74, 48, 49],
        [166, 105, 65],
    ],
    // The cobbles down to the jetty and the bank's grass (A3-1a).
    halfturn: [
        [95, 88, 69],
        [146, 167, 74],
    ],
    // The summit's flat top, in the night and in the door's light (A3-2a).
    'door-of-dusk': [
        [36, 43, 61],
        [29, 34, 53],
        [61, 50, 60],
        [82, 58, 59],
        [158, 98, 59],
    ],
    // The road by the stone, the yards' and the lane's earth (A4-1a).
    harrowfield: [
        [148, 102, 59],
        [219, 134, 31],
        [227, 141, 30],
        [165, 110, 61],
    ],
    // The hilltop's grass, lit and in shade (A4-6b, A4-6c).
    'hill-dusk': [
        [93, 94, 64],
        [57, 69, 57],
    ],
    // The boards by the counter and the rug (A4-7a, the credits' recruits).
    'guild-hall': [
        [57, 29, 22],
        [94, 53, 37],
        [103, 54, 31],
        [122, 75, 47],
        [78, 40, 26],
    ],
    // The middle shelf's top board, where the Partner's bell stands (A3-3b).
    hideout: [
        [83, 67, 52],
        [92, 72, 53],
        [98, 83, 68],
        [111, 91, 68],
    ],
};

/**
 * Paintings with no floor above the story box: the hideout is shelves floor
 * to ceiling, its boards only under the box. A cast stands there in front
 * of the shelves, its middle within `FRONT_BAND` rows above the box's top
 * edge (the feet a few rows lower, on the edge). Its FLOOR row is what
 * things on its shelves stand on.
 */
const FLOORLESS = new Set<StoryBackdrop>(['hideout']);
const FRONT_BAND = 16;

/** The surf, foam to deep (Kyogre's side of the Clash); the sea off Saltlight's beach (Lanturn); the river at Halfturn (Lapras); the pond (Whiscash). */
const WATER: Partial<Record<StoryBackdrop, readonly Rgb[]>> = {
    'sealed-coast-clash': [
        [188, 234, 250],
        [5, 39, 64],
        [23, 85, 94],
        [21, 49, 73],
    ],
    'saltlight-dusk': [[53, 47, 98]],
    halfturn: [[91, 143, 117]],
    'pond-morning': [
        [145, 167, 160],
        [187, 218, 217],
        [220, 233, 222],
        [122, 145, 130],
    ],
};

/** Species that are staged in the air or the sea rather than on the ground (Giratina hangs in its own world, where nothing stands). */
const FLIERS = new Set(['Lugia', 'Rayquaza', 'Giratina']);
const SWIMMERS = new Set(['Kyogre']);

type Footing = 'ground' | 'air' | 'water' | 'front';
interface Anchor {
    what: string;
    backdrop: StoryBackdrop;
    at: BackdropPoint;
    footing: Footing;
}

const footingOf = (species: string): Footing => (FLIERS.has(species) ? 'air' : SWIMMERS.has(species) ? 'water' : 'ground');

/** The Keeper scenes' cameos and props, each under the painting its block is showing when it plays. */
function keeperAnchors(): Anchor[] {
    const out: Anchor[] = [];
    const scenes = { ...ACT1_KEEPER_SCENES, ...ACT2_KEEPER_SCENES, ...ACT3_KEEPER_SCENES, ...ACT4_KEEPER_SCENES };
    const block = (scene: string, entries: readonly unknown[], start: StoryBackdrop | null) => {
        let painting = start;
        for (const entry of entries) {
            if (typeof entry !== 'object' || entry === null) continue;
            const e = entry as Record<string, unknown>;
            if ('black' in e) painting = e['black'] && typeof e['backdrop'] === 'string' ? (e['backdrop'] as StoryBackdrop) : null;
            if (painting && 'cameo' in e) {
                const cameo = e['cameo'] as { species: string; at: BackdropPoint; to?: BackdropPoint };
                const footing = footingOf(cameo.species);
                out.push({ what: `${scene} ${cameo.species} cameo (start)`, backdrop: painting, at: cameo.at, footing });
                if (cameo.to) out.push({ what: `${scene} ${cameo.species} cameo (end)`, backdrop: painting, at: cameo.to, footing });
            }
            if (painting && 'prop' in e) {
                // `layProp`: on a painting, at `at` or the painting's middle.
                const at = typeof e['at'] === 'object' ? (e['at'] as BackdropPoint) : { x: WIDTH / 2, y: HEIGHT / 2 };
                out.push({ what: `${scene} prop ${String(e['prop'])}`, backdrop: painting, at, footing: 'ground' });
            }
            if (Array.isArray(e['lines'])) block(scene, e['lines'], painting);
            if (Array.isArray(e['otherwise'])) block(scene, e['otherwise'], painting);
        }
    };
    const visit = (scene: string, value: unknown) => {
        if (Array.isArray(value)) block(scene, value, null);
        else if (typeof value === 'object' && value !== null) for (const child of Object.values(value)) visit(scene, child);
    };
    for (const [id, spec] of Object.entries(scenes)) visit(id, spec);
    return out;
}

const SQUARE_ANCHORS: Anchor[] = [
    { what: 'Clash: Kyogre in the surf', backdrop: 'sealed-coast-clash', at: CLASH_STAGING.kyogre.at, footing: 'water' },
    { what: 'Clash: Groudon on the rocks', backdrop: 'sealed-coast-clash', at: CLASH_STAGING.groudon.at, footing: 'ground' },
    { what: 'Clash: Rayquaza down the light', backdrop: 'sealed-coast-clash', at: CLASH_STAGING.rayquaza.land, footing: 'air' },
    { what: "Kirlia's board", backdrop: 'lastlight', at: LASTLIGHT_BOARD_AT, footing: 'ground' },
    { what: 'Saltlight epilogue: Ampharos on the path', backdrop: 'saltlight-dusk', at: SALTLIGHT_EPILOGUE_STAGING.ampharos.path, footing: 'ground' },
    { what: 'Saltlight epilogue: Ampharos at the lighthouse', backdrop: 'saltlight-dusk', at: SALTLIGHT_EPILOGUE_STAGING.ampharos.at, footing: 'ground' },
    ...MASKS_ON_THE_ROAD.map(mask => ({ what: `mask ${mask.prop}`, backdrop: 'lastlight' as const, at: mask.at, footing: 'ground' as const })),
    ...EVENSONG_LAMPS.map((at, i) => ({ what: `Evensong lamp ${i}`, backdrop: 'partner-town-dusk' as const, at, footing: 'ground' as const })),
    ...stashAnchors(),
    { what: 'Charizard goes: Tyranitar on the snow', backdrop: 'observatory', at: CHARIZARD_GOES_STAGING.tyranitar, footing: 'ground' },
    { what: 'Charizard goes: Alakazam by his telescope', backdrop: 'observatory', at: CHARIZARD_GOES_STAGING.alakazam, footing: 'ground' },
    { what: 'Charizard goes: Charizard across the fire', backdrop: 'observatory', at: CHARIZARD_GOES_STAGING.charizard, footing: 'ground' },
    { what: 'Charizard goes: Charizard rising', backdrop: 'observatory', at: CHARIZARD_GOES_STAGING.rise, footing: 'air' },
    { what: 'The map: Alakazam in the snow', backdrop: SUMMIT_BACKDROP, at: SUMMIT_STAGING.alakazam, footing: 'ground' },
    { what: 'The map: Tyranitar beside him', backdrop: SUMMIT_BACKDROP, at: SUMMIT_STAGING.tyranitar, footing: 'ground' },
];

/**
 * A painting scene's staging table (owner R5: each speaker on its painting):
 * every role's `at` and every bare point, with the footing `footings` gives it
 * (ground when unnamed). `skip` names points that are exits or entrances off
 * the frame, which are not checked.
 */
function stagingAnchors(
    scene: string,
    backdrop: StoryBackdrop,
    table: Readonly<Record<string, unknown>>,
    footings: Readonly<Record<string, Footing>> = {},
    skip: readonly string[] = [],
): Anchor[] {
    const out: Anchor[] = [];
    for (const [key, value] of Object.entries(table)) {
        if (skip.includes(key) || typeof value !== 'object' || value === null) continue;
        const at = 'at' in value ? (value as { at: BackdropPoint }).at : (value as BackdropPoint);
        out.push({ what: `${scene}: ${key}`, backdrop, at, footing: footings[key] ?? 'ground' });
    }
    return out;
}

/** Every painting scene that stands its speakers on its painting (owner R5). */
const PAINTING_CAST_ANCHORS: Anchor[] = [
    ...stagingAnchors('A2-1a Saltlight', 'saltlight-dusk', SALTLIGHT_STAGING, { lanturn: 'water', wingull: 'air' }),
    ...stagingAnchors('A3-1a Halfturn', 'halfturn', HALFTURN_STAGING, { lapras: 'water', hoothoot: 'air' }),
    ...stagingAnchors('A3-2a The Hour Before', 'door-of-dusk', HOUR_BEFORE_STAGING, {}, ['stairs']),
    ...stagingAnchors('A3-2a The Hour Before, the visit', 'partner-town-dusk', HOUR_BEFORE_VISIT_STAGING),
    ...stagingAnchors('A3-4a Nib', 'hideout', NIB_STAGING, { shadow: 'air', nameless: 'air', sableye: 'front', zangoose: 'front', hero: 'front', partner: 'front', sit: 'front' }),
    ...stagingAnchors('A3-4b Return to sender', 'pond-morning', RETURNS_STAGING, { whiscash: 'water', nib: 'air', toWhiscash: 'air' }),
    ...stagingAnchors('A3-7a The Observatory', 'observatory', OBSERVATORY_STAGING),
    ...stagingAnchors('A4-1a Harrowfield', 'harrowfield', HARROWFIELD_STAGING),
    ...stagingAnchors('A4-2a Lastlight', 'lastlight', LASTLIGHT_STAGING, { lampent: 'air' }),
    ...stagingAnchors('A4-6b Three seats', 'hill-dusk', THREE_SEATS_STAGING, { starly: 'air' }, ['from']),
    ...stagingAnchors('A4-6c The Return', 'hill-dusk', RETURN_HILL_STAGING),
    ...stagingAnchors('A4-7a Names', 'guild-hall', NAMES_STAGING, { nib: 'air' }),
];

/** A3-3b on the hideout: every block's marks (Nib and Magnemite float), and the bell on its shelf. */
function stashAnchors(): Anchor[] {
    const out: Anchor[] = [{ what: 'Stash: the bell on its shelf', backdrop: 'hideout', at: STASH_BELL.shelf, footing: 'ground' }];
    for (const [block, marks] of Object.entries(STASH_STAGING)) {
        const entries: [string, BackdropPoint][] = 'x' in marks ? [[block, marks as BackdropPoint]] : Object.entries(marks);
        for (const [who, at] of entries) {
            const floats = who === 'nib' || who === 'magnemite';
            out.push({ what: `Stash (${block}): ${who}`, backdrop: 'hideout', at, footing: floats ? 'air' : 'front' });
        }
    }
    return out;
}

const images = new Map<StoryBackdrop, RgbaImage>();
function painting(name: StoryBackdrop): RgbaImage {
    let image = images.get(name);
    if (!image) {
        image = decodePng(readFileSync(join(STAGING, STORY_BACKDROPS[name])), inflateSync);
        images.set(name, image);
    }
    return image;
}

function pixel(image: RgbaImage, at: BackdropPoint): Rgb {
    const i = (Math.round(at.y) * image.width + Math.round(at.x)) * 4;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
}

const inPalette = (rgb: Rgb, palette: readonly Rgb[] | undefined) =>
    (palette ?? []).some(color => color[0] === rgb[0] && color[1] === rgb[1] && color[2] === rgb[2]);

/**
 * A painting that waits on the CDN is drawn over its stand-in under the same
 * marks (`STORY_BACKDROP_STAND_INS`), so each of its points is checked on the
 * stand-in as well.
 */
function onStandIns(anchors: readonly Anchor[]): Anchor[] {
    return anchors.flatMap(anchor => {
        const standIn = STORY_BACKDROP_STAND_INS[anchor.backdrop];
        return standIn ? [{ ...anchor, what: `${anchor.what} (on ${standIn}, its stand-in)`, backdrop: standIn }] : [];
    });
}

describe('story backdrop anchors', () => {
    const own = [...SQUARE_ANCHORS, ...PAINTING_CAST_ANCHORS, ...keeperAnchors()];
    const anchors = [...own, ...onStandIns(own)];

    it('finds every staged point, the Keeper cameos included', () => {
        expect(anchors.map(anchor => anchor.what)).toEqual(
            expect.arrayContaining([
                'HO_OH_FIRST Lugia cameo (start)',
                'HO_OH_FIRST Lugia cameo (end)',
                'KYUREM_FIRST Alakazam cameo (start)',
                'KYUREM_FIRST Tyranitar cameo (start)',
                'mask maskCornerstone',
                'Evensong lamp 0',
                'GIRATINA_FIRST Giratina cameo (start)',
                'PECHARUNT_FIRST Azurill cameo (start)',
                'A3-2a The Hour Before: palkia',
                'A3-4a Nib: nameless',
                'A4-7a Names: ampharos',
                'The map: Alakazam in the snow (on observatory, its stand-in)',
                'KYUREM_FIRST Tyranitar cameo (start) (on observatory, its stand-in)',
            ]),
        );
    });

    it('draws on paintings at their native 320×180', () => {
        for (const name of new Set(anchors.map(anchor => anchor.backdrop))) {
            const image = painting(name);
            expect([image.width, image.height], name).toEqual([WIDTH, HEIGHT]);
        }
    });

    it.each(anchors.map(anchor => [anchor.what, anchor] as const))('%s rests in frame, above the story box', (_what, anchor) => {
        expect(anchor.at.x).toBeGreaterThanOrEqual(0);
        expect(anchor.at.x).toBeLessThan(WIDTH);
        expect(anchor.at.y).toBeGreaterThanOrEqual(0);
        expect(anchor.at.y).toBeLessThanOrEqual(STORY_BOX_TOP);
    });

    it('stands nobody on the floor of a floorless painting, and in front of no painting with a floor', () => {
        for (const anchor of anchors) {
            if (anchor.footing === 'front') expect(FLOORLESS.has(anchor.backdrop), anchor.what).toBe(true);
        }
    });

    it.each(anchors.filter(anchor => anchor.footing === 'front').map(anchor => [anchor.what, anchor] as const))(
        '%s stands in front of the shelves, feet on the story box’s top edge',
        (_what, anchor) => {
            expect(anchor.at.y).toBeGreaterThanOrEqual(STORY_BOX_TOP - FRONT_BAND);
            expect(anchor.at.y).toBeLessThanOrEqual(STORY_BOX_TOP);
        },
    );

    it.each(anchors.filter(anchor => anchor.footing === 'ground' || anchor.footing === 'water').map(anchor => [anchor.what, anchor] as const))(
        '%s stands on its painting’s floor (or a swimmer on its water)',
        (_what, anchor) => {
            const rgb = pixel(painting(anchor.backdrop), anchor.at);
            const palette = anchor.footing === 'water' ? WATER[anchor.backdrop] : FLOOR[anchor.backdrop];
            expect(palette, `${anchor.backdrop} has a ${anchor.footing} palette`).toBeDefined();
            expect(inPalette(rgb, palette), `${anchor.what} at (${anchor.at.x}, ${anchor.at.y}) is rgb(${rgb.join(', ')})`).toBe(true);
        },
    );
});

/**
 * The summit's two on its own painting (`summit-staging.ts`): each sprite's
 * frame, as these two species' idle frames reach round the mark (measured
 * off the CDN's `Idle-Anim.png` on 2026-11-29, every frame of the facing the
 * scene starts them in), holds no pixel of the painting's dark rock, and
 * the row under the frame's feet is the ledge's snow.
 */
describe('the summit (A3-7d, A3-7e)', () => {
    /** Painting px round the mark: Alakazam facing down, Tyranitar facing left (his tail to the right). */
    const FRAMES = [
        { who: 'Alakazam', at: SUMMIT_STAGING.alakazam, left: 16, right: 14, up: 22, feet: 4 },
        { who: 'Tyranitar', at: SUMMIT_STAGING.tyranitar, left: 9, right: 18, up: 22, feet: 6 },
    ];
    /** The outcrop's and the rocks' colors are all dark; the snow, the cloud sea and the sky are not. */
    const isRock = (rgb: Rgb) => rgb[0] + rgb[1] + rgb[2] < 330;

    it.each(FRAMES.map(frame => [frame.who, frame] as const))('%s is drawn clear of the rocks, feet on the snow', (_who, frame) => {
        const image = painting(SUMMIT_BACKDROP);
        const rock: string[] = [];
        for (let y = frame.at.y - frame.up; y <= frame.at.y + frame.feet; y++) {
            for (let x = frame.at.x - frame.left; x <= frame.at.x + frame.right; x++) {
                if (isRock(pixel(image, { x, y }))) rock.push(`${x},${y}`);
            }
        }
        expect(rock, `${frame.who}'s frame over rock`).toEqual([]);
        const feet = { x: frame.at.x, y: frame.at.y + frame.feet };
        expect(inPalette(pixel(image, feet), FLOOR[SUMMIT_BACKDROP]), `${frame.who}'s feet at (${feet.x}, ${feet.y})`).toBe(true);
    });

    it('stands Tyranitar at Alakazam\'s right shoulder, side by side and not over him', () => {
        const [alakazam, tyranitar] = FRAMES;
        expect(tyranitar.at.x - tyranitar.left).toBeGreaterThanOrEqual(alakazam.at.x + alakazam.right);
        expect(Math.abs(tyranitar.at.y + tyranitar.feet - (alakazam.at.y + alakazam.feet))).toBeLessThanOrEqual(2);
    });

    it('walks Tyranitar home off the right of the frame, not down behind the story box', () => {
        expect(SUMMIT_STAGING.walkOff.x).toBeGreaterThan(WIDTH);
        expect(SUMMIT_STAGING.walkOff.y).toBeLessThanOrEqual(STORY_BOX_TOP);
    });
});
