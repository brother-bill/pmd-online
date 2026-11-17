import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { GridPosition } from '../../../../shared/types/grid';
import type { VisibleArea } from './visible-tiles';

/**
 * The darkness, drawn (doc 30 §1.3).
 *
 * ONE world-space `RenderTexture` over the floor, filled black and ERASED
 * where `visibleTiles` says you can see: a soft radial hole around the
 * leader, hard-edged rectangles over the room he is standing in. Everything
 * the floor draws — tiles, items, traps, chests, enemies, ghosts — is hidden
 * by the one object above it, so no system had to learn to dim itself and
 * nothing tints a tile sprite per frame. That was the constraint: the dungeon
 * runs at 60fps on phones, and per-tile alpha churn on a 56×32 grid is 1792
 * display-list writes a step.
 *
 * Three deliberate things:
 *
 *  - **It redraws on the tile you stand on, not on the pixel.** The hole is
 *    re-erased when the visible SET changes (a step, a room, an orb) and not
 *    while the step tween is in flight. At radius 2 the lit core is 48px
 *    across and the walker never reaches its edge mid-step, so this is free
 *    smoothness rather than a compromise.
 *  - **Nothing here animates, ever.** `prefers-reduced-motion` forbids a
 *    pulsing mask edge, and an edge that pulses only for some users is an
 *    edge with two behaviours to get wrong — so the mask has one. The only
 *    motion is the hole following the leader.
 *  - **It sits BELOW the in-canvas text layers** (damage numbers at 10_001)
 *    and below the aim grid, and the HUD is DOM above the canvas entirely.
 *    Darkening the field can only ever raise the contrast of light HUD text
 *    over it, never lower it (WCAG 1.4.3).
 */

/** Above entities (10), items (0) and chests (500); below the aim grid (998). */
export const DARKNESS_DEPTH = 900;

/** Tiles of black kept beyond the floor edge, so the camera never overruns it. */
const MARGIN_TILES = 8;

/** The radial eraser, baked once per softness ratio. */
const FALLOFF_SIZE = 128;

export interface DarknessLayerDeps {
    scene: Phaser.Scene;
    /** Floor size in tiles. */
    width: number;
    height: number;
    /** Above entities, below the aim grid — see `DARKNESS_DEPTH`. */
    depth?: number;
}

export class DarknessLayer {
    private rt?: Phaser.GameObjects.RenderTexture;
    /** Reused erasers: one white square, one radial gradient per ratio. */
    private solid?: Phaser.GameObjects.Image;
    private falloff?: Phaser.GameObjects.Image;
    private falloffRatio = -1;
    /** What is currently painted — the redraw guard. */
    private paintedKey: string | null = null;

    constructor(private readonly deps: DarknessLayerDeps) {}

    /**
     * Draw the mask for `area`, seen from `viewer`. Safe to call every frame:
     * it fingerprints the area and returns immediately when nothing moved.
     * `null` or `unlimited` — a lit or undarkened floor — hides the layer.
     */
    update(area: VisibleArea | null, viewer: GridPosition): void {
        if (!area || area.unlimited) {
            this.paintedKey = null;
            this.rt?.setVisible(false);
            return;
        }
        // The area is a pure function of (tile, room, radius), so the tile the
        // leader stands on IS the fingerprint — no set comparison needed.
        const key = `${viewer.x},${viewer.y}:${area.room}:${area.radius}`;
        if (key === this.paintedKey && this.rt?.visible) return;

        const rt = this.ensureTexture();
        if (!rt) return;
        this.paintedKey = key;
        rt.setVisible(true);
        this.paint(rt, area, viewer);
    }

    /** The floor ended (or the run did): take the mask down. */
    destroy(): void {
        this.rt?.destroy();
        this.rt = undefined;
        this.solid?.destroy();
        this.solid = undefined;
        this.falloff?.destroy();
        this.falloff = undefined;
        this.falloffRatio = -1;
        this.paintedKey = null;
    }

    /** The e2e/probe read: is the field currently masked? */
    isMasking(): boolean {
        return !!this.rt?.visible;
    }

    // ─── internals ───

    private paint(
        rt: Phaser.GameObjects.RenderTexture,
        area: VisibleArea,
        viewer: GridPosition,
    ): void {
        const tile = DungeonConfig.TILE.TILE_SIZE;
        rt.clear();
        rt.fill(0x000000, BALANCE.darknessAlpha);

        // The lit ROOM, as one rectangle per horizontal RUN of its tiles.
        // Per-run rather than per-tile because a room plus its wall ring is
        // ~100 tiles and a run is ~10 — same picture, a tenth of the draws.
        //
        // `roomTiles`, not `tiles`: the hall box belongs to the soft circle
        // below, and the room must be erased FLAT to its walls. Keying the
        // rectangles off distance-from-the-walker instead (the first cut of
        // this file) left the circle's fade band painted across the room's
        // own floor — a dark crescent that followed you around a lit room.
        const solid = area.roomTiles.size > 0 ? this.ensureSolid() : undefined;
        if (solid) {
            for (let y = 0; y < this.deps.height; y++) {
                let runStart = -1;
                for (let x = 0; x <= this.deps.width; x++) {
                    const inside = x < this.deps.width && area.roomTiles.has(`${x},${y}`);
                    if (inside && runStart < 0) runStart = x;
                    if (!inside && runStart >= 0) {
                        const width = (x - runStart) * tile;
                        solid.setDisplaySize(width, tile);
                        solid.setPosition(runStart * tile - this.originX, y * tile - this.originY);
                        rt.erase(solid);
                        // Phaser 4 buffers a RenderTexture's draws until
                        // `render()`, and a buffered draw holds its game
                        // object BY REFERENCE: unflushed, every run would be
                        // erased where the one eraser ends up.
                        rt.render();
                        runStart = -1;
                    }
                }
            }
        }

        // The soft hole around the leader: opaque out to `radius`, fading to
        // nothing `darknessEdgeTiles` past it.
        const edge = BALANCE.darknessEdgeTiles;
        const falloff = this.ensureFalloff(area.radius / (area.radius + edge));
        if (falloff) {
            const reach = (area.radius + edge + 0.5) * tile;
            falloff.setDisplaySize(reach * 2, reach * 2);
            falloff.setPosition(
                tileToWorld(viewer.x) - reach - this.originX,
                tileToWorld(viewer.y) - reach - this.originY,
            );
            rt.erase(falloff);
        }
        // …and nothing reaches the texture at all without it (doc 47 §2.5).
        rt.render();
    }

    /** Top-left of the render texture in world px (negative: the margin). */
    private get originX(): number {
        return -MARGIN_TILES * DungeonConfig.TILE.TILE_SIZE;
    }
    private get originY(): number {
        return -MARGIN_TILES * DungeonConfig.TILE.TILE_SIZE;
    }

    private ensureTexture(): Phaser.GameObjects.RenderTexture | undefined {
        if (this.rt) return this.rt;
        const tile = DungeonConfig.TILE.TILE_SIZE;
        const width = (this.deps.width + MARGIN_TILES * 2) * tile;
        const height = (this.deps.height + MARGIN_TILES * 2) * tile;
        try {
            // A fake scene in a spec has no renderer and no `add.renderTexture`
            // — the mask degrades to "not drawn", exactly as the weather
            // vignette does, rather than throwing into a live floor.
            this.rt = this.deps.scene.add
                ?.renderTexture?.(this.originX, this.originY, width, height)
                ?.setOrigin(0, 0)
                ?.setDepth(this.deps.depth ?? DARKNESS_DEPTH)
                ?.setName('darkness:mask');
        } catch {
            this.rt = undefined;
        }
        return this.rt;
    }

    /** One white pixel, stretched per erase call. */
    private ensureSolid(): Phaser.GameObjects.Image | undefined {
        if (this.solid) return this.solid;
        const key = 'darkness:solid';
        const scene = this.deps.scene;
        if (!scene.textures?.exists?.(key)) {
            try {
                const canvas = scene.textures?.createCanvas?.(key, 8, 8);
                const ctx = canvas?.getContext();
                if (!canvas || !ctx) return undefined;
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, 8, 8);
                canvas.refresh();
            } catch {
                return undefined;
            }
        }
        this.solid = makeEraser(scene, key);
        return this.solid;
    }

    /**
     * The radial eraser: opaque white inside `innerRatio` of its radius,
     * fading to transparent at the rim. `erase` blends by SOURCE ALPHA, so
     * the gradient is the mask's edge profile.
     */
    private ensureFalloff(innerRatio: number): Phaser.GameObjects.Image | undefined {
        const inner = Math.min(0.95, Math.max(0, innerRatio));
        // Re-stamped when the ratio changes: one layer outlives a floor
        // advance, and dim→dark across it is a different edge profile.
        if (this.falloff && this.falloffRatio === inner) return this.falloff;
        this.falloff?.destroy();
        this.falloff = undefined;
        this.falloffRatio = inner;
        const key = `darkness:falloff:${Math.round(inner * 100)}`;
        const scene = this.deps.scene;
        if (!scene.textures?.exists?.(key)) {
            try {
                const canvas = scene.textures?.createCanvas?.(key, FALLOFF_SIZE, FALLOFF_SIZE);
                const ctx = canvas?.getContext();
                if (!canvas || !ctx) return undefined;
                const half = FALLOFF_SIZE / 2;
                const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
                gradient.addColorStop(0, 'rgba(255,255,255,1)');
                gradient.addColorStop(inner, 'rgba(255,255,255,1)');
                gradient.addColorStop(1, 'rgba(255,255,255,0)');
                ctx.fillStyle = gradient;
                ctx.fillRect(0, 0, FALLOFF_SIZE, FALLOFF_SIZE);
                canvas.refresh();
            } catch {
                return undefined;
            }
        }
        this.falloff = makeEraser(scene, key);
        return this.falloff;
    }
}

/**
 * An off-list image used only as an erase stamp. `scene.make.image(…, false)`
 * keeps it OUT of the display list — it must never render on its own, only
 * be stamped into the render texture.
 */
function makeEraser(scene: Phaser.Scene, key: string): Phaser.GameObjects.Image | undefined {
    try {
        // Phaser 4 types this config as `GameObjectConfig`, which lacks the
        // `key` its `ImageCreator` still reads; `SpriteConfig` carries it.
        const config: Phaser.Types.GameObjects.Sprite.SpriteConfig = { key, add: false };
        return scene.make?.image?.(config, false)?.setOrigin(0, 0);
    } catch {
        return undefined;
    }
}
