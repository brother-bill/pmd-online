import type { StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { OffViewMark } from '../../../../shared/lib/cutscene-stage/off-view';
import type { StageFrame, StageRect } from '../../../../shared/lib/cutscene-stage/stage-frame';
import { GAME_HEIGHT, MAX_GAME_ASPECT } from '../../../../core/components/phaser-game/game-aspect';
import type { WaterMaskSpec } from '../../../../core/scenes/district-kit/district-water-mask';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';

/**
 * The beach the hero wakes on (doc 15 A1-1), as data.
 *
 * One screen, no walker, no colliders: the cold open is staged, never
 * played in. The stage is 640×360 world px, which is exactly the 1920×1080
 * canvas at the zoom every outdoor map uses (3), so the camera never moves
 * and nothing is cropped on any screen. The game is 1080 tall everywhere but
 * as wide as the window allows (16:9 up to 22:9, `gameWidthForViewport`), so
 * on a wider screen the camera shows black past both ends of the art, up to
 * 120 world px a side. That is why the ways on and off the stage are
 * `OffViewMark`s, read when they are used, and never fixed points: one at
 * x 680 stood in that black, in plain sight (owner report 2026-11-06). A
 * mark is past the ART's edge on a screen like that, not the camera's (an
 * entry from the camera's edge walked the whole black margin, owner R1),
 * and the stage curtains the black over the cast (`beachFrame`), so the cast
 * walks on and off from behind the painting's edge on every screen.
 *
 * Everything that acts stands in the upper two thirds: the story box
 * covers the bottom quarter of the canvas (world y ≳ 270) for most of the
 * scene, so the sea, the surf line and the cast are all above it.
 *
 * **The art is the Explorers beach** (`eos-d01p11a-png-878` in the zone
 * registry: sea across the top, sand in the middle, red rocks and palms
 * around it), drawn at its native pixels. The painting is 792×384, so the
 * stage is a 640×360 window cut out of it at 1:1 (`BeachBackdrop.crop`),
 * never a scaled copy. The window sits 20 px east of centre: that keeps the
 * west edge on open sand for every row the cast runs out along, where a
 * centred cut would end those rows on the foot of the western cliffs. The
 * day painting is used, not the evening one (`d01p11b`): the dusk is the
 * town-lighting grade at `BALANCE.beachIntro.duskHour`, exactly as the
 * square gets it at that hour, and the evening art under that grade would
 * be dusk twice. Every point below was read off the painting, and
 * `beach-stage.spec.ts` holds each one, and each walk between them, to the
 * sand of the committed PNG.
 */
export interface BeachStage {
    width: number;
    height: number;
    zoom: number;
    backdrop: BeachBackdrop;
    /** The lit surface of the sea, for `mountPaintedWater`, in the PAINTING's pixels. */
    water: { mask: WaterMaskSpec; surface: readonly [number, number, number] };
    /** Where the hero lies on the sand. */
    hero: StagePoint;
    /** Off the view's east edge, on the open sand: where the Partner walks in from. */
    partnerEntry: OffViewMark;
    /** Beside the hero, a step toward the sea. */
    partnerStop: StagePoint;
    /**
     * Off the view's west edge, up the beach: the way into town. Smeargle
     * runs in from here with the plea, and the team runs out the same way.
     */
    exit: OffViewMark;
    /** On the town side of the hero, where Smeargle stops to ask. */
    parentStop: StagePoint;
}

/** The painting behind the stage. */
export interface BeachBackdrop {
    /** CDN key of the painting, as the zone registry gives it. */
    url: string;
    /** The painting's native size. */
    width: number;
    height: number;
    /**
     * The painting pixel at the stage's top-left corner: the stage shows the
     * painting's `width`×`height` window from here, one pixel to one pixel.
     */
    crop: { x: number; y: number };
}

/**
 * Where `mark` is on the camera right now, out of sight for every one of
 * `actors` (their drawn widths; none given, the floor's): `offViewPoint`
 * over the scene's live `worldView` and the art (`CutsceneStage.offView`),
 * so past the art's edge on a screen wider than the art. Read at the moment
 * of use, so a window resized mid-scene is read as it is then.
 */
export type BeachOffView = (mark: OffViewMark, actors?: readonly (StageActor | null | undefined)[]) => StagePoint;

/** What the camera shows past the art: its background, black. */
export const BEACH_MATTE = 0x000000;

/** The painted part of the stage, world px: the whole 640×360 window. */
export function beachArt(stage: Pick<BeachStage, 'width' | 'height'>): StageRect {
    return { x: 0, y: 0, width: stage.width, height: stage.height };
}

/**
 * The cast's frame (`CutsceneStage`'s `frame`): held to the art, and the
 * black past it curtained over them, so nobody is ever seen on it.
 */
export function beachFrame(stage: Pick<BeachStage, 'width' | 'height'>): StageFrame {
    return { art: beachArt(stage), curtain: BEACH_MATTE };
}

/**
 * The black the scene opens and closes on, world px: the art plus 16 px, and
 * sideways out to the edges of the WIDEST view the game can have (22:9), so
 * anything standing in the black past the art is under it too.
 */
export function beachCoverRect(stage: Pick<BeachStage, 'width' | 'height' | 'zoom'>): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const widestView = (GAME_HEIGHT * MAX_GAME_ASPECT) / stage.zoom;
    const reach = Math.ceil(Math.max(0, widestView - stage.width) / 2) + 16;
    return { x: -reach, y: -16, width: stage.width + reach * 2, height: stage.height + 32 };
}

/** Texture key of the beach painting, loaded whole. */
export const BEACH_BACKDROP_KEY = 'beach-intro:backdrop';

/** The painting's frame the stage draws: its `crop` window (`addPaintingFrame`). */
export const BEACH_STAGE_FRAME = 'beach-intro:stage';

/** The zone registry's row for the Explorers beach (day). */
export const BEACH_ZONE_SLUG = 'eos-d01p11a-png-878';

/**
 * The beach painting's CDN key, asked of the zone registry rather than
 * spelled here (`zone-manifest.ts`). A registry without the row leaves it
 * empty, and the scene's failed-load fallback (a plain dark fill) covers it.
 */
export const BEACH_PAINTING_URL = ZONE_REGISTRY.find(row => row.slug === BEACH_ZONE_SLUG)?.image ?? '';

/**
 * Where the stage window starts in the painting (`BeachBackdrop.crop`), and
 * the painting row where the shallows begin: the pale band into the foam
 * starts at y 121 in every column of the sea.
 */
const CROP = { x: 96, y: 12 } as const;
const SHALLOWS_Y = 121;

export const BEACH_STAGE: BeachStage = {
    width: 640,
    height: 360,
    zoom: 3,
    backdrop: { url: BEACH_PAINTING_URL, width: 792, height: 384, crop: CROP },
    water: {
        // The painting's sea is two flat blues: a deep band along the top
        // (rgb 31,151,207, s 0.74) and the lit sea under it (31,199,255,
        // s 1.0), with its wave crests and shadow lines in the same hue at
        // full saturation. The saturation floor keeps the lit sea and drops
        // the deep band, so the shimmer never fades one blue into the other
        // in 16 px squares. The region stops above the shallows, which stay
        // painted, and keeps to the stage's window, so no strip is baked for
        // sea nobody sees.
        mask: {
            hue: [190, 210],
            minSaturation: 0.9,
            minLightness: 0.5,
            maxLightness: 0.9,
            erode: 1,
            minRegionPx: 256,
            region: { x: CROP.x, y: CROP.y, w: 640, h: SHALLOWS_Y - CROP.y },
        },
        surface: [31, 199, 255],
    },
    // Stage px; the painting pixel under each is (x + CROP.x, y + CROP.y).
    // The open sand runs from the surf (stage y ≈ 134) to the palms (≈ 229),
    // and the rows the cast runs out along (hero.y and a tile either side)
    // are sand all the way to the west edge.
    hero: { x: 300, y: 204 },
    partnerEntry: { side: 'east', y: 188 },
    partnerStop: { x: 332, y: 196 },
    exit: { side: 'west', y: 212 },
    parentStop: { x: 262, y: 212 },
};
