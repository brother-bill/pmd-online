import type { LightingFrame } from '../../../shared/lib/lighting/lighting.types';
import { BALANCE } from '../../../shared/config/balance.config';
import { lightingEase } from '../../../shared/lib/lighting/lighting-clock';
import { composeLightingTint } from '../../../shared/lib/lighting/town-lighting';
import { guildFacadeTint } from './guild-grounds-lighting';
import type Phaser from 'phaser';
import type { MapPoint } from './district-map';
import { DISTRICT_LIGHTING_DEPTHS, WALKER_FEET_DY, districtPropDepth } from './district-plumbing';
import {
    breathSwell,
    coneTriangle,
    hueRing,
    ringColour,
    ringStep,
    sweepAngleDeg,
    type SweepDef,
} from '../../../shared/lib/lights/rgb-rig';

/**
 * The Stadium, from OUTSIDE (doc 32 §7).
 *
 * The club's entrance on the Guild Grounds was a Bellossom standing on open
 * grass. Nothing about that said "club" — the owner asked for the fix twice,
 * first in the original brief ("have a simple light outside of the building
 * so it is known that its a dance club from outside") and again on
 * 2026-09-20 ("I want those rgb dancing lights outside the dance room too, by
 * the bellossom... so that players can see its a club from the outside").
 *
 * So she now keeps a door: a lit marquee arch standing behind her with the
 * club's name on the board, three lamps hanging inside the doorway sweeping
 * coloured beams across the threshold, and a pool of the same light spilling
 * out onto the grass around her feet. It is the interior's rig — cones, a hue
 * ring, a swell — at the scale an exterior can carry. A second disco outdoors
 * would drown the town.
 *
 * ## Nothing here is solid, deliberately
 *
 * An arch is a hole: walking through a doorway is what a doorway is for, and
 * the one thing at this entrance a player actually does is walk INTO it and
 * press E. Making it solid would mean editing `north.json`'s obstacle layer,
 * re-emitting the fixture, and — the part that would actually have bitten —
 * arguing with `district-station-reach.spec.ts`, which requires `stadium` to
 * be approachable from all EIGHT octants and its keeper to stand on ground
 * the walker can reach (she is `swappable`). A wall behind her removes three
 * of those octants. The colliders on this map stay exactly what they were, so
 * `src/testing/station-reach.ts` stays honest about what is solid outdoors.
 *
 * The one cost of a walk-through arch is that the y-sort then correctly draws
 * 62px of structure over a player standing in its mouth, and they vanish.
 * `standsBehindMarquee` is the answer to that, and it is a fade rather than a
 * wall for the reason above.
 *
 * ## Depth
 *
 * Everything joins the districts' one y-sort rule (`districtPropDepth`,
 * `DISTRICT_DEPTHS.actor`, W8): the whole rig is one prop standing on
 * `baseY`, so a player south of the arch draws in FRONT of it and a player
 * north of it — up against the tree line the marquee backs onto — draws
 * BEHIND it, exactly as they do with a keeper or a stump table. The lights
 * sit `LIGHT_DEPTH_LIFT` over the facade — far less than the actors' own
 * tie-break, so a body on the same row still wins.
 *
 * ## What it costs per frame
 *
 * Two `Graphics` and one `Text`, and only one of them is touched: the facade
 * (posts, board, lamp housings, bulbs) and the sign are drawn ONCE at build
 * time and never again. The light layer is a single `Graphics` — not nine
 * Shapes, because Phaser's Shapes are not batched and nine of them would be
 * eight needless draw calls a frame (the interior measured exactly that with
 * sixty). Per frame it does one `clear()` and nine fills — three cones, three
 * bulb halos, the board's rim and two pools — with no allocation.
 *
 * And usually not even that. The redraw is skipped entirely when the rig is
 * off camera (the Guild Grounds are 912x696 behind a ~533x300 viewport, so
 * the marquee is out of shot for most of a walk round the map) and when the
 * reduced-motion opt-out is on, where the rig is drawn once and parked. What
 * still runs on a skipped frame is one comparison — is the walker behind the
 * arch — and that is the whole of it.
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

/**
 * The marquee, in world pixels relative to the station anchor.
 *
 * Every number is a decision about the WEST LAWN, the pocket the club's door
 * moved into on 2026-09-20 (doc 32 §7): the tree cluster closes it on the west
 * at x≈69, the north-south path opens on the east at x≈150, and the town road
 * runs along the south at y≈561. The measurements are the painting's, read off
 * `north-v3.png` (identical to v2 there; v3 only repaints x 112-208,
 * y 624-696, the entrance).
 */
export const CLUB_MARQUEE = {
    /** The ground line the arch stands on, px below the anchor. */
    baseDy: 2,
    /**
     * Outer half-width, and the posts that carry the board.
     *
     * The board is the widest part of this thing, and at the west lawn's door
     * it reaches x=30 — which puts its west shoulder INSIDE the painted tree
     * cluster (x≤69) and its east edge 28px clear of the north-south path.
     * The overlap is the point rather than a tolerance: a marquee tucked into
     * the tree line reads as built, and one standing in open grass reads as
     * dropped there. The east edge is the one that has to stay clear, and
     * `district-props.spec.ts` is what holds it.
     */
    halfWidth: 40,
    postWidth: 12,
    /**
     * 44, so the doorway is taller than the 32px Pokémon standing in it and
     * the board clears the walk-up prompt.
     *
     * `promptPosition` puts the one `[E]` label at `anchor.y - 30` with its
     * BOTTOM edge there, so it occupies a band about 12px deep ending 30px
     * above the keeper — and that is exactly the moment a player is looking
     * at the sign. At 26 the board sat in that band and the prompt drew
     * straight through the club's name (seen, not reasoned about: it is the
     * first thing the verify screenshots showed). Raising the arch puts the
     * name above the prompt and leaves the prompt over the dark doorway,
     * where it is more legible than it was over grass.
     */
    postHeight: 44,
    /** The sign board over the doorway. Wider than the posts, like a lintel. */
    boardHalfWidth: 46,
    boardHeight: 18,
    /** The lit rim along the board's lower lip. */
    rimHeight: 3,
    /** Sign text size in world px (the districts' own crisp-text scale). */
    signSizeWorldPx: 8,

    /**
     * The three lamps, as x offsets from the anchor, and how far below the
     * board's lip they hang. Inside the top of the doorway rather than under
     * the lip: the prompt lands on the lip, and a lamp INSIDE the door reads
     * as light coming out of the club, which is what it is.
     */
    headOffsets: [-26, 0, 26] as readonly number[],
    headDy: 14,
    /** The housing each lamp hangs in, and the bulb inside it. */
    housingWidth: 10,
    housingHeight: 6,
    lensRadius: 3,
    /**
     * 32, and that is a flash-safety number as much as a visual one.
     *
     * At this length a cone's tip lands exactly on the light pool's top edge
     * (`district-props.spec.ts` asserts it), so a cone and the pool can never
     * be painted over the same pixel. That leaves TWO hue-cycling washes as
     * the deepest stack anywhere on the rig — two adjacent cones crossing, or
     * a cone over its own bulb halo — and two is what the alpha budget below
     * is set for. A longer beam that reached the pool would be three.
     */
    coneLength: 32,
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
    poolWidth: 96,
    poolHeight: 24,
    /** …and the brighter puddle right on the threshold. */
    thresholdWidth: 56,
    thresholdHeight: 14,
    /**
     * The threshold is drawn in the BULB's constant warm colour, not in a
     * ring colour. A constant layer cancels out of a frame-to-frame
     * difference entirely, so it can overlap the pool and the cones without
     * entering the flash budget at all — and warm light at the door under
     * coloured light further out is what a lit doorway looks like anyway.
     */
    thresholdAlpha: 0.16,
    /**
     * The doorway itself, lit from inside: the bulb's warm colour over the
     * near-black way in, from `doorwayGlowFrom` of the way down. It was the
     * one dark rectangle on the club's front, and "no light comes out of the
     * Dance Stadium" (owner playtest 2026-10-06) was it. Constant colour, so
     * it is outside the flash budget like the threshold.
     */
    doorwayGlowAlpha: 0.42,
    doorwayGlowFrom: 0.35,

    /**
     * The hue ring (see `rgb-rig.ts` for why this is a rotation).
     *
     * 64 steps like the interior's, but turned over 12 seconds rather than 8
     * and at a lower saturation. Both are exterior decisions that happen to
     * buy flash margin: 12s puts 1.78 ring steps inside 2.3.1's 1/3-second
     * window (worst case 2), and 0.78 saturation keeps the ring's reddest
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
     * Alphas. These are what turn the ring's own luminance swing into
     * something a spec can call safe — see `compositeWindowDelta` — so the
     * rig deliberately has ONE ceiling rather than an argument per surface,
     * and the ceiling is set for a STACK of two (see `coneLength`): additive
     * washes add, so two layers of 0.24 change composite luminance by twice
     * as much as one. 0.46 of the ring's worst 1/3-second swing is 8.3%
     * against the rule's 10%.
     */
    coneAlpha: 0.2,
    poolAlpha: 0.2,
    rimAlpha: 0.2,
    /** The halo around each bulb. The bulb itself is static art, not a wash. */
    lensAlpha: 0.2,
    /** Parked alphas: dimmer, never zero. A dark club is a shut club. */
    reducedConeAlpha: 0.15,
    reducedPoolAlpha: 0.15,
    reducedRimAlpha: 0.16,
    reducedLensAlpha: 0.16,
    /**
     * The deepest stack of hue-cycling washes the geometry allows, and the
     * number the budget above is divided by. Two adjacent cones can cross,
     * and a cone always covers its own bulb halo; nothing makes three.
     */
    maxStackedWashes: 2,

    /**
     * The breath. NOT a beat: the Guild Grounds play Wigglytuff's Guild, not
     * the chart, so there is no clock out here to be on. 2.6s is 0.385 swells
     * a second — under a seventh of the three-a-second the flash rule starts
     * caring at — and it moves alpha by `breathAmplitude`, not colour.
     */
    breathPeriodMs: 2600,
    breathAmplitude: 0.03,

    /**
     * Structure colours. The club's own purple, seen from the street.
     *
     * The posts are LIGHTER than the doorway on purpose: the first pass drew
     * both in the same near-black and the whole arch read as one flat slab on
     * the grass instead of as a frame around a way in.
     */
    postColour: 0x4c2f8c,
    postShadeColour: 0x241442,
    boardColour: 0x2d1a63,
    boardTopColour: 0x6a45bd,
    doorwayColour: 0x0d0722,
    housingColour: 0x1a0e38,
    /** The bulb: static, so it is a lamp whatever the ring is doing. */
    bulbColour: 0xffe9a8,
    signColour: '#ffd54f',

    /**
     * How far the front of the club fades while the player stands behind it,
     * and how fast it gets there (per frame, so ~7 frames either way).
     *
     * Not zero: the arch has to stay legible as a building while you are
     * inside its mouth, or walking in looks like the scenery deleted itself.
     */
    occludedAlpha: 0.5,
    occludeStep: 0.08,
} as const;

/** Every rectangle the marquee is made of, in world pixels. */
export interface MarqueeLayout {
    /** The ground line the whole rig sorts on. */
    baseY: number;
    leftPost: { x: number; y: number; w: number; h: number };
    rightPost: { x: number; y: number; w: number; h: number };
    board: { x: number; y: number; w: number; h: number };
    rim: { x: number; y: number; w: number; h: number };
    doorway: { x: number; y: number; w: number; h: number };
    /** Where the sign text is centred. */
    sign: MapPoint;
    /** Lamp housings, left to right, just inside the top of the doorway. */
    housings: { x: number; y: number; w: number; h: number }[];
    /** Cone apexes — the bulb inside each housing. */
    heads: MapPoint[];
    pool: { x: number; y: number; w: number; h: number };
    /** The brighter puddle on the doorway's own threshold. */
    threshold: { x: number; y: number; w: number; h: number };
    /** The whole rig's bounds, lights included — what the cull tests. */
    bounds: { x: number; y: number; w: number; h: number };
}

/**
 * How lit the club is: open as soon as the dusk grade starts, full by
 * `BALANCE.lighting.club.fullAtDusk` of it — earlier than any window, which
 * waits for the emission threshold. Lit with no clock (a spec, a host that
 * passes none), dark by day.
 */
export function clubLightStrength(frame?: Pick<LightingFrame, 'duskMix'>): number {
    return frame ? lightingEase(frame.duskMix / BALANCE.lighting.club.fullAtDusk) : 1;
}

/**
 * Lay the marquee out around a station anchor.
 *
 * Pure, so the footprint can be judged offline: this is what proves the
 * structure clears the town road, stays off the tree line, and does not cover
 * the keeper standing in its doorway.
 */
export function marqueeLayout(anchor: MapPoint, def = CLUB_MARQUEE): MarqueeLayout {
    const baseY = anchor.y + def.baseDy;
    const postTop = baseY - def.postHeight;
    const boardTop = postTop - def.boardHeight;
    const innerHalf = def.halfWidth - def.postWidth;

    const leftPost = {
        x: anchor.x - def.halfWidth,
        y: postTop,
        w: def.postWidth,
        h: def.postHeight,
    };
    const rightPost = {
        x: anchor.x + innerHalf,
        y: postTop,
        w: def.postWidth,
        h: def.postHeight,
    };
    const board = {
        x: anchor.x - def.boardHalfWidth,
        y: boardTop,
        w: def.boardHalfWidth * 2,
        h: def.boardHeight,
    };
    const rim = {
        x: board.x,
        y: board.y + board.h - def.rimHeight,
        w: board.w,
        h: def.rimHeight,
    };
    const doorway = {
        x: anchor.x - innerHalf,
        y: postTop,
        w: innerHalf * 2,
        h: def.postHeight,
    };
    const pool = {
        x: anchor.x - def.poolWidth / 2,
        y: baseY + def.poolDy - def.poolHeight / 2,
        w: def.poolWidth,
        h: def.poolHeight,
    };
    const headY = postTop + def.headDy;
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

    // The cones fall from the bulbs and can swing `coneSpreadDeg` past their
    // own aim, so the lit box is wider and deeper than the structure.
    const reach = def.coneLength;
    const left = Math.min(board.x, pool.x, anchor.x - def.halfWidth - reach / 2);
    const right = Math.max(board.x + board.w, pool.x + pool.w, anchor.x + def.halfWidth + reach / 2);
    const top = board.y;
    const bottom = Math.max(pool.y + pool.h, headY + reach);

    return {
        baseY,
        leftPost,
        rightPost,
        board,
        rim,
        doorway,
        sign: { x: anchor.x, y: board.y + board.h / 2 },
        housings,
        heads,
        pool,
        threshold,
        bounds: { x: left, y: top, w: right - left, h: bottom - top },
    };
}

/**
 * Is a body standing BEHIND the marquee — up the road, in the mouth of the
 * doorway — rather than in front of it?
 *
 * The y-sort's own answer, asked of the structure's footprint: feet above the
 * ground line the arch stands on, and inside the widest thing it draws.
 *
 * This exists because the arch is walk-through. A tall prop you cannot get
 * behind can occlude a player freely — that is what the map's trees do — but
 * one you CAN walk behind makes the player vanish, which is the club's own
 * bug in reverse ("im standing in front of a pokemon but my sprite appears
 * underneath it", owner 2026-09-20). Making the posts solid would have fixed
 * it too, and would have cost the station three of the eight approach octants
 * `district-station-reach.spec.ts` demands. Fading is free.
 */
export function standsBehindMarquee(
    body: MapPoint | null | undefined,
    layout: MarqueeLayout,
    feetDy: number,
): boolean {
    if (!body) return false;
    return (
        body.y + feetDy < layout.baseY &&
        body.x > layout.board.x &&
        body.x < layout.board.x + layout.board.w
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

/**
 * Mount the marquee into a district scene.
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
    private readonly lights: Phaser.GameObjects.Graphics;
    private readonly sign?: Phaser.GameObjects.Text;
    /** The soft warm halos on the threshold and behind the board (the town's glow texture). */
    private readonly glows: { image: Phaser.GameObjects.Image; alpha: number }[] = [];
    private readonly reducedMotion: boolean;
    /** Reduced motion draws the rig once and then owes the frame nothing. */
    private parked = false;
    /** Where the local walker is, asked once a frame. */
    private readonly walkerAt?: () => MapPoint | null | undefined;
    /** The facade's current opacity, eased toward `occludedAlpha` and back. */
    private facadeAlpha = 1;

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
        this.drawLights(0);
        this.updateLighting();
    }

    /**
     * The one per-frame call. Cheap by construction: parked rigs and
     * off-camera rigs do the walk-behind comparison and nothing else.
     */
    update(timeMs: number): void {
        if (this.dead) return;
        this.updateOcclusion();
        this.updateLighting();
        if (this.parked || !this.onCamera()) return;
        this.drawLights(timeMs);
    }

    /**
     * Fade the front of the club down while the player is behind it.
     *
     * Eased rather than switched, because an arch that pops between two
     * opacities as you cross its ground line reads as a rendering fault. The
     * reduced-motion opt-out takes the switch instead: the fade is feedback,
     * not decoration, so it still happens — it just stops being an animation.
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
        // oscillates forever, one alpha write a frame, and looks like a
        // flicker on the one prop whose whole job is not to flicker.
        this.facadeAlpha =
            this.reducedMotion || Math.abs(gap) <= this.def.occludeStep
                ? target
                : this.facadeAlpha + Math.sign(gap) * this.def.occludeStep;
        this.facade.setAlpha(this.facadeAlpha);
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
        // Preserve the warm static bulbs and business sign by day. Dusk scales
        // the existing rig, including its pools, without adding a second wash
        // or multiplying by the outdoor controller's decorative modulation:
        // the rig already breathes on its own clock.
        const strength = clubLightStrength(frame);
        this.lights.setAlpha(this.facadeAlpha * strength);
        // The halos are lamps like every other in town, so they take the same
        // breath (1 under reduced motion, a few percent otherwise).
        const breath = frame?.lightModulation ?? 1;
        for (const glow of this.glows) glow.image.setAlpha(Math.min(1, glow.alpha * strength * breath * this.facadeAlpha));
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.facade.destroy();
        this.lights.destroy();
        for (const glow of this.glows) glow.image.destroy();
        this.sign?.destroy();
    }

    /**
     * The structure: two posts, a dark way in, a board over the top, and
     * three lamps hanging just inside the door.
     *
     * Drawn back-to-front — doorway, posts, board, lamps — so each piece
     * frames the one before it. None of it ever moves.
     */
    private drawFacade(): void {
        const { leftPost, rightPost, board, doorway, housings, heads } = this.layout;
        const def = this.def;
        const g = this.facade;
        const colour = (value: number) => composeLightingTint(value, this.grade);

        // The way in first, so the posts and the board frame it.
        g.fillStyle(colour(def.doorwayColour), 1).fillRect(doorway.x, doorway.y, doorway.w, doorway.h);
        for (const post of [leftPost, rightPost]) {
            g.fillStyle(colour(def.postColour), 1).fillRect(post.x, post.y, post.w, post.h);
            // One shaded edge each, both facing the doorway: two flat bars
            // read as bars, two with an inner edge read as a frame.
            const shadeX = post === leftPost ? post.x + post.w - 3 : post.x;
            g.fillStyle(colour(def.postShadeColour), 1).fillRect(shadeX, post.y, 3, post.h);
        }
        g.fillStyle(colour(def.boardColour), 1).fillRect(board.x, board.y, board.w, board.h);
        // A lit top edge, so the board reads as a sign rather than a beam.
        g.fillStyle(colour(def.boardTopColour), 1).fillRect(board.x, board.y, board.w, 2);

        // The lamps. The BULB is static art rather than part of the light
        // layer: a rig that cycles its own lamp housings has nothing steady
        // in it, and a bulb that stays warm is what says "a light is on".
        for (const [index, housing] of housings.entries()) {
            g.fillStyle(colour(def.housingColour), 1).fillRect(housing.x, housing.y, housing.w, housing.h);
            g.fillStyle(def.bulbColour, 1).fillCircle(
                heads[index]!.x,
                heads[index]!.y,
                def.lensRadius,
            );
        }
    }

    /**
     * The rig: three cones, a halo on each bulb, the rim along the board's
     * lip, and the two pools of light the door spills — all into ONE
     * `Graphics`, in one pass, with no allocation.
     */
    private drawLights(timeMs: number): void {
        const def = this.def;
        const reduced = this.reducedMotion;
        const step = ringStep(timeMs, def.cyclePeriodMs, def.ringSize, reduced);
        const swell = breathSwell(timeMs, def.breathPeriodMs, reduced) * def.breathAmplitude;

        const g = this.lights;
        g.clear();

        const coneAlpha = (reduced ? def.reducedConeAlpha : def.coneAlpha) + swell;
        const lensAlpha = (reduced ? def.reducedLensAlpha : def.lensAlpha) + swell;
        for (const [index, head] of this.layout.heads.entries()) {
            const sweep = def.sweeps[index % def.sweeps.length]!;
            const angle = sweepAngleDeg(sweep, timeMs, reduced);
            const cone = coneTriangle(head.x, head.y, angle, def.coneLength, def.coneSpreadDeg);
            const colour = ringColour(
                this.ring,
                def.coneOffsets[index % def.coneOffsets.length]!,
                step,
            );
            g.fillStyle(colour, coneAlpha);
            g.fillTriangle(cone.x1, cone.y1, cone.x2, cone.y2, cone.x3, cone.y3);
            // …and the colour the bulb is throwing, on the bulb itself.
            g.fillStyle(colour, lensAlpha).fillCircle(head.x, head.y, def.lensRadius * 2);
        }

        const { rim, pool, threshold, doorway } = this.layout;
        // The way in, lit from inside. The bulb's constant warm colour, so it
        // adds to the cones it lies under without entering the flash budget.
        const glowTop = doorway.y + doorway.h * def.doorwayGlowFrom;
        g.fillStyle(def.bulbColour, def.doorwayGlowAlpha)
            .fillRect(doorway.x, glowTop, doorway.w, doorway.y + doorway.h - glowTop);
        g.fillStyle(
            ringColour(this.ring, def.rimOffset, step),
            (reduced ? def.reducedRimAlpha : def.rimAlpha) + swell,
        ).fillRect(rim.x, rim.y, rim.w, rim.h);
        const poolAlpha = (reduced ? def.reducedPoolAlpha : def.poolAlpha) + swell;
        const poolColour = ringColour(this.ring, def.poolOffset, step);
        g.fillStyle(poolColour, poolAlpha).fillEllipse(
            pool.x + pool.w / 2,
            pool.y + pool.h / 2,
            pool.w,
            pool.h,
        );
        // …and the warm centre on the threshold itself. Constant colour, so
        // the spill has a hot core without adding to the flash budget.
        g.fillStyle(def.bulbColour, def.thresholdAlpha).fillEllipse(
            threshold.x + threshold.w / 2,
            threshold.y + threshold.h / 2,
            threshold.w,
            threshold.h,
        );

        if (reduced) this.parked = true;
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
