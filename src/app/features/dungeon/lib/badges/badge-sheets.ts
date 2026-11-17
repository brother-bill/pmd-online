import type Phaser from 'phaser';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';

/**
 * Which `SheetLoaderService` a scene's badges load from.
 *
 * `StatusBadgeRig` is owned by the entities (a leader, every enemy, every
 * recruited ally), and those are plain Phaser-side classes built in fourteen
 * places across `dungeon.scene.ts` and `enemy-spawner.ts` — none of them in
 * an injection context. Threading the loader through fourteen constructors
 * to reach a cosmetic layer is more coupling than the feature is worth, so
 * the scene that HAS the injected loader publishes it once in `create()` and
 * every entity in that scene finds it.
 *
 * Keyed by scene in a `WeakMap`, deliberately — the same lesson the sprite
 * refcounts learned (CLAUDE.md): a process-wide singleton is ONE object for
 * every spec that lands in the same vitest worker, so a fake scene in one
 * file would be handed another file's loader and the failure would depend on
 * the host's core count. A second game, or a spec's fake scene, is simply a
 * different key here. Nothing is ever removed: the entry dies with the scene.
 *
 * A scene that never published one gets `null`, and the rig draws nothing —
 * the same "cosmetic layers never throw" contract `SheetLoaderService` keeps.
 */
const BY_SCENE = new WeakMap<Phaser.Scene, SheetLoaderService>();

export function provideBadgeSheets(scene: Phaser.Scene, loader: SheetLoaderService): void {
    BY_SCENE.set(scene, loader);
}

export function badgeSheets(scene: Phaser.Scene): SheetLoaderService | null {
    return BY_SCENE.get(scene) ?? null;
}
