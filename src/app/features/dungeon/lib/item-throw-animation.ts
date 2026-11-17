import type { Scene } from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { getItemDef } from '../../../shared/config/item-registry';
import type { Direction8 } from '../../../shared/types/grid';
import type { GridPosition } from '../../../shared/types/grid';

export interface ItemThrowVisual {
    itemKey: string;
    from: GridPosition;
    to: GridPosition;
    pierce: boolean;
}

/** The thrower's whirl before the item leaves the hand, in facing order. */
const WHIRL: readonly Direction8[] = ['left', 'up', 'right', 'down'];

/** Swing start → the item leaving the hand: the thrower's whirl (doc 06 §3.6). */
export const ITEM_THROW_LAUNCH_MS = WHIRL.length * BALANCE.throwWhirlStepMs;

/**
 * Launch → landing for a flight between two tiles. Pure, so the floor host
 * can stamp a thrown item's impact on its outcome (doc 55 ticket 8) and every
 * screen lands the hit at the moment its own tween does.
 */
export function itemThrowFlightMs(from: GridPosition, to: GridPosition): number {
    const distance = Math.hypot(tileToWorld(to.x) - tileToWorld(from.x), tileToWorld(to.y) - tileToWorld(from.y));
    return Math.max(BALANCE.throwMinDurationMs,
        Math.min(BALANCE.throwMaxDurationMs, distance * BALANCE.throwMsPerPixel));
}

/**
 * The thrower's whirl on its own, ending on its facing at the launch: the
 * half of a host-resolved throw its thrower predicts (doc 55 ticket 8) while
 * the flight waits for the host's geometry.
 */
export function whirlThrower(
    scene: Scene,
    thrower: { direction: Direction8; face(direction: Direction8): void },
): void {
    WHIRL.forEach((dir, i) => scene.time.delayedCall(i * BALANCE.throwWhirlStepMs, () => thrower.face(dir)));
    scene.time.delayedCall(ITEM_THROW_LAUNCH_MS, () => thrower.face(thrower.direction));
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
        const duration = itemThrowFlightMs(data.from, data.to);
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
            WHIRL.forEach((dir, i) => timers.push(scene.time.delayedCall(
                i * BALANCE.throwWhirlStepMs, () => thrower.face(dir),
            )));
            timers.push(scene.time.delayedCall(ITEM_THROW_LAUNCH_MS, launch));
        } else {
            launch();
        }
    });
}
