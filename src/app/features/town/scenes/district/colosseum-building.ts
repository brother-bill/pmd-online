import type { LightingFrame, LightingRegistration, WindowSeed } from '../../../../shared/lib/lighting/lighting.types';
import { type OpeningLight } from './guild-grounds-lighting';
import type Phaser from 'phaser';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_LIGHTING_DEPTHS, WALKER_FEET_DY, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';

/** `Phaser.BlendModes.ADD`, by value — this file is `import type` only. */
const BLEND_ADD = 1;

/**
 * Marowak's Colosseum, from OUTSIDE (doc 64 §7).
 *
 * The arena gate was Hitmonchan standing on the east road. The owner asked
 * for a building there (2026-10-26: "a COLOSSEUM BUILDING outside it in the
 * overworld, not just a lone Marowak standing there"), so the gate is now a
 * round sandstone arena on the east lawn: crenellated rim, the sand floor
 * showing over it, three red banners with Marowak's bone, two buttresses and
 * one arched gate with a threshold step. Hitmonchan stands on that step, and
 * `[E]` at him walks in, exactly as it did on the road.
 *
 * The painting is PixelLab art (`feature/district/colosseum-facade.png`,
 * 106×109, 31 flat colours, binary alpha), generated against north-v3's own
 * Voltorb dome and guild tree hut as the style reference, so its outline,
 * density and palette are the map's.
 *
 * ## Where it stands
 *
 * The east lawn, between the north-south road (x ≤ 688) and the east tree
 * line (x ≥ 832), read off `north-v3.png`. The station anchor is the gate
 * step; the image's door column sits on the anchor's x and its ground line
 * `baseDy` below the anchor, so the 106px building spans 717…823 with the
 * trees 9px to its east and the road's hedge 13px to its west. South of the
 * gate is 80px of open lawn before the painted stump and the tree pair.
 *
 * ## Gated with the arena
 *
 * The building is a Colosseum affordance, so it exists only while
 * `ColosseumGateService.open()` does — the same switch that shows
 * Hitmonchan. With the arena dark the lawn is exactly the painting, with no
 * wall and no collider.
 *
 * ## Solid, unlike the café and the club
 *
 * A stone arena a player walks through reads as broken, so its ground
 * footprint is solid (`solids`): one rect over the drum's base ellipse, its
 * bottom edge `gateDepth` short of the ground line so the walker's body
 * fits the gate mouth and the keeper's post (the swap puts the walker on
 * it). Every rect is handed to `station-reach.ts` as `extra` by
 * `colosseum-building.spec.ts`, which floods the map with it standing.
 * The walker's feet can never be above the ground line while its body
 * touches the front wall, so it always draws in front there; north of the
 * footprint it is behind the drum, and the building fades (the café's
 * `standsBehindFacade` rule) instead of hiding it.
 *
 * ## Depth
 *
 * One prop standing on `baseY` in the districts' y-sort (W8): a body south
 * of the ground line draws in front of the arena, one north of it behind.
 *
 * ## Day and night
 *
 * The painting joins the town grade like the café's (`registerArt`). From
 * dusk the gate's dark mouth lights from inside (`lightOpenings`, the dome's
 * and the café's window bake) and a warm pool spreads over the step and the
 * lawn in front, at the town's emissive strength.
 */

export const COLOSSEUM_BUILDING = {
    /**
     * The ground line the drum stands on, px below the anchor. The anchor is
     * Hitmonchan's post: his feet (`WALKER_FEET_DY` under it) land on the
     * painted threshold step in front of the gate, and his body box clears
     * the solid's front edge exactly, so the keeper swap stands the walker
     * there too.
     */
    baseDy: 8,
    /** Image px of the gate's centre column and of the front wall's ground line. */
    doorX: 53,
    groundY: 100,
    /**
     * The solid footprint, in image px: the drum's base ellipse (the rim's
     * ellipse is rows 4…49, so the base runs 46 rows up from the ground line)
     * as one rect, inset 2px inside the silhouette either side.
     */
    solidLeft: 2,
    solidRight: 104,
    solidTop: 56,
    /** How far short of the ground line the solid stops: the gate mouth the walker's body stands in. */
    gateDepth: 8,
    /**
     * The warm pool on the step and lawn in front of the gate at night: the
     * town's soft glow texture, added like the map's own door pools
     * (`GUILD_GROUNDS_LIGHTING.pools`), at the emissive strength.
     */
    poolDy: 8,
    poolWidth: 48,
    poolHeight: 18,
    /** Opacity while the walker stands behind the arena, and the step toward it. */
    occludedAlpha: 0.5,
    occludeStep: 0.08,
} as const;

/** The painting: Phaser texture key and CDN path. The scene preloads it while the arena is open. */
export const COLOSSEUM_BUILDING_TEXTURE = {
    key: 'colosseum-facade',
    path: 'feature/district/colosseum-facade.png',
    width: 106,
    height: 109,
} as const;

/**
 * The gate's dark mouth, in native image px (inspected on
 * colosseum-facade.png): dark from row 81 to 96 between x 44 and 62, the
 * threshold stones below it. Bounded to that rect so the brick never emits.
 */
export const COLOSSEUM_BUILDING_OPENINGS: readonly WindowSeed[] = [
    { x: 53, y: 89, opening: { x: 44, y: 81, width: 19, height: 16 }, maxPixels: 304 },
];

/** Every shape of the arena that matters outside the painting, in world px. */
export interface ColosseumBuildingLayout {
    /** The ground line the whole building sorts on. */
    baseY: number;
    /** The painting's world rect (top-left origin). */
    image: MapRect;
    /** What the walker collides with. */
    solids: MapRect[];
    /** The gate mouth: the gap at the front of the solid the keeper stands in. */
    gate: MapRect;
    pool: MapRect;
    /** The whole building plus its pool — what the cull and the fade test. */
    bounds: MapRect;
}

export function colosseumBuildingLayout(anchor: MapPoint, def = COLOSSEUM_BUILDING): ColosseumBuildingLayout {
    const baseY = anchor.y + def.baseDy;
    const left = anchor.x - def.doorX;
    const top = baseY - def.groundY;
    const image = { x: left, y: top, w: COLOSSEUM_BUILDING_TEXTURE.width, h: COLOSSEUM_BUILDING_TEXTURE.height };
    const solidBottom = baseY - def.gateDepth;
    const solids = [{
        x: left + def.solidLeft,
        y: top + def.solidTop,
        w: def.solidRight - def.solidLeft,
        h: solidBottom - (top + def.solidTop),
    }];
    const gate = { x: anchor.x - 10, y: solidBottom, w: 20, h: def.gateDepth };
    const pool = {
        x: anchor.x - def.poolWidth / 2,
        y: baseY + def.poolDy - def.poolHeight / 2,
        w: def.poolWidth,
        h: def.poolHeight,
    };
    const bottom = Math.max(image.y + image.h, pool.y + pool.h);
    return { baseY, image, solids, gate, pool, bounds: { x: image.x, y: image.y, w: image.w, h: bottom - image.y } };
}

/**
 * A map decoration (a flower bed) standing where the arena is painted:
 * inside the image's width and above its ground line. The y-sort draws it
 * behind the drum, where it would only show while the drum is faded, as a
 * flower growing through a wall — so the scene leaves it out while the
 * arena stands.
 */
export function underColosseum(point: MapPoint, layout: ColosseumBuildingLayout): boolean {
    const { image, baseY } = layout;
    return point.x >= image.x && point.x <= image.x + image.w && point.y >= image.y && point.y < baseY;
}

/**
 * Is a walker standing BEHIND the arena — feet above its ground line and
 * inside its width — so the y-sort (correctly) draws the drum over them?
 * The building then fades rather than hide them (the café's answer).
 */
export function standsBehindColosseum(
    body: MapPoint | null | undefined,
    layout: ColosseumBuildingLayout,
    feetDy: number,
): boolean {
    if (!body) return false;
    return (
        body.y + feetDy < layout.baseY &&
        body.y + feetDy > layout.image.y &&
        body.x > layout.image.x &&
        body.x < layout.image.x + layout.image.w
    );
}

/** What the arena needs of a scene, and nothing more. */
export interface ColosseumBuildingHost {
    add: Pick<Phaser.GameObjects.GameObjectFactory, 'image'>;
    cameras: { main?: { worldView: { x: number; y: number; width: number; height: number } } };
}

export interface ColosseumBuildingOptions {
    lighting?: () => LightingFrame;
    registerArt?: (sprite: Phaser.GameObjects.Image) => LightingRegistration | undefined;
    lightOpenings?: (sprite: Phaser.GameObjects.Image, seeds: readonly WindowSeed[]) => OpeningLight;
    reducedMotion: boolean;
    /** The town's soft glow texture (`acquireGlowTexture`), for the night pool; absent = no pool. */
    glowTexture?: string;
    /** The local walker, for the walk-behind fade. */
    walkerAt?: () => MapPoint | null | undefined;
}

/**
 * The arena on the lawn: the painting, its gate light and its night pool.
 * Built only once its texture has loaded — the scene adds the colliders in
 * the same breath, so there is never a wall without a building or a
 * building without a wall.
 */
export class ColosseumBuilding {
    readonly layout: ColosseumBuildingLayout;
    private readonly painting: Phaser.GameObjects.Image;
    private readonly pool?: Phaser.GameObjects.Image;
    private readonly artRegistration?: LightingRegistration;
    private readonly openingLight?: OpeningLight;
    private emission = -1;
    private alpha = 1;
    private dead = false;

    constructor(
        scene: ColosseumBuildingHost,
        anchor: MapPoint,
        private readonly opts: ColosseumBuildingOptions,
        private readonly def = COLOSSEUM_BUILDING,
    ) {
        this.layout = colosseumBuildingLayout(anchor, def);
        const depth = districtPropDepth(this.layout.baseY);
        if (opts.glowTexture) {
            const { pool } = this.layout;
            this.pool = scene.add
                .image(pool.x + pool.w / 2, pool.y + pool.h / 2, opts.glowTexture, '__BASE')
                .setDisplaySize(pool.w, pool.h)
                .setDepth(DISTRICT_LIGHTING_DEPTHS.groundLight)
                .setBlendMode(BLEND_ADD)
                .setAlpha(0);
        }
        this.painting = scene.add
            .image(this.layout.image.x, this.layout.image.y, COLOSSEUM_BUILDING_TEXTURE.key)
            .setOrigin(0, 0)
            .setDepth(depth + 0.0001);
        this.artRegistration = opts.registerArt?.(this.painting);
        this.openingLight = opts.lightOpenings?.(this.painting, COLOSSEUM_BUILDING_OPENINGS);
        this.update();
    }

    /** Once a frame: the walk-behind fade and the gate's light. */
    update(): void {
        if (this.dead) return;
        this.updateOcclusion();
        const emission = this.opts.lighting?.().emissiveStrength ?? 0;
        if (emission === this.emission) return;
        this.emission = emission;
        this.openingLight?.update(emission);
        this.pool?.setAlpha(emission * this.alpha);
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.openingLight?.destroy();
        this.artRegistration?.destroy();
        this.painting.destroy();
        this.pool?.destroy();
    }

    private updateOcclusion(): void {
        if (!this.opts.walkerAt) return;
        const target = standsBehindColosseum(this.opts.walkerAt(), this.layout, WALKER_FEET_DY)
            ? this.def.occludedAlpha
            : 1;
        const gap = target - this.alpha;
        if (gap === 0) return;
        // Snap the last step (the café's reason: an eased value that
        // overshoots its target flickers forever).
        this.alpha = this.opts.reducedMotion || Math.abs(gap) <= this.def.occludeStep
            ? target
            : this.alpha + Math.sign(gap) * this.def.occludeStep;
        this.painting.setAlpha(this.alpha);
        this.pool?.setAlpha(Math.max(0, this.emission) * this.alpha);
        this.openingLight?.update(this.emission);
    }
}
