import type { Scene } from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { tileToWorld } from '../../config/dungeon.config';
import { getItemDef } from '../../config/item-registry';
import type { Direction8 } from './dungeon-player/pmd-animation-driver';
import type { GridPosition } from './turn-system/entity-types';

export interface ItemThrowVisual {
    itemKey: string;
    from: GridPosition;
    to: GridPosition;
    pierce: boolean;
}

/** Resolves on landing or scene shutdown; a missing CDN texture still flies. */
export function animateItemThrow(
    scene: Scene,
    data: ItemThrowVisual,
    thrower?: { direction: Direction8; face(direction: Direction8): void },
): Promise<void> {
    return new Promise(resolve => {
        const def = getItemDef(data.itemKey);
        const fromX = tileToWorld(data.from.x);
        const fromY = tileToWorld(data.from.y);
        const toX = tileToWorld(data.to.x);
        const toY = tileToWorld(data.to.y);
        const sprite = def && scene.textures.exists(def.texture)
            ? scene.add.image(fromX, fromY, def.texture)
            : scene.add.circle(fromX, fromY, BALANCE.throwFallbackRadiusPx, 0xffffff);
        sprite.setDepth(10_000).setScale(BALANCE.throwSpriteScale).setVisible(false);
        const distance = Math.hypot(toX - fromX, toY - fromY);
        const duration = Math.max(BALANCE.throwMinDurationMs,
            Math.min(BALANCE.throwMaxDurationMs, distance * BALANCE.throwMsPerPixel));
        const arcHeight = def?.throwable?.arc || !data.pierce
            ? Math.max(BALANCE.throwFallbackRadiusPx,
                Math.min(BALANCE.throwArcHeightPx, distance * BALANCE.throwArcHeightPerPixel))
            : 0;
        const timers: Phaser.Time.TimerEvent[] = [];
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            scene.events.off('shutdown', finish);
            timers.forEach(timer => timer.remove());
            sprite.destroy();
            resolve();
        };
        scene.events.once('shutdown', finish);
        const launch = () => {
            if (thrower) thrower.face(thrower.direction);
            sprite.setVisible(true);
            scene.tweens.add({
                targets: sprite,
                x: toX,
                duration,
                ease: 'Linear',
                onUpdate: tween => {
                    const t = tween.progress;
                    sprite.y = fromY + (toY - fromY) * t - arcHeight * 4 * t * (1 - t);
                },
                onComplete: finish,
                onStop: finish,
            });
        };
        if (thrower) {
            const whirl: Direction8[] = ['left', 'up', 'right', 'down'];
            whirl.forEach((dir, i) => timers.push(scene.time.delayedCall(
                i * BALANCE.throwWhirlStepMs, () => thrower.face(dir),
            )));
            timers.push(scene.time.delayedCall(whirl.length * BALANCE.throwWhirlStepMs, launch));
        } else {
            launch();
        }
    });
}
