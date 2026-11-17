import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { mixTint } from '../../../../shared/lib/lighting/lighting-clock';
import { acquireWindowTexture } from '../../../../shared/lib/lighting/lighting-textures';
import { composeLightingTint } from '../../../../shared/lib/lighting/town-lighting';
import type { LightingFrame, LightingProfile, WindowSeed } from '../../../../shared/lib/lighting/lighting.types';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';

/** Inspected north-v3.png, native 912×696: the guild's tree house (the four
 * openings), and Voltorb's stone dome by the appraisal counter, which shipped
 * dark until 2026-10-06 (its arched door and the two gaps in its stonework;
 * the door's flood is bounded above the threshold stone, where the outline
 * joins the ground's own dark line). Never stalls, paths, or the café and the
 * Stadium, which are drawn separately and light themselves. */
export const GUILD_GROUNDS_OPENINGS: readonly WindowSeed[] = [
    { x: 385, y: 75, opening: { x: 380, y: 67, width: 11, height: 17 }, maxPixels: 187 },
    { x: 428, y: 134, opening: { x: 421, y: 126, width: 13, height: 17 }, maxPixels: 221 },
    { x: 456, y: 130, opening: { x: 450, y: 121, width: 12, height: 19 }, maxPixels: 228 },
    { x: 415, y: 162, opening: { x: 403, y: 147, width: 24, height: 26 }, maxPixels: 624 },
    { x: 588, y: 465, opening: { x: 573, y: 454, width: 30, height: 24 }, maxPixels: 640 },
    { x: 557, y: 436, opening: { x: 549, y: 424, width: 20, height: 24 }, maxPixels: 120 },
    { x: 619, y: 439, opening: { x: 612, y: 426, width: 16, height: 22 }, maxPixels: 120 },
];

/** Footprints are each building's own silhouette, widest row to where it meets
 * the ground (see `SquareBuilding.footprint`): the shadow falls beside it. */
export const GUILD_GROUNDS_LIGHTING: LightingProfile = {
    pools: [
        // The tree house's door.
        { x: 416, y: 183, width: 48, height: 18, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        // Voltorb's dome, on the threshold stone in front of its door.
        { x: 589, y: 493, width: 40, height: 12, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        // Kecleon's stall: an open counter, lamp-lit on its carpet.
        { x: 248, y: 500, width: 40, height: 16, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
    ],
    buildingShadows: [
        { points: [{ x: 350, y: 150 }, { x: 479, y: 150 }, { x: 477, y: 160 }, { x: 472, y: 168 }, { x: 463, y: 175 },
            { x: 376, y: 175 }, { x: 363, y: 168 }, { x: 354, y: 160 }],
        height: 2, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 537, y: 450 }, { x: 639, y: 450 }, { x: 637, y: 462 }, { x: 631, y: 470 }, { x: 620, y: 478 },
            { x: 607, y: 484 }, { x: 607, y: 490 }, { x: 576, y: 490 }, { x: 576, y: 484 }, { x: 557, y: 478 },
            { x: 546, y: 470 }, { x: 539, y: 462 }],
        height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
    ],
};

/** Graphics cannot register as image surfaces. Use the renderer's same composed
 * fallback grade for their structural colours, leaving lettering and lamps alone. */
export function guildFacadeTint(frame?: LightingFrame): number {
    return frame ? composeLightingTint(frame.tint, mixTint(0xffffff, BALANCE.lighting.grade.actorTint, frame.duskMix)) : 0xffffff;
}

export interface OpeningLight {
    update(strength: number): void;
    destroy(): void;
}

/** A facade owns its local mask and business-state alpha. No extra bloom/pool:
 * its existing Graphics supplies the spill. Depth and occlusion follow its art.
 * Also used for the base painting, which DistrictScene has already registered. */
export class GuildOpeningLight implements OpeningLight {
    private readonly lease;
    private image?: Phaser.GameObjects.Image;
    private offset?: { x: number; y: number };
    private strength = 0;
    private dead = false;
    readonly ready: Promise<void>;

    constructor(private readonly scene: Phaser.Scene, private readonly source: Phaser.GameObjects.Image,
        seeds: readonly WindowSeed[], private readonly depth: number) {
        this.lease = acquireWindowTexture(scene.textures, source.texture, seeds);
        this.ready = this.lease.ready.then(resource => {
            if (!resource || this.dead) return;
            try {
                this.offset = resource;
                this.image = scene.add.image(0, 0, resource.texture.key, '__BASE').setOrigin(0).setDepth(depth);
                this.update(this.strength);
            } catch { this.image?.destroy(); this.image = undefined; this.lease.release(); }
        });
    }

    update(strength: number): void {
        this.strength = strength;
        if (this.dead || !this.image || !this.offset) return;
        const source = this.source;
        this.image.setPosition(source.x + (this.offset.x - source.width * source.originX) * source.scaleX,
            source.y + (this.offset.y - source.height * source.originY) * source.scaleY)
            .setScale(source.scaleX, source.scaleY).setAlpha(source.alpha * strength)
            .setVisible(source.visible).setDepth(this.depth);
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.image?.destroy();
        this.lease.release();
    }
}
