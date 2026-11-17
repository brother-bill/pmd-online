import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { lightingEase } from '../../../../shared/lib/lighting/lighting-clock';
import { composeLightingTint } from '../../../../shared/lib/lighting/town-lighting';
import { guildFacadeTint } from './guild-grounds-lighting';
import type Phaser from 'phaser';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_LIGHTING_DEPTHS, WALKER_FEET_DY, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import {
    breathSwell,
    coneTriangle,
    hueRing,
    ringColour,
    ringStep,
    sweepAngleDeg,
    type SweepDef,
} from '../../../../shared/lib/lights/rgb-rig';

/**
 * The Stadium, from OUTSIDE (doc 32 §7).
 *
 * The club's entrance on the Guild Grounds was a Bellossom standing on open
 * grass. The owner asked twice for it to read as a club from outside ("a
 * simple light outside of the building", then "those rgb dancing lights
 * outside the dance room too"), and the first answer was a lit arch: two
 * posts, a board and three lamps. On 2026-10-21 the owner's verdict on that
 * arch was "it just looks odd, just a bunch of rectangles, and its not
 * aligned that well with the map", and that it "doesn't have lights during
 * the evening or day".
 *
 * So it is now a building: a vaulted dance hall with a disco ball on the
 * roof, brick walls, a corner pilaster each side, two arched windows, a
 * pink canopy over an open double door, and a marquee board ringed with
 * chaser bulbs. It is drawn in code because the CDN has no painting for it,
 * but drawn the way the map is painted: whole-pixel rectangles, a dark
 * outline, flat colour bands for shading and no gradients.
 *
 * ## Where it stands
 *
 * In the middle of the west lawn, the pocket between the tree cluster (west,
 * x≈66), the north-south path (east, x≈148) and the town road (south,
 * y≈561), read off `north-v3.png`. The arch's station sat at x=76, which put
 * its board's west shoulder inside the tree crowns; the station moved to
 * x=106 so the building's 80px roof fills the lawn edge to edge (68…144)
 * and touches neither the trees nor the path.
 *
 * ## Lights, day and night
 *
 * - **Always on:** the marquee's chaser bulbs, the sign and the bulbs in the
 *   doorway lamps. A club's marquee is lit at noon, and that is what says
 *   "open" by day. The chase steps every `chaseStepMs` (well under the
 *   three-a-second flash rule, on a few 2px bulbs) and is parked under the
 *   reduced-motion opt-out.
 * - **From dusk** (`clubLightStrength`, earlier than any window in town): the
 *   windows glow, the neon tube under the eaves lights, the disco ball
 *   catches light, and the RGB rig comes on — three cones sweeping out of the
 *   doorway, a hue ring on the board's lip and the coloured pool on the
 *   grass, with the town glow texture's halos on the threshold and the sign.
 *
 * ## Nothing here is solid, deliberately
 *
 * Making it solid would mean editing `north.json`'s obstacle layer and
 * arguing with `district-station-reach.spec.ts`, which requires `stadium` to
 * be approachable from all eight octants. The colliders on this map stay
 * what they were; a body that walks in behind the hall is faded through
 * (`standsBehindMarquee`) rather than swallowed.
 *
 * ## Depth
 *
 * Everything joins the districts' one y-sort rule (`districtPropDepth`,
 * `DISTRICT_DEPTHS.actor`, W8): the whole building is one prop standing on
 * `baseY`, so a player south of it draws in FRONT and one north of it draws
 * BEHIND. The lights sit `LIGHT_DEPTH_LIFT` over the facade — far less than
 * the actors' own tie-break, so a body on the same row still wins.
 *
 * ## What it costs per frame
 *
 * Three `Graphics` and one `Text`. The facade is drawn once (and again only
 * when the day's grade changes); the bulbs only when the chase steps; the
 * light layer once a frame, and not at all when off camera or parked under
 * reduced motion.
 */

/** `Phaser.BlendModes.ADD`, by value — this file is `import type` only. */
const BLEND_ADD = 1;

/**
 * How far over the facade the light layer sits.
 *
 * Smaller than `ACTOR_TIE_BREAK` (0.002) on purpose: it settles light against
 * the structure it is thrown on, and must never settle light against a body.
 */
const LIGHT_DEPTH_LIFT = 0.0005;

/** One rectangle, world px. */
export interface Box { x: number; y: number; w: number; h: number }

/** The hall, in world pixels relative to the station anchor. */
export const CLUB_MARQUEE = {
    /** The ground line the hall stands on, px below the anchor. */
    baseDy: 2,
    /** Half the wall's width. The roof overhangs it by `roofOverhang`. */
    halfWidth: 38,
    wallHeight: 40,
    /** The bottom course of the wall, in stone. */
    foundationHeight: 4,
    /** The corner pilasters. */
    pilasterWidth: 3,
    /** Brick courses: a mortar line every `brickCourse` px, joints every `brickLength`. */
    brickCourse: 5,
    brickLength: 8,
    /** The vaulted roof over the wall, and how far its eaves overhang. */
    roofHeight: 26,
    roofOverhang: 2,
    /** The vault's rounded top: how far each of its top rows is inset. */
    roofInsets: [10, 6, 4, 2, 1] as readonly number[],
    /** A rib down the vault every this many px, from the centre out. */
    roofRibStep: 8,
    /** The disco ball on the roof: centre below the roof's top, and radius. */
    ballDy: 10,
    ballRadius: 4,

    /** The marquee board over the door, straddling the eaves. */
    boardHalfWidth: 29,
    boardHeight: 16,
    /** How far the board's top rises above the wall's top. */
    boardRise: 4,
    /** The lit rim along the board's lower lip (a hue-ring wash at night). */
    rimHeight: 2,
    /** Chaser bulbs round the board, every `bulbStep` px, each `bulbSize` square. */
    bulbStep: 4,
    bulbSize: 2,
    /** One chase step, ms. Two a second, on 2px bulbs: nowhere near a flash. */
    chaseStepMs: 500,
    /** Sign text size in world px (the districts' own crisp-text scale). */
    signSizeWorldPx: 7,

    /** The open double door, with a canopy over it. */
    doorHalfWidth: 17,
    doorHeight: 22,
    /** The door leaves, folded back against the jambs. */
    leafWidth: 3,
    canopyHalfWidth: 20,
    canopyHeight: 4,
    /** The stone step in front of the door. */
    stepHalfWidth: 19,
    stepHeight: 3,

    /** The two arched windows, centred this far either side of the door. */
    windowDx: 28,
    windowWidth: 10,
    windowHeight: 14,
    /** Below the wall's top. */
    windowDy: 14,

    /**
     * The three lamps, as x offsets from the anchor, hung under the canopy
     * just inside the top of the doorway: light coming out of the club.
     */
    headOffsets: [-9, 0, 9] as readonly number[],
    /** Below the door's top. */
    headDy: 2,
    housingWidth: 6,
    housingHeight: 3,
    lensRadius: 2,
    /**
     * 20, and that is a flash-safety number as much as a visual one.
     *
     * At this length a cone's tip stays above the light pool's top edge
     * (`district-props.spec.ts` asserts it), so a cone and the pool can never
     * be painted over the same pixel. That leaves TWO hue-cycling washes as
     * the deepest stack anywhere on the rig — two adjacent cones crossing, or
     * a cone over its own bulb halo — and two is what the alpha budget below
     * is set for.
     */
    coneLength: 20,
    /** HALF-angle of a cone. */
    coneSpreadDeg: 9,
    /**
     * The three sweeps. Ranges are small and periods are coprime-ish, so the
     * rig never lands back in formation and never looks like it is scanning.
     */
    sweeps: [
        { fromDeg: -26, toDeg: 18, periodMs: 5200 },
        { fromDeg: 22, toDeg: -20, periodMs: 6700 },
        { fromDeg: -14, toDeg: 28, periodMs: 4300 },
    ] as readonly SweepDef[],

    /** The light that spills onto the grass in front of the door. */
    poolDy: 14,
    poolWidth: 72,
    poolHeight: 24,
    /** …and the brighter puddle right on the threshold. */
    thresholdWidth: 44,
    thresholdHeight: 12,
    /**
     * The threshold is drawn in the BULB's constant warm colour, not in a
     * ring colour. A constant layer cancels out of a frame-to-frame
     * difference entirely, so it can overlap the pool and the cones without
     * entering the flash budget at all.
     */
    thresholdAlpha: 0.16,
    /**
     * The doorway itself, lit from inside: the bulb's warm colour over the
     * near-black way in, from `doorwayGlowFrom` of the way down. Constant
     * colour, so it is outside the flash budget like the threshold. By day a
     * fainter `doorwayDayAlpha` of it shows: the club is open at noon too.
     */
    doorwayGlowAlpha: 0.42,
    doorwayGlowFrom: 0.35,
    doorwayDayAlpha: 0.18,
    /** The lit windows and the neon tube: constant colours, outside the flash budget. */
    windowGlowAlpha: 0.7,
    windowHaloAlpha: 0.14,
    neonAlpha: 0.85,
    neonHaloAlpha: 0.16,
    ballGlowAlpha: 0.28,

    /**
     * The hue ring (see `rgb-rig.ts` for why this is a rotation).
     *
     * 64 steps turned over 12 seconds at 0.78 saturation: 1.78 ring steps
     * inside 2.3.1's 1/3-second window (worst case 2), and the ring's reddest
     * colour at a red fraction of 0.69, under the 0.8 the rule's second
     * clause bounds. `district-props.spec.ts` computes both.
     */
    ringSize: 64,
    ringSaturation: 0.78,
    ringValue: 0.92,
    cyclePeriodMs: 12_000,
    /** Each surface's fixed place on the ring, so the rig is multicoloured. */
    coneOffsets: [0, 0.34, 0.67] as readonly number[],
    poolOffset: 0.5,
    rimOffset: 0.16,

    /**
     * Alphas of the hue-cycling washes, with ONE ceiling set for a stack of
     * two (see `coneLength`): additive washes add, so two layers of 0.23
     * change composite luminance by twice as much as one.
     */
    coneAlpha: 0.2,
    poolAlpha: 0.2,
    rimAlpha: 0.2,
    /** The halo around each lamp. The bulb itself is static art, not a wash. */
    lensAlpha: 0.2,
    /** Parked alphas: dimmer, never zero. A dark club is a shut club. */
    reducedConeAlpha: 0.15,
    reducedPoolAlpha: 0.15,
    reducedRimAlpha: 0.16,
    reducedLensAlpha: 0.16,
    /** The deepest stack of hue-cycling washes the geometry allows. */
    maxStackedWashes: 2,

    /**
     * The breath. NOT a beat: the Guild Grounds play Wigglytuff's Guild, not
     * the chart, so there is no clock out here to be on. 2.6s is 0.385 swells
     * a second, and it moves alpha by `breathAmplitude`, not colour.
     */
    breathPeriodMs: 2600,
    breathAmplitude: 0.03,

    /** Structure colours: the club's own purple, seen from the street. */
    outlineColour: 0x1a1030,
    wallColour: 0x6b3fa0,
    wallShadeColour: 0x58328a,
    wallLightColour: 0x8a5cc4,
    foundationColour: 0x4b3d63,
    foundationLightColour: 0x6d5e86,
    roofColour: 0x353078,
    roofRibColour: 0x4a4399,
    roofLightColour: 0x5f58b8,
    roofEaveColour: 0x1f1a4a,
    ballColour: 0xdfe6f2,
    ballFacetColour: 0x8f9ab5,
    boardColour: 0x2d1a63,
    frameColour: 0xd9a93a,
    doorwayColour: 0x0d0722,
    leafColour: 0x3a2266,
    canopyColour: 0xc23a8a,
    canopyLightColour: 0xe86ab0,
    canopyShadeColour: 0x7a2058,
    stepColour: 0x8d82a6,
    windowFrameColour: 0xb48be6,
    glassColour: 0x22305a,
    glassShineColour: 0x5f7bb8,
    neonTubeColour: 0x9a3f7d,
    housingColour: 0x1a0e38,
    /** The lamps and bulbs: static and never graded, so they are lamps whatever the hour. */
    bulbColour: 0xffe9a8,
    bulbDimColour: 0xc9963a,
    /** What the windows and the neon throw after dark (constant colours). */
    windowLitColours: [0xff8ad8, 0x8ad8ff] as readonly number[],
    neonColour: 0xff5fb0,
    signColour: '#ffd54f',

    /**
     * How far the front of the club fades while the player stands behind it,
     * and how fast it gets there (per frame, so ~7 frames either way).
     */
    occludedAlpha: 0.5,
    occludeStep: 0.08,
} as const;

/** Every part the hall is made of, in world pixels. */
export interface MarqueeLayout {
    /** The ground line the whole building sorts on. */
    baseY: number;
    wall: Box;
    /** The roof's bounding box; its top rows are inset (`roofInsets`). */
    roof: Box;
    /** The disco ball's centre. */
    ball: MapPoint;
    board: Box;
    rim: Box;
    /** Chaser bulbs round the board, clockwise from the top-left. */
    bulbs: MapPoint[];
    canopy: Box;
    doorway: Box;
    step: Box;
    /** The two windows' glass, left then right. */
    windows: Box[];
    /** Where the sign text is centred. */
    sign: MapPoint;
    /** Lamp housings, left to right, just inside the top of the doorway. */
    housings: Box[];
    /** Cone apexes — the bulb inside each housing. */
    heads: MapPoint[];
    pool: Box;
    /** The brighter puddle on the doorway's own threshold. */
    threshold: Box;
    /** The whole rig's bounds, lights included — what the cull tests. */
    bounds: Box;
}

/**
 * How lit the club is: open as soon as the dusk grade starts, full by
 * `BALANCE.lighting.club.fullAtDusk` of it — earlier than any window, which
 * waits for the emission threshold. Lit with no clock (a spec, a host that
 * passes none); by day only the always-on marquee bulbs and doorway show.
 */
export function clubLightStrength(frame?: Pick<LightingFrame, 'duskMix'>): number {
    return frame ? lightingEase(frame.duskMix / BALANCE.lighting.club.fullAtDusk) : 1;
}

/** The widest a cone can swing off vertical, degrees, edge of the beam included. */
function widestConeDeg(def: typeof CLUB_MARQUEE): number {
    let widest = 0;
    for (const sweep of def.sweeps) widest = Math.max(widest, Math.abs(sweep.fromDeg), Math.abs(sweep.toDeg));
    return Math.min(90, widest + def.coneSpreadDeg);
}

/**
 * Lay the hall out around a station anchor.
 *
 * Pure, so the footprint can be judged offline: this is what proves the
 * building fills the lawn without touching the trees, the path or the road,
 * and that the keeper stands in its doorway.
 */
export function marqueeLayout(anchor: MapPoint, def = CLUB_MARQUEE): MarqueeLayout {
    const baseY = anchor.y + def.baseDy;
    const wallTop = baseY - def.wallHeight;
    const wall = { x: anchor.x - def.halfWidth, y: wallTop, w: def.halfWidth * 2, h: def.wallHeight };
    const roofHalf = def.halfWidth + def.roofOverhang;
    const roof = { x: anchor.x - roofHalf, y: wallTop - def.roofHeight, w: roofHalf * 2, h: def.roofHeight };
    const ball = { x: anchor.x, y: roof.y + def.ballDy };

    const board = {
        x: anchor.x - def.boardHalfWidth,
        y: wallTop - def.boardRise,
        w: def.boardHalfWidth * 2,
        h: def.boardHeight,
    };
    const rim = { x: board.x, y: board.y + board.h - def.rimHeight, w: board.w, h: def.rimHeight };
    // The bulbs ring the board just inside its gold frame: a row along the
    // top, one down each side, a row along the bottom (clockwise).
    const bulbs: MapPoint[] = [];
    const inset = 2;
    const left = board.x + inset;
    const right = board.x + board.w - inset - def.bulbSize;
    const top = board.y + 1;
    const bottom = board.y + board.h - def.rimHeight - def.bulbSize - 1;
    for (let x = left; x <= right; x += def.bulbStep) bulbs.push({ x, y: top });
    bulbs.push({ x: right, y: Math.round((top + bottom) / 2) });
    for (let x = right; x >= left; x -= def.bulbStep) bulbs.push({ x, y: bottom });
    bulbs.push({ x: left, y: Math.round((top + bottom) / 2) });

    const doorway = {
        x: anchor.x - def.doorHalfWidth,
        y: baseY - def.doorHeight,
        w: def.doorHalfWidth * 2,
        h: def.doorHeight,
    };
    const canopy = {
        x: anchor.x - def.canopyHalfWidth,
        y: doorway.y - def.canopyHeight,
        w: def.canopyHalfWidth * 2,
        h: def.canopyHeight,
    };
    const step = { x: anchor.x - def.stepHalfWidth, y: baseY, w: def.stepHalfWidth * 2, h: def.stepHeight };
    const windows = [-1, 1].map(side => ({
        x: anchor.x + side * def.windowDx - def.windowWidth / 2,
        y: wallTop + def.windowDy,
        w: def.windowWidth,
        h: def.windowHeight,
    }));

    const pool = {
        x: anchor.x - def.poolWidth / 2,
        y: baseY + def.poolDy - def.poolHeight / 2,
        w: def.poolWidth,
        h: def.poolHeight,
    };
    const headY = doorway.y + def.headDy;
    const heads = def.headOffsets.map(dx => ({ x: anchor.x + dx, y: headY }));
    const housings = heads.map(head => ({
        x: head.x - def.housingWidth / 2,
        y: head.y - def.housingHeight,
        w: def.housingWidth,
        h: def.housingHeight,
    }));
    const threshold = {
        x: anchor.x - def.thresholdWidth / 2,
        y: baseY - def.thresholdHeight / 2,
        w: def.thresholdWidth,
        h: def.thresholdHeight,
    };

    // The cones swing past their own aim, so the lit box can be wider than
    // the doorway; measure how far, rather than guess.
    const reachX = Math.sin((widestConeDeg(def) * Math.PI) / 180) * def.coneLength;
    const minX = Math.min(roof.x, pool.x, ...heads.map(h => h.x - reachX));
    const maxX = Math.max(roof.x + roof.w, pool.x + pool.w, ...heads.map(h => h.x + reachX));
    const minY = roof.y;
    const maxY = Math.max(pool.y + pool.h, step.y + step.h, headY + def.coneLength);

    return {
        baseY,
        wall,
        roof,
        ball,
        board,
        rim,
        bulbs,
        canopy,
        doorway,
        step,
        windows,
        sign: { x: anchor.x, y: board.y + 1 + (board.h - def.rimHeight - 1) / 2 },
        housings,
        heads,
        pool,
        threshold,
        bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    };
}

/**
 * Is a body standing BEHIND the hall — on the lawn north of its ground line,
 * inside its silhouette — rather than in front of it?
 *
 * The y-sort's own answer, asked of the building's footprint: feet above the
 * ground line it stands on, below its roof line, and inside the roof's width.
 * A walker who gets in there is drawn under 66px of building, so the front
 * fades rather than swallowing them (the hall is deliberately not solid).
 */
export function standsBehindMarquee(
    body: MapPoint | null | undefined,
    layout: MarqueeLayout,
    feetDy: number,
): boolean {
    if (!body) return false;
    const feet = body.y + feetDy;
    return (
        feet < layout.baseY &&
        feet > layout.roof.y &&
        body.x > layout.roof.x &&
        body.x < layout.roof.x + layout.roof.w
    );
}

/** Local to the facade ground-line origin. These lamps and pools belong to
 * the rig, never to the north painting's static profile. */
export const CLUB_MARQUEE_LIGHTING = marqueeLayout({ x: 0, y: -CLUB_MARQUEE.baseDy });

/** What `ClubMarquee` needs of a scene, and nothing more. */
export interface MarqueeHost {
    add: Pick<Phaser.GameObjects.GameObjectFactory, 'graphics'> & Partial<Pick<Phaser.GameObjects.GameObjectFactory, 'image'>>;
    cameras: { main?: { worldView: { x: number; y: number; width: number; height: number } } };
}

/** Which chase step the marquee's bulbs are on (0..2); always 0 under reduced motion. */
export function chaseStep(timeMs: number, reducedMotion: boolean, def = CLUB_MARQUEE): number {
    if (reducedMotion) return 0;
    return Math.floor(Math.max(0, timeMs) / def.chaseStepMs) % 3;
}

/**
 * Mount the hall into a district scene.
 *
 * `addSign` is passed in rather than reached for so this file stays free of
 * the scene's crisp-text rule (`addDistrictText` is `DistrictScene`'s, and it
 * needs the map's camera zoom): the caller hands over an already-placed text
 * object, or nothing at all when the sign cannot be drawn.
 */
export class ClubMarquee {
    readonly lightingProfile = CLUB_MARQUEE_LIGHTING;
    private readonly lighting?: () => LightingFrame;
    private grade = 0xffffff;
    private dead = false;
    private readonly layout: MarqueeLayout;
    private readonly ring: number[];
    private readonly facade: Phaser.GameObjects.Graphics;
    /** The marquee's chaser bulbs: lit day and night, redrawn only when the chase steps. */
    private readonly bulbs: Phaser.GameObjects.Graphics;
    private readonly lights: Phaser.GameObjects.Graphics;
    private readonly sign?: Phaser.GameObjects.Text;
    /** The soft warm halos on the threshold and behind the board (the town's glow texture). */
    private readonly glows: { image: Phaser.GameObjects.Image; alpha: number }[] = [];
    private readonly reducedMotion: boolean;
    /** Reduced motion draws the rig once and then owes the frame nothing. */
    private parked = false;
    private chase = -1;
    /** Where the local walker is, asked once a frame. */
    private readonly walkerAt?: () => MapPoint | null | undefined;
    /** The facade's current opacity, eased toward `occludedAlpha` and back. */
    private facadeAlpha = 1;
    /** The rig's strength last frame, so the day's faint doorway is redrawn as dusk comes. */
    private strength = -1;

    constructor(
        private readonly scene: MarqueeHost,
        anchor: MapPoint,
        opts: {
            reducedMotion: boolean;
            lighting?: () => LightingFrame;
            /** Draws the club's name on the board; may decline. */
            addSign?: (at: MapPoint, sizeWorldPx: number) => Phaser.GameObjects.Text | undefined;
            /** The local walker, for the walk-behind fade. */
            walkerAt?: () => MapPoint | null | undefined;
            /** A loaded radial glow texture (the town lighting's), for the soft halos. */
            glowTexture?: string;
        },
        private readonly def = CLUB_MARQUEE,
    ) {
        this.layout = marqueeLayout(anchor, def);
        this.lighting = opts.lighting;
        this.grade = guildFacadeTint(opts.lighting?.());
        this.reducedMotion = opts.reducedMotion;
        this.walkerAt = opts.walkerAt;
        this.ring = hueRing(def.ringSize, def.ringSaturation, def.ringValue);

        const depth = districtPropDepth(this.layout.baseY);
        this.facade = scene.add.graphics().setDepth(depth);
        this.drawFacade();
        this.bulbs = scene.add.graphics().setDepth(depth + LIGHT_DEPTH_LIFT / 4);
        this.drawBulbs(0);

        this.sign = opts.addSign?.(this.layout.sign, def.signSizeWorldPx);
        this.sign?.setDepth(depth + LIGHT_DEPTH_LIFT / 2);

        this.lights = scene.add
            .graphics()
            .setDepth(depth + LIGHT_DEPTH_LIFT)
            .setBlendMode(BLEND_ADD);
        if (opts.glowTexture && scene.add.image) {
            const { doorGlow, signGlow } = BALANCE.lighting.club;
            const { board } = this.layout;
            // On the ground in front of the door, under every body standing there…
            this.glows.push({ alpha: doorGlow.alpha, image: scene.add.image(anchor.x, this.layout.baseY + doorGlow.dy, opts.glowTexture, '__BASE')
                .setDisplaySize(doorGlow.width, doorGlow.height).setDepth(DISTRICT_LIGHTING_DEPTHS.groundLight)
                .setBlendMode(BLEND_ADD).setAlpha(0) });
            // …and behind the board, so the sign stands in its own light.
            this.glows.push({ alpha: signGlow.alpha, image: scene.add.image(anchor.x, board.y + board.h / 2, opts.glowTexture, '__BASE')
                .setDisplaySize(signGlow.width, signGlow.height).setDepth(depth - LIGHT_DEPTH_LIFT)
                .setBlendMode(BLEND_ADD).setAlpha(0) });
        }
        this.updateLighting();
        this.drawLights(0);
    }

    /**
     * The one per-frame call. Cheap by construction: parked rigs and
     * off-camera rigs do the walk-behind comparison and nothing else.
     */
    update(timeMs: number): void {
        if (this.dead) return;
        this.updateOcclusion();
        this.updateLighting();
        if (!this.onCamera()) return;
        this.drawBulbs(timeMs);
        if (this.parked) return;
        this.drawLights(timeMs);
    }

    /**
     * Fade the front of the club down while the player is behind it.
     *
     * Eased rather than switched, because a building that pops between two
     * opacities as you cross its ground line reads as a rendering fault. The
     * reduced-motion opt-out takes the switch instead.
     */
    private updateOcclusion(): void {
        if (!this.walkerAt) return;
        const target = standsBehindMarquee(this.walkerAt(), this.layout, WALKER_FEET_DY)
            ? this.def.occludedAlpha
            : 1;
        const gap = target - this.facadeAlpha;
        if (gap === 0) return;
        // The last step SNAPS to the target rather than stepping past it and
        // stepping back: an eased value that overshoots its own destination
        // oscillates forever, one alpha write a frame.
        this.facadeAlpha =
            this.reducedMotion || Math.abs(gap) <= this.def.occludeStep
                ? target
                : this.facadeAlpha + Math.sign(gap) * this.def.occludeStep;
        this.facade.setAlpha(this.facadeAlpha);
        this.bulbs.setAlpha(this.facadeAlpha);
        this.sign?.setAlpha(this.facadeAlpha);
    }

    private updateLighting(): void {
        const frame = this.lighting?.();
        const grade = guildFacadeTint(frame);
        if (grade !== this.grade) {
            this.grade = grade;
            this.facade.clear();
            this.drawFacade();
        }
        // The light layer carries its own day floor (the faint doorway), so
        // it is never multiplied to nothing; the rig inside it scales with
        // dusk where it is drawn. The breath is the rig's own clock, never
        // the outdoor controller's decorative modulation.
        const strength = clubLightStrength(frame);
        if (strength !== this.strength) {
            this.strength = strength;
            // A parked rig is redrawn once for the new hour, then parks again.
            this.parked = false;
        }
        this.lights.setAlpha(this.facadeAlpha);
        // The halos are lamps like every other in town, so they take the same
        // breath (1 under reduced motion, a few percent otherwise).
        const breath = frame?.lightModulation ?? 1;
        for (const glow of this.glows) glow.image.setAlpha(Math.min(1, glow.alpha * strength * breath * this.facadeAlpha));
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.facade.destroy();
        this.bulbs.destroy();
        this.lights.destroy();
        for (const glow of this.glows) glow.image.destroy();
        this.sign?.destroy();
    }

    /**
     * The building, back to front: roof, wall, windows, door, canopy, board
     * and the lamps in the doorway. Whole-pixel rectangles and flat colour
     * bands only, with a dark outline, like the painting it stands on.
     */
    private drawFacade(): void {
        const { wall, roof, ball, board, canopy, doorway, step, windows, housings, heads } = this.layout;
        const def = this.def;
        const g = this.facade;
        const tint = (value: number) => composeLightingTint(value, this.grade);
        const rect = (colour: number, x: number, y: number, w: number, h: number) =>
            g.fillStyle(tint(colour), 1).fillRect(x, y, w, h);

        // ── the roof: a vault, rounded at the top, ribbed, lit along its crown.
        rect(def.outlineColour, roof.x - 1, roof.y + def.roofInsets.length, roof.w + 2, roof.h - def.roofInsets.length + 1);
        for (let row = 0; row < roof.h; row++) {
            const inset = def.roofInsets[row] ?? 0;
            const y = roof.y + row;
            if (row < def.roofInsets.length) rect(def.outlineColour, roof.x + inset - 1, y - 1, roof.w - inset * 2 + 2, 2);
            const band = row < 3 ? def.roofLightColour : row >= roof.h - 3 ? def.roofEaveColour : def.roofColour;
            rect(band, roof.x + inset, y, roof.w - inset * 2, 1);
        }
        const centre = roof.x + roof.w / 2;
        for (let dx = def.roofRibStep; dx < roof.w / 2 - 2; dx += def.roofRibStep) {
            for (const x of [centre - dx, centre + dx - 1]) {
                const row0 = def.roofInsets.findIndex(inset => roof.x + inset <= x && x < roof.x + roof.w - inset);
                const from = roof.y + Math.max(3, row0 < 0 ? def.roofInsets.length : row0);
                rect(def.roofRibColour, x, from, 1, roof.y + roof.h - 3 - from);
            }
        }
        // The disco ball on the crown: a silver disc with a checker of facets.
        g.fillStyle(def.outlineColour, 1).fillCircle(ball.x, ball.y, def.ballRadius + 1);
        g.fillStyle(def.ballColour, 1).fillCircle(ball.x, ball.y, def.ballRadius);
        for (let dy = -def.ballRadius + 1; dy < def.ballRadius; dy += 2) {
            for (let dx = -def.ballRadius + 1 + ((dy + def.ballRadius) % 4 === 1 ? 1 : 0); dx < def.ballRadius; dx += 2) {
                if (dx * dx + dy * dy < def.ballRadius * def.ballRadius - 2) {
                    g.fillStyle(def.ballFacetColour, 1).fillRect(ball.x + dx, ball.y + dy, 1, 1);
                }
            }
        }

        // ── the wall: brick courses over a stone foundation, a pilaster each corner.
        rect(def.outlineColour, wall.x - 1, wall.y, wall.w + 2, wall.h + 1);
        rect(def.wallColour, wall.x, wall.y, wall.w, wall.h);
        const brickBottom = wall.y + wall.h - def.foundationHeight;
        for (let y = wall.y + def.brickCourse, course = 0; y < brickBottom; y += def.brickCourse, course++) {
            rect(def.wallShadeColour, wall.x, y, wall.w, 1);
            const offset = course % 2 === 0 ? 0 : def.brickLength / 2;
            for (let x = wall.x + offset + def.brickLength; x < wall.x + wall.w; x += def.brickLength) {
                rect(def.wallShadeColour, x, y - def.brickCourse + 1, 1, def.brickCourse - 1);
            }
        }
        // The eave's shadow on the wall's top course.
        rect(def.wallShadeColour, wall.x, wall.y, wall.w, 2);
        rect(def.foundationColour, wall.x, brickBottom, wall.w, def.foundationHeight);
        rect(def.foundationLightColour, wall.x, brickBottom, wall.w, 1);
        for (const x of [wall.x, wall.x + wall.w - def.pilasterWidth]) {
            rect(def.wallLightColour, x, wall.y + 2, def.pilasterWidth, brickBottom - wall.y - 2);
            rect(def.wallColour, x + (x === wall.x ? def.pilasterWidth - 1 : 0), wall.y + 2, 1, brickBottom - wall.y - 2);
        }
        // The neon tube under the eaves, unlit (the light layer lights it after dark).
        rect(def.neonTubeColour, wall.x + def.pilasterWidth, wall.y + 2, wall.w - def.pilasterWidth * 2, 1);

        // ── the windows: arched, framed, a cross mullion and a sill.
        for (const pane of windows) {
            rect(def.outlineColour, pane.x - 2, pane.y + 1, pane.w + 4, pane.h + 1);
            rect(def.outlineColour, pane.x - 1, pane.y - 1, pane.w + 2, 2);
            rect(def.windowFrameColour, pane.x - 1, pane.y + 1, pane.w + 2, pane.h);
            rect(def.windowFrameColour, pane.x, pane.y, pane.w, 1);
            rect(def.glassColour, pane.x + 1, pane.y + 2, pane.w - 2, pane.h - 3);
            rect(def.glassColour, pane.x + 2, pane.y + 1, pane.w - 4, 1);
            rect(def.glassShineColour, pane.x + 2, pane.y + 3, 2, 1);
            rect(def.glassShineColour, pane.x + 2, pane.y + 4, 1, 2);
            rect(def.windowFrameColour, pane.x + pane.w / 2, pane.y + 1, 1, pane.h - 1);
            rect(def.windowFrameColour, pane.x + 1, pane.y + Math.floor(pane.h / 2), pane.w - 2, 1);
            rect(def.foundationLightColour, pane.x - 2, pane.y + pane.h, pane.w + 4, 1);
        }

        // ── the door: a dark way in, gold jambs, the two leaves folded back.
        rect(def.frameColour, doorway.x - 1, doorway.y, doorway.w + 2, doorway.h);
        rect(def.doorwayColour, doorway.x, doorway.y + 1, doorway.w, doorway.h - 1);
        rect(def.leafColour, doorway.x, doorway.y + 1, def.leafWidth, doorway.h - 1);
        rect(def.leafColour, doorway.x + doorway.w - def.leafWidth, doorway.y + 1, def.leafWidth, doorway.h - 1);
        rect(def.stepColour, step.x, step.y, step.w, step.h);
        rect(def.foundationLightColour, step.x, step.y, step.w, 1);
        rect(def.outlineColour, step.x, step.y + step.h, step.w, 1);

        // ── the canopy over the door: pink, striped, with a shadow line under it.
        rect(def.outlineColour, canopy.x - 1, canopy.y - 1, canopy.w + 2, canopy.h + 2);
        rect(def.canopyColour, canopy.x, canopy.y, canopy.w, canopy.h);
        rect(def.canopyLightColour, canopy.x, canopy.y, canopy.w, 1);
        for (let x = canopy.x + 2; x < canopy.x + canopy.w; x += 4) rect(def.canopyLightColour, x, canopy.y + 1, 2, canopy.h - 2);
        rect(def.canopyShadeColour, canopy.x, canopy.y + canopy.h - 1, canopy.w, 1);

        // ── the marquee board, straddling the eaves: gold frame, dark face.
        rect(def.outlineColour, board.x - 1, board.y - 1, board.w + 2, board.h + 2);
        rect(def.frameColour, board.x, board.y, board.w, board.h);
        rect(def.boardColour, board.x + 1, board.y + 1, board.w - 2, board.h - 2);

        // The lamps. The BULB is static art rather than part of the light
        // layer, so it stays warm whatever the ring is doing.
        for (const [index, housing] of housings.entries()) {
            g.fillStyle(tint(def.housingColour), 1).fillRect(housing.x, housing.y, housing.w, housing.h);
            g.fillStyle(def.bulbColour, 1).fillCircle(heads[index]!.x, heads[index]!.y, def.lensRadius);
        }
    }

    /**
     * The marquee's chaser bulbs: every third one bright, the rest warm, the
     * bright ones stepping round the board. Lit by day and night; redrawn
     * only when the step changes.
     */
    private drawBulbs(timeMs: number): void {
        const step = chaseStep(timeMs, this.reducedMotion, this.def);
        if (step === this.chase) return;
        this.chase = step;
        const g = this.bulbs;
        const def = this.def;
        g.clear();
        for (const [index, bulb] of this.layout.bulbs.entries()) {
            const bright = this.reducedMotion || (index + step) % 3 === 0;
            g.fillStyle(bright ? def.bulbColour : def.bulbDimColour, 1).fillRect(bulb.x, bulb.y, def.bulbSize, def.bulbSize);
        }
    }

    /**
     * The light layer, in ONE `Graphics` and one pass with no allocation: by
     * day the faintly lit doorway; from dusk, scaled by the club's strength,
     * the windows, the neon tube, the ball's shine, three cones, a halo on
     * each lamp, the rim along the board's lip and the pools on the grass.
     */
    private drawLights(timeMs: number): void {
        const def = this.def;
        const reduced = this.reducedMotion;
        const strength = Math.max(0, this.strength);
        const g = this.lights;
        g.clear();

        // The way in, lit from inside — faintly by day, fully after dark. The
        // bulb's constant warm colour, so it adds to the cones it lies under
        // without entering the flash budget.
        const { doorway } = this.layout;
        const glowTop = doorway.y + doorway.h * def.doorwayGlowFrom;
        const doorAlpha = def.doorwayDayAlpha + (def.doorwayGlowAlpha - def.doorwayDayAlpha) * strength;
        g.fillStyle(def.bulbColour, doorAlpha)
            .fillRect(doorway.x, glowTop, doorway.w, doorway.y + doorway.h - glowTop);

        if (strength > 0) {
            // The windows and the neon: constant colours, so outside the flash budget.
            for (const [index, pane] of this.layout.windows.entries()) {
                const colour = def.windowLitColours[index % def.windowLitColours.length]!;
                g.fillStyle(colour, def.windowGlowAlpha * strength).fillRect(pane.x + 1, pane.y + 1, pane.w - 2, pane.h - 2);
                g.fillStyle(colour, def.windowHaloAlpha * strength).fillRect(pane.x - 3, pane.y - 2, pane.w + 6, pane.h + 5);
            }
            // The tube runs either side of the board, never across its face.
            const { wall, ball, board } = this.layout;
            const runs = [
                [wall.x + def.pilasterWidth, board.x - 1],
                [board.x + board.w + 1, wall.x + wall.w - def.pilasterWidth],
            ] as const;
            for (const [from, to] of runs) {
                g.fillStyle(def.neonColour, def.neonAlpha * strength).fillRect(from, wall.y + 2, to - from, 1);
                g.fillStyle(def.neonColour, def.neonHaloAlpha * strength).fillRect(from, wall.y + 1, to - from, 3);
            }
            g.fillStyle(0xffffff, def.ballGlowAlpha * strength).fillCircle(ball.x, ball.y, def.ballRadius + 2);

            const step = ringStep(timeMs, def.cyclePeriodMs, def.ringSize, reduced);
            const swell = breathSwell(timeMs, def.breathPeriodMs, reduced) * def.breathAmplitude;
            const coneAlpha = ((reduced ? def.reducedConeAlpha : def.coneAlpha) + swell) * strength;
            const lensAlpha = ((reduced ? def.reducedLensAlpha : def.lensAlpha) + swell) * strength;
            for (const [index, head] of this.layout.heads.entries()) {
                const sweep = def.sweeps[index % def.sweeps.length]!;
                const angle = sweepAngleDeg(sweep, timeMs, reduced);
                const cone = coneTriangle(head.x, head.y, angle, def.coneLength, def.coneSpreadDeg);
                const colour = ringColour(this.ring, def.coneOffsets[index % def.coneOffsets.length]!, step);
                g.fillStyle(colour, coneAlpha);
                g.fillTriangle(cone.x1, cone.y1, cone.x2, cone.y2, cone.x3, cone.y3);
                // …and the colour the lamp is throwing, on the lamp itself.
                g.fillStyle(colour, lensAlpha).fillCircle(head.x, head.y, def.lensRadius * 2);
            }

            const { rim, pool, threshold } = this.layout;
            g.fillStyle(
                ringColour(this.ring, def.rimOffset, step),
                ((reduced ? def.reducedRimAlpha : def.rimAlpha) + swell) * strength,
            ).fillRect(rim.x, rim.y, rim.w, rim.h);
            const poolAlpha = ((reduced ? def.reducedPoolAlpha : def.poolAlpha) + swell) * strength;
            g.fillStyle(ringColour(this.ring, def.poolOffset, step), poolAlpha).fillEllipse(
                pool.x + pool.w / 2,
                pool.y + pool.h / 2,
                pool.w,
                pool.h,
            );
            // …and the warm centre on the threshold itself. Constant colour.
            g.fillStyle(def.bulbColour, def.thresholdAlpha * strength).fillEllipse(
                threshold.x + threshold.w / 2,
                threshold.y + threshold.h / 2,
                threshold.w,
                threshold.h,
            );
        }

        // Reduced motion: nothing moves, so the layer is drawn once per hour
        // change and then parked. By day nothing moves either.
        if (reduced || strength === 0) this.parked = true;
    }

    /** Is any of the rig in shot? Phaser culls the DRAW; this skips our JS. */
    private onCamera(): boolean {
        const view = this.scene.cameras.main?.worldView;
        if (!view || view.width === 0) return true;
        const box = this.layout.bounds;
        return (
            box.x < view.x + view.width &&
            box.x + box.w > view.x &&
            box.y < view.y + view.height &&
            box.y + box.h > view.y
        );
    }
}
