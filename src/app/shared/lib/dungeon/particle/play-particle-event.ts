import type Phaser from 'phaser';
import { DungeonConfig } from '../../../config/dungeon.config';
import { dirToDelta } from '../grid-util';
import type { AppEvents, EventMap } from '../../../events';
import type { ParticleLoaderService } from './particle-loader.service';

/** The `AppEvents.PLAY_PARTICLE` payload, named so handlers can spell it. */
export type PlayParticleEvent = EventMap[typeof AppEvents.PLAY_PARTICLE];

/**
 * Render one `AppEvents.PLAY_PARTICLE`.
 *
 * The event is the app's ONE move-VFX channel: combat emits it, item use
 * emits it, a peer's replayed attack emits it, and the asset gallery
 * (doc 30 §4) emits it so a preview goes through the shipping path rather
 * than a parallel one. What differs per scene is only the ANCHOR — the
 * dungeon plays on its player, the hub on the leader or on the gallery's
 * stage — so that is the parameter, and everything else lives here.
 *
 * It used to live inline in `dungeon.scene.ts`, which is why the hub had no
 * subscription at all and grew `playMoveVfx` calling the loader directly: a
 * hundred-line handler is not something a second scene copies. Multi-layer
 * resolution (Petal Dance is five sheets) is the part that most needed to
 * stop being copyable.
 *
 * Nothing here throws. A key with no manifest match is a debug line and a
 * skipped visual — every caller is fire-and-forget, and several are on the
 * turn loop.
 *
 * **One behaviour change came out of the extraction.** The dungeon's copy
 * sized `distanceTiles` with a private `getTileSize()` that probed
 * `DungeonConfig.TILE.SIZE / .W / .WIDTH` — none of which exist; the real
 * field is `TILE_SIZE` — and so always returned its 16px fallback. The one
 * caller that reaches this branch is the whiffed-projectile VFX
 * (`combat-vfx.ts`, `distanceTiles: 3` with no target), which therefore flew
 * two tiles instead of three. It now flies the three tiles it asks for.
 */
export async function playParticleEvent(
    scene: Phaser.Scene,
    loader: ParticleLoaderService,
    data: PlayParticleEvent,
    anchor: { x: number; y: number },
    opts: {
        /**
         * What actually RENDERED for the requested key — the layers, and
         * whether the type fallback stood in. The dungeon scene feeds the
         * test API with it (probes assert on what rendered, not what was
         * asked for); the hub gallery has no such consumer.
         */
        onResolved?: (requested: string, keys: string[], usedFallback: boolean) => void;
    } = {},
): Promise<void> {
    // All layers of a multi-part move (Petal Dance), else the one sheet — and
    // if the manifest has neither, the move's TYPE burst, so no swing is
    // invisible (doc 30 §1.7). One resolution path for every scene.
    const { keys, usedFallback } = loader.resolveKeysWithFallback(data.key, data.fallbackKey);
    opts.onResolved?.(data.key, keys, usedFallback);
    if (keys.length === 0) return;

    const dir = data.direction ?? 'down';
    const posX = data.worldX ?? anchor.x;
    const posY = data.worldY ?? anchor.y;

    const playLayer = async (key: string): Promise<void> => {
        switch (data.mode) {
            case 'once':
                await loader.playOnceAt(scene, key, posX, posY, dir);
                return;
            case 'for':
                await loader.playForAt(
                    scene,
                    key,
                    posX,
                    posY,
                    Math.max(0, data.durationMs ?? 2000),
                    dir,
                );
                return;
            case 'to': {
                let targetX: number;
                let targetY: number;
                if (data.targetWorldX != null && data.targetWorldY != null) {
                    targetX = data.targetWorldX;
                    targetY = data.targetWorldY;
                } else {
                    const tiles = data.distanceTiles ?? 3;
                    const tile = DungeonConfig.TILE.TILE_SIZE;
                    const delta = dirToDelta(dir);
                    targetX = posX + delta.x * tiles * tile;
                    targetY = posY + delta.y * tiles * tile;
                }
                await loader.playTo(scene, key, posX, posY, targetX, targetY, {
                    dir,
                    speed: 220,
                });
                return;
            }
            default:
                await loader.playAt(scene, key, posX, posY, dir);
        }
    };

    await Promise.all(keys.map(key => playLayer(key)));
}
