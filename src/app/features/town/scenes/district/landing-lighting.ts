import type Phaser from 'phaser';
import type { AssetService } from '../../../../core/services/asset.service';
import type { DistrictAnimLayer } from '../../../../core/scenes/district-kit/district-map';
import { mountAnimLayer } from '../../../../core/scenes/district-kit/district-anim-layer';
import type { MountedAnimLayer } from '../../../../core/scenes/district-kit/district-anim-layer';
import { districtArtVisit, registerDistrictArt } from '../../../../core/scenes/district-kit/district-lighting';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import { PIER_DECK, pierPlankFrame } from './landing-stations';
import { BALANCE } from '../../../../shared/config/balance.config';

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
