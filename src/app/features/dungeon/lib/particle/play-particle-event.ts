import type Phaser from 'phaser';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { dirToDelta } from '../../../../shared/lib/grid/grid-util';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { BEAM_HOLD_MS } from '../../config/beam-vfx.config';
import { BALANCE } from '../../../../shared/config/balance.config';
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

    // A type whose fallback is a BEAM, not a burst (doc 30 §3.3, A5):
    // Electric's unauthored half is a `Lightning` bolt. This is decided HERE,
    // at render time, because "did this client's manifest have that sheet"
    // is a per-client question — which is also why the beam rides the
    // particle payload instead of being emitted back at the combat layer.
    // It is a plain `PLAY_BEAM`, so the scene's existing subscription draws
    // it and nothing here needs a BeamRenderer.
    // `usedFallback || keys.length === 0` — NOT `usedFallback` alone: the
    // resolver reports `usedFallback: false` when even the type burst is
    // missing, and that is precisely the case where a beam is all the move
    // has left. Gating on the flag alone left the worst case invisible.
    if (data.beamFallback && (usedFallback || keys.length === 0)) {
        opts.onResolved?.(data.key, [data.beamFallback.key], true);
        EventBus.emit(AppEvents.PLAY_BEAM, {
            key: data.beamFallback.key,
            from: data.beamFallback.from,
            to: data.beamFallback.to,
            column: data.beamFallback.column,
            holdMs: BEAM_HOLD_MS,
        });
        return;
    }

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
                    // A shot at a target with no facing of its own faces
                    // the line it flies (the loader reads it off the two
                    // points); it used to fly every sheet's DOWN row.
                    dir: data.direction,
                    // The same speed the damage number's impactDelayMs
                    // assumes, so the number lands with the particle
                    speed: BALANCE.projectileSpeedPxPerSec * (data.pace ?? 1),
                });
                return;
            }
            default:
                await loader.playAt(scene, key, posX, posY, dir);
        }
    };

    await Promise.all(keys.map(key => playLayer(key)));
}
