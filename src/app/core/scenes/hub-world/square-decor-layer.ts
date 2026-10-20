import Phaser from 'phaser';
import { acquireGlowTexture } from '../../../shared/lib/lighting/lighting-textures';
import type { LightingFrame, TextureLease } from '../../../shared/lib/lighting/lighting.types';
import type { BakedTexture } from '../../../shared/lib/lighting/lighting-textures';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../shared/lib/dungeon/scene-load-visit';
import {
    SQUARE_DECOR_DEPTHS,
    cloudShadowAlpha,
    decorDepth,
    decorGlowDepth,
    decorGlowWorld,
    decorPhaseFrame,
    decorScale,
    decorWorldPoint,
    lampGlowAlpha,
    sessionCloudDrift,
} from './square-decor';
import type { CloudDrift, SquareDecorManifest, SquareDecorSprite } from './square-decor';

/** The cloud shadow's texture key; one per session, like the paintings. */
export const SQUARE_CLOUD_SHADOW_KEY = 'square-decor:cloud-shadow';
/** The test API fixture's, so it can never stand in for the real one. */
export const FIXTURE_CLOUD_SHADOW_KEY = 'square-decor:fixture-cloud-shadow';

/** A decor sprite's texture (and, when it moves, animation) key. */
export function decorTextureKey(sprite: Pick<SquareDecorSprite, 'id'>): string {
    return `square-decor:${sprite.id}`;
}

export interface SquareDecorMountOptions {
    readonly manifest: SquareDecorManifest;
    /** `SquareLayout.scale`: 1.5 on the repaint, where a native px is a world px. */
    readonly layoutScale: number;
    /** The painting's world size: what the cloud shadow covers. */
    readonly worldWidth: number;
    readonly worldHeight: number;
    /** A sheet path to the URL to load (`SquareDecorService.url`). */
    url(path: string): string;
    /** Null: no cloud shadow this visit. The key is the texture's, per source. */
    readonly cloudShadow: { readonly key: string; readonly url: string } | null;
    readonly reducedMotion: boolean;
    /** The town's light now (`DistrictScene.outdoorLightingFrame`). */
    lightingFrame(): Pick<LightingFrame, 'emissiveStrength' | 'nightStrength'>;
    /** Grade a standing sprite with the evening, as the flower beds are. */
    registerLighting(sprite: Phaser.GameObjects.Sprite): void;
    /** Is the visit that asked still the live one? Checked after every await. */
    current(): boolean;
    /** The cloud texture did not arrive: do not ask for it again. */
    onCloudMissing?(): void;
    /** The lamps' radial glow; the lighting's shared one unless a spec says. */
    acquireGlow?(textures: Phaser.Textures.TextureManager): TextureLease<BakedTexture>;
}

/** What a probe reads back (`__pmdTestApi.squareDecor`). */
export interface SquareDecorReport {
    readonly placements: readonly {
        id: string; x: number; y: number; depth: number; layer: 'below' | 'above';
        frame: number; playing: boolean;
    }[];
    readonly lamps: readonly { x: number; y: number; depth: number; alpha: number }[];
    readonly cloud: { depth: number; alpha: number; blendMode: number } | null;
}

interface Lamp {
    readonly image: Phaser.GameObjects.Image;
    readonly seed: number;
}

/**
 * The decor pass on a live square: the manifest's sprites, each lamp's glow
 * and the drifting cloud shadow, for one visit.
 *
 * `mount` loads what the manifest names and stands it up; every failure on
 * the way is silent by design, like the ambient props: a sheet that does not
 * load is a square with one less lamp in it, and a visit that moved on while
 * the loader worked gets nothing. The layer ticks on the scene's `update`
 * and tears itself down on `shutdown`, or when the scene's visit reset calls
 * `destroy`.
 */
export class SquareDecorLayer {
    private readonly sprites: { sprite: Phaser.GameObjects.Sprite; def: SquareDecorSprite }[] = [];
    private readonly lamps: Lamp[] = [];
    private cloud?: Phaser.GameObjects.TileSprite;
    private readonly drift: CloudDrift = sessionCloudDrift();
    private glowLease?: TextureLease<BakedTexture>;
    private dead = false;
    private readonly tick = (time: number, delta: number): void => this.update(time, delta);

    static async mount(scene: Phaser.Scene, opts: SquareDecorMountOptions): Promise<SquareDecorLayer | null> {
        const { manifest } = opts;
        const used = new Set(manifest.placements.map(placement => placement.id));
        const sprites = manifest.sprites.filter(sprite => used.has(sprite.id));
        if (!sprites.length && !opts.cloudShadow) return null;

        const visit = new SceneLoadVisit(scene);
        let glow: TextureLease<BakedTexture> | undefined;
        let baked: BakedTexture | null = null;
        try {
            for (const sprite of sprites) {
                const key = decorTextureKey(sprite);
                if (scene.textures.exists(key)) continue;
                scene.load.spritesheet(key, opts.url(sprite.sheet), {
                    frameWidth: sprite.frameWidth,
                    frameHeight: sprite.frameHeight,
                    endFrame: sprite.frames - 1,
                });
            }
            const cloud = opts.cloudShadow;
            if (cloud && !scene.textures.exists(cloud.key)) scene.load.image(cloud.key, cloud.url);
            if (scene.load.list.size > 0) await visit.start();
            if (sprites.some(sprite => sprite.glow)) {
                glow = (opts.acquireGlow ?? acquireGlowTexture)(scene.textures);
                baked = await visit.wait(glow.ready);
            }
        } catch (error) {
            glow?.release();
            if (error instanceof SceneLoadCancelled) return null;
            throw error;
        } finally {
            visit.close();
        }
        if (!opts.current()) {
            glow?.release();
            return null;
        }
        if (opts.cloudShadow && !scene.textures.exists(opts.cloudShadow.key)) opts.onCloudMissing?.();
        return new SquareDecorLayer(scene, opts, glow, baked);
    }

    private constructor(
        private readonly scene: Phaser.Scene,
        private readonly opts: SquareDecorMountOptions,
        glowLease: TextureLease<BakedTexture> | undefined,
        glow: BakedTexture | null,
    ) {
        this.glowLease = glowLease;
        const byId = new Map(opts.manifest.sprites.map(sprite => [sprite.id, sprite]));
        const scale = decorScale(opts.layoutScale);
        for (const [index, placement] of opts.manifest.placements.entries()) {
            const def = byId.get(placement.id);
            const key = def && decorTextureKey(def);
            if (!def || !key || !scene.textures.exists(key)) continue;
            const point = decorWorldPoint(placement, opts.layoutScale);
            const phase = decorPhaseFrame(index, def.frames);
            const sprite = scene.add.sprite(point.x, point.y, key, phase)
                .setOrigin(def.anchorX, def.anchorY)
                .setScale(scale)
                .setDepth(decorDepth(def, placement, opts.layoutScale));
            if (!opts.reducedMotion && def.frames > 1 && def.fps > 0) {
                if (!scene.anims.exists(key)) {
                    scene.anims.create({
                        key,
                        frames: scene.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }),
                        frameRate: def.fps,
                        repeat: -1,
                    });
                }
                sprite.play({ key, startFrame: phase });
            }
            opts.registerLighting(sprite);
            this.sprites.push({ sprite, def });
            if (def.glow && glow) {
                const at = decorGlowWorld(def.glow, placement, opts.layoutScale);
                const image = scene.add.image(at.x, at.y, glow.texture.key)
                    .setBlendMode(Phaser.BlendModes.ADD)
                    .setDisplaySize(at.radius * 2, at.radius * 2)
                    .setDepth(decorGlowDepth(def))
                    .setAlpha(0)
                    .setVisible(false);
                this.lamps.push({ image, seed: index });
            }
        }
        if (opts.cloudShadow && scene.textures.exists(opts.cloudShadow.key)) {
            this.cloud = scene.add.tileSprite(0, 0, opts.worldWidth, opts.worldHeight, opts.cloudShadow.key)
                .setOrigin(0, 0)
                .setTileScale(scale)
                .setBlendMode(Phaser.BlendModes.MULTIPLY)
                .setDepth(SQUARE_DECOR_DEPTHS.cloudShadow)
                .setAlpha(0);
        }
        scene.events.on('update', this.tick);
        scene.events.once('shutdown', this.destroy);
        scene.events.once('destroy', this.destroy);
        this.update(scene.time?.now ?? 0, 0);
    }

    private update(time: number, delta: number): void {
        if (this.dead) return;
        const frame = this.opts.lightingFrame();
        for (const lamp of this.lamps) {
            const alpha = lampGlowAlpha(frame.emissiveStrength, time, lamp.seed, this.opts.reducedMotion);
            lamp.image.setAlpha(alpha).setVisible(alpha > 0);
        }
        if (this.cloud) {
            const alpha = cloudShadowAlpha(frame.nightStrength);
            this.cloud.setAlpha(alpha).setVisible(alpha > 0);
            if (!this.opts.reducedMotion && delta > 0) {
                // Moving the TILE the wind's way scrolls its offset the other.
                const seconds = delta / 1000;
                this.cloud.tilePositionX -= this.drift.vx * seconds;
                this.cloud.tilePositionY -= this.drift.vy * seconds;
            }
        }
    }

    report(): SquareDecorReport {
        return {
            placements: this.sprites.map(({ sprite, def }) => ({
                id: def.id,
                x: sprite.x,
                y: sprite.y,
                depth: sprite.depth,
                layer: def.layer,
                frame: Number(sprite.frame?.name ?? 0),
                playing: sprite.anims?.isPlaying === true,
            })),
            lamps: this.lamps.map(({ image }) => ({ x: image.x, y: image.y, depth: image.depth, alpha: image.alpha })),
            cloud: this.cloud
                ? { depth: this.cloud.depth, alpha: this.cloud.alpha, blendMode: this.cloud.blendMode as number }
                : null,
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off('update', this.tick);
        this.scene.events.off('shutdown', this.destroy);
        this.scene.events.off('destroy', this.destroy);
        for (const { sprite } of this.sprites) sprite.destroy();
        for (const { image } of this.lamps) image.destroy();
        this.cloud?.destroy();
        this.glowLease?.release();
        this.glowLease = undefined;
    };
}
