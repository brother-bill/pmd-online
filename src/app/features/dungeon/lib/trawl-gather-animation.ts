import type { Scene } from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { GridPosition } from '../../../shared/types/grid';
import { floorItemImage } from './dungeon-item-manager/floor-item-art';
import type { LyingItem } from './dungeon-state';
import { EFFECT_DEPTH_OVER } from './particle/effect-depth';

/**
 * Trawl's gathering (doc 95 §4.3): a copy of every item that lay on the
 * floor flies from its tile to the leader. The floor's own sprites are
 * already gone (the scene redrew it from the state, which gave them up), so
 * these are only the flight. They leave together and arrive together
 * (`BALANCE.trawlGatherMs`), over the bodies they pass.
 *
 * Under reduced motion nothing flies: the items have vanished with the
 * redraw, and the pick opens at once.
 *
 * Resolves on arrival or on scene shutdown. An item whose picture never
 * loaded flies as the thrown item's stand-in circle does.
 */
export function animateTrawlGather(
    scene: Scene,
    items: readonly LyingItem[],
    to: GridPosition,
    motion: { reducedMotion?: boolean } = {},
): Promise<void> {
    if (motion.reducedMotion || items.length === 0) return Promise.resolve();
    return new Promise(resolve => {
        const sprites = items.map(item => {
            const x = tileToWorld(item.x);
            const y = tileToWorld(item.y);
            const image = floorItemImage(scene, item.itemKey);
            const sprite = image
                ? scene.add.image(x, y, image.key, image.frame).setScale(image.scale)
                : scene.add.circle(x, y, BALANCE.throwFallbackRadiusPx, 0xffffff);
            return sprite.setDepth(EFFECT_DEPTH_OVER);
        });
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            scene.events.off('shutdown', finish);
            sprites.forEach(sprite => sprite.destroy());
            resolve();
        };
        scene.events.once('shutdown', finish);
        scene.tweens.add({
            targets: sprites,
            x: tileToWorld(to.x),
            y: tileToWorld(to.y),
            duration: BALANCE.trawlGatherMs,
            ease: 'Quad.easeIn',
            onComplete: finish,
            onStop: finish,
        });
    });
}
