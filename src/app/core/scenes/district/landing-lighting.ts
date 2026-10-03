import type Phaser from 'phaser';
import type { LightingProfile, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import type { AssetService } from '../../services/asset.service';
import type { DistrictAnimLayer, MapRect } from './district-map';
import { mountAnimLayer } from './district-anim-layer';
import type { MountedAnimLayer } from './district-anim-layer';
import { districtArtVisit, registerDistrictArt } from './district-lighting';
import { addPaintingFrame, DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from './district-plumbing';
import { BALANCE } from '../../../shared/config/balance.config';

/** Inspected south.png (504×576) and all ten beach-waves.png frames.
 * This is an open palm grove: no painted windows, doors or lamps. The black
 * rectangle at the pier is missing decking, NEVER a luminous opening. */
export const LANDING_OPENINGS: readonly WindowSeed[] = [];

/** Sea_Cradle rings supply the two water pools; the four palm trunks supply
 * authored footprints. No flood-fill of foliage, shoreline or the pier gap. */
export const LANDING_LIGHTING: LightingProfile = {
    pools: [
        { x: 176, y: 500, width: 48, height: 20, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 344, y: 520, width: 48, height: 20, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
    ],
    buildingShadows: [
        { points: [{ x: 125, y: 191 }, { x: 141, y: 191 }, { x: 141, y: 198 }, { x: 125, y: 198 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 361, y: 191 }, { x: 377, y: 191 }, { x: 377, y: 198 }, { x: 361, y: 198 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 22, y: 381 }, { x: 38, y: 381 }, { x: 38, y: 388 }, { x: 22, y: 388 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 467, y: 381 }, { x: 483, y: 381 }, { x: 483, y: 388 }, { x: 467, y: 388 }], height: 0.5, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
    ],
};

/**
 * The pier deck, which the painting does not have.
 *
 * PMDO draws `base_camp`'s dock deck as its own entity, and the converter
 * carried the pier's posts and legs but not the boards between them — so
 * both `south.png` AND every frame of `beach-waves.png` have an opaque black
 * rectangle at x 224–280, y 440–472, which is precisely the walkable end of
 * the pier the fishing station stands on (measured off the shipped art,
 * 2026-09-15). The CDN's `feature/` prefix is hand-managed and cannot be
 * re-cut from here, so the scene lays the boards itself: `slice` is a strip
 * of the painting's OWN plank pixels — the posts at the shore end — tiled
 * down the hole. Same palette, same grain, no new asset.
 */
export const PIER_DECK: { slice: MapRect; deck: MapRect } = {
    slice: { x: 224, y: 432, w: 56, h: 8 },
    deck: { x: 224, y: 440, w: 56, h: 32 },
};

/**
 * The frame name the plank slice is cut under, on the map's own texture.
 *
 * Named here rather than inline in the scene so `district.scene.spec.ts` can
 * re-enter the Landing over a warm texture and assert what the painting draws
 * the second time — the cut and the map draw are one round trip, and the bug
 * they had only exists across two visits.
 */
export function pierPlankFrame(belowTextureKey: string): string {
    return `${belowTextureKey}-pier-plank`;
}

/** Before the base map registers for baking, including the very first visit.
 * Otherwise its cached dusk texture would never learn the later plank frame. */
export function prepareLandingPier(scene: Phaser.Scene, key: string): void {
    const texture = scene.textures.get(key);
    if (texture && texture.key !== '__MISSING') addPaintingFrame(texture, pierPlankFrame(key), PIER_DECK.slice);
}

/** Four 1:1 copies retain the source grain and the named frame in both grades. */
export function createLandingPierDeck(scene: Phaser.Scene, key: string): void {
    const texture = scene.textures.get(key);
    if (!texture || texture.key === '__MISSING') return;
    prepareLandingPier(scene, key);
    const { deck, slice } = PIER_DECK;
    for (let y = deck.y; y < deck.y + deck.h; y += slice.h) {
        const sprite = scene.add.image(deck.x, y, key, pierPlankFrame(key))
            .setOrigin(0, 0).setDepth(DISTRICT_DEPTHS.patch);
        registerDistrictArt(scene, { sprite, kind: 'surface' });
    }
}

/** One bake for the complete sea sheet. TownLighting follows the source frame
 * in postupdate; there is no second animation clock or per-frame readback. */
export async function mountLandingSea(
    scene: Phaser.Scene, assets: AssetService, mapKey: string,
    layer: DistrictAnimLayer, reducedMotion: boolean,
): Promise<MountedAnimLayer | null> {
    const currentVisit = districtArtVisit(scene);
    const mounted = await mountAnimLayer(scene, assets, mapKey, layer, {
        fps: BALANCE.districtAnimLayerFps, reducedMotion, depth: DISTRICT_DEPTHS.animLayer,
    });
    if (!mounted) return null;
    if (!currentVisit() || !scene.scene.isActive()) { mounted.destroy(); return null; }
    // mountAnimLayer creates a Sprite; the wider shared handle also serves tiled rivers.
    registerDistrictArt(scene, { sprite: mounted.sprite as Phaser.GameObjects.Sprite, kind: 'surface' });
    return mounted;
}
