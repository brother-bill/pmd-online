import type { Scene } from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { AppEvents, EventBus } from '../../../shared/events';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import type { Direction8 } from '../../../shared/types/grid';
import type { GridPosition } from '../../../shared/types/grid';
import { floorItemImage } from './dungeon-item-manager/floor-item-art';
import { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER } from './particle/effect-depth';

export interface ItemThrowVisual {
    itemKey: string;
    from: GridPosition;
    to: GridPosition;
    pierce: boolean;
    /**
     * The tiles of the bodies the item hits on its way, in flight order: a
     * damaging item bursts on each as it gets there (`ITEM_THROW_IMPACT_KEY`).
     * One tile, the landing, for an ordinary throw; every body on the line
     * for a piercing one (an Iron Thorn). Absent for a throw that hits
     * nobody, a catch or a seed on a body.
     */
    hits?: readonly GridPosition[];
}

/**
 * The thrown item, the thrower and the impact under the player's
 * reduced-motion choice. Read by the scene (`prefersReducedMotion`) and
 * passed in, as the damage number's option is, so this file stays free of
 * the settings store.
 */
export interface ItemThrowMotion {
    reducedMotion?: boolean;
}

/** What a caller of `animateItemThrow` may hook beyond the motion choice. */
export interface ItemThrowOptions extends ItemThrowMotion {
    /**
     * The item leaves the thrower's hand: after the whirl, or at once with
     * no thrower. Called once, never for a throw a scene shutdown cut short
     * before its launch. The scene plays the throw sound here
     * (`throwSfxFor`), under reduced motion too: the launch still happens.
     */
    onLaunch?: () => void;
}

/**
 * The burst a damaging throw plays where it hits, on `PLAY_PARTICLE` (the
 * move-VFX channel), the Normal type's own hit burst. A full manifest key,
 * checked against the live manifest with the type fallbacks
 * (`type-particle-fallback.ts`).
 */
export const ITEM_THROW_IMPACT_KEY = 'Hit_Neutral.None';

/** The impact burst a throw of this item plays on a hit, or undefined for none. */
export function itemThrowImpactKey(itemKey: string): string | undefined {
    return getItemDef(itemKey)?.throwable?.damage ? ITEM_THROW_IMPACT_KEY : undefined;
}

/**
 * Does a throw of this item fly in an arc rather than straight? An arcing
 * item (the Gravelerock family) and every throw that does not pierce
 * (seeds, food, anything caught) arc; a piercing straight throw (an Iron
 * Thorn) does not. The tween draws the arc and the scene picks the launch
 * sound by it (`throwSfxFor`). Reduced motion flattens the drawn arc only.
 */
export function itemThrowArcs(data: Pick<ItemThrowVisual, 'itemKey' | 'pierce'>): boolean {
    return !!getItemDef(data.itemKey)?.throwable?.arc || !data.pierce;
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
 * the flight waits for the host's geometry. Under reduced motion the thrower
 * just turns to its throw and holds there; the launch is not moved.
 */
export function whirlThrower(
    scene: Scene,
    thrower: { direction: Direction8; face(direction: Direction8): void },
    motion: ItemThrowMotion = {},
): void {
    if (motion.reducedMotion) {
        thrower.face(thrower.direction);
        return;
    }
    WHIRL.forEach((dir, i) => scene.time.delayedCall(i * BALANCE.throwWhirlStepMs, () => thrower.face(dir)));
    scene.time.delayedCall(ITEM_THROW_LAUNCH_MS, () => thrower.face(thrower.direction));
}

/**
 * Resolves on landing or scene shutdown; a missing CDN texture still flies.
 *
 * ## Timing is the same with reduced motion on or off
 *
 * The launch (`ITEM_THROW_LAUNCH_MS`) and the flight (`itemThrowFlightMs`)
 * are what a party's hosts stamp on a throw's outcome (`hitDelayMs`,
 * `impactMs`) so every screen lands the hit as its own tween does. So the
 * setting changes only what moves: no whirl (the thrower faces its throw
 * and holds for the launch), no arc (the item flies straight), and no
 * impact bursts. The item still travels, because where it went IS the
 * information.
 *
 * ## Depth
 *
 * The particle convention (`effect-depth.ts`): the item leaves from behind
 * the thrower and flips over the bodies once clear of the thrower's tile,
 * so it lands on top of its target. It used to draw at 10,000, over the
 * darkness layer, so a throw on a dark floor showed where nothing else did.
 */
export function animateItemThrow(
    scene: Scene,
    data: ItemThrowVisual,
    thrower?: { direction: Direction8; face(direction: Direction8): void },
    motion: ItemThrowOptions = {},
): Promise<void> {
    const reduced = !!motion.reducedMotion;
    return new Promise(resolve => {
        const fromX = tileToWorld(data.from.x);
        const fromY = tileToWorld(data.from.y);
        const toX = tileToWorld(data.to.x);
        const toY = tileToWorld(data.to.y);
        // The picture the floor draws for it (a furniture piece's own art
        // once this floor has loaded it, `floor-item-art.ts`).
        const image = floorItemImage(scene, data.itemKey);
        const sprite = image
            ? scene.add.image(fromX, fromY, image.key, image.frame)
            : scene.add.circle(fromX, fromY, BALANCE.throwFallbackRadiusPx, 0xffffff);
        sprite.setDepth(EFFECT_DEPTH_UNDER).setScale(BALANCE.throwSpriteScale * (image?.scale ?? 1)).setVisible(false);
        const distance = Math.hypot(toX - fromX, toY - fromY);
        const duration = itemThrowFlightMs(data.from, data.to);
        const arcHeight = !reduced && itemThrowArcs(data)
            ? Math.max(BALANCE.throwFallbackRadiusPx,
                Math.min(BALANCE.throwArcHeightPx, distance * BALANCE.throwArcHeightPerPixel))
            : 0;
        const halfTile = DungeonConfig.TILE.TILE_SIZE / 2;
        const impactKey = reduced ? undefined : itemThrowImpactKey(data.itemKey);
        // Each hit bursts as the item's ground track passes its tile: the
        // track runs straight from launch to landing, so a tile's share of
        // the flight is its share of the distance.
        const pendingHits = impactKey
            ? (data.hits ?? []).map(at => ({
                at,
                share: distance > 0
                    ? Math.hypot(tileToWorld(at.x) - fromX, tileToWorld(at.y) - fromY) / distance
                    : 1,
            })).sort((a, b) => a.share - b.share)
            : [];
        const burstHitsUpTo = (share: number) => {
            while (pendingHits.length > 0 && pendingHits[0].share <= share) {
                const { at } = pendingHits.shift()!;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: impactKey!,
                    mode: 'once',
                    worldX: tileToWorld(at.x),
                    worldY: tileToWorld(at.y),
                });
            }
        };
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
        /** The tween reached the landing: any burst still owed, then the same cleanup. */
        const land = () => {
            if (finished) return;
            burstHitsUpTo(Infinity);
            finish();
        };
        scene.events.once('shutdown', finish);
        const launch = () => {
            if (thrower) thrower.face(thrower.direction);
            motion.onLaunch?.();
            sprite.setVisible(true);
            scene.tweens.add({
                targets: sprite,
                x: toX,
                duration,
                ease: 'Linear',
                onUpdate: tween => {
                    const t = tween.progress;
                    const groundY = fromY + (toY - fromY) * t;
                    sprite.y = groundY - arcHeight * 4 * t * (1 - t);
                    if (sprite.depth !== EFFECT_DEPTH_OVER
                        && (t >= 0.5 || Math.hypot(sprite.x - fromX, groundY - fromY) > halfTile)) {
                        sprite.setDepth(EFFECT_DEPTH_OVER);
                    }
                    burstHitsUpTo(t);
                },
                onComplete: land,
                onStop: finish,
            });
        };
        if (thrower && reduced) {
            // No whirl: face the throw, hold for the launch it would have taken.
            thrower.face(thrower.direction);
            timers.push(scene.time.delayedCall(ITEM_THROW_LAUNCH_MS, launch));
        } else if (thrower) {
            WHIRL.forEach((dir, i) => timers.push(scene.time.delayedCall(
                i * BALANCE.throwWhirlStepMs, () => thrower.face(dir),
            )));
            timers.push(scene.time.delayedCall(ITEM_THROW_LAUNCH_MS, launch));
        } else {
            launch();
        }
    });
}
